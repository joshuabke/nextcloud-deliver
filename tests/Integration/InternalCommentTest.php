<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\TestCase;

/**
 * Internal Comments (story 196): Members write them, and a Reviewer gets
 * none of them through any way into a Review Link, nor by mail.
 */
class InternalCommentTest extends TestCase {
	private NextcloudClient $nc;
	private string $root;
	private int $projectId;
	private int $versionId;
	private string $token;

	protected function setUp(): void {
		$this->nc = new NextcloudClient(
			getenv('DELIVER_TEST_URL') ?: 'http://localhost',
			getenv('DELIVER_TEST_USER') ?: 'admin',
			getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123',
		);
		$this->root = 'deliver-test-' . bin2hex(random_bytes(4));
		$this->nc->mkdir($this->root);
		$this->nc->put("{$this->root}/cut.mp4", 'not really a video');
		$created = $this->nc->ocs('POST', '/projects', ['folderId' => $this->nc->fileId($this->root)]);
		self::assertSame(201, $created['status'], json_encode($created['data']));
		$this->projectId = $created['data']['id'];
		$this->versionId = $this->nc->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['versions'][0]['id'];
		$link = $this->nc->ocs('POST', "/projects/{$this->projectId}/links");
		self::assertSame(201, $link['status'], json_encode($link['data']));
		$this->token = $link['data']['token'];
	}

	protected function tearDown(): void {
		$this->nc->deleteProject($this->projectId);
		$this->nc->delete($this->root);
	}

	/** @return array<string, mixed> the Comment as the Member wrote it */
	private function memberComments(array $fields): array {
		$created = $this->nc->ocs('POST', "/versions/{$this->versionId}/comments", $fields);
		self::assertSame(201, $created['status'], json_encode($created['data']));
		return $created['data'];
	}

	/** @return list<string> subjects of the mails to one address, newest first */
	private function subjectsTo(string $email): array {
		$found = json_decode((string)file_get_contents('http://mail:8025/api/v1/search?query=' . rawurlencode("to:$email")), true);
		return array_column($found['messages'] ?? [], 'Subject');
	}

	public function testAMemberWritesAnInternalCommentAndItsRepliesAreInternalToo(): void {
		$internal = $this->memberComments(['inFrame' => 4, 'body' => 'the client must not read this', 'internal' => true]);
		self::assertTrue($internal['internal']);
		$reply = $this->memberComments(['inFrame' => 0, 'body' => 'agreed', 'parentId' => $internal['id']]);
		self::assertTrue($reply['internal'], 'a Reply takes it from its Comment');
		$open = $this->memberComments(['inFrame' => 8, 'body' => 'for everyone']);
		self::assertFalse($open['internal'], 'off unless switched on');
		$openReply = $this->memberComments(['inFrame' => 8, 'body' => 'still for everyone', 'parentId' => $open['id'], 'internal' => true]);
		self::assertFalse($openReply['internal'], 'a Reply in an open thread stays open, whatever it asks');

		$listed = $this->nc->ocs('GET', "/versions/{$this->versionId}/comments")['data']['comments'];
		self::assertSame([true, true, false, false], array_column($listed, 'internal'), 'Members see them, marked');
		$project = $this->nc->ocs('GET', "/projects/{$this->projectId}")['data'];
		self::assertSame(4, $project['assets'][0]['versions'][0]['comments'], 'and count them');

		// An export is for Members, so it carries them
		$csv = $this->nc->request('GET', "/index.php/apps/deliver/versions/{$this->versionId}/export/csv");
		self::assertSame(200, $csv['status']);
		self::assertStringContainsString('the client must not read this', $csv['body']);
	}

	public function testAnExportLeavesInternalCommentsOutWhenAsked(): void {
		$internal = $this->memberComments(['inFrame' => 4, 'body' => 'the client must not read this', 'internal' => true]);
		$this->memberComments(['inFrame' => 0, 'body' => 'nor this reply', 'parentId' => $internal['id']]);
		$this->memberComments(['inFrame' => null, 'body' => 'nor this about the whole cut', 'internal' => true]);
		$open = $this->memberComments(['inFrame' => 8, 'body' => 'for everyone']);
		$this->memberComments(['inFrame' => 8, 'body' => 'a reply for everyone', 'parentId' => $open['id']]);
		$this->memberComments(['inFrame' => null, 'body' => 'fine overall']);

		$export = "/index.php/apps/deliver/versions/{$this->versionId}/export";
		foreach (['csv', 'edl', 'fcpxml', 'fcpx', 'reaper', 'midi'] as $format) {
			$with = $this->nc->request('GET', "$export/$format");
			self::assertSame(200, $with['status'], $format);
			self::assertStringContainsString('the client must not read this', $with['body'], "$format carries them by default");
			$without = $this->nc->request('GET', "$export/$format?excludeInternal=1");
			self::assertSame(200, $without['status'], $format);
			foreach (['the client must not read this', 'nor this reply', 'nor this about the whole cut'] as $hidden) {
				self::assertStringNotContainsString($hidden, $without['body'], "$format without Internal Comments");
			}
			self::assertStringContainsString('for everyone', $without['body'], $format);
			self::assertStringContainsString('a reply for everyone', $without['body'], $format);
		}
		$csv = array_map(static fn (string $line) => str_getcsv($line, ',', '"', ''), explode("\n", trim($this->nc->request('GET', "$export/csv?excludeInternal=1")['body'])));
		self::assertSame(['fine overall', 'for everyone'], array_column(array_slice($csv, 1), 5), 'the CSV keeps the open one about the whole Asset');
	}

