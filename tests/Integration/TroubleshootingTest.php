<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\TestCase;

/**
 * What an admin of a hosted Nextcloud, without a shell, has to go on: setup
 * checks on the overview, failed media jobs to retry, and a support report.
 */
class TroubleshootingTest extends TestCase {
	private NextcloudClient $nc;

	protected function setUp(): void {
		$this->nc = new NextcloudClient(
			getenv('DELIVER_TEST_URL') ?: 'http://localhost',
			getenv('DELIVER_TEST_USER') ?: 'admin',
			getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123',
		);
	}

	public function testTheSupportReportTellsVersionsQueueAndCountsButNoNames(): void {
		$root = 'deliver-test-' . bin2hex(random_bytes(4));
		$this->nc->mkdir($root);
		$this->nc->put("$root/secret-client-cut.mp4", 'not really a video');
		$project = $this->nc->ocs('POST', '/projects', ['folderId' => $this->nc->fileId($root)])['data']['id'];

		$report = $this->nc->ocs('GET', '/admin/report');
		self::assertSame(200, $report['status'], json_encode($report['data']));
		self::assertMatchesRegularExpression('/^\d+\.\d+\.\d+/', $report['data']['deliver']);
		self::assertContains($report['data']['backgroundJobs']['mode'], ['ajax', 'webcron', 'cron']);
		self::assertGreaterThan(0, $report['data']['counts']['versions']);
		self::assertStringNotContainsString('secret-client', json_encode($report['data']), 'no file or Project names');

		$this->nc->deleteProject($project);
		$this->nc->delete($root);
	}

	public function testFailedJobsShowOnTheOverviewAndGoBackIntoTheQueue(): void {
		$root = 'deliver-test-' . bin2hex(random_bytes(4));
		$this->nc->mkdir($root);
		$this->nc->put("$root/cut.mp4", 'not really a video');
		$project = $this->nc->ocs('POST', '/projects', ['folderId' => $this->nc->fileId($root)])['data']['id'];
		exec('php /var/www/html/occ deliver:worker --once 2>&1');

		$failed = fn () => $this->nc->ocs('GET', '/admin/settings')['data']['status']['states']['failed'] ?? 0;
		self::assertGreaterThan(0, $failed(), 'a file ffprobe cannot read fails its probe');
		exec('php /var/www/html/occ setupchecks --output=json', $output);
		$check = json_decode(implode('', $output), true)['system']['OCA\\Deliver\\SetupCheck\\MediaJobsCheck'];
		self::assertSame('warning', $check['severity']);
		self::assertStringContainsString('/settings/admin/deliver', $check['linkToDoc']);

		$retried = $this->nc->ocs('POST', '/admin/jobs/retry');
		self::assertSame(200, $retried['status'], json_encode($retried['data']));
		self::assertGreaterThan(0, $retried['data']['retried']);
		self::assertSame(0, $retried['data']['status']['states']['failed'] ?? 0, 'all of them are queued again');

		$this->nc->deleteProject($project);
		$this->nc->delete($root);
	}

	public function testAVersionWhoseProcessingFailedSaysSoAndIsMadeAgain(): void {
		$root = 'deliver-test-' . bin2hex(random_bytes(4));
		$this->nc->mkdir($root);
		$this->nc->put("$root/cut.mp4", 'not really a video');
		$project = $this->nc->ocs('POST', '/projects', ['folderId' => $this->nc->fileId($root)])['data']['id'];
		exec('php /var/www/html/occ deliver:worker --once 2>&1');

		$newest = fn () => $this->nc->ocs('GET', "/projects/$project")['data']['assets'][0]['versions'][0];
		self::assertTrue($newest()['processingFailed'], 'a probe that failed shows on the card (story 140)');

		$again = $this->nc->ocs('POST', "/versions/{$newest()['id']}/regenerate");
		self::assertSame(200, $again['status'], json_encode($again['data']));
		self::assertFalse($newest()['processingFailed'], 'it is queued again');

		$this->nc->deleteProject($project);
		$this->nc->delete($root);
	}

