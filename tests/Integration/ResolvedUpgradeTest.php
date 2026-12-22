<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * The update that makes a Resolution of each resolved Comment (ADR 0026). When
 * it is interrupted, Nextcloud runs the step again from the start, so the step
 * has to finish what is left, whatever the first run got done.
 */
class ResolvedUpgradeTest extends TestCase {
	private const STEP = '$step = new \OCA\Deliver\Migration\Version1034Date20261221000000(\OCP\Server::get(\OCP\IDBConnection::class));'
		. ' $schema = static fn () => new \OC\DB\SchemaWrapper(\OCP\Server::get(\OC\DB\Connection::class));';

	/** Runs PHP inside this Nextcloud and returns what it printed */
	private function inNextcloud(string $code): string {
		exec('php -r ' . escapeshellarg('require "/var/www/html/lib/base.php"; \OCP\Server::get(\OCP\App\IAppManager::class)->loadApp("deliver"); ' . $code) . ' 2>&1', $output, $status);
		self::assertSame(0, $status, implode("\n", $output));
		return implode("\n", $output);
	}

	private function sql(string $sql): void {
		$this->inNextcloud('\OCP\Server::get(\OCP\IDBConnection::class)->executeStatement(' . var_export($sql, true) . ');');
	}

	/** @return array<string, array{string}> */
	public static function interruptions(): array {
		return [
			'before the Versions got their column' => ['$versions->dropIndex("deliver_ver_source_idx"); $versions->dropColumn("source_id");'],
			'before the column got its index' => ['$versions->dropIndex("deliver_ver_source_idx");'],
			'after both' => [''],
		];
	}

	/** On MySQL every schema change stands on its own, so the new table can be there without the rest */
	#[DataProvider('interruptions')]
	public function testASecondRunAddsWhatTheSchemaLacks(string $missing): void {
		// On the schema as read, never written back
		$found = $this->inNextcloud(self::STEP . ' $was = $schema(); $versions = $was->getTable("deliver_versions"); ' . $missing
			. ' $new = $step->changeSchema(new \OC\Migration\NullOutput(), static fn () => $was, []) ?? $was; $versions = $new->getTable("deliver_versions");'
			. ' echo json_encode([$new->hasTable("deliver_resolutions"), $versions->hasColumn("source_id"), $versions->hasIndex("deliver_ver_source_idx")]);');
		self::assertSame('[true,true,true]', $found);
	}

	public function testASecondRunTakesOverTheResolvedCommentsThatAreLeft(): void {
		$nc = new NextcloudClient(
			getenv('DELIVER_TEST_URL') ?: 'http://localhost',
			getenv('DELIVER_TEST_USER') ?: 'admin',
			getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123',
		);
		$root = 'deliver-test-' . bin2hex(random_bytes(4));
		$nc->mkdir($root);
		$nc->put("$root/cut.mp4", 'not really a video');
		$project = $nc->ocs('POST', '/projects', ['folderId' => $nc->fileId($root)])['data']['id'];
		try {
			$version = $nc->ocs('GET', "/projects/$project")['data']['assets'][0]['versions'][0]['id'];
			$comment = function (string $body, ?int $parent = null) use ($nc, $version): int {
				$created = $nc->ocs('POST', "/versions/$version/comments", ['inFrame' => 1, 'body' => $body] + ($parent === null ? [] : ['parentId' => $parent]));
				self::assertSame(201, $created['status'], json_encode($created['data']));
				return $created['data']['id'];
			};
			[$taken, $left, $open] = [$comment('taken over by the first run'), $comment('left by it'), $comment('never resolved')];
			$reply = $comment('a Reply', $left);

			// The flag as it was before the update, and what a first run got done
			$this->sql('ALTER TABLE *PREFIX*deliver_comments ADD resolved BOOLEAN');
			try {
				$this->sql("UPDATE *PREFIX*deliver_comments SET resolved = true WHERE id IN ($taken, $left, $reply)");
				$this->sql("INSERT INTO *PREFIX*deliver_resolutions (comment_id, version_id) VALUES ($taken, $version)");
				// Twice: the last thing an interruption can keep Nextcloud from is noting the step as done
				$run = '$step->postSchemaChange(new \OC\Migration\NullOutput(), $schema, []);';
				$this->inNextcloud(self::STEP . $run . $run);
			} finally {
				$this->sql('ALTER TABLE *PREFIX*deliver_comments DROP COLUMN resolved');
			}

			$rows = json_decode($this->inNextcloud('echo json_encode(\OCP\Server::get(\OCP\IDBConnection::class)->executeQuery("SELECT comment_id, version_id FROM *PREFIX*deliver_resolutions WHERE version_id = ' . $version . ' ORDER BY comment_id")->fetchAll());'), true, flags: JSON_THROW_ON_ERROR);
			self::assertEquals([['comment_id' => $taken, 'version_id' => $version], ['comment_id' => $left, 'version_id' => $version]], $rows, 'each resolved Comment once, no Reply');
			$shown = array_column($nc->ocs('GET', "/versions/$version/comments")['data']['comments'], 'resolved', 'id');
			self::assertSame([true, true, false], [$shown[$taken], $shown[$left], $shown[$open]]);
		} finally {
			$nc->deleteProject($project);
			$nc->delete($root);
		}
	}
}
