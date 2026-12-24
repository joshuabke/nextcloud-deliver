<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCA\Deliver\Db\ApprovalMapper;
use OCA\Deliver\Db\Asset;
use OCA\Deliver\Db\AssetMapper;
use OCA\Deliver\Db\CommentMapper;
use OCA\Deliver\Db\MuteMapper;
use OCA\Deliver\Db\Project;
use OCA\Deliver\Db\ProjectMapper;
use OCA\Deliver\Db\RemovedMapper;
use OCA\Deliver\Db\ReviewLinkMapper;
use OCA\Deliver\Db\Version;
use OCA\Deliver\Db\VersionMapper;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\DB\Exception as DbException;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\Node;
use OCP\Files\NotFoundException;
use OCP\Files\SimpleFS\ISimpleFile;
use OCP\Files\Storage\ISharedStorage;
use OCP\IL10N;
use OCP\IURLGenerator;
use OCP\Share\IShare;
use Psr\Log\LoggerInterface;

/**
 * Projects and their Assets as a Member sees them (ADR 0009). A Project is a
 * collection whose folder is optional; access follows each Version's file,
 * read from Files on every request, so a Project shows each person the
 * Assets whose files they can open. Assets of no Project wait under No
 * Project, id 0, for whoever enabled them.
 */
class ProjectService {
	public const TIMECODE_MODES = ['smpte', 'frames', 'seconds'];
	/** No Project's id, in the API and among the mutes */
	public const NONE = 0;
	/** How long an Archived Project keeps its Proxies, in seconds: an archive by mistake costs none */
	private const ARCHIVED_PROXIES = 30 * 86400;

	public function __construct(
		private ProjectMapper $projects,
		private AssetMapper $assets,
		private VersionMapper $versions,
		private CommentMapper $comments,
		private ApprovalMapper $approvals,
		private MuteMapper $mutes,
		private RemovedMapper $removed,
		private StackService $stacks,
		private DerivedMedia $media,
		private Captions $captions,
		private IRootFolder $root,
		private IURLGenerator $urls,
		private ITimeFactory $time,
		private Members $members,
		private Access $access,
		private Authors $authors,
		private Ffmpeg $ffmpeg,
		private OpenFiles $openFiles,
		private PipelineSettings $settings,
		private NotificationService $notifications,
		private FileLock $fileLock,
		private ProjectFiles $files,
		private ReviewLinkMapper $links,
		private IL10N $l,
		private LoggerInterface $logger,
		private Branding $branding,
		private FrameStill $stills,
		private Posters $posters,
		private FileHome $home,
		private FolderMoves $moves,
	) {
	}

	/**
	 * The Projects a Member can see: a Folder Project whose folder they reach,
	 * one they own, or one with a file they can open; and No Project when it
	 * holds something of theirs.
	 *
	 * @return list<array<string, mixed>>
	 */
	public function listForUser(string $uid): array {
		$home = $this->root->getUserFolder($uid);
		$deleted = $this->deletedAssetCounts($uid);
		$result = [];
		foreach ($this->projects->findAll() as $project) {
			// Listed under Deleted Projects instead (ADR 0015)
			if ($project->isDeleted() || !$this->access->sees($uid, $project)) {
				continue;
			}
			$folder = $this->access->folderOf($project, $home);
			$stacks = $this->visibleStacks($project, $uid, $home, false);
			if ($folder === null && $stacks[0] === [] && $this->access->ownerOf($project) !== $uid && !$this->access->keepsArchive($uid, $project)) {
				continue;
			}
			$listed = $this->serialize($project, $folder, $uid);
			$result[] = $listed + [
				'muted' => $this->mutes->isMuted($project->getId(), $uid),
				'activity' => $this->activity($project, $stacks, $uid),
				// For whoever may restore them, under the Project's menu (story 202)
				'deletedAssets' => $listed['manages'] ? $deleted[$project->getId()] ?? 0 : 0,
				// Its Managers left them; its menu asks again (ADR 0020)
				'keptOutdated' => $listed['manages'] && $project->getKeepOutdated() && array_filter(array_merge(...array_values($stacks[0])), static fn (Version $version) => $version->getProxyOutdated() || $version->getScrubOutdated()) !== [],
			];
		}
		$none = $this->visibleStacks(null, $uid, $home, false);
		if ($none[0] !== [] || isset($deleted[self::NONE])) {
			$result[] = $this->serializeNone() + [
				'muted' => $this->mutes->isMuted(self::NONE, $uid),
				'activity' => $this->activity(null, $none, $uid),
				'deletedAssets' => $deleted[self::NONE] ?? 0,
			];
		}
		return $result;
	}

	/** @return array<int, int> how many Deleted Assets each Project has, by its id; No Project's those of this Member */
	private function deletedAssetCounts(string $uid): array {
		$counts = [];
		foreach ($this->assets->findDeleted() as $asset) {
			$projectId = $asset->getProjectId();
			if ($projectId !== null || $asset->getEnabledBy() === $uid) {
				$counts[$projectId ?? self::NONE] = ($counts[$projectId ?? self::NONE] ?? 0) + 1;
			}
		}
		return $counts;
	}

	/** @throws NotFoundException when the user cannot reach the folder or it is no Folder Project */
	public function getForFolder(string $uid, int $folderId): array {
		$project = $this->projects->findByFolderId($folderId);
		if ($project === null || $project->isDeleted() || !$this->access->sees($uid, $project)) {
			throw new NotFoundException('Folder is not a Project');
		}
		$folder = $this->access->folderOf($project, $this->root->getUserFolder($uid)) ?? throw new NotFoundException('Folder is not a Project');
		return $this->serialize($project, $folder, $uid);
	}

	/**
	 * Whether the browser makes derived media of the videos the Files app
	 * uploads into a folder (ADR 0019, 0023): Auto Intake of the Folder
	 * Project above it takes them in, and the Member manages that Project;
	 * with ffmpeg only their Thumbnail Strip and Waveform. Asked once per
	 * folder, before the upload has a file.
	 *
	 * @return array{proxy: ?array{maxHeight: int, maxBitrate: int, thumbCap: int}, ffmpeg: bool} the Proxy resolution and threshold to make them with, and the Thumbnail Strip cap, null when the browser makes none; whether the server has ffmpeg
	 * @throws NotFoundException the folder is out of reach
	 */
	public function intake(string $uid, int $folderId): array {
		$home = $this->root->getUserFolder($uid);
		$folder = $home->getFirstNodeById($folderId);
		if (!$folder instanceof Folder) {
			throw new NotFoundException('Folder not found');
		}
		$project = $this->projects->findAbove($folder);
		$makes = $project !== null && $project->takesIn()
			&& $this->mayEdit($project, $this->access->folderOf($project, $home), $uid);
		return ['proxy' => $makes ? $this->settings->proxy() : null, 'ffmpeg' => !$this->media->withoutFfmpeg()];
	}

	/**
	 * The Project with the Assets this Member can open, after Auto Intake
	 * looked at its folder and its Missing Versions were looked at again:
	 * deleting from the trash fires no event Deliver can listen to.
	 */
	public function get(string $uid, int $id): array {
		$home = $this->root->getUserFolder($uid);
		if ($id === self::NONE) {
			$this->settleMissing($this->versions->findByAssets(array_map(static fn (Asset $asset) => $asset->getId(), $this->assets->findUnassigned($uid))));
			$stacks = $this->visibleStacks(null, $uid, $home);
			return $this->serializeNone() + [
				'muted' => $this->mutes->isMuted(self::NONE, $uid),
				'davHome' => $this->davHome($uid),
				'assets' => $this->assetTree($stacks, null, null, $home, $uid),
				'notEnabled' => [],
				// At the end of its Assets, as under the Project's menu in the Project list (story 202)
				'deletedAssets' => $this->deletedAssetCounts($uid)[self::NONE] ?? 0,
			];
		}
		[$project, $folder] = $this->visible($uid, $id);
		if ($folder !== null && $project->takesIn()) {
			$this->intakeFolder($project, $folder);
		}
		$this->settleMissing($this->versions->findByProject($project->getId()));
		$stacks = $this->visibleStacks($project, $uid, $home);
		$manages = $this->mayEdit($project, $folder, $uid);
		$serialized = $this->serialize($project, $folder, $uid);
		return $serialized + [
			'muted' => $this->mutes->isMuted($project->getId(), $uid),
			'davHome' => $this->davHome($uid),
			'assets' => $this->assetTree($stacks, $project, $folder, $home, $uid),
			// Shown greyed out under the Assets, to add one by one; nothing joins an Archived Project
			'notEnabled' => $folder === null || $project->isArchived() ? [] : array_map(static fn (File $file) => [
				'fileId' => $file->getId(),
				'name' => $file->getName(),
				'path' => ltrim(substr(dirname($file->getPath()), strlen($folder->getPath())), '/'),
				'mimeType' => $file->getMimetype(),
				// Adding it for review takes Files' write access and Manage
				'canAdd' => Access::canWrite($file) && $manages,
			], $this->looseFiles($project, $folder)),
			'deletedAssets' => $serialized['manages'] ? $this->deletedAssetCounts($uid)[$project->getId()] ?? 0 : 0,
		];
	}

	/** @param Version[] $versions whose Missing ones are restored, or purged when their file is gone for good */
	private function settleMissing(array $versions): void {
		foreach ($versions as $version) {
			if ($version->getState() !== Version::STATE_READY) {
				$this->stacks->check($version);
			}
		}
	}

	/** Mutes or unmutes a Project's notifications, or No Project's, for one Member (story 64) */
	public function setMuted(string $uid, int $id, bool $muted): array {
		if ($id !== self::NONE) {
			$this->visible($uid, $id);
		}
		$this->mutes->set($id, $uid, $muted);
		return ['muted' => $muted];
	}

	/**
	 * Who can be @mentioned on a Version (story 90): whoever can open its file, by name.
	 *
	 * @return list<array{id: string, name: string}>
	 */
	public function members(string $uid, int $versionId): array {
		[$version] = $this->reachVersion($uid, $versionId);
		$names = $this->authors->names($this->members->inReview($version));
		asort($names, SORT_NATURAL | SORT_FLAG_CASE);
		return array_map(static fn (string $id, string $name) => ['id' => $id, 'name' => $name], array_keys($names), array_values($names));
	}

	/**
	 * Turns a folder into a Folder Project, by default with Auto Intake (story 2).
	 *
	 * @throws NotFoundException the user cannot reach the folder
	 * @throws AccessDeniedException the folder is read-only for the user
	 * @throws ProjectConflictException it is not a folder, or Folder Projects would nest
	 */
	public function create(string $uid, int $folderId, bool $autoIntake = true): array {
		$home = $this->root->getUserFolder($uid);
		$folder = $home->getFirstNodeById($folderId) ?? throw new NotFoundException('Folder not found');
		if (!$folder instanceof Folder) {
			throw new ProjectConflictException('Only a folder can become a Folder Project');
		}
		Access::assertWritable($folder);
		$deleted = $this->projects->findByFolderId($folderId);
		if ($deleted?->isDeleted() === true) {
			throw $this->deletedConflict($deleted, $uid, $this->l->t('This folder is a Project already'));
		}
		$this->assertNotNested($uid, $folder);

		$project = $this->insert($uid, $folderId, $folder->getName(), $autoIntake);
		$this->takeFromNoProject($project, $folder, $uid);
		if ($autoIntake) {
			$this->intakeFolder($project, $folder);
		}
		return $this->serialize($project, $folder, $uid);
	}

	/** Assets of No Project with a file in the folder join the Folder Project it becomes, with their review data */
	private function takeFromNoProject(Project $project, Folder $folder, string $uid): void {
		$fileIds = array_map(static fn (File $file) => $file->getId(), iterator_to_array($this->mediaFiles($folder), false));
		$assetIds = array_unique(array_map(static fn (Version $version) => $version->getAssetId(), $this->versions->findByFiles($fileIds)));
		foreach ($assetIds as $assetId) {
			$asset = $this->assets->find($assetId);
			// A Deleted Asset stays where it can be restored
			if ($asset !== null && $asset->getProjectId() === null && !$asset->isDeleted()) {
				$this->stacks->assign($asset, $project, $uid);
			}
		}
	}

