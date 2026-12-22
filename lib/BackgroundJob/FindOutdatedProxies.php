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
 * Files that cannot be read then, as while their storage is away, are looked
 * at again a day later, a week long; what is unread after that stays unknown.
 */
class FindOutdatedProxies extends QueuedJob {
	/** Versions looked at in one go, each a read of a few kilobytes */
	private const BATCH = 200;
	private const ROUNDS = 7;
	private const PAUSE = 86400;

	public function __construct(
		ITimeFactory $time,
		private DerivedMedia $media,
		private IJobList $jobList,
	) {
		parent::__construct($time);
	}

	/** @param array{after: int, round: int} $argument the id of the last Version looked at in this round */
	protected function run($argument): void {
		['after' => $after, 'round' => $round] = $argument;
		$versions = $this->media->neverLookedAt($after, self::BATCH);
		// The next batch first, so that a run that is killed ends only its own
		if (count($versions) === self::BATCH) {
			$this->jobList->add(self::class, ['after' => end($versions)->getId(), 'round' => $round]);
		}
		$unread = false;
		foreach ($versions as $version) {
			$unread = !$this->media->lookIfOutdated($version->getId()) || $unread;
		}
		if ($unread && $round < self::ROUNDS) {
			// One for the whole round, however many batches ask: the list holds each argument once
			$this->jobList->scheduleAfter(self::class, $this->time->getTime() + self::PAUSE, ['after' => 0, 'round' => $round + 1]);
		}
	}
}
