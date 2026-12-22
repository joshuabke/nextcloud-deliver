<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\TestCase;

/**
 * Proxies and Scrub Proxies an earlier Deliver made in a browser may show the
 * next picture on a Frame (ADR 0020). They are found once, go on playing until
 * a browser or ffmpeg has made the next, and nothing replaces them unasked.
 * ffmpeg makes the fixtures; its handler name stands in for the browser's.
 */
class OutdatedProxyTest extends TestCase {
	/** Two seconds of ProRes at 25 fps with PCM, as a master comes out of the edit */
	private const PRORES = '-f lavfi -i testsrc=size=640x360:rate=25:duration=2 -f lavfi -i sine=duration=2 -c:v prores_ks -profile:v 0 -c:a pcm_s16le -f mov';
	private const PROXY = '-f lavfi -i testsrc=size=640x360:rate=25:duration=2 -f lavfi -i sine=duration=2 -c:v libx264 -pix_fmt yuv420p -g 25 -c:a aac -shortest -movflags +faststart -f mp4';
	private const SCRUB = '-f lavfi -i testsrc=size=320x180:rate=25:duration=2 -c:v libx264 -pix_fmt yuv420p -b:v 200k -g 25 -movflags +faststart -f mp4';
	/** As Mediabunny names its tracks' handlers */
	private const BROWSER = ' -metadata:s:v handler_name=MediabunnyVideoHandler';
	/** What the browser's pass writes since each Frame shows its own picture */
	private const MARK = ' -metadata comment=deliver-pass:2';

