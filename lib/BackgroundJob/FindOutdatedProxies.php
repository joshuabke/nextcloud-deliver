<?php

declare(strict_types=1);

namespace OCA\Deliver\BackgroundJob;

use OCA\Deliver\Service\DerivedMedia;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\BackgroundJob\IJobList;
use OCP\BackgroundJob\QueuedJob;

/**
 * Looks once, after the update that brought it, which Proxies and Scrub
 * Proxies an earlier Deliver made in a browser (ADR 0019), a batch at a time.
 * The argument is the id of the last Version looked at.
 */
class FindOutdatedProxies extends QueuedJob {
	/** Versions looked at in one go, each a read of a few kilobytes */
	private const BATCH = 200;

	public function __construct(
		ITimeFactory $time,
		private DerivedMedia $media,
		private IJobList $jobList,
	) {
		parent::__construct($time);
	}

	protected function run($argument): void {
		$versions = $this->media->neverLookedAt((int)$argument, self::BATCH);
		// The next batch first, so that a run that is killed ends only its own
		if (count($versions) === self::BATCH) {
			$this->jobList->add(self::class, end($versions)->getId());
		}
		foreach ($versions as $version) {
			$this->media->lookIfOutdated($version);
		}
	}
}
