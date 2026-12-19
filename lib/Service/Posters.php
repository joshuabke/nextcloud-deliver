<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCA\Deliver\AppInfo\Application;
use OCA\Deliver\Db\Version;
use OCA\Deliver\Db\VersionMapper;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\Files\AppData\IAppDataFactory;
use OCP\Files\NotFoundException;
use OCP\Files\SimpleFS\ISimpleFile;
use OCP\Files\SimpleFS\ISimpleFolder;

/**
 * The Poster Frame of a video Version (#391): a picture of one of its Frames
 * that a Member with Manage took in the browser, shown on its card, in lists,
 * on the Project's tile and on Review Links in place of Nextcloud's preview.
 * Stored in app data, a folder per Version apart from its derived media, so
 * that making those again keeps it; it goes with the Version, and with the
 * content it shows when the file is written again.
 */
class Posters {
	public const MAX_BYTES = 1024 * 1024;
	public const MAX_SIDE = 4096;
	/** What the browser's canvas writes; read by the content, never by the name */
	private const TYPES = [IMAGETYPE_JPEG => 'jpg', IMAGETYPE_PNG => 'png', IMAGETYPE_WEBP => 'webp'];

	public function __construct(
		private IAppDataFactory $appDataFactory,
		private VersionMapper $versions,
		private ITimeFactory $time,
	) {
	}

	/**
	 * Keeps the picture of a Frame as the Version's Poster Frame, replacing the one it had
	 *
	 * @param ?array $upload the form field as IRequest::getUploadedFile() hands it over
	 * @throws InvalidRequestException nothing arrived, too large, no JPEG, PNG or WebP, or a Frame the Version does not have
	 */
	public function store(Version $version, ?array $upload, int $frame): void {
		if ($frame < 0 || ($version->getDurationFrames() !== null && $frame >= $version->getDurationFrames())) {
			throw new InvalidRequestException('The Version has no such Frame');
		}
		if ($upload === null || ($upload['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK || !is_string($upload['tmp_name'] ?? null)) {
			throw new InvalidRequestException('No picture arrived');
		}
		if ((int)filesize($upload['tmp_name']) > self::MAX_BYTES) {
			throw new InvalidRequestException('A Poster Frame has at most 1 MB');
		}
		$bytes = (string)file_get_contents($upload['tmp_name']);
		$size = getimagesizefromstring($bytes);
		$extension = $size === false ? null : (self::TYPES[$size[2]] ?? null);
		if ($size === false || $extension === null) {
			throw new InvalidRequestException('A Poster Frame is a JPEG, PNG or WebP picture');
		}
		if ($size[0] < 1 || $size[1] < 1 || $size[0] > self::MAX_SIDE || $size[1] > self::MAX_SIDE) {
			throw new InvalidRequestException('A Poster Frame is at most ' . self::MAX_SIDE . ' pixels wide and high');
		}
		$this->forget($version->getId());
		// Named by its type, so that it is served as the picture it is
		$this->folder($version->getId(), true)->newFile('poster.' . $extension, $bytes);
		$version->setPosterFrame($frame);
		// Later than the one before even within its second, so the URL is new and a browser loads the new picture
		$version->setPosterAt(max($this->time->getTime(), ($version->getPosterAt() ?? 0) + 1));
		$this->versions->update($version);
	}

	/** Takes the Poster Frame away, so that Nextcloud's preview stands for the Version again; none there is fine */
	public function remove(Version $version): void {
		$this->forget($version->getId());
		if ($version->getPosterAt() === null && $version->getPosterFrame() === null) {
			return;
		}
		$version->setPosterFrame(null);
		$version->setPosterAt(null);
		$this->versions->update($version);
	}

	/** @throws NotFoundException the Version has no Poster Frame */
	public function file(Version $version): ISimpleFile {
		if ($version->getPosterAt() === null) {
			throw new NotFoundException('No Poster Frame');
		}
		$files = $this->folder($version->getId(), false)->getDirectoryListing();
		return $files[0] ?? throw new NotFoundException('No Poster Frame');
	}

	/**
	 * Where the Poster Frame is served, from a media URL with `__kind__` standing for the kind;
	 * the time it was set goes with it, so that a browser loads a new one at once
	 */
	public static function url(Version $version, string $media): ?string {
		$at = $version->getPosterAt();
		return $at === null ? null : str_replace('__kind__', 'poster', $media) . '?v=' . $at;
	}

	/** Deletes the picture from app data, with the Version; the Version keeps its note of it */
	public function forget(int $versionId): void {
		try {
			$this->folder($versionId, false)->delete();
		} catch (NotFoundException) {
		}
	}

	/** @throws NotFoundException no folder, and none wanted */
	private function folder(int $versionId, bool $create): ISimpleFolder {
		$appData = $this->appDataFactory->get(Application::APP_ID);
		$name = 'poster-' . $versionId;
		try {
			return $appData->getFolder($name);
		} catch (NotFoundException $e) {
			return $create ? $appData->newFolder($name) : throw $e;
		}
	}
}
