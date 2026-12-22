<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCA\Deliver\Db\Asset;
use OCA\Deliver\Db\AssetMapper;
use OCA\Deliver\Db\Comment;
use OCA\Deliver\Db\CommentMapper;
use OCA\Deliver\Db\Project;
use OCA\Deliver\Db\ProjectMapper;
use OCA\Deliver\Db\ResolutionMapper;
use OCA\Deliver\Db\Version;
use OCA\Deliver\Db\VersionMapper;
use OCP\Files\Folder;
use OCP\Files\IMimeTypeDetector;
use OCP\Files\IRootFolder;
use OCP\Files\NotFoundException;

/**
 * The search on the Project list (story 198): Projects, Assets and the text
 * of Comments and Replies in every Project the Member sees. The database
 * finds what holds the text, newest first, a page at a time; of that only
 * what the Member reaches counts, decided as the Project page and the Review
 * view decide it, so a hit never names what they could not open. Members
 * only: a Review Link has no such search.
 */
class SearchService {
	/** Shorter text finds nothing: a single letter is in everything */
	public const MIN_LENGTH = 2;
	public const MAX_LIMIT = 25;
	/** Rows read per round */
	private const PAGE = 50;
	/** Rows read at most per kind, so text that is in everything costs a bounded time */
	private const MOST = 500;

	/** @var array<int, array{id: int, name: string, none: bool, archived: bool}> by Project id, 0 for No Project */
	private array $refs = [];
	/** @var array<int, Project> the Project whose settings a Version follows, by Project id, 0 for No Project */
	private array $settings = [];

	public function __construct(
		private ProjectMapper $projects,
		private AssetMapper $assets,
		private VersionMapper $versions,
		private CommentMapper $comments,
		private ProjectService $service,
		private Access $access,
		private Authors $authors,
		private IRootFolder $root,
		private IMimeTypeDetector $mimes,
		private ResolutionMapper $resolutions,
	) {
	}

	/**
	 * @param int $limit hits per kind at most
	 * @return array{projects: list<array<string, mixed>>, assets: list<array<string, mixed>>, comments: list<array<string, mixed>>}
	 */
	public function search(string $uid, string $text, int $limit = 10): array {
		$text = trim($text);
		if (mb_strlen($text) < self::MIN_LENGTH) {
			return ['projects' => [], 'assets' => [], 'comments' => []];
		}
		$limit = max(1, min(self::MAX_LIMIT, $limit));
		$home = $this->root->getUserFolder($uid);
		return [
			'projects' => $this->collect(fn (int $count, int $offset) => $this->projects->search($text, $count, $offset), fn (array $page) => $this->projectHits($uid, $text, $page), $limit),
			'assets' => $this->collect(fn (int $count, int $offset) => $this->assets->search($text, $count, $offset), fn (array $page) => $this->assetHits($uid, $text, $home, $page), $limit),
			'comments' => $this->collect(fn (int $count, int $offset) => $this->comments->search($text, $count, $offset), fn (array $page) => $this->commentHits($uid, $home, $page), $limit),
		];
	}

	/**
	 * Reads page after page until enough hits are found, the rows run out or
	 * the most to read is reached.
	 *
	 * @template T
	 * @param \Closure(int, int): list<T> $read rows by count and offset
	 * @param \Closure(list<T>): list<array<string, mixed>> $hits the hits among a page, in its order
	 * @return list<array<string, mixed>>
	 */
	private function collect(\Closure $read, \Closure $hits, int $limit): array {
		$found = [];
		for ($offset = 0; $offset < self::MOST && count($found) < $limit; $offset += self::PAGE) {
			$page = $read(self::PAGE, $offset);
			array_push($found, ...$hits($page));
			if (count($page) < self::PAGE) {
				break;
			}
		}
		return array_slice($found, 0, $limit);
	}

	/**
	 * Each Project the Member sees whose name, as they see it, holds the
	 * text: the database also matched the folder's name as its owner has it,
	 * which a share may show under another.
	 *
	 * @param list<Project> $page
	 * @return list<array<string, mixed>>
	 */
	private function projectHits(string $uid, string $text, array $page): array {
		$hits = [];
		foreach ($page as $candidate) {
			try {
				[$project, $folder] = $this->service->visible($uid, $candidate->getId());
			} catch (NotFoundException) {
				continue;
			}
			$ref = $this->ref($project, $folder);
			if (self::holds($ref['name'], $text)) {
				$hits[] = $ref + ['folder' => $project->getFolderId() !== null];
			}
		}
		return $hits;
	}

	/**
	 * Each Asset with a Version the Member reaches, whose name as the
	 * Project page shows it, or the file name of a Version they reach, holds
	 * the text: the database matched every Version's file name, and one they
	 * cannot open must not be told by a hit. A hit opens the newest Version
	 * they reach.
	 *
	 * @param list<Asset> $page
	 * @return list<array<string, mixed>>
	 */
	private function assetHits(string $uid, string $text, Folder $home, array $page): array {
		$stacks = $this->stacks(array_map(static fn (Asset $asset) => $asset->getId(), $page));
		$reached = $this->service->reachable($uid, array_merge(...array_values($stacks)));
		$hits = [];
		foreach ($page as $asset) {
			$stack = $stacks[$asset->getId()] ?? [];
			$theirs = array_values(array_filter($stack, static fn (Version $version) => isset($reached[$version->getId()])));
			$name = $this->nameOf($asset, $stack);
			if ($theirs === [] || (!self::holds($name, $text) && array_filter($theirs, static fn (Version $version) => self::holds($version->getName(), $text)) === [])) {
				continue;
			}
			$opens = $theirs[0];
			$hits[] = [
				'id' => $asset->getId(),
				'name' => $name,
				'versionId' => $opens->getId(),
				'number' => $opens->getNumber(),
				'fileId' => $opens->getFileId(),
				'mimeType' => $this->mimes->detectPath($opens->getName()),
				'project' => $this->refOf($asset->getProjectId(), $home),
			];
		}
		return $hits;
	}

