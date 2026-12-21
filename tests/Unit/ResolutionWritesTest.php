<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Unit;

use PHPUnit\Framework\TestCase;

/**
 * A Comment is resolved at most once per Asset (ADR 0026), which a database
 * cannot hold as a unique index, as the Asset is the Version's. So a
 * Resolution is only ever written by ResolutionMapper::settle(), which takes
 * whatever the Asset had in the same transaction. This reads the code:
 * whatever inserts one elsewhere could leave two on one Asset.
 */
class ResolutionWritesTest extends TestCase {
	public function testResolutionsAreWrittenOnlyThroughSettle(): void {
		$lib = dirname(__DIR__, 2) . '/lib/';
		$files = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($lib, \FilesystemIterator::SKIP_DOTS));
		$found = [];
		foreach ($files as $file) {
			$path = substr($file->getPathname(), strlen($lib));
			// A shipped migration works on tables as they were
			if (!str_ends_with($path, '.php') || str_starts_with($path, 'Migration/') || $path === 'Db/ResolutionMapper.php') {
				continue;
			}
			$code = (string)file_get_contents($file->getPathname());
			if (preg_match("/['\"]deliver_resolutions['\"]/", $code) === 1) {
				$found[] = "$path names the Resolution table";
			}
			if (preg_match('/->resolutions->(insert|update|insertOrUpdate)\(/', $code) === 1) {
				$found[] = "$path writes a Resolution past settle()";
			}
		}
		$mapper = (string)file_get_contents($lib . 'Db/ResolutionMapper.php');
		self::assertSame(1, preg_match_all('/->insert\(/', $mapper), 'settle() is the one insert, inside its transaction');
		self::assertSame([], $found, 'Resolve and reopen through ResolutionMapper::settle()');
	}
}
