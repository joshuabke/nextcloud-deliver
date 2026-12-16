<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Unit;

use OCA\Deliver\Service\Digest;
use PHPUnit\Framework\TestCase;

/** When a Reviewer's Digest goes out (story 200), the daily one at 8:00 */
class DigestTest extends TestCase {
	private static function at(string $time): \DateTimeImmutable {
		return new \DateTimeImmutable($time, new \DateTimeZone('Europe/Berlin'));
	}

	public function testHourlyGoesWithEveryRun(): void {
		$now = self::at('2026-12-16 10:05');
		self::assertTrue(Digest::due(Digest::HOURLY, $now->getTimestamp(), $now));
		// What waits when they switch back to at once goes with the next run too
		self::assertTrue(Digest::due(Digest::AT_ONCE, $now->getTimestamp(), $now));
	}

	public function testDailyGoesWithTheFirstRunFromEightOn(): void {
		$queued = self::at('2026-12-16 07:30')->getTimestamp();
		self::assertFalse(Digest::due(Digest::DAILY, $queued, self::at('2026-12-16 07:59')));
		self::assertTrue(Digest::due(Digest::DAILY, $queued, self::at('2026-12-16 08:00')));
		self::assertTrue(Digest::due(Digest::DAILY, $queued, self::at('2026-12-16 08:05')));
		// A cron that did not run for a day sends it with its next run
		self::assertTrue(Digest::due(Digest::DAILY, $queued, self::at('2026-12-17 23:00')));
	}

	public function testWhatCameAfterEightWaitsForTheNextDay(): void {
		$queued = self::at('2026-12-16 08:10')->getTimestamp();
		self::assertFalse(Digest::due(Digest::DAILY, $queued, self::at('2026-12-16 09:05')));
		self::assertFalse(Digest::due(Digest::DAILY, $queued, self::at('2026-12-16 23:59')));
		self::assertFalse(Digest::due(Digest::DAILY, $queued, self::at('2026-12-17 07:59')));
		self::assertTrue(Digest::due(Digest::DAILY, $queued, self::at('2026-12-17 08:01')));
	}

	public function testEightIsLocalTimeAcrossTheChangeToSummerTime(): void {
		$queued = self::at('2026-03-28 20:00')->getTimestamp();
		self::assertFalse(Digest::due(Digest::DAILY, $queued, self::at('2026-03-29 07:59')));
		self::assertTrue(Digest::due(Digest::DAILY, $queued, self::at('2026-03-29 08:00')));
	}
}