	/**
	 * A Project by name, which collects files from anywhere (story 98).
	 *
	 * @throws InvalidRequestException no name
	 */
	public function createNamed(string $uid, string $name): array {
		$name = trim($name);
		if ($name === '' || mb_strlen($name) > 255) {
			throw new InvalidRequestException('A Project needs a name of up to 255 characters');
		}
		return $this->serialize($this->insert($uid, null, $name, false), null, $uid);
	}

	/** @throws ProjectConflictException the folder is already a Project */
	private function insert(string $uid, ?int $folderId, string $name, bool $autoIntake): Project {
		$project = new Project();
		$project->setFolderId($folderId);
		$project->setName($name);
		$project->setOwnerUid($folderId === null ? $uid : ($this->home->ownerOf($folderId) ?? ''));
		$project->setAutoIntake($autoIntake);
		$project->setCreatedAt($this->time->getTime());
		try {
			return $this->projects->insert($project);
		} catch (DbException $e) {
			if ($e->getReason() !== DbException::REASON_UNIQUE_CONSTRAINT_VIOLATION) {
				throw $e;
			}
			throw new ProjectConflictException('This folder is already a Project');
		}
	}

	/**
	 * Changes the settings that are given. Switching Auto Intake off keeps the
	 * Assets it collected (story 3); only a Folder Project has it, and only a
	 * Project without a folder takes a name of its own.
	 *
	 * @param array{accent?: ?string, theme?: ?string, background?: mixed, tint?: ?int, grain?: ?int} $look the look of its Review Links (Branding::setLook)
	 * @throws InvalidRequestException the frame rate is not positive, the timecode mode is unknown, or the setting does not apply
	 */
	public function updateSettings(
		string $uid,
		int $id,
		?bool $autoIntake = null,
		?bool $allowOlder = null,
		?int $fpsNum = null,
		?int $fpsDen = null,
		?string $timecodeMode = null,
		?string $name = null,
		?bool $lockFiles = null,
		?bool $keepOutdated = null,
		array $look = [],
	): array {
		[$project, $folder] = $this->editable($uid, $id);
		Branding::setLook($project, $look);
		if (($fpsNum !== null && $fpsNum < 1) || ($fpsDen !== null && $fpsDen < 1)) {
			throw new InvalidRequestException('A frame rate is a positive fraction');
		}
		if ($timecodeMode !== null && !in_array($timecodeMode, self::TIMECODE_MODES, true)) {
			throw new InvalidRequestException('Timecode is displayed as ' . implode(', ', self::TIMECODE_MODES));
		}
		if ($autoIntake === true && $folder === null) {
			throw new InvalidRequestException('Only a Folder Project takes in its folder');
		}
		if ($name !== null) {
			$name = trim($name);
			if ($folder !== null || $name === '' || mb_strlen($name) > 255) {
				throw new InvalidRequestException('A Folder Project is named after its folder; any other needs a name of up to 255 characters');
			}
			$project->setName($name);
		}
		if ($autoIntake !== null) {
			$project->setAutoIntake($autoIntake);
		}
		if ($allowOlder !== null) {
			$project->setAllowOlder($allowOlder);
		}
		if ($lockFiles !== null) {
			$project->setLockFiles($lockFiles);
		}
		if ($keepOutdated !== null) {
			$project->setKeepOutdated($keepOutdated);
		}
		if ($fpsNum !== null) {
			$project->setFpsNum($fpsNum);
		}
		if ($fpsDen !== null) {
			$project->setFpsDen($fpsDen);
		}
		if ($timecodeMode !== null) {
			$project->setTimecodeMode($timecodeMode);
		}
		$project = $this->projects->update($project);
		if ($lockFiles !== null) {
			$this->syncLocks($id);
		}
		if ($autoIntake === true && $folder !== null) {
			$this->intakeFolder($project, $folder);
		}
		return $this->serialize($project, $folder, $uid);
	}

	/**
	 * Enables one media file for review (story 1), without its folder ever
	 * becoming a Project (ADR 0009). It goes to the Project given, to No
	 * Project for 0, and otherwise to the nearest Folder Project above it,
	 * else to No Project. With an Asset given, it becomes that Asset's next
	 * Version instead, in one step (stories 17 and 131).
	 *
	 * @throws NotFoundException the user cannot reach the file, the Project or the Asset
	 * @throws AccessDeniedException the file or the Asset is read-only for the user
	 * @throws ProjectConflictException it is not a media file
	 * @throws InvalidRequestException the Asset holds another kind of media, or an Asset is given for a new Asset
	 */
	public function enableFile(string $uid, int $fileId, ?int $projectId = null, ?int $assetId = null, bool $newAsset = false): array {
		if ($newAsset && $assetId !== null) {
			throw new InvalidRequestException('A file goes onto an Asset or becomes a new one, not both');
		}
		$file = $this->root->getUserFolder($uid)->getFirstNodeById($fileId) ?? throw new NotFoundException('File not found');
		if (!$file instanceof File || !Reviewable::file($file)) {
			throw new ProjectConflictException('Only a video, audio or picture file can be enabled for review');
		}
		Access::assertWritable($file);
		$this->assertNotHeld($file, $uid);
		if ($newAsset || $assetId !== null) {
			$this->assertMayLeave($uid, $fileId);
		}
		if ($assetId !== null) {
			$asset = $this->assets->find($assetId) ?? throw new NotFoundException('Asset not found');
			$this->assertSameKind($uid, $this->writableAsset($uid, $asset), $file);
			$this->media->readAudioNow($this->stacks->intakeOnto($asset, $file, $uid));
			return $this->assetForFile($uid, $fileId);
		}
		$project = match (true) {
			$projectId === null => $this->projects->findAbove($file),
			$projectId === self::NONE => null,
			default => $this->editable($uid, $projectId)[0],
		};
		// Only a file not in review yet would join the Deleted Project above it; one in review stays where it is
		if ($project?->isDeleted() === true && $this->versions->findByFile($file->getId()) === null) {
			throw $this->deletedConflict($project, $uid, $this->l->t('This file is inside a Project you may not change'));
		}
		// Joining a Project takes Manage there, on top of the file's write access (ADR 0016)
		if ($project !== null && $projectId === null && !$project->isDeleted() && $this->versions->findByFile($file->getId()) === null) {
			$this->editable($uid, $project->getId());
		}
		$this->media->readAudioNow($this->stacks->intake($project, $file, $uid, !$newAsset));
		return $this->assetForFile($uid, $fileId);
	}

	/**
	 * A file in review already leaves its Asset only for who manages that, as stacking and unstacking take it (ADR 0016).
	 *
	 * @throws AccessDeniedException they do not manage the Project it is in, or do not see it
	 */
	private function assertMayLeave(string $uid, int $fileId): void {
		$known = $this->versions->findByFile($fileId);
		if ($known === null) {
			return;
		}
		try {
			$this->writableVersion($uid, $known->getId());
		} catch (NotFoundException|AccessDeniedException) {
			// One answer for every level: that the file is in review is all someone with None learns of it
			throw new AccessDeniedException($this->l->t('This file is already in review in a Project you do not manage, so it stays there. Ask a Member with Manage in that Project to move it.'));
		}
	}

	/**
	 * The Asset of a file, for the Files sidebar.
	 *
	 * @throws NotFoundException the file is not enabled for review
	 */
	public function assetForFile(string $uid, int $fileId): array {
		$file = $this->root->getUserFolder($uid)->getFirstNodeById($fileId);
		$version = $file instanceof File ? $this->versions->findByFile($fileId) : null;
		$asset = $version === null || $this->projects->isDeleted($version->getProjectId()) ? null : $this->assets->find($version->getAssetId());
		if (!$file instanceof File || $version === null || $asset === null || $asset->isDeleted()) {
			throw new NotFoundException('File is not enabled for review');
		}
		$project = $this->projectOf($asset);
		// Someone with no access to the Project learns only that the file is in review (ADR 0016)
		if ($project !== null && !$this->access->sees($uid, $project)) {
			return ['restricted' => true, 'locked' => $this->fileLock->heldByDeliver($file->getId())];
		}
		$grant = $this->access->grantOfFile($uid, $project, $file);
		return [
			'assetId' => $version->getAssetId(),
			'projectId' => $project?->getId() ?? self::NONE,
			'projectName' => $project === null ? null : $this->nameOf($project, $this->root->getUserFolder($uid)),
			'versionId' => $version->getId(),
			'number' => $version->getNumber(),
			'state' => $version->getState(),
			'deliveredBy' => $this->deliveredBy($version),
			'comments' => $this->comments->countByVersions([$version->getId()], true)[$version->getId()] ?? 0,
			// Files says only who locked it (ADR 0018)
			'locked' => $this->fileLock->heldByDeliver($file->getId()),
			'archived' => $project?->isArchived() ?? false,
			// Auto Intake holds the file while it lies in the Folder Project's folder
			'autoIntake' => $project !== null && $project->getAutoIntake() && $this->projects->findAbove($file)?->getId() === $project->getId(),
			// Manage its Asset: enable and disable it, stack it
			'manages' => $grant->manages(),
			'access' => $grant->toArray(),
			// Without ffmpeg the browser that uploaded the audio decodes its Waveform from the file it holds (ADR 0012); a WAV's comes from its PCM here
			'waveformFromBrowser' => $version->getWaveformState() === DerivedMedia::STATE_NONE
				&& str_starts_with($file->getMimeType(), 'audio/')
				&& !DerivedMedia::isWav($version)
				&& $this->media->withoutFfmpeg(),
			// Without ffmpeg the browser that uploaded a WAV measures its loudness from the file it holds (A9)
			'loudnessFromBrowser' => $this->media->wavLoudnessFromBrowser($version),
		];
	}

	/**
	 * Puts an Asset into a Project, or into No Project for 0, without moving
	 * a file (ADR 0009). Needs write access to the Asset's newest file.
	 *
	 * @throws NotFoundException the Asset or the Project is out of reach
	 */
	public function assign(string $uid, int $assetId, int $projectId): array {
		$asset = $this->assets->find($assetId) ?? throw new NotFoundException('Asset not found');
		$this->writableAsset($uid, $asset);
		$project = $projectId === self::NONE ? null : $this->editable($uid, $projectId)[0];
		$asset = $this->stacks->assign($asset, $project, $uid);
		return ['id' => $asset->getId(), 'projectId' => $asset->getProjectId() ?? self::NONE];
	}

	/**
	 * A Member's Viewer for one Version, with their Access level in its Project.
	 *
	 * @return array{0: Viewer, 1: Version}
	 * @throws NotFoundException the Version is gone or out of reach
	 */
	public function viewerForVersion(string $uid, int $versionId): array {
		[$version, , $grant] = $this->reachVersion($uid, $versionId);
		return [Viewer::member($uid, $grant, (bool)$this->settingsOf($version)->getAllowOlder()), $version];
	}

	/**
	 * A Version whose derived media the Member may see: not where Nextcloud
	 * hides the content of the share they reach its file through, or, once that is gone, what they see the Version by.
	 *
	 * @throws NotFoundException the Version is gone, out of reach, or its content hidden from them
	 */
	public function contentOf(string $uid, int $versionId): Version {
		[$version, $file, , $by] = $this->reachVersion($uid, $versionId);
		if (($file ?? $by) !== null && !self::viewable($file ?? $by)) {
			throw new NotFoundException('Version not found');
		}
		return $version;
	}

	/**
	 * A Version with its original as the Member reaches it, where they may
	 * download it: a Frame of it is a picture of the file (story 192)
	 *
	 * @return array{0: Version, 1: ?File} no file where it is gone or may only be viewed
	 * @throws NotFoundException the Version is gone or out of reach
	 */
	public function downloadableOriginal(string $uid, int $versionId): array {
		[$version, $file] = $this->reachVersion($uid, $versionId);
		return [$version, $file !== null && self::downloadable($file) ? $file : null];
	}

	/**
	 * Sets the Version Number, or clears the undo mark of an automatic stack
	 * (stories 13 and 15).
	 *
	 * @throws ProjectConflictException the Version Number is taken
	 */
	public function updateVersion(string $uid, int $versionId, ?int $number, ?bool $autoStacked): array {
		$version = $this->writableVersion($uid, $versionId);
		if ($number !== null) {
			$version = $this->stacks->setNumber($version, $number);
		}
		if ($autoStacked === false) {
			$version = $this->stacks->acknowledge($version);
		}
		return $this->versionPayload($version, $uid);
	}

