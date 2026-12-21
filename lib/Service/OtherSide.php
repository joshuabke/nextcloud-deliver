<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCA\Deliver\Db\Version;

/** A Version linked to the one shown, as Source or Excerpt, that the Member opens (ADR 0026) */
final class OtherSide {
	public function __construct(
		public readonly Version $version,
		/** What the Member may do on it, as on its own Review view */
		public readonly Viewer $viewer,
		/** @var array{versionId: int, assetId: int, assetName: string, number: int} */
		public readonly array $ref,
		/** Whether both files carry their start, so its Comments have a place on the one shown */
		public readonly bool $placed,
		/** Its Project is archived, so it only reads, also where its Comments show across (ADR 0024) */
		public readonly bool $archived,
	) {
	}
}
