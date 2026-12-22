<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\TestCase;

/**
 * `occ deliver:worker` as an admin has it running for months, by systemd or
 * Compose, while files are written again, settings change, Deliver is updated
 * and workers die (story 78). ffmpeg makes the fixtures.
 */
class WorkerTest extends TestCase {
	/** ProRes with sound: no browser plays it, so it takes a Proxy, a Thumbnail Strip and a Waveform */
	private const PRORES = '-f lavfi -i testsrc=size=1920x1080:rate=25:duration=%1$d -f lavfi -i sine=duration=%1$d -c:v prores_ks -profile:v 0 -c:a pcm_s16le -shortest -f mov';

	private NextcloudClient $nc;
	private string $root;
	private int $projectId;
	private string $fixture;
	/** @var list<int> the workers this test started */
	private array $workers = [];
	private ?int $storageId = null;
	/** Whether this test switched files_external on, to switch it off again for the rest of the run */
	private bool $enabledApp = false;

	protected function setUp(): void {
		exec('ffmpeg -version 2>&1', $output, $code);
		if ($code !== 0) {
			self::markTestSkipped('no ffmpeg to make the fixtures');
		}
		$this->nc = new NextcloudClient(
			getenv('DELIVER_TEST_URL') ?: 'http://localhost',
			getenv('DELIVER_TEST_USER') ?: 'admin',
			getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123',
		);
		// What other tests left in the queue would run first
		$this->occ('deliver:worker --once');
		$this->root = 'deliver-test-' . bin2hex(random_bytes(4));
		$this->nc->mkdir($this->root);
		$created = $this->nc->ocs('POST', '/projects', ['folderId' => $this->nc->fileId($this->root)]);
		self::assertSame(201, $created['status'], json_encode($created['data']));
		$this->projectId = $created['data']['id'];
		$this->fixture = sys_get_temp_dir() . '/deliver-fixture-' . bin2hex(random_bytes(4));
	}

	protected function tearDown(): void {
		foreach ($this->workers as $pid) {
			posix_kill($pid, SIGKILL);
		}
		// Whatever ffmpeg of a killed worker still waits for
		if (isset($this->fixture)) {
			touch($this->fixture . '.go');
		}
		$this->occ('maintenance:mode --off');
		if (isset($this->projectId)) {
			$this->nc->ocs('PUT', '/admin/settings', ['ffmpegPath' => '', 'maxHeight' => 1080]);
			$this->nc->deleteProject($this->projectId);
			$this->nc->delete($this->root);
			$this->nc->emptyTrash();
		}
		if ($this->storageId !== null) {
			$this->occ("files_external:delete -y {$this->storageId}");
		}
		if ($this->enabledApp) {
			$this->nc->ocsForm('DELETE', '/ocs/v2.php/cloud/apps/files_external');
		}
		if ($this->storageId !== null) {
			$this->occ('config:system:delete allow_local_remote_servers');
		}
		array_map('unlink', glob($this->fixture . '*') ?: []);
	}