	/**
	 * Stacks a Version onto another Asset by hand (story 15), bringing it into
	 * that Asset's Project; needs write access to both files.
	 */
	public function stackVersion(string $uid, int $versionId, int $assetId, ?int $number): array {
		$version = $this->writableVersion($uid, $versionId);
		$newest = $this->writableAsset($uid, $this->assets->find($assetId) ?? throw new NotFoundException('Asset not found'));
		$file = $this->root->getUserFolder($uid)->getFirstNodeById($version->getFileId());
		if ($file instanceof File) {
			$this->assertSameKind($uid, $newest, $file);
		}
		$version = $this->stacks->stack($version, $assetId, $number);
		$this->fileLock->sync($version);
		return $this->versionPayload($version, $uid);
	}

	/** Moves a Version into an Asset of its own; also undoes an automatic stack (stories 13 and 16) */
	public function unstackVersion(string $uid, int $versionId): array {
		return $this->versionPayload($this->stacks->unstack($this->writableVersion($uid, $versionId)), $uid);
	}

	/**
	 * A Version this Member may see, with its file as they see it and what they
	 * may do with its review. The file decides which they see (ADR 0009), their
	 * Access level in the Project what they do (ADR 0016); a Missing Version,
	 * whose file is in the trash, is seen by whoever sees the rest of its Stack,
	 * or its Project.
	 *
	 * @return array{0: Version, 1: ?File, 2: Grant, 3: ?Node} of a Missing Version also the file or folder it is seen by, null for whoever owns its Project or enabled it, or keeps it in the archive
	 * @throws NotFoundException the Version is gone or out of reach, or its Project is kept from this Member
	 */
	private function reachVersion(string $uid, int $versionId): array {
		$version = $this->versions->find($versionId) ?? throw new NotFoundException('Version not found');
		// Nobody opens what a Deleted Project or a Deleted Asset holds (ADR 0015, 0025)
		if ($this->projects->isDeleted($version->getProjectId()) || $this->assets->isDeleted($version->getAssetId())) {
			throw new NotFoundException('Version not found');
		}
		$project = $this->projectById($version->getProjectId());
		if (!$this->access->sees($uid, $project)) {
			throw new NotFoundException('Version not found');
		}
		$home = $this->root->getUserFolder($uid);
		$file = Access::nodeIn($home, $version->getFileId());
		if ($file instanceof File) {
			return [$version, $file, $this->access->grantOfFile($uid, $project, $file), null];
		}
		// A file that is there but not theirs stays closed; only a Missing Version has no file to ask
		if ($version->getState() === Version::STATE_READY) {
			throw new NotFoundException('Version not found');
		}
		foreach ($this->versions->findByAsset($version->getAssetId()) as $sibling) {
			$other = Access::nodeIn($home, $sibling->getFileId());
			if ($other instanceof File) {
				return [$version, null, $this->access->grantOfFile($uid, $project, $other), $other];
			}
		}
		if ($project === null) {
			$asset = $this->assets->find($version->getAssetId()) ?? throw new NotFoundException('Version not found');
			if ($asset->getEnabledBy() === $uid) {
				return [$version, null, $this->access->grant($uid, null, true, static fn () => true), null];
			}
			throw new NotFoundException('Version not found');
		}
		$folder = $this->access->folderOf($project, $home);
		if ($folder !== null || $this->access->ownerOf($project) === $uid || $this->access->keepsArchive($uid, $project)) {
			return [$version, null, $this->access->projectGrant($uid, $project, $folder), $folder];
		}
		throw new NotFoundException('Version not found');
	}

	/**
	 * Which of many Versions this Member reaches, as reachVersion() decides
	 * for one, without opening every file: one whose file they open, looked
	 * up folder by folder (#64), or a Missing one as reachVersion() finds it.
	 * None of a Deleted Project or of one where they have None.
	 *
	 * @param Version[] $versions
	 * @return array<int, true> by Version id
	 */
	public function reachable(string $uid, array $versions): array {
		$sees = [];
		$ready = [];
		$missing = [];
		foreach ($versions as $version) {
			$projectId = $version->getProjectId();
			$sees[$projectId ?? self::NONE] ??= !$this->projects->isDeleted($projectId) && $this->access->sees($uid, $this->projectById($projectId));
			if (!$sees[$projectId ?? self::NONE]) {
				continue;
			}
			if ($version->getState() === Version::STATE_READY) {
				$ready[] = $version;
			} else {
				$missing[] = $version;
			}
		}
		$open = $this->openFiles->among($this->root->getUserFolder($uid), array_map(static fn (Version $version) => $version->getFileId(), $ready));
		$reached = [];
		foreach ($ready as $version) {
			if (isset($open[$version->getFileId()])) {
				$reached[$version->getId()] = true;
			}
		}
		foreach ($missing as $version) {
			try {
				$this->reachVersion($uid, $version->getId());
				$reached[$version->getId()] = true;
			} catch (NotFoundException) {
				// Seen by nothing of theirs
			}
		}
		return $reached;
	}

	private function projectById(?int $id): ?Project {
		try {
			return $id === null ? null : $this->projects->find($id);
		} catch (DoesNotExistException) {
			return null;
		}
	}

	/** @throws AccessDeniedException they do not manage the Project this Version is in */
	public function writableVersion(string $uid, int $versionId): Version {
		[$version, , $grant] = $this->reachVersion($uid, $versionId);
		if (!$grant->manages()) {
			throw new AccessDeniedException('Manage is required');
		}
		return $version;
	}

	/** @throws InvalidRequestException the file is another kind of media than the Version's */
	private function assertSameKind(string $uid, Version $version, File $file): void {
		$other = $this->root->getUserFolder($uid)->getFirstNodeById($version->getFileId());
		if ($other instanceof File && Reviewable::kind($file->getMimetype()) !== Reviewable::kind($other->getMimetype())) {
			throw new InvalidRequestException('A Version Stack holds one kind of media: video, audio or stills');
		}
	}

	/** @throws AccessDeniedException they do not manage the Project of the Asset's newest Version */
	private function writableAsset(string $uid, Asset $asset): Version {
		$newest = $this->versions->findNewest($asset->getId()) ?? throw new NotFoundException('Asset not found');
		return $this->writableVersion($uid, $newest->getId());
	}

	/**
	 * Sets or clears an Asset's Due Date (story 93). A new date earns new reminders.
	 *
	 * @param ?string $dueDate YYYY-MM-DD, or null for none
	 * @throws InvalidRequestException not a calendar day
	 */
	public function setDueDate(string $uid, int $assetId, ?string $dueDate): array {
		$asset = $this->assets->find($assetId) ?? throw new NotFoundException('Asset not found');
		$this->writableAsset($uid, $asset);
		if ($dueDate !== null) {
			$day = \DateTimeImmutable::createFromFormat('!Y-m-d', $dueDate);
			if ($day === false || $day->format('Y-m-d') !== $dueDate) {
				throw new InvalidRequestException('A Due Date is a day like 2026-10-31');
			}
		}
		if ($asset->getDueDate() !== $dueDate) {
			$asset->setDueDate($dueDate);
			$asset->setDueReminded(null);
			$this->assets->update($asset);
		}
		return ['id' => $asset->getId(), 'dueDate' => $asset->getDueDate()];
	}

	/** Regenerates the derived media of a Version (story 80) */
	public function regenerate(string $uid, int $versionId): array {
		$version = $this->writableVersion($uid, $versionId);
		$this->media->regenerate($version->getId());
		return $this->versionPayload($this->versions->find($versionId) ?? $version, $uid);
	}

	/**
	 * Has ffmpeg make the Outdated Proxies of a Project anew, or takes that back
	 * (ADR 0020): of every Version whose file is there and that this Member
	 * manages, as each is made or handed in alone
	 *
	 * @throws ProjectConflictException the server has no ffmpeg: a browser makes them
	 */
	public function remakeOutdated(string $uid, int $id, bool $remake): array {
		[$project] = $this->editable($uid, $id);
		foreach ($this->versions->findByProject($project->getId()) as $version) {
			if (!$version->getProxyOutdated() && !$version->getScrubOutdated()) {
				continue;
			}
			try {
				[$version, $file, $grant] = $this->reachVersion($uid, $version->getId());
			} catch (NotFoundException) {
				continue;
			}
			if (!$file instanceof File || !$grant->manages()) {
				continue;
			}
			$remake ? $this->media->remake($version, (int)$file->getSize()) : $this->media->stopRemaking($version);
		}
		return [];
	}

	/** How far the uploading browser has got with a Proxy, where the server has no ffmpeg (ADR 0019) */
	public function proxyProgress(string $uid, int $versionId, int $percent): array {
		$version = $this->writableVersion($uid, $versionId);
		$this->media->proxyProgress($version, $percent);
		return [];
	}

	/** A browser's pass without a Proxy is still at the Version (story 201) */
	public function passProgress(string $uid, int $versionId): array {
		$this->media->passProgress($this->writableVersion($uid, $versionId));
		return [];
	}

	/**
	 * A Proxy handed in: made by a browser where the server has no ffmpeg
	 * (ADR 0019), or by hand with and without ffmpeg (ADR 0020), uploaded
	 * next to the Version's file as for a replace; the upload goes whether
	 * the Proxy is taken or refused.
	 *
	 * @throws InvalidRequestException the upload is not a file of its own next to the Version's file, or no Proxy of it
	 */
	public function giveProxy(string $uid, int $versionId, int $uploadId, bool $converted = false): array {
		return $this->handIn($uid, $versionId, $uploadId, fn (Version $version, File $file, File $upload) => $this->media->acceptProxy($version, $file, $upload, $converted));
	}

	/** The Scrub Proxy a browser made where the server has no ffmpeg (#169), handed in as a Proxy is */
	public function giveScrub(string $uid, int $versionId, int $uploadId): array {
		return $this->handIn($uid, $versionId, $uploadId, $this->media->acceptScrub(...));
	}

	/**
	 * Hands an upload next to the Version's file to `$accept`; the upload goes
	 * whether it is taken or refused. Needs Manage.
	 *
	 * @param callable(Version, File, File): void $accept takes the Version, its file and the upload
	 * @throws InvalidRequestException the upload is not a file of its own next to the Version's file
	 */
	private function handIn(string $uid, int $versionId, int $uploadId, callable $accept): array {
		[$version, $file, $grant] = $this->reachVersion($uid, $versionId);
		if (!$grant->manages()) {
			throw new AccessDeniedException('Manage is required');
		}
		$upload = $this->root->getUserFolder($uid)->getFirstNodeById($uploadId);
		if (!$file instanceof File || !$upload instanceof File) {
			throw new NotFoundException('File not found');
		}
		if ($upload->getId() === $file->getId() || $upload->getParent()->getId() !== $file->getParent()->getId() || $this->versions->findByFile($upload->getId()) !== null) {
			throw new InvalidRequestException('The upload must be a file of its own next to the Version\'s file');
		}
		if (!$upload->isDeletable()) {
			throw new AccessDeniedException('Deleting the upload is not allowed');
		}
		try {
			$accept($version, $file, $upload);
		} finally {
			$upload->delete();
		}
		return [];
	}

	/** Removes a Proxy handed in, so ffmpeg or a browser makes the next (ADR 0020) */
	public function removeProxy(string $uid, int $versionId): array {
		[$version, $file, $grant] = $this->reachVersion($uid, $versionId);
		if (!$grant->manages()) {
			throw new AccessDeniedException('Manage is required');
		}
		$this->media->removeProxy($version, $file instanceof File ? (int)$file->getSize() : 0);
		return [];
	}

	/**
	 * The Thumbnail Strip a browser made with the Proxy (ADR 0019), base64
	 * WebP or JPEG; needs Manage, as the Proxy does.
	 */
	public function giveThumbs(string $uid, int $versionId, string $image, int $every, int $count): array {
		$version = $this->writableVersion($uid, $versionId);
		$bytes = base64_decode($image, true);
		if ($bytes === false) {
			throw new InvalidRequestException('The image is not base64');
		}
		$this->media->acceptThumbs($version, $bytes, $every, $count);
		return [];
	}

