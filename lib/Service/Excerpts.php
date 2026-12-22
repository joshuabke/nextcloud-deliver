<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCA\Deliver\Db\AssetMapper;
use OCA\Deliver\Db\ProjectMapper;
use OCA\Deliver\Db\Version;
use OCA\Deliver\Db\VersionMapper;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\Files\IMimeTypeDetector;
use OCP\Files\NotFoundException;

/**
 * Excerpts and their Sources (ADR 0026): a Version cut from a Version of
 * another Asset names it, and where the two overlap on the session's
 * timeline each shows the other's Comments to Members who open both. Where
 * they lie follows from each file's start, never stored.
 */
class Excerpts {
	/** @var array<int, ?Viewer> what the Member may do on a Version, null where they cannot open it; for this request */
	private array $opened = [];
	/** @var array<int, string> Asset names, for this request */
	private array $names = [];

	public function __construct(
		private VersionMapper $versions,
		private AssetMapper $assets,
		private ProjectMapper $projectRows,
		private ProjectService $projects,
		private StackService $stacks,
		private IMimeTypeDetector $mimes,
	) {
	}

	/**
	 * Makes a Version an Excerpt of a Version of another Asset, replacing any
	 * Source it had; takes Manage on both.
	 *
	 * @throws NotFoundException either is out of reach
	 * @throws AccessDeniedException Manage is missing on either
	 * @throws InvalidRequestException both are of one Asset, or either is a still
	 * @throws ProjectConflictException the Excerpt is a Source itself, or the Source an Excerpt
	 */
	public function link(string $uid, int $excerptId, int $sourceId): void {
		[$viewer, $excerpt] = $this->projects->viewerForVersion($uid, $excerptId);
		[$sourceViewer, $source] = $this->projects->viewerForVersion($uid, $sourceId);
		if (!$viewer->manages || !$sourceViewer->manages) {
			throw new AccessDeniedException('Linking an Excerpt to its Source takes Manage on both');
		}
		if ($excerpt->getAssetId() === $source->getAssetId()) {
			throw new InvalidRequestException('An Excerpt and its Source are Versions of two Assets');
		}
		if ($this->still($excerpt) || $this->still($source)) {
			throw new InvalidRequestException('A still has no timeline to cut an Excerpt from');
		}
		if ($this->versions->hasExcerpts($excerpt->getId())) {
			throw new ProjectConflictException('This Version is the Source of Excerpts, so it is no Excerpt itself');
		}
		if ($source->getSourceId() !== null) {
			throw new ProjectConflictException('That Version is an Excerpt, so it is no Source');
		}
		$excerpt->setSourceId($source->getId());
		$this->versions->update($excerpt);
	}

	/**
	 * Removes a Version's link to its Source, with Manage on either; none there is fine.
	 *
	 * @throws NotFoundException the Version is out of reach
	 * @throws AccessDeniedException Manage is missing on both
	 */
	public function unlink(string $uid, int $excerptId): void {
		[$viewer, $excerpt] = $this->projects->viewerForVersion($uid, $excerptId);
		$sourceId = $excerpt->getSourceId();
		if ($sourceId === null) {
			return;
		}
		if (!$viewer->manages && !($this->opens($uid, $sourceId)?->manages ?? false)) {
			throw new AccessDeniedException('Removing the link takes Manage on the Excerpt or its Source');
		}
		$excerpt->setSourceId(null);
		$this->versions->update($excerpt);
	}

	/**
	 * What the Review view needs for one Version, as ProjectService gives it,
	 * each Version of the Stack with its Source and Excerpts where the Member
	 * opens them.
	 *
	 * @return array<string, mixed>
	 */
	public function context(string $uid, int $versionId): array {
		$context = $this->projects->versionContext($uid, $versionId);
		$stack = $this->versions->findByIds(array_column($context['versions'], 'id'));
		$linked = $this->versions->findLinked($stack);
		$byId = [];
		foreach ($stack as $version) {
			$byId[$version->getId()] = $version;
		}
		foreach ($context['versions'] as &$payload) {
			$version = $byId[$payload['id']] ?? null;
			$payload['source'] = null;
			$payload['excerpts'] = [];
			if ($version === null) {
				continue;
			}
			foreach ($linked as $other) {
				$isSource = $other->getId() === $version->getSourceId();
				if ((!$isSource && $other->getSourceId() !== $version->getId()) || $this->opens($uid, $other->getId()) === null) {
					continue;
				}
				$ref = $this->ref($other) + ['placed' => self::placed($version, $other)];
				if ($isSource) {
					$payload['source'] = $ref;
				} else {
					$payload['excerpts'][] = $ref;
				}
			}
		}
		return $context;
	}