	/**
	 * Each Comment or Reply on a Version the Member reaches; a hit opens the Review view at it.
	 *
	 * @param list<Comment> $page
	 * @return list<array<string, mixed>>
	 */
	private function commentHits(string $uid, Folder $home, array $page): array {
		$versions = [];
		foreach ($this->versions->findByIds(array_map(static fn (Comment $comment) => $comment->getVersionId(), $page)) as $version) {
			$versions[$version->getId()] = $version;
		}
		$reached = $this->service->reachable($uid, array_values($versions));
		$assets = [];
		foreach ($this->assets->findByIds(array_values(array_unique(array_map(static fn (Version $version) => $version->getAssetId(), $versions)))) as $asset) {
			$assets[$asset->getId()] = $asset;
		}
		$stacks = $this->stacks(array_keys($assets));
		$resolved = $this->resolutions->placesOf(array_map(static fn (Comment $comment) => $comment->getId(), $page));
		$hits = [];
		foreach ($page as $comment) {
			$version = $versions[$comment->getVersionId()] ?? null;
			$asset = $version === null ? null : ($assets[$version->getAssetId()] ?? null);
			if ($version === null || $asset === null || !isset($reached[$version->getId()])) {
				continue;
			}
			$body = $comment->getBody();
			$hits[] = [
				'id' => $comment->getId(),
				'versionId' => $version->getId(),
				'parentId' => $comment->getParentId(),
				'author' => $this->authors->of($comment->getUserId(), $comment->getReviewerId()),
				// As people read it: a mention by name
				'body' => Mentions::render($body, $this->authors->names(Mentions::parse($body))),
				'inFrame' => $comment->getInFrame(),
				'outFrame' => $comment->getOutFrame(),
				// On its own Asset (ADR 0026)
				'resolved' => in_array($asset->getId(), array_column($resolved[$comment->getId()] ?? [], 'assetId'), true),
				// Marked as the Comment list marks it (story 196); a Reply's is its Comment's
				'internal' => (bool)$comment->getInternal(),
				'createdAt' => $comment->getCreatedAt(),
				'asset' => ['id' => $asset->getId(), 'name' => $this->nameOf($asset, $stacks[$asset->getId()] ?? [])],
				'number' => $version->getNumber(),
				'clock' => $this->clockOf($version),
				'project' => $this->refOf($asset->getProjectId(), $home),
			];
		}
		return $hits;
	}

	/**
	 * How the Review view shows the time of a Comment on this Version, in the
	 * shape of the client's clock (src/lib/timecode.js): audio counts in
	 * milliseconds and reads the Project's frame rate (ADR 0007), a Still has no time.
	 *
	 * @return array<string, mixed>
	 */
	private function clockOf(Version $version): array {
		// Read once per Project in a request, as many hits share one
		$settings = $this->settings[$version->getProjectId() ?? ProjectService::NONE] ??= $this->service->settingsOf($version);
		$audio = $version->getPlayable() !== null && !$version->getHasVideo() && (bool)$version->getHasAudio();
		$projectFps = ['num' => $settings->getFpsNum(), 'den' => $settings->getFpsDen()];
		return [
			'fps' => $version->getFpsNum() === null || $version->getFpsDen() === null ? $projectFps : ['num' => $version->getFpsNum(), 'den' => $version->getFpsDen()],
			'displayFps' => $audio ? $projectFps : null,
			'mode' => $audio ? 'ms' : $settings->getTimecodeMode(),
			'startFrame' => $version->getStartFrame() ?? 0,
			'dropFrame' => (bool)$version->getDropFrame(),
			'still' => Reviewable::image($this->mimes->detectPath($version->getName())),
		];
	}

	/**
	 * @param list<int> $assetIds
	 * @return array<int, non-empty-list<Version>> each Asset's Versions, the highest Version Number first
	 */
	private function stacks(array $assetIds): array {
		$stacks = [];
		foreach ($this->versions->findByAssets($assetIds) as $version) {
			$stacks[$version->getAssetId()][] = $version;
		}
		return $stacks;
	}

	/**
	 * As StackService::nameOf(), from the Stack already read
	 *
	 * @param list<Version> $stack the highest Version Number first
	 */
	private function nameOf(Asset $asset, array $stack): string {
		return $asset->getNameOverride() ?? (isset($stack[0]) ? VersionNaming::assetName($stack[0]->getName()) : '');
	}

	/** Whether the text is in it, case aside, as the database's case-insensitive LIKE */
	private static function holds(string $haystack, string $text): bool {
		return mb_stripos($haystack, $text) !== false;
	}

	/** @return array{id: int, name: string, none: bool, archived: bool} */
	private function refOf(?int $projectId, Folder $home): array {
		if ($projectId === null) {
			// Its name is the client's to translate, as for the Project list
			return ['id' => ProjectService::NONE, 'name' => '', 'none' => true, 'archived' => false];
		}
		if (!isset($this->refs[$projectId])) {
			$project = $this->projects->find($projectId);
			$this->refs[$projectId] = $this->ref($project, $this->access->folderOf($project, $home));
		}
		return $this->refs[$projectId];
	}

	/** @return array{id: int, name: string, none: bool, archived: bool} */
	private function ref(Project $project, ?Folder $folder): array {
		return [
			'id' => $project->getId(),
			// A Folder Project's name follows its folder, as this Member has it
			'name' => $folder?->getName() ?? $project->getName() ?? '',
			'none' => false,
			'archived' => $project->isArchived(),
		];
	}
}
