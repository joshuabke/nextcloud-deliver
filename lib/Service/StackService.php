<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCA\Deliver\Db\ApprovalMapper;
use OCA\Deliver\Db\Asset;
use OCA\Deliver\Db\AssetMapper;
use OCA\Deliver\Db\AttachmentMapper;
use OCA\Deliver\Db\CommentMapper;
use OCA\Deliver\Db\MemberMapper;
use OCA\Deliver\Db\MuteMapper;
use OCA\Deliver\Db\Project;
use OCA\Deliver\Db\ProjectMapper;
use OCA\Deliver\Db\ReactionMapper;
use OCA\Deliver\Db\RemovedMapper;
use OCA\Deliver\Db\ResolutionMapper;
use OCA\Deliver\Db\ReviewerMapper;
use OCA\Deliver\Db\ReviewLinkMapper;
use OCA\Deliver\Db\SeenMapper;
use OCA\Deliver\Db\Version;
use OCA\Deliver\Db\VersionMapper;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\DB\Exception as DbException;
use OCP\Files\Cache\IFileAccess;
use OCP\Files\File;
use OCP\Files\IRootFolder;
use OCP\Files\NotFoundException;
use OCP\IDBConnection;
use Psr\Log\LoggerInterface;

/**
 * Version Stacks, and the one place where review data is deleted. A filename
 * can suggest a Stack, but Stacks are explicit rows and a rename never
 * regroups anything; an automatic stack is marked so a Member can undo it
 * (spec: Versions).
 */
class StackService {
	public function __construct(
		private ProjectMapper $projects,
		private AssetMapper $assets,
		private VersionMapper $versions,
		private CommentMapper $comments,
		private SeenMapper $seen,
		private ApprovalMapper $approvals,
		private ReactionMapper $reactions,
		private AttachmentMapper $attachments,
		private DerivedMedia $media,
		private NotificationService $notifications,
		private MuteMapper $mutes,
		private MemberMapper $members,
		private RemovedMapper $removed,
		private IRootFolder $root,
		private IFileAccess $fileCache,
		private ITimeFactory $time,
		private IDBConnection $db,
		private AttachmentStore $attachmentFiles,
		private ReviewLinkMapper $linkRecords,
		private ReviewerMapper $reviewers,
		private FileLock $fileLock,
		private Captions $captions,
		private Posters $posters,
		private Branding $branding,
		private LoggerInterface $logger,
		private ResolutionMapper $resolutions,
	) {
	}

	/**
	 * Registers a media file: as a new Asset, or as the next Version of the one
	 * Asset in its folder that its name points at. A file is one Version at
	 * most, so a file already enabled stays where it is (ADR 0009).
	 *
	 * @param ?Project $project null for No Project
	 * @param ?string $enabledBy the Member who enabled it; null for Auto Intake
	 * @param bool $stack false for an Asset of its own whatever its name, which takes a file in a Stack out of it (#92)
	 * @param ?string $deliveredBy the account whose request brought the file to Auto Intake; null for the periodic scan
	 * @return ?Version null when Auto Intake leaves out a file a Member removed (story 132)
	 */
	public function intake(?Project $project, File $file, ?string $enabledBy = null, bool $stack = true, ?string $deliveredBy = null): ?Version {
		$known = $this->versions->findByFile($file->getId());
		if ($known !== null) {
			// Stacked already, by Auto Intake or by hand, a file wanted as an Asset of its own leaves the Stack (#92)
			return $stack ? $known : $this->unstack($known);
		}
		if ($project !== null && $enabledBy === null && $this->removed->isRemoved($project->getId(), $file->getId())) {
			return null;
		}
		if ($project !== null && $enabledBy !== null) {
			// Added for review again, Auto Intake may follow it once more
			$this->removed->lift($project->getId(), $file->getId());
		}
		$suggestion = VersionNaming::parse($file->getName());
		$target = $suggestion === null || !$stack ? null : $this->onlyCandidate($project, $file, $suggestion['base'], $enabledBy);
		return $this->register($project, $file, $suggestion['number'] ?? 1, $target, $enabledBy, true, $enabledBy ?? $deliveredBy);
	}

