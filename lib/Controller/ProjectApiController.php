<?php

declare(strict_types=1);

namespace OCA\Deliver\Controller;

use OCA\Deliver\Service\Excerpts;
use OCA\Deliver\Service\FileOperations;
use OCA\Deliver\Service\InvalidRequestException;
use OCA\Deliver\Service\ProjectMembers;
use OCA\Deliver\Service\ProjectService;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Response;
use OCP\AppFramework\OCSController;
use OCP\IRequest;

/** Projects, Assets and Version Stacks for Members; the folder's permissions decide */
class ProjectApiController extends OCSController {
	use GuardsErrors;

	public function __construct(
		string $appName,
		IRequest $request,
		private ProjectService $service,
		private ProjectMembers $members,
		private FileOperations $files,
		private Excerpts $excerpts,
		private ?string $userId,
	) {
		parent::__construct($appName, $request);
	}

	#[NoAdminRequired]
	public function index(): Response {
		return $this->guard(fn () => $this->service->listForUser((string)$this->userId));
	}

	#[NoAdminRequired]
	public function byFolder(int $folderId): Response {
		return $this->guard(fn () => $this->service->getForFolder((string)$this->userId, $folderId));
	}

	/** Whether the browser makes the Proxies of what the Files app uploads into the folder (ADR 0019) */
	#[NoAdminRequired]
	public function intake(int $folderId): Response {
		return $this->guard(fn () => $this->service->intake((string)$this->userId, $folderId));
	}

	#[NoAdminRequired]
	public function show(int $id): Response {
		return $this->guard(fn () => $this->service->get((string)$this->userId, $id));
	}

	/** Sets the Asset's Due Date, or clears it with null (story 93) */
	#[NoAdminRequired]
	public function updateAsset(int $id, ?string $dueDate = null): Response {
		return $this->guard(fn () => $this->service->setDueDate((string)$this->userId, $id, $dueDate));
	}

	/** Puts the Asset into a Project, or into No Project for 0 (ADR 0009) */
	#[NoAdminRequired]
	public function assignAsset(int $id, int $projectId): Response {
		return $this->guard(fn () => $this->service->assign((string)$this->userId, $id, $projectId));
	}

	/** Who can be @mentioned on a Version: whoever can open its file */
	#[NoAdminRequired]
	public function members(int $id): Response {
		return $this->guard(fn () => $this->service->members((string)$this->userId, $id));
	}

	/** A Folder Project from a folder, or a Project by name */
	#[NoAdminRequired]
	public function create(?int $folderId = null, ?string $name = null, bool $autoIntake = true): Response {
		return $this->guard(fn () => $folderId === null
			? $this->service->createNamed((string)$this->userId, (string)$name)
			: $this->service->create((string)$this->userId, $folderId, $autoIntake), Http::STATUS_CREATED);
	}

	#[NoAdminRequired]
	public function update(
		int $id,
		?bool $autoIntake = null,
		?bool $allowOlder = null,
		?int $fpsNum = null,
		?int $fpsDen = null,
		?string $timecodeMode = null,
		?string $name = null,
		?string $newcomers = null,
		?bool $lockFiles = null,
		?bool $keepOutdated = null,
		?string $accent = null,
		?string $theme = null,
		mixed $background = null,
		?int $tint = null,
		?int $grain = null,
	): Response {
		// The look of its Review Links (story 199); the background is a list of colours, checked by Branding
		$look = ['accent' => $accent, 'theme' => $theme, 'background' => $background, 'tint' => $tint, 'grain' => $grain];
		return $this->guard(fn () => $this->members->updateSettings((string)$this->userId, $id, $newcomers, $autoIntake, $allowOlder, $fpsNum, $fpsDen, $timecodeMode, $name, $lockFiles, $keepOutdated, $look));
	}

	/** Has ffmpeg make the Project's Outdated Proxies anew (ADR 0020) */
	#[NoAdminRequired]
	public function remakeOutdated(int $id): Response {
		return $this->guard(fn () => $this->service->remakeOutdated((string)$this->userId, $id, true));
	}

	#[NoAdminRequired]
	public function stopRemaking(int $id): Response {
		return $this->guard(fn () => $this->service->remakeOutdated((string)$this->userId, $id, false));
	}

	/** Gives the Project's Review Links the uploaded `file` as their logo (story 199) */
	#[NoAdminRequired]
	public function logo(int $id): Response {
		return $this->guard(fn () => $this->service->setLogo((string)$this->userId, $id, $this->request->getUploadedFile('file')));
	}

