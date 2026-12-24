<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Unit;

use OCA\Deliver\Db\Tables;
use PHPUnit\Framework\TestCase;

/** `occ deliver:purge` drops exactly the tables the migrations leave, read from the migrations themselves */
class TablesTest extends TestCase {
	public function testTheListHoldsEveryTableTheMigrationsLeave(): void {
		$created = [];
		$dropped = [];
		foreach (glob(__DIR__ . '/../../lib/Migration/Version*.php') ?: [] as $migration) {
			$code = (string)file_get_contents($migration);
			preg_match_all("/createTable\\('([a-z_]+)'\\)/", $code, $made);
			preg_match_all("/dropTable\\('([a-z_]+)'\\)/", $code, $gone);
			$created = [...$created, ...$made[1]];
			$dropped = [...$dropped, ...$gone[1]];
		}
		self::assertNotSame([], $created, 'the migrations are where they were');
		$left = array_values(array_diff(array_unique($created), $dropped));
		sort($left);
		$listed = Tables::ALL;
		sort($listed);
		self::assertSame($left, $listed);
	}
}
