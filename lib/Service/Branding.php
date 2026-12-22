<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCA\Deliver\AppInfo\Application;
use OCA\Deliver\Db\Project;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\Files\AppData\IAppDataFactory;
use OCP\Files\NotFoundException;
use OCP\Files\SimpleFS\ISimpleFile;
use OCP\Files\SimpleFS\ISimpleFolder;
use OCP\IL10N;

/**
 * A Project's branding of its Review Links (story 199): an accent colour,
 * light or dark, a background of one to three colours with its strength and
 * grain, and a logo. The page turns them into CSS itself (src/lib/branding.js),
 * so only colours as #rrggbb and whole numbers come through here. The logo is no media of the Project and lives
 * in app data, a folder per Project, as Captions do per Version; it goes
 * with the Project. Only pictures that cannot carry a script are taken: no
 * SVG, which a browser runs when it opens it on its own.
 */
class Branding {
	public const THEMES = ['dark', 'light'];
	/** A background has one to three colours */
	public const MOST_COLORS = 3;
	/** How strongly the colours tint the page where the Project set nothing, as the page has it too */
	public const DEFAULT_TINT = 60;
	private const COLOR = '/^#[0-9a-fA-F]{6}\z/';
	public const MAX_BYTES = 1024 * 1024;
	/** Plenty for a logo shown at most 48 px high, on any screen */
	public const MAX_SIDE = 4096;
	/** What getimagesize() names a picture, and the extension it is kept under */
	private const TYPES = [IMAGETYPE_PNG => 'png', IMAGETYPE_JPEG => 'jpg', IMAGETYPE_WEBP => 'webp'];

	public function __construct(
		private IAppDataFactory $appDataFactory,
		private ITimeFactory $time,
		private IL10N $l,
	) {
	}

	/**
	 * What the Project's settings and its Review Links show
	 *
	 * @param string $logoUrl where the logo is served, without its version
	 * @return array{accent: ?string, theme: string, background: list<string>, tint: int, grain: int, logo: ?string}
	 */
	public static function serialize(Project $project, string $logoUrl): array {
		$at = $project->getBrandLogoAt();
		$background = $project->getBrandBackground();
		return [
			'accent' => $project->getBrandAccent(),
			'theme' => $project->getBrandTheme() ?? 'dark',
			'background' => $background === null ? [] : explode(',', $background),
			'tint' => $project->getBrandTint() ?? self::DEFAULT_TINT,
			'grain' => $project->getBrandGrain() ?? 0,
			// The version changes with each logo, so the browser may keep one
			'logo' => $at === null ? null : $logoUrl . '?v=' . $at,
		];
	}

	/**
	 * Sets what is given of the look on the Project, unsaved, and nothing if any of it is wrong: the accent colour
	 * (#rrggbb, '' for Nextcloud's), the theme, the background's colours (a list of up to three #rrggbb, none for
	 * the page's own), their strength and the grain (0 to 100 each). Null leaves a part as it is.
	 *
	 * @param array{accent?: ?string, theme?: ?string, background?: mixed, tint?: ?int, grain?: ?int} $look
	 * @throws InvalidRequestException a part that is not one
	 */
	public static function setLook(Project $project, array $look): void {
		$accent = $look['accent'] ?? null;
		$theme = $look['theme'] ?? null;
		$background = $look['background'] ?? null;
		if ($accent !== null && $accent !== '' && preg_match(self::COLOR, $accent) !== 1) {
			throw new InvalidRequestException('An accent colour is written as #rrggbb');
		}
		if ($theme !== null && !in_array($theme, self::THEMES, true)) {
			throw new InvalidRequestException('Review Links are ' . implode(' or ', self::THEMES));
		}
		if ($background !== null && (!is_array($background) || !array_is_list($background) || count($background) > self::MOST_COLORS
			|| array_filter($background, static fn (mixed $color) => !is_string($color) || preg_match(self::COLOR, $color) !== 1) !== [])) {
			throw new InvalidRequestException('A background is a list of up to ' . self::MOST_COLORS . ' colours written as #rrggbb');
		}
		foreach (['tint', 'grain'] as $part) {
			if (isset($look[$part]) && ($look[$part] < 0 || $look[$part] > 100)) {
				throw new InvalidRequestException('The strength of the background and its grain are 0 to 100');
			}
		}
		if ($accent !== null) {
			$project->setBrandAccent($accent === '' ? null : strtolower($accent));
		}
		if ($theme !== null) {
			$project->setBrandTheme($theme === 'dark' ? null : $theme);
		}
		if ($background !== null) {
			$project->setBrandBackground($background === [] ? null : strtolower(implode(',', $background)));
		}
		if (isset($look['tint'])) {
			$project->setBrandTint($look['tint']);
		}
		if (isset($look['grain'])) {
			$project->setBrandGrain($look['grain']);
		}
	}

	/**
	 * Keeps an uploaded logo for the Project, replacing the one it had, and notes when on it, unsaved
	 *
	 * @param ?array $upload the form field as IRequest::getUploadedFile() hands it over
	 * @throws InvalidRequestException nothing arrived, too large, or no PNG, JPEG or WebP
	 */
	public function storeLogo(Project $project, ?array $upload): void {
		if ($upload === null || ($upload['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK || !is_string($upload['tmp_name'] ?? null)) {
			throw new InvalidRequestException($this->l->t('No file arrived'));
		}
		if ((int)filesize($upload['tmp_name']) > self::MAX_BYTES) {
			throw new InvalidRequestException($this->l->t('A logo has at most 1 MB'));
		}
		$bytes = (string)file_get_contents($upload['tmp_name']);
		$size = getimagesizefromstring($bytes);
		$extension = $size === false ? null : (self::TYPES[$size[2]] ?? null);
		if ($size === false || $extension === null) {
			throw new InvalidRequestException($this->l->t('A logo is a PNG, JPEG or WebP picture. SVG is not taken, as it can carry scripts.'));
		}
		if ($size[0] < 1 || $size[1] < 1 || $size[0] > self::MAX_SIDE || $size[1] > self::MAX_SIDE) {
			throw new InvalidRequestException($this->l->t('A logo is at most 4096 pixels wide and high'));
		}
		$this->forget((int)$project->getId());
		// Named by its type, so that it is served as the picture it is
		$this->folder((int)$project->getId(), true)->newFile('logo.' . $extension, $bytes);
		$project->setBrandLogoAt($this->time->getTime());
	}

	/** Deletes the Project's logo and its note on the Project, unsaved; none there is fine */
	public function removeLogo(Project $project): void {
		$this->forget((int)$project->getId());
		$project->setBrandLogoAt(null);
	}

	/** @throws NotFoundException the Project has no logo */
	public function logo(Project $project): ISimpleFile {
		if ($project->getBrandLogoAt() === null) {
			throw new NotFoundException('No logo');
		}
		$files = $this->folder((int)$project->getId(), false)->getDirectoryListing();
		return $files[0] ?? throw new NotFoundException('No logo');
	}

	/** Deletes the Project's logo from app data, with the Project */
	public function forget(int $projectId): void {
		try {
			$this->folder($projectId, false)->delete();
		} catch (NotFoundException) {
		}
	}

	/** @throws NotFoundException no folder, and none wanted */
	private function folder(int $projectId, bool $create): ISimpleFolder {
		$appData = $this->appDataFactory->get(Application::APP_ID);
		$name = 'branding-' . $projectId;
		try {
			return $appData->getFolder($name);
		} catch (NotFoundException $e) {
			return $create ? $appData->newFolder($name) : throw $e;
		}
	}
}
