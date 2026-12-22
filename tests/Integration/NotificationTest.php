<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * Notifications for Members and mail for Reviewers (spec: Notifications),
 * read back the way a person sees them: the notifications API and the dev
 * instance's Mailpit inbox.
 */
class NotificationTest extends TestCase {
	private NextcloudClient $admin;
	/** The owner of the Project, a user of its own in English, whatever language the admin speaks */
	private NextcloudClient $nc;
	private string $owner;
	private NextcloudClient $member;
	private string $user;
	private string $root;
	private int $projectId;
	private int $versionId;

	protected function setUp(): void {
		$this->admin = new NextcloudClient(
			getenv('DELIVER_TEST_URL') ?: 'http://localhost',
			getenv('DELIVER_TEST_USER') ?: 'admin',
			getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123',
		);
		$this->owner = 'deliver-owner-' . bin2hex(random_bytes(4));
		$this->nc = $this->englishUser($this->owner);
		$this->root = 'deliver-test-' . bin2hex(random_bytes(4));
		$this->nc->mkdir($this->root);
		$this->nc->put("{$this->root}/cut.mp4", 'not really a video');
		$created = $this->nc->ocs('POST', '/projects', ['folderId' => $this->nc->fileId($this->root)]);
		self::assertSame(201, $created['status'], json_encode($created['data']));
		$this->projectId = $created['data']['id'];
		$this->versionId = $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['versions'][0]['id'];

		$this->user = 'deliver-member-' . bin2hex(random_bytes(4));
		$this->member = $this->englishUser($this->user);
		$this->nc->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', [
			'path' => "/{$this->root}", 'shareType' => 0, 'shareWith' => $this->user, 'permissions' => 31,
		]);
		$this->clearNotifications($this->nc);
	}

	private function englishUser(string $uid): NextcloudClient {
		$password = 'Deliver-' . bin2hex(random_bytes(8));
		$this->admin->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $uid, 'password' => $password]);
		$this->admin->ocsForm('PUT', "/ocs/v2.php/cloud/users/$uid", ['key' => 'language', 'value' => 'en']);
		return $this->admin->withUser($uid, $password);
	}

	protected function tearDown(): void {
		$this->nc->deleteProject($this->projectId);
		$this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->user}");
		$this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->owner}");
	}

	private function clearNotifications(NextcloudClient $client): void {
		$client->ocsForm('DELETE', '/ocs/v2.php/apps/notifications/api/v2/notifications');
	}

	/** @return list<string> the subjects of Deliver's notifications for this person */
	private function subjects(NextcloudClient $client): array {
		$listed = $client->ocsForm('GET', '/ocs/v2.php/apps/notifications/api/v2/notifications');
		return array_values(array_map(
			static fn (array $n) => $n['subject'],
			array_filter($listed['data'] ?? [], static fn (array $n) => $n['app'] === 'deliver'),
		));
	}

	/** @return array<string, string> the links of Deliver's notifications for this person, by subject */
	private function links(NextcloudClient $client): array {
		$listed = $client->ocsForm('GET', '/ocs/v2.php/apps/notifications/api/v2/notifications');
		$deliver = array_filter($listed['data'] ?? [], static fn (array $n) => $n['app'] === 'deliver');
		return array_column($deliver, 'link', 'subject');
	}

	/** Puts a second of video into the Project's folder and makes its derived media: Members hear of a Version once they are made (story 201) */
	private function deliverVideo(string $name): void {
		$fixture = sys_get_temp_dir() . '/deliver-notified-' . bin2hex(random_bytes(4)) . '.mp4';
		exec('ffmpeg -v error -y -f lavfi -i testsrc=size=160x90:rate=25:duration=1 -c:v libx264 -pix_fmt yuv420p ' . escapeshellarg($fixture) . ' 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
		$this->nc->put("{$this->root}/$name", (string)file_get_contents($fixture));
		unlink($fixture);
		exec('php /var/www/html/occ deliver:worker --once 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
	}

	public function testMembersHearOfCommentsVersionsAndMissingFiles(): void {
		// The lock would stop the file going to the trash, which this tests
		$this->nc->ocs('PUT', "/projects/{$this->projectId}", ['lockFiles' => false]);
		$comment = $this->member->ocs('POST', "/versions/{$this->versionId}/comments", ['inFrame' => 5, 'body' => 'warmer please']);
		self::assertSame(201, $comment['status'], json_encode($comment['data']));
		self::assertSame(["{$this->user} commented on cut, Version 1"], $this->subjects($this->nc));
		self::assertSame([], $this->subjects($this->member), 'nobody is told about their own Comment');

		$reply = $this->nc->ocs('POST', "/versions/{$this->versionId}/comments", ['inFrame' => 5, 'body' => 'will do', 'parentId' => $comment['data']['id']])['data'];
		self::assertContains("{$this->owner} replied on cut, Version 1", $this->subjects($this->member));
		// Each opens the Review view at its Comment, a Reply at the Reply (#394)
		self::assertStringEndsWith("/apps/deliver/versions/{$this->versionId}?comment={$comment['data']['id']}", $this->links($this->nc)["{$this->user} commented on cut, Version 1"]);
		self::assertStringEndsWith("/apps/deliver/versions/{$this->versionId}?comment={$reply['id']}", $this->links($this->member)["{$this->owner} replied on cut, Version 1"]);

		$this->deliverVideo('cut_v2.mp4');
		self::assertContains('cut_v2.mp4 was stacked as Version 2 of cut, going by its name', $this->subjects($this->member));

		$this->nc->delete("{$this->root}/cut.mp4");
		self::assertContains('The file of cut, Version 1, is missing', $this->subjects($this->member));

		// A deleted Comment takes its notification along
		$this->nc->ocs('DELETE', "/comments/{$comment['data']['id']}");
		self::assertNotContains("{$this->user} commented on cut, Version 1", $this->subjects($this->nc));
	}

	public function testADeletedProjectIsQuietAndItsNotificationsGo(): void {
		$this->member->ocs('POST', "/versions/{$this->versionId}/comments", ['inFrame' => 5, 'body' => 'warmer please']);
		self::assertSame(["{$this->user} commented on cut, Version 1"], $this->subjects($this->nc));

		self::assertSame(200, $this->nc->ocs('DELETE', "/projects/{$this->projectId}")['status']);
		$this->nc->delete("{$this->root}/cut.mp4");
		self::assertSame(200, $this->nc->ocs('POST', "/deleted-projects/{$this->projectId}/restore")['status']);
		self::assertSame([], $this->subjects($this->nc), 'what it told is dismissed, and does not come back with its restore (ADR 0015)');
		self::assertSame([], $this->subjects($this->member), 'and nothing was told meanwhile');
	}

	public function testAMentionReachesTheMemberEvenWhenMuted(): void {
		$this->member->ocs('PUT', "/projects/{$this->projectId}/mute", ['muted' => true]);
		$this->admin->ocsForm('PUT', "/ocs/v2.php/cloud/users/{$this->user}", ['key' => 'displayname', 'value' => 'Mara Member']);
		// Who can open the file, not who can reach a folder (ADR 0009)
		$members = $this->nc->ocs('GET', "/versions/{$this->versionId}/members")['data'];
		self::assertEqualsCanonicalizing([$this->owner, $this->user], array_column($members, 'id'));

		$comment = $this->nc->ocs('POST', "/versions/{$this->versionId}/comments", ['inFrame' => 2, 'body' => "@{$this->user} please check the logo, @admin"]);
		self::assertSame(201, $comment['status'], json_encode($comment['data']));
		self::assertSame([$this->user => 'Mara Member'], (array)$comment['data']['mentions'], 'names of Members only, never of other accounts');
		self::assertSame(["{$this->owner} mentioned you on cut, Version 1"], $this->subjects($this->member), 'a mention, not also a Comment');

		$edl = $this->nc->request('GET', "/index.php/apps/deliver/versions/{$this->versionId}/export/edl")['body'];
		self::assertStringContainsString('@Mara Member please check the logo', $edl, 'exports show the name');
	}

	public function testMembersAreRemindedOfADueDateOnce(): void {
		$assetId = $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['id'];
		self::assertSame(400, $this->nc->ocs('PUT', "/assets/$assetId", ['dueDate' => '2026-02-30'])['status']);

		$set = $this->nc->ocs('PUT', "/assets/$assetId", ['dueDate' => date('Y-m-d')]);
		self::assertSame([200, date('Y-m-d')], [$set['status'], $set['data']['dueDate']]);
		self::assertSame(date('Y-m-d'), $this->nc->ocs('GET', "/versions/{$this->versionId}")['data']['asset']['dueDate']);

		$this->runReminders();
		$this->runReminders();
		self::assertSame(['cut is due today'], $this->subjects($this->member), 'once, not every hour');
	}

	private function runReminders(): void {
		exec("php /var/www/html/occ background-job:list --class='OCA\\Deliver\\BackgroundJob\\RemindDueDates' --output=json", $listed);
		$job = json_decode(implode('', $listed), true)[0]['id'];
		exec("php /var/www/html/occ background-job:execute $job --force-execute 2>&1");
	}

	public function testAReviewerChoosesWhatIsMailed(): void {
		$link = $this->nc->ocs('POST', "/projects/{$this->projectId}/links")['data'];
		$email = 'reviewer-' . bin2hex(random_bytes(4)) . '@example.test';
		$reviewer = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $link['token']);
		$claimed = $reviewer->call('POST', '/api/reviewer', ['name' => 'Kim', 'email' => $email, 'mailComments' => true]);
		self::assertSame(['replies' => true, 'comments' => true, 'versions' => false, 'every' => 'now'], $claimed['data']['mail']);

		$this->nc->ocs('POST', "/versions/{$this->versionId}/comments", ['inFrame' => 1, 'body' => 'grade is final']);
		self::assertSame(["{$this->owner} commented on cut.mp4", 'Your Personal Link to the review'], $this->subjectsTo($email), 'every Comment, as asked');

		$changed = $reviewer->call('PUT', '/api/reviewer', ['email' => $email, 'mailComments' => false, 'mailVersions' => true]);
		self::assertSame(['replies' => true, 'comments' => false, 'versions' => true, 'every' => 'now'], $changed['data']['mail']);
		$this->nc->ocs('POST', "/versions/{$this->versionId}/comments", ['inFrame' => 2, 'body' => 'one more']);
		$this->deliverVideo('cut_v2.mp4');
		self::assertSame(['Version 2 of cut_v2.mp4 is ready for review', "{$this->owner} commented on cut.mp4", 'Your Personal Link to the review'], $this->subjectsTo($email));
		self::assertSame(403, (new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $link['token']))->call('PUT', '/api/reviewer', ['mailVersions' => false])['status'], 'only as the Reviewer');
	}

	public function testAReviewerGetsWhatTheyAskedForHourlyInOneDigest(): void {
		$link = $this->nc->ocs('POST', "/projects/{$this->projectId}/links")['data'];
		$email = 'reviewer-' . bin2hex(random_bytes(4)) . '@example.test';
		$kim = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $link['token']);
		$kim->call('POST', '/api/reviewer', ['name' => 'Kim', 'email' => $email, 'mailComments' => true]);
		self::assertSame(400, $kim->call('PUT', '/api/reviewer', ['email' => $email, 'mailEvery' => 'weekly'])['status']);
		$set = $kim->call('PUT', '/api/reviewer', ['email' => $email, 'mailVersions' => true, 'mailEvery' => 'hour']);
		self::assertSame(['replies' => true, 'comments' => true, 'versions' => true, 'every' => 'hour'], $set['data']['mail']);

		$question = $kim->call('POST', "/api/versions/{$this->versionId}/comments", ['inFrame' => 3, 'body' => 'final grade?'])['data'];
		$reply = $this->nc->ocs('POST', "/versions/{$this->versionId}/comments", ['inFrame' => 3, 'body' => 'yes, final', 'parentId' => $question['id']])['data'];
		$comment = $this->nc->ocs('POST', "/versions/{$this->versionId}/comments", ['inFrame' => 8, 'body' => 'logo <b>bigger</b>'])['data'];
		$internal = $this->nc->ocs('POST', "/versions/{$this->versionId}/comments", ['inFrame' => 9, 'body' => 'the client must not read this', 'internal' => true]);
		self::assertTrue($internal['data']['internal']);
		// Each told once its derived media are made (story 201)
		$this->deliverVideo('teaser.mp4');
		$this->deliverVideo('cut_v2.mp4');
		$assets = $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'];
		$teaser = array_values(array_filter($assets, static fn (array $asset) => $asset['name'] === 'teaser'))[0]['versions'][0]['id'];
		$late = $this->nc->ocs('POST', "/versions/$teaser/comments", ['inFrame' => 1, 'body' => 'teaser too long'])['data'];
		self::assertSame(['Your Personal Link to the review'], $this->subjectsTo($email), 'nothing at once');

		$this->runDigests();
		$this->runDigests();
		// The Reply, the Comment, both new Versions and the Comment on one of them; not Kim's own
		self::assertSame(['5 updates from the review', 'Your Personal Link to the review'], $this->subjectsTo($email), 'one Digest, never twice');
		$mail = $this->newestMailTo($email);
		$cut = strpos($mail['Text'], "{$this->root} · cut");
		$teaserAt = strpos($mail['Text'], "{$this->root} · teaser");
		self::assertTrue($cut !== false && $teaserAt !== false && $cut < $teaserAt, 'by Project and Asset, in the order it happened: ' . $mail['Text']);
		foreach ([$reply['id'] => 'yes, final', $comment['id'] => 'logo <b>bigger</b>', $late['id'] => 'teaser too long'] as $id => $body) {
			self::assertStringContainsString($body, $mail['Text']);
			self::assertMatchesRegularExpression('/\/s\/' . $link['token'] . '\/versions\/\d+\?r=[^&\s]+&comment=' . $id . '\b/', $mail['Text'], 'each opens at its Comment, as its own mail would');
		}
		self::assertStringContainsString("{$this->owner} replied to your Comment on Version 1", $mail['Text']);
		self::assertStringContainsString('Version 2 is ready for review', $mail['Text']);
		self::assertStringContainsString('logo &lt;b&gt;bigger&lt;/b&gt;', $mail['HTML'], 'what people write is text, not markup');
		self::assertStringNotContainsString('the client must not read this', $mail['Text'], 'never an Internal Comment (story 196)');
	}

	public function testAReviewerIsMailedACommentAboutTheWholeAssetWithoutATimecode(): void {
		$link = $this->nc->ocs('POST', "/projects/{$this->projectId}/links")['data'];
		$email = 'reviewer-' . bin2hex(random_bytes(4)) . '@example.test';
		$kim = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $link['token']);
		$kim->call('POST', '/api/reviewer', ['name' => 'Kim', 'email' => $email, 'mailComments' => true]);
		$this->nc->ocs('POST', "/versions/{$this->versionId}/comments", ['inFrame' => null, 'body' => 'fine overall, at once']);
		self::assertSame("{$this->owner} commented on cut.mp4", $this->subjectsTo($email)[0]);
		$atOnce = $this->newestMailTo($email);
		self::assertStringContainsString('fine overall, at once', $atOnce['Text']);
		self::assertStringNotContainsString('00:00:00', $atOnce['Text'], 'no place for a Comment without a Frame (story 195)');

		$kim->call('PUT', '/api/reviewer', ['email' => $email, 'mailEvery' => 'hour']);
		$this->nc->ocs('POST', "/versions/{$this->versionId}/comments", ['inFrame' => null, 'body' => 'sound too low overall']);
		$this->runDigests();
		$digest = $this->newestMailTo($email);
		self::assertSame('One update from the review', $digest['Subject']);
		self::assertStringContainsString('sound too low overall', $digest['Text']);
		self::assertStringNotContainsString('00:00:00', $digest['Text']);
	}

	public function testADailyDigestWaitsForTheMorningAndTheMenuStillTurnsMailsOff(): void {
		$link = $this->nc->ocs('POST', "/projects/{$this->projectId}/links")['data'];
		$email = 'reviewer-' . bin2hex(random_bytes(4)) . '@example.test';
		$lea = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $link['token']);
		$lea->call('POST', '/api/reviewer', ['name' => 'Lea', 'email' => $email, 'mailComments' => true, 'language' => 'de']);
		$lea->call('PUT', '/api/reviewer', ['email' => $email, 'mailEvery' => 'day']);
		$this->nc->ocs('POST', "/versions/{$this->versionId}/comments", ['inFrame' => 1, 'body' => 'first']);
		$this->runDigests();
		self::assertSame(['Dein Persönlicher Link zum Review'], $this->subjectsTo($email), 'what came after 8:00 waits for the next morning');

		// Unsubscribed meanwhile, what waited goes nowhere
		$lea->call('PUT', '/api/reviewer', ['email' => $email, 'mailComments' => false, 'mailEvery' => 'hour']);
		$this->runDigests();
		$lea->call('PUT', '/api/reviewer', ['email' => $email, 'mailComments' => true]);
		$this->runDigests();
		self::assertSame(['Dein Persönlicher Link zum Review'], $this->subjectsTo($email));

		$this->nc->ocs('POST', "/versions/{$this->versionId}/comments", ['inFrame' => 2, 'body' => 'second']);
		$this->runDigests();
		self::assertSame(['Eine Neuigkeit aus dem Review', 'Dein Persönlicher Link zum Review'], $this->subjectsTo($email));
		self::assertStringNotContainsString('first', $this->newestMailTo($email)['Text']);

		// At once is as it always was
		$lea->call('PUT', '/api/reviewer', ['email' => $email, 'mailEvery' => 'now']);
		$this->nc->ocs('POST', "/versions/{$this->versionId}/comments", ['inFrame' => 3, 'body' => 'third']);
		self::assertSame("{$this->owner} hat cut.mp4 kommentiert", $this->subjectsTo($email)[0]);
	}

	public function testWhatWaitsInADigestForADeletedAssetIsDropped(): void {
		$link = $this->nc->ocs('POST', "/projects/{$this->projectId}/links")['data'];
		$email = 'reviewer-' . bin2hex(random_bytes(4)) . '@example.test';
		$kim = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $link['token']);
		$kim->call('POST', '/api/reviewer', ['name' => 'Kim', 'email' => $email, 'mailComments' => true, 'mailEvery' => 'hour']);
		self::assertSame('hour', $kim->call('PUT', '/api/reviewer', ['email' => $email, 'mailEvery' => 'hour'])['data']['mail']['every']);
		self::assertSame(201, $this->nc->ocs('POST', "/versions/{$this->versionId}/comments", ['inFrame' => 2, 'body' => 'logo bigger'])['status']);

		$assetId = $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['id'];
		self::assertSame(200, $this->nc->ocs('DELETE', "/assets/$assetId/files")['status']);
		// Its file restored by hand in Files, it still waits for its Asset (story 202)
		$this->nc->restoreFromTrash('cut.mp4');
		$this->runDigests();
		self::assertSame(['Your Personal Link to the review'], $this->subjectsTo($email), 'nothing of a Deleted Asset is mailed (ADR 0025)');
	}

	/** The hour has passed: cron runs the Digests */
	private function runDigests(): void {
		exec("php /var/www/html/occ background-job:list --class='OCA\\Deliver\\BackgroundJob\\SendDigests' --output=json", $listed);
		$job = json_decode(implode('', $listed), true)[0]['id'];
		exec("php /var/www/html/occ background-job:execute $job --force-execute 2>&1");
	}

	/** @return array{Subject: string, Text: string, HTML: string} the newest mail to one address */
	private function newestMailTo(string $email): array {
		$found = json_decode((string)file_get_contents('http://mail:8025/api/v1/search?query=' . rawurlencode("to:$email")), true);
		return json_decode((string)file_get_contents('http://mail:8025/api/v1/message/' . $found['messages'][0]['ID']), true);
	}

	public function testAReviewerWithAnEmailGetsTheirPersonalLinkByMail(): void {
		$token = $this->nc->ocs('POST', "/projects/{$this->projectId}/links")['data']['token'];
		$email = 'reviewer-' . bin2hex(random_bytes(4)) . '@example.test';
		$claimed = (new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $token))->call('POST', '/api/reviewer', ['name' => 'Mara', 'email' => $email]);
		self::assertTrue($claimed['data']['mailed']);

		$found = json_decode((string)file_get_contents('http://mail:8025/api/v1/search?query=' . rawurlencode("to:$email")), true);
		self::assertSame(['Your Personal Link to the review'], array_column($found['messages'] ?? [], 'Subject'));
		$mail = json_decode((string)file_get_contents('http://mail:8025/api/v1/message/' . $found['messages'][0]['ID']), true);
		self::assertStringContainsString($claimed['data']['link'], $mail['Text']);

		$later = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $token);
		self::assertFalse($later->call('POST', '/api/reviewer', ['name' => 'Kim'])['data']['mailed'], 'the link is shown to bookmark instead');
		// An address given later gets it too, in the language the page shows
		$address = 'reviewer-' . bin2hex(random_bytes(4)) . '@example.test';
		self::assertTrue($later->call('PUT', '/api/reviewer', ['email' => $address, 'language' => 'de'])['data']['mailed']);
		self::assertSame(['Dein Persönlicher Link zum Review'], $this->subjectsTo($address));
		self::assertFalse($later->call('PUT', '/api/reviewer', ['email' => $address, 'mailVersions' => true])['data']['mailed'], 'once per address');
	}

	public function testAMemberMailsAnInvitedReviewerTheirPersonalLink(): void {
		$linkId = $this->nc->ocs('POST', "/projects/{$this->projectId}/links")['data']['id'];
		$quiet = 'reviewer-' . bin2hex(random_bytes(4)) . '@example.test';
		$invited = $this->nc->ocs('POST', "/links/$linkId/reviewers", ['name' => 'Jo', 'email' => $quiet]);
		self::assertFalse($invited['data']['mailed']);
		self::assertSame([], $this->subjectsTo($quiet), 'only when the Member asks');

		$email = 'reviewer-' . bin2hex(random_bytes(4)) . '@example.test';
		$invited = $this->nc->ocs('POST', "/links/$linkId/reviewers", ['name' => 'Kim', 'email' => $email, 'sendMail' => true, 'message' => "Hi Kim,\n\nthe first cut is up."]);
		self::assertTrue($invited['data']['mailed']);
		$found = json_decode((string)file_get_contents('http://mail:8025/api/v1/search?query=' . rawurlencode("to:$email")), true);
		self::assertSame(["{$this->owner} invites you to a review"], array_column($found['messages'] ?? [], 'Subject'));
		$mail = json_decode((string)file_get_contents('http://mail:8025/api/v1/message/' . $found['messages'][0]['ID']), true);
		self::assertStringContainsString('the first cut is up.', $mail['Text']);
		self::assertStringContainsString($invited['data']['link'], $mail['Text']);
	}

	/** @return list<string> subjects of the mails to one address, newest first */
	private function subjectsTo(string $email): array {
		$found = json_decode((string)file_get_contents('http://mail:8025/api/v1/search?query=' . rawurlencode("to:$email")), true);
		return array_column($found['messages'] ?? [], 'Subject');
	}

	public function testAMutedProjectStaysQuiet(): void {
		self::assertTrue($this->nc->ocs('PUT', "/projects/{$this->projectId}/mute", ['muted' => true])['data']['muted']);
		self::assertTrue($this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['muted']);
		$this->member->ocs('POST', "/versions/{$this->versionId}/comments", ['inFrame' => 5, 'body' => 'hello?']);
		self::assertSame([], $this->subjects($this->nc));

		$this->nc->ocs('PUT', "/projects/{$this->projectId}/mute", ['muted' => false]);
		$this->member->ocs('POST', "/versions/{$this->versionId}/comments", ['inFrame' => 6, 'body' => 'hello again']);
		self::assertCount(1, $this->subjects($this->nc));
	}

	public function testAReviewerWithAnEmailHearsOfReplies(): void {
		$link = $this->nc->ocs('POST', "/projects/{$this->projectId}/links");
		self::assertTrue($this->nc->ocs('GET', "/projects/{$this->projectId}/links")['data']['canMail'], 'the dev instance mails into Mailpit');
		$email = 'reviewer-' . bin2hex(random_bytes(4)) . '@example.test';
		$reviewer = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $link['data']['token']);
		$reviewer->call('POST', '/api/reviewer', ['name' => 'Mara', 'email' => $email, 'language' => 'de']);
		$question = $reviewer->call('POST', "/api/versions/{$this->versionId}/comments", ['inFrame' => 3, 'body' => 'final grade?']);
		self::assertSame(201, $question['status'], json_encode($question['data']));

		$reply = $this->nc->ocs('POST', "/versions/{$this->versionId}/comments", ['inFrame' => 3, 'body' => 'yes, final', 'parentId' => $question['data']['id']])['data'];
		$found = json_decode((string)file_get_contents('http://mail:8025/api/v1/search?query=' . rawurlencode("to:$email")), true);
		self::assertSame(2, $found['messages_count'] ?? 0, 'the Personal Link, then the Reply');
		$mail = json_decode((string)file_get_contents('http://mail:8025/api/v1/message/' . $found['messages'][0]['ID']), true);
		// In the language the Reviewer reviews in, not that of whoever replied
		self::assertSame("{$this->owner} hat auf deinen Kommentar geantwortet", $mail['Subject']);
		self::assertStringContainsString('yes, final', $mail['Text']);
		// On the instance's own address, whichever address the reply came through
		$base = rtrim((string)shell_exec('php /var/www/html/occ config:system:get overwrite.cli.url'));
		self::assertStringContainsString("$base/apps/deliver/s/{$link['data']['token']}/versions/{$this->versionId}?r=", $mail['Text'], 'straight into the Review view, as that Reviewer');
		self::assertMatchesRegularExpression('/\/versions\/' . $this->versionId . '\?r=[^&\s]+&comment=' . $reply['id'] . '\b/', $mail['Text'], 'at the Reply (#394)');
	}

	/**
	 * A Nextcloud installed from environment variables has overwrite.cli.url on localhost, as the dev instance does.
	 *
	 * @return array<string, array{array<string, string>, string, ?string}> system settings, the host of the request, the address linked to, or null for the configured one
	 */
	public static function addresses(): array {
		return [
			'the request came to a trusted domain' => [['trusted_domains 99' => 'cloud.example.test'], 'cloud.example.test', 'http://cloud.example.test'],
			'every domain is trusted' => [['trusted_domains 99' => '*'], 'other.example.test', null],
			'overwritehost names the address' => [
				['overwritehost' => 'cloud.example.test:8443', 'overwriteprotocol' => 'https', 'overwritecondaddr' => '^192\.0\.2\.1$'],
				'other.example.test',
				'https://cloud.example.test:8443',
			],
		];
	}

	/** @param array<string, string> $settings */
	#[DataProvider('addresses')]
	public function testAMailLinksToAnAddressTheAdminNamed(array $settings, string $host, ?string $address): void {
		$address ??= rtrim((string)shell_exec('php /var/www/html/occ config:system:get overwrite.cli.url'));
		$token = $this->nc->ocs('POST', "/projects/{$this->projectId}/links")['data']['token'];
		$email = 'reviewer-' . bin2hex(random_bytes(4)) . '@example.test';
		$reviewer = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $token);
		$reviewer->call('POST', '/api/reviewer', ['name' => 'Mara', 'email' => $email]);
		$question = $reviewer->call('POST', "/api/versions/{$this->versionId}/comments", ['inFrame' => 3, 'body' => 'final grade?'])['data'];

		try {
			foreach ($settings as $key => $value) {
				exec("php /var/www/html/occ config:system:set $key --value " . escapeshellarg($value));
			}
			$reply = $this->nc->request('POST', "/ocs/v2.php/apps/deliver/api/v1/versions/{$this->versionId}/comments?format=json",
				json_encode(['inFrame' => 3, 'body' => 'yes, final', 'parentId' => $question['id']]),
				["Host: $host", 'Content-Type: application/json']);
		} finally {
			foreach (array_keys($settings) as $key) {
				exec("php /var/www/html/occ config:system:delete $key");
			}
		}
		self::assertSame(201, $reply['status'], $reply['body']);
		$found = json_decode((string)file_get_contents('http://mail:8025/api/v1/search?query=' . rawurlencode("to:$email")), true);
		$mail = json_decode((string)file_get_contents('http://mail:8025/api/v1/message/' . $found['messages'][0]['ID']), true);
		self::assertStringContainsString(" $address/apps/deliver/s/$token/versions/{$this->versionId}?r=", $mail['Text']);
	}

	public function testNoMailLeadsAReviewerIntoAnotherProject(): void {
		$link = $this->nc->ocs('POST', "/projects/{$this->projectId}/links")['data'];
		$email = 'reviewer-' . bin2hex(random_bytes(4)) . '@example.test';
		$reviewer = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $link['token']);
		$reviewer->call('POST', '/api/reviewer', ['name' => 'Mara', 'email' => $email]);
		$question = $reviewer->call('POST', "/api/versions/{$this->versionId}/comments", ['inFrame' => 3, 'body' => 'final grade?'])['data'];

		$other = $this->nc->ocs('POST', '/projects', ['name' => 'Other client'])['data']['id'];
		$this->nc->ocs('POST', "/projects/$other/links");
		$assetId = $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['id'];
		self::assertSame(200, $this->nc->ocs('PUT', "/assets/$assetId/project", ['projectId' => $other])['status']);
		$this->nc->ocs('POST', "/versions/{$this->versionId}/comments", ['inFrame' => 3, 'body' => 'yes, final', 'parentId' => $question['id']]);
		self::assertSame(['Your Personal Link to the review'], $this->subjectsTo($email), 'the Reply stays in the other Project, where Mara\'s Personal Link does not open');
		$this->nc->deleteProject($other);
	}
}
