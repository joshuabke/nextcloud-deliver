<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * An install without ffmpeg (ADR 0003, story 73) still reads what Frames
 * rest on: the frame rate and the start timecode of a MOV or MP4, and the
 * time reference of a Broadcast WAV. Otherwise every marker lands off in the
 * editing application, whose timelines start at 01:00:00:00.
 *
 * ffmpeg makes the fixtures; Deliver is pointed at binaries that do not exist.
 */
class WithoutFfmpegTest extends TestCase {
	private NextcloudClient $nc;
	private string $root;
	private int $projectId;
	private string $fixture;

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
		$gone = $this->nc->ocs('PUT', '/admin/settings', ['ffmpegPath' => '/nonexistent/ffmpeg', 'ffprobePath' => '/nonexistent/ffprobe']);
		self::assertSame(200, $gone['status'], json_encode($gone['data']));
		$this->root = 'deliver-test-' . bin2hex(random_bytes(4));
		$this->nc->mkdir($this->root);
		$created = $this->nc->ocs('POST', '/projects', ['folderId' => $this->nc->fileId($this->root)]);
		self::assertSame(201, $created['status'], json_encode($created['data']));
		$this->projectId = $created['data']['id'];
		$this->fixture = sys_get_temp_dir() . '/deliver-noffmpeg-' . bin2hex(random_bytes(4));
	}

	/** @var list<string> accounts made for a test */
	private array $users = [];

	protected function tearDown(): void {
		foreach ($this->users as $user) {
			$this->nc->ocsForm('DELETE', "/ocs/v2.php/cloud/users/$user");
		}
		$this->nc->ocs('PUT', '/admin/settings', ['ffmpegPath' => '', 'ffprobePath' => '']);
		$this->nc->ocsForm('DELETE', '/ocs/v2.php/apps/provisioning_api/api/v1/config/apps/deliver/thumb_cap');
		$this->nc->ocsForm('DELETE', '/ocs/v2.php/apps/provisioning_api/api/v1/config/apps/deliver/max_bitrate');
		$this->nc->ocsForm('PUT', '/ocs/v2.php/cloud/users/' . (getenv('DELIVER_TEST_USER') ?: 'admin'), ['key' => 'email', 'value' => '']);
		$this->nc->deleteProject($this->projectId);
		$this->nc->delete($this->root);
		$this->nc->emptyTrash();
		@unlink($this->fixture);
	}

	private function make(string $args): void {
		exec('ffmpeg -v error -y ' . $args . ' ' . escapeshellarg($this->fixture) . ' 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
	}

	/** @return array<string, mixed> the Version after its probe job ran */
	private function upload(string $name): array {
		$this->nc->put("{$this->root}/$name", (string)file_get_contents($this->fixture));
		$versionId = $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['versions'][0]['id'];
		exec('php /var/www/html/occ deliver:worker --once 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
		$shown = $this->nc->ocs('GET', "/versions/$versionId");
		self::assertSame(200, $shown['status'], json_encode($shown['data']));
		return $shown['data']['versions'][0];
	}

	private function edl(int $versionId, int $frame): string {
		self::assertSame(201, $this->nc->ocs('POST', "/versions/$versionId/comments", ['inFrame' => $frame, 'body' => 'here'])['status']);
		return $this->nc->request('GET', "/apps/deliver/versions/$versionId/export/edl")['body'];
	}

	public function testDeliverOpensWhereThePhpSettingsForbidStartingProcesses(): void {
		$this->make('-f lavfi -i testsrc=size=320x180:rate=25:duration=1 -c:v libx264 -pix_fmt yuv420p -f mp4');
		$versionId = $this->upload('cut.mp4')['id'];
		// The same Nextcloud as such hosting serves it, on a freshly installed Deliver that has not looked for ffmpeg yet
		$forget = static fn (NextcloudClient $nc) => $nc->ocsForm('DELETE', '/ocs/v2.php/apps/provisioning_api/api/v1/config/apps/deliver/ffmpeg_version');
		$server = proc_open(['php', '-d', 'disable_functions=proc_open', '-S', 'localhost:8099', '-t', '/var/www/html'], [1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']], $pipes);
		try {
			$hosted = new NextcloudClient('http://localhost:8099', getenv('DELIVER_TEST_USER') ?: 'admin', getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123');
			for ($i = 0; $i < 50 && !@file_get_contents('http://localhost:8099/status.php'); $i++) {
				usleep(100_000);
			}
			$statuses = [];
			foreach (['/index.php/apps/deliver/', "/ocs/v2.php/apps/deliver/api/v1/projects/{$this->projectId}?format=json", "/ocs/v2.php/apps/deliver/api/v1/versions/$versionId?format=json", '/ocs/v2.php/apps/deliver/api/v1/admin/settings?format=json'] as $path) {
				$forget($hosted);
				$statuses[$path] = $hosted->request('GET', $path)['status'];
			}
			self::assertSame([200, 200, 200, 200], array_values($statuses), json_encode($statuses));
		} finally {
			proc_terminate($server);
			proc_close($server);
			$forget($this->nc);
		}
	}

	public function testAMovFromTheEditKeepsItsFrameRateAndStartTimecode(): void {
		$this->make('-f lavfi -i testsrc=size=320x180:rate=24000/1001:duration=2 -c:v libx264 -pix_fmt yuv420p -timecode 01:00:00:00 -f mov');
		$version = $this->upload('cut.mov');

		self::assertSame(['num' => 24000, 'den' => 1001], $version['fps']);
		self::assertSame(86400, $version['startFrame'], '01:00:00:00 counts 24 Frames a second at 23.976');
		self::assertSame(48, $version['durationFrames']);
		self::assertStringContainsString('01:00:01:00 01:00:01:01', $this->edl($version['id'], 24));
		self::assertSame('none', $version['derived']['proxy']['state'], 'no ffmpeg, so no Proxy is queued only to fail');
	}

	public function testAnMp4AtDropFrameKeepsItsTimecode(): void {
		$this->make('-f lavfi -i testsrc=size=320x180:rate=30000/1001:duration=1 -c:v libx264 -pix_fmt yuv420p -timecode "10:00:00;00" -write_tmcd 1 -f mp4');
		$version = $this->upload('cut.mp4');

		self::assertSame(['num' => 30000, 'den' => 1001], $version['fps']);
		self::assertSame(1078920, $version['startFrame'], '10:00:00;00 in drop-frame counting');
		self::assertTrue($version['playable']);
	}

	public function testABroadcastWavKeepsItsTimeReference(): void {
		// 172800000 samples at 48 kHz: one hour after midnight
		$this->make('-f lavfi -i sine=duration=4 -ar 48000 -write_bext 1 -metadata time_reference=172800000 -f wav');
		$version = $this->upload('mix.wav');

		self::assertSame(['num' => 1000, 'den' => 1], $version['fps'], 'audio counts in milliseconds');
		self::assertSame(3600000, $version['startFrame']);
		self::assertSame(4000, $version['durationFrames']);
		self::assertTrue($version['playable'], 'a WAV plays in the browser as it is');
		self::assertTrue($version['wavExport'], 'a WAV takes its markers without ffmpeg');

		// The PCM is right there, so the server draws the Waveform itself
		self::assertSame('ready', $version['derived']['waveform']['state']);
		$waveform = $this->nc->waveform($version['derived']['waveform']['url']);
		self::assertSame(50, $waveform['rate']);
		self::assertCount(200, $waveform['peaks'], '50 peaks a second for 4 seconds');
		self::assertEqualsWithDelta(32, max($waveform['peaks']), 1, 'the sine is an eighth of full scale');
		self::assertArrayNotHasKey('loudness', json_decode($this->nc->request('GET', $version['derived']['waveform']['url'])['body'], true), 'PHP measures no loudness (A5)');
		self::assertSame(409, $this->nc->ocs('POST', "/versions/{$version['id']}/waveform", NextcloudClient::handIn(array_fill(0, 200, 128), 4000))['status'], 'a browser does not overwrite it');
	}

	/** @return array<string, array{string, string, ?int}> */
	public static function audio(): array {
		return [
			'MP3' => ['-c:a libmp3lame -f mp3', 'take.mp3', null],
			'MP3 with an ID3 tag' => ['-c:a libmp3lame -metadata title=Take -id3v2_version 3 -f mp3', 'tagged.mp3', null],
			// STREAMINFO counts the samples
			'FLAC' => ['-c:a flac -f flac', 'take.flac', 2000],
			'Ogg Vorbis' => ['-c:a libvorbis -f ogg', 'take.ogg', null],
			'Ogg Opus' => ['-c:a libopus -f ogg', 'take.opus', null],
			'AAC' => ['-c:a aac -f adts', 'take.aac', null],
		];
	}

	#[DataProvider('audio')]
	public function testAudioIsKnownAsAudio(string $args, string $name, ?int $duration): void {
		$this->make("-f lavfi -i sine=duration=2 -ar 48000 $args");
		$version = $this->upload($name);

		self::assertTrue($version['audioOnly']);
		self::assertSame(['num' => 1000, 'den' => 1], $version['fps']);
		self::assertTrue($version['playable']);
		self::assertNull($version['derived']['error'], 'nothing failed');
		self::assertFalse($version['wavExport'], 'turning it into WAV needs ffmpeg');

		// The browser decodes it and hands in what the server cannot work out
		self::assertSame('none', $version['derived']['waveform']['state']);
		self::assertSame($duration, $version['durationFrames']);
		$peaks = array_map(static fn (int $at) => $at % 256, range(0, 99));
		$given = $this->nc->ocs('POST', "/versions/{$version['id']}/waveform", NextcloudClient::handIn($peaks, 2000));
		self::assertSame(200, $given['status'], json_encode($given['data']));
		$version = $this->nc->ocs('GET', "/versions/{$version['id']}")['data']['versions'][0];
		self::assertSame('ready', $version['derived']['waveform']['state']);
		self::assertSame(2000, $version['durationFrames']);
		self::assertSame(['rate' => 50, 'peaks' => $peaks], $this->nc->waveform($version['derived']['waveform']['url']));
		self::assertSame(409, $this->nc->ocs('POST', "/versions/{$version['id']}/waveform", NextcloudClient::handIn($peaks, 2000))['status'], 'once is enough');
	}

	/** @return array<string, mixed> the Version of a file just uploaded: no worker, no cron */
	private function uploaded(string $name): array {
		$this->nc->put("{$this->root}/$name", (string)file_get_contents($this->fixture));
		$id = $this->nc->ocs('GET', "/files/{$this->nc->fileId("{$this->root}/$name")}/asset")['data']['versionId'];
		return $this->nc->ocs('GET', "/versions/$id")['data']['versions'][0];
	}

	public function testAudioIsReadWhenItsUploadIsDone(): void {
		$this->make('-f lavfi -i sine=duration=2 -ar 48000 -c:a libmp3lame -f mp3');
		$take = $this->uploaded('take.mp3');
		self::assertTrue($take['playable'], 'read in the request that brought it');
		self::assertTrue($take['audioOnly']);
		self::assertSame('none', $take['derived']['waveform']['state'], 'left to the browser');

		$this->make('-f lavfi -i sine=duration=2 -ar 48000 -f wav');
		$mix = $this->uploaded('mix.wav');
		self::assertSame('ready', $mix['derived']['waveform']['state'], 'a WAV\'s is in its PCM');
		self::assertSame(2000, $mix['durationFrames']);

		$this->make('-f lavfi -i testsrc=size=320x180:rate=25:duration=1 -c:v libx264 -pix_fmt yuv420p -f mov');
		self::assertNull($this->uploaded('cut.mov')['playable'], 'a video waits for the queue or its browser');
	}

	public function testAudioLeftToTheQueueIsReadWithTheWaveformOfItsBrowser(): void {
		$this->make('-f lavfi -i sine=duration=2 -ar 48000 -c:a libmp3lame -f mp3');
		$other = $this->uploaded('other.mp3')['id'];
		// Another request reading audio fills max_jobs (1), so this one is not read with its upload
		exec('php -r ' . escapeshellarg('require "/var/www/html/lib/base.php"; $job = new \OCA\Deliver\Db\Job(); $job->setKind("waveform"); $job->setVersionId(' . $other . '); $job->setState("running"); $job->setClaimedBy("request"); $job->setCreatedAt(time()); $job->setStartedAt(time()); \OCP\Server::get(\OCA\Deliver\Db\JobMapper::class)->insert($job);') . ' 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
		$take = $this->uploaded('take.mp3');
		self::assertNull($take['playable']);

		$given = $this->nc->ocs('POST', "/versions/{$take['id']}/waveform", NextcloudClient::handIn(array_fill(0, 100, 60), 2000));
		self::assertSame(200, $given['status'], json_encode($given['data']));
		$take = $this->nc->ocs('GET', "/versions/{$take['id']}")['data']['versions'][0];
		self::assertTrue($take['playable']);
		self::assertSame('ready', $take['derived']['waveform']['state']);
		self::assertSame(2000, $take['durationFrames'], 'as the browser decoded it');
	}

	/** @return array{0: int, 1: string} file id and path of a Proxy made here as the browser makes it, uploaded next to the Version's file under a name without a media extension */
	private function proxyFrom(string $args): array {
		$proxy = $this->fixture . '-proxy';
		exec('ffmpeg -v error -y ' . $args . ' -f mp4 ' . escapeshellarg($proxy) . ' 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
		$path = "{$this->root}/.deliver-proxy-" . bin2hex(random_bytes(4));
		$this->nc->put($path, (string)file_get_contents($proxy));
		unlink($proxy);
		return [$this->nc->fileId($path), $path];
	}

	/** Two seconds of ProRes at 25 fps with PCM, as a master comes out of the edit */
	private const PRORES = '-f lavfi -i testsrc=size=640x360:rate=25:duration=2 -f lavfi -i sine=duration=2 -c:v prores_ks -profile:v 0 -c:a pcm_s16le -f mov';
	/** The Proxy of it, as the browser makes it: H.264/AAC at the same rate with as many Frames */
	private const PROXY = '-f lavfi -i testsrc=size=640x360:rate=25:duration=2 -f lavfi -i sine=duration=2 -c:v libx264 -pix_fmt yuv420p -g 25 -c:a aac -shortest';

	public function testTheUploadingBrowserHandsInTheProxyOfAProResMaster(): void {
		$this->make(self::PRORES);
		$version = $this->upload('master.mov');
		self::assertFalse($version['playable'], 'no browser plays ProRes');
		self::assertSame('none', $version['derived']['proxy']['state']);
		self::assertSame(50, $version['durationFrames']);

		// While it converts, everyone sees how far it has got
		$reported = $this->nc->ocs('POST', "/versions/{$version['id']}/proxy/progress", ['percent' => 40]);
		self::assertSame(200, $reported['status'], json_encode($reported['data']));
		$shown = $this->nc->ocs('GET', "/versions/{$version['id']}")['data']['versions'][0];
		self::assertSame('running', $shown['derived']['proxy']['state']);
		self::assertSame(40, $shown['derived']['progress']);

		[$upload, $path] = $this->proxyFrom(self::PROXY);
		$given = $this->nc->ocs('POST', "/versions/{$version['id']}/proxy", ['converted' => true, 'fileId' => $upload]);
		self::assertSame(200, $given['status'], json_encode($given['data']));
		$shown = $this->nc->ocs('GET', "/versions/{$version['id']}")['data']['versions'][0];
		self::assertSame('ready', $shown['derived']['proxy']['state']);
		self::assertNull($shown['derived']['progress']);
		self::assertStringContainsString('ftyp', substr($this->nc->request('GET', $shown['derived']['proxy']['url'])['body'], 0, 12));
		self::assertCount(1, $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'], 'the upload never became an Asset');
		self::assertSame(404, $this->nc->davStatus('PROPFIND', $path), 'the upload is gone');

		self::assertSame(409, $this->nc->ocs('POST', "/versions/{$version['id']}/proxy", ['converted' => true, 'fileId' => $this->proxyFrom(self::PROXY)[0]])['status'], 'a conversion never replaces a Proxy that is there');
	}

	/** @return array<string, array{string, string}> */
	public static function wrongProxies(): array {
		return [
			'a Frame short' => ['-f lavfi -i testsrc=size=640x360:rate=25:duration=1.96 -f lavfi -i sine=duration=2 -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest', 'other Frames'],
			'another frame rate' => ['-f lavfi -i testsrc=size=640x360:rate=50:duration=1 -f lavfi -i sine=duration=2 -c:v libx264 -pix_fmt yuv420p -r 50 -c:a aac -shortest', 'another frame rate'],
			'not playable' => ['-f lavfi -i testsrc=size=640x360:rate=25:duration=2 -f lavfi -i sine=duration=2 -c:v libx264 -pix_fmt yuv422p -c:a aac -shortest', 'no H.264/AAC MP4'],
			'silent' => ['-f lavfi -i testsrc=size=640x360:rate=25:duration=2 -c:v libx264 -pix_fmt yuv420p', 'no sound'],
			'above the Proxy resolution' => ['-f lavfi -i testsrc=size=2560x1440:rate=25:duration=2 -f lavfi -i sine=duration=2 -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest', 'larger than the Proxy resolution'],
		];
	}

	#[DataProvider('wrongProxies')]
	public function testAProxyThatDoesNotFitIsRefused(string $args, string $why): void {
		$this->make(self::PRORES);
		$version = $this->upload('master.mov');
		// The browser's own attempt, which then shows as failed
		self::assertSame(200, $this->nc->ocs('POST', "/versions/{$version['id']}/proxy/progress", ['percent' => 99])['status']);

		$refused = $this->nc->ocs('POST', "/versions/{$version['id']}/proxy", ['converted' => true, 'fileId' => $this->proxyFrom($args)[0]]);
		self::assertSame(400, $refused['status'], json_encode($refused['data']));
		$shown = $this->nc->ocs('GET', "/versions/{$version['id']}")['data']['versions'][0];
		self::assertSame('failed', $shown['derived']['proxy']['state']);
		self::assertStringContainsString($why, (string)$shown['derived']['error']);
		self::assertCount(1, $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets']);
	}

	public function testAProxyHandedInBeforeTheBackgroundJobReadTheOriginalReadsItFirst(): void {
		$this->make(self::PRORES);
		$this->nc->put("{$this->root}/master.mov", (string)file_get_contents($this->fixture));
		$id = $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['versions'][0]['id'];
		self::assertNull($this->nc->ocs('GET', "/versions/$id")['data']['versions'][0]['playable'], 'no background job ran yet');

		$given = $this->nc->ocs('POST', "/versions/$id/proxy", ['converted' => true, 'fileId' => $this->proxyFrom(self::PROXY)[0]]);
		self::assertSame(200, $given['status'], json_encode($given['data']));
		self::assertSame('ready', $this->nc->ocs('GET', "/versions/$id")['data']['versions'][0]['derived']['proxy']['state']);
	}

	public function testABrowserMakingAProxyHoldsUpNoBackgroundJob(): void {
		$this->make(self::PRORES);
		$first = $this->upload('master.mov');
		self::assertSame(200, $this->nc->ocs('POST', "/versions/{$first['id']}/proxy/progress", ['percent' => 5])['status']);

		// One job at a time by default: the browser's must not count as that one
		$this->make('-f lavfi -i testsrc=size=320x180:rate=25:duration=1 -c:v libx264 -pix_fmt yuv420p -f mp4');
		$this->nc->put("{$this->root}/other.mp4", (string)file_get_contents($this->fixture));
		exec('php /var/www/html/occ deliver:worker --once 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
		$other = array_values(array_filter($this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'], static fn (array $asset) => $asset['versions'][0]['id'] !== $first['id']))[0]['versions'][0];
		self::assertTrue($this->nc->ocs('GET', "/versions/{$other['id']}")['data']['versions'][0]['playable'], 'the other file was read');
	}

	public function testOnlyAHeavyOrUnplayableOriginalTakesAProxy(): void {
		$this->make('-f lavfi -i "testsrc=size=640x360:rate=25:duration=2,noise=alls=40:allf=t" -f lavfi -i sine=duration=2 -c:v libx264 -crf 23 -pix_fmt yuv420p -c:a aac -shortest -f mp4');
		// About 6 Mbit/s: below the threshold of 20, above one of 2
		$version = $this->upload('cut.mp4');
		self::assertTrue($version['playable']);

		self::assertSame(409, $this->nc->ocs('POST', "/versions/{$version['id']}/proxy", ['converted' => true, 'fileId' => $this->proxyFrom(self::PROXY)[0]])['status'], 'it plays as it is');
		self::assertFalse(in_array('proxy', $this->card()['derivedFromBrowser'], true), 'and is not offered one');
		self::assertSame(200, $this->nc->ocs('PUT', '/admin/settings', ['maxBitrate' => 2])['status']);
		try {
			self::assertTrue(in_array('proxy', $this->card()['derivedFromBrowser'], true), 'above the Proxy bitrate threshold');
			$given = $this->nc->ocs('POST', "/versions/{$version['id']}/proxy", ['converted' => true, 'fileId' => $this->proxyFrom(self::PROXY)[0]]);
			self::assertSame(200, $given['status'], json_encode($given['data']));
		} finally {
			$this->nc->ocs('PUT', '/admin/settings', ['maxBitrate' => 20]);
		}
	}

	public function testOnlyWhoManagesTheVersionHandsInItsProxy(): void {
		$this->make(self::PRORES);
		$version = $this->upload('master.mov');
		$user = 'deliver-viewer-' . bin2hex(random_bytes(3));
		$this->nc->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $user, 'password' => 'Viewer-pass-123!']);
		try {
			$share = $this->nc->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', ['path' => $this->root, 'shareType' => 0, 'shareWith' => $user, 'permissions' => 1]);
			self::assertSame(200, $share['status'], json_encode($share['data']));
			$viewer = $this->nc->withUser($user, 'Viewer-pass-123!');
			self::assertSame(403, $viewer->ocs('POST', "/versions/{$version['id']}/proxy/progress", ['percent' => 10])['status']);
			self::assertSame(403, $viewer->ocs('POST', "/versions/{$version['id']}/proxy", ['converted' => true, 'fileId' => $this->proxyFrom(self::PROXY)[0]])['status']);
			self::assertSame(200, $this->nc->ocs('POST', "/versions/{$version['id']}/proxy", ['converted' => true, 'fileId' => $this->proxyFrom(self::PROXY)[0]])['status']);
			self::assertSame(403, $viewer->ocs('DELETE', "/versions/{$version['id']}/proxy")['status'], 'nor removes it');
		} finally {
			$this->nc->ocsForm('DELETE', "/ocs/v2.php/cloud/users/$user");
		}
	}

	/** @return array<string, mixed> the newest Version of the Project's only Asset, as its card has it */
	private function card(): array {
		return $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['versions'][0];
	}

	public function testTheCardOffersTheProxyFromTheBrowserUntilOneIsOnItsWay(): void {
		$this->make(self::PRORES);
		$version = $this->upload('master.mov');
		self::assertTrue(in_array('proxy', $this->card()['derivedFromBrowser'], true), 'no Proxy, and none can come from the server');

		self::assertTrue(in_array('proxy', $this->nc->ocs('GET', "/versions/{$version['id']}")['data']['versions'][0]['derivedFromBrowser'], true), 'read again before a browser starts');
		self::assertSame(200, $this->nc->ocs('POST', "/versions/{$version['id']}/proxy/progress", ['percent' => 10])['status']);
		self::assertFalse(in_array('proxy', $this->card()['derivedFromBrowser'], true), 'another browser is making it');
		self::assertFalse(in_array('proxy', $this->nc->ocs('GET', "/versions/{$version['id']}")['data']['versions'][0]['derivedFromBrowser'], true), 'so a second one does not start');

		// Two minutes without a report: that tab is gone, as the card sees too
		$this->inNextcloud('$q = \\OCP\\Server::get(\\OCP\\IDBConnection::class)->getQueryBuilder(); $q->update("deliver_jobs")->set("started_at", $q->createNamedParameter(1))->where($q->expr()->eq("version_id", $q->createNamedParameter(' . $version['id'] . ')))->executeStatement();');
		self::assertTrue(in_array('proxy', $this->card()['derivedFromBrowser'], true));

		self::assertSame(400, $this->nc->ocs('POST', "/versions/{$version['id']}/proxy", ['converted' => true, 'fileId' => $this->proxyFrom('-f lavfi -i testsrc=size=640x360:rate=25:duration=1 -c:v libx264 -pix_fmt yuv420p')[0]])['status']);
		self::assertTrue(in_array('proxy', $this->card()['derivedFromBrowser'], true), 'after a failed one too');
		self::assertSame(200, $this->nc->ocs('POST', "/versions/{$version['id']}/proxy", ['converted' => true, 'fileId' => $this->proxyFrom(self::PROXY)[0]])['status']);
		self::assertFalse(in_array('proxy', $this->card()['derivedFromBrowser'], true), 'it has its Proxy');
	}

	public function testUploadsInTheFilesAppGetTheirProxyFromTheBrowserWhereAutoIntakeTakesThem(): void {
		$this->nc->mkdir("{$this->root}/day1");
		$intake = $this->nc->ocs('GET', '/folders/' . $this->nc->fileId("{$this->root}/day1") . '/intake');
		self::assertSame(200, $intake['status'], json_encode($intake['data']));
		self::assertSame(['proxy' => ['maxHeight' => 1080, 'maxBitrate' => 20, 'thumbCap' => 600], 'ffmpeg' => false], $intake['data'], 'below the Folder Project, with the settings to make them and their Thumbnail Strip to');

		$elsewhere = 'deliver-test-' . bin2hex(random_bytes(4));
		$this->nc->mkdir($elsewhere);
		try {
			self::assertNull($this->nc->ocs('GET', '/folders/' . $this->nc->fileId($elsewhere) . '/intake')['data']['proxy'], 'no Project takes the files in there');
		} finally {
			$this->nc->delete($elsewhere);
		}
		self::assertSame(200, $this->nc->ocs('PUT', "/projects/{$this->projectId}", ['autoIntake' => false])['status']);
		self::assertNull($this->nc->ocs('GET', '/folders/' . $this->nc->fileId($this->root) . '/intake')['data']['proxy'], 'without Auto Intake they become no Assets');
		self::assertSame(200, $this->nc->ocs('PUT', '/admin/settings', ['ffmpegPath' => '', 'ffprobePath' => ''])['status']);
		self::assertSame(200, $this->nc->ocs('PUT', "/projects/{$this->projectId}", ['autoIntake' => true])['status']);
		self::assertSame(['proxy' => ['maxHeight' => 1080, 'maxBitrate' => 20, 'thumbCap' => 600], 'ffmpeg' => true], $this->nc->ocs('GET', '/folders/' . $this->nc->fileId($this->root) . '/intake')['data'], 'ffmpeg makes the Proxy, the browser still the Thumbnail Strip and Waveform (ADR 0023)');
	}

	public function testOnlyWhoManagesTheFolderProjectMakesProxiesOfUploadsIntoIt(): void {
		$folderId = $this->nc->fileId($this->root);
		$user = 'deliver-viewer-' . bin2hex(random_bytes(3));
		$this->nc->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $user, 'password' => 'Viewer-pass-123!']);
		try {
			$viewer = $this->nc->withUser($user, 'Viewer-pass-123!');
			self::assertSame(404, $viewer->ocs('GET', "/folders/$folderId/intake")['status'], 'out of reach');
			$share = $this->nc->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', ['path' => $this->root, 'shareType' => 0, 'shareWith' => $user, 'permissions' => 1]);
			self::assertSame(200, $share['status'], json_encode($share['data']));
			$sharedId = $viewer->fileId(basename($this->root));
			$intake = $viewer->ocs('GET', "/folders/$sharedId/intake");
			self::assertSame(200, $intake['status'], json_encode($intake['data']));
			self::assertNull($intake['data']['proxy'], 'a read-only share manages nothing');
		} finally {
			$this->nc->ocsForm('DELETE', "/ocs/v2.php/cloud/users/$user");
		}
		self::assertSame(200, $this->nc->ocs('DELETE', "/projects/{$this->projectId}")['status']);
		self::assertNull($this->nc->ocs('GET', "/folders/$folderId/intake")['data']['proxy'], 'a Deleted Project takes nothing in');
	}

	public function testOnlyThePagesWithDeliversScriptAllowItsDecoders(): void {
		$files = $this->nc->request('GET', '/apps/files/');
		self::assertSame(200, $files['status']);
		$policy = $files['headers']['content-security-policy'] ?? '';
		self::assertStringContainsString("'wasm-unsafe-eval'", $policy, 'the ProRes decoder and AAC encoder are WebAssembly');
		self::assertMatchesRegularExpression('/worker-src[^;]*blob:/', $policy, 'running in workers made from blobs');
		self::assertStringNotContainsString("'wasm-unsafe-eval'", $this->nc->request('GET', '/settings/user')['headers']['content-security-policy'] ?? '');
	}

	public function testDeliversOwnPageAllowsItsDecoders(): void {
		$page = $this->nc->request('GET', '/apps/deliver/');
		self::assertSame(200, $page['status']);
		$policy = $page['headers']['content-security-policy'] ?? '';
		self::assertStringContainsString("'wasm-unsafe-eval'", $policy, 'the Uploads dialog decodes ProRes and encodes AAC in WebAssembly');
		self::assertMatchesRegularExpression('/worker-src[^;]*blob:/', $policy, 'in workers made from blobs');
	}

	public function testAnOldBrowserProxyIsNotPutBackInTheQueueForAServerWorker(): void {
		$this->make(self::PRORES);
		$version = $this->upload('master.mov');
		self::assertSame(200, $this->nc->ocs('POST', "/versions/{$version['id']}/proxy/progress", ['percent' => 5])['status']);
		$id = (int)$version['id'];
		// Started longer ago than the two hours after which a server worker's job counts as dead
		$this->inNextcloud('\\OCP\\Server::get(\\OCP\\IDBConnection::class)->executeStatement("UPDATE *PREFIX*deliver_jobs SET started_at = started_at - 10800 WHERE kind = \'proxy\' AND version_id = ' . $id . '");');

		exec('php /var/www/html/occ deliver:worker --once 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));

		$job = $this->inNextcloud('echo json_encode(\\OCP\\Server::get(\\OCP\\IDBConnection::class)->executeQuery("SELECT state, claimed_by FROM *PREFIX*deliver_jobs WHERE kind = \'proxy\' AND version_id = ' . $id . '")->fetchAll());');
		self::assertSame([['state' => 'running', 'claimed_by' => 'browser']], json_decode($job, true), 'a browser job lapses on its own, no server worker takes it');
	}

	/** @return string a one-colour image of that size, base64 */
	private function image(string $size, string $format = 'webp'): string {
		$file = $this->fixture . '-strip';
		exec('ffmpeg -v error -y -f lavfi -i color=size=' . $size . ' -frames:v 1 -f ' . $format . ' ' . escapeshellarg($file) . ' 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
		try {
			return base64_encode((string)file_get_contents($file));
		} finally {
			@unlink($file);
		}
	}

	public function testTheBrowserHandsInTheThumbnailStripOfItsProxyPassInTheServersShape(): void {
		$this->make(self::PRORES);
		$version = $this->upload('master.mov');
		$thumbs = fn (string $image, int $every = 1, int $count = 2) => $this->nc->ocs('POST', "/versions/{$version['id']}/thumbs", ['image' => $image, 'every' => $every, 'count' => $count]);

		// Two seconds: a picture a second, two side by side, 160 wide, 90 high at 16:9
		self::assertSame(400, $thumbs($this->image('480x90'))['status'], 'three columns where two are');
		self::assertSame(400, $thumbs($this->image('320x91'))['status'], 'of odd height');
		self::assertSame(400, $thumbs($this->image('320x90', 'image2 -c:v png'))['status'], 'a PNG');
		self::assertSame(400, $thumbs($this->image('320x90'), every: 5)['status'], 'a picture every five seconds of two');
		self::assertSame(400, $thumbs($this->image('320x180'), count: 4)['status'], 'four pictures of two seconds, one a second');
		self::assertSame(400, $thumbs('not base64!')['status']);
		self::assertSame('none', $this->nc->ocs('GET', "/versions/{$version['id']}")['data']['versions'][0]['derived']['thumbs']['state']);

		$taken = $thumbs($this->image('320x90'));
		self::assertSame(200, $taken['status'], json_encode($taken['data']));
		self::assertSame([], $taken['data']);
		self::assertSame('ready', $this->nc->ocs('GET', "/versions/{$version['id']}")['data']['versions'][0]['derived']['thumbs']['state']);
		$index = json_decode($this->nc->request('GET', "/apps/deliver/versions/{$version['id']}/media/thumbsIndex")['body'], true);
		self::assertSame(['every' => 1, 'count' => 2, 'columns' => 2, 'rows' => 1, 'width' => 160, 'fps' => ['num' => 25, 'den' => 1]], $index);
		self::assertSame(409, $thumbs($this->image('320x90'))['status'], 'it has one');
	}

	/** As an admin sets it through occ, which checks no range (the provisioning API, as occ misses the web server's app-config cache) */
	private function occ(string $key, int $value): void {
		$set = $this->nc->ocsForm('POST', '/ocs/v2.php/apps/provisioning_api/api/v1/config/apps/deliver/' . $key, ['value' => (string)$value]);
		self::assertSame(200, $set['status'], json_encode($set['data']));
	}

	public function testTheServerHoldsAProxyToTheSettingsTheBrowserWasGiven(): void {
		$this->make(self::PRORES);
		$version = $this->upload('master.mov');
		$folder = $this->nc->fileId($this->root);
		// Above the range as well
		$this->occ('thumb_cap', 99999);
		$this->occ('max_bitrate', 500);
		self::assertSame(['maxHeight' => 1080, 'maxBitrate' => 200, 'thumbCap' => 5000], $this->nc->ocs('GET', "/folders/$folder/intake")['data']['proxy']);
		// Out of range: the browser is told the nearest number in range, and the server must keep to that as well
		$this->occ('thumb_cap', 1);
		$this->occ('max_bitrate', 1);
		self::assertSame(['maxHeight' => 1080, 'maxBitrate' => 2, 'thumbCap' => 10], $this->nc->ocs('GET', "/folders/$folder/intake")['data']['proxy']);

		$taken = $this->nc->ocs('POST', "/versions/{$version['id']}/thumbs", ['image' => $this->image('320x90'), 'every' => 1, 'count' => 2]);
		self::assertSame(200, $taken['status'], 'two pictures of two seconds are within a cap of ten: ' . json_encode($taken['data']));

		// Noise at 640x360 is far above 2 Mbit/s
		self::assertSame(200, $this->nc->ocs('POST', "/versions/{$version['id']}/proxy/progress", ['percent' => 99])['status']);
		$refused = $this->nc->ocs('POST', "/versions/{$version['id']}/proxy", ['converted' => true, 'fileId' => $this->proxyFrom('-f lavfi -i color=size=640x360:rate=25:duration=2,noise=alls=100:allf=t -f lavfi -i sine=duration=2 -c:v libx264 -crf 10 -pix_fmt yuv420p -c:a aac -shortest')[0]]);
		self::assertSame(400, $refused['status'], json_encode($refused['data']));
		$shown = $this->nc->ocs('GET', "/versions/{$version['id']}")['data']['versions'][0];
		self::assertSame('failed', $shown['derived']['proxy']['state']);
		self::assertStringContainsString('above the Proxy bitrate threshold of 2 Mbit/s', (string)$shown['derived']['error']);
	}

	public function testASafariHandsInItsThumbnailStripAsJpegAndItIsServedAsSuch(): void {
		$this->make(self::PRORES);
		$version = $this->upload('master.mov');
		$thumbs = fn (string $image) => $this->nc->ocs('POST', "/versions/{$version['id']}/thumbs", ['image' => $image, 'every' => 1, 'count' => 2]);
		$jpeg = fn (string $size) => $this->image($size, 'image2 -c:v mjpeg -pix_fmt yuvj420p');

		self::assertSame(404, $this->nc->request('GET', "/apps/deliver/versions/{$version['id']}/media/thumbs")['status']);

		self::assertSame(200, $thumbs($jpeg('320x90'))['status']);
		$strip = $this->nc->request('GET', "/apps/deliver/versions/{$version['id']}/media/thumbs");
		self::assertSame(200, $strip['status']);
		self::assertStringStartsWith('image/jpeg', $strip['headers']['content-type']);
		self::assertStringStartsWith("\xFF\xD8", $strip['body']);
		self::assertSame(404, $this->nc->request('GET', "/apps/deliver/versions/{$version['id']}/media/thumbsJpeg")['status'], 'the strip has one URL');
	}

	public function testOnlyWhoManagesAVideoHandsInItsThumbnailStripAlsoBeforeTheBackgroundJobReadIt(): void {
		$thumbs = fn (NextcloudClient $as, int $id) => $as->ocs('POST', "/versions/$id/thumbs", ['image' => $this->image('320x90'), 'every' => 1, 'count' => 2])['status'];
		$this->make('-f lavfi -i sine=duration=2 -f wav');
		self::assertSame(409, $thumbs($this->nc, $this->upload('mix.wav')['id']), 'no picture');

		$this->make(self::PRORES);
		$this->nc->put("{$this->root}/master.mov", (string)file_get_contents($this->fixture));
		$assets = $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'];
		$versionId = array_values(array_filter($assets, static fn (array $asset) => $asset['versions'][0]['name'] === 'master.mov'))[0]['versions'][0]['id'];

		$user = 'deliver-viewer-' . bin2hex(random_bytes(3));
		$this->nc->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $user, 'password' => 'Viewer-pass-123!']);
		try {
			self::assertSame(200, $this->nc->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', ['path' => $this->root, 'shareType' => 0, 'shareWith' => $user, 'permissions' => 1])['status']);
			self::assertSame(403, $thumbs($this->nc->withUser($user, 'Viewer-pass-123!'), $versionId), 'Manage, as for the Proxy');
		} finally {
			$this->nc->ocsForm('DELETE', "/ocs/v2.php/cloud/users/$user");
		}

		// A pass without a Proxy before it may be quicker than the background job: the request reads the original (#168)
		self::assertSame(200, $thumbs($this->nc, $versionId));
		self::assertSame(25, $this->nc->ocs('GET', "/versions/$versionId")['data']['versions'][0]['fps']['num']);
	}

	/** @return list<string> what the card and the Version say a browser is to make of the Version (the Project's only one by default), which must agree */
	private function fromBrowser(?int $versionId = null): array {
		$cards = array_map(static fn (array $asset) => $asset['versions'][0], $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets']);
		$card = $versionId === null ? $cards[0] : array_values(array_filter($cards, static fn (array $each) => $each['id'] === $versionId))[0];
		self::assertSame($card['derivedFromBrowser'], $this->nc->ocs('GET', "/versions/{$card['id']}")['data']['versions'][0]['derivedFromBrowser'], 'read again before a browser starts');
		return $card['derivedFromBrowser'];
	}

	public function testABrowserMakesWhatAVideoLacksUntilItHasItAll(): void {
		$this->make('-f lavfi -i testsrc=size=640x360:rate=25:duration=2 -f lavfi -i sine=duration=2 -c:v libx264 -pix_fmt yuv420p -g 25 -c:a aac -shortest -f mp4');
		$version = $this->upload('cut.mp4');
		self::assertSame(['thumbs', 'waveform', 'scrub'], $this->fromBrowser(), 'it plays as it is, so no Proxy');

		self::assertSame(200, $this->nc->ocs('POST', "/versions/{$version['id']}/waveform", NextcloudClient::handIn(array_fill(0, 100, 50), 50))['status'], 'two seconds in Frames at 25');
		self::assertSame(200, $this->nc->ocs('POST', "/versions/{$version['id']}/thumbs", ['image' => $this->image('320x90'), 'every' => 1, 'count' => 2])['status']);
		self::assertSame(['scrub'], $this->fromBrowser());
		$scrub = $this->proxyFrom('-f lavfi -i testsrc=size=320x180:rate=25:duration=2 -c:v libx264 -pix_fmt yuv420p -g 25 -b:v 250k')[0];
		$given = $this->nc->ocs('POST', "/versions/{$version['id']}/scrub", ['fileId' => $scrub]);
		self::assertSame(200, $given['status'], json_encode($given['data']));
		self::assertSame([], $this->fromBrowser(), 'nothing is missing');

		self::assertSame(200, $this->nc->ocs('POST', "/versions/{$version['id']}/regenerate")['status']);
		self::assertSame(['thumbs', 'waveform', 'scrub'], $this->fromBrowser(), 'regenerated, it lacks them again');
		self::assertSame(200, $this->nc->ocs('PUT', '/admin/settings', ['ffmpegPath' => '', 'ffprobePath' => ''])['status']);
		self::assertSame([], $this->fromBrowser(), 'ffmpeg makes them');
	}

	public function testAVideosWaveformBeforeItsProbeCountsItsFrames(): void {
		$this->make('-f lavfi -i testsrc=size=320x180:rate=25:duration=2 -f lavfi -i sine=duration=2 -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest -f mp4');
		// The browser's pass is quicker than the background job that reads the file
		$this->nc->put("{$this->root}/cut.mp4", (string)file_get_contents($this->fixture));
		$id = $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['versions'][0]['id'];
		$given = $this->nc->ocs('POST', "/versions/$id/waveform", NextcloudClient::handIn(array_fill(0, 100, 60), 50));
		self::assertSame(200, $given['status'], json_encode($given['data']));
		$version = $given['data'];
		self::assertSame(['num' => 25, 'den' => 1], $version['fps'], 'read in the request, so 50 counts Frames, not milliseconds');
		self::assertCount(100, $this->nc->waveform($version['derived']['waveform']['url'])['peaks']);
	}

	public function testAVideoWithARateButNoLengthCountsItsFrames(): void {
		// Written live: its Segment has no Duration
		$this->make('-f lavfi -i testsrc=size=320x180:rate=25:duration=2 -f lavfi -i sine=duration=2 -c:v libvpx-vp9 -c:a libopus -shortest -live 1 -f webm');
		$version = $this->upload('live.webm');
		self::assertSame(['num' => 25, 'den' => 1], $version['fps']);
		self::assertNull($version['durationFrames']);
		$given = $this->nc->ocs('POST', "/versions/{$version['id']}/waveform", NextcloudClient::handIn(array_fill(0, 100, 60), 50));
		self::assertSame(200, $given['status'], json_encode($given['data']));
		self::assertCount(100, $this->nc->waveform($given['data']['derived']['waveform']['url'])['peaks'], '50 Frames at 25 are two seconds, not 50 milliseconds');
	}

	public function testAMasterLacksItsProxyTooAndASilentVideoNoWaveform(): void {
		$this->make(self::PRORES);
		$version = $this->upload('master.mov');
		self::assertSame(['proxy', 'thumbs', 'waveform', 'scrub'], $this->fromBrowser());
		self::assertSame(200, $this->nc->ocs('POST', "/versions/{$version['id']}/proxy/progress", ['percent' => 10])['status']);
		self::assertSame([], $this->fromBrowser(), 'a browser making the Proxy makes the rest in the same pass');

		$this->make('-f lavfi -i testsrc=size=640x360:rate=25:duration=2 -c:v libvpx-vp9 -b:v 200k -f webm');
		$this->nc->put("{$this->root}/silent.webm", (string)file_get_contents($this->fixture));
		exec('php /var/www/html/occ deliver:worker --once 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
		$silent = array_values(array_filter($this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'], static fn (array $asset) => $asset['versions'][0]['name'] === 'silent.webm'))[0]['versions'][0]['id'];
		self::assertSame(['thumbs', 'scrub'], $this->fromBrowser($silent), 'no sound, no Waveform');
	}

	/** @return list<string> the kinds of the jobs the Version has in the queue */
	private function queued(int $versionId): array {
		$kinds = json_decode($this->inNextcloud('echo json_encode(\\OCP\\Server::get(\\OCP\\IDBConnection::class)->executeQuery("SELECT kind FROM *PREFIX*deliver_jobs WHERE version_id = ' . $versionId . ' ORDER BY kind")->fetchAll(\\PDO::FETCH_COLUMN));'), true);
		self::assertIsArray($kinds);
		return $kinds;
	}

	public function testWithFfmpegTheUploadingBrowsersThumbnailStripAndWaveformStay(): void {
		self::assertSame(200, $this->nc->ocs('PUT', '/admin/settings', ['ffmpegPath' => '', 'ffprobePath' => ''])['status']);
		$this->make(self::PRORES);
		// Before cron: the probe ran in the hand-in, ffmpeg's jobs wait
		$this->nc->put("{$this->root}/master.mov", (string)file_get_contents($this->fixture));
		$id = $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['versions'][0]['id'];

		$thumbs = $this->nc->ocs('POST', "/versions/$id/thumbs", ['image' => $this->image('320x90'), 'every' => 1, 'count' => 2]);
		self::assertSame(200, $thumbs['status'], json_encode($thumbs['data']));
		$waveform = $this->nc->ocs('POST', "/versions/$id/waveform", ['loudness' => ['integrated' => -20.5, 'peak' => -3.25]] + NextcloudClient::handIn(array_fill(0, 100, 60), 50));
		self::assertSame(200, $waveform['status'], json_encode($waveform['data']));
		self::assertSame(['proxy', 'scrub'], $this->queued($id), 'ffmpeg makes only what the browser did not');
		self::assertSame(409, $this->nc->ocs('POST', "/versions/$id/proxy/progress", ['percent' => 5])['status'], 'the Proxy stays with ffmpeg');
		$scrub = $this->proxyFrom('-f lavfi -i testsrc=size=320x180:rate=25:duration=2 -c:v libx264 -pix_fmt yuv420p -g 25 -b:v 250k')[0];
		self::assertSame(409, $this->nc->ocs('POST', "/versions/$id/scrub", ['fileId' => $scrub])['status'], 'so does the Scrub Proxy');

		$this->worker();
		$version = $this->nc->ocs('GET', "/versions/$id")['data']['versions'][0];
		self::assertSame(['ready', 'ready', 'ready', 'ready'], [$version['derived']['proxy']['state'], $version['derived']['thumbs']['state'], $version['derived']['waveform']['state'], $version['derived']['scrub']['state']]);
		self::assertSame([], $this->queued($id));
		self::assertSame([60, 60], array_slice($this->nc->waveform($version['derived']['waveform']['url'])['peaks'], 0, 2), 'the browser\'s peaks');
		self::assertSame(['integrated' => -20.5, 'peak' => -3.3], json_decode($this->nc->request('GET', $version['derived']['waveform']['url'])['body'], true)['loudness']);
		self::assertSame(409, $this->nc->ocs('POST', "/versions/$id/thumbs", ['image' => $this->image('320x90'), 'every' => 1, 'count' => 2])['status'], 'once is enough');
	}

	public function testWithFfmpegWhatFfmpegFinishedFirstWins(): void {
		self::assertSame(200, $this->nc->ocs('PUT', '/admin/settings', ['ffmpegPath' => '', 'ffprobePath' => ''])['status']);
		$this->make(self::PRORES);
		// The queue ran before the browser handed anything in
		$id = $this->upload('master.mov')['id'];
		self::assertSame([], $this->queued($id));
		self::assertSame(409, $this->nc->ocs('POST', "/versions/$id/thumbs", ['image' => $this->image('320x90'), 'every' => 1, 'count' => 2])['status']);
		self::assertSame(409, $this->nc->ocs('POST', "/versions/$id/waveform", NextcloudClient::handIn(array_fill(0, 100, 60), 50))['status']);
	}

	public function testWithFfmpegARetryLeavesTheBrowsersThumbnailStrip(): void {
		self::assertSame(200, $this->nc->ocs('PUT', '/admin/settings', ['ffmpegPath' => '', 'ffprobePath' => ''])['status']);
		$this->make(self::PRORES);
		$this->nc->put("{$this->root}/master.mov", (string)file_get_contents($this->fixture));
		$id = $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['versions'][0]['id'];
		// One out of shape still has the original read, which queues ffmpeg's jobs; then ffmpeg's Thumbnail Strip fails
		self::assertSame(400, $this->nc->ocs('POST', "/versions/$id/thumbs", ['image' => $this->image('100x90'), 'every' => 1, 'count' => 2])['status']);
		$this->inNextcloud('$db = \\OCP\\Server::get(\\OCP\\IDBConnection::class); $db->executeStatement("UPDATE *PREFIX*deliver_jobs SET state = \'failed\' WHERE kind = \'thumbs\' AND version_id = ' . $id . '"); $db->executeStatement("UPDATE *PREFIX*deliver_versions SET thumbs_state = \'failed\' WHERE id = ' . $id . '");');
		$strip = $this->image('320x90', 'mjpeg');
		self::assertSame(200, $this->nc->ocs('POST', "/versions/$id/thumbs", ['image' => $strip, 'every' => 1, 'count' => 2])['status'], 'the browser\'s takes the place of the failed one');

		self::assertSame(200, $this->nc->ocs('POST', '/admin/jobs/retry')['status']);
		self::assertNotContains('thumbs', $this->queued($id), 'ffmpeg makes no other');
		$this->worker();
		$version = $this->nc->ocs('GET', "/versions/$id")['data']['versions'][0];
		self::assertSame('ready', $version['derived']['thumbs']['state']);
		self::assertSame(base64_decode($strip), $this->nc->request('GET', $version['derived']['thumbs']['url'])['body'], 'the browser\'s stays');
	}

	/** @return int the Version, read, with ffmpeg's jobs queued */
	private function readWithFfmpeg(): int {
		self::assertSame(200, $this->nc->ocs('PUT', '/admin/settings', ['ffmpegPath' => '', 'ffprobePath' => ''])['status']);
		$this->make(self::PRORES);
		$this->nc->put("{$this->root}/master.mov", (string)file_get_contents($this->fixture));
		$id = $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['versions'][0]['id'];
		// One out of shape still has the original read, which queues ffmpeg's jobs
		self::assertSame(400, $this->nc->ocs('POST', "/versions/$id/thumbs", ['image' => $this->image('100x90'), 'every' => 1, 'count' => 2])['status']);
		return $id;
	}

	public function testWithFfmpegAJobWithdrawnRightAfterItsClaimLeavesTheBrowsersThumbnailStripReady(): void {
		$id = $this->readWithFfmpeg();
		$job = (int)$this->inNextcloud('$db = \\OCP\\Server::get(\\OCP\\IDBConnection::class); $db->executeStatement("UPDATE *PREFIX*deliver_jobs SET state = \'running\', claimed_by = \'test\', started_at = " . time() . " WHERE kind = \'thumbs\' AND version_id = ' . $id . '"); echo $db->executeQuery("SELECT id FROM *PREFIX*deliver_jobs WHERE kind = \'thumbs\' AND version_id = ' . $id . '")->fetchOne();');
		$strip = $this->image('320x90', 'mjpeg');
		self::assertSame(200, $this->nc->ocs('POST', "/versions/$id/thumbs", ['image' => $strip, 'every' => 1, 'count' => 2])['status']);
		// The worker that claimed it only now gets to it
		$this->inNextcloud('$job = new \\OCA\\Deliver\\Db\\Job(); $job->setId(' . $job . '); $job->setKind("thumbs"); $job->setVersionId(' . $id . '); \\OCP\\Server::get(\\OCA\\Deliver\\Service\\DerivedMedia::class)->process($job);');
		$version = $this->nc->ocs('GET', "/versions/$id")['data']['versions'][0];
		self::assertSame('ready', $version['derived']['thumbs']['state'], 'not left running');
		self::assertSame(base64_decode($strip), $this->nc->request('GET', $version['derived']['thumbs']['url'])['body']);
	}

	public function testWithFfmpegAJobStoringItsOwnRefusesTheBrowsers(): void {
		$id = $this->readWithFfmpeg();
		// ffmpeg's job has begun to store what it made
		$this->inNextcloud('\\OCP\\Server::get(\\OCP\\IDBConnection::class)->executeStatement("UPDATE *PREFIX*deliver_jobs SET state = \'running\', claimed_by = \'test\', finished_at = " . time() . " WHERE kind IN (\'thumbs\', \'waveform\') AND version_id = ' . $id . '");');
		self::assertSame(409, $this->nc->ocs('POST', "/versions/$id/thumbs", ['image' => $this->image('320x90'), 'every' => 1, 'count' => 2])['status']);
		self::assertSame(409, $this->nc->ocs('POST', "/versions/$id/waveform", NextcloudClient::handIn(array_fill(0, 100, 60), 50))['status']);
		self::assertSame(['proxy', 'scrub', 'thumbs', 'waveform'], $this->queued($id), 'ffmpeg finishes its own');
	}

	public function testWithFfmpegOnlyWhoMayWriteAVideoTakesItsWaveformFromFfmpeg(): void {
		self::assertSame(200, $this->nc->ocs('PUT', '/admin/settings', ['ffmpegPath' => '', 'ffprobePath' => ''])['status']);
		$this->make(self::PRORES);
		$this->nc->put("{$this->root}/master.mov", (string)file_get_contents($this->fixture));
		$id = $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['versions'][0]['id'];
		$user = 'deliver-viewer-' . bin2hex(random_bytes(3));
		$this->users[] = $user;
		$this->nc->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $user, 'password' => 'Viewer-pass-123!']);
		self::assertSame(200, $this->nc->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', ['path' => $this->root, 'shareType' => 0, 'shareWith' => $user, 'permissions' => 1])['status']);
		$viewer = $this->nc->withUser($user, 'Viewer-pass-123!');
		self::assertSame(409, $viewer->ocs('POST', "/versions/$id/waveform", NextcloudClient::handIn(array_fill(0, 100, 60), 50))['status'], 'ffmpeg\'s is on its way');
		self::assertContains('waveform', $this->queued($id));

		$given = $this->nc->ocs('POST', "/versions/$id/waveform", NextcloudClient::handIn(array_fill(0, 100, 60), 50));
		self::assertSame(200, $given['status'], json_encode($given['data']));
		self::assertContains('loudness', $this->queued($id), 'measured by ffmpeg, as the browser brought none');
	}

	/** Runs PHP inside this Nextcloud, for what no API does: the minutes passing */
	private function inNextcloud(string $code): string {
		exec('php -r ' . escapeshellarg('require "/var/www/html/lib/base.php"; ' . $code) . ' 2>&1', $output, $status);
		self::assertSame(0, $status, implode("\n", $output));
		return implode("\n", $output);
	}

	/** Gives the admin, who manages the Project, an address of this test alone and no notifications */
	private function listen(): string {
		$address = 'manager-' . bin2hex(random_bytes(4)) . '@example.test';
		$admin = getenv('DELIVER_TEST_USER') ?: 'admin';
		$this->nc->ocsForm('PUT', "/ocs/v2.php/cloud/users/$admin", ['key' => 'email', 'value' => $address]);
		$this->nc->ocsForm('DELETE', '/ocs/v2.php/apps/notifications/api/v2/notifications');
		return $address;
	}

	/** @return array{int, int} how many mails and notifications say that the video needs its Proxy made in a browser */
	private function told(string $address): array {
		$mails = json_decode((string)file_get_contents('http://mail:8025/api/v1/search?query=' . rawurlencode("to:$address")), true)['messages'] ?? [];
		$notices = $this->nc->ocsForm('GET', '/ocs/v2.php/apps/notifications/api/v2/notifications')['data'] ?? [];
		return [count($mails), count(array_filter($notices, static fn (array $notice) => $notice['app'] === 'deliver' && $notice['object_type'] === 'browserpass'))];
	}

	/** The minutes pass: cron runs what waits to tell the Managers of this Version */
	private function cron(int $versionId): void {
		exec("php /var/www/html/occ background-job:list --limit=1000 --class='OCA\\Deliver\\BackgroundJob\\AskBrowserPass' --output=json", $listed);
		foreach (json_decode(implode('', $listed), true) ?? [] as $job) {
			if (json_decode((string)$job['argument']) === $versionId) {
				exec("php /var/www/html/occ background-job:execute {$job['id']} --force-execute 2>&1");
			}
		}
	}

	private function worker(): void {
		exec('php /var/www/html/occ deliver:worker --once 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
	}

	private function report(int $versionId): void {
		self::assertSame(200, $this->nc->ocs('POST', "/versions/$versionId/proxy/progress", ['percent' => 5])['status']);
	}

	private function silent(int $versionId, int $seconds = 300): void {
		$this->inNextcloud('\\OCP\\Server::get(\\OCP\\IDBConnection::class)->executeStatement("UPDATE *PREFIX*deliver_jobs SET started_at = started_at - ' . $seconds . ' WHERE kind = \'proxy\' AND version_id = ' . $versionId . '");');
	}

	private function handInProxy(int $versionId, string $args = self::PROXY): int {
		return $this->nc->ocs('POST', "/versions/$versionId/proxy", ['converted' => true, 'fileId' => $this->proxyFrom($args)[0]])['status'];
	}

	/** @return array<string, array{list<string>}> what happens, in turn, until the Proxy is handed in */
	public static function browserMakesIt(): array {
		return [
			'the browser claims before the background job reads the original' => [['report', 'worker', 'cron', 'report']],
			'the background job reads an Auto Intake upload before the browser claims' => [['worker', 'report', 'cron', 'report']],
			'nothing has read the original when the Proxy comes' => [['report']],
			'the original is read again meanwhile' => [['worker', 'report', 'regenerate', 'worker', 'report']],
		];
	}

	/** @param list<string> $steps */
	#[DataProvider('browserMakesIt')]
	public function testNobodyIsToldOfAProxyTheUploadingBrowserMakes(array $steps): void {
		$this->make(self::PRORES);
		$this->nc->put("{$this->root}/master.mov", (string)file_get_contents($this->fixture));
		$id = (int)$this->card()['id'];
		$address = $this->listen();
		foreach ([...$steps, 'handInProxy', 'cron'] as $step) {
			match ($step) {
				'worker' => $this->worker(),
				'regenerate' => $this->nc->ocs('POST', "/versions/$id/regenerate"),
				'handInProxy' => self::assertSame(200, $this->handInProxy($id)),
				default => $this->$step($id),
			};
			self::assertSame([0, 0], $this->told($address), "after $step");
		}
		self::assertSame('ready', $this->nc->ocs('GET', "/versions/$id")['data']['versions'][0]['derived']['proxy']['state']);
	}

	/** @return array<string, array{list<string>}> what happens, in turn, until no browser makes the Proxy any more */
	public static function browserGoesAway(): array {
		return [
			'no browser ever claims it, as from a sync client' => [['worker']],
			'the original is read twice' => [['worker', 'regenerate', 'worker']],
			'the tab closes' => [['worker', 'report', 'cron', 'silent']],
			'the tab closes before the original is read' => [['report', 'silent', 'worker']],
			'the tab closes and someone looks' => [['worker', 'report', 'silent', 'card']],
			'its Proxy is refused' => [['worker', 'report', 'handInWrongProxy']],
		];
	}

	/** @param list<string> $steps */
	#[DataProvider('browserGoesAway')]
	public function testTheManagersAreToldOnceWhereNoBrowserMakesTheProxy(array $steps): void {
		$this->make(self::PRORES);
		$this->nc->put("{$this->root}/master.mov", (string)file_get_contents($this->fixture));
		$id = (int)$this->card()['id'];
		$address = $this->listen();
		foreach ($steps as $step) {
			match ($step) {
				'worker' => $this->worker(),
				'card' => $this->card(),
				'regenerate' => $this->nc->ocs('POST', "/versions/$id/regenerate"),
				'handInWrongProxy' => self::assertSame(400, $this->handInProxy($id, '-f lavfi -i testsrc=size=640x360:rate=25:duration=1 -c:v libx264 -pix_fmt yuv420p')),
				default => $this->$step($id),
			};
			self::assertSame([0, 0], $this->told($address), "a browser may still come, after $step");
		}
		$this->cron($id);
		self::assertSame([1, 1], $this->told($address));
		$this->cron($id);
		self::assertSame([1, 1], $this->told($address), 'once');

		self::assertSame(200, $this->handInProxy($id));
		self::assertSame([1, 0], $this->told($address), 'the notification goes with the Proxy');
	}

	public function testTheManagersAreMailedOncePerContentOfTheFile(): void {
		$this->make(self::PRORES);
		$id = (int)$this->upload('master.mov')['id'];
		$address = $this->listen();
		$this->cron($id);
		self::assertSame([1, 1], $this->told($address));
		foreach (['once', 'twice'] as $times) {
			// The first Comment locks the file and its deletion unlocks it (ADR 0018): a new ETag each time, the same content
			$comment = $this->nc->ocs('POST', "/versions/$id/comments", ['inFrame' => 0, 'body' => 'here']);
			self::assertSame(201, $comment['status'], json_encode($comment['data']));
			self::assertSame(200, $this->nc->ocs('DELETE', "/comments/{$comment['data']['id']}")['status']);
			self::assertSame(200, $this->nc->ocs('POST', "/versions/$id/regenerate")['status']);
			$this->worker();
			$this->cron($id);
			self::assertSame([1, 1], $this->told($address), "the same file read again $times: the notification stands in its place, no new mail");
		}

		self::assertSame(204, $this->nc->davStatus('PUT', "{$this->root}/master.mov", (string)file_get_contents($this->fixture)));
		$this->worker();
		$this->cron($id);
		self::assertSame([2, 1], $this->told($address), 'the file written again in place');

		self::assertSame(200, $this->handInProxy($id));
		self::assertSame(200, $this->nc->ocs('POST', "/versions/$id/regenerate")['status']);
		$this->worker();
		$this->cron($id);
		self::assertSame([3, 1], $this->told($address), 'its Proxy handed in and gone again');
	}

	public function testAProxyHandedInWhileTheManagersAreToldIsNotUndone(): void {
		$this->make(self::PRORES);
		$id = (int)$this->upload('master.mov')['id'];
		$address = $this->listen();
		$user = getenv('DELIVER_TEST_USER') ?: 'admin';
		$handIn = implode(' ', array_map('escapeshellarg', [
			'curl', '-s', '-o', '/dev/null', '-u', "$user:" . (getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123'), '-H', 'OCS-APIRequest: true', '-H', 'Content-Type: application/json',
			'-d', json_encode(['converted' => true, 'fileId' => $this->proxyFrom(self::PROXY)[0]]), (getenv('DELIVER_TEST_URL') ?: 'http://localhost') . "/ocs/v2.php/apps/deliver/api/v1/versions/$id/proxy",
		]));

		// The Proxy comes while cron tells the Managers: a notification app of this test hands it in right then
		$this->inNextcloud('\\OC_App::loadApps();
			class HandsInTheProxy implements \\OCP\\Notification\\IApp {
				private bool $done = false;
				public function notify(\\OCP\\Notification\\INotification $notification): void {
					if (!$this->done) {
						$this->done = true;
						exec(' . var_export($handIn, true) . ');
					}
				}
				public function markProcessed(\\OCP\\Notification\\INotification $notification): void {}
				public function getCount(\\OCP\\Notification\\INotification $notification): int { return 0; }
			}
			\\OCP\\Server::get(\\OCP\\Notification\\IManager::class)->registerApp(HandsInTheProxy::class);
			\\OCP\\Server::get(\\OCA\\Deliver\\Service\\DerivedMedia::class)->askBrowserPass(' . $id . ');');
		self::assertSame('ready', $this->nc->ocs('GET', "/versions/$id")['data']['versions'][0]['derived']['proxy']['state']);
		self::assertSame([1, 0], $this->told($address), 'told, and the notification went with the Proxy');

		self::assertSame(200, $this->nc->ocs('POST', "/versions/$id/regenerate")['status']);
		$this->worker();
		$this->cron($id);
		self::assertSame([2, 1], $this->told($address), 'its Proxy gone again, they are told again');
	}

	/** @return array<string, array{string, string, ?int, string, string}> a video, its name, the Proxy bitrate threshold, and what its mail says and does not say */
	public static function whyAProxy(): array {
		return [
			'no browser plays it' => [self::PRORES, 'master.mov', null, 'this video does not play in browsers as it is', 'bitrate'],
			// About 6 Mbit/s, as in testOnlyAHeavyOrUnplayableOriginalTakesAProxy
			'it plays above the Proxy bitrate threshold' => [
				'-f lavfi -i "testsrc=size=640x360:rate=25:duration=2,noise=alls=40:allf=t" -f lavfi -i sine=duration=2 -c:v libx264 -crf 23 -pix_fmt yuv420p -c:a aac -shortest -f mp4',
				'cut.mp4', 2, 'this video goes above the Proxy bitrate threshold of 2 Mbit/s: it plays in browsers', 'does not play',
			],
		];
	}

	#[DataProvider('whyAProxy')]
	public function testTheMailSaysWhyTheVideoNeedsItsProxy(string $args, string $name, ?int $maxBitrate, string $says, string $not): void {
		if ($maxBitrate !== null) {
			self::assertSame(200, $this->nc->ocs('PUT', '/admin/settings', ['maxBitrate' => $maxBitrate])['status']);
		}
		$this->make($args);
		$id = (int)$this->upload($name)['id'];
		$address = $this->listen();
		$this->cron($id);
		self::assertSame([1, 1], $this->told($address));
		$found = json_decode((string)file_get_contents('http://mail:8025/api/v1/search?query=' . rawurlencode("to:$address")), true);
		$text = json_decode((string)file_get_contents('http://mail:8025/api/v1/message/' . $found['messages'][0]['ID']), true)['Text'];
		self::assertStringContainsString($says, $text);
		self::assertStringNotContainsString($not, $text);
	}

	public function testNobodyIsToldWhileTheServerTakesTheProxyUnlessItsRequestDied(): void {
		$this->make(self::PRORES);
		$id = (int)$this->upload('master.mov')['id'];
		$address = $this->listen();
		$this->report($id);
		$upload = $this->proxyFrom(self::PROXY)[0];

		// The server reads the original while it takes the Proxy: a pipe nobody writes into is storage that takes its time
		$user = getenv('DELIVER_TEST_USER') ?: 'admin';
		$original = trim($this->inNextcloud('echo \\OCP\\Server::get(\\OCP\\IConfig::class)->getSystemValueString("datadirectory");')) . "/$user/files/{$this->root}/master.mov";
		rename($original, $this->fixture . '-held');
		posix_mkfifo($original, 0600);
		$handIn = proc_open([
			'curl', '-s', '-o', '/dev/null', '-u', "$user:" . (getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123'), '-H', 'OCS-APIRequest: true', '-H', 'Content-Type: application/json',
			'-d', json_encode(['converted' => true, 'fileId' => $upload]), (getenv('DELIVER_TEST_URL') ?: 'http://localhost') . "/ocs/v2.php/apps/deliver/api/v1/versions/$id/proxy",
		], [], $pipes);
		self::assertIsResource($handIn);
		try {
			// Opens once the request reads
			for ($until = time() + 30, $pipe = false; $pipe === false && time() < $until; usleep(100000)) {
				$pipe = @fopen($original, 'wn');
			}
			self::assertIsResource($pipe, 'the hand-in reads the original');

			$this->silent($id);
			$this->cron($id);
			self::assertSame([0, 0], $this->told($address), 'no browser reports while the server takes its Proxy');
			self::assertSame('running', $this->nc->ocs('GET', "/versions/$id")['data']['versions'][0]['derived']['proxy']['state']);

			// A request that takes longer than an hour has died
			$this->silent($id, 3600);
			$this->cron($id);
			self::assertSame([1, 1], $this->told($address));
		} finally {
			is_resource($pipe) ? fclose($pipe) : proc_terminate($handIn);
			proc_close($handIn);
			unlink($original);
			rename($this->fixture . '-held', $original);
		}
	}

	public function testTheManagersAreToldOnceTheFileOfTheVersionIsBack(): void {
		$this->make(self::PRORES);
		$id = (int)$this->upload('master.mov')['id'];
		$address = $this->listen();
		$due = (int)$this->inNextcloud('echo \\OCP\\Server::get(\\OCP\\IDBConnection::class)->executeQuery("SELECT last_checked FROM *PREFIX*jobs WHERE class = ? AND argument = ?", [\\OCA\\Deliver\\BackgroundJob\\AskBrowserPass::class, "' . $id . '"])->fetchOne();');
		self::assertEqualsWithDelta(time() + 120, $due, 30, 'the two minutes a browser has to say that it makes the Proxy');
		self::assertSame(200, $this->nc->ocs('DELETE', "/projects/{$this->projectId}")['status']);
		$this->cron($id);
		self::assertSame([0, 0], $this->told($address), 'nothing about a Deleted Project is notified');
		self::assertSame(200, $this->nc->ocs('POST', "/deleted-projects/{$this->projectId}/restore")['status']);
		$this->cron($id);
		self::assertSame([1, 1], $this->told($address));
	}

	public function testAWebmKeepsItsFrameRate(): void {
		$this->make('-f lavfi -i testsrc=size=320x180:rate=24000/1001:duration=2 -f lavfi -i sine=duration=2 -c:v libvpx-vp9 -c:a libopus -shortest -f webm');
		$version = $this->upload('cut.webm');

		self::assertSame(['num' => 24000, 'den' => 1001], $version['fps']);
		self::assertSame(48, $version['durationFrames']);
		self::assertSame([320, 180], [$version['width'], $version['height']]);
		self::assertFalse($version['audioOnly']);
		self::assertTrue($version['playable']);
	}

	public function testAnMkvKeepsItsFrameRateAndLeavesPlayingToTheBrowser(): void {
		$this->make('-f lavfi -i testsrc=size=320x180:rate=50:duration=1 -c:v libx264 -pix_fmt yuv420p -f matroska');
		$version = $this->upload('cut.mkv');

		self::assertSame(['num' => 50, 'den' => 1], $version['fps']);
		self::assertSame(50, $version['durationFrames']);
		// Chrome and Firefox play H.264 in Matroska, Safari does not and says so
		self::assertTrue($version['playable']);
		self::assertNull($version['derived']['error']);
	}

	public function testAFormatItCannotReadSaysThatFfmpegIsMissing(): void {
		$this->make('-f lavfi -i testsrc=size=320x180:rate=25:duration=1 -c:v mpeg4 -f avi');
		$version = $this->upload('cut.avi');

		self::assertSame('Without ffmpeg, Deliver cannot read this format', $version['derived']['error']);
	}

	public function testTheBrowserThatUploadedAWavHandsInItsLoudness(): void {
		$loudness = ['integrated' => -23.0, 'peak' => -22.9];
		$this->make('-f lavfi -i sine=duration=2 -ar 48000 -ac 2 -f wav');
		// Before the server read it: kept beside it, written into the Waveform once that is made
		$this->nc->put("{$this->root}/mix.wav", (string)file_get_contents($this->fixture));
		$asset = "/files/{$this->nc->fileId("{$this->root}/mix.wav")}/asset";
		self::assertTrue($this->nc->ocs('GET', $asset)['data']['loudnessFromBrowser']);
		$id = $this->nc->ocs('GET', $asset)['data']['versionId'];
		$etag = $this->nc->etag("{$this->root}/mix.wav");
		self::assertSame(400, $this->nc->ocs('POST', "/versions/$id/waveform", ['loudness' => $loudness])['status'], 'bound to the content it was measured from');
		$given = $this->nc->ocs('POST', "/versions/$id/waveform", ['loudness' => $loudness, 'etag' => $etag]);
		self::assertSame(200, $given['status'], json_encode($given['data']));
		self::assertFalse($this->nc->ocs('GET', $asset)['data']['loudnessFromBrowser'], 'once is enough');
		self::assertSame(409, $this->nc->ocs('POST', "/versions/$id/waveform", ['loudness' => $loudness, 'etag' => $etag])['status'], 'once is enough');
		exec('php /var/www/html/occ deliver:worker --once 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
		$version = $this->nc->ocs('GET', "/versions/$id")['data']['versions'][0];
		$waveform = json_decode($this->nc->request('GET', $version['derived']['waveform']['url'])['body'], true);
		self::assertSame($loudness, $waveform['loudness'], 'the server\'s peaks, the browser\'s loudness');
		self::assertCount(100, $this->nc->waveform($version['derived']['waveform']['url'])['peaks']);

		// After the server read it: written into its Waveform at once
		$this->nc->put("{$this->root}/second.wav", (string)file_get_contents($this->fixture));
		exec('php /var/www/html/occ deliver:worker --once 2>&1', $output, $code);
		$second = $this->nc->ocs('GET', "/files/{$this->nc->fileId("{$this->root}/second.wav")}/asset")['data']['versionId'];
		self::assertSame(200, $this->nc->ocs('POST', "/versions/$second/waveform", ['loudness' => $loudness, 'etag' => $this->nc->etag("{$this->root}/second.wav")])['status']);
		$version = $this->nc->ocs('GET', "/versions/$second")['data']['versions'][0];
		self::assertSame($loudness, json_decode($this->nc->request('GET', $version['derived']['waveform']['url'])['body'], true)['loudness']);
	}

	public function testOnlyAWavTakesItsLoudnessAloneAndOnlyWithoutFfmpeg(): void {
		$loudness = ['integrated' => -23.0, 'peak' => -22.9];
		$this->make('-f lavfi -i sine=duration=1 -c:a libmp3lame -f mp3');
		$mp3 = $this->upload('take.mp3')['id'];
		self::assertSame(409, $this->nc->ocs('POST', "/versions/$mp3/waveform", ['loudness' => $loudness, 'etag' => $this->nc->etag("{$this->root}/take.mp3")])['status'], 'other audio hands its loudness in with its Waveform');
		$this->make('-f lavfi -i sine=duration=1 -f wav');
		$this->nc->put("{$this->root}/mix.wav", (string)file_get_contents($this->fixture));
		$wav = $this->nc->ocs('GET', "/files/{$this->nc->fileId("{$this->root}/mix.wav")}/asset")['data']['versionId'];
		self::assertSame(400, $this->nc->ocs('POST', "/versions/$wav/waveform", ['loudness' => ['integrated' => 40, 'peak' => -1]])['status'], 'checked as with a Waveform');
		// A Member who may only read the folder plants no numbers
		$user = 'deliver-viewer-' . bin2hex(random_bytes(4));
		$password = 'Viewer-' . bin2hex(random_bytes(8));
		$this->nc->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $user, 'password' => $password]);
		$this->users[] = $user;
		$this->nc->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', ['path' => "/{$this->root}", 'shareType' => 0, 'shareWith' => $user, 'permissions' => 1]);
		$etag = $this->nc->etag("{$this->root}/mix.wav");
		self::assertSame(403, $this->nc->withUser($user, $password)->ocs('POST', "/versions/$wav/waveform", ['loudness' => $loudness, 'etag' => $etag])['status'], 'only whoever may write the file');
		self::assertSame(200, $this->nc->ocs('PUT', '/admin/settings', ['ffmpegPath' => '', 'ffprobePath' => ''])['status']);
		self::assertFalse($this->nc->ocs('GET', "/files/{$this->nc->fileId("{$this->root}/mix.wav")}/asset")['data']['loudnessFromBrowser']);
		self::assertSame(409, $this->nc->ocs('POST', "/versions/$wav/waveform", ['loudness' => $loudness, 'etag' => $etag])['status'], 'ffmpeg measures it');
	}

	public function testNumbersOfContentWrittenOverSinceAreRefused(): void {
		$old = ['integrated' => -30.0, 'peak' => -20.0];
		$new = ['integrated' => -12.0, 'peak' => -1.0];
		$this->make('-f lavfi -i sine=duration=2 -ar 48000 -ac 2 -f wav');
		$this->nc->put("{$this->root}/track9.wav", (string)file_get_contents($this->fixture));
		$id = $this->nc->ocs('GET', "/files/{$this->nc->fileId("{$this->root}/track9.wav")}/asset")['data']['versionId'];
		$first = $this->nc->etag("{$this->root}/track9.wav");
		// The corrected export dropped again before the first one's measurement came in; in a later second,
		// as Nextcloud keeps a file's ETag over a rewrite within the same second of its mtime
		sleep(1);
		$this->make('-f lavfi -i sine=duration=3 -ar 48000 -ac 2 -f wav');
		$this->nc->put("{$this->root}/track9.wav", (string)file_get_contents($this->fixture));
		$given = $this->nc->ocs('POST', "/versions/$id/waveform", ['loudness' => $old, 'etag' => $first]);
		self::assertSame([409, 'The file changed since it was measured'], [$given['status'], $given['data']['message'] ?? null]);
		self::assertSame(200, $this->nc->ocs('POST', "/versions/$id/waveform", ['loudness' => $new, 'etag' => $this->nc->etag("{$this->root}/track9.wav")])['status'], 'the new content\'s own numbers are taken');
		exec('php /var/www/html/occ deliver:worker --once 2>&1', $output, $code);
		$version = $this->nc->ocs('GET', "/versions/$id")['data']['versions'][0];
		self::assertSame($new, json_decode($this->nc->request('GET', $version['derived']['waveform']['url'])['body'], true)['loudness']);

		// A whole Waveform the uploading browser decoded is bound the same way
		$this->make('-f lavfi -i sine=duration=1 -c:a libmp3lame -f mp3');
		$this->nc->put("{$this->root}/take.mp3", (string)file_get_contents($this->fixture));
		$mp3 = $this->nc->ocs('GET', "/files/{$this->nc->fileId("{$this->root}/take.mp3")}/asset")['data']['versionId'];
		$stale = $this->nc->etag("{$this->root}/take.mp3");
		sleep(1);
		$this->make('-f lavfi -i sine=duration=1:frequency=880 -c:a libmp3lame -f mp3');
		$this->nc->put("{$this->root}/take.mp3", (string)file_get_contents($this->fixture));
		self::assertSame(409, $this->nc->ocs('POST', "/versions/$mp3/waveform", NextcloudClient::handIn(array_fill(0, 50, 60), 1000) + ['loudness' => $new, 'etag' => $stale])['status']);
		self::assertSame(200, $this->nc->ocs('POST', "/versions/$mp3/waveform", NextcloudClient::handIn(array_fill(0, 50, 60), 1000) + ['loudness' => $new, 'etag' => $this->nc->etag("{$this->root}/take.mp3")])['status']);
	}

	public function testOnlyWhoMayWriteTheFileHandsInItsLoudness(): void {
		$loudness = ['integrated' => -14.0, 'peak' => -1.0];
		$this->make('-f lavfi -i sine=duration=1 -c:a libmp3lame -f mp3');
		$theirs = $this->upload('take.mp3')['id'];
		$this->nc->put("{$this->root}/mine.mp3", (string)file_get_contents($this->fixture));
		$mine = $this->nc->ocs('GET', "/files/{$this->nc->fileId("{$this->root}/mine.mp3")}/asset")['data']['versionId'];
		// A Member who may only read the folder, decoding on opening
		$user = 'deliver-viewer-' . bin2hex(random_bytes(4));
		$password = 'Viewer-' . bin2hex(random_bytes(8));
		$this->nc->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $user, 'password' => $password]);
		$this->users[] = $user;
		$this->nc->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', ['path' => "/{$this->root}", 'shareType' => 0, 'shareWith' => $user, 'permissions' => 1]);
		$viewer = $this->nc->withUser($user, $password);

		$given = $viewer->ocs('POST', "/versions/$theirs/waveform", NextcloudClient::handIn(array_fill(0, 50, 60), 1000) + ['loudness' => $loudness]);
		self::assertSame(200, $given['status'], json_encode($given['data']));
		$served = json_decode($this->nc->request('GET', $given['data']['derived']['waveform']['url'])['body'], true);
		self::assertArrayNotHasKey('loudness', $served, 'the peaks are taken, the numbers left out');
		self::assertCount(50, $this->nc->waveform($given['data']['derived']['waveform']['url'])['peaks']);

		$given = $this->nc->ocs('POST', "/versions/$mine/waveform", NextcloudClient::handIn(array_fill(0, 50, 60), 1000) + ['loudness' => $loudness]);
		self::assertSame(200, $given['status'], json_encode($given['data']));
		self::assertSame($loudness, json_decode($this->nc->request('GET', $given['data']['derived']['waveform']['url'])['body'], true)['loudness'], 'whoever may write the file hands in both');
	}

	public function testAWaveformFromTheBrowserIsChecked(): void {
		$this->make('-f lavfi -i sine=duration=1 -c:a libmp3lame -f mp3');
		$id = $this->upload('take.mp3')['id'];

		$second = array_fill(0, 50, 100);
		foreach ([
			'the old shape, peaks from 0 to 1 over the whole length' => ['peaks' => array_fill(0, 50, 0.5), 'durationFrames' => 1000],
			'no rate' => ['peaks' => base64_encode(pack('C*', ...$second)), 'durationFrames' => 1000],
			'another rate' => NextcloudClient::handIn(array_fill(0, 2000, 100), 1000, 2000),
			'more peaks than a Waveform has' => NextcloudClient::handIn(array_fill(0, 2_000_001, 1), 1000, 50),
			'not base64' => ['peaks' => 'not base64!', 'rate' => 50, 'durationFrames' => 1000],
			'no peaks' => NextcloudClient::handIn([], 1000),
			'no duration' => NextcloudClient::handIn($second, 0),
			'loudness that is no object' => NextcloudClient::handIn($second, 1000) + ['loudness' => -14],
			'loudness louder than anything' => NextcloudClient::handIn($second, 1000) + ['loudness' => ['integrated' => 40, 'peak' => -1]],
			'a peak as text' => NextcloudClient::handIn($second, 1000) + ['loudness' => ['integrated' => -14, 'peak' => '-1']],
			'the old flag for a sample peak' => NextcloudClient::handIn($second, 1000) + ['loudness' => ['integrated' => -14, 'peak' => -1, 'truePeak' => false]],
			'loudness without a peak' => NextcloudClient::handIn($second, 1000) + ['loudness' => ['integrated' => -14]],
		] as $case => $body) {
			self::assertSame(400, $this->nc->ocs('POST', "/versions/$id/waveform", $body)['status'], $case);
		}
		$loudness = ['integrated' => -20.54, 'peak' => -12.3];
		self::assertSame(200, $this->nc->ocs('POST', "/versions/$id/waveform", NextcloudClient::handIn(array_fill(0, 2000, 100), 1000) + ['loudness' => $loudness])['status'], 'sound past the length is no reason to refuse it');
		$version = $this->nc->ocs('GET', "/versions/$id")['data']['versions'][0];
		self::assertCount(50, $this->nc->waveform($version['derived']['waveform']['url'])['peaks'], 'but it is left out: the Waveform is as long as the Version');
		self::assertSame(['integrated' => -20.5, 'peak' => -12.3], json_decode($this->nc->request('GET', $version['derived']['waveform']['url'])['body'], true)['loudness'], 'the loudness the browser measured, to a tenth');
	}

	#[DataProvider('pcm')]
	public function testAWavOfAnyPcmGetsItsWaveform(string $codec, bool $playable): void {
		$this->make("-f lavfi -i sine=duration=1 -ar 48000 -ac 2 -c:a $codec -f wav");
		$version = $this->upload('mix.wav');

		$waveform = $this->nc->waveform($version['derived']['waveform']['url']);
		self::assertSame(50, $waveform['rate']);
		self::assertCount(50, $waveform['peaks'], 'one second at 50 a second');
		// Spread over two channels, the sine at an eighth of full scale comes to 0.088 of 255
		self::assertEqualsWithDelta(22.5, max($waveform['peaks']), 1.5);
		self::assertEqualsWithDelta(22.5, $waveform['peaks'][25], 1.5, 'every 20 ms of a steady 440 Hz sine peak alike');
		self::assertSame($playable, $version['playable']);
	}

	/** @return array<string, array{string, bool}> codec, and whether browsers play it (64-bit float is beyond them) */
	public static function pcm(): array {
		return [
			'8 bit' => ['pcm_u8', true],
			'24 bit' => ['pcm_s24le', true],
			'32 bit' => ['pcm_s32le', true],
			'32 bit float' => ['pcm_f32le', true],
			'64 bit float' => ['pcm_f64le', false],
		];
	}
}