	private function occ(string $args): string {
		exec("php /var/www/html/occ $args 2>&1", $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
		return implode("\n", $output);
	}

	/** Starts a worker that keeps running, or with other options, by its path and from another folder */
	private function worker(string $options = '--sleep=1 -v', string $log = '/dev/null'): int {
		$pid = (int)shell_exec(sprintf('cd / && php -d precision=9 /var/www/html/occ deliver:worker %s > %s 2>&1 & echo $!', $options, escapeshellarg($log)));
		// The shell that started it ends with the call, so the process is nobody's to reap but init's
		return $this->workers[] = $pid;
	}

	private function until(callable $there, string $what, int $seconds = 90): void {
		for ($i = 0; $i < $seconds * 5; $i++) {
			if ($there()) {
				return;
			}
			usleep(200_000);
		}
		self::fail($what);
	}

	private function master(int $seconds): string {
		exec('ffmpeg -v error -y ' . sprintf(self::PRORES, $seconds) . ' ' . escapeshellarg($this->fixture) . ' 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
		return (string)file_get_contents($this->fixture);
	}

	/** @return array<string, mixed> the Version as the Review view sees it */
	private function version(int $id): array {
		return $this->nc->ocs('GET', "/versions/$id")['data']['versions'][0];
	}

	private function versionId(): int {
		return $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['versions'][0]['id'];
	}

	/** @return array{0: ?int, 1: list<string>} the length in Frames, and the states of Proxy, Thumbnail Strip and Waveform once they all ended */
	private function made(int $id): array {
		$this->until(fn () => $this->jobs($id) === [], 'the worker makes what waits');
		$version = $this->version($id);
		return [$version['durationFrames'], array_map(static fn (string $kind) => $version['derived'][$kind]['state'], ['proxy', 'thumbs', 'waveform'])];
	}

	/** @return list<array{kind: string, state: string, claimed_by: ?string}> the jobs of a Version that wait or run */
	private function jobs(int $id): array {
		return $this->sql("SELECT kind, state, claimed_by FROM *PREFIX*deliver_jobs WHERE state IN ('queued', 'running') AND version_id = $id ORDER BY id");
	}

	/** @return list<array<string, mixed>> */
	private function sql(string $query): array {
		$run = str_starts_with($query, 'SELECT') ? 'echo json_encode($db->executeQuery(%s)->fetchAll());' : '$db->executeStatement(%s); echo "[]";';
		exec('php -r ' . escapeshellarg('require "/var/www/html/lib/base.php"; $db = \\OCP\\Server::get(\\OCP\\IDBConnection::class); ' . sprintf($run, var_export($query, true))), $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
		return json_decode(implode('', $output), true);
	}

	/** ffmpeg waits at a Proxy until the test lets it go on */
	private function ffmpegThatWaits(): void {
		file_put_contents($this->fixture . '.ffmpeg', sprintf(
			"#!/bin/sh\ncase \"\$*\" in *0:v:0*libx264*0:a*|*0:v:0*0:a:0*) touch %1\$s.running; while [ ! -e %1\$s.go ]; do sleep 0.2; done;; esac\nexec ffmpeg \"\$@\"\n",
			escapeshellarg($this->fixture),
		));
		chmod($this->fixture . '.ffmpeg', 0755);
		self::assertSame(200, $this->nc->ocs('PUT', '/admin/settings', ['ffmpegPath' => $this->fixture . '.ffmpeg'])['status']);
	}

	public function testAWorkerThatKeepsRunningMakesWhatIsRegeneratedAndWrittenAgain(): void {
		$worker = $this->worker();
		$this->nc->put("{$this->root}/master.mov", $this->master(2));
		$id = $this->versionId();
		$ready = ['ready', 'ready', 'ready'];
		self::assertSame([50, $ready], $this->made($id));

		self::assertSame(200, $this->nc->ocs('POST', "/versions/$id/regenerate")['status']);
		self::assertSame([50, $ready], $this->made($id), 'regenerated');
		$this->looksAtTheQueue();
		$open = count(glob("/proc/$worker/fd/*") ?: []);

		// A setting saved while the worker waits counts for its next job
		self::assertSame(200, $this->nc->ocs('PUT', '/admin/settings', ['maxHeight' => 720])['status']);
		$this->nc->put("{$this->root}/master.mov", $this->master(1));
		self::assertSame([25, $ready], $this->made($id), 'written again');
		file_put_contents($this->fixture . '-proxy', $this->nc->request('GET', $this->version($id)['derived']['proxy']['url'])['body']);
		self::assertSame('720', trim((string)shell_exec('ffprobe -v error -select_streams v:0 -show_entries stream=height -of csv=p=0 ' . escapeshellarg($this->fixture . '-proxy'))));

		$this->looksAtTheQueue();
		self::assertFileExists("/proc/$worker", 'the same process all along, for whatever watches over it');
		$this->until(fn () => str_contains((string)file_get_contents("/proc/$worker/cmdline"), 'precision=9'), 'with the options PHP was started with', 10);
		self::assertLessThanOrEqual($open + 1, count(glob("/proc/$worker/fd/*") ?: []), 'it keeps no file or connection open of its earlier jobs');
	}

	public function testAFileOnOtherStorageWrittenAgainIsReadAgain(): void {
		$enabled = $this->nc->ocsForm('GET', '/ocs/v2.php/cloud/apps?filter=enabled');
		if (!in_array('files_external', $enabled['data']['apps'], true)) {
			self::assertSame(200, $this->nc->ocsForm('POST', '/ocs/v2.php/cloud/apps/files_external')['status']);
			$this->enabledApp = true;
		}
		// As any storage but a local disk, another Nextcloud hands ffmpeg a copy: here this one itself, with another of its folders
		$source = "{$this->root}-dav";
		$this->nc->mkdir($source);
		try {
			$created = $this->occ("files_external:create /{$this->root}/Remote owncloud password::password -c host=http://localhost -c root=" . escapeshellarg("/$source")
				. ' -c secure=false -c user=' . escapeshellarg($this->nc->user) . ' -c password=' . escapeshellarg(getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123'));
			self::assertSame(1, preg_match('/id (\d+)/', $created, $m), $created);
			$this->storageId = (int)$m[1];
			$this->occ('config:system:set allow_local_remote_servers --value true --type boolean');
			$this->occ("files_external:applicable {$this->storageId} --add-user " . escapeshellarg($this->nc->user));
			self::assertSame(207, $this->nc->request('PROPFIND', "/remote.php/dav/files/{$this->nc->user}/", null, ['Depth: 1'])['status']);

			$copies = fn (): array => glob(sys_get_temp_dir() . '/oc_tmp_*') ?: [];
			$before = $copies();
			$worker = $this->worker();
			$this->nc->put("{$this->root}/Remote/master.mov", $this->master(2));
			$id = $this->versionId();
			self::assertSame([50, ['ready', 'ready', 'ready']], $this->made($id));
			$this->nc->put("{$this->root}/Remote/master.mov", $this->master(1));
			self::assertSame([25, ['ready', 'ready', 'ready']], $this->made($id), 'made of the new cut');
			$this->until(fn () => array_diff($copies(), $before) === [], 'the copies go with each job, not with the worker', 10);
			self::assertFileExists("/proc/$worker");
		} finally {
			$this->nc->delete($source);
		}
	}

	public function testAJobOfAWorkerThatDiedGoesOnWithTheNextWorker(): void {
		$this->ffmpegThatWaits();
		$dead = $this->worker();
		$this->nc->put("{$this->root}/master.mov", $this->master(1));
		$id = $this->versionId();
		$this->until(fn () => file_exists($this->fixture . '.running'), 'ffmpeg makes the Proxy');
		posix_kill($dead, SIGKILL);
		$this->until(fn () => !posix_kill($dead, 0), 'the worker is gone');
		touch($this->fixture . '.go');
		self::assertContains('running', array_column($this->jobs($id), 'state'));
		$this->occ('deliver:worker --once');
		self::assertSame([25, ['ready', 'ready', 'ready']], $this->made($id));
	}

	public function testAWorkerLeavesTheJobsOfOthersThatRun(): void {
		$this->ffmpegThatWaits();
		$this->worker();
		$this->nc->put("{$this->root}/master.mov", $this->master(1));
		$id = $this->versionId();
		$this->until(fn () => file_exists($this->fixture . '.running'), 'ffmpeg makes the Proxy');
		$running = fn (): array => array_values(array_filter($this->jobs($id), static fn (array $job) => $job['state'] === 'running'));
		$before = $running();
		self::assertCount(1, $before);
		$this->occ('deliver:worker --once');
		self::assertSame($before, $running(), 'another worker on this machine is at it');
		touch($this->fixture . '.go');
		self::assertSame([25, ['ready', 'ready', 'ready']], $this->made($id));
	}

	public function testAJobThatKillsEveryWorkerIsNotTriedWithoutEnd(): void {
		$this->nc->put("{$this->root}/master.mov", $this->master(1));
		$id = $this->versionId();
		$gone = proc_open(['true'], [], $pipes);
		$pid = proc_get_status($gone)['pid'];
		proc_close($gone);
		$dies = fn (int $attempts) => $this->sql("UPDATE *PREFIX*deliver_jobs SET state = 'running', attempts = $attempts, started_at = " . time() . ", claimed_by = 'occ:" . gethostname() . ":$pid' WHERE version_id = $id");
		$dies(4);
		$this->occ('deliver:worker --once');
		self::assertSame(['running'], array_column($this->jobs($id), 'state'), 'it waits until it goes stale');
		$dies(1);
		$this->occ('deliver:worker --once');
		self::assertSame([25, ['ready', 'ready', 'ready']], $this->made($id));
	}

	public function testAWorkerThatHasAJobInMaintenanceModeGoesOnAfterwards(): void {
		$this->ffmpegThatWaits();
		$worker = $this->worker(log: $log = $this->fixture . '.log');
		$this->nc->put("{$this->root}/master.mov", $this->master(1));
		$id = $this->versionId();
		$this->until(fn () => file_exists($this->fixture . '.running'), 'ffmpeg makes the Proxy');
		$this->occ('maintenance:mode --on');
		touch($this->fixture . '.go');
		$this->until(fn () => $this->waits($log) === 1, 'the worker waits', 20);
		sleep(3);
		self::assertSame(['queued'], array_values(array_unique(array_column($this->jobs($id), 'state'))), 'no job starts meanwhile');
		self::assertFileExists("/proc/$worker");
		$this->occ('maintenance:mode --off');
		self::assertSame([25, ['ready', 'ready', 'ready']], $this->made($id));
		self::assertFileExists("/proc/$worker", 'the same process all along');

		// One without a job notices too, and ends when told to
		$this->looksAtTheQueue();
		$this->occ('maintenance:mode --on');
		$this->until(fn () => $this->waits($log) === 2, 'the worker waits', 20);
		posix_kill($worker, SIGTERM);
		$this->until(fn () => !posix_kill($worker, 0), 'the worker ends', 10);
	}

	public function testAWorkerGoesOnAfterAnUpdate(): void {
		$installed = trim($this->occ('config:app:get deliver installed_version'));
		$worker = $this->worker(log: $log = $this->fixture . '.log');
		try {
			$this->looksAtTheQueue();
			// As once the files of a new version are there
			$this->occ('config:app:set deliver installed_version --value=0.0.1');
			$this->until(fn () => $this->waits($log) === 1, 'the worker waits for the upgrade', 20);
			self::assertStringContainsString('Deliver was updated, starting anew', (string)file_get_contents($log));
			$this->occ('upgrade');
			self::assertSame($installed, trim($this->occ('config:app:get deliver installed_version')));
			$this->nc->put("{$this->root}/master.mov", $this->master(1));
			self::assertSame([25, ['ready', 'ready', 'ready']], $this->made($this->versionId()));
			self::assertFileExists("/proc/$worker", 'the same process all along');
		} finally {
			$this->occ("config:app:set deliver installed_version --value=$installed");
		}
	}

	/** Waits until the worker has started and is not just about to start anew: it says so each time it comes to the queue */
	private function looksAtTheQueue(): void {
		$this->occ('config:app:delete deliver worker_until');
		$this->until(fn () => $this->sql("SELECT configvalue FROM *PREFIX*appconfig WHERE appid = 'deliver' AND configkey = 'worker_until'") !== [], 'the worker comes to the queue');
	}

	/** How many times the worker said that it waits for Nextcloud */
	private function waits(string $log): int {
		return substr_count((string)file_get_contents($log), 'the worker goes on afterwards');
	}
}
