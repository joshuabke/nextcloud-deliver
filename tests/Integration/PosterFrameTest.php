<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\TestCase;

/**
 * The Poster Frame of a video Version (#391): the picture of a Frame a
 * Member with Manage took in the browser, kept in app data, shown wherever
 * the Version's card is, to Members and on Review Links, kept through making
 * the derived media again, and gone with a reset, a rewrite of the file or
 * the Version.
 */
class PosterFrameTest extends TestCase {
	private const PASSWORD = 'Poster-pass-123!';
	/** A PNG of one red pixel */
	private const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
	/** A GIF of one pixel: a picture, but not one the browser sends */
	private const GIF = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

	private string $url;
	private NextcloudClient $nc;
	private string $root;
	private int $projectId;
	private int $versionId;
	/** @var list<string> */
	private array $users = [];

	protected function setUp(): void {
		$this->url = getenv('DELIVER_TEST_URL') ?: 'http://localhost';
		$this->nc = new NextcloudClient($this->url, getenv('DELIVER_TEST_USER') ?: 'admin', getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123');
		$this->root = 'deliver-test-' . bin2hex(random_bytes(4));
		$this->nc->mkdir($this->root);
		$created = $this->nc->ocs('POST', '/projects', ['folderId' => $this->nc->fileId($this->root)]);
		self::assertSame(201, $created['status'], json_encode($created['data']));
		$this->projectId = $created['data']['id'];
		$this->nc->put("{$this->root}/cut.mp4", 'not really a video');
		$this->versionId = $this->newest()['id'];
	}

	protected function tearDown(): void {
		foreach ($this->users as $user) {
			$this->nc->ocsForm('DELETE', "/ocs/v2.php/cloud/users/$user");
		}
		$this->nc->deleteProject($this->projectId);
		$this->nc->delete($this->root);
		$this->nc->emptyTrash();
	}

	/** @return string a JPEG as a browser's canvas writes it */
	private static function jpeg(int $width = 96, int $height = 54): string {
		$image = imagecreatetruecolor($width, $height);
		imagefill($image, 0, 0, (int)imagecolorallocate($image, 200, 40, 40));
		ob_start();
		imagejpeg($image, null, 85);
		return (string)ob_get_clean();
	}

	/** @return array<string, mixed> the newest Version as the Project's card has it */
	private function newest(string $name = 'cut.mp4'): array {
		foreach ($this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'] as $asset) {
			if ($asset['versions'][0]['name'] === $name) {
				return $asset['versions'][0];
			}
		}
		self::fail("no Asset $name");
	}

	/** @return array{status: int, data: mixed} */
	private function give(string $picture, mixed $frame = 12, ?NextcloudClient $as = null, ?int $versionId = null, string $name = 'poster.jpg'): array {
		return ($as ?? $this->nc)->upload('/versions/' . ($versionId ?? $this->versionId) . '/poster', $name, $picture, $frame === null ? [] : ['frame' => (string)$frame]);
	}

	/** @return ?array{frame: int, url: string} the Poster Frame as the Review view has it */
	private function poster(): ?array {
		$shown = $this->nc->ocs('GET', "/versions/{$this->versionId}");
		self::assertSame(200, $shown['status'], json_encode($shown['data']));
		return $shown['data']['versions'][0]['poster'];
	}

	public function testAManagerSetsTheFrameThatStandsForTheVersionAndResetsIt(): void {
		self::assertNull($this->poster(), 'none until someone picks one');
		self::assertNull($this->newest()['posterUrl']);
		$picture = self::jpeg();
		$set = $this->give($picture);
		self::assertSame(200, $set['status'], json_encode($set['data']));
		self::assertSame(12, $set['data']['poster']['frame']);
		self::assertMatchesRegularExpression('#/apps/deliver/versions/' . $this->versionId . '/media/poster\?v=\d+$#', $set['data']['poster']['url'], 'its time in the URL, so a new one loads at once');
		self::assertSame($set['data']['poster'], $this->poster());
		self::assertSame($set['data']['poster']['url'], $this->newest()['posterUrl'], 'the card shows it');

		$served = $this->nc->request('GET', $set['data']['poster']['url']);
		self::assertSame([200, 'image/jpeg', $picture], [$served['status'], $served['headers']['content-type'], $served['body']]);

		// A new one replaces it, under a new URL even within the same second
		$again = $this->give(base64_decode(self::PNG), 30, name: 'poster.jpg');
		self::assertSame(200, $again['status'], json_encode($again['data']));
		self::assertSame(30, $again['data']['poster']['frame']);
		self::assertNotSame($set['data']['poster']['url'], $again['data']['poster']['url']);
		$served = $this->nc->request('GET', $again['data']['poster']['url']);
		self::assertSame([200, 'image/png'], [$served['status'], $served['headers']['content-type']], 'served as the picture it is, whatever its name');

		$reset = $this->nc->ocs('DELETE', "/versions/{$this->versionId}/poster");
		self::assertSame(200, $reset['status'], json_encode($reset['data']));
		self::assertNull($reset['data']['poster']);
		self::assertNull($this->newest()['posterUrl'], 'Nextcloud\'s preview stands for it again');
		self::assertSame(404, $this->nc->request('GET', $again['data']['poster']['url'])['status']);
		self::assertSame(200, $this->nc->ocs('DELETE', "/versions/{$this->versionId}/poster")['status'], 'none there is fine');
	}

	public function testAReviewerSeesThePosterFrameThroughTheLink(): void {
		$picture = self::jpeg();
		self::assertSame(200, $this->give($picture)['status']);
		$link = $this->nc->ocs('POST', "/projects/{$this->projectId}/links")['data'];
		self::assertSame(200, $this->nc->ocs('PUT', "/links/{$link['id']}", ['canDownload' => false])['status']);
		$reviewer = new PublicClient($this->url, $link['token']);
		$assets = $reviewer->call('GET', '/api/assets');
		self::assertSame(200, $assets['status'], json_encode($assets['data']));
		$url = (string)$assets['data'][0]['posterUrl'];
		self::assertMatchesRegularExpression('#/apps/deliver/s/' . $link['token'] . '/media/' . $this->versionId . '/poster\?v=\d+$#', $url, 'through the link itself, also without downloads');
		$context = $reviewer->call('GET', "/api/context?versionId={$this->versionId}");
		self::assertSame($url, $context['data']['versions'][0]['poster']['url']);
		$served = $reviewer->raw("/media/{$this->versionId}/poster");
		self::assertSame([200, 'image/jpeg', $picture], [$served['status'], $served['type'], $served['body']]);

		self::assertSame(200, $this->nc->ocs('DELETE', "/versions/{$this->versionId}/poster")['status']);
		self::assertNull($reviewer->call('GET', '/api/assets')['data'][0]['posterUrl']);
		self::assertSame(404, $reviewer->raw("/media/{$this->versionId}/poster")['status']);
	}

	public function testOnlyManageSetsItWhileEveryoneWhoSeesTheVersionSeesIt(): void {
		self::assertSame(200, $this->give(self::jpeg())['status']);
		$url = (string)$this->poster()['url'];
		$user = 'deliver-poster-' . bin2hex(random_bytes(3));
		$stranger = $user . '-x';
		foreach ([$user, $stranger] as $uid) {
			$this->nc->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $uid, 'password' => self::PASSWORD]);
			$this->users[] = $uid;
		}
		$share = $this->nc->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', ['path' => '/' . $this->root, 'shareType' => 0, 'shareWith' => $user, 'permissions' => 1]);
		self::assertSame(200, $share['status'], json_encode($share['data']));
		$member = $this->nc->withUser($user, self::PASSWORD);
		self::assertSame(403, $this->give(self::jpeg(), 3, $member)['status'], 'Comment sets none');
		self::assertSame(403, $member->ocs('DELETE', "/versions/{$this->versionId}/poster")['status']);
		self::assertSame(12, $this->poster()['frame'], 'it stays');
		self::assertSame(200, $member->request('GET', $url)['status'], 'a Member sees it');
		self::assertSame(404, $this->nc->withUser($stranger, self::PASSWORD)->request('GET', $url)['status'], 'nobody else');
		self::assertSame(404, $this->give(self::jpeg(), 3, $this->nc->withUser($stranger, self::PASSWORD))['status']);
	}

	public function testWhatIsNoPictureOfAFrameIsRefused(): void {
		foreach ([
			'a GIF' => [base64_decode(self::GIF), 12],
			'no picture' => ['not really a picture', 12],
			'above 1 MB' => [self::jpeg() . str_repeat("\0", 1024 * 1024), 12],
			'above 4096 pixels a side' => [self::jpeg(4097, 2), 12],
			'a Frame before the first' => [self::jpeg(), -1],
			'no Frame' => [self::jpeg(), null],
			'an empty Frame' => [self::jpeg(), ''],
			'a Frame of letters' => [self::jpeg(), 'abc'],
			'half a Frame' => [self::jpeg(), '1.5'],
		] as $why => [$picture, $frame]) {
			self::assertSame(400, $this->give($picture, $frame)['status'], $why);
		}
		self::assertSame(400, $this->nc->ocs('POST', "/versions/{$this->versionId}/poster", ['frame' => 3])['status'], 'no picture arrived');
		self::assertNull($this->poster(), 'nothing refused is kept');

		$this->nc->put("{$this->root}/song.mp3", 'not really audio');
		self::assertSame(400, $this->give(self::jpeg(), 0, versionId: $this->newest('song.mp3')['id'])['status'], 'only a video has one');
	}

	public function testAnArchivedProjectKeepsItsPosterFrameAsItIs(): void {
		self::assertSame(200, $this->give(self::jpeg())['status']);
		$url = (string)$this->poster()['url'];
		self::assertSame(200, $this->nc->ocs('POST', "/projects/{$this->projectId}/archive", ['trashFiles' => false])['status']);
		try {
			self::assertSame(403, $this->give(self::jpeg(), 3)['status'], 'an Archived Project is only read');
			self::assertSame(403, $this->nc->ocs('DELETE', "/versions/{$this->versionId}/poster")['status']);
			self::assertSame([12, $url], [$this->poster()['frame'], $this->poster()['url']]);
			self::assertSame(200, $this->nc->request('GET', $url)['status'], 'and still shows it');
		} finally {
			self::assertSame(200, $this->nc->ocs('DELETE', "/projects/{$this->projectId}/archive")['status']);
		}
	}

	public function testItOutlivesTheDerivedMediaButNotARewriteOfTheFile(): void {
		self::assertSame(200, $this->give(self::jpeg())['status']);
		self::assertSame(200, $this->nc->ocs('POST', "/versions/{$this->versionId}/regenerate")['status']);
		$url = (string)$this->poster()['url'];
		self::assertSame(200, $this->nc->request('GET', $url)['status'], 'making the derived media again keeps it');

		$this->nc->put("{$this->root}/cut.mp4", 'another cut, written again');
		self::assertNull($this->poster(), 'it showed what was there');
		self::assertSame(404, $this->nc->request('GET', $url)['status']);
	}

	public function testItGoesWithTheVersion(): void {
		self::assertSame(200, $this->give(self::jpeg())['status']);
		$assetId = $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['id'];
		self::assertSame(200, $this->nc->ocs('DELETE', "/assets/$assetId")['status']);
		exec('php -r ' . escapeshellarg('require "/var/www/html/lib/base.php"; try { \OCP\Server::get(\OCP\Files\AppData\IAppDataFactory::class)->get("deliver")->getFolder("poster-' . $this->versionId . '"); echo "kept"; } catch (\OCP\Files\NotFoundException) { echo "gone"; }') . ' 2>&1', $output);
		self::assertSame('gone', end($output));
	}
}
