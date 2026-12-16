<?php

declare(strict_types=1);

namespace OCA\Deliver\Controller;

use OCA\Deliver\Http\RangeFileResponse;
use OCP\Files\SimpleFS\ISimpleFile;

/**
 * A Project's logo (story 199): a PNG, JPEG or WebP picture as its name
 * says, never sniffed into anything else. Its URL carries a version, so the
 * browser keeps it, for itself alone.
 */
final class LogoResponse {
	public static function of(ISimpleFile $file): RangeFileResponse {
		$response = RangeFileResponse::ofSimpleFile($file, null);
		$response->addHeader('Content-Disposition', 'inline');
		$response->addHeader('X-Content-Type-Options', 'nosniff');
		$response->cacheFor(7 * 86400, false);
		return $response;
	}
}
