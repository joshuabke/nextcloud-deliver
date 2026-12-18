<?php

declare(strict_types=1);

namespace OCA\Deliver\Controller;

use OCA\Deliver\Db\Version;
use OCA\Deliver\Http\RangeFileResponse;
use OCA\Deliver\Service\FrameStill;
use OCA\Deliver\Service\InvalidRequestException;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Response;
use OCP\Files\File;
use OCP\Files\NotFoundException;
use OCP\Lock\LockedException;
use Psr\Log\LoggerInterface;

/**
 * A Frame of the original as a PNG download (story 192), for Members and
 * Reviewers alike. Whatever goes wrong is a status the browser answers by
 * drawing the Frame itself: 429 while another of theirs is cut, 503 when
 * ffmpeg fails or runs out of time.
 */
final class FrameResponse {
	public static function of(FrameStill $stills, LoggerInterface $logger, Version $version, ?File $file, int $frame, string $who): Response {
		try {
			$path = $stills->cut($version, $file, $frame, $who);
		} catch (InvalidRequestException) {
			return new Response(Http::STATUS_BAD_REQUEST);
		} catch (NotFoundException) {
			return new Response(Http::STATUS_NOT_FOUND);
		} catch (LockedException) {
			return new Response(Http::STATUS_TOO_MANY_REQUESTS);
		} catch (\RuntimeException $e) {
			$logger->warning('Deliver could not cut Frame {frame} of Version {version}', ['frame' => $frame, 'version' => $version->getId(), 'exception' => $e]);
			return new Response(Http::STATUS_SERVICE_UNAVAILABLE);
		}
		// Sent, then deleted
		register_shutdown_function(static fn () => @unlink($path));
		$response = new RangeFileResponse(static fn () => fopen($path, 'rb'), (int)filesize($path), 'image/png', md5($path), null);
		$response->addHeader('Content-Disposition', AttachmentResponse::disposition('attachment', FrameStill::fileName($version, $frame)));
		$response->addHeader('X-Content-Type-Options', 'nosniff');
		return $response;
	}
}
