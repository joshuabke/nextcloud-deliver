<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

/**
 * When a Reviewer's Digest is due (story 200): one mail with everything they
 * asked to hear of since the last one, every hour or once a day, as they
 * chose. At once needs no Digest; whatever waits for one when they switch
 * back goes out with the next hourly run.
 */
final class Digest {
	public const AT_ONCE = 'now';
	public const HOURLY = 'hour';
	public const DAILY = 'day';
	public const CHOICES = [self::AT_ONCE, self::HOURLY, self::DAILY];
	/** The daily Digest goes out with the first run from this hour on, in the instance's default time zone */
	public const DAILY_HOUR = 8;

	/**
	 * @param int $oldest when the oldest of what waits for them was queued, a Unix time
	 * @param \DateTimeImmutable $now in the time zone the daily hour counts in
	 */
	public static function due(string $every, int $oldest, \DateTimeImmutable $now): bool {
		if ($every !== self::DAILY) {
			return true;
		}
		// The last daily hour that has passed: today's, or before it yesterday's
		$cutoff = $now->setTime(self::DAILY_HOUR, 0);
		if ($cutoff > $now) {
			$cutoff = $cutoff->modify('-1 day');
		}
		return $oldest < $cutoff->getTimestamp();
	}
}