	/**
	 * Adds a file to an Asset as its next Version by a Member's choice
	 * (stories 17 and 131); a file in review already moves over.
	 */
	public function intakeOnto(Asset $asset, File $file, string $enabledBy): Version {
		$known = $this->versions->findByFile($file->getId());
		if ($known !== null) {
			return $this->stack($known, $asset->getId(), null);
		}
		$projectId = $asset->getProjectId();
		if ($projectId !== null) {
			$this->removed->lift($projectId, $file->getId());
		}
		return $this->register(null, $file, $this->nextNumber($asset->getId()), $asset, $enabledBy, false, $enabledBy);
	}

	/**
	 * The Asset in the file's folder and Project with this base name and the
	 * same kind of media. Null when there is none, or more than one: then a
	 * Member decides (story 14).
	 */
	private function onlyCandidate(?Project $project, File $file, string $base, ?string $enabledBy): ?Asset {
		$parentId = $file->getParent()->getId();
		$found = [];
		$assets = match (true) {
			$project !== null => $this->assets->findByProject($project->getId()),
			$enabledBy !== null => $this->assets->findUnassigned($enabledBy),
			default => [],
		};
		foreach ($assets as $asset) {
			if ($asset->getParentId() === $parentId && strcasecmp($this->nameOf($asset), $base) === 0 && $this->sameKind($asset, $file)) {
				$found[] = $asset;
			}
		}
		return count($found) === 1 ? $found[0] : null;
	}

	/**
	 * Whether the Asset holds the same kind of media as the file, going by any
	 * of its Versions whose file is still there, in the trash too. When none
	 * is, nothing speaks against it.
	 */
	private function sameKind(Asset $asset, File $file): bool {
		foreach ($this->versions->findByAsset($asset->getId()) as $version) {
			$other = $this->root->getFirstNodeById($version->getFileId());
			if ($other instanceof File) {
				return Reviewable::kind($other->getMimetype()) === Reviewable::kind($file->getMimetype());
			}
		}
		return true;
	}

	/** A Member's name for the Asset, else the base name of its newest Version */
	public function nameOf(Asset $asset): string {
		$override = $asset->getNameOverride();
		if ($override !== null) {
			return $override;
		}
		$newest = $this->versions->findNewest($asset->getId());
		return $newest === null ? '' : VersionNaming::assetName($newest->getName());
	}

	/**
	 * Inserts the Version, and a new Asset for it unless one is given: then it
	 * is stacked automatically. When a concurrent request registered the same
	 * file first, that Version wins.
	 */
	private function register(?Project $project, File $file, int $number, ?Asset $asset, ?string $enabledBy, bool $auto, ?string $deliveredBy): Version {
		$stacked = $asset !== null && $auto;
		$this->db->beginTransaction();
		try {
			if ($asset === null) {
				$asset = new Asset();
				$asset->setProjectId($project?->getId());
				$asset->setEnabledBy($enabledBy);
				$asset->setParentId($file->getParent()->getId());
				$asset = $this->assets->insert($asset);
			}
			$version = new Version();
			$version->setProjectId($asset->getProjectId());
			$version->setAssetId($asset->getId());
			$version->setFileId($file->getId());
			$version->setNumber($this->freeNumber($asset->getId(), $number));
			$version->setName($file->getName());
			$version->setDeliveredBy($deliveredBy);
			$version->setAutoStacked($stacked);
			$version->setCreatedAt($this->time->getTime());
			$version = $this->versions->insert($version);
			$this->db->commit();
			$this->media->queue($version->getId());
			// A Still at once, anything else once its derived media are made (story 201)
			$this->media->tellWhenReady($version->getId());
			return $version;
		} catch (DbException $e) {
			$this->db->rollBack();
			$known = $this->versions->findByFile($file->getId());
			if ($e->getReason() !== DbException::REASON_UNIQUE_CONSTRAINT_VIOLATION || $known === null) {
				throw $e;
			}
			return $known;
		}
	}

