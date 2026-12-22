<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\TestCase;

/** A Project's branding of its Review Links: logo, accent colour, light or dark, background (story 199) */
class BrandingTest extends TestCase {
	private const USER = 'deliver-brand';
	private const MATE = 'deliver-brand-mate';
	private const STRANGER = 'deliver-brand-stranger';
	private const PASSWORD = 'deliver-brand-4711';
	/** A PNG of one red pixel */
	private const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
	/** A GIF of one pixel: a picture, but not one a logo is */
	private const GIF = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

	private string $url;
	private NextcloudClient $admin;
	private NextcloudClient $nc;
	private NextcloudClient $mate;
	private NextcloudClient $stranger;
	private string $root;
	private int $projectId;
	/** What a Project without branding has */
	private const PLAIN = ['accent' => null, 'theme' => 'dark', 'background' => [], 'tint' => 60, 'grain' => 0, 'logo' => null];
	/** @var list<int> */
	private array $more = [];

	protected function setUp(): void {
		$this->url = getenv('DELIVER_TEST_URL') ?: 'http://localhost';
		$this->admin = new NextcloudClient($this->url, getenv('DELIVER_TEST_USER') ?: 'admin', getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123');
		foreach ([self::USER, self::MATE, self::STRANGER] as $uid) {
			$this->admin->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $uid, 'password' => self::PASSWORD]);
		}
		$this->nc = $this->admin->withUser(self::USER, self::PASSWORD);
		$this->mate = $this->admin->withUser(self::MATE, self::PASSWORD);
		$this->stranger = $this->admin->withUser(self::STRANGER, self::PASSWORD);
		$this->root = 'brand-' . bin2hex(random_bytes(4));
		$this->projectId = $this->project($this->root);
	}

	protected function tearDown(): void {
		foreach ([$this->projectId, ...$this->more] as $id) {
			$this->nc->deleteProject($id);
		}
		foreach ([self::USER, self::MATE, self::STRANGER] as $uid) {
			$this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/$uid");
		}
	}

	/** A Folder Project with one Asset in it */
	private function project(string $folder): int {
		$this->nc->mkdir($folder);
		$this->nc->put("$folder/cut.mp4", 'not really a video');
		$created = $this->nc->ocs('POST', '/projects', ['folderId' => $this->nc->fileId($folder)]);
		self::assertSame(201, $created['status'], json_encode($created['data']));
		return $created['data']['id'];
	}

	/** @return array<string, mixed> */
	private function branding(?NextcloudClient $as = null, ?int $id = null): array {
		return ($as ?? $this->nc)->ocs('GET', '/projects/' . ($id ?? $this->projectId))['data']['branding'];
	}

	/** @return array<string, mixed> what the review page of a link is given */
	private static function pageBranding(PublicClient $visitor): array {
		$page = $visitor->raw('');
		self::assertSame(200, $page['status']);
		self::assertSame(1, preg_match('/id="initial-state-deliver-branding" value="([^"]+)"/', $page['body'], $m), 'the page carries the branding');
		return json_decode(base64_decode($m[1]), true, flags: JSON_THROW_ON_ERROR);
	}

	public function testAManagerBrandsTheReviewLinksOfTheProject(): void {
		self::assertSame(self::PLAIN, $this->branding(), 'dark with Nextcloud\'s colour and no logo, as before');
		$link = $this->nc->ocs('POST', "/projects/{$this->projectId}/links")['data'];
		$visitor = new PublicClient($this->url, $link['token']);
		self::assertSame(self::PLAIN, self::pageBranding($visitor));

		$set = $this->nc->ocs('PUT', "/projects/{$this->projectId}", ['accent' => '#FF6600', 'theme' => 'light']);
		self::assertSame([200, '#ff6600', 'light'], [$set['status'], $set['data']['branding']['accent'], $set['data']['branding']['theme']]);
		$uploaded = $this->nc->upload("/projects/{$this->projectId}/logo", 'logo.png', base64_decode(self::PNG));
		self::assertSame(200, $uploaded['status'], json_encode($uploaded['data']));
		$logo = $this->branding()['logo'];
		self::assertNotNull($logo);
		$served = $this->nc->request('GET', $logo);
		self::assertSame([200, 'image/png', base64_decode(self::PNG)], [$served['status'], $served['headers']['content-type'], $served['body']], 'its Members see it in the settings');
		self::assertSame('nosniff', $served['headers']['x-content-type-options']);

		$page = self::pageBranding($visitor);
		self::assertSame(['#ff6600', 'light'], [$page['accent'], $page['theme']], 'every Review Link of the Project wears it');
		self::assertMatchesRegularExpression('#/apps/deliver/s/' . $link['token'] . '/logo\?v=\d+$#', (string)$page['logo'], 'its logo through the link itself');
		$public = $visitor->raw('/logo');
		self::assertSame([200, 'image/png', base64_decode(self::PNG)], [$public['status'], $public['type'], $public['body']]);

		$again = $this->nc->ocs('PUT', "/projects/{$this->projectId}", ['accent' => '', 'theme' => 'dark']);
		self::assertSame([null, 'dark'], [$again['data']['branding']['accent'], $again['data']['branding']['theme']], 'back to Nextcloud\'s colour and dark');
		self::assertSame(200, $this->nc->ocs('DELETE', "/projects/{$this->projectId}/logo")['status']);
		self::assertNull($this->branding()['logo']);
		self::assertSame(404, $visitor->raw('/logo')['status'], 'a removed logo is gone from the link');
		self::assertSame(404, $this->nc->request('GET', $logo)['status']);
	}

	public function testALogoIsAPictureThatCarriesNoScript(): void {
		$svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>';
		foreach ([
			'logo.svg' => $svg,
			'logo.gif' => base64_decode(self::GIF),
			'logo.png' => 'not really a picture',
			'big.png' => base64_decode(self::PNG) . str_repeat("\0", 1024 * 1024),
		] as $name => $content) {
			self::assertSame(400, $this->nc->upload("/projects/{$this->projectId}/logo", $name, $content)['status'], $name);
		}
		self::assertNull($this->branding()['logo'], 'nothing refused is kept');
		foreach ([['accent' => 'red'], ['accent' => '#ff660'], ['accent' => "#ff0000\n"], ['theme' => 'blue']] as $wrong) {
			self::assertSame(400, $this->nc->ocs('PUT', "/projects/{$this->projectId}", $wrong)['status'], json_encode($wrong));
		}
		self::assertSame(self::PLAIN, $this->branding());
	}

	public function testABackgroundOfUpToThreeColoursTintsEveryReviewLinkOfTheProject(): void {
		$link = $this->nc->ocs('POST', "/projects/{$this->projectId}/links")['data'];
		$visitor = new PublicClient($this->url, $link['token']);
		$set = $this->nc->ocs('PUT', "/projects/{$this->projectId}", ['background' => ['#4A2F6B', '#1f4f6e', '#6b3a2a'], 'tint' => 35, 'grain' => 40]);
		self::assertSame(200, $set['status'], json_encode($set['data']));
		$look = ['background' => ['#4a2f6b', '#1f4f6e', '#6b3a2a'], 'tint' => 35, 'grain' => 40];
		self::assertSame($look, array_intersect_key($this->branding(), $look));
		self::assertSame($look, array_intersect_key(self::pageBranding($visitor), $look), 'the link wears it');

		$fewer = $this->nc->ocs('PUT', "/projects/{$this->projectId}", ['background' => ['#ffd6e0']])['data']['branding'];
		self::assertSame([['#ffd6e0'], 35, 40], [$fewer['background'], $fewer['tint'], $fewer['grain']], 'what is not given stays');
		$none = $this->nc->ocs('PUT', "/projects/{$this->projectId}", ['background' => [], 'grain' => 0])['data']['branding'];
		self::assertSame([[], 0], [$none['background'], $none['grain']], 'back to the page\'s own');
	}

	public function testABackgroundTakesColoursAndNumbersOnly(): void {
		$this->nc->ocs('PUT', "/projects/{$this->projectId}", ['background' => ['#112233'], 'tint' => 50, 'grain' => 10]);
		foreach ([
			['background' => '#ff0000'],
			['background' => ['#ff0000', '#00ff00', '#0000ff', '#ffffff']],
			['background' => ['red']],
			['background' => ['#ff0000;background:url(x)']],
			['background' => ["#ff0000\n"]],
			['background' => [['#ff0000']]],
			['background' => ['a' => '#ff0000']],
			['background' => ['#00ff00'], 'tint' => 101],
			['background' => ['#00ff00'], 'grain' => -1],
			['accent' => '#00ff00', 'background' => ['#00ff0']],
		] as $wrong) {
			self::assertSame(400, $this->nc->ocs('PUT', "/projects/{$this->projectId}", $wrong)['status'], json_encode($wrong));
		}
		self::assertSame(
			['accent' => null, 'background' => ['#112233'], 'tint' => 50, 'grain' => 10],
			array_intersect_key($this->branding(), ['accent' => 0, 'background' => 0, 'tint' => 0, 'grain' => 0]),
			'nothing of a refused change is kept',
		);
	}

	public function testOnlyAMemberWithManageBrandsTheProject(): void {
		$this->nc->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', ['path' => '/' . $this->root, 'shareType' => 0, 'shareWith' => self::MATE, 'permissions' => 1]);
		self::assertSame(403, $this->mate->ocs('PUT', "/projects/{$this->projectId}", ['accent' => '#00ff00'])['status'], 'Comment changes no setting');
		self::assertSame(403, $this->mate->ocs('PUT', "/projects/{$this->projectId}", ['background' => ['#00ff00'], 'tint' => 80])['status']);
		self::assertSame([], $this->branding()['background']);
		self::assertSame(403, $this->mate->upload("/projects/{$this->projectId}/logo", 'logo.png', base64_decode(self::PNG))['status']);
		self::assertSame(200, $this->nc->upload("/projects/{$this->projectId}/logo", 'logo.png', base64_decode(self::PNG))['status']);
		self::assertSame(403, $this->mate->ocs('DELETE', "/projects/{$this->projectId}/logo")['status']);
		$logo = (string)$this->branding()['logo'];
		self::assertSame(200, $this->mate->request('GET', $logo)['status'], 'a Member sees it');
		self::assertSame(404, $this->stranger->request('GET', $logo)['status'], 'nobody else');
	}

	public function testALinkShowsTheLogoOfItsOwnProjectOnly(): void {
		$other = $this->project($this->root . '-other');
		$this->more[] = $other;
		self::assertSame(200, $this->nc->upload("/projects/$other/logo", 'logo.png', base64_decode(self::PNG))['status']);
		$link = $this->nc->ocs('POST', "/projects/{$this->projectId}/links")['data'];
		$visitor = new PublicClient($this->url, $link['token']);
		self::assertSame(404, $visitor->raw('/logo')['status'], 'its own Project has none, and no other one leaks through it');

		$otherLink = $this->nc->ocs('POST', "/projects/$other/links")['data'];
		$otherVisitor = new PublicClient($this->url, $otherLink['token']);
		self::assertSame(200, $otherVisitor->raw('/logo')['status']);
		self::assertSame(200, $this->nc->ocs('PUT', "/links/{$otherLink['id']}", ['review' => false])['status']);
		self::assertSame(404, $otherVisitor->raw('/logo')['status'], 'a paused link shows nothing');
	}
}
