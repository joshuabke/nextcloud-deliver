<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\TestCase;

/**
 * Taking Deliver out of an instance: disabling it lifts its file locks and
 * keeps its data, `occ deliver:purge` deletes the data and disables it, and
 * the files in review stay as they are. Like the other occ-driven tests this
 * runs inside the Nextcloud container. It leaves Deliver enabled again, with
 * empty tables, for the tests after it.
 */
class PurgeTest extends TestCase {
	private NextcloudClient $admin;
	private NextcloudClient $nc;
	private string $owner;
	private string $root;
	private int $projectId;
	private int $versionId;

	protected function setUp(): void {
		$this->admin = new NextcloudClient(
			getenv('DELIVER_TEST_URL') ?: 'http://localhost',
			getenv('DELIVER_TEST_USER') ?: 'admin',
			getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123',
		);
		$this->owner = 'deliver-purge-' . bin2hex(random_bytes(4));
		$password = 'Deliver-' . bin2hex(random_bytes(8));
		$this->admin->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $this->owner, 'password' => $password]);
		$this->nc = $this->admin->withUser($this->owner, $password);
		$this->root = 'deliver-test-' . bin2hex(random_bytes(4));
		$this->nc->mkdir($this->root);
		$this->nc->put("{$this->root}/cut.mp4", 'not really a video');
		$created = $this->nc->ocs('POST', '/projects', ['folderId' => $this->nc->fileId($this->root)]);
		self::assertSame(201, $created['status'], json_encode($created['data']));
		$this->projectId = $created['data']['id'];
		$this->versionId = $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['versions'][0]['id'];
		$comment = $this->nc->ocs('POST', "/versions/{$this->versionId}/comments", ['inFrame' => 5, 'body' => 'warmer please']);
		self::assertSame(201, $comment['status'], json_encode($comment['data']));
	}

	protected function tearDown(): void {
		self::occ('app:enable deliver');
		$this->webServerSees(true);
		$this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->owner}");
	}

	/** @return array{0: int, 1: string} exit code and output of an occ command */
	private static function occ(string $arguments): array {
		exec('php /var/www/html/occ ' . $arguments . ' 2>&1', $output, $code);
		return [$code, implode("\n", $output)];
	}

	/** Waits for the web server to follow a switch occ made: it keeps the app config in its local cache for some seconds */
	private function webServerSees(bool $enabled): void {
		for ($tries = 0; $tries < 50; $tries++) {
			$apps = $this->admin->ocsForm('GET', '/ocs/v2.php/cloud/apps?filter=enabled')['data']['apps'] ?? [];
			if (in_array('deliver', $apps, true) === $enabled) {
				return;
			}
			usleep(200_000);
		}
		self::fail('the web server takes Deliver for ' . ($enabled ? 'disabled' : 'enabled') . ' still');
	}

	private static function tableExists(string $table): bool {
		$code = sprintf("require '/var/www/html/lib/base.php'; echo json_encode(\\OCP\\Server::get(\\OCP\\IDBConnection::class)->tableExists(%s));", var_export($table, true));
		exec('php -r ' . escapeshellarg($code), $output);
		return json_decode((string)end($output), true) === true;
	}

	/** Runs the hourly scan now */
	private static function scan(): void {
		$listed = self::occ("background-job:list --class='OCA\\Deliver\\BackgroundJob\\ScanProjects' --output=json")[1];
		self::occ('background-job:execute ' . json_decode($listed, true)[0]['id'] . ' --force-execute');
	}

	/** @return array{0: int, 1: string} exit code and output of PHP run inside this Nextcloud, with its apps loaded */
	private static function inNextcloud(string $code): array {
		exec('php -r ' . escapeshellarg('require "/var/www/html/lib/base.php"; \\OCP\\Server::get(\\OCP\\App\\IAppManager::class)->loadApps(); ' . $code) . ' 2>&1', $output, $status);
		return [$status, implode("\n", $output)];
	}

	/** Has the owner comment on another file of theirs, in a Project without a folder */
	private function comment(string $path): void {
		$project = $this->nc->ocs('POST', '/projects', ['name' => 'More cuts'])['data']['id'];
		$enabled = $this->nc->ocs('POST', '/assets', ['fileId' => $this->nc->fileId($path), 'projectId' => $project]);
		self::assertSame(201, $enabled['status'], json_encode($enabled['data']));
		self::assertSame(201, $this->nc->ocs('POST', "/versions/{$enabled['data']['versionId']}/comments", ['inFrame' => 1, 'body' => 'hm'])['status']);
		self::assertSame('Deliver', $this->nc->lockedBy($path));
	}

	public function testDisablingLiftsTheLocksAndKeepsTheData(): void {
		$path = "{$this->root}/cut.mp4";
		$locked = $this->nc->lockedBy($path) !== null;

		self::assertSame(0, self::occ('app:disable deliver')[0]);
		self::assertNull($this->nc->lockedBy($path), 'nobody is locked out of a file while Deliver is off');
		self::assertTrue(self::tableExists('deliver_comments'), 'its data stays');

		self::assertSame(0, self::occ('app:enable deliver')[0]);
		$this->webServerSees(true);
		$comments = $this->nc->ocs('GET', "/versions/{$this->versionId}/comments");
		self::assertSame([200, 1], [$comments['status'], count($comments['data']['comments'])], 'and is there again');
		if ($locked) {
			self::scan();
			self::assertSame('Deliver', $this->nc->lockedBy($path), 'the hourly scan locks it again');
		}
	}

	public function testAFileInTheTrashWhileDeliverWasOffIsLockedOnceItIsBack(): void {
		$this->nc->mkdir('old');
		$this->nc->put('old/take.mp4', 'not really a video');
		$this->comment('old/take.mp4');
		self::assertSame(204, $this->nc->davStatus('DELETE', 'old'));

		self::assertSame(0, self::occ('app:disable deliver')[0]);
		self::assertSame(0, self::occ('app:enable deliver')[0]);
		$this->webServerSees(true);
		self::scan();
		self::assertSame('Deliver', $this->nc->lockedBy("{$this->root}/cut.mp4"), 'the scan locked what was there');
		$this->nc->restoreFromTrash('old');
		self::scan();
		self::assertSame('Deliver', $this->nc->lockedBy('old/take.mp4'));
	}

	public function testPurgeTakesDeliverOutAndLeavesTheFiles(): void {
		$path = "{$this->root}/cut.mp4";
		[$refused] = self::occ('deliver:purge --no-interaction');
		self::assertSame(1, $refused, 'not without --yes');
		self::assertTrue(self::tableExists('deliver_projects'));

		[$code, $output] = self::occ('deliver:purge --yes');
		self::assertSame(0, $code, $output);
		foreach (['deliver_projects', 'deliver_versions', 'deliver_comments', 'deliver_reviewers', 'deliver_review_links'] as $table) {
			self::assertFalse(self::tableExists($table), "$table is gone");
		}
		self::assertStringNotContainsString('"deliver"', self::occ('app:list --enabled --output=json')[1], 'Deliver is disabled');
		$this->webServerSees(false);
		self::assertNull($this->nc->lockedBy($path), 'its lock is gone');
		self::assertSame('not really a video', $this->nc->get($path), 'the file is as it was');
		self::assertSame(201, $this->nc->davStatus('PUT', "{$this->root}/cut_v2.mp4", 'the next cut'), 'and the folder takes files');

		self::assertSame(0, self::occ('app:enable deliver')[0], 'enabling it again starts afresh');
		$this->webServerSees(true);
		$projects = $this->nc->ocs('GET', '/projects');
		self::assertSame(200, $projects['status']);
		self::assertNotContains($this->projectId, array_column($projects['data'], 'id'), 'with none of the old Projects');
	}

	public function testDisablingCutOffHalfwayLeavesNoFileInReviewUnlocked(): void {
		$paths = ["{$this->root}/cut.mp4", 'other.mp4'];
		$this->nc->put('other.mp4', 'not really a video');
		$this->comment('other.mp4');
		self::scan();

		// Ends the process as the first lock is lifted, which writes the file's new ETag
		[$status, $output] = self::inNextcloud('
			\OCP\Server::get(\OCP\EventDispatcher\IEventDispatcher::class)->addListener(\OCP\Files\Cache\CacheEntryUpdatedEvent::class, static fn () => exit(9));
			\OCP\Server::get(\OCP\App\IAppManager::class)->disableApp("deliver");');
		self::assertSame(9, $status, $output);
		self::assertCount(1, array_filter($paths, fn (string $path) => $this->nc->lockedBy($path) === null), 'cut off after the first');

		self::assertSame(0, self::occ('app:enable deliver')[0]);
		$this->webServerSees(true);
		self::scan();
		self::assertSame(['Deliver', 'Deliver'], array_map($this->nc->lockedBy(...), $paths), 'the hourly scan locks both again');
	}

	public function testPurgeNamesTheFilesWhoseLockItCannotLift(): void {
		// Through the web server: enabled by occ, it would stay off there until its cached app config expires
		$enabled = $this->admin->ocsForm('GET', '/ocs/v2.php/cloud/apps?filter=enabled');
		self::assertSame(200, $enabled['status'], json_encode($enabled['data']));
		$hadExternal = in_array('files_external', $enabled['data']['apps'], true);
		if (!$hadExternal) {
			$on = $this->admin->ocsForm('POST', '/ocs/v2.php/cloud/apps/files_external');
			self::assertSame(200, $on['status'], json_encode($on['data']));
		}
		$dir = sys_get_temp_dir() . "/{$this->owner}";
		mkdir($dir);
		file_put_contents("$dir/away.mp4", 'not really a video');
		self::assertSame(1, preg_match('/id (\d+)/', self::occ('files_external:create /Storage local null::null -c datadir=' . escapeshellarg($dir))[1], $m));
		try {
			self::occ("files_external:applicable {$m[1]} --add-user {$this->owner}");
			self::assertSame(207, $this->nc->request('PROPFIND', "/remote.php/dav/files/{$this->owner}/", null, ['Depth: 1'])['status']);
			$fileId = $this->nc->fileId('Storage/away.mp4');
			$this->comment('Storage/away.mp4');
			// A locked file goes to the trash with its folder
			$this->nc->mkdir('old');
			$this->nc->put('old/trashed.mp4', 'not really a video');
			$this->comment('old/trashed.mp4');
			self::assertSame(204, $this->nc->davStatus('DELETE', 'old'));

			// A storage may hold names that Files takes from nobody
			[$status, $output] = self::inNextcloud(sprintf('\\OCP\\Server::get(\\OCP\\IDBConnection::class)->executeStatement("UPDATE *PREFIX*deliver_versions SET name = ? WHERE file_id = ?", ["away\\nocc status \\e[2K<info>.mp4", %d]);', $fileId));
			self::assertSame(0, $status, $output);

			rename($dir, "$dir-offline");
			try {
				[$code, $output] = self::occ('deliver:purge --yes');
			} finally {
				rename("$dir-offline", $dir);
			}
			self::assertSame(0, $code, $output);
			self::assertSame(1, preg_match_all('/^ +occ (files:lock --unlock (\d+) <user>)$/m', $output, $named), $output);
			self::assertSame([(string)$fileId], $named[2], 'the one file nobody reached, and no other');
			self::assertMatchesRegularExpression('/^  away\?occ status \?\[2K<info>\.mp4$/m', $output, 'its name on one line of its own, with nothing a terminal acts on');
			self::assertStringNotContainsString('keeps nothing.', $output);

			$this->nc->restoreFromTrash('old');
			self::assertNull($this->nc->lockedBy('old/trashed.mp4'), 'what lay in the trash comes back without its lock');
			self::assertSame('Deliver', $this->nc->lockedBy('Storage/away.mp4'));
			[$code, $output] = self::occ(str_replace('<user>', $this->owner, $named[1][0]));
			self::assertSame(0, $code, $output);
			self::assertNull($this->nc->lockedBy('Storage/away.mp4'), 'the command it names lifts the lock');
		} finally {
			self::occ("files_external:delete -y {$m[1]}");
			if (!$hadExternal) {
				$this->admin->ocsForm('DELETE', '/ocs/v2.php/cloud/apps/files_external');
			}
			unlink("$dir/away.mp4");
			rmdir($dir);
		}
	}

	public function testPurgeLiftsALockSetWhileItWaitsForTheWebServer(): void {
		$this->nc->put("{$this->root}/late.mp4", 'not really a video');
		self::assertContains('late', array_column($this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'], 'name'));
		// As another process would: files_lock remembers per process which files are locked, and the one that purges does not hear of it
		[$status, $output] = self::inNextcloud(sprintf('
			\OCP\Server::get(\OCP\EventDispatcher\IEventDispatcher::class)->addListener(\OCP\App\Events\AppDisableEvent::class, static function () {
				$file = \OCP\Server::get(\OCP\Files\IRootFolder::class)->getUserFolder(%s)->get(%s);
				(new \OCA\FilesLock\LockProvider(clone \OCP\Server::get(\OCA\FilesLock\Service\LockService::class)))->lock(new \OCP\Files\Lock\LockContext($file, \OCP\Files\Lock\ILock::TYPE_APP, "deliver"));
			});
			$command = \OCP\Server::get(\OCA\Deliver\Command\Purge::class);
			$command->run(new \Symfony\Component\Console\Input\ArrayInput(["--yes" => true]), new \Symfony\Component\Console\Output\ConsoleOutput());', var_export($this->owner, true), var_export("{$this->root}/late.mp4", true)));
		self::assertSame(0, $status, $output);
		self::assertNull($this->nc->lockedBy("{$this->root}/late.mp4"));
		self::assertMatchesRegularExpression('/^Lifted (?!0)\d+ file lock/m', $output);
	}

	public function testAPurgeThatStopsSaysHowToFinishIt(): void {
		[$status, $output] = self::inNextcloud('
			\OCP\Server::get(\OCP\EventDispatcher\IEventDispatcher::class)->addListener(\OCP\App\Events\AppDisableEvent::class, static fn () => throw new \RuntimeException("cut off"));
			$command = \OCP\Server::get(\OCA\Deliver\Command\Purge::class);
			$command->run(new \Symfony\Component\Console\Input\ArrayInput(["--yes" => true]), new \Symfony\Component\Console\Output\ConsoleOutput());');
		self::assertNotSame(0, $status, $output);
		self::assertStringContainsString('cut off', $output);
		self::assertTrue(self::tableExists('deliver_projects'), 'it had not come to the data');
		self::assertNotSame(0, self::occ('deliver:purge --yes')[0], 'disabled, Deliver has no commands');

		self::assertSame(2, preg_match_all('/`occ ([^`]+)`/', $output, $named), $output);
		foreach ([$named[1][0], "{$named[1][1]} --yes"] as $command) {
			[$code, $output] = self::occ($command);
			self::assertSame(0, $code, $output);
		}
		self::assertFalse(self::tableExists('deliver_projects'));
	}
}