	/** The wanted Version Number, or the next free one when it is taken */
	private function freeNumber(int $assetId, int $wanted): int {
		$taken = array_map(
			static fn (Version $version) => $version->getNumber(),
			$this->versions->findByAsset($assetId),
		);
		$number = max($wanted, 1);
		while (in_array($number, $taken, true)) {
			$number++;
		}
		return $number;
	}

	/**
	 * Moves a Version onto another Asset (story 15), and so into that Asset's
	 * Project: a Version Stack never spans Projects (ADR 0009). The Asset it
	 * leaves is deleted if that was its last Version.
	 */
	public function stack(Version $version, int $assetId, ?int $number): Version {
		$target = $this->assets->find($assetId);
		if ($target === null) {
			throw new NotFoundException('Asset not found');
		}
		if ($target->getId() === $version->getAssetId()) {
			// Where its name put it already, by a Member's choice now
			return $this->acknowledge($version);
		}
		$leaving = $version->getAssetId();
		// An Excerpt and its Source in one Stack are no longer apart (ADR 0026)
		foreach ($this->versions->findLinked([$version]) as $linked) {
			if ($linked->getAssetId() !== $target->getId()) {
				continue;
			}
			if ($linked->getId() === $version->getSourceId()) {
				$version->setSourceId(null);
			} else {
				$linked->setSourceId(null);
				$this->versions->update($linked);
			}
		}
		$version->setAssetId($target->getId());
		$version->setProjectId($target->getProjectId());
		$version->setNumber($this->freeNumber($target->getId(), $number ?? $this->nextNumber($target->getId())));
		$version->setAutoStacked(false);
		$version = $this->versions->update($version);
		$this->dropIfEmpty($leaving);
		return $version;
	}

	/** Moves a Version into an Asset of its own (story 16, and the undo of story 13) */
	public function unstack(Version $version): Version {
		if (count($this->versions->findByAsset($version->getAssetId())) === 1) {
			$version->setAutoStacked(false);
			return $this->versions->update($version);
		}
		$file = $this->root->getFirstNodeById($version->getFileId());
		$leaving = $this->assets->find($version->getAssetId());
		$asset = new Asset();
		$asset->setProjectId($leaving?->getProjectId());
		$asset->setEnabledBy($leaving?->getEnabledBy());
		$asset->setParentId($file?->getParent()->getId() ?? $leaving?->getParentId() ?? 0);
		$asset = $this->assets->insert($asset);
		$version->setAssetId($asset->getId());
		$version->setAutoStacked(false);
		return $this->versions->update($version);
	}

	/** @throws ProjectConflictException the Version Number is taken in this Stack */
	public function setNumber(Version $version, int $number): Version {
		if ($number < 1) {
			throw new InvalidRequestException('A Version Number starts at one');
		}
		foreach ($this->versions->findByAsset($version->getAssetId()) as $each) {
			if ($each->getNumber() === $number && $each->getId() !== $version->getId()) {
				throw new ProjectConflictException('This Stack already has a Version ' . $number);
			}
		}
		$version->setNumber($number);
		return $this->versions->update($version);
	}

	/** Clears the undo mark once a Member has seen the automatic stack */
	public function acknowledge(Version $version): Version {
		$version->setAutoStacked(false);
		return $this->versions->update($version);
	}

	/**
	 * Puts an Asset with its Versions into a Project, or into No Project for
	 * the Member who moved it there. The files stay where they are (ADR 0009).
	 */
	public function assign(Asset $asset, ?Project $project, string $uid): Asset {
		$asset->setProjectId($project?->getId());
		if ($project === null) {
			$asset->setEnabledBy($uid);
		}
		$asset = $this->assets->update($asset);
		$this->versions->setProjectOfAsset($asset->getId(), $project?->getId());
		// The new Project may lock files or not
		foreach ($this->versions->findByAsset($asset->getId()) as $version) {
			$this->fileLock->sync($version);
		}
		return $asset;
	}

