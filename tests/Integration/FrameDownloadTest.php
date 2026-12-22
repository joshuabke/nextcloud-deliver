<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\TestCase;

/**
 * The Frame under the playhead from the original (story 192, #396): with
 * ffmpeg the server cuts exactly that Frame at the original's size, for
 * whoever may download the file, and nobody else. ffmpeg makes the fixtures.
 */
class FrameDownloadTest extends TestCase {
	/** Two seconds at 25 fps starting at 01:00:00:00, bigger than any Proxy of it would be in the test */
	private const VIDEO = '-f lavfi -i testsrc=size=640x360:rate=25:duration=2 -c:v libx264 -pix_fmt yuv420p -g 50 -timecode 01:00:00:00 -f mp4';

	private NextcloudClient $nc;
	private string $root;
	private int $projectId;
	private string $fixture;
	/** @var list<string> */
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
		$this->root = 'deliver-test-' . bin2hex(random_bytes(4));
		$this->nc->mkdir($this->root);
		$created = $this->nc->ocs('POST', '/projects', ['folderId' => $this->nc->fileId($this->root)]);
		self::assertSame(201, $created['status'], json_encode($created['data']));
		$this->projectId = $created['data']['id'];
		$this->fixture = sys_get_temp_dir() . '/deliver-still-fixture-' . bin2hex(random_bytes(4));
	}

	protected function tearDown(): void {
		$this->nc->ocs('PUT', '/admin/settings', ['ffmpegPath' => '', 'ffprobePath' => '']);
		foreach ($this->users as $user) {
			$this->nc->ocsForm('DELETE', "/ocs/v2.php/cloud/users/$user");
		}
		array_map('unlink', glob($this->fixture . '*') ?: []);
		$this->nc->deleteProject($this->projectId);
		$this->nc->delete($this->root);
	}

	/** @return int the Version of a video rendered so, uploaded and read */
	private function upload(string $name, string $args = self::VIDEO): int {
		exec('ffmpeg -v error -y ' . $args . ' ' . escapeshellarg($this->fixture) . ' 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
		$this->nc->put("{$this->root}/$name", (string)file_get_contents($this->fixture));
		exec('php /var/www/html/occ deliver:worker --once 2>&1');
		foreach ($this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'] as $asset) {
			if ($asset['versions'][0]['name'] === $name) {
				return $asset['versions'][0]['id'];
			}
		}
		self::fail("$name is no Version");
	}

	/** @return array<string, mixed> the Version as the Review view sees it */
	private function version(NextcloudClient $as, int $id): array {
		return $as->ocs('GET', "/versions/$id")['data']['versions'][0];
	}

	/** @return array{0: int, 1: int} the PNG's width and height */
	private static function dimensions(string $png): array {
		$image = imagecreatefromstring($png);
		self::assertNotFalse($image, 'a picture');
		return [imagesx($image), imagesy($image)];
	}

	/**
	 * @return list<float> how far the PNG is, by pixel, from each of these Frames as ffmpeg decodes the whole file
	 */
	private function apart(string $png, array $frames): array {
		$mine = imagecreatefromstring($png);
		$distances = [];
		foreach ($frames as $frame) {
			$reference = shell_exec('ffmpeg -v error -i ' . escapeshellarg($this->fixture) . ' -vf ' . escapeshellarg("select=eq(n\\,$frame)") . ' -frames:v 1 -pix_fmt rgb24 -c:v png -f image2pipe -');
			$other = imagecreatefromstring((string)$reference);
			self::assertNotFalse($other, "Frame $frame decoded");
			$sum = 0;
			$count = 0;
			for ($y = 0; $y < imagesy($mine); $y += 3) {
				for ($x = 0; $x < imagesx($mine); $x += 3) {
					$a = imagecolorat($mine, $x, $y);
					$b = imagecolorat($other, $x, $y);
					$sum += abs(($a >> 16 & 255) - ($b >> 16 & 255)) + abs(($a >> 8 & 255) - ($b >> 8 & 255)) + abs(($a & 255) - ($b & 255));
					$count += 3;
				}
			}
			$distances[] = $sum / $count;
		}
		return $distances;
	}

	public function testAMemberWhoMayDownloadGetsTheFrameFromTheOriginal(): void {
		$id = $this->upload('cut.mp4');
		$url = $this->version($this->nc, $id)['frameUrl'];
		self::assertIsString($url, 'offered with ffmpeg');

		$got = $this->nc->request('GET', str_replace('__frame__', '12', $url));
		self::assertSame(200, $got['status'], $got['body']);
		self::assertSame('image/png', $got['headers']['content-type']);
		self::assertStringContainsString('filename="cut_01-00-00-12.png"', $got['headers']['content-disposition'], 'named as the browser names it, from the start timecode');
		self::assertSame([640, 360], self::dimensions($got['body']), 'the original\'s size');
		[$before, $at, $after] = $this->apart($got['body'], [11, 12, 13]);
		self::assertLessThan(1, $at, 'Frame 12 itself');
		self::assertLessThan(min($before, $after), $at);
		// The first and the last Frame, and none past the end
		self::assertLessThan(1, $this->apart($this->nc->request('GET', str_replace('__frame__', '0', $url))['body'], [0])[0]);
		self::assertLessThan(1, $this->apart($this->nc->request('GET', str_replace('__frame__', '49', $url))['body'], [49])[0]);
		self::assertSame(404, $this->nc->request('GET', str_replace('__frame__', '50', $url))['status']);
		self::assertSame(400, $this->nc->request('GET', str_replace('__frame__', '-1', $url))['status']);

		// A share to view only keeps the file, and so its Frames, in the player
		[$viewer, $views] = $this->member();
		[$downloader, $downloads] = $this->member();
		$this->share($viewer, false);
		$this->share($downloader, true);
		self::assertNull($this->version($views, $id)['frameUrl']);
		self::assertSame(404, $views->request('GET', str_replace('__frame__', '12', $url))['status']);
		self::assertIsString($this->version($downloads, $id)['frameUrl']);
		self::assertSame([640, 360], self::dimensions($downloads->request('GET', str_replace('__frame__', '12', $url))['body']));
		self::assertSame([], glob(sys_get_temp_dir() . '/deliver-frame-*') ?: [], 'no picture left behind');

		// Without ffmpeg the browser draws it, and the server offers none
		self::assertSame(200, $this->nc->ocs('PUT', '/admin/settings', ['ffmpegPath' => '/nonexistent/ffmpeg', 'ffprobePath' => '/nonexistent/ffprobe'])['status']);
		self::assertNull($this->version($this->nc, $id)['frameUrl']);
		self::assertSame(404, $this->nc->request('GET', str_replace('__frame__', '12', $url))['status']);
	}

	public function testAReviewerGetsItWhereTheLinkAllowsDownloads(): void {
		$id = $this->upload('cut.mp4');
		$link = $this->nc->ocs('POST', "/projects/{$this->projectId}/links")['data'];
		$visitor = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $link['token']);
		$url = $visitor->call('GET', "/api/context?versionId=$id")['data']['versions'][0]['frameUrl'];
		self::assertStringEndsWith("/s/{$link['token']}/frame/$id/__frame__", (string)$url);

		$got = $visitor->raw("/frame/$id/12");
		self::assertSame(200, $got['status'], $got['body']);
		self::assertSame('image/png', $got['type']);
		self::assertSame([640, 360], self::dimensions($got['body']));
		self::assertLessThan(1, $this->apart($got['body'], [12])[0]);

		self::assertSame(404, (new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', 'nosuchtoken'))->raw("/frame/$id/12")['status'], 'a wrong token');

		self::assertSame(200, $this->nc->ocs('PUT', "/links/{$link['id']}", ['canDownload' => false])['status']);
		self::assertNull($visitor->call('GET', "/api/context?versionId=$id")['data']['versions'][0]['frameUrl']);
		self::assertSame(404, $visitor->raw("/frame/$id/12")['status'], 'no Frame of a file the link does not hand out');
	}

	public function testItIsTurnedAndStretchedAsThePlayerShowsIt(): void {
		// Turned a quarter by its display matrix, as a phone records portrait
		$turned = $this->upload('portrait.mp4', '-display_rotation 90 -f lavfi -i testsrc=size=640x360:rate=25:duration=1 -c:v libx264 -pix_fmt yuv420p -f mp4');
		$url = (string)$this->version($this->nc, $turned)['frameUrl'];
		self::assertSame([360, 640], self::dimensions($this->nc->request('GET', str_replace('__frame__', '3', $url))['body']));

		// Pixels twice as wide as high, as anamorphic footage has them
		$wide = $this->upload('anamorphic.mp4', '-f lavfi -i testsrc=size=320x360:rate=25:duration=1 -vf setsar=2 -c:v libx264 -pix_fmt yuv420p -f mp4');
		$url = (string)$this->version($this->nc, $wide)['frameUrl'];
		self::assertSame([640, 360], self::dimensions($this->nc->request('GET', str_replace('__frame__', '3', $url))['body']));
	}

	public function testMpegTsWithKeyframesFarApartGivesTheFrameAskedFor(): void {
		// Keyframes 10 s apart: a jump by keyframe into MPEG-TS or MPEG-PS lands on the next one
		foreach ([
			'broadcast.mts' => '-c:v libx264 -pix_fmt yuv420p -g 250 -f mpegts',
			'dvd.mpg' => '-c:v mpeg2video -g 250 -q:v 2 -f mpeg',
		] as $name => $codec) {
			$id = $this->upload($name, "-f lavfi -i testsrc=size=320x180:rate=25:duration=12 $codec");
			$url = (string)$this->version($this->nc, $id)['frameUrl'];
			foreach ([0, 60, 100, 200, 260] as $frame) {
				$got = $this->nc->request('GET', str_replace('__frame__', (string)$frame, $url));
				self::assertSame(200, $got['status'], "$name, Frame $frame");
				[$before, $at, $after] = $this->apart($got['body'], [max(0, $frame - 1), $frame, $frame + 1]);
				self::assertLessThan(min($frame === 0 ? INF : $before, $after), $at, "$name, Frame $frame and not one beside it");
			}
		}

		// A single keyframe at 29.97 fps: a jump finds nothing to land on
		$id = $this->upload('single.mts', '-f lavfi -i testsrc=size=320x180:rate=30000/1001:duration=6 -c:v libx264 -pix_fmt yuv420p -g 1000 -f mpegts');
		$got = $this->nc->request('GET', str_replace('__frame__', '150', (string)$this->version($this->nc, $id)['frameUrl']));
		self::assertSame(200, $got['status']);
		self::assertLessThan(1, $this->apart($got['body'], [150])[0]);
	}

	/** @return array{string, NextcloudClient} a new account */
	private function member(): array {
		$user = 'deliver-member-' . bin2hex(random_bytes(4));
		$password = 'Member-' . bin2hex(random_bytes(8));
		$this->nc->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $user, 'password' => $password]);
		$this->users[] = $user;
		return [$user, $this->nc->withUser($user, $password)];
	}

	private function share(string $with, bool $download): void {
		$shared = $this->nc->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', [
			'path' => "/{$this->root}", 'shareType' => 0, 'shareWith' => $with, 'permissions' => 1,
			'attributes' => json_encode([['scope' => 'permissions', 'key' => 'download', 'value' => $download]]),
		]);
		self::assertSame(200, $shared['status'], json_encode($shared['data']));
	}
}
