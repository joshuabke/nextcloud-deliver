<?php

declare(strict_types=1);

namespace OCA\Deliver\BackgroundJob;

use OCA\Deliver\Db\DigestItemMapper;
use OCA\Deliver\Db\ReviewerMapper;
use OCA\Deliver\Service\Digest;
use OCA\Deliver\Service\ReviewerMail;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\BackgroundJob\TimedJob;
use OCP\IConfig;
use Psr\Log\LoggerInterface;

/**
 * Every hour, mails each Reviewer who wants a Digest what waited for it: the
 * hourly ones each time, the daily ones from the daily hour on (story 200).
 * What a Digest took is deleted only once it went out, and only that, so a
 * failed mail is tried again with the next run and what came in meanwhile
 * waits for the next Digest.
 */
class SendDigests extends TimedJob {
	public function __construct(
		ITimeFactory $time,
		private DigestItemMapper $items,
		private ReviewerMapper $reviewers,
		private ReviewerMail $mail,
		private IConfig $config,
		private LoggerInterface $logger,
	) {
		parent::__construct($time);
		$this->setInterval(3600);
		// Two runs at once would mail the same Digest twice
		$this->setAllowParallelRuns(false);
	}

	protected function run($argument): void {
		// ponytail: the daily hour in the instance's default time zone, as Due Date reminders; per-Reviewer zones would need one hour each
		$zone = new \DateTimeZone($this->config->getSystemValueString('default_timezone', 'UTC') ?: 'UTC');
		$now = $this->time->getDateTime('now', $zone);
		$now = \DateTimeImmutable::createFromInterface($now);
		foreach ($this->items->oldestByReviewer() as $reviewerId => $oldest) {
			$reviewer = $this->reviewers->find($reviewerId);
			if ($reviewer !== null && !Digest::due($reviewer->mailWishes()['every'], $oldest, $now)) {
				continue;
			}
			$items = $this->items->findByReviewer($reviewerId);
			try {
				// A Reviewer who is gone takes what waited for them along
				if ($reviewer === null || $this->mail->digest($reviewer, $items)) {
					$this->items->deleteIds(array_map(static fn ($item) => $item->getId(), $items));
				}
			} catch (\Throwable $e) {
				// One Reviewer's failure, an offline storage behind their link say, keeps their items for the next run and stops nobody else's
				$this->logger->warning('Deliver could not send a Reviewer their Digest', ['exception' => $e, 'reviewer' => $reviewerId]);
			}
		}
	}
}
