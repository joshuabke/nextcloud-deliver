<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\TestCase;

/**
 * Review Links (ADR 0010): a review link of Deliver's own for a whole
 * Project or the Assets a Member picks, on the review page and API under
 * /s/{token}, with password, expiry, pause, rights and activity of its own.
 */
class ReviewLinkTest extends TestCase {
	private NextcloudClient $nc;
	private string $root;
	private int $projectId;

	protected function setUp(): void {
		$this->nc = new NextcloudClient(
			getenv('DELIVER_TEST_URL') ?: 'http://localhost',
			getenv('DELIVER_TEST_USER') ?: 'admin',
			getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123',
		);
		$this->root = 'deliver-test-' . bin2hex(random_bytes(4));
		$this->nc->mkdir($this->root);
		$this->nc->put("{$this->root}/cut.mp4", 'not really a video');
		$this->nc->put("{$this->root}/teaser.mp4", 'not really a video');
		$created = $this->nc->ocs('POST', '/projects', ['folderId' => $this->nc->fileId($this->root)]);
		self::assertSame(201, $created['status'], json_encode($created['data']));
		$this->projectId = $created['data']['id'];
	}

	protected function tearDown(): void {
		$this->nc->deleteProject($this->projectId);
		$this->nc->delete($this->root);
	}

	/** @return array<string, mixed> the new Review Link */
	private function link(): array {
		$created = $this->nc->ocs('POST', "/projects/{$this->projectId}/links");
		self::assertSame(201, $created['status'], json_encode($created['data']));
		return $created['data'];
	}

	/** @return array<string, mixed> the Review Link as changed */
	private function change(int $id, array $fields, int $status = 200): array {
		$changed = $this->nc->ocs('PUT', "/links/$id", $fields);
		self::assertSame($status, $changed['status'], json_encode($changed['data']));
		return $changed['data'];
	}