	/** What a Member's browser decoded where the server has no ffmpeg (ADR 0003), or for a video before ffmpeg (ADR 0023) */
	public function giveWaveform(string $uid, int $versionId, mixed $peaks, int $rate, int $durationFrames, mixed $loudness = null, ?string $etag = null): array {
		[$version, $file] = $this->reachVersion($uid, $versionId);
		$writes = $file !== null && Access::canWrite($file);
		// A WAV's loudness alone, from the browser that uploaded it (A9): only from whoever may write its file
		if ($peaks === null && $loudness !== null) {
			if (!$writes) {
				throw new AccessDeniedException('Only whoever may write the file hands in its loudness');
			}
			return $this->versionPayload($this->media->acceptWavLoudness($version, $loudness, $etag), $uid);
		}
		// Peaks are a picture anyone who sees the Version may hand in; loudness is a claim people act on, so only whoever may write its file hands that in, else it is left out
		if (!$writes) {
			$loudness = null;
		}
		return $this->versionPayload($this->media->acceptWaveform($version, $peaks, $rate, $durationFrames, $loudness, $etag, $writes), $uid);
	}

	/**
	 * Captions in one language for a Version (#54), uploaded next to the
	 * Version's file as for a Proxy; the upload goes whether they are taken
	 * or refused.
	 *
	 * @throws InvalidRequestException the upload is not a file of its own next to the Version's file, or no Captions
	 */
	public function giveCaptions(string $uid, int $versionId, int $uploadId, string $language): array {
		$this->handIn($uid, $versionId, $uploadId, function (Version $version, File $file, File $upload) use ($language): void {
			if ($upload->getSize() > Captions::MAX_BYTES) {
				throw new InvalidRequestException('A captions file has at most 1 MB');
			}
			$this->captions->store($version->getId(), $language, $upload->getContent());
		});
		return $this->versionPayload($this->versions->find($versionId) ?? throw new NotFoundException('Version not found'), $uid);
	}

	/** Removes a Version's Captions in one language (#54) */
	public function removeCaptions(string $uid, int $versionId, string $language): array {
		$version = $this->writableVersion($uid, $versionId);
		$this->captions->remove($version->getId(), $language);
		return $this->versionPayload($version, $uid);
	}

	/**
	 * Takes the picture of one of a video Version's Frames, cut by the browser,
	 * as its Poster Frame, which stands for it on cards, lists, its Project's
	 * tile and Review Links (#391)
	 *
	 * @param ?array $upload the form field as IRequest::getUploadedFile() hands it over
	 * @param int $frame the Frame the picture shows
	 * @throws AccessDeniedException they do not manage the Version
	 * @throws InvalidRequestException no video, or no picture fit for it
	 */
	public function setPoster(string $uid, int $versionId, ?array $upload, int $frame): array {
		$version = $this->writableVersion($uid, $versionId);
		$file = $this->root->getFirstNodeById($version->getFileId());
		// Audio, a picture, or a video file that turned out to hold sound only
		if (!$file instanceof File || Reviewable::kind($file->getMimeType()) !== 'video' || ($version->getPlayable() !== null && !$version->getHasVideo())) {
			throw new InvalidRequestException('Only a video has a Poster Frame');
		}
		$this->posters->store($version, $upload, $frame);
		return $this->versionPayload($version, $uid);
	}

	/** Takes a Version's Poster Frame away, so that Nextcloud's preview stands for it again (#391) */
	public function removePoster(string $uid, int $versionId): array {
		$version = $this->writableVersion($uid, $versionId);
		$this->posters->remove($version);
		return $this->versionPayload($version, $uid);
	}

	/**
	 * What the Review view needs for one Version: its Project (or No Project),
	 * its Asset and the Versions of its Stack this Member can see, newest first.
	 *
	 * @throws NotFoundException the Version is gone or out of reach
	 */
	public function versionContext(string $uid, int $versionId): array {
		[$version, $versionFile, $grant] = $this->reachVersion($uid, $versionId);
		$this->media->opened($version);
		$asset = $this->assets->find($version->getAssetId()) ?? throw new NotFoundException('Asset not found');
		$project = $this->projectOf($asset);
		$home = $this->root->getUserFolder($uid);
		$stack = [];
		foreach (array_reverse($this->versions->findByAsset($asset->getId())) as $each) {
			try {
				$stack[] = $this->versionPayload($each, $uid, $this->reachVersion($uid, $each->getId())[2]);
			} catch (NotFoundException) {
				// A Version whose file this Member cannot open stays out of their Stack
			}
		}
		return [
			'versionId' => $versionId,
			// Manage its Asset: Version Numbers, metadata, stacking, resolving
			'manages' => $grant->manages(),
			'access' => $grant->toArray(),
			// Upload a new cut: Files' write access to its file
			'filesWrite' => $versionFile !== null && Access::canWrite($versionFile),
			'project' => $project === null ? $this->serializeNone() : $this->serialize($project, $this->access->folderOf($project, $home), $uid),
			'asset' => ['id' => $asset->getId(), 'name' => $this->stacks->nameOf($asset), 'dueDate' => $asset->getDueDate()],
			'versions' => $stack,
		];
	}

	/** A Member plays the original through their own WebDAV, which serves ranges */
	public function versionPayload(Version $version, string $uid, ?Grant $grant = null): array {
		$grant ??= $this->reachVersion($uid, $version->getId())[2];
		$file = Access::nodeIn($this->root->getUserFolder($uid), $version->getFileId());
		$file = $file instanceof File ? $file : null;
		$media = $this->urls->linkToRoute('deliver.media.show', ['id' => $version->getId(), 'kind' => '__kind__']);
		$bytes = $file === null ? 0 : (int)$file->getSize();
		return $this->describeVersion($version, $this->settingsOf($version), $file === null ? null : $this->davUrl($uid, $file), $media)
			+ [
				'mimeType' => $file?->getMimeType(),
				// A local copy of the original is taken for it by size and date (the browser cannot read its checksum)
				'fileSize' => $file === null ? null : $bytes,
				'fileModified' => $file?->getMTime(),
				// Whether the picture may leave as a file, a Frame of it too (#396): Files' download right on the share
				'canDownload' => $file !== null && self::downloadable($file),
				// Where the server cuts that Frame out of the original itself, `__frame__` standing for it (story 192)
				'frameUrl' => $file !== null && self::downloadable($file) && $this->stills->offered($version, $file)
					? $this->urls->linkToRoute('deliver.media.frame', ['id' => $version->getId(), 'frame' => '__frame__'])
					: null,
				'manages' => $grant->manages(),
				'deliveredBy' => $this->deliveredBy($version),
				'createdAt' => $version->getCreatedAt(),
				// Read again before a browser makes what the Version lacks, its Proxy too (ADR 0019), as another may have meanwhile (#168)
				'derivedFromBrowser' => $file === null ? [] : $this->media->fromBrowser($version, $bytes),
				'outdated' => $file === null ? [] : $this->media->outdated($version, $bytes),
				'playUrl' => $this->playUrl($version, $file === null ? null : $this->davUrl($uid, $file)),
			];
	}

	/**
	 * The lightest file there is, which the browser reads to make what is
	 * missing (#168); never an Outdated Proxy, nor one nobody has looked at
	 * yet, as its pictures would be passed on and count as right (ADR 0020)
	 *
	 * @param ?string $original where the Version's file is served, null while Missing
	 */
	private function playUrl(Version $version, ?string $original): ?string {
		return $version->getProxyState() === DerivedMedia::STATE_READY && $version->getProxyOutdated() === false
			? $this->urls->linkToRoute('deliver.media.show', ['id' => $version->getId(), 'kind' => 'proxy'])
			: $original;
	}

	/** Who delivered the Version, for Members only; null when nobody's request did */
	private function deliveredBy(Version $version): ?array {
		$uid = $version->getDeliveredBy();
		return $uid === null ? null : $this->authors->of($uid, null);
	}

	/** The Member's WebDAV home, under which paths with a leading slash lie, for uploads there */
	private function davHome(string $uid): string {
		return $this->urls->getAbsoluteURL('/remote.php/dav/files/' . rawurlencode($uid));
	}

	private function davUrl(string $uid, File $file): ?string {
		$relative = $this->root->getUserFolder($uid)->getRelativePath($file->getPath());
		if ($relative === null) {
			return null;
		}
		$path = implode('/', array_map('rawurlencode', explode('/', $relative)));
		return $this->urls->getAbsoluteURL('/remote.php/dav/files/' . rawurlencode($uid) . $path);
	}

	/**
	 * The Project whose settings a Version follows, or a Project with the
	 * defaults for No Project.
	 */
	public function settingsOf(Version $version): Project {
		$asset = $this->assets->find($version->getAssetId());
		return ($asset === null ? null : $this->projectOf($asset)) ?? new Project();
	}

	/**
	 * A Version as both Review views show it, for Members and Reviewers alike.
	 *
	 * @param Project $project whose frame rate counts until the Version is probed
	 * @param ?string $url where the original plays from, if at all
	 * @param string $media the derived-media URL, with `__kind__` standing for the kind
	 * @return array<string, mixed>
	 */
	public function describeVersion(Version $version, Project $project, ?string $url, string $media): array {
		$this->media->lapse($version);
		$link = static fn (string $kind, string $state) => $state === DerivedMedia::STATE_READY
			? str_replace('__kind__', $kind, $media)
			: null;
		$shortSide = $version->getWidth() && $version->getHeight() ? min($version->getWidth(), $version->getHeight()) : null;
		return [
			'id' => $version->getId(),
			'number' => $version->getNumber(),
			'fileId' => $version->getFileId(),
			'name' => $version->getName(),
			'state' => $version->getState(),
			// Nothing makes it playable again while its Project is archived (ADR 0024)
			'archived' => $project->isArchived(),
			'autoStacked' => (bool)$version->getAutoStacked(),
			// When its file was overwritten under Comments, which then are marked as made before (ADR 0018)
			'overwrittenAt' => $version->getOverwrittenAt(),
			// Until ffprobe has run, the Project's frame rate counts the Frames
			'fps' => [
				'num' => $version->getFpsNum() ?? $project->getFpsNum(),
				'den' => $version->getFpsDen() ?? $project->getFpsDen(),
			],
			'startFrame' => $version->getStartFrame() ?? 0,
			// Known once probed; the player uses it before the media element has loaded
			'durationFrames' => $version->getDurationFrames(),
			'dropFrame' => (bool)$version->getDropFrame(),
			// False when browsers cannot play the original, null while nobody knows yet
			'playable' => $version->getPlayable(),
			// Audio without a picture, once ffprobe has looked; null before
			'audioOnly' => $version->getPlayable() === null ? null : !$version->getHasVideo() && (bool)$version->getHasAudio(),
			// A WAV takes its markers as it is; anything else needs ffmpeg to become one
			'wavExport' => DerivedMedia::isWav($version) || $this->ffmpeg->available(),
			'width' => $version->getWidth(),
			'height' => $version->getHeight(),
			// The short side in pixels, as in "1080p"
			'resolution' => $shortSide,
			'url' => $url,
			// The Frame that stands for it on cards, lists and Review Links, with its picture; null for Nextcloud's preview (#391)
			'poster' => $version->getPosterAt() === null ? null : ['frame' => $version->getPosterFrame(), 'url' => Posters::url($version, $media)],
			// Shown in the player on request, never in Compare (#54)
			'captions' => array_map(
				static fn (string $language) => ['language' => $language, 'url' => str_replace('__kind__', 'captions-' . $language, $media)],
				$this->captions->languages($version->getId()),
			),
			'derived' => [
				'proxy' => [
					'state' => $version->getProxyState(),
					'url' => $link('proxy', $version->getProxyState()),
					'resolution' => $shortSide === null ? null : min($shortSide, $this->settings->proxy()['maxHeight']),
				],
				'thumbs' => [
					'state' => $version->getThumbsState(),
					'url' => $link('thumbs', $version->getThumbsState()),
					'index' => $link('thumbsIndex', $version->getThumbsState()),
				],
				'waveform' => ['state' => $version->getWaveformState(), 'url' => $link('waveform', $version->getWaveformState())],
				// Only for hover previews on the timeline (#169)
				'scrub' => ['state' => $version->getScrubState(), 'url' => $link('scrub', $version->getScrubState())],
				'progress' => $this->progress($version),
				'error' => $version->getDerivedError(),
			],
		];
	}

	/** @return ?int how far the derived media of a Version has got, in percent; null when nothing is running */
	private function progress(Version $version): ?int {
		$states = [$version->getProxyState(), $version->getThumbsState(), $version->getWaveformState()];
		return in_array(DerivedMedia::STATE_RUNNING, $states, true) ? $this->media->progress($version) : null;
	}

