<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Unit;

use OCA\Deliver\Service\ContainerProbe;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/** A WAV's header comes from whoever uploads it, and sizes how its PCM is read for the Waveform */
class WavPeaksTest extends TestCase {
	/** A PCM WAV of this data, its header saying what it is given */
	private static function wav(int $channels, int $sampleRate, int $block, int $bits, string $data): string {
		$fmt = pack('vvVVvv', 1, $channels, $sampleRate, $sampleRate * $block, $block, $bits);
		return 'RIFF' . pack('V', 4 + 8 + strlen($fmt) + 8 + strlen($data)) . 'WAVE'
			. 'fmt ' . pack('V', strlen($fmt)) . $fmt
			. 'data' . pack('V', strlen($data)) . $data;
	}

	private static function peaks(string $wav): ?array {
		$path = tempnam(sys_get_temp_dir(), 'deliver-wav-');
		file_put_contents($path, $wav);
		try {
			return (new ContainerProbe())->wavPeaks($path);
		} finally {
			unlink($path);
		}
	}

	public function testAFileOfNothingButEmptyChunksIsNotWalkedToItsEnd(): void {
		$empty = '';
		for ($i = 0; $i < 2000; $i++) {
			$empty .= sprintf('%04x', $i) . pack('V', 0);
		}
		$wav = self::wav(1, 8000, 2, 16, str_repeat("\0\1", 8000));
		self::assertNull(self::peaks(substr($wav, 0, 12) . $empty . substr($wav, 12)));
		self::assertNotNull(self::peaks(substr($wav, 0, 12) . substr($empty, 0, 8 * 100) . substr($wav, 12)), 'a hundred are walked past');
	}

	public function testReadingStopsWhenItsTimeIsUp(): void {
		$path = tempnam(sys_get_temp_dir(), 'deliver-wav-');
		file_put_contents($path, self::wav(1, 8000, 2, 16, str_repeat("\0\1", 8000)));
		try {
			$this->expectExceptionCode(124);
			(new ContainerProbe())->wavPeaks($path, -1);
		} finally {
			unlink($path);
		}
	}

	/** @return array<string, array{int, int, int, int}> channels, sample rate, block align, bits */
	public static function nonsense(): array {
		return [
			// One peak over 8 MB of data would once have read and unpacked them in one go
			'a sample rate past any recorder' => [1, 0xFFFFFFFF, 2, 16],
			'no sample rate' => [1, 0, 2, 16],
			'a block that does not fit the channels' => [1, 8000, 4096, 16],
			'no channels' => [0, 8000, 0, 16],
			// 8 MB at one sample a second: past 2 000 000 seconds a peak a second, 4 million of them
			'a sample rate so low it makes millions of peaks' => [1, 1, 2, 16],
		];
	}

	#[DataProvider('nonsense')]
	public function testAHeaderThatSaysNonsenseIsNotRead(int $channels, int $sampleRate, int $block, int $bits): void {
		$before = memory_get_peak_usage();
		$started = microtime(true);
		self::assertNull(self::peaks(self::wav($channels, $sampleRate, $block, $bits, str_repeat("\x00\x40", 4 * 1024 * 1024))));
		self::assertLessThan(1.0, microtime(true) - $started);
		self::assertLessThan(20 * 1024 * 1024, memory_get_peak_usage() - $before, 'no more than the file itself');
	}

	public function testASensibleOneGivesItsPeaksAtTheRate(): void {
		// A second at 8 kHz, half of full scale
		[$rate, $peaks] = self::peaks(self::wav(1, 8000, 2, 16, str_repeat(pack('v', 16384), 8000)));
		self::assertSame(50, $rate);
		self::assertSame(array_fill(0, 50, 128), array_values(unpack('C*', $peaks)));
	}
}