	private NextcloudClient $nc;
	private string $root;
	private int $projectId;
	private string $fixture;
	/** @var list<string> accounts made for a test */
	private array $users = [];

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
		$this->withFfmpeg(false);
		$this->root = 'deliver-test-' . bin2hex(random_bytes(4));
		$this->nc->mkdir($this->root);
		$created = $this->nc->ocs('POST', '/projects', ['folderId' => $this->nc->fileId($this->root)]);
		self::assertSame(201, $created['status'], json_encode($created['data']));
		$this->projectId = $created['data']['id'];
		$this->fixture = sys_get_temp_dir() . '/deliver-outdated-' . bin2hex(random_bytes(4));
	}

	protected function tearDown(): void {
		foreach ($this->users as $user) {
			$this->nc->ocsForm('DELETE', "/ocs/v2.php/cloud/users/$user");
		}
		$this->nc->ocs('PUT', '/admin/settings', ['ffmpegPath' => '', 'ffprobePath' => '', 'extraArgs' => '']);
		$this->nc->deleteProject($this->projectId);
		$this->nc->delete($this->root);
		$this->nc->emptyTrash();
		@unlink($this->fixture);
	}

	private function withFfmpeg(bool $there): void {
		$set = $this->nc->ocs('PUT', '/admin/settings', $there ? ['ffmpegPath' => '', 'ffprobePath' => ''] : ['ffmpegPath' => '/nonexistent/ffmpeg', 'ffprobePath' => '/nonexistent/ffprobe']);
		self::assertSame(200, $set['status'], json_encode($set['data']));
	}

	private function ffmpeg(string $args): string {
		exec('ffmpeg -v error -y ' . $args . ' ' . escapeshellarg($this->fixture) . ' 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
		return (string)file_get_contents($this->fixture);
	}

	private function worker(): void {
		exec('php /var/www/html/occ deliver:worker --once 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
	}

	/** Runs PHP inside this Nextcloud, for what no API does */
	private function inNextcloud(string $code): string {
		exec('php -r ' . escapeshellarg('require "/var/www/html/lib/base.php"; ' . $code) . ' 2>&1', $output, $status);
		self::assertSame(0, $status, implode("\n", $output));
		return implode("\n", $output);
	}

	private function sql(string $sql): void {
		$this->inNextcloud('\OCP\Server::get(\OCP\IDBConnection::class)->executeStatement(' . var_export($sql, true) . ');');
	}

	/** Puts Versions back to where the update finds them */
	private function neverNoted(int ...$ids): void {
		$this->sql('UPDATE *PREFIX*deliver_versions SET proxy_outdated = NULL, scrub_outdated = NULL WHERE id IN (' . implode(', ', $ids) . ')');
	}

	/** One round of the look the update queues */
	private function look(int $round = 1): void {
		$this->inNextcloud('$jobs = \OCP\Server::get(\OCP\BackgroundJob\IJobList::class); $job = \OCP\Server::get(\OCA\Deliver\BackgroundJob\FindOutdatedProxies::class); $job->setArgument(["after" => 0, "round" => ' . $round . ']); $job->start($jobs);');
	}

	/** @return list<int> those of these Versions with something nobody has looked at */
	private function unknown(int ...$ids): array {
		$found = json_decode($this->inNextcloud('echo json_encode(array_map(fn ($version) => $version->getId(), \OCP\Server::get(\OCA\Deliver\Service\DerivedMedia::class)->neverLookedAt(0, 100000)));'), true, flags: JSON_THROW_ON_ERROR);
		return array_values(array_intersect($ids, $found));
	}

	/** Another job beside what is queued, as two Members who ask at the same moment leave it */
	private function secondJob(int $id, string $kind): void {
		$this->sql("INSERT INTO *PREFIX*deliver_jobs (version_id, kind, state, created_at) VALUES ($id, '$kind', 'queued', 1)");
	}

	/** @return int the Version of a master, read without ffmpeg */
	private function master(string $name = 'master.mov'): int {
		$this->nc->put("{$this->root}/$name", $this->ffmpeg(self::PRORES));
		$id = $this->card(pathinfo($name, PATHINFO_FILENAME))['id'];
		$this->worker();
		return $id;
	}

	/** @return array<string, mixed> the newest Version of the Asset of this name, as its card has it */
	private function card(string $name = 'master'): array {
		foreach ($this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'] as $asset) {
			if ($asset['name'] === $name) {
				return $asset['versions'][0];
			}
		}
		self::fail("No Asset $name");
	}

	/** @return array{status: int, data: mixed} the answer to a file made so, uploaded next to the master and handed in */
	private function handIn(int $id, string $args, array $fields = ['converted' => true], string $what = 'proxy'): array {
		$path = "{$this->root}/.deliver-proxy-" . bin2hex(random_bytes(4));
		$this->nc->put($path, $this->ffmpeg($args));
		return $this->nc->ocs('POST', "/versions/$id/$what", $fields + ['fileId' => $this->nc->fileId($path)]);
	}

	/** @return int the Version of a master with the Proxy and Scrub Proxy an earlier Deliver made in a browser */
	private function withOldProxies(string $name = 'master.mov'): int {
		$id = $this->master($name);
		foreach (['proxy' => self::PROXY, 'scrub' => self::SCRUB] as $what => $args) {
			$given = $this->handIn($id, $args . self::BROWSER, ['converted' => true], $what);
			self::assertSame(200, $given['status'], json_encode($given['data']));
		}
		return $id;
	}

	/** @return array{state: string, bytes: string} the Version's Proxy as it plays */
	private function plays(int $id): array {
		$proxy = $this->nc->ocs('GET', "/versions/$id")['data']['versions'][0]['derived']['proxy'];
		return ['state' => $proxy['state'], 'bytes' => $this->nc->request('GET', "/apps/deliver/versions/$id/media/proxy")['body']];
	}

	public function testThoseFromBeforeTheUpdateAreFoundOnceInTheBackground(): void {
		$old = $this->withOldProxies();
		$new = $this->master('new.mov');
		self::assertSame(200, $this->handIn($new, self::PROXY . self::BROWSER . self::MARK)['status']);
		$hand = $this->master('hand.mov');
		self::assertSame(200, $this->handIn($hand, self::PROXY, [])['status']);
		self::assertSame([['proxy', 'scrub'], [], []], [$this->card()['outdated'], $this->card('new')['outdated'], $this->card('hand')['outdated']], 'noted as they are handed in');

		// As the update finds them, which before it nobody noted
		$this->neverNoted($old, $new, $hand);
		self::assertSame([], $this->card()['outdated']);
		$this->look();
		self::assertSame([['proxy', 'scrub'], [], []], [$this->card()['outdated'], $this->card('new')['outdated'], $this->card('hand')['outdated']]);
		self::assertSame([], $this->unknown($old, $new, $hand), 'no file is read twice');
	}

	/** Deliver 0.11 took Proxies from browsers before it noted which Proxies were handed in */
	public function testThoseFromBeforeHandInsWereNotedAreFoundTooAndNothingIsMadeFromThem(): void {
		$id = $this->master();
		self::assertSame(200, $this->handIn($id, self::PROXY . self::BROWSER)['status']);
		$this->neverNoted($id);
		$this->sql("UPDATE *PREFIX*deliver_versions SET proxy_handed_in = false WHERE id = $id");
		$source = fn (): string => $this->nc->ocs('GET', "/versions/$id")['data']['versions'][0]['playUrl'];
		self::assertStringContainsString('/remote.php/dav/', $source(), 'what nobody has looked at is not passed on');
		$this->look();
		self::assertSame(['proxy'], $this->card()['outdated']);
		self::assertContains('scrub', $this->card()['derivedFromBrowser'], 'a Scrub Proxy came later, and is made from the original');
		self::assertStringContainsString('/remote.php/dav/', $source());

		// Looked at late, one that came meanwhile is not taken for the old one
		self::assertSame(200, $this->handIn($id, self::PROXY . self::BROWSER . self::MARK)['status']);
		$this->inNextcloud("\\OCP\\Server::get(\\OCA\\Deliver\\Db\\VersionMapper::class)->noteOutdated($id, 'proxy', true);");
		self::assertSame([], $this->card()['outdated']);
		self::assertStringContainsString('/media/proxy', $source());
	}

	public function testAFileThatCannotBeReadIsLookedAtAgainLater(): void {
		$id = $this->withOldProxies();
		$this->neverNoted($id);
		$file = $this->inNextcloud("echo \\OC::\$SERVERROOT . '/data/' . \\OCP\\Server::get(\\OCP\\Files\\IRootFolder::class)->getAppDataDirectoryName() . '/deliver/$id/proxy.mp4';");
		$again = fn (int $round): string => $this->inNextcloud("echo json_encode(\\OCP\\Server::get(\\OCP\\BackgroundJob\\IJobList::class)->has(\\OCA\\Deliver\\BackgroundJob\\FindOutdatedProxies::class, ['after' => 0, 'round' => $round]));");
		chmod($file, 0);
		try {
			$this->look();
			self::assertSame([[], [$id], 'true'], [$this->card()['outdated'], $this->unknown($id), $again(2)], 'nothing is known of it, nor of its Scrub Proxy');
			$this->look(7);
			self::assertSame('false', $again(8), 'but not for ever');
		} finally {
			chmod($file, 0644);
		}
		$this->look(2);
		self::assertSame([['proxy', 'scrub'], []], [$this->card()['outdated'], $this->unknown($id)]);
	}

	public function testAnArchivedProjectAsksOnceItIsInUseAgain(): void {
		$id = $this->withOldProxies();
		$this->sql("UPDATE *PREFIX*deliver_versions SET proxy_handed_in = false WHERE id = $id");
		$old = $this->plays($id);
		$this->withFfmpeg(true);
		self::assertSame(200, $this->nc->ocs('POST', "/projects/{$this->projectId}/archive", ['trashFiles' => false])['status']);
		self::assertSame(200, $this->nc->ocs('DELETE', "/projects/{$this->projectId}/archive")['status']);
		$this->worker();
		$project = $this->nc->ocs('GET', "/projects/{$this->projectId}")['data'];
		self::assertSame([true, false, ['proxy', 'scrub']], [$project['manages'], $project['keepOutdated'], $this->card()['outdated']]);
		self::assertSame($old, $this->plays($id), 'and nothing is made unasked');
	}

	public function testTheOldOnePlaysUntilABrowserHandsInTheNext(): void {
		$id = $this->withOldProxies();
		$old = $this->plays($id);
		self::assertSame('ready', $old['state']);
		self::assertStringContainsString('/remote.php/dav/', $this->card()['playUrl'], 'what is made next comes from the original, not from its pictures');

		self::assertSame(409, $this->nc->ocs('POST', "/versions/$id/proxy/progress", ['percent' => 5])['status'], 'a report takes the old one from nobody');
		self::assertSame(200, $this->nc->ocs('POST', "/versions/$id/pass/progress")['status']);
		self::assertSame(400, $this->handIn($id, str_replace('duration=2', 'duration=1', self::PROXY) . self::BROWSER . self::MARK)['status']);
		self::assertSame($old, $this->plays($id), 'one that does not fit changes nothing');
		self::assertSame(['proxy', 'scrub'], $this->card()['outdated']);
		self::assertFalse($this->card()['processingFailed']);

		self::assertSame(200, $this->handIn($id, self::PROXY . self::BROWSER . self::MARK)['status']);
		self::assertSame('ready', $this->plays($id)['state']);
		self::assertNotSame($old['bytes'], $this->plays($id)['bytes']);
		self::assertSame(['scrub'], $this->card()['outdated']);
		self::assertSame(200, $this->handIn($id, self::SCRUB . self::BROWSER . self::MARK, [], 'scrub')['status']);
		self::assertSame([], $this->card()['outdated']);
		self::assertSame([409, 409], [
			$this->handIn($id, self::PROXY . self::BROWSER . self::MARK)['status'],
			$this->handIn($id, self::SCRUB . self::BROWSER . self::MARK, [], 'scrub')['status'],
		], 'the next one stays');
	}

	public function testAProxyByHandTakesItsPlaceForGood(): void {
		$id = $this->withOldProxies();
		self::assertSame(200, $this->handIn($id, self::PROXY . ' -metadata title=byhand', [])['status']);
		$hand = $this->plays($id);
		self::assertSame(['scrub'], $this->card()['outdated']);
		self::assertSame(409, $this->handIn($id, self::PROXY . self::BROWSER . self::MARK)['status'], 'a browser still converting comes too late');
		self::assertSame($hand, $this->plays($id));
	}

	public function testWithFfmpegTheServerMakesThemAnewWhenAskedAndStopsWhenTold(): void {
		$id = $this->withOldProxies();
		$old = $this->plays($id);
		self::assertSame(409, $this->nc->ocs('POST', "/projects/{$this->projectId}/outdated-proxies")['status'], 'without ffmpeg a browser does');
		$this->withFfmpeg(true);
		$this->worker();
		self::assertSame([$old, ['proxy', 'scrub'], false], [$this->plays($id), $this->card()['outdated'], $this->card()['remaking']], 'never unasked');

		$asked = $this->nc->ocs('POST', "/projects/{$this->projectId}/outdated-proxies");
		self::assertSame(200, $asked['status'], json_encode($asked['data']));
		self::assertTrue($this->card()['remaking']);
		self::assertSame(['running' => false, 'progress' => null], $this->card()['processing'], 'its card says so');
		self::assertSame($old, $this->plays($id), 'and it plays on');

		self::assertSame(200, $this->nc->ocs('DELETE', "/projects/{$this->projectId}/outdated-proxies")['status']);
		self::assertFalse($this->card()['remaking']);
		$this->worker();
		self::assertSame([$old, ['proxy', 'scrub']], [$this->plays($id), $this->card()['outdated']], 'stopped, it is left as it was');

		// ffmpeg fails on the Proxy, as with a wrong setting
		self::assertSame(200, $this->nc->ocs('PUT', '/admin/settings', ['extraArgs' => '-no-such-option'])['status']);
		self::assertSame(200, $this->nc->ocs('POST', "/projects/{$this->projectId}/outdated-proxies")['status']);
		$this->worker();
		self::assertSame([$old, ['proxy'], false], [$this->plays($id), $this->card()['outdated'], $this->card()['remaking']], 'nor does a failure take it');

		self::assertSame(200, $this->nc->ocs('PUT', '/admin/settings', ['extraArgs' => ''])['status']);
		self::assertSame(200, $this->nc->ocs('POST', '/admin/jobs/retry')['status']);
		$this->worker();
		self::assertSame([[], false, 'ready'], [$this->card()['outdated'], $this->card()['proxyHandedIn'], $this->plays($id)['state']]);
		self::assertNotSame($old['bytes'], $this->plays($id)['bytes']);
	}

	public function testWhatIsMadeAnewStaysInPlayWhateverIsLeftOfOtherTries(): void {
		$id = $this->withOldProxies();
		$this->withFfmpeg(true);
		$remake = fn (): int => $this->nc->ocs('POST', "/projects/{$this->projectId}/outdated-proxies")['status'];
		self::assertSame(200, $this->nc->ocs('PUT', '/admin/settings', ['extraArgs' => '-no-such-option'])['status']);
		self::assertSame(200, $remake());
		$this->worker();
		self::assertSame(200, $this->nc->ocs('PUT', '/admin/settings', ['extraArgs' => ''])['status']);
		self::assertSame(200, $remake());
		$this->worker();
		$new = $this->plays($id);
		self::assertSame([[], 'ready'], [$this->card()['outdated'], $new['state']]);

		// The failed first try is still there for the admin to repeat
		self::assertSame(200, $this->nc->ocs('POST', '/admin/jobs/retry')['status']);
		self::assertSame($new, $this->plays($id), 'not taken out of play for another');

		// Two Members asked at the same moment, so a second job was queued before the first was done; this one would fail
		self::assertSame(200, $this->nc->ocs('PUT', '/admin/settings', ['extraArgs' => '-no-such-option'])['status']);
		$this->secondJob($id, 'proxy');
		$this->worker();
		self::assertSame([$new, false, false], [$this->plays($id), $this->card()['processingFailed'], $this->card()['remaking']]);

		// Whoever wants another still gets it
		self::assertSame(200, $this->nc->ocs('PUT', '/admin/settings', ['extraArgs' => ''])['status']);
		self::assertSame(200, $this->nc->ocs('POST', "/versions/$id/regenerate")['status']);
		self::assertSame('none', $this->plays($id)['state']);
		$this->worker();
		self::assertSame('ready', $this->plays($id)['state']);
	}

	public function testStopAndAProxyByHandTakeBackEveryJobQueuedForIt(): void {
		$id = $this->withOldProxies();
		$old = $this->plays($id);
		$this->withFfmpeg(true);
		$open = fn (string $kind): int => (int)$this->inNextcloud("echo \\OCP\\Server::get(\\OCP\\IDBConnection::class)->executeQuery(\"SELECT COUNT(*) FROM *PREFIX*deliver_jobs WHERE version_id = $id AND kind = '$kind'\")->fetchOne();");
		$askedTwice = function () use ($id, $open): void {
			self::assertSame(200, $this->nc->ocs('POST', "/projects/{$this->projectId}/outdated-proxies")['status']);
			$this->secondJob($id, 'proxy');
			$this->secondJob($id, 'scrub');
			self::assertSame([2, 2], [$open('proxy'), $open('scrub')]);
		};

		$askedTwice();
		self::assertSame(200, $this->nc->ocs('DELETE', "/projects/{$this->projectId}/outdated-proxies")['status']);
		self::assertSame([0, 0, false], [$open('proxy'), $open('scrub'), $this->card()['remaking']]);
		self::assertSame($old, $this->plays($id));

		// Both at work: each looks whether it is still wanted before it stores its own
		$askedTwice();
		$this->sql("UPDATE *PREFIX*deliver_jobs SET state = 'running', claimed_by = 'test', started_at = " . time() . " WHERE version_id = $id");
		self::assertSame(200, $this->handIn($id, self::PROXY . ' -metadata title=byhand', [])['status']);
		self::assertSame(0, $open('proxy'), 'none is left to store over the one by hand');
	}

	public function testWhoManagesTheProjectLeavesThemAndIsAskedAgainOnlyFromItsMenu(): void {
		$this->withOldProxies();
		$listed = fn (): array => array_values(array_filter($this->nc->ocs('GET', '/projects')['data'], fn (array $project) => $project['id'] === $this->projectId))[0];
		self::assertSame([false, false], [$listed()['keepOutdated'], $listed()['keptOutdated']]);

		$user = 'deliver-viewer-' . bin2hex(random_bytes(4));
		$this->nc->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $user, 'password' => 'Viewer-pass-123!']);
		$this->users[] = $user;
		$this->nc->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', ['path' => '/' . $this->root, 'shareType' => 0, 'shareWith' => $user, 'permissions' => 1]);
		$viewer = $this->nc->withUser($user, 'Viewer-pass-123!');
		self::assertSame([403, 403, 403], [
			$viewer->ocs('PUT', "/projects/{$this->projectId}", ['keepOutdated' => true])['status'],
			$viewer->ocs('POST', "/projects/{$this->projectId}/outdated-proxies")['status'],
			$viewer->ocs('DELETE', "/projects/{$this->projectId}/outdated-proxies")['status'],
		]);

		$kept = $this->nc->ocs('PUT', "/projects/{$this->projectId}", ['keepOutdated' => true]);
		self::assertSame([200, true], [$kept['status'], $kept['data']['keepOutdated']]);
		self::assertTrue($this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['keepOutdated']);
		self::assertTrue($listed()['keptOutdated']);
		self::assertFalse($this->nc->ocs('PUT', "/projects/{$this->projectId}", ['keepOutdated' => false])['data']['keepOutdated']);
	}
}