	public function testTheAppPageTellsWhetherTheServerHasFfmpeg(): void {
		exec('ffmpeg -version 2>&1', $output, $code);
		self::assertSame($code === 0, $this->pageSaysFfmpeg(), 'the Uploads dialog reads it (story 138)');
		if ($code !== 0) {
			return;
		}

		// The page reads what was last probed and starts no ffmpeg itself (#56)
		$this->nc->ocsForm('POST', '/ocs/v2.php/apps/provisioning_api/api/v1/config/apps/deliver/ffmpeg_version', ['value' => '']);
		self::assertFalse($this->pageSaysFfmpeg());
		// The admin page probes again
		self::assertNotNull($this->nc->ocs('GET', '/admin/settings')['data']['status']['ffmpeg']);
		self::assertTrue($this->pageSaysFfmpeg());
	}

	public function testTheAppPageSaysWhatQueuedMediaWaitFor(): void {
		if (!$this->pageSays('ffmpeg')) {
			self::assertNull($this->pageSays('queue'), 'without ffmpeg the browser makes them');
			return;
		}
		$jobs = $this->nc->ocs('GET', '/admin/report')['data']['backgroundJobs'];
		$set = fn (string $app, string $key, string $value) => $this->nc->ocsForm('POST', "/ocs/v2.php/apps/provisioning_api/api/v1/config/apps/$app/$key", ['value' => $value]);
		// No worker said it is there
		$set('deliver', 'worker_until', '0');
		try {
			foreach (['ajax', 'webcron', 'cron'] as $each) {
				$set('core', 'backgroundjobs_mode', $each);
				self::assertSame($each, $this->pageSays('queue')['mode']);
			}
			// How often cron runs, from its last two turns at the queue (#328)
			$now = time();
			$set('deliver', 'cron_previous', (string)($now - 420));
			$set('deliver', 'cron_last', (string)($now - 120));
			$set('core', 'lastcron', (string)($now - 600));
			$queue = $this->pageSays('queue');
			self::assertSame(300, $queue['interval']);
			self::assertEqualsWithDelta(120, $queue['lastRunSecondsAgo'], 5);
			self::assertFalse($queue['running']);
			// While a long job holds the queue's turn, cron's own runs still count
			$set('core', 'lastcron', (string)(time() - 30));
			$queue = $this->pageSays('queue');
			self::assertEqualsWithDelta(30, $queue['lastRunSecondsAgo'], 5);
			// That run ended after its queue work; the next turn counts from the turn's start
			self::assertEqualsWithDelta(120, $queue['lastTurnSecondsAgo'], 5);
			$set('core', 'lastcron', (string)(time() - 600));

			// Cron's next turn moves them on
			exec("php /var/www/html/occ background-job:list --class='OCA\\Deliver\\BackgroundJob\\ProcessDerivedMedia' --output=json", $listed);
			exec('php /var/www/html/occ background-job:execute ' . json_decode(implode('', $listed), true)[0]['id'] . ' --force-execute 2>&1');
			// A run that stops when the queue is empty says nothing of later
			exec('php /var/www/html/occ deliver:worker --once 2>&1');
			// The web server keeps app config for three seconds; what the command line wrote shows after that
			sleep(4);
			$queue = $this->pageSays('queue');
			self::assertSame('cron', $queue['mode']);
			self::assertEqualsWithDelta(120, $queue['interval'], 5);
			self::assertLessThan(10, $queue['lastRunSecondsAgo']);

			exec('timeout 3 php /var/www/html/occ deliver:worker --sleep 1 2>&1');
			sleep(4);
			self::assertSame('worker', $this->pageSays('queue')['mode'], 'a worker that keeps running takes what is queued without cron');
		} finally {
			$set('core', 'backgroundjobs_mode', $jobs['mode']);
			$set('core', 'lastcron', (string)($jobs['lastRunSecondsAgo'] === null ? 0 : time() - $jobs['lastRunSecondsAgo']));
			$set('deliver', 'worker_until', '0');
		}
	}

	private function pageSaysFfmpeg(): bool {
		return $this->pageSays('ffmpeg');
	}

	/** @return mixed the initial state the app page hands its script under the key, as arrays */
	private function pageSays(string $key): mixed {
		$page = $this->nc->request('GET', '/index.php/apps/deliver/');
		self::assertSame(200, $page['status']);
		self::assertSame(1, preg_match('/id="initial-state-deliver-' . $key . '" value="([^"]*)"/', $page['body'], $match));
		return json_decode(base64_decode($match[1]), true);
	}
}