	public function testAnInternalCommentAboutTheWholeAssetStaysAmongTheMembers(): void {
		$internal = $this->memberComments(['inFrame' => null, 'body' => 'overall too long for the client', 'internal' => true]);
		self::assertSame([null, true], [$internal['inFrame'], $internal['internal']]);
		$reply = $this->memberComments(['inFrame' => 7, 'body' => 'cut a minute', 'parentId' => $internal['id']]);
		self::assertSame([null, true], [$reply['inFrame'], $reply['internal']], 'a Reply takes both from its Comment');
		$open = $this->memberComments(['inFrame' => null, 'body' => 'looks great overall']);

		$members = $this->nc->ocs('GET', "/versions/{$this->versionId}/comments")['data']['comments'];
		self::assertSame([$internal['id'], $reply['id'], $open['id']], array_column($members, 'id'));
		$reviewer = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $this->token);
		$reviewer->call('POST', '/api/reviewer', ['name' => 'Mara']);
		$seen = $reviewer->call('GET', "/api/versions/{$this->versionId}/comments")['data']['comments'];
		self::assertSame([$open['id']], array_column($seen, 'id'), 'the Reviewer sees only the open one');
		self::assertSame(400, $this->nc->ocs('POST', "/versions/{$this->versionId}/comments", ['inFrame' => null, 'outFrame' => 9, 'body' => 'x', 'internal' => true])['status']);
	}

	public function testAReviewerGetsNoInternalCommentThroughAnyPath(): void {
		$email = 'reviewer-' . bin2hex(random_bytes(4)) . '@example.test';
		$reviewer = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $this->token);
		$claimed = $reviewer->call('POST', '/api/reviewer', ['name' => 'Mara', 'email' => $email, 'mailComments' => true, 'language' => 'en']);
		self::assertSame(201, $claimed['status'], json_encode($claimed['data']));
		$before = $reviewer->call('GET', "/api/versions/{$this->versionId}/comments")['data']['now'];

		$internal = $this->memberComments(['inFrame' => 4, 'body' => 'the client must not read this', 'internal' => true]);
		$this->memberComments(['inFrame' => 0, 'body' => 'nor this', 'parentId' => $internal['id']]);
		$attached = $this->nc->upload("/comments/{$internal['id']}/attachments", 'budget.pdf', 'internal numbers');
		self::assertSame(201, $attached['status'], json_encode($attached['data']));
		$attachmentId = $attached['data']['attachments'][0]['id'];
		$open = $this->memberComments(['inFrame' => 8, 'body' => 'for everyone']);

		// Not in the list, nor among the changes and the ids that still exist
		$listed = $reviewer->call('GET', "/api/versions/{$this->versionId}/comments")['data']['comments'];
		self::assertSame([$open['id']], array_column($listed, 'id'));
		self::assertArrayNotHasKey('internal', array_filter($listed[0], static fn ($value) => $value === true), 'nothing tells them there is more');
		$changes = $reviewer->call('GET', "/api/versions/{$this->versionId}/changes?since=$before")['data'];
		self::assertSame([$open['id']], array_column($changes['comments'], 'id'));
		self::assertSame([$open['id']], $changes['ids']);
		// Not counted on the landing page
		self::assertSame(1, $reviewer->call('GET', '/api/assets')['data'][0]['comments']);

		// Nothing reached by its id: no Reply, reaction, edit, deletion or attachment
		$replied = $reviewer->call('POST', "/api/versions/{$this->versionId}/comments", ['inFrame' => 4, 'body' => 'peeking', 'parentId' => $internal['id']]);
		self::assertSame(404, $replied['status']);
		self::assertSame(404, $reviewer->call('PUT', "/api/comments/{$internal['id']}/reactions", ['emoji' => '👍', 'on' => true])['status']);
		self::assertSame(404, $reviewer->call('PUT', "/api/comments/{$internal['id']}", ['body' => 'mine now'])['status']);
		self::assertSame(404, $reviewer->call('DELETE', "/api/comments/{$internal['id']}")['status']);
		self::assertSame(404, $reviewer->raw("/api/comments/{$internal['id']}/attachments", 'x.txt', 'x')['status']);
		self::assertSame(404, $reviewer->raw("/attachments/$attachmentId")['status']);
		self::assertSame(200, $this->nc->request('GET', "/index.php/apps/deliver/attachments/$attachmentId")['status'], 'while a Member opens it');

		// A Reviewer writes none: the link's API takes no such switch
		$theirs = $reviewer->call('POST', "/api/versions/{$this->versionId}/comments", ['inFrame' => 9, 'body' => 'hidden?', 'internal' => true]);
		self::assertSame(201, $theirs['status'], json_encode($theirs['data']));
		$asMember = array_column($this->nc->ocs('GET', "/versions/{$this->versionId}/comments")['data']['comments'], 'internal', 'id');
		self::assertFalse($asMember[$theirs['data']['id']]);

		// Mailed only the Comment for everyone, after their Personal Link
		self::assertSame(
			['admin commented on cut.mp4', 'Your Personal Link to the review'],
			array_map(static fn (string $subject) => preg_replace('/^.+ commented on /', 'admin commented on ', $subject), $this->subjectsTo($email)),
		);
	}
}