	/**
	 * Looks at a Version's file wherever it lies: gone for good purges the
	 * Version unless it or its Project is deleted, or its Project archived, only in the trash makes it Missing, anywhere else it follows
	 * the file (stories 18 to 20). Deleting a folder from the trash fires no
	 * event per file, so this is how those Versions go.
	 *
	 * A web request finds files only through the mounts of whoever asks, so a
	 * file shared with them that its owner put in their own trash is not
	 * found at all (#381): only the file cache, which knows every user's
	 * files, tells that apart from a file deleted for good.
	 */
	public function check(Version $version): void {
		$nodes = $this->root->getById($version->getFileId());
		if ($nodes === []) {
			if ($this->fileCache->getByFileId($version->getFileId()) === null) {
				$this->fileGone($version, 'its file is gone from the file cache');
			} else {
				$this->markMissing($version, 'its file is in the file cache but out of reach, as in its owner\'s trash');
			}
			return;
		}
		foreach ($nodes as $node) {
			if ($node instanceof File && preg_match('#^/[^/]+/files/#', $node->getPath()) === 1) {
				$this->follow($version, $node);
				return;
			}
		}
		$this->markMissing($version, 'its file lies outside the users\' files, in a trash');
	}

	/**
	 * The file is still there, perhaps renamed or moved (story 20): the
	 * Version is not Missing, and its name and folder follow the file.
	 */
	public function follow(Version $version, File $file): void {
		$back = $version->getState() !== Version::STATE_READY;
		if ($back || $version->getName() !== $file->getName()) {
			$version->setState(Version::STATE_READY);
			$version->setFileGoneAt(null);
			$version->setName($file->getName());
			$this->versions->update($version);
		}
		if ($back && !$this->projects->isArchived($version->getProjectId())) {
			$this->media->resume($version);
		}
		$asset = $this->assets->find($version->getAssetId());
		$parentId = $file->getParent()->getId();
		if ($asset !== null && $asset->getParentId() !== $parentId) {
			$asset->setParentId($parentId);
			$this->assets->update($asset);
		}
	}

	/**
	 * The file is deleted for good: the Version goes with its review data
	 * (story 19), but while its Asset or Project is deleted, or its Project
	 * archived, it stays, Missing, and stays so once they are restored or
	 * taken out of the archive (ADRs 0015, 0024, 0025).
	 *
	 * @param string $why how the file was found gone, for the log
	 */
	public function fileGone(Version $version, string $why): void {
		if ($version->getFileGoneAt() === null) {
			if (!$this->projects->isClosed($version->getProjectId()) && !$this->assets->isDeleted($version->getAssetId())) {
				$this->purge($version, $why);
				return;
			}
			$version->setFileGoneAt($this->time->getTime());
			$this->versions->update($version);
		}
		$this->markMissing($version, $why . ' while its Asset or Project is deleted, or its Project archived');
	}

	/**
	 * The file was written again in place under a Version with Comments, so they
	 * may be on another picture now: the Version notes when, and the Members hear
	 * of it, unless it was Deliver's own confirmed replace (ADR 0018).
	 */
	public function overwritten(Version $version, bool $tell): void {
		if ($this->comments->findByVersion($version->getId()) === []) {
			return;
		}
		$version->setOverwrittenAt($this->time->getTime());
		$this->versions->update($version);
		if ($tell) {
			$this->notifications->overwritten($version);
		}
	}

	/**
	 * The file went to the trash: the Version is Missing, its Comments stay (story 18).
	 *
	 * @param string $why what happened to the file, for the log
	 */
	public function markMissing(Version $version, string $why): void {
		if ($version->getState() === Version::STATE_MISSING) {
			return;
		}
		$version->setState(Version::STATE_MISSING);
		$this->versions->update($version);
		$this->logger->info('Deliver marked Version {version} of Asset {asset} (file {file}, Project {project}) Missing: {why}', $this->logContext($version, $why));
		$this->notifications->versionMissing($version);
	}