	#[NoAdminRequired]
	public function removeLogo(int $id): Response {
		return $this->guard(fn () => $this->service->removeLogo((string)$this->userId, $id));
	}

	#[NoAdminRequired]
	public function mute(int $id, bool $muted): Response {
		return $this->guard(fn () => $this->service->setMuted((string)$this->userId, $id, $muted));
	}

	#[NoAdminRequired]
	public function updateVersion(int $id, ?int $number = null, ?bool $autoStacked = null): Response {
		return $this->guard(fn () => $this->service->updateVersion((string)$this->userId, $id, $number, $autoStacked));
	}

	#[NoAdminRequired]
	public function stackVersion(int $id, int $assetId, ?int $number = null): Response {
		return $this->guard(fn () => $this->service->stackVersion((string)$this->userId, $id, $assetId, $number));
	}

	#[NoAdminRequired]
	public function unstackVersion(int $id): Response {
		return $this->guard(fn () => $this->service->unstackVersion((string)$this->userId, $id));
	}

	/** Renames a file from inside Deliver's lock, which WebDAV cannot pass (ADR 0018) */
	#[NoAdminRequired]
	public function renameFile(int $fileId, string $name): Response {
		return $this->guard(function () use ($fileId, $name) {
			$this->files->rename((string)$this->userId, $fileId, $name);
			return [];
		});
	}

	/**
	 * Replaces a Version's file with an upload next to it, keeping its Comments (ADR 0018)
	 *
	 * @param int $fileId the file id of the upload, which the service calls $uploadId
	 */
	#[NoAdminRequired]
	public function replace(int $id, int $fileId, bool $confirm = false): Response {
		return $this->guard(fn () => $this->files->replace((string)$this->userId, $id, uploadId: $fileId, confirm: $confirm));
	}

	#[NoAdminRequired]
	public function regenerate(int $id): Response {
		return $this->guard(fn () => $this->service->regenerate((string)$this->userId, $id));
	}

	/**
	 * @param int $fileId the file id of the Proxy, uploaded next to the Version's file
	 * @param bool $converted whether a browser converted it, which then replaces no Proxy (ADR 0019); false for one made by hand (ADR 0020)
	 */
	#[NoAdminRequired]
	public function proxy(int $id, int $fileId, bool $converted = false): Response {
		return $this->guard(fn () => $this->service->giveProxy((string)$this->userId, $id, uploadId: $fileId, converted: $converted));
	}

	#[NoAdminRequired]
	public function removeProxy(int $id): Response {
		return $this->guard(fn () => $this->service->removeProxy((string)$this->userId, $id));
	}

	/** @param int $fileId the file id of the Scrub Proxy, uploaded next to the Version's file */
	#[NoAdminRequired]
	public function scrub(int $id, int $fileId): Response {
		return $this->guard(fn () => $this->service->giveScrub((string)$this->userId, $id, uploadId: $fileId));
	}

	#[NoAdminRequired]
	public function proxyProgress(int $id, int $percent): Response {
		return $this->guard(fn () => $this->service->proxyProgress((string)$this->userId, $id, $percent));
	}

	#[NoAdminRequired]
	public function passProgress(int $id): Response {
		return $this->guard(fn () => $this->service->passProgress((string)$this->userId, $id));
	}

	/** @param int $fileId the file id of the Captions, uploaded next to the Version's file */
	#[NoAdminRequired]
	public function captions(int $id, int $fileId, string $language): Response {
		return $this->guard(fn () => $this->service->giveCaptions((string)$this->userId, $id, uploadId: $fileId, language: $language));
	}

	#[NoAdminRequired]
	public function removeCaptions(int $id, string $language): Response {
		return $this->guard(fn () => $this->service->removeCaptions((string)$this->userId, $id, $language));
	}

	/** @param mixed $frame the Frame the picture in the form field `file` shows (#391), a whole number as a form sends it */
	#[NoAdminRequired]
	public function poster(int $id, mixed $frame = null): Response {
		return $this->guard(function () use ($id, $frame) {
			// A form sends text, which PHP would read as 0 for "" or "abc": only digits are a Frame
			if (!is_int($frame) && !(is_string($frame) && preg_match('/^\d+$/', $frame) === 1)) {
				throw new InvalidRequestException('The Frame is a whole number from 0');
			}
			return $this->service->setPoster((string)$this->userId, $id, $this->request->getUploadedFile('file'), (int)$frame);
		});
	}

	#[NoAdminRequired]
	public function removePoster(int $id): Response {
		return $this->guard(fn () => $this->service->removePoster((string)$this->userId, $id));
	}