	/**
	 * Takes an Asset out of Deliver with its Versions and their review data;
	 * the files stay (story 4).
	 *
	 * @throws AccessDeniedException the newest file is read-only for this user
	 */
	public function disableAsset(string $uid, int $assetId): void {
		$asset = $this->assets->find($assetId) ?? throw new NotFoundException('Asset not found');
		$this->writableAsset($uid, $asset);
		foreach ($this->versions->findByAsset($assetId) as $version) {
			// Removed, its files stay out of the Auto Intake of the Folder Project they lie in, whichever Project held them (story 132)
			$file = Access::nodeIn($this->root, $version->getFileId());
			// One out of reach lies in a folder nobody can tell now, most likely its own Project's
			$above = $file === null ? $this->projectOf($asset) : $this->projects->findAbove($file);
			if ($above?->getFolderId() !== null) {
				$this->removed->mark($above->getId(), $version->getFileId());
			}
			$this->stacks->purge($version, 'its Asset was taken out of Deliver');
		}
	}

	/**
	 * Deletes an Asset together with its files: every Version's file goes to
	 * the trash of Files, and the Asset becomes a Deleted Asset with its
	 * review data, out of sight but under Deleted Assets of its Project,
	 * rather than staying behind as Missing (stories 141 and 202, ADR 0025).
	 *
	 * @throws AccessDeniedException a file of it would not go to the trash
	 * @throws InvalidRequestException its files are to go to a trash there is none of
	 */
	public function deleteAsset(string $uid, int $assetId): void {
		$asset = $this->assets->find($assetId) ?? throw new NotFoundException('Asset not found');
		$this->writableAsset($uid, $asset);
		$home = $this->root->getUserFolder($uid);
		$doomed = $kept = [];
		$unseen = 0;
		// Every file is checked before anything goes, so a refusal leaves the Asset whole
		foreach ($this->versions->findByAsset($assetId) as $version) {
			$file = null;
			if ($version->getState() !== Version::STATE_MISSING) {
				$this->assertTrash($uid, true);
				$file = $home->getFirstNodeById($version->getFileId());
				if (!$file instanceof File) {
					// Named only to whoever can open it (ADR 0009)
					$unseen++;
				} elseif (!$this->files->goesToTrash($file, $uid)) {
					$kept[] = $file->getName();
				}
			}
			$doomed[] = [$version, $file];
		}
		if ($unseen > 0) {
			$kept[] = $this->l->n('%n file you cannot open', '%n files you cannot open', $unseen);
		}
		if ($kept !== []) {
			throw new AccessDeniedException($this->l->t('Nothing was deleted, as these files cannot go to the trash: %s. You may not delete them, someone else has locked them, or they are too large for the trash. "Remove" takes the Asset out of Deliver with its Comments and keeps the files.', [implode(', ', $kept)]));
		}
		// Deleted first, so that the trash tells nobody of each file and finds nothing to lock or make
		$asset->setDeletedAt($this->time->getTime());
		$asset->setDeletedBy($uid);
		$this->assets->update($asset);
		foreach ($doomed as [$version]) {
			$this->notifications->versionGone($version, array_map(static fn ($comment) => $comment->getId(), $this->comments->findByVersion($version->getId())));
		}
		$this->notifications->assetGone($assetId);
		foreach ($doomed as [$version, $file]) {
			if ($file === null) {
				continue;
			}
			// Released first, so that no lock stays behind on the file in the trash
			$this->fileLock->release($version);
			try {
				$this->files->toTrash($file);
			} catch (\Throwable $e) {
				$this->logger->warning('Deliver could not send a file of Asset ' . $assetId . ' to the trash', ['exception' => $e]);
				// One that cannot go after all takes back what went before it
				$this->bringBack($uid, $asset);
				throw new AccessDeniedException($this->l->t('Files did not move %s to the trash, so the Asset was not deleted.', [$file->getName()]), previous: $e);
			}
		}
	}

	/**
	 * The Deleted Assets of a Project, or of this Member's No Project, for
	 * whoever may restore them: whoever manages the Project (story 202)
	 *
	 * @return array{assets: list<array<string, mixed>>, days: int}
	 * @throws NotFoundException the Project is out of reach
	 * @throws AccessDeniedException the user may not change it
	 */
	public function listDeletedAssets(string $uid, int $projectId): array {
		if ($projectId !== self::NONE) {
			$this->editable($uid, $projectId);
		}
		$days = $this->keptDays();
		$listed = [];
		foreach (array_reverse($this->assets->findDeleted()) as $asset) {
			if (($asset->getProjectId() ?? self::NONE) !== $projectId || ($projectId === self::NONE && $asset->getEnabledBy() !== $uid)) {
				continue;
			}
			$versions = $this->versions->findByAsset($asset->getId());
			$listed[] = [
				'id' => $asset->getId(),
				'name' => $this->stacks->nameOf($asset),
				'versions' => count($versions),
				'comments' => array_sum($this->comments->countByVersions(array_map(static fn (Version $version) => $version->getId(), $versions), true)),
				'deletedAt' => $asset->getDeletedAt(),
				'deletedBy' => $this->authors->of($asset->getDeletedBy(), null)['name'],
				'goesAt' => (int)$asset->getDeletedAt() + $days * 86400,
			];
		}
		return ['assets' => $listed, 'days' => $days];
	}

	/**
	 * Brings a Deleted Asset back to its Project with all its review data,
	 * and its files from this Member's trash of Files; a Version whose file
	 * is gone for good stays Missing, one in somebody else's trash comes back
	 * when they restore it (story 202, ADR 0025)
	 *
	 * @throws NotFoundException no such Deleted Asset, or not one the user may change
	 */
	public function restoreAsset(string $uid, int $assetId): void {
		$this->bringBack($uid, $this->deletedAsset($uid, $assetId));
	}

	private function bringBack(string $uid, Asset $asset): void {
		$versions = $this->versions->findByAsset($asset->getId());
		$this->files->untrash($uid, array_map(static fn (Version $version) => $version->getFileId(), $versions));
		// Those whose file is deleted for good by now are found while the Asset still keeps them
		foreach ($versions as $version) {
			$this->stacks->check($version);
		}
		$asset->setDeletedAt(null);
		$asset->setDeletedBy(null);
		$this->assets->update($asset);
		foreach ($this->versions->findByAsset($asset->getId()) as $version) {
			$this->fileLock->sync($version);
		}
	}

	/** Deletes a Deleted Asset for good with all its review data; its files stay where they are, in the trash too (story 202) */
	public function deleteAssetForGood(string $uid, int $assetId): void {
		$this->stacks->deleteAsset($this->deletedAsset($uid, $assetId), 'a Member deleted it for good');
	}

	/** Deletes for good the Deleted Assets kept for as long as the admin set (story 202) */
	public function purgeDeletedAssets(): void {
		$until = $this->time->getTime() - $this->keptDays() * 86400;
		foreach ($this->assets->findDeleted() as $asset) {
			if ((int)$asset->getDeletedAt() > $until) {
				continue;
			}
			// One that fails stays for the next run, and holds up neither the others nor the scan
			try {
				$this->stacks->deleteAsset($asset, 'it was deleted more than ' . $this->keptDays() . ' days ago');
			} catch (\Throwable $e) {
				$this->logger->error('Could not delete the Deleted Asset ' . $asset->getId() . ' for good', ['exception' => $e]);
			}
		}
	}

	/**
	 * A Deleted Asset this Member may restore: one of a Project they manage,
	 * or of their own No Project. Those of a Deleted Project wait for its restore.
	 *
	 * @throws NotFoundException no such Deleted Asset, or not one the user may change
	 */
	private function deletedAsset(string $uid, int $assetId): Asset {
		$asset = $this->assets->find($assetId);
		if ($asset === null || !$asset->isDeleted()) {
			throw new NotFoundException('Asset not found');
		}
		$projectId = $asset->getProjectId();
		if ($projectId === null) {
			if ($asset->getEnabledBy() !== $uid) {
				throw new NotFoundException('Asset not found');
			}
			return $asset;
		}
		try {
			$this->editable($uid, $projectId);
		} catch (AccessDeniedException) {
			// Only whoever may change it knows of it
			throw new NotFoundException('Asset not found');
		}
		return $asset;
	}

	/**
	 * Deletes a Project: it becomes a Deleted Project, whole, until it is
	 * restored or goes for good (ADR 0015). Refused while it holds an Asset
	 * the Member may not change, since its data would go with the rest. Its
	 * files go to the trash of Files with it where the Member says so.
	 *
	 * @param ?\Closure(Project): list<string> $keepers who may restore it too once its files are gone (ProjectMembers::keepers())
	 * @return list<string> the names of files that were to go and did not
	 * @throws AccessDeniedException the user may not change this Project, or one of its Assets
	 * @throws InvalidRequestException its files are to go to a trash there is none of
	 */
	public function delete(string $uid, int $id, bool $trashFiles = false, ?\Closure $keepers = null): array {
		$project = $this->access->asInUse(fn () => $this->whole($uid, $id));
		$this->assertTrash($uid, $trashFiles);
		// From the archive those it had stay
		$kept = $project->isArchived() || $keepers === null ? null : $keepers($project);
		$project->setDeletedAt($this->time->getTime());
		$project->setDeletedBy($uid);
		$this->projects->update($project);
		foreach ($this->versions->findByProject($id) as $version) {
			$this->fileLock->release($version);
		}
		$this->close($id);
		// Last, so that nobody hears of each file and none is locked any more
		$failed = $trashFiles ? $this->files->trash($uid, $id) : [];
		if ($kept !== null) {
			$this->keepWith($project, $kept);
		}
		return $failed;
	}

	/**
	 * Who may do without the files of a Project just closed. Noted only once
	 * the files it takes along are in the trash, as from then on each that
	 * goes asks Files who still reaches it (ProjectMembers::leaves()).
	 *
	 * @param list<string> $keepers
	 */
	private function keepWith(Project $project, array $keepers): void {
		$project->setKeepers($keepers);
		$this->projects->update($project);
	}

	/**
	 * Archives a Project: it can only be read until it is taken out again,
	 * its Review Links are closed, and its review data outlasts its files,
	 * which go to the trash of Files with it where the Member says so
	 * (ADR 0024); the others stay locked. Whoever may delete it may archive it.
	 *
	 * @param ?\Closure(Project): list<string> $keepers who keep it in sight once its files are gone (ProjectMembers::keepers())
	 * @return list<string> the names of files that were to go and did not
	 * @throws AccessDeniedException the user may not change this Project, or one of its Assets
	 * @throws InvalidRequestException its files are to go to a trash there is none of
	 */
	public function archive(string $uid, int $id, bool $trashFiles = false, ?\Closure $keepers = null): array {
		$project = $this->whole($uid, $id);
		$this->assertTrash($uid, $trashFiles);
		$kept = $keepers === null ? [] : $keepers($project);
		$project->setArchivedAt($this->time->getTime());
		$project->setArchivedBy($uid);
		$this->projects->update($project);
		$this->close($id);
		$failed = [];
		if ($trashFiles) {
			// The locks stay in the archive, but not on what goes to the trash; what stays is locked again
			foreach ($this->versions->findByProject($id) as $version) {
				$this->fileLock->release($version);
			}
			$failed = $this->files->trash($uid, $id);
			$this->syncLocks($id);
		}
		$this->keepWith($project, $kept);
		foreach ($this->versions->findByProject($id) as $version) {
			if ($version->getState() === Version::STATE_MISSING) {
				$this->media->abandon($version);
			}
		}
		return $failed;
	}

	/** Takes a Project out of the archive with its Review Links paused, for a Member to switch on again; Proxies it lost meanwhile are made again */
	public function unarchive(string $uid, int $id): array {
		[$project, $folder] = $this->access->asInUse(fn () => $this->editable($uid, $id));
		// Those whose file is deleted for good by now are found while the archive still keeps them; in use already, as from another Member's stale page, this check would purge them
		if ($project->isArchived()) {
			foreach ($this->versions->findByProject($id) as $version) {
				$this->stacks->check($version);
			}
			foreach ($this->links->findAllOf($id) as $link) {
				$link->setReview(false);
				$this->links->update($link);
			}
		}
		$project->setArchivedAt(null);
		$project->setArchivedBy(null);
		$project->setKeepers(null);
		$this->projects->update($project);
		$this->syncLocks($id);
		foreach ($this->versions->findByProject($id) as $version) {
			$this->media->resume($version);
		}
		return $this->serialize($project, $folder, $uid);
	}

