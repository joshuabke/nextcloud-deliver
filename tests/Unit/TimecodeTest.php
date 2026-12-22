<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Unit;

use OCA\Deliver\Service\Timecode;
use PHPUnit\Framework\TestCase;

/** The same cases as src/lib/timecode.spec.js, so server and client count alike */
class TimecodeTest extends TestCase {
	public function testWholeFramesPerTimecodeSecond(): void {
		self::assertSame('00:00:00:00', Timecode::format(0, 25, 1));
		self::assertSame('00:00:00:24', Timecode::format(24, 25, 1));
		self::assertSame('00:01:00:00', Timecode::format(1500, 25, 1));
		self::assertSame('00:00:01:00', Timecode::format(24, 24000, 1001), '23.976 counts 24 per timecode second');
		self::assertSame('01:00:09:22', Timecode::format(90247, 25, 1));
	}

	public function testDropFrameSkipsNumbersExceptEveryTenthMinute(): void {
		self::assertSame('00:00:59;28', Timecode::format(1798, 30000, 1001, true));
		self::assertSame('00:01:00;02', Timecode::format(1800, 30000, 1001, true));
		self::assertSame('00:10:00;00', Timecode::format(17982, 30000, 1001, true));
	}

	/** The rates are those of two short videos whose Frames differ in length; the expected Frames were worked out with integers of any size */
	public function testScalingAFrameIsExactWhereTheProductPassesAnInteger(): void {
		[$num, $den] = [270089 * 16_200_000, 8_100_000 * 270179];
		self::assertSame(12_155_949, Timecode::scaled(6_080_000, $num, $den));
		self::assertSame(2_159_370, Timecode::scaled(1_080_045, $num, $den));
		self::assertSame(2_147_483_757, Timecode::scaled(2 ** 31 - 1, 2_147_483_647 * 2_147_483_629, 2_147_483_587 * 2_147_483_579));
		// Exactly a whole number, and one less than it: a float has both as the same
		self::assertSame(2 ** 31 - 1, Timecode::scaled(2 ** 31 - 1, 2 ** 61, 2 ** 61));
		self::assertSame(2 ** 31 - 2, Timecode::scaled(2 ** 31 - 1, 2 ** 61 - 1, 2 ** 61));
		self::assertSame([0, 41, -42], [Timecode::scaled(0, 1001, 24), Timecode::scaled(1, 1001, 24), Timecode::scaled(-1, 1001, 24)]);
		self::assertSame(2 ** 62, Timecode::scaled(2 ** 40, 2 ** 61, 1), 'no further than that');
	}

	public function testReadingIsTheInverse(): void {
		self::assertSame(90247, Timecode::toFrames('01:00:09:22', 25, 1));
		self::assertSame(1800, Timecode::toFrames('00:01:00;02', 30000, 1001));
		self::assertSame(17982, Timecode::toFrames('00:10:00;00', 30000, 1001));
		self::assertSame(0, Timecode::toFrames('not a timecode', 25, 1));
	}
}