	private function visitor(array $link): PublicClient {
		return new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $link['token']);
	}

	/** The CSRF token a page hands its forms */
	private static function requestToken(string $page): string {
		self::assertSame(1, preg_match('/name="requesttoken" value="([^"]+)"/', $page, $match), 'the form carries a request token');
		return html_entity_decode($match[1]);
	}

	/** @return array<string, int> Asset name → newest Version id */
	private function assets(): array {
		$assets = $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'];
		return array_combine(array_column($assets, 'name'), array_map(static fn (array $asset) => $asset['versions'][0]['id'], $assets));
	}

	/**
	 * A Project by name with these files of a folder of their own, and a guest who may reshare the first and Share in it
	 *
	 * @param list<array{string, int}> $files name and the permissions the guest gets on it
	 * @return array{int, string, NextcloudClient, string} the Project, the guest's id, their client and the folder
	 */
	private function projectOfFilesFor(array $files, array $attributes = []): array {
		$uid = 'deliver-guest-' . bin2hex(random_bytes(4));
		$password = 'Deliver-' . bin2hex(random_bytes(8));
		$this->nc->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $uid, 'password' => $password]);
		$folder = 'deliver-test-' . bin2hex(random_bytes(4));
		$this->nc->mkdir($folder);
		$project = $this->nc->ocs('POST', '/projects', ['name' => 'Picked'])['data']['id'];
		foreach ($files as [$name, $permissions]) {
			$this->nc->put("$folder/$name.mp4", 'not really a video');
			self::assertSame(201, $this->nc->ocs('POST', '/assets', ['fileId' => $this->nc->fileId("$folder/$name.mp4"), 'projectId' => $project])['status']);
			$shared = $this->nc->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', [
				'path' => "/$folder/$name.mp4", 'shareType' => 0, 'shareWith' => $uid, 'permissions' => $permissions,
			] + ($permissions === 17 ? $attributes : []));
			self::assertSame(200, $shared['status'], json_encode($shared['data']));
		}
		// Files lets them reshare one file, so Share can be given; the owner gives it (ADR 0016)
		self::assertSame(200, $this->nc->ocs('PUT', "/projects/$project/members", ['type' => 'user', 'principal' => $uid, 'level' => 'comment', 'share' => true])['status']);
		return [$project, $uid, $this->nc->withUser($uid, $password), $folder];
	}

	public function testALinkShowsTheWholeProjectAsItGrows(): void {
		$link = $this->link();
		self::assertTrue($link['review'], 'a new link is live');
		self::assertNull($link['assetIds'], 'the whole Project unless Assets are picked');
		self::assertStringContainsString('/apps/deliver/s/' . $link['token'], $link['url']);

		$visitor = $this->visitor($link);
		self::assertSame(200, $visitor->raw('')['status']);
		self::assertCount(2, $visitor->call('GET', '/api/assets')['data']);

		$this->nc->put("{$this->root}/trailer.mp4", 'not really a video');
		$this->nc->ocs('GET', "/projects/{$this->projectId}");
		self::assertCount(3, $visitor->call('GET', '/api/assets')['data'], 'a new Asset of the Project shows up by itself');

		$listed = $this->nc->ocs('GET', "/projects/{$this->projectId}/links")['data'];
		self::assertSame([$link['id']], array_column($listed['links'], 'id'), 'the navigation lists it');
	}

	public function testPickedAssetsLimitTheLink(): void {
		$link = $this->link();
		$assets = $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'];
		$cut = array_column($assets, null, 'name')['cut'];
		$teaser = array_column($assets, null, 'name')['teaser'];
		$picked = $this->change($link['id'], ['assetIds' => [$cut['id']]]);
		self::assertSame([[$cut['id']], 'cut'], [$picked['assetIds'], $picked['assetName']], 'its one Asset names it, wherever it is listed');

		$visitor = $this->visitor($link);
		self::assertSame([$cut['id']], array_column($visitor->call('GET', '/api/assets')['data'], 'assetId'));
		self::assertSame(404, $visitor->call('GET', '/api/context?versionId=' . $teaser['versions'][0]['id'])['status'], 'what is not picked stays closed');

		self::assertNull($this->change($link['id'], ['assetIds' => null])['assetIds']);
		self::assertCount(2, $visitor->call('GET', '/api/assets')['data'], 'back to the whole Project');

		$this->change($link['id'], ['assetIds' => [$cut['id']]]);
		$this->change($link['id'], ['assetIds' => []], 400);
		self::assertSame([$cut['id']], array_column($visitor->call('GET', '/api/assets')['data'], 'assetId'), 'an empty selection changes nothing: only null is the whole Project');
		self::assertSame(400, $this->nc->ocs('POST', "/projects/{$this->projectId}/links", ['assetIds' => []])['status'], 'nor does a new link take one');
		self::assertSame(400, $this->nc->ocs('POST', "/projects/{$this->projectId}/invitations", ['name' => 'Kim', 'assetIds' => []])['status'], 'nor an invitation');
		self::assertCount(1, $this->nc->ocs('GET', "/projects/{$this->projectId}/links")['data']['links'], 'and neither leaves a link behind');
		self::assertNull($this->change($link['id'], ['assetIds' => [$cut['id'], $teaser['id']]])['assetName'], 'several are counted');
	}

	public function testPasswordExpiryAndPause(): void {
		$link = $this->link();
		$visitor = $this->visitor($link);
		$versionId = $this->assets()['cut'];

		$password = 'Review-' . bin2hex(random_bytes(6));
		$protected = $this->change($link['id'], ['password' => $password, 'expireDate' => '2099-12-31']);
		self::assertSame([true, '2099-12-31'], [$protected['hasPassword'], $protected['expireDate']]);
		self::assertSame(303, $visitor->raw('')['status'], 'core asks for the password');
		self::assertSame(404, $visitor->call('GET', "/api/context?versionId=$versionId")['status'], 'the API answers nothing until the password is given');

		// The form core asks on, which a Review Link brings itself: core's own needs a Files share
		$form = $visitor->raw('/authenticate/showshare');
		self::assertSame(200, $form['status'], 'the password form opens');
		self::assertStringContainsString('name="password"', $form['body']);
		$wrong = $visitor->form('/authenticate/showshare', ['password' => 'not-the-password', 'requesttoken' => self::requestToken($form['body'])]);
		self::assertSame(200, $wrong['status'], 'a wrong password shows the form again');
		self::assertStringContainsString('role="alert"', $wrong['body']);
		self::assertSame(404, $visitor->call('GET', "/api/context?versionId=$versionId")['status'], 'and opens nothing');
		self::assertSame(404, $visitor->raw("/media/$versionId/original")['status'], 'the file itself neither');
		$given = $visitor->form('/authenticate/showshare', ['password' => $password, 'requesttoken' => self::requestToken($wrong['body'])]);
		self::assertSame(303, $given['status'], 'the right password leads on to the review page');
		self::assertSame(200, $visitor->call('GET', "/api/context?versionId=$versionId")['status'], 'and opens the API to this browser');
		self::assertSame([200, 'not really a video'], array_values(array_slice($visitor->raw("/media/$versionId/original"), 0, 2)), 'and the file');
		self::assertSame(404, $visitor->otherDevice()->call('GET', "/api/context?versionId=$versionId")['status'], 'but not to another one');

		$this->change($link['id'], ['password' => '', 'expireDate' => '']);
		self::assertSame(200, $visitor->raw('')['status']);
		self::assertSame(303, $visitor->otherDevice()->raw('/authenticate/showshare')['status'], 'without a password there is none to ask for');
		$this->change($link['id'], ['expireDate' => '2001-01-01'], 400);

		self::assertFalse($this->change($link['id'], ['review' => false])['review']);
		self::assertSame(404, $visitor->raw('')['status'], 'a paused link shows nothing');
		$this->change($link['id'], ['review' => true]);
		self::assertSame(200, $visitor->raw('')['status'], 'and comes back as it was');

		self::assertSame(200, $this->nc->ocs('DELETE', "/links/{$link['id']}")['status']);
		self::assertSame(404, $visitor->raw('')['status']);
	}

	public function testThePasswordOfOneLinkOpensNoOther(): void {
		$versionId = $this->assets()['cut'];
		$first = $this->link();
		$second = $this->link();
		$passwords = [];
		foreach ([$first, $second] as $link) {
			$passwords[$link['token']] = 'Review-' . bin2hex(random_bytes(6));
			$this->change($link['id'], ['password' => $passwords[$link['token']]]);
		}
		$browser = $this->visitor($first);
		$enter = static function (PublicClient $on, string $password): int {
			$form = $on->raw('/authenticate/showshare');
			return $on->form('/authenticate/showshare', ['password' => $password, 'requesttoken' => self::requestToken($form['body'])])['status'];
		};
		$media = "/media/$versionId/original";

		self::assertSame(303, $enter($browser, $passwords[$first['token']]));
		self::assertSame(200, $browser->raw($media)['status']);

		$other = $browser->through($second['token']);
		self::assertSame(303, $other->raw('')['status'], 'the second link asks for its own password');
		self::assertSame(404, $other->raw($media)['status']);
		self::assertSame(200, $enter($other, $passwords[$first['token']]), 'which the first one is not');
		self::assertSame(404, $other->raw($media)['status']);
		self::assertSame(303, $enter($other, $passwords[$second['token']]));
		self::assertSame(200, $other->raw($media)['status']);
		self::assertSame(200, $browser->raw($media)['status'], 'and the first link stays open');
	}

	/** Core remembers one page per session to lead on to, whichever link asked for a password last */
	public function testThePasswordLeadsToItsOwnLinkWhateverWasOpenedMeanwhile(): void {
		$versionId = $this->assets()['cut'];
		$link = $this->link();
		$other = $this->link();
		$password = 'Review-' . bin2hex(random_bytes(6));
		$this->change($link['id'], ['password' => $password]);
		$this->change($other['id'], ['password' => 'Review-' . bin2hex(random_bytes(6))]);
		$browser = $this->visitor($link);
		$fields = ['password' => $password, 'requesttoken' => self::requestToken($browser->raw('/authenticate/showshare')['body'])];

		foreach (['asked for it', 'open already'] as $state) {
			self::assertSame(303, $browser->through($other['token'])->raw("/versions/$versionId?r=someone")['status']);
			$given = $browser->form('/authenticate/showshare', $fields);
			self::assertSame(303, $given['status'], $state);
			self::assertStringEndsWith('/apps/deliver/s/' . $link['token'], $given['location'], $state);
			self::assertSame(200, $browser->raw("/media/$versionId/original")['status'], $state);
		}

		// Its own page is still where the password leads, with what came along
		$fresh = $browser->otherDevice();
		self::assertSame(303, $fresh->raw("/versions/$versionId?r=someone")['status']);
		$given = $fresh->form('/authenticate/showshare', ['requesttoken' => self::requestToken($fresh->raw('/authenticate/showshare')['body'])] + $fields);
		self::assertStringEndsWith("/apps/deliver/s/{$link['token']}/versions/$versionId?r=someone", $given['location']);
	}

	public function testOnlyTheNewestVersionAndTheDescription(): void {
		$this->nc->put("{$this->root}/cut_v2.mp4", 'the second cut');
		$stack = array_column($this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'], 'versions', 'name')['cut'];
		self::assertCount(2, $stack, 'the new file stacks on the old one');
		$link = $this->link();
		$visitor = $this->visitor($link);
		self::assertCount(2, $visitor->call('GET', "/api/context?versionId={$stack[0]['id']}")['data']['versions']);

		$changed = $this->change($link['id'], ['latestOnly' => true, 'description' => 'Rough cut for Acme', 'canDownload' => false]);
		self::assertSame([true, 'Rough cut for Acme', false], [$changed['latestOnly'], $changed['description'], $changed['canDownload']]);
		$context = $visitor->call('GET', "/api/context?versionId={$stack[0]['id']}")['data'];
		self::assertSame([$stack[0]['id']], array_column($context['versions'], 'id'), 'only the newest Version');
		self::assertSame('Rough cut for Acme', $context['description']);
		self::assertFalse($context['flags']['canDownload']);
		self::assertSame(404, $visitor->call('GET', "/api/context?versionId={$stack[1]['id']}")['status'], 'the older one stays closed');
	}

	public function testAStillTellsItsTypeSoTheLinkShowsItAsAPicture(): void {
		$this->nc->put("{$this->root}/board.png", base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='));
		$assets = $this->assets();
		$visitor = $this->visitor($this->link());
		$type = static fn (int $id) => $visitor->call('GET', "/api/context?versionId=$id")['data']['versions'][0]['mimeType'];
		self::assertSame('image/png', $type($assets['board']));
		self::assertSame('video/mp4', $type($assets['cut']));
	}

	public function testReviewersAndActivityFollowTheToken(): void {
		$link = $this->link();
		$versionId = $this->assets()['cut'];
		$invited = $this->nc->ocs('POST', "/links/{$link['id']}/reviewers", ['name' => 'Kim']);
		self::assertSame(201, $invited['status'], json_encode($invited['data']));
		self::assertStringContainsString($link['token'] . '?r=', $invited['data']['link']);

		$kim = $this->visitor($link);
		self::assertSame(200, $kim->raw('?r=' . $invited['data']['key'])['status']);
		$context = $kim->call('GET', "/api/context?versionId=$versionId");
		self::assertSame(['reviewer', 'Kim'], [$context['data']['me']['type'], $context['data']['me']['name']]);

		$shares = $this->nc->ocs('GET', "/projects/{$this->projectId}/links")['data'];
		self::assertSame(['Kim'], array_column($shares['reviewers'], 'name'), 'the Project lists who came by its link');
		self::assertSame([$invited['data']['id']], array_column($shares['links'], 'reviewerIds')[0]);

		$activity = $this->nc->ocs('GET', "/links/{$link['id']}/activity")['data'];
		self::assertSame(['viewed', 'opened'], array_column(array_slice($activity, 0, 2), 'kind'), 'newest first');
		self::assertSame(['Kim', $versionId], [$activity[0]['reviewer']['name'], $activity[0]['versionId']]);
		self::assertSame(200, $kim->call('GET', "/api/context?versionId=$versionId&again=true")['status']);
		self::assertSame($activity, $this->nc->ocs('GET', "/links/{$link['id']}/activity")['data'], 'the open page asking again is no view');
		self::assertSame(200, $this->visitor($link)->call('GET', "/api/context?versionId=$versionId&again=true")['status']);
		self::assertSame(count($activity) + 1, count($this->nc->ocs('GET', "/links/{$link['id']}/activity")['data']), 'but asking hides no first view');

		$this->change($link['id'], ['review' => false]);
		$paused = $this->nc->ocs('GET', "/projects/{$this->projectId}/links")['data'];
		self::assertSame(['Kim'], array_column($paused['reviewers'], 'name'), 'pausing the link keeps its Reviewers in reach');
		self::assertSame([[$link['token'], null]], array_map(static fn (array $each) => [$each['token'], $each['url']], $paused['reviewers'][0]['links']), 'but no Personal Link goes through a paused one; their rights on it stay in reach');
	}

	public function testAReviewerBelongsToTheProjectOfTheirLink(): void {
		$link = $this->link();
		$kim = $this->nc->ocs('POST', "/links/{$link['id']}/reviewers", ['name' => 'Kim', 'email' => 'kim@example.test'])['data'];
		$other = 'deliver-test-' . bin2hex(random_bytes(4));
		$this->nc->mkdir($other);
		$this->nc->put("$other/promo.mp4", 'not really a video');
		$otherId = $this->nc->ocs('POST', '/projects', ['folderId' => $this->nc->fileId($other)])['data']['id'];
		try {
			$otherLink = $this->nc->ocs('POST', "/projects/$otherId/links")['data'];
			self::assertSame([], $this->nc->ocs('GET', "/links/{$otherLink['id']}/reviewers")['data'], 'another Project lists none of them');

			$visitor = $this->visitor($otherLink);
			$visitor->raw('?r=' . $kim['key']);
			$versionId = $this->nc->ocs('GET', "/projects/$otherId")['data']['assets'][0]['versions'][0]['id'];
			self::assertSame('unnamed', $visitor->call('GET', "/api/context?versionId=$versionId")['data']['me']['type'], 'their Personal Link opens only their Project');

			$named = $visitor->call('POST', '/api/reviewer', ['name' => 'Kim', 'email' => 'kim@example.test']);
			self::assertSame(201, $named['status'], 'the same name and address make a new Reviewer there, not a mail of the old Personal Link');
			self::assertSame(['Kim'], array_column($this->nc->ocs('GET', "/links/{$link['id']}/reviewers")['data'], 'name'), 'and leave the first Project as it was');
		} finally {
			$this->nc->deleteProject($otherId);
			$this->nc->delete($other);
		}
	}

	public function testInvitingSomeoneMakesALinkOfTheirOwn(): void {
		$invited = $this->nc->ocs('POST', "/projects/{$this->projectId}/invitations", ['name' => 'Kim', 'email' => 'kim@example.test', 'canDownload' => false]);
		self::assertSame(201, $invited['status'], json_encode($invited['data']));
		['link' => $link, 'reviewer' => $kim] = $invited['data'];
		self::assertSame([null, false, true], [$link['assetIds'], $link['canDownload'], $link['canComment']], 'the whole Project, with the rights given and the rest as on a new link');
		self::assertStringContainsString($link['token'] . '?r=', $kim['link'], 'their Personal Link goes through it');
		self::assertFalse($kim['mailed']);

		$cutId = $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['id'];
		$lee = $this->nc->ocs('POST', "/projects/{$this->projectId}/invitations", ['name' => 'Lee', 'assetIds' => [$cutId]])['data'];
		self::assertSame([$cutId], $lee['link']['assetIds'], 'or only the Assets picked');

		$listed = $this->nc->ocs('GET', "/projects/{$this->projectId}/links")['data']['links'];
		self::assertSame([[$kim['id']], [$lee['reviewer']['id']]], array_column($listed, 'reviewerIds'), 'each on a link of their own');

		self::assertSame(409, $this->nc->ocs('POST', "/projects/{$this->projectId}/invitations", ['name' => 'kim'])['status'], 'a name taken in the review');
		self::assertCount(2, $this->nc->ocs('GET', "/projects/{$this->projectId}/links")['data']['links'], 'leaves no link behind');
		self::assertSame(400, $this->nc->ocs('POST', '/projects/0/invitations', ['name' => 'Mo'])['status'], 'No Project needs Assets picked');
	}

	public function testALinkShowsTheProjectsFoldersAndNeverTheMembersOwn(): void {
		$this->nc->mkdir("{$this->root}/B-Roll");
		$this->nc->mkdir("{$this->root}/B-Roll/Drone");
		$this->nc->put("{$this->root}/B-Roll/Drone/aerial.mp4", 'not really a video');
		// An Asset of the Project from outside its folder (ADR 0009): its folder is the Member's own
		$elsewhere = 'deliver-private-' . bin2hex(random_bytes(4));
		$this->nc->mkdir($elsewhere);
		$this->nc->put("$elsewhere/outside.mp4", 'not really a video');
		try {
			self::assertSame(201, $this->nc->ocs('POST', '/assets', ['fileId' => $this->nc->fileId("$elsewhere/outside.mp4"), 'projectId' => $this->projectId])['status']);
			$this->nc->ocs('GET', "/projects/{$this->projectId}");
			$visitor = $this->visitor($this->link());

			$paths = array_column($visitor->call('GET', '/api/assets')['data'], 'path', 'name');
			ksort($paths);
			self::assertSame(['aerial' => 'B-Roll/Drone', 'cut' => '', 'outside' => '', 'teaser' => ''], $paths, 'folders below the Project folder, the rest at its top');

			$zip = $visitor->raw('/download')['body'];
			self::assertStringContainsString('B-Roll/Drone/aerial.mp4', $zip, 'the ZIP keeps the folders');
			self::assertStringContainsString('outside.mp4', $zip);
			self::assertStringNotContainsString($elsewhere, $zip, "the Member's own folders stay out of the ZIP");
		} finally {
			$this->nc->delete($elsewhere);
		}
	}

	public function testDownloadAllZipsTheNewestOfEveryAsset(): void {
		$link = $this->link();
		$visitor = $this->visitor($link);
		$listed = $visitor->call('GET', '/api/assets')['data'];
		self::assertCount(2, array_filter(array_column($listed, 'downloadUrl')), 'every Asset downloads on its own');
		self::assertArrayNotHasKey('playUrl', $listed[0], 'a card never loads the original for its still');

		$zip = $visitor->raw('/download');
		self::assertSame(200, $zip['status']);
		self::assertStringStartsWith('PK', $zip['body']);
		self::assertStringContainsString('cut.mp4', $zip['body']);
		self::assertStringContainsString('teaser.mp4', $zip['body']);
		$kinds = array_count_values(array_column($this->nc->ocs('GET', "/links/{$link['id']}/activity")['data'], 'kind'));
		self::assertSame(2, $kinds['downloaded'] ?? 0, 'each file in it counts as a download');

		// Nextcloud would send Safari and Chrome on a Mac a TAR
		$mac = $visitor->raw('/download', headers: ['User-Agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15']);
		self::assertStringStartsWith('PK', $mac['body'], 'a ZIP on a Mac too');

		$cut = array_column($listed, 'assetId', 'name')['cut'];
		$picked = $visitor->raw("/download?assetIds=$cut");
		self::assertStringContainsString('cut.mp4', $picked['body']);
		self::assertStringNotContainsString('teaser.mp4', $picked['body'], 'a selection zips only what is picked');

		$this->change($link['id'], ['canDownload' => false]);
		self::assertSame([null, null], array_column($visitor->call('GET', '/api/assets')['data'], 'downloadUrl'));
		self::assertSame(404, $visitor->raw('/download')['status']);
	}

	public function testAFileSharedWithoutDownloadsNeverLeavesThroughALink(): void {
		// Read and reshare, but view only
		[$project, $uid, $guest, $folder] = $this->projectOfFilesFor([['shared', 17]], ['attributes' => json_encode([['scope' => 'permissions', 'key' => 'download', 'value' => false]])]);
		try {
			$created = $guest->ocs('POST', "/projects/$project/links");
			self::assertSame(201, $created['status'], json_encode($created['data']));
			self::assertTrue($created['data']['canDownload']);
			$visitor = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $created['data']['token']);
			$listed = $visitor->call('GET', '/api/assets')['data'];
			self::assertSame([['shared', null]], array_map(static fn (array $asset) => [$asset['name'], $asset['downloadUrl']], $listed), 'shown, but never as a download');
			self::assertSame(404, $visitor->raw('/download')['status'], 'nor in a ZIP');
			preg_match('/id="initial-state-deliver-link" value="([^"]+)"/', $visitor->raw('')['body'], $state);
			self::assertNull(json_decode(base64_decode($state[1]), true)['downloadAll'], 'and the page offers none');

			// Where the admin allows no viewing without download, Nextcloud hides the content, and so does the link
			$this->viewWithoutDownload(false);
			self::assertSame([], $visitor->call('GET', '/api/assets')['data']);
			self::assertSame(404, $visitor->raw("/media/{$listed[0]['newestId']}/original")['status']);
		} finally {
			$this->viewWithoutDownload(true);
			$this->nc->deleteProject($project);
			$this->nc->delete($folder);
			$this->nc->ocsForm('DELETE', "/ocs/v2.php/cloud/users/$uid");
		}
	}

	/** Nextcloud's switch for viewing a share without downloads; through the API, as occ would miss the web server's cache */
	private function viewWithoutDownload(bool $allowed): void {
		$set = $this->nc->ocsForm('POST', '/ocs/v2.php/apps/provisioning_api/api/v1/config/apps/core/shareapi_allow_view_without_download', ['value' => $allowed ? 'true' : 'false']);
		self::assertSame(200, $set['status'], json_encode($set['data']));
	}

	public function testALinkShowsOnlyWhatItsMemberMayShare(): void {
		// One file they may reshare, so they have Share; one read only
		[$project, $uid, $guest, $folder] = $this->projectOfFilesFor([['open', 17], ['closed', 1]]);
		try {
			$created = $guest->ocs('POST', "/projects/$project/links");
			self::assertSame(201, $created['status'], json_encode($created['data']));
			$visitor = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $created['data']['token']);
			self::assertSame(['open'], array_column($visitor->call('GET', '/api/assets')['data'], 'name'), 'a file the Member may not reshare stays out');
			$paused = $this->nc->ocs('PUT', "/links/{$created['data']['id']}", ['review' => false]);
			self::assertSame([200, $uid], [$paused['status'], $paused['data']['madeBy']['id']], 'every Member with Share changes it, but what it shows stays bound to the Member who made it (ADR 0017)');
		} finally {
			$this->nc->deleteProject($project);
			$this->nc->delete($folder);
			$this->nc->ocsForm('DELETE', "/ocs/v2.php/cloud/users/$uid");
		}
	}

	public function testALinkGoesWithItsProject(): void {
		$link = $this->link();
		self::assertSame(200, $this->nc->ocs('DELETE', "/projects/{$this->projectId}")['status']);
		self::assertSame(404, $this->visitor($link)->raw('')['status']);
	}
}