	/** Archived Projects lose their Proxies after a while; their Thumbnail Strips and Waveforms stay (ADR 0024) */
	private function dropArchivedProxies(): void {
		foreach ($this->projects->findArchived() as $project) {
			if ((int)$project->getArchivedAt() > $this->time->getTime() - self::ARCHIVED_PROXIES) {
				continue;
			}
			foreach ($this->versions->findByProject($project->getId()) as $version) {
				try {
					$this->media->dropProxies($version);
				} catch (\Throwable $e) {
					$this->logger->error('Could not delete the Proxies of Version ' . $version->getId(), ['exception' => $e]);
				}
			}
		}
	}

	/** @throws InvalidRequestException files are to go to the trash and Files has none, so they would be gone for good */
	private function assertTrash(string $uid, bool $trashFiles): void {
		if ($trashFiles && !$this->files->trashAvailable($uid)) {
			throw new InvalidRequestException($this->l->t('There is no trash in Files to send the files to.'));
		}
	}

	/**
	 * A Project of which this Member may change every Asset, so that deleting
	 * or archiving it takes none of them away from somebody else.
	 *
	 * @throws AccessDeniedException the user may not change this Project, or one of its Assets
	 */
	private function whole(string $uid, int $id): Project {
		[$project] = $this->editable($uid, $id);
		$refused = [];
		$unseen = 0;
		foreach ($this->assets->findByProject($id) as $asset) {
			try {
				$this->writableAsset($uid, $asset);
			} catch (AccessDeniedException) {
				$refused[] = $this->stacks->nameOf($asset);
			} catch (NotFoundException) {
				// Named only to whoever can open them (ADR 0009)
				$unseen++;
			}
		}
		if ($unseen > 0) {
			$refused[] = $this->l->n('%n Asset you cannot open', '%n Assets you cannot open', $unseen);
		}
		if ($refused !== []) {
			throw new AccessDeniedException($this->l->t('You may not change every Asset of this Project: %s. Move them to another Project or remove them first.', [implode(', ', $refused)]));
		}
		return $project;
	}

	/** A Project just deleted or archived: the notifications about it are dismissed */
	private function close(int $id): void {
		foreach ($this->versions->findByProject($id) as $version) {
			$this->notifications->versionGone($version, array_map(static fn ($comment) => $comment->getId(), $this->comments->findByVersion($version->getId())));
		}
		foreach ($this->assets->findByProject($id) as $asset) {
			$this->notifications->assetGone($asset->getId());
		}
	}

	/**
	 * What sending the files of a Project to the trash would take
	 *
	 * @return array{trash: bool, count: int, size: int, kept: list<string>, unseen: int} see ProjectFiles::summary()
	 * @throws AccessDeniedException the user may not change this Project
	 */
	public function files(string $uid, int $id): array {
		$this->access->asInUse(fn () => $this->editable($uid, $id));
		return $this->files->summary($uid, $id);
	}

	/**
	 * The Deleted Projects this Member may restore: those they could change (story 148)
	 *
	 * @return array{projects: list<array<string, mixed>>, days: int}
	 */
	public function listDeleted(string $uid): array {
		$home = $this->root->getUserFolder($uid);
		$days = $this->keptDays();
		$listed = [];
		foreach (array_reverse($this->projects->findDeleted()) as $project) {
			if (!$this->mayChangeDeleted($project, $home, $uid)) {
				continue;
			}
			$listed[] = [
				'id' => $project->getId(),
				'name' => $this->nameOf($project, $home),
				'deletedAt' => $project->getDeletedAt(),
				'deletedBy' => $this->authors->of($project->getDeletedBy(), null)['name'],
				'goesAt' => (int)$project->getDeletedAt() + $days * 86400,
			];
		}
		return ['projects' => $listed, 'days' => $days];
	}

	/** Brings a Deleted Project back with all its review data, its Review Links as they were; Versions whose file is gone stay Missing */
	public function restore(string $uid, int $id): void {
		$project = $this->deletedEditable($uid, $id);
		// Those whose file is deleted for good by now are found while their Project still keeps them
		foreach ($this->versions->findByProject($id) as $version) {
			$this->stacks->check($version);
		}
		$project->setDeletedAt(null);
		$project->setDeletedBy(null);
		if (!$project->isArchived()) {
			$project->setKeepers(null);
		}
		$this->projects->update($project);
		$this->syncLocks($id);
	}

	/** Sets or lifts the locks of a Project's files to match its setting and its Comments */
	private function syncLocks(int $projectId): void {
		foreach ($this->versions->findByProject($projectId) as $version) {
			$this->fileLock->sync($version);
		}
	}

	/**
	 * Gives the Project the logo of its Review Links, in place of the one it had (story 199)
	 *
	 * @param ?array $upload the form field as IRequest::getUploadedFile() hands it over
	 * @throws AccessDeniedException the user does not manage the Project
	 * @throws InvalidRequestException no PNG, JPEG or WebP, or too large
	 */
	public function setLogo(string $uid, int $id, ?array $upload): array {
		[$project, $folder] = $this->editable($uid, $id);
		$this->branding->storeLogo($project, $upload);
		return $this->serialize($this->projects->update($project), $folder, $uid);
	}

	/** @throws AccessDeniedException the user does not manage the Project */
	public function removeLogo(string $uid, int $id): array {
		[$project, $folder] = $this->editable($uid, $id);
		$this->branding->removeLogo($project);
		return $this->serialize($this->projects->update($project), $folder, $uid);
	}

	/** @throws NotFoundException the Member does not see the Project, or it has no logo */
	public function logo(string $uid, int $id): ISimpleFile {
		return $this->branding->logo($this->visible($uid, $id)[0]);
	}

	/** Deletes a Deleted Project for good, with all its data (story 150) */
	public function deleteForGood(string $uid, int $id): void {
		$this->stacks->deleteProject($this->deletedEditable($uid, $id), 'a Member deleted it for good');
	}

	/** Deletes for good the Deleted Projects kept for as long as the admin set (story 151) */
	public function purgeDeleted(): void {
		$until = $this->time->getTime() - $this->keptDays() * 86400;
		foreach ($this->projects->findDeleted() as $project) {
			if ((int)$project->getDeletedAt() > $until) {
				continue;
			}
			// One that fails stays for the next run, and holds up neither the others nor the scan
			try {
				$this->stacks->deleteProject($project, 'it was deleted more than ' . $this->keptDays() . ' days ago');
			} catch (\Throwable $e) {
				$this->logger->error('Could not delete the Deleted Project ' . $project->getId() . ' for good', ['exception' => $e]);
			}
		}
	}

	private function keptDays(): int {
		return (int)$this->settings->get()['deletedDays'];
	}

	/**
	 * @throws NotFoundException no such Deleted Project, or not one the user may change
	 */
	private function deletedEditable(string $uid, int $id): Project {
		try {
			$project = $this->projects->find($id);
		} catch (DoesNotExistException) {
			throw new NotFoundException('Project not found');
		}
		// Only whoever may change it knows of it
		if (!$project->isDeleted() || !$this->mayChangeDeleted($project, $this->root->getUserFolder($uid), $uid)) {
			throw new NotFoundException('Project not found');
		}
		return $project;
	}

	/**
	 * Whoever wants a file of a Deleted Project, or its folder, back in review
	 * is offered its restore, or deleting it for good first (story 149), if
	 * they may change it; anyone else hears only what they are refused.
	 */
	private function deletedConflict(Project $project, string $uid, string $otherwise): ProjectConflictException {
		$home = $this->root->getUserFolder($uid);
		if (!$this->mayChangeDeleted($project, $home, $uid)) {
			return new ProjectConflictException($otherwise);
		}
		$name = $this->nameOf($project, $home);
		return new ProjectConflictException(
			$this->l->t('This belongs to the deleted Project "%s". Restore it, or delete it for good to start afresh.', [$name]),
			'deleted',
			['projectId' => $project->getId(), 'projectName' => $name],
		);
	}

	/** @throws ProjectConflictException a Deleted Asset, or a Deleted or Archived Project, holds the file */
	private function assertNotHeld(File $file, string $uid): void {
		$version = $this->versions->findByFile($file->getId());
		$projectId = $version?->getProjectId();
		// Restored by hand from the trash of Files, it waits for its Asset's restore (story 202)
		if ($version !== null && !$this->projects->isDeleted($projectId) && $this->assets->isDeleted($version->getAssetId())) {
			throw new ProjectConflictException($this->l->t('This file belongs to a deleted Asset. Restore it under Deleted Assets at the end of its Project or in its menu in the Project list, or delete it for good there.'));
		}
		if ($this->projects->isArchived($projectId) && !$this->projects->isDeleted($projectId)) {
			throw new ProjectConflictException($this->l->t('This file belongs to an archived Project. Unarchive the Project first.'));
		}
		if ($this->projects->isDeleted($projectId)) {
			throw $this->deletedConflict($this->projects->find((int)$projectId), $uid, $this->l->t('This file belongs to a Project you may not change'));
		}
	}

	/**
	 * For the periodic scan: Deleted Projects and Deleted Assets whose time is up go for good,
	 * Archived Projects lose their Proxies when theirs is,
	 * Auto Intake looks at every Folder Project's
	 * folder, a Folder Project whose folder was deleted for good keeps its
	 * Assets without a folder (story 11), and every Version's file is looked
	 * at wherever it lies (stories 18 and 19).
	 */
	public function scanAll(): void {
		$this->purgeDeleted();
		$this->purgeDeletedAssets();
		$this->dropArchivedProxies();
		// One that fails waits for the next run, and holds up neither the others nor what the scan does next
		foreach ($this->projects->findAll() as $project) {
			try {
				$this->scanFolder($project);
			} catch (\Throwable $e) {
				$this->logger->error('Could not look at the folder of Project ' . $project->getId(), ['exception' => $e]);
			}
		}
		$versions = $this->versions->findAll();
		foreach ($versions as $version) {
			try {
				$this->stacks->check($version);
			} catch (\Throwable $e) {
				$this->logger->error('Could not look at the file of Version ' . $version->getId(), ['exception' => $e]);
			}
		}
		$this->fileLock->lockExisting($versions);
		foreach ($this->projects->findAll() as $project) {
			try {
				$this->settle($project);
			} catch (\Throwable $e) {
				$this->logger->error('Could not settle whose Project ' . $project->getId() . ' is', ['exception' => $e]);
			}
		}
	}

	/** A Folder Project's folder as the scan finds it: gone for good, renamed, with somebody else, or with new files for Auto Intake */
	private function scanFolder(Project $project): void {
		$folderId = $project->getFolderId();
		if ($folderId === null) {
			return;
		}
		// Out of reach is not deleted: an external storage that does not answer, or one cron cannot log in to, is still in the file cache
		if (!$this->home->exists($folderId)) {
			$project->setFolderId(null);
			$project->setAutoIntake(false);
			$this->projects->update($project);
			return;
		}
		// Its owner's own copy, not a share of it and not the trash; who that is counts on once the folder is gone
		$folder = $this->home->node($folderId);
		if ($folder !== null) {
			$this->moves->settle($project);
		}
		$owner = $this->access->ownerOf($project);
		$project->setName($folder?->getName() ?? $project->getName());
		$project->setOwnerUid($owner ?? '');
		// Writes only what changed
		$this->projects->update($project);
		if ($folder instanceof Folder && $project->takesIn()) {
			$this->intakeFolder($project, $folder);
		}
	}

	/**
	 * A Project nobody has once its folder is gone or moved (Access::isOwnerless()):
	 * it gets the owner Access finds for it, and waits without one while there
	 * is none. With its folder deleted for good and nothing at all left in it,
	 * no Deleted Asset and no Missing Version either, it goes.
	 */
	private function settle(Project $project): void {
		if (!$this->access->isOwnerless($project)) {
			return;
		}
		if ($project->getFolderId() === null && $this->assets->findByProject($project->getId(), true) === []) {
			$this->stacks->deleteProject($project, 'its folder is gone, nobody owns it and nothing is left in it');
			return;
		}
		$owner = $this->access->heirOf($project, array_values(array_filter($this->versions->fileIdsOf($project->getId()), $this->home->exists(...))));
		if ($owner !== null) {
			$project->setOwnerUid($owner);
			$this->projects->update($project);
			$this->access->forget($project);
		}
	}

