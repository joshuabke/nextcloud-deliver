<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\TestCase;

/**
 * Members and Reviewers hear of a new Version once it can be reviewed, its
 * derived media made, and only once; where they fail, its Managers alone hear
 * of that (story 201). Read back as a person sees it: the notifications API
 * and the dev instance's Mailpit inbox. ffmpeg makes the fixtures.
 */
class ToldWhenReadyTest extends TestCase {
	/** Two seconds of ProRes at 25 fps with sound: no browser plays it, so it takes a Proxy, a Thumbnail Strip and a Waveform */
	private const PRORES = '-f lavfi -i testsrc=size=640x360:rate=25:duration=2 -f lavfi -i sine=duration=2 -c:v prores_ks -profile:v 0 -c:a pcm_s16le -f mov';
	/** A second of light H.264 without sound: only a Thumbnail Strip */
	private const H264 = '-f lavfi -i testsrc=size=320x180:rate=25:duration=1 -c:v libx264 -pix_fmt yuv420p -f mp4';
	/** The Proxy of the ProRes, as the browser makes it */
	private const PROXY = '-f lavfi -i testsrc=size=640x360:rate=25:duration=2 -f lavfi -i sine=duration=2 -c:v libx264 -pix_fmt yuv420p -g 25 -c:a aac -shortest -f mp4';

	private NextcloudClient $admin;
	/** Owns the Project and manages it, and delivers the files */
	private NextcloudClient $nc;
	private string $owner;
	/** Reads the folder: comments, does not manage */
	private NextcloudClient $member;
	private string $user;
	private string $root;
	private int $projectId;
	/** The address of a Reviewer on a link of the Project who asked for mail of new Versions */
	private string $email;
	private string $fixture;

