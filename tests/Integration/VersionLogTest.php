<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\TestCase;

/**
 * Where a Version went: marking it Missing and deleting its review data
 * leave one line each in the Nextcloud log (#421).
 */
class VersionLogTest extends TestCase {
	private NextcloudClient $nc;
	private string $root;
	private int $projectId;
	/** @var ?string the log level before this test, '' for none set */
	private ?string $loglevel = null;
	private string $logFile;
	private int $logFrom;

	protected function setUp(): void {
		$this->nc = new NextcloudClient(
			getenv('DELIVER_TEST_URL') ?: 'http://localhost',
			getenv('DELIVER_TEST_USER') ?: 'admin',
			getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123',
		);
		$this->root = 'deliver-test-' . bin2hex(random_bytes(4));
		$this->nc->mkdir($this->root);
		$created = $this->nc->ocs('POST', '/projects', ['folderId' => $this->nc->fileId($this->root)]);
		self::assertSame(201, $created['status'], json_encode($created['data']));
		$this->projectId = $created['data']['id'];
		// The lock would stop what this tests: files going to the trash under review
		$this->nc->ocs('PUT', "/projects/{$this->projectId}", ['lockFiles' => false]);

		// Info lines reach the log from level 1 on; tearDown puts the level back
		$this->loglevel = $this->occ('config:system:get loglevel', true);
		$this->occ('config:system:set loglevel --value 1 --type integer');
		$this->logFile = $this->occ('config:system:get logfile', true)
			?: $this->occ('config:system:get datadirectory') . '/nextcloud.log';
		clearstatcache();
		$this->logFrom = is_file($this->logFile) ? (int)filesize($this->logFile) : 0;
	}

	protected function tearDown(): void {
		if ($this->loglevel === '') {
			$this->occ('config:system:delete loglevel');
		} elseif ($this->loglevel !== null) {
			$this->occ('config:system:set loglevel --type integer --value ' . escapeshellarg($this->loglevel));
		}
		$this->nc->deleteProject($this->projectId);
		$this->nc->delete($this->root);
		$this->nc->emptyTrash();
	}

	public function testTheLogTellsWhereAVersionWent(): void {
		$this->nc->put("{$this->root}/cut.mp4", 'not really a video');
		$this->nc->put("{$this->root}/teaser.mp4", 'not really a video');
		$cutFile = $this->nc->fileId("{$this->root}/cut.mp4");
		$teaserFile = $this->nc->fileId("{$this->root}/teaser.mp4");
		[$cut, $teaser] = [$this->asset('cut'), $this->asset('teaser')];
		$cutVersion = $cut['versions'][0]['id'];
		$teaserVersion = $teaser['versions'][0]['id'];

		$this->nc->delete("{$this->root}/cut.mp4");
		self::assertSame('missing', $this->asset('cut')['versions'][0]['state']);
		$this->nc->emptyTrash();
		$this->nc->ocs('GET', "/projects/{$this->projectId}"); // permanent deletion is found when the Project is read
		self::assertSame(200, $this->nc->ocs('DELETE', "/assets/{$teaser['id']}")['status']);

		$this->nc->put("{$this->root}/final.mp4", 'not really a video');
		$finalFile = $this->nc->fileId("{$this->root}/final.mp4");
		$final = $this->asset('final');
		$finalVersion = $final['versions'][0]['id'];
		self::assertSame(200, $this->nc->ocs('DELETE', "/projects/{$this->projectId}")['status']);
		$this->inNextcloud("\\OCP\\Server::get(\\OCP\\IDBConnection::class)->executeStatement('UPDATE *PREFIX*deliver_projects SET deleted_at = deleted_at - 86400 * 3650 WHERE id = {$this->projectId}');");
		$this->inNextcloud('\\OCP\\Server::get(\\OCA\\Deliver\\Service\\ProjectService::class)->scanAll();');

		$p = $this->projectId;
		self::assertSame([
			"Deliver marked Version $cutVersion of Asset {$cut['id']} (file $cutFile, Project $p) Missing: its file went to the trash",
			"Deliver deleted Version $cutVersion of Asset {$cut['id']} (file $cutFile, Project $p) with its review data: its file is gone from the file cache",
			"Deliver deleted Version $teaserVersion of Asset {$teaser['id']} (file $teaserFile, Project $p) with its review data: its Asset was taken out of Deliver",
			"Deliver deletes Project $p for good: it was deleted more than 30 days ago",
			"Deliver deleted Version $finalVersion of Asset {$final['id']} (file $finalFile, Project $p) with its review data: its Project was deleted for good",
		], $this->deliverLines());
	}

	/** @return array<string, mixed> the one Asset with this name, as the app page sees it */
	private function asset(string $name): array {
		$shown = $this->nc->ocs('GET', "/projects/{$this->projectId}");
		self::assertSame(200, $shown['status'], json_encode($shown['data']));
		$matching = array_values(array_filter($shown['data']['assets'], static fn (array $asset) => $asset['name'] === $name));
		self::assertCount(1, $matching, "expected exactly one Asset named $name");
		return $matching[0];
	}

	/**
	 * The scan looks at every Version on the instance, so only lines about
	 * this test's Project count.
	 *
	 * @return list<string> the messages Deliver logged at info level since setUp about this test's Project and its Versions
	 */
	private function deliverLines(): array {
		clearstatcache();
		$size = (int)filesize($this->logFile);
		if ($size >= $this->logFrom) {
			$tail = (string)file_get_contents($this->logFile, false, null, $this->logFrom);
		} else {
			// Rotated in between: the rest of the old log lies in the rotated file
			$rotated = $this->logFile . '.1';
			self::assertFileExists($rotated, "the log shrank below where this test began, and there is no $rotated");
			$tail = file_get_contents($rotated, false, null, $this->logFrom) . file_get_contents($this->logFile);
		}
		$lines = [];
		foreach (array_filter(explode("\n", $tail)) as $line) {
			$entry = json_decode($line, true);
			$message = (string)($entry['message'] ?? '');
			if (($entry['app'] ?? null) === 'deliver' && ($entry['level'] ?? null) === 1
				&& preg_match('/\bProject ' . $this->projectId . '\b/', $message) === 1) {
				$lines[] = $message;
			}
		}
		return $lines;
	}

	/** @return string what occ printed, trimmed; with $mayFail an exit code other than 0 gives '' */
	private function occ(string $args, bool $mayFail = false): string {
		exec('php /var/www/html/occ ' . $args . ' 2>&1', $output, $status);
		if ($status !== 0 && $mayFail) {
			return '';
		}
		self::assertSame(0, $status, implode("\n", $output));
		return trim(implode("\n", $output));
	}

	/** Runs PHP inside this Nextcloud, for what no API does: the days passing */
	private function inNextcloud(string $code): void {
		exec('php -r ' . escapeshellarg('require "/var/www/html/lib/base.php"; \\OCP\\Server::get(\\OCP\\App\\IAppManager::class)->loadApp("deliver"); ' . $code) . ' 2>&1', $output, $status);
		self::assertSame(0, $status, implode("\n", $output));
	}
}