	/**
	 * A Project this Member can see, with its folder where they reach it.
	 *
	 * @return array{0: Project, 1: ?Folder}
	 * @throws NotFoundException no such Project, or nothing of it in reach
	 */
	public function visible(string $uid, int $id): array {
		try {
			$project = $this->projects->find($id);
		} catch (DoesNotExistException) {
			throw new NotFoundException('Project not found');
		}
		if ($project->isDeleted() || !$this->access->sees($uid, $project)) {
			throw new NotFoundException('Project not found');
		}
		$home = $this->root->getUserFolder($uid);
		$folder = $this->access->folderOf($project, $home);
		if ($folder === null && $this->access->ownerOf($project) !== $uid && !$this->access->keepsArchive($uid, $project) && $this->visibleStacks($project, $uid, $home, false)[0] === []) {
			throw new NotFoundException('Project not found');
		}
		return [$project, $folder];
	}

	/**
	 * A Project this Member may change: one they manage (ADR 0016).
	 *
	 * @return array{0: Project, 1: ?Folder}
	 * @throws AccessDeniedException the user may not change it
	 */
	public function editable(string $uid, int $id): array {
		[$project, $folder] = $this->visible($uid, $id);
		if (!$this->mayEdit($project, $folder, $uid)) {
			throw new AccessDeniedException($project->isArchived()
				? $this->l->t('This Project is archived and can only be read. Unarchive it first.')
				: 'Only a Member with Manage changes a Project');
		}
		return [$project, $folder];
	}

	private function mayChangeDeleted(Project $project, Folder $home, string $uid): bool {
		return $this->access->asInUse(fn () => $this->mayEdit($project, $this->access->folderOf($project, $home), $uid));
	}

	/**
	 * Who may change a Project: whoever manages it. A Deleted or Archived one
	 * only as far as they still reach something of it, so that an entry on its
	 * own gives nothing, nor does having deleted or archived it; without its
	 * folder and its files, that is its owner and its keepers (ADR 0015, 0024).
	 */
	private function mayEdit(Project $project, ?Folder $folder, string $uid): bool {
		return $this->access->projectGrant($uid, $project, $folder)->manages()
			&& (!$project->isClosed() || $folder !== null || $this->access->ownerOf($project) === $uid || $this->opensAFile($project, $uid) || $this->access->keeps($uid, $project));
	}

	private function opensAFile(Project $project, string $uid): bool {
		$fileIds = array_map(static fn (Version $version) => $version->getFileId(), $this->versions->findByProject($project->getId()));
		return $this->openFiles->among($this->root->getUserFolder($uid), $fileIds) !== [];
	}

	/**
	 * The Project's Review Links and Reviewers are for Members with Share (ADR 0016, 0017).
	 *
	 * @throws NotFoundException no such Project, a Deleted Project or one the Member does not see
	 * @throws AccessDeniedException they have no Share, or Files lets them reshare nothing of it
	 */
	public function assertShare(string $uid, int $id): void {
		[$project, $folder] = $this->visible($uid, $id);
		if (!$this->access->projectGrant($uid, $project, $folder)->share) {
			throw new AccessDeniedException('Only a Member with Share manages the Review Links and Reviewers of a Project');
		}
	}

	private function projectOf(Asset $asset): ?Project {
		$projectId = $asset->getProjectId();
		if ($projectId === null) {
			return null;
		}
		try {
			return $this->projects->find($projectId);
		} catch (DoesNotExistException) {
			return null;
		}
	}

	private function nameOf(Project $project, Folder $home): string {
		return $this->access->folderOf($project, $home)?->getName() ?? $project->getName() ?? '';
	}

	/** Whether the file may leave as a file: a share can allow viewing but not downloading, as Files' own view-only check reads it */
	public static function downloadable(Node $node): bool {
		return self::shareOf($node)?->canDownload() ?? true;
	}

	/** Whether its content may be seen at all: where an admin allows no viewing without download, a share without downloads hides it, as WebDAV and previews do */
	public static function viewable(Node $node): bool {
		return self::shareOf($node)?->canSeeContent() ?? true;
	}

	/**
	 * Whether a Review Link the user makes takes the file: Files lets them share
	 * it, as Nextcloud would reshare it (ADR 0010). Not on an external storage
	 * whose "Enable sharing" is off, which is how files_external makes them.
	 */
	public static function linkable(File $file): bool {
		return $file->isShareable() && self::viewable($file);
	}

	/** The share the user reaches the node through; null for their own files */
	private static function shareOf(Node $node): ?IShare {
		$storage = $node->getStorage();
		if (!$storage->instanceOfStorage(ISharedStorage::class)) {
			return null;
		}
		/** @var ISharedStorage $storage */
		return $storage->getShare();
	}

	/**
	 * A Folder Project never contains or sits inside another (story 10).
	 * Checked in the requester's tree and in the owner's: a received share
	 * hides what is above it, and a share moved into a folder hides that folder
	 * from its owner.
	 */
	private function assertNotNested(string $uid, Folder $folder): void {
		$this->assertNotNestedIn($uid, $this->root->getUserFolder($uid), $folder);
		$owner = $folder->getOwner();
		if ($owner === null) {
			return;
		}
		$ownerFolder = $this->root->getUserFolder($owner->getUID());
		$owned = $ownerFolder->getFirstNodeById($folder->getId());
		if ($owned instanceof Folder && $owned->getPath() !== $folder->getPath()) {
			$this->assertNotNestedIn($uid, $ownerFolder, $owned);
		}
	}

	private function assertNotNestedIn(string $uid, Folder $top, Folder $folder): void {
		for ($path = dirname($folder->getPath()); str_starts_with($path, $top->getPath()); $path = dirname($path)) {
			$above = $this->projects->findByFolderId($this->root->get($path)->getId());
			if ($above !== null) {
				// A Deleted Project still holds its folder, and is offered back (story 149)
				$refused = $this->l->t('This folder is inside a Project already');
				throw $above->isDeleted() ? $this->deletedConflict($above, $uid, $refused) : new ProjectConflictException($refused);
			}
		}
		$prefix = $folder->getPath() . '/';
		foreach ($this->projects->findAll() as $other) {
			$otherFolderId = $other->getFolderId();
			$node = $otherFolderId === null ? null : Access::nodeIn($top, $otherFolderId);
			if ($node !== null && str_starts_with($node->getPath(), $prefix)) {
				$refused = $this->l->t('This folder contains a Project already');
				throw $other->isDeleted() ? $this->deletedConflict($other, $uid, $refused) : new ProjectConflictException($refused);
			}
		}
	}

	/**
	 * Auto Intake: every media file in the folder that no Project holds yet
	 * becomes an Asset. Subfolders that are Folder Projects of their own are
	 * skipped. Moves, the trash and deletion are the listener's and the
	 * periodic check's.
	 * ponytail: walks the whole folder on every read; rely on the listener and the periodic scan once folders get big
	 */
	private function intakeFolder(Project $project, Folder $folder): void {
		foreach ($this->looseFiles($project, $folder, true) as $file) {
			$this->stacks->intake($project, $file);
		}
	}

	/** @return \Generator<File> */
	private function mediaFiles(Folder $folder): \Generator {
		foreach (Access::listingOf($folder) as $node) {
			if ($node instanceof Folder) {
				if ($this->projects->findByFolderId($node->getId()) === null) {
					yield from $this->mediaFiles($node);
				}
			} elseif ($node instanceof File && Reviewable::file($node)) {
				yield $node;
			}
		}
	}

	/**
	 * The media files under a node that no Project holds, by path. With Auto
	 * Intake on, only those a Member removed; for the intake itself, all but
	 * those.
	 *
	 * @return list<File>
	 */
	private function looseFiles(Project $project, Node $node, bool $forIntake = false): array {
		$removed = $forIntake || $project->getAutoIntake() ? array_flip($this->removed->fileIds($project->getId())) : null;
		if ($removed === [] && !$forIntake) {
			return [];
		}
		$files = match (true) {
			$node instanceof Folder => iterator_to_array($this->mediaFiles($node), false),
			$node instanceof File && Reviewable::file($node) => [$node],
			default => [],
		};
		$known = array_flip(array_map(
			static fn (Version $version) => $version->getFileId(),
			$this->versions->findByFiles(array_map(static fn (File $file) => $file->getId(), $files)),
		));
		$loose = array_values(array_filter($files, static fn (File $file) => !isset($known[$file->getId()]) && ($removed === null || isset($removed[$file->getId()]) !== $forIntake)));
		usort($loose, static fn (File $a, File $b) => strcmp($a->getPath(), $b->getPath()));
		return $loose;
	}

	/**
	 * The Version Stacks of a Project, or of a Member's No Project, as far as
	 * this Member can open their files; a Missing Version comes along with
	 * the rest of its Stack.
	 *
	 * @param bool $nodes whether to open the files, for their paths and rights; without, only which ones the Member can open is looked up, folder by folder (#64)
	 * @return array{0: array<int, non-empty-list<Version>>, 1: list<int>, 2: array<int, File>, 3: array<int, Version>} the Stacks by Asset id, newest Version first; all their Version ids; the files this Member opens, by Version id, when asked for; each Asset's newest Version, shown or not
	 */
	private function visibleStacks(?Project $project, string $uid, Folder $home, bool $nodes = true): array {
		$versions = $project === null
			? $this->versions->findByAssets(array_map(static fn (Asset $asset) => $asset->getId(), $this->assets->findUnassigned($uid)))
			: $this->versions->findByProject($project->getId());
		// Who sees the Project as a whole sees Stacks whose files are all Missing too: its folder's Members, who owns it, and who keeps it in the archive
		$whole = $project === null || $this->access->ownerOf($project) === $uid || $this->access->folderOf($project, $home) !== null || $this->access->keepsArchive($uid, $project);
		$byAsset = [];
		$files = [];
		$openable = $nodes ? [] : $this->openFiles->among($home, array_map(static fn (Version $version) => $version->getFileId(), $versions));
		$opens = [];
		foreach ($versions as $version) {
			if ($nodes) {
				$file = Access::nodeIn($home, $version->getFileId());
				if ($file instanceof File) {
					$files[$version->getId()] = $file;
					$opens[$version->getId()] = true;
				}
			} elseif (isset($openable[$version->getFileId()])) {
				$opens[$version->getId()] = true;
			}
			$byAsset[$version->getAssetId()][] = $version;
		}
		$versionsByAsset = [];
		$versionIds = [];
		foreach ($byAsset as $assetId => $stack) {
			$open = array_values(array_filter($stack, static fn (Version $version) => isset($opens[$version->getId()])));
			if ($open === [] && !$whole) {
				continue;
			}
			$shown = array_values(array_filter($stack, static fn (Version $version) => isset($opens[$version->getId()]) || $version->getState() !== Version::STATE_READY));
			if ($shown !== []) {
				$versionsByAsset[$assetId] = $shown;
				array_push($versionIds, ...array_map(static fn (Version $version) => $version->getId(), $shown));
			}
		}
		return [$versionsByAsset, $versionIds, $files, array_map(static fn (array $stack) => $stack[0], $byAsset)];
	}

