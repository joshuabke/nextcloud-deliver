<?php

declare(strict_types=1);

namespace OCA\Deliver\Controller;

use OCA\Deliver\Http\RangeFileResponse;
use OCA\Deliver\Service\Captions;
use OCA\Deliver\Service\CommentService;
use OCA\Deliver\Service\DerivedMedia;
use OCA\Deliver\Service\FrameStill;
use OCA\Deliver\Service\Posters;
use OCA\Deliver\Service\ProjectService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\Attribute\UserRateLimit;
use OCP\AppFramework\Http\Response;
use OCP\Files\NotFoundException;
use OCP\IRequest;
use Psr\Log\LoggerInterface;

/** Derived media and attachments for Members; Reviewers get them through PublicApiController */
class MediaController extends Controller {
	public function __construct(
		string $appName,
		IRequest $request,
		private ProjectService $projects,
		private DerivedMedia $media,
		private Captions $captions,
		private CommentService $comments,
		private FrameStill $stills,
		private Posters $posters,
		private LoggerInterface $logger,
		private ?string $userId,
	) {
		parent::__construct($appName, $request);
	}

	#[NoAdminRequired]
	#[NoCSRFRequired]
	public function show(int $id, string $kind): Response {
		try {
			$version = $this->projects->contentOf((string)$this->userId, $id);
			// Not generated (yet) is a 404 as well; the player falls back to the original
			$file = match (true) {
				str_starts_with($kind, 'captions-') => $this->captions->file($version->getId(), substr($kind, 9)),
				$kind === 'poster' => $this->posters->file($version),
				default => $this->media->file($version, $kind),
			};
			return RangeFileResponse::ofSimpleFile($file, $this->request->getHeader('Range'));
		} catch (NotFoundException) {
			return new Response(Http::STATUS_NOT_FOUND);
		}
	}

	/**
	 * A Frame of the original as a PNG, where the Member may download the file
	 * (story 192). Rate limited, as each one runs ffmpeg.
	 */
	#[NoAdminRequired]
	#[NoCSRFRequired]
	#[UserRateLimit(limit: 60, period: 300)]
	public function frame(int $id, int $frame): Response {
		try {
			[$version, $file] = $this->projects->downloadableOriginal((string)$this->userId, $id);
		} catch (NotFoundException) {
			return new Response(Http::STATUS_NOT_FOUND);
		}
		return FrameResponse::of($this->stills, $this->logger, $version, $file, $frame, 'user/' . $this->userId);
	}

	/** The logo of a Project's Review Links, for its Members (story 199) */
	#[NoAdminRequired]
	#[NoCSRFRequired]
	public function logo(int $id): Response {
		try {
			return LogoResponse::of($this->projects->logo((string)$this->userId, $id));
		} catch (NotFoundException) {
			return new Response(Http::STATUS_NOT_FOUND);
		}
	}

	/** An attached file, shown in the browser where it can be (story 92) */
	#[NoAdminRequired]
	#[NoCSRFRequired]
	public function attachment(int $id): Response {
		try {
			[$viewer, $version] = $this->projects->viewerForVersion((string)$this->userId, $this->comments->versionIdOfAttachment($id));
			[$file, $attachment] = $this->comments->attachment($viewer, $version, $id);
			return AttachmentResponse::of($file, $attachment, $this->request->getHeader('Range'));
		} catch (NotFoundException) {
			return new Response(Http::STATUS_NOT_FOUND);
		}
	}
}
