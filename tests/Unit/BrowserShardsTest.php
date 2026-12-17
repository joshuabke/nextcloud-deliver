<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Unit;

use PHPUnit\Framework\TestCase;

/**
 * CI shards the browser tests (npx playwright test --shard), which takes a file
 * whole unless it runs in parallel mode. A spec file in parallel mode, as
 * review.spec.js, keeps each of its describe blocks in order in one worker only
 * with mode 'default' as the block's first line: a block without it would be
 * cut into pieces, each with its own beforeAll, and its tests that build on the
 * ones before would run without them. This reads the spec files, as no failing
 * test points at a forgotten line.
 */
class BrowserShardsTest extends TestCase {
	public function testEveryDescribeBlockOfAParallelSpecFileRunsInOrder(): void {
		$found = [];
		foreach (glob(dirname(__DIR__) . '/e2e/*.spec.js') as $path) {
			$lines = file($path, FILE_IGNORE_NEW_LINES);
			if (!in_array("test.describe.configure({ mode: 'parallel' })", $lines, true)) {
				continue;
			}
			foreach ($lines as $index => $line) {
				if (preg_match('/^test\.describe\(/', $line) === 1 && ($lines[$index + 1] ?? '') !== "\ttest.describe.configure({ mode: 'default' })") {
					$found[] = basename($path) . ':' . ($index + 1) . ' ' . $line;
				}
			}
		}
		self::assertSame([], $found, "Make test.describe.configure({ mode: 'default' }) the first line of these describe blocks");
	}
}
