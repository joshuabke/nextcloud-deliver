<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Unit;

use OCA\Deliver\Service\Probe;
use PHPUnit\Framework\TestCase;

/** How a file's frame rate is read, without a file */
class ProbeTest extends TestCase {
	public function testARateStaysTheFractionItIs(): void {
		self::assertSame([24000, 1001], Probe::rate('24000/1001'));
		self::assertSame([16_200_000, 270179], Probe::rate('16200000/270179'));
		self::assertSame([null, null, null], [Probe::rate('0/0'), Probe::rate('25'), Probe::rate(null)]);
	}

	/** Half an hour of Frames of differing length at 90000 ticks a second, as ContainerProbe adds them up */
	public function testARateOfTwoVeryLargeNumbersComesDownToTheNearestThatFits(): void {
		$rate = Probe::rate('4860000000/162161617');
		self::assertNotNull($rate);
		self::assertLessThan(2 ** 31, max($rate));
		self::assertEqualsWithDelta(54000, 162161617 / 90000 * $rate[0] / $rate[1], 1e-6, 'the same Frames over the whole file');
		self::assertNull(Probe::rate('4860000000/1'), 'no rate at all');
	}
}