	protected function setUp(): void {
		exec('ffmpeg -version 2>&1', $output, $code);
		if ($code !== 0) {
			self::markTestSkipped('no ffmpeg to make the fixtures');
		}
		$this->admin = new NextcloudClient(
			getenv('DELIVER_TEST_URL') ?: 'http://localhost',
			getenv('DELIVER_TEST_USER') ?: 'admin',
			getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123',
		);
		$this->owner = 'deliver-owner-' . bin2hex(random_bytes(4));
		$this->nc = $this->englishUser($this->owner);
		$this->user = 'deliver-member-' . bin2hex(random_bytes(4));
		$this->member = $this->englishUser($this->user);
		$this->root = 'deliver-test-' . bin2hex(random_bytes(4));
		$this->nc->mkdir($this->root);
		$created = $this->nc->ocs('POST', '/projects', ['folderId' => $this->nc->fileId($this->root)]);
		self::assertSame(201, $created['status'], json_encode($created['data']));
		$this->projectId = $created['data']['id'];
		$this->nc->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', [
			'path' => "/{$this->root}", 'shareType' => 0, 'shareWith' => $this->user, 'permissions' => 1,
		]);

		$token = $this->nc->ocs('POST', "/projects/{$this->projectId}/links")['data']['token'];
		$this->email = 'reviewer-' . bin2hex(random_bytes(4)) . '@example.test';
		$named = (new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $token))->call('POST', '/api/reviewer', ['name' => 'Kim', 'email' => $this->email, 'mailVersions' => true]);
		self::assertSame(['replies' => true, 'comments' => false, 'versions' => true, 'every' => 'now'], $named['data']['mail']);
		$this->fixture = sys_get_temp_dir() . '/deliver-told-' . bin2hex(random_bytes(4));
	}

	protected function tearDown(): void {
		$this->admin->ocs('PUT', '/admin/settings', ['ffmpegPath' => '', 'ffprobePath' => '', 'extraArgs' => '']);
		$this->nc->deleteProject($this->projectId);
		$this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->user}");
		$this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->owner}");
		array_map('unlink', glob($this->fixture . '*') ?: []);
	}

	private function englishUser(string $uid): NextcloudClient {
		$password = 'Deliver-' . bin2hex(random_bytes(8));
		$this->admin->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $uid, 'password' => $password]);
		$this->admin->ocsForm('PUT', "/ocs/v2.php/cloud/users/$uid", ['key' => 'language', 'value' => 'en']);
		return $this->admin->withUser($uid, $password);
	}

	/** Puts a file made by ffmpeg into the Project's folder, where Auto Intake takes it in */
	private function deliver(string $name, string $args): int {
		exec('ffmpeg -v error -y ' . $args . ' ' . escapeshellarg($this->fixture) . ' 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
		$this->nc->put("{$this->root}/$name", (string)file_get_contents($this->fixture));
		return $this->nc->fileId("{$this->root}/$name");
	}

	private function versionOf(int $fileId): int {
		foreach ($this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'] as $asset) {
			foreach ($asset['versions'] as $version) {
				if ($version['fileId'] === $fileId) {
					return $version['id'];
				}
			}
		}
		self::fail('no Version of file ' . $fileId);
	}

	/** @param string $env variables for this run alone, as the Nextcloud image reads its configuration */
	private function worker(string $env = ''): void {
		exec("$env php /var/www/html/occ deliver:worker --once 2>&1", $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
	}

	/** The minutes pass: cron runs what waits to look at this Version again (AskBrowserPass) */
	private function cron(int $versionId): void {
		exec("php /var/www/html/occ background-job:list --limit=1000 --class='OCA\\Deliver\\BackgroundJob\\AskBrowserPass' --output=json", $listed);
		foreach (json_decode(implode('', $listed), true) ?? [] as $job) {
			if (json_decode((string)$job['argument']) === $versionId) {
				exec("php /var/www/html/occ background-job:execute {$job['id']} --force-execute 2>&1");
			}
		}
	}

	/** @return list<string> the subjects of Deliver's notifications for this person */
	private function subjects(NextcloudClient $client): array {
		$listed = $client->ocsForm('GET', '/ocs/v2.php/apps/notifications/api/v2/notifications');
		return array_values(array_map(
			static fn (array $n) => $n['subject'],
			array_filter($listed['data'] ?? [], static fn (array $n) => $n['app'] === 'deliver' && $n['object_type'] !== 'browserpass'),
		));
	}

	/** @return list<string> the subjects of the mails about new Versions to the Reviewer, newest first */
	private function mailed(): array {
		$found = json_decode((string)file_get_contents('http://mail:8025/api/v1/search?query=' . rawurlencode("to:{$this->email}")), true);
		return array_values(array_filter(array_column($found['messages'] ?? [], 'Subject'), static fn (string $subject) => str_contains($subject, 'is ready for review')));
	}

	private function told(): array {
		return [$this->subjects($this->member), $this->mailed()];
	}

	public function testMembersAndReviewersHearOfANewVersionOnceItCanBeReviewed(): void {
		$id = $this->versionOf($this->deliver('master.mov', self::PRORES));
		self::assertSame([[], []], $this->told(), 'its Proxy, Thumbnail Strip and Waveform are still to be made');

		$this->worker();
		$derived = $this->nc->ocs('GET', "/versions/$id")['data']['versions'][0]['derived'];
		self::assertSame(['ready', 'ready', 'ready'], [$derived['proxy']['state'], $derived['thumbs']['state'], $derived['waveform']['state']]);
		$once = [['New Version 1 of master'], ['Version 1 of master.mov is ready for review']];
		self::assertSame($once, $this->told());
		self::assertSame([], $this->subjects($this->nc), 'not the one who delivered it');

		self::assertSame(200, $this->nc->ocs('POST', "/versions/$id/regenerate")['status']);
		$this->worker();
		self::assertSame($once, $this->told(), 'made again, it is no new Version');

		$this->deliver('master.mov', str_replace('duration=2', 'duration=3', self::PRORES));
		$this->worker();
		self::assertSame($once, $this->told(), 'nor written again in place');
	}

	/** The worker and cron know no request, only the configured address */
	public function testAMailFromTheWorkerLinksIntoTheFolderNextcloudRunsIn(): void {
		foreach ([
			'cloud.mp4' => ['OVERWRITECLIURL=https://example.com', 'https://example.com'],
			'folder.mp4' => ['OVERWRITECLIURL=https://example.com:8443/nextcloud/', 'https://example.com:8443/nextcloud'],
			'host.mp4' => ['OVERWRITECLIURL=http://localhost/nextcloud OVERWRITEHOST=cloud.example.com OVERWRITEPROTOCOL=https', 'https://cloud.example.com/nextcloud'],
			'webroot.mp4' => ['OVERWRITECLIURL=https://example.com/nextcloud OVERWRITEWEBROOT=/nextcloud', 'https://example.com/nextcloud'],
		] as $name => [$env, $address]) {
			$id = $this->versionOf($this->deliver($name, self::H264));
			$this->worker($env);
			$found = json_decode((string)file_get_contents('http://mail:8025/api/v1/search?query=' . rawurlencode("to:{$this->email}")), true)['messages'][0];
			self::assertSame("Version 1 of $name is ready for review", $found['Subject']);
			$mail = json_decode((string)file_get_contents('http://mail:8025/api/v1/message/' . $found['ID']), true);
			self::assertMatchesRegularExpression('#\s' . preg_quote($address, '#') . "(/index\.php)?/apps/deliver/s/\w+/versions/$id\?r=#", $mail['Text'], $env);
		}
	}

	public function testAVersionWrittenAgainBeforeItIsReadyIsToldOnceForTheNewContent(): void {
		$fileId = $this->deliver('master.mov', self::PRORES);
		$this->deliver('master.mov', str_replace('duration=2', 'duration=3', self::PRORES));
		$this->worker();
		self::assertSame([['New Version 1 of master'], ['Version 1 of master.mov is ready for review']], $this->told());
		self::assertSame(75, $this->nc->ocs('GET', '/versions/' . $this->versionOf($fileId))['data']['versions'][0]['durationFrames']);
	}

	public function testAVersionANewerOneReplacesBeforeItIsReadyIsNeverTold(): void {
		$this->deliver('cut.mov', self::PRORES);
		$this->deliver('cut_v2.mov', self::PRORES);
		$this->worker();
		self::assertSame([['cut_v2.mov was stacked as Version 2 of cut, going by its name'], ['Version 2 of cut_v2.mov is ready for review']], $this->told());
	}

	public function testAReviewerWithADigestGetsTheVersionInItOnceItCanBeReviewed(): void {
		$token = $this->nc->ocs('POST', "/projects/{$this->projectId}/links")['data']['token'];
		$hourly = 'reviewer-' . bin2hex(random_bytes(4)) . '@example.test';
		$lea = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $token);
		$lea->call('POST', '/api/reviewer', ['name' => 'Lea', 'email' => $hourly, 'mailVersions' => true]);
		self::assertSame('hour', $lea->call('PUT', '/api/reviewer', ['email' => $hourly, 'mailEvery' => 'hour'])['data']['mail']['every']);
		$this->deliver('master.mov', self::PRORES);
		$this->digests();
		self::assertSame(['Your Personal Link to the review'], $this->subjectsTo($hourly), 'nothing to put in a Digest while it is processed');

		$this->worker();
		self::assertSame(['Version 1 of master.mov is ready for review'], $this->mailed(), 'at once for whoever asked for that');
		self::assertSame(['Your Personal Link to the review'], $this->subjectsTo($hourly), 'not at once for Lea');
		$this->digests();
		$this->digests();
		self::assertSame(['One update from the review', 'Your Personal Link to the review'], $this->subjectsTo($hourly));
		$found = json_decode((string)file_get_contents('http://mail:8025/api/v1/search?query=' . rawurlencode("to:$hourly")), true);
		self::assertStringContainsString('Version 1 is ready for review', json_decode((string)file_get_contents('http://mail:8025/api/v1/message/' . $found['messages'][0]['ID']), true)['Text']);
	}

	/** The hour has passed: cron runs the Digests (story 200) */
	private function digests(): void {
		exec("php /var/www/html/occ background-job:list --class='OCA\\Deliver\\BackgroundJob\\SendDigests' --output=json", $listed);
		exec('php /var/www/html/occ background-job:execute ' . json_decode(implode('', $listed), true)[0]['id'] . ' --force-execute 2>&1');
	}

	/** @return list<string> the subjects of the mails to one address, newest first */
	private function subjectsTo(string $email): array {
		$found = json_decode((string)file_get_contents('http://mail:8025/api/v1/search?query=' . rawurlencode("to:$email")), true);
		return array_column($found['messages'] ?? [], 'Subject');
	}

	public function testAStillIsToldAtOnce(): void {
		$this->deliver('board.png', '-f lavfi -i color=size=64x36 -frames:v 1 -f image2 -c:v png');
		self::assertSame([['New Version 1 of board'], ['Version 1 of board.png is ready for review']], $this->told(), 'a Still has no derived media to wait for');
	}

	public function testWhenItsDerivedMediaFailOnlyItsManagersHear(): void {
		// ffmpeg fails on the Proxy, as with a wrong setting; the Thumbnail Strip and the Waveform are made
		self::assertSame(200, $this->admin->ocs('PUT', '/admin/settings', ['extraArgs' => '-no-such-option'])['status']);
		$id = $this->versionOf($this->deliver('master.mov', self::PRORES));
		$this->worker();
		self::assertSame('failed', $this->nc->ocs('GET', "/versions/$id")['data']['versions'][0]['derived']['proxy']['state']);
		self::assertSame([[], []], $this->told(), 'nobody but its Managers');
		self::assertSame(['Deliver could not make the Proxy of master, Version 1'], $this->subjects($this->nc));

		self::assertSame(200, $this->admin->ocs('POST', '/admin/jobs/retry')['status']);
		$this->worker();
		self::assertSame(['Deliver could not make the Proxy of master, Version 1'], $this->subjects($this->nc), 'once for this content of the file, also when it fails again');

		// Fixed and made again: now it can be reviewed, and the notice of the failure goes
		self::assertSame(200, $this->admin->ocs('PUT', '/admin/settings', ['extraArgs' => ''])['status']);
		self::assertSame(200, $this->admin->ocs('POST', '/admin/jobs/retry')['status']);
		$this->worker();
		self::assertSame([['New Version 1 of master'], ['Version 1 of master.mov is ready for review']], $this->told());
		self::assertSame([], $this->subjects($this->nc));
	}

	public function testAFileDeliverCannotReadIsToldToItsManagersAlone(): void {
		$this->nc->put("{$this->root}/cut.mp4", 'not really a video');
		$this->worker();
		self::assertSame([[], []], $this->told());
		self::assertSame(['cut, Version 1, could not be read'], $this->subjects($this->nc));
	}

	private function withoutFfmpeg(): void {
		$gone = $this->admin->ocs('PUT', '/admin/settings', ['ffmpegPath' => '/nonexistent/ffmpeg', 'ffprobePath' => '/nonexistent/ffprobe']);
		self::assertSame(200, $gone['status'], json_encode($gone['data']));
	}

	/** @return int the file id of a Proxy made as a browser makes it, uploaded next to the Version's file */
	private function proxy(): int {
		exec('ffmpeg -v error -y ' . self::PROXY . ' ' . escapeshellarg($this->fixture . '-proxy') . ' 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
		$path = "{$this->root}/.deliver-proxy-" . bin2hex(random_bytes(4));
		$this->nc->put($path, (string)file_get_contents($this->fixture . '-proxy'));
		return $this->nc->fileId($path);
	}

	/** @return string a Thumbnail Strip of two pictures 160 by 90, as the browser makes it of two seconds */
	private function strip(): string {
		exec('ffmpeg -v error -y -f lavfi -i color=size=320x90 -frames:v 1 -f webp ' . escapeshellarg($this->fixture . '-strip') . ' 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
		return base64_encode((string)file_get_contents($this->fixture . '-strip'));
	}

	public function testWithoutFfmpegItIsToldOnceTheBrowsersPassIsHandedIn(): void {
		$this->withoutFfmpeg();
		$id = $this->versionOf($this->deliver('master.mov', self::PRORES));
		$this->worker();
		$this->cron($id);
		self::assertSame([[], []], $this->told(), 'its Proxy has to come from a browser');

		$proxy = $this->nc->ocs('POST', "/versions/$id/proxy", ['converted' => true, 'fileId' => $this->proxy()]);
		self::assertSame(200, $proxy['status'], json_encode($proxy['data']));
		self::assertSame(200, $this->nc->ocs('POST', "/versions/$id/thumbs", ['image' => $this->strip(), 'every' => 1, 'count' => 2])['status']);
		self::assertSame([[], []], $this->told(), 'the same pass brings its Waveform next');
		$waveform = $this->nc->ocs('POST', "/versions/$id/waveform", NextcloudClient::handIn(array_fill(0, 100, 60), 50));
		self::assertSame(200, $waveform['status'], json_encode($waveform['data']));
		$once = [['New Version 1 of master'], ['Version 1 of master.mov is ready for review']];
		self::assertSame($once, $this->told());
		$this->cron($id);
		self::assertSame($once, $this->told());
	}

	/** The minutes pass: what a browser's pass last said of this Version, or its read, lies so far back */
	private function passAgo(int $versionId, int $seconds): void {
		exec('php -r ' . escapeshellarg('require "/var/www/html/lib/base.php"; \\OCP\\Server::get(\\OCP\\IDBConnection::class)->executeStatement("UPDATE *PREFIX*deliver_versions SET pass_at = ' . (time() - $seconds) . ' WHERE id = ' . $versionId . '");') . ' 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
	}

	public function testWithoutFfmpegWhatNoBrowserBringsHoldsItUpOnlyForAWhile(): void {
		$this->withoutFfmpeg();
		// As from a sync client: it plays as it is, and no browser makes its Thumbnail Strip
		$id = $this->versionOf($this->deliver('cut.mp4', self::H264));
		$this->worker();
		$this->cron($id);
		self::assertSame([[], []], $this->told(), 'the uploading browser may still bring it');
		$this->passAgo($id, 121);
		$this->cron($id);
		self::assertSame([['New Version 1 of cut'], ['Version 1 of cut.mp4 is ready for review']], $this->told());
		self::assertSame('none', $this->nc->ocs('GET', "/versions/$id")['data']['versions'][0]['derived']['thumbs']['state']);
	}

	public function testWithoutFfmpegABrowserPassThatReportsHoldsItUpUntilItStops(): void {
		$this->withoutFfmpeg();
		// Three clips at once: the pass of the last waits for the other two
		$id = $this->versionOf($this->deliver('cut.mp4', self::H264));
		$this->worker();
		$this->passAgo($id, 300);
		self::assertSame(200, $this->nc->ocs('POST', "/versions/$id/pass/progress")['status']);
		$this->cron($id);
		self::assertSame([[], []], $this->told(), 'its pass is at it');
		self::assertSame(403, $this->member->ocs('POST', "/versions/$id/pass/progress")['status'], 'only from whoever manages it, who hands it in');

		// The tab closed
		$this->passAgo($id, 121);
		$this->cron($id);
		self::assertSame([['New Version 1 of cut'], ['Version 1 of cut.mp4 is ready for review']], $this->told());
	}

	/** The hour passes: the hourly scan runs */
	private function scan(): void {
		exec("php /var/www/html/occ background-job:list --class='OCA\\Deliver\\BackgroundJob\\ScanProjects' --output=json", $listed);
		exec('php /var/www/html/occ background-job:execute ' . json_decode(implode('', $listed), true)[0]['id'] . ' --force-execute 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
	}

	/** Runs PHP inside Nextcloud with its database at hand as $db */
	private function sql(string $php): void {
		exec('php -r ' . escapeshellarg('require "/var/www/html/lib/base.php"; $db = \\OCP\\Server::get(\\OCP\\IDBConnection::class); ' . $php) . ' 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
	}

	public function testAVersionReadWithoutFfmpegGetsItsDerivedMediaOnceFfmpegCame(): void {
		$this->withoutFfmpeg();
		$id = $this->versionOf($this->deliver('cut.mp4', self::H264));
		$this->worker();
		self::assertSame(200, $this->admin->ocs('PUT', '/admin/settings', ['ffmpegPath' => '', 'ffprobePath' => ''])['status']);
		$this->scan();
		$this->worker();
		self::assertSame('ready', $this->nc->ocs('GET', "/versions/$id")['data']['versions'][0]['derived']['thumbs']['state'], 'the hourly scan queued what nothing else would');
		self::assertSame([['New Version 1 of cut'], ['Version 1 of cut.mp4 is ready for review']], $this->told());
	}

	public function testTheHourlyScanLeavesAnArchivedProjectAlone(): void {
		$this->withoutFfmpeg();
		$id = $this->versionOf($this->deliver('cut.mp4', self::H264));
		$this->worker();
		self::assertSame(200, $this->nc->ocs('POST', "/projects/{$this->projectId}/archive", ['trashFiles' => false])['status']);
		self::assertSame(200, $this->admin->ocs('PUT', '/admin/settings', ['ffmpegPath' => '', 'ffprobePath' => ''])['status']);
		$this->scan();
		$this->worker();
		self::assertSame('none', $this->nc->ocs('GET', "/versions/$id")['data']['versions'][0]['derived']['thumbs']['state'], 'its derived media are made only on unarchive (ADR 0024)');
		self::assertSame([[], []], $this->told());
		self::assertSame(200, $this->nc->ocs('DELETE', "/projects/{$this->projectId}/archive")['status']);
	}

	public function testADeletedAssetIsNeverToldOf(): void {
		$managerEmail = 'owner-' . bin2hex(random_bytes(4)) . '@example.test';
		$this->admin->ocsForm('PUT', "/ocs/v2.php/cloud/users/{$this->owner}", ['key' => 'email', 'value' => $managerEmail]);
		$this->withoutFfmpeg();
		// One a browser has to make the Proxy of, one that waits only for a browser's Thumbnail Strip
		$master = $this->versionOf($this->deliver('master.mov', self::PRORES));
		$cut = $this->versionOf($this->deliver('cut.mp4', self::H264));
		$this->worker();
		foreach ($this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'] as $asset) {
			self::assertSame(200, $this->nc->ocs('DELETE', "/assets/{$asset['id']}/files")['status']);
		}
		// Their files restored by hand in Files, they still wait for their Assets (story 202)
		$this->nc->restoreFromTrash('master.mov');
		$this->nc->restoreFromTrash('cut.mp4');

		$this->passAgo($master, 121);
		$this->passAgo($cut, 121);
		$this->cron($master);
		$this->cron($cut);
		$this->scan();
		self::assertSame([[], []], $this->told(), 'nobody hears of a Deleted Asset (ADR 0025)');
		self::assertSame([], $this->subjectsTo($managerEmail), 'nor its Managers that a browser has to make its Proxy');
		$notified = $this->nc->ocsForm('GET', '/ocs/v2.php/apps/notifications/api/v2/notifications')['data'];
		self::assertSame([], array_values(array_filter($notified, static fn (array $n) => $n['app'] === 'deliver')));
	}

	public function testDeletingTheAssetDismissesTheAskForItsProxy(): void {
		$this->withoutFfmpeg();
		$id = $this->versionOf($this->deliver('master.mov', self::PRORES));
		$this->worker();
		$this->cron($id);
		$asks = fn (): array => array_values(array_filter(
			$this->nc->ocsForm('GET', '/ocs/v2.php/apps/notifications/api/v2/notifications')['data'] ?? [],
			static fn (array $n) => $n['app'] === 'deliver' && $n['object_type'] === 'browserpass',
		));
		self::assertCount(1, $asks(), 'its Manager is asked to make its Proxy in a browser');

		$assetId = $this->nc->ocs('GET', "/versions/$id")['data']['asset']['id'];
		self::assertSame(200, $this->nc->ocs('DELETE', "/assets/$assetId/files")['status']);
		self::assertSame([], $asks(), 'the ask goes with the Asset, as it would lead nowhere (story 202)');
	}

	public function testVersionsNobodyWillBeToldOfDoNotKeepTheHourlyScanFromOlderOnes(): void {
		$this->withoutFfmpeg();
		$id = $this->versionOf($this->deliver('cut.mp4', self::H264));
		$this->worker();
		// Newer Versions, more than the scan looks at a time, whose failure their Managers heard of:
		// on an Asset of their own, of files that are there, so the scan keeps them, and without a Scrub Proxy, so it queues theirs first
		$files = [];
		for ($i = 1; $i <= 60; $i++) {
			$this->nc->put("filler-$i.txt", 'x');
			$files[] = $this->nc->fileId("filler-$i.txt");
		}
		$this->sql('$version = $db->executeQuery("SELECT * FROM *PREFIX*deliver_versions WHERE id = ' . $id . '")->fetch();'
			. ' $insert = function (string $table, array $row) use ($db): int { unset($row["id"]); $qb = $db->getQueryBuilder();'
			. ' $qb->insert($table)->values(array_map(fn ($v) => $qb->createNamedParameter($v, is_bool($v) ? \\OCP\\DB\\QueryBuilder\\IQueryBuilder::PARAM_BOOL : \\OCP\\DB\\QueryBuilder\\IQueryBuilder::PARAM_STR), $row))->executeStatement();'
			. ' return $db->lastInsertId("*PREFIX*" . $table); };'
			. ' $asset = $insert("deliver_assets", $db->executeQuery("SELECT * FROM *PREFIX*deliver_assets WHERE id = " . $version["asset_id"])->fetch());'
			. ' foreach (' . json_encode($files) . ' as $i => $file) { $insert("deliver_versions", array_merge($version, ["asset_id" => $asset, "number" => $i + 1, "file_id" => $file, "thumbs_state" => "failed", "failure_told" => "0:0"])); }');
		self::assertSame(200, $this->admin->ocs('PUT', '/admin/settings', ['ffmpegPath' => '', 'ffprobePath' => ''])['status']);
		$this->scan();
		$this->worker();
		self::assertSame('ready', $this->nc->ocs('GET', "/versions/$id")['data']['versions'][0]['derived']['thumbs']['state'], 'the scan reached it past the newer ones');
	}
}