	/**
	 * Deletes a Version with its Comments, Unseen marks, Approvals, derived media, Captions and Poster Frame, and
	 * its Asset if that was the last Version (stories 4 and 19); its Excerpts lose their Source, and Comments
	 * resolved at it are open again on its Asset (ADR 0026). The file stays.
	 *
	 * @param string $why what made it go, for the log
	 */
	public function purge(Version $version, string $why): void {
		$this->logger->info('Deliver deleted Version {version} of Asset {asset} (file {file}, Project {project}) with its review data: {why}', $this->logContext($version, $why));
		$this->fileLock->release($version);
		$this->media->forget($version->getId());
		$this->captions->forget($version->getId());
		$this->posters->forget($version->getId());
		$commentIds = array_map(static fn ($comment) => $comment->getId(), $this->comments->findByVersion($version->getId()));
		$this->notifications->versionGone($version, $commentIds);
		$this->reactions->deleteByComments($commentIds);
		$this->attachments->deleteByComments($commentIds);
		$this->resolutions->deleteByComments($commentIds);
		$this->resolutions->deleteBy('version_id', $version->getId());
		$this->versions->clearSource($version->getId());
		foreach ($commentIds as $commentId) {
			$this->attachmentFiles->forget($commentId);
		}
		$this->comments->deleteBy('version_id', $version->getId());
		$this->seen->deleteBy('version_id', $version->getId());
		$this->approvals->deleteBy('version_id', $version->getId());
		$assetId = $version->getAssetId();
		$this->versions->delete($version);
		$this->dropIfEmpty($assetId);
	}

	/**
	 * Deletes a Project for good with all its data: its Assets, its Deleted
	 * Assets too, and their review data, its Review Links and its Reviewers.
	 * The files stay where they are, out of Deliver (story 150, ADR 0015).
	 *
	 * @param string $why who or what deletes it, for the log
	 */
	public function deleteProject(Project $project, string $why): void {
		$this->logger->info('Deliver deletes Project {project} for good: {why}', ['project' => $project->getId(), 'why' => $why]);
		foreach ($this->assets->findByProject($project->getId(), true) as $asset) {
			$this->deleteAsset($asset, 'its Project was deleted for good');
		}
		$this->reviewers->deleteByProject($project->getId(), $this->time->getTime());
		$this->mutes->deleteByProject($project->getId());
		$this->members->deleteByProject($project->getId());
		$this->removed->deleteByProject($project->getId());
		foreach ($this->linkRecords->findAllOf($project->getId()) as $link) {
			$this->linkRecords->forget($link);
		}
		$this->branding->forget($project->getId());
		$this->projects->delete($project);
	}

	/**
	 * Deletes an Asset for good with its Versions and their review data; the files stay where they are, in the trash too (ADR 0025)
	 *
	 * @param string $why who or what deletes it, for the log
	 */
	public function deleteAsset(Asset $asset, string $why): void {
		foreach ($this->versions->findByAsset($asset->getId()) as $version) {
			$this->purge($version, $why);
		}
		// One without a Version left, should there be any, goes as well
		$this->dropIfEmpty($asset->getId());
	}

	/** @return array<string, int|string> what a log line about a Version names: where it was, and why it changed */
	private function logContext(Version $version, string $why): array {
		return [
			'version' => $version->getId(),
			'asset' => $version->getAssetId(),
			'file' => $version->getFileId(),
			'project' => $version->getProjectId() ?? 'none',
			'why' => $why,
		];
	}

	private function nextNumber(int $assetId): int {
		$numbers = array_map(
			static fn (Version $version) => $version->getNumber(),
			$this->versions->findByAsset($assetId),
		);
		return $numbers === [] ? 1 : max($numbers) + 1;
	}

	private function dropIfEmpty(int $assetId): void {
		$asset = $this->assets->find($assetId);
		if ($asset !== null && $this->versions->findByAsset($assetId) === []) {
			$this->assets->delete($asset);
			$this->notifications->assetGone($assetId);
		}
	}
}
