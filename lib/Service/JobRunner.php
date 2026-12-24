<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCA\Deliver\AppInfo\Application;
use OCA\Deliver\Db\Job;
use OCA\Deliver\Db\JobMapper;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\IAppConfig;

/**
 * Works through the derived-media queue. Cron and `occ deliver:worker` run the
 * same code on the same table (ADR 0003); the admin setting caps how many
 * jobs run at once across all of them.
 */
class JobRunner {
	/** A job running this long has lost its worker; ffmpeg itself gives up after an hour */
	private const STALE_AFTER = 2 * 3600;
	/** A job a request claimed has lost its request after this long: the probe gives up after two minutes, a Waveform in a request after seconds */
	private const REQUEST_STALE_AFTER = 5 * 60;
	/** How many tries of a job releaseDead takes back: one that kills every worker would otherwise have them start over without end; it waits to go stale then */
	private const RELEASES = 3;
	/** Until when a running `occ deliver:worker` said it comes back to the queue */
	private const WORKER_UNTIL = 'worker_until';
	/** When cron's turn at the queue started, the last time and the time before, so a page can tell how often cron runs (#328) */
	private const CRON_LAST = 'cron_last';
	private const CRON_PREVIOUS = 'cron_previous';

	public function __construct(
		private JobMapper $jobs,
		private DerivedMedia $media,
		private IAppConfig $config,
		private ITimeFactory $time,
		private GroupFolders $groupFolders,
	) {
	}

	/** Puts back what workers on this machine were at when they died: after a crash or an update the queue goes on at once, not when the job goes stale */
	public function releaseDead(): void {
		foreach ($this->jobs->findRunningInWorkers(self::RELEASES) as $job) {
			if (WorkerProcess::gone((string)$job->getClaimedBy())) {
				$this->jobs->release($job);
			}
		}
	}

	/** @return bool whether a job ran; false when the queue is empty or the cap is reached */
	public function runNext(string $worker): bool {
		$this->groupFolders->forget();
		$now = $this->time->getTime();
		$this->jobs->requeueStale($now - self::STALE_AFTER);
		$this->jobs->requeueStaleRequests($now - self::REQUEST_STALE_AFTER);
		// ponytail: count, then claim; two workers can overshoot the cap by one at the same instant
		$cap = max(1, $this->config->getValueInt(Application::APP_ID, 'max_jobs', 1));
		$running = $this->jobs->countRunningOnServer();
		// Scrub Proxies and loudness hold up no other work: what they keep busy, the rest may go past (#169, A5)
		$others = $this->jobs->countRunningOnServer(Job::BACKGROUND_KINDS);
		if ($others >= $cap) {
			return false;
		}
		foreach ($this->jobs->findQueued(10) as $job) {
			if (in_array($job->getKind(), Job::BACKGROUND_KINDS, true) && $running >= $cap) {
				return false;
			}
			// The loudness waits for the Waveforms the queue makes while idle (A5)
			if ($job->getKind() === Job::KIND_LOUDNESS && $this->idleWaveform($worker, $now)) {
				return true;
			}
			if ($this->jobs->claim($job, $worker, $now)) {
				$this->media->process($job);
				return true;
			}
		}
		return $this->idleWaveform($worker, $now);
	}

	/** Nothing else to do: a Waveform a Version lacks, such as one from before the fixed rate (ADR 0021) */
	private function idleWaveform(string $worker, int $now): bool {
		$job = $this->media->queueMissingWaveform();
		if ($job === null || !$this->jobs->claim($job, $worker, $now)) {
			return false;
		}
		$this->media->process($job, idle: true);
		if ($this->jobs->find($job->getId())?->getState() === Job::STATE_FAILED) {
			$this->media->pauseIdleWaveforms();
		}
		return true;
	}

	/**
	 * A worker says it is there, at most once a minute, so a page can tell
	 * that what is queued starts without waiting for cron
	 *
	 * @param int $sleep seconds it waits when the queue is empty
	 */
	public function beat(int $sleep): void {
		$now = $this->time->getTime();
		if ($this->config->getValueInt(Application::APP_ID, self::WORKER_UNTIL, lazy: true) < $now + $sleep + 60) {
			$this->config->setValueInt(Application::APP_ID, self::WORKER_UNTIL, $now + $sleep + 120, lazy: true);
		}
	}

	/** Cron's turn at the queue starts: Nextcloud keeps only when its last run ended */
	public function cronRuns(): void {
		$last = $this->config->getValueInt(Application::APP_ID, self::CRON_LAST, lazy: true);
		if ($last > 0) {
			$this->config->setValueInt(Application::APP_ID, self::CRON_PREVIOUS, $last, lazy: true);
		}
		$this->config->setValueInt(Application::APP_ID, self::CRON_LAST, $this->time->getTime(), lazy: true);
	}

	/**
	 * What queued derived media wait for: a running worker, else Nextcloud's
	 * background jobs as the admin set them up, with how long ago cron last
	 * ran, how long ago its last turn at the queue started and how far apart
	 * its last two turns were, and whether a job runs on the server right now
	 * (then the queue moves, however long since cron came to it)
	 *
	 * @return array{mode: string, lastRunSecondsAgo: ?int, lastTurnSecondsAgo: ?int, interval: ?int, running: bool} mode 'worker', 'cron', 'webcron' or 'ajax'
	 */
	public function waitsFor(): array {
		$now = $this->time->getTime();
		// ponytail: a job whose worker died and did not start again counts as running until STALE_AFTER requeues it, so for up to two hours no "cron seems not to run"; a job heartbeat would narrow that
		$running = $this->jobs->countRunningOnServer() > 0;
		// ponytail: a worker inside one job beats no more, so after two minutes of a long one this says cron's wait; beat from the job's progress if that misleads
		if ($this->config->getValueInt(Application::APP_ID, self::WORKER_UNTIL, lazy: true) >= $now) {
			return ['mode' => 'worker', 'lastRunSecondsAgo' => null, 'lastTurnSecondsAgo' => null, 'interval' => null, 'running' => $running];
		}
		$previous = $this->config->getValueInt(Application::APP_ID, self::CRON_PREVIOUS, lazy: true);
		$turn = $this->config->getValueInt(Application::APP_ID, self::CRON_LAST, lazy: true);
		// Cron also runs while a long job holds the queue's turn: the end of its last run counts too, as for Nextcloud's own check.
		// Only for whether it runs: that end comes after the run's queue work, so the next turn counts from the turn's start
		$last = max($turn, $this->config->getValueInt('core', 'lastcron'));
		return [
			'mode' => SupportReport::backgroundMode($this->config),
			'lastRunSecondsAgo' => $last > 0 ? max(0, $now - $last) : null,
			'lastTurnSecondsAgo' => $turn > 0 ? max(0, $now - $turn) : null,
			'interval' => $previous > 0 && $turn > $previous ? $turn - $previous : null,
			'running' => $running,
		];
	}

	/** @return int how many jobs ran before the queue ran dry or the time was up */
	public function drain(string $worker, int $seconds): int {
		$deadline = $this->time->getTime() + $seconds;
		$ran = 0;
		while ($this->time->getTime() < $deadline && $this->runNext($worker)) {
			$ran++;
		}
		return $ran;
	}
}
