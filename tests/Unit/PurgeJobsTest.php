<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Unit;

use PHPUnit\Framework\TestCase;

/** `occ deliver:purge` removes every background job Deliver has; one it forgot would stay in the instance's job list */
class PurgeJobsTest extends TestCase {
	public function testThePurgeRemovesEveryBackgroundJob(): void {
		$jobs = array_map(static fn (string $file) => basename($file, '.php'), glob(__DIR__ . '/../../lib/BackgroundJob/*.php') ?: []);
		self::assertNotSame([], $jobs, 'the jobs are where they were');
		$code = (string)file_get_contents(__DIR__ . '/../../lib/Command/Purge.php');
		self::assertSame(1, preg_match('/const JOBS = \\[(.*?)\\]/s', $code, $list), 'the list is where it was');
		preg_match_all('/(\\w+)::class/', $list[1], $listed);
		$named = $listed[1];
		sort($jobs);
		sort($named);
		self::assertSame($jobs, $named);
	}
}