	#[NoAdminRequired]
	public function thumbs(int $id, string $image = '', int $every = 0, int $count = 0): Response {
		return $this->guard(fn () => $this->service->giveThumbs((string)$this->userId, $id, $image, $every, $count));
	}

	#[NoAdminRequired]
	public function waveform(int $id, mixed $peaks = null, int $rate = 0, int $durationFrames = 0, mixed $loudness = null, ?string $etag = null): Response {
		return $this->guard(fn () => $this->service->giveWaveform((string)$this->userId, $id, $peaks, $rate, $durationFrames, $loudness, $etag));
	}

	#[NoAdminRequired]
	public function version(int $id): Response {
		return $this->guard(fn () => $this->excerpts->context((string)$this->userId, $id));
	}

	/** Makes the Version an Excerpt of another Asset's Version, its Source (ADR 0026) */
	#[NoAdminRequired]
	public function source(int $id, int $versionId): Response {
		return $this->guard(function () use ($id, $versionId) {
			$this->excerpts->link((string)$this->userId, $id, $versionId);
			return $this->excerpts->context((string)$this->userId, $id);
		});
	}

	#[NoAdminRequired]
	public function removeSource(int $id): Response {
		return $this->guard(function () use ($id) {
			$this->excerpts->unlink((string)$this->userId, $id);
			return $this->excerpts->context((string)$this->userId, $id);
		});
	}

	#[NoAdminRequired]
	public function assetForFile(int $fileId): Response {
		return $this->guard(fn () => $this->service->assetForFile((string)$this->userId, $fileId));
	}

	#[NoAdminRequired]
	public function enableFile(int $fileId, ?int $projectId = null, ?int $assetId = null, bool $newAsset = false): Response {
		return $this->guard(fn () => $this->service->enableFile((string)$this->userId, $fileId, $projectId, $assetId, $newAsset), Http::STATUS_CREATED);
	}

	#[NoAdminRequired]
	public function disableAsset(int $id): Response {
		return $this->guard(function () use ($id) {
			$this->service->disableAsset((string)$this->userId, $id);
			return [];
		});
	}

	/** The Asset becomes a Deleted Asset (ADR 0025), its files go to the trash of Files */
	#[NoAdminRequired]
	public function deleteAsset(int $id): Response {
		return $this->guard(function () use ($id) {
			$this->service->deleteAsset((string)$this->userId, $id);
			return [];
		});
	}

	#[NoAdminRequired]
	/** The Project becomes a Deleted Project (ADR 0015), and its files go to the trash of Files where asked; answers those that stayed */
	public function destroy(int $id, bool $trashFiles = false): Response {
		return $this->guard(fn () => ['kept' => $this->service->delete((string)$this->userId, $id, $trashFiles, $this->members->keepers(...))]);
	}

	#[NoAdminRequired]
	/** The Project becomes an Archived Project (ADR 0024), as destroy() its files go too where asked */
	public function archive(int $id, bool $trashFiles = false): Response {
		return $this->guard(fn () => ['kept' => $this->service->archive((string)$this->userId, $id, $trashFiles, $this->members->keepers(...))]);
	}

	#[NoAdminRequired]
	public function unarchive(int $id): Response {
		return $this->guard(fn () => $this->service->unarchive((string)$this->userId, $id));
	}

	#[NoAdminRequired]
	public function files(int $id): Response {
		return $this->guard(fn () => $this->service->files((string)$this->userId, $id));
	}

	#[NoAdminRequired]
	public function deleted(): Response {
		return $this->guard(fn () => $this->service->listDeleted((string)$this->userId));
	}

	#[NoAdminRequired]
	public function restore(int $id): Response {
		return $this->guard(function () use ($id) {
			$this->service->restore((string)$this->userId, $id);
			return [];
		});
	}

	#[NoAdminRequired]
	public function deleteForGood(int $id): Response {
		return $this->guard(function () use ($id) {
			$this->service->deleteForGood((string)$this->userId, $id);
			return [];
		});
	}

	/** The Deleted Assets of a Project, 0 for No Project (story 202) */
	#[NoAdminRequired]
	public function deletedAssets(int $id): Response {
		return $this->guard(fn () => $this->service->listDeletedAssets((string)$this->userId, $id));
	}

	#[NoAdminRequired]
	public function restoreAsset(int $id): Response {
		return $this->guard(function () use ($id) {
			$this->service->restoreAsset((string)$this->userId, $id);
			return [];
		});
	}

	#[NoAdminRequired]
	public function deleteAssetForGood(int $id): Response {
		return $this->guard(function () use ($id) {
			$this->service->deleteAssetForGood((string)$this->userId, $id);
			return [];
		});
	}
}