	/**
	 * The Source and Excerpts of the Version shown that this Viewer opens;
	 * none for anyone but a Member, who alone sees across.
	 *
	 * @return list<OtherSide>
	 */
	public function sides(Viewer $viewer, Version $shown): array {
		if (!$viewer->seesInternal() || $viewer->uid === null) {
			return [];
		}
		$sides = [];
		foreach ($this->versions->findLinked([$shown]) as $other) {
			$rights = $other->getId() === $shown->getId() ? null : $this->opens($viewer->uid, $other->getId());
			if ($rights !== null) {
				$sides[] = new OtherSide($other, $rights, $this->ref($other), self::placed($shown, $other), $this->archived($other));
			}
		}
		return $sides;
	}

	/**
	 * What the Member may do on a Version, null where they cannot open it
	 * in the Review view, checked once per request
	 */
	public function opens(string $uid, int $versionId): ?Viewer {
		if (!array_key_exists($versionId, $this->opened)) {
			try {
				$this->opened[$versionId] = $this->projects->viewerForVersion($uid, $versionId)[0];
			} catch (NotFoundException) {
				$this->opened[$versionId] = null;
			}
		}
		return $this->opened[$versionId];
	}

	/** @return array{versionId: int, assetId: int, assetName: string, number: int} how a Version is named across */
	public function ref(Version $version): array {
		$assetId = $version->getAssetId();
		if (!isset($this->names[$assetId])) {
			$asset = $this->assets->find($assetId);
			$this->names[$assetId] = $asset === null ? '' : $this->stacks->nameOf($asset);
		}
		return ['versionId' => $version->getId(), 'assetId' => $assetId, 'assetName' => $this->names[$assetId], 'number' => $version->getNumber()];
	}

	/** Whether both files carry their start and frame rate, so the one's Frames have a place on the other */
	public static function placed(Version $a, Version $b): bool {
		foreach ([$a, $b] as $version) {
			if ($version->getStartFrame() === null || !$version->getFpsNum() || !$version->getFpsDen()) {
				return false;
			}
		}
		return true;
	}

	/**
	 * Frame f of one Version on another: it lies at (start + f) / fps seconds
	 * of the session, which on the other is Frame floor(t × fps) − start,
	 * in whole numbers so that 24000/1001 stays exact. One past the last Frame
	 * any Comment is on is given as the one after that. Only for two Versions
	 * placed() says yes to.
	 */
	public static function place(int $frame, Version $from, Version $to): int {
		$at = Timecode::scaled(
			(int)$from->getStartFrame() + $frame,
			(int)$from->getFpsDen() * (int)$to->getFpsNum(),
			(int)$from->getFpsNum() * (int)$to->getFpsDen(),
		);
		return min($at - (int)$to->getStartFrame(), CommentService::LAST_FRAME + 1);
	}

	/**
	 * Whether a Frame, or a Range from in to out, placed on a Version lies
	 * within it, at least in part: from Frame 0 to its last, or on from 0
	 * to the last Frame a Comment can be on while its length is unknown
	 */
	public static function within(int $in, ?int $out, Version $on): bool {
		return ($out ?? $in) >= 0 && $in < ($on->getDurationFrames() ?? CommentService::LAST_FRAME + 1);
	}

	private function archived(Version $version): bool {
		$projectId = $version->getProjectId();
		try {
			return $projectId !== null && $this->projectRows->find($projectId)->isArchived();
		} catch (DoesNotExistException) {
			return false;
		}
	}

	private function still(Version $version): bool {
		return Reviewable::image($this->mimes->detectPath((string)$version->getName()));
	}
}