	/**
	 * The Assets with their Version Stacks, newest Version first. A path is
	 * relative to a Folder Project's folder for files inside it, and from the
	 * Member's home with a leading slash for every other file.
	 *
	 * @param array{0: array<int, non-empty-list<Version>>, 1: list<int>, 2: array<int, File>, 3: array<int, Version>} $stacks
	 * @return list<array<string, mixed>>
	 */
	private function assetTree(array $stacks, ?Project $project, ?Folder $folder, Folder $home, string $uid): array {
		[$versionsByAsset, $versionIds, $files, $newestByAsset] = $stacks;
		$commentCounts = $this->comments->countByVersions($versionIds, true);
		$approvalCounts = $this->approvals->countByVersions($versionIds);
		$unseen = $this->comments->countUnseenByVersions($versionIds, $uid);
		$latestComments = $this->comments->latestByVersions($versionIds);
		$remaking = $this->media->remaking(array_merge(...array_values($versionsByAsset)));
		$result = [];
		foreach ($this->assets->findByIds(array_keys($versionsByAsset)) as $asset) {
			$stack = $versionsByAsset[$asset->getId()];
			$versions = [];
			$path = null;
			foreach ($stack as $version) {
				$file = $files[$version->getId()] ?? null;
				// A browser that stopped reporting on its Proxy shows here too, so its fallback appears
				$this->media->lapse($version);
				if ($file !== null && $path === null) {
					$path = $this->pathOf($file, $folder, $home);
				}
				$bytes = $file === null ? 0 : (int)$file->getSize();
				$anew = $remaking[$version->getId()] ?? null;
				$versions[] = [
					'id' => $version->getId(),
					'number' => $version->getNumber(),
					'fileId' => $version->getFileId(),
					'state' => $version->getState(),
					'name' => $version->getName(),
					'mimeType' => $file?->getMimeType(),
					// To download and rename the newest one through WebDAV; null while Missing, and for the older ones
					'url' => $file === null || $version !== $stack[0] ? null : $this->davUrl($uid, $file),
					'createdAt' => $version->getCreatedAt(),
					'deliveredBy' => $this->deliveredBy($version),
					// The card's runtime, once probed
					'durationFrames' => $version->getDurationFrames(),
					'fps' => ['num' => $version->getFpsNum(), 'den' => $version->getFpsDen()],
					'autoStacked' => (bool)$version->getAutoStacked(),
					'comments' => $commentCounts[$version->getId()] ?? 0,
					'unseen' => $unseen[$version->getId()] ?? 0,
					'approvals' => $approvalCounts[$version->getId()],
					'playUrl' => $this->playUrl($version, $file === null ? null : $this->davUrl($uid, $file)),
					// Once ready, the card scrubs through it, and takes from it the still Nextcloud does not render (#169)
					'scrubUrl' => $version->getScrubState() === DerivedMedia::STATE_READY
						? $this->urls->linkToRoute('deliver.media.show', ['id' => $version->getId(), 'kind' => 'scrub'])
						: null,
					// Its Poster Frame, which the card shows in place of Nextcloud's preview (#391)
					'posterUrl' => Posters::url($version, $this->urls->linkToRoute('deliver.media.show', ['id' => $version->getId(), 'kind' => '__kind__'])),
					// Queued or running derived media, or the probe not done yet, with the running job's progress; while none runs, the card says what the queue waits for (#328)
					'processing' => array_intersect(
						[$version->getProxyState(), $version->getThumbsState(), $version->getWaveformState()],
						[DerivedMedia::STATE_QUEUED, DerivedMedia::STATE_RUNNING],
					) === [] && !$this->unread($version) ? $anew : [
						'progress' => $this->progress($version),
						'running' => in_array(DerivedMedia::STATE_RUNNING, [$version->getProxyState(), $version->getThumbsState(), $version->getWaveformState()], true),
					],
					// Its card says so, and a Member with write access starts it again (story 140); a failed probe leaves only its error
					'processingFailed' => in_array(
						DerivedMedia::STATE_FAILED,
						[$version->getProxyState(), $version->getThumbsState(), $version->getWaveformState()],
						true,
					) || ($version->getPlayable() === null && $version->getDerivedError() !== null),
					'fileSize' => $file === null ? null : $bytes,
					'fileModified' => $file?->getMTime(),
					// Without ffmpeg, a Member with Manage may make what it lacks in the browser, its Proxy too (ADR 0019), in one pass (#168)
					'derivedFromBrowser' => $file === null ? [] : $this->media->fromBrowser($version, $bytes),
					// A Member with Manage may hand in a Proxy where it gets one, and remove one handed in (ADR 0020)
					'takesProxy' => $file !== null && $this->media->takesProxy($version, $bytes),
					'proxyHandedIn' => (bool)$version->getProxyHandedIn(),
					// What an earlier Deliver made in a browser and may show the next picture (ADR 0020), and whether ffmpeg makes it anew right now
					'outdated' => $file === null ? [] : $this->media->outdated($version, $bytes),
					'remaking' => $anew !== null,
				];
			}
			$newestFile = $files[$newestByAsset[$asset->getId()]->getId()] ?? null;
			$opened = array_values(array_filter(array_map(static fn (Version $version) => $files[$version->getId()] ?? null, $stack)));
			$manages = $this->managesAsset($uid, $project, $newestByAsset[$asset->getId()], $files);
			$result[] = [
				'id' => $asset->getId(),
				'name' => $this->stacks->nameOf($asset),
				'path' => $path ?? '',
				'parentId' => $asset->getParentId(),
				'dueDate' => $asset->getDueDate(),
				// Manage its Stack, set its Due Date, assign it: Manage in its Project, taken from its newest Version
				'manages' => $manages,
				// Upload a new Version, rename it, delete it: Files' write access to its newest file
				'filesWrite' => $newestFile !== null && Access::canWrite($newestFile),
				// Left out of this Member's Review Links, as ReviewLink takes them: Files lets them share none of its files
				'offLinks' => $opened !== [] && array_filter($opened, self::linkable(...)) === [],
				// For sorting: when its first Version arrived, and when anything last happened on it
				'createdAt' => min(array_map(static fn (Version $version) => $version->getCreatedAt(), $stack)),
				'lastActivity' => max(array_map(
					static fn (Version $version) => max($version->getCreatedAt(), $latestComments[$version->getId()] ?? 0),
					$stack,
				)),
				'versions' => $versions,
			];
		}
		usort($result, static fn (array $a, array $b) => [$a['path'], $a['name']] <=> [$b['path'], $b['name']]);
		return $result;
	}

	/**
	 * Managing an Asset takes its newest Version, as writableAsset does: a
	 * Member of an older one alone only reads it, and where the newest file is
	 * Missing, who manages the Project manages the Asset, as in its own view.
	 *
	 * @param array<int, File> $files the files this Member opens, by Version id
	 */
	private function managesAsset(string $uid, ?Project $project, Version $newest, array $files): bool {
		$file = $files[$newest->getId()] ?? null;
		if ($file !== null || $newest->getState() === Version::STATE_READY) {
			return $file !== null && $this->access->grantOfFile($uid, $project, $file)->manages();
		}
		try {
			return $this->reachVersion($uid, $newest->getId())[2]->manages();
		} catch (NotFoundException) {
			return false;
		}
	}

	private function pathOf(File $file, ?Folder $folder, Folder $home): string {
		return ($folder === null ? null : self::folderPath($file, $folder)) ?? $home->getRelativePath(dirname($file->getPath())) ?? '/';
	}

	/**
	 * The folder of a file inside another folder, relative to it, '' right in
	 * it; null where the file lies elsewhere. A Review Link shows no more than
	 * this, never the Member's own folders.
	 */
	public static function folderPath(File $file, Folder $folder): ?string {
		$dir = dirname($file->getPath());
		return $dir === $folder->getPath() || str_starts_with($dir, $folder->getPath() . '/')
			? ltrim(substr($dir, strlen($folder->getPath())), '/')
			: null;
	}

	/**
	 * A Project's state at a glance, for its tile in the Project list: its
	 * Unseen Comments, what waits for changes, the next Due Date, the latest
	 * activity and the newest video for a picture.
	 *
	 * @param array{0: array<int, non-empty-list<Version>>, 1: list<int>, 2: array<int, File>, 3: array<int, Version>} $stacks
	 * @return array<string, mixed>
	 */
	private function activity(?Project $project, array $stacks, string $uid): array {
		[$versionsByAsset, $versionIds] = $stacks;
		$newest = array_values(array_map(static fn (array $stack) => $stack[0], $versionsByAsset));
		$approvals = $this->approvals->countByVersions(array_map(static fn (Version $version) => $version->getId(), $newest));
		$dueDates = [];
		foreach ($this->assets->findByIds(array_keys($versionsByAsset)) as $asset) {
			$dueDates[$asset->getId()] = $asset->getDueDate();
		}
		$changes = 0;
		$nextDue = null;
		foreach ($newest as $version) {
			$decided = $approvals[$version->getId()];
			$changes += $decided['changes'] > 0 ? 1 : 0;
			$due = $dueDates[$version->getAssetId()] ?? null;
			if ($due !== null && !ApprovalService::isApproved($decided) && ($nextDue === null || $due < $nextDue)) {
				$nextDue = $due;
			}
		}
		// The latest arrival first, for the tile's picture
		usort($newest, static fn (Version $a, Version $b) => $b->getCreatedAt() <=> $a->getCreatedAt());
		$videos = array_filter($newest, static fn (Version $version) => $version->getState() === Version::STATE_READY && $version->getHasVideo());
		$latestComments = $this->comments->latestByVersions($versionIds);
		return [
			'assets' => count($newest),
			'unseenComments' => array_sum($this->comments->countUnseenByVersions($versionIds, $uid)),
			'changes' => $changes,
			'nextDue' => $nextDue,
			'lastActivity' => max($project?->getCreatedAt() ?? 0, ($newest[0] ?? null)?->getCreatedAt() ?? 0, ...array_values($latestComments)),
			'still' => (array_values($videos)[0] ?? null)?->getFileId(),
			// That Version's Poster Frame, shown in place of Nextcloud's preview (#391)
			'poster' => ($tile = array_values($videos)[0] ?? null) === null ? null : Posters::url($tile, $this->urls->linkToRoute('deliver.media.show', ['id' => $tile->getId(), 'kind' => '__kind__'])),
		];
	}

	private function serialize(Project $project, ?Folder $folder, string $uid): array {
		$grant = $this->access->projectGrant($uid, $project, $folder);
		return [
			'id' => $project->getId(),
			'folderId' => $project->getFolderId(),
			'name' => $folder?->getName() ?? $project->getName() ?? '',
			'path' => $folder?->getPath(),
			'none' => false,
			// Change its settings, rename or remove it: Manage (ADR 0016)
			'manages' => $grant->manages(),
			// Upload into its folder: Files' write access
			'filesWrite' => $folder !== null && Access::canWrite($folder),
			'access' => $grant->toArray(),
			// Whether somebody owns it: where nobody does, Manage gives Share and Approve too (ADR 0016)
			'owned' => $this->access->ownerOf($project) !== null,
			// What someone newly given access in Files starts with: files, view or none
			'newcomers' => $project->newcomersSetting(),
			'autoIntake' => (bool)$project->getAutoIntake(),
			'allowOlder' => (bool)$project->getAllowOlder(),
			'lockFiles' => $project->locksFiles(),
			// Whether its Outdated Proxies are left as they are, so that nobody is asked about them (ADR 0020)
			'keepOutdated' => (bool)$project->getKeepOutdated(),
			// The setting means something only where Nextcloud can lock
			'lockAvailable' => $this->fileLock->available(),
			'fps' => ['num' => $project->getFpsNum(), 'den' => $project->getFpsDen()],
			'timecodeMode' => $project->getTimecodeMode(),
			'createdAt' => $project->getCreatedAt(),
			'archivedAt' => $project->getArchivedAt(),
			'archivedBy' => $project->isArchived() ? $this->authors->of($project->getArchivedBy(), null)['name'] : null,
			// Take it out of the archive, or delete it: whoever manages it when in use
			'unarchives' => $project->isArchived() && $this->access->asInUse(fn () => $this->mayEdit($project, $folder, $uid)),
			// How its Review Links look (story 199)
			'branding' => Branding::serialize($project, $this->urls->linkToRoute('deliver.media.logo', ['id' => $project->getId()])),
		];
	}

	/** No Project, with the defaults its Assets follow; its name is the client's to translate */
	private function serializeNone(): array {
		$defaults = new Project();
		return [
			'id' => self::NONE,
			'folderId' => null,
			'name' => '',
			'path' => null,
			'none' => true,
			'manages' => false,
			'filesWrite' => false,
			'access' => (new Grant(Grant::MANAGE, true, true))->toArray(),
			'owned' => true,
			'newcomers' => Project::NEWCOMERS_FILES,
			'autoIntake' => false,
			'allowOlder' => false,
			// No Project always locks files in review
			'lockFiles' => true,
			'keepOutdated' => false,
			'lockAvailable' => false,
			'fps' => ['num' => $defaults->getFpsNum(), 'den' => $defaults->getFpsDen()],
			'timecodeMode' => $defaults->getTimecodeMode(),
			'createdAt' => 0,
			'archivedAt' => null,
			'archivedBy' => null,
			'unarchives' => false,
			'branding' => Branding::serialize($defaults, ''),
		];
	}

	/** Not read by the probe yet, so nothing of it is made; a failed probe leaves its error, a Missing Version stays unread */
	private function unread(Version $version): bool {
		return $version->getPlayable() === null && $version->getDerivedError() === null && $version->getState() !== Version::STATE_MISSING;
	}
}
