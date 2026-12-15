<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\TestCase;

/**
 * Projects are collections and access follows the file (ADR 0009): a file
 * shared on its own brings its review along, a link on No Project shows the
 * Assets picked of it, and Reviewers belong to the Member who invited them.
 */
class CollectionsTest extends TestCase {
	private NextcloudClient $admin;
	private NextcloudClient $owner;
	private NextcloudClient $guest;
	private string $ownerId;
	private string $guestId;
	/** @var list<int> */
	private array $shareIds = [];

	protected function setUp(): void {
		$this->admin = new NextcloudClient(
			getenv('DELIVER_TEST_URL') ?: 'http://localhost',
			getenv('DELIVER_TEST_USER') ?: 'admin',
			getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123',
		);
		[$this->ownerId, $this->owner] = $this->user('owner');
		[$this->guestId, $this->guest] = $this->user('guest');
		$this->owner->mkdir('clients');
		$this->owner->mkdir('clients/acme');
		$this->owner->put('clients/acme/cut.mp4', 'not really a video');
		$this->owner->put('clients/acme/teaser.mp4', 'not really a video');
		$this->owner->mkdir('sound');
		$this->owner->put('sound/mix.wav', 'not really audio');
	}

	protected function tearDown(): void {
		foreach ($this->shareIds as $id) {
			$this->owner->ocsForm('DELETE', "/ocs/v2.php/apps/files_sharing/api/v1/shares/$id");
		}
		$this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->ownerId}");
		$this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->guestId}");
	}

	/** @return array{0: string, 1: NextcloudClient} */
	private function user(string $role): array {
		$uid = "deliver-$role-" . bin2hex(random_bytes(4));
		$password = 'Deliver-' . bin2hex(random_bytes(8));
		$this->admin->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $uid, 'password' => $password]);
		return [$uid, $this->admin->withUser($uid, $password)];
	}

	private function enable(string $path, int $projectId): array {
		$enabled = $this->owner->ocs('POST', '/assets', ['fileId' => $this->owner->fileId($path), 'projectId' => $projectId]);
		self::assertSame(201, $enabled['status'], json_encode($enabled['data']));
		return $enabled['data'];
	}

	private function shareWithGuest(string $path, int $permissions): void {
		$shared = $this->owner->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', [
			'path' => "/$path", 'shareType' => 0, 'shareWith' => $this->guestId, 'permissions' => $permissions,
		]);
		self::assertSame(200, $shared['status'], json_encode($shared['data']));
		$this->shareIds[] = (int)$shared['data']['id'];
	}

	public function testAFileSharedOnItsOwnBringsItsReviewAlong(): void {
		$project = $this->owner->ocs('POST', '/projects', ['name' => 'Acme spot'])['data']['id'];
		$cut = $this->enable('clients/acme/cut.mp4', $project);
		$this->enable('clients/acme/teaser.mp4', $project);
		$this->enable('sound/mix.wav', $project);
		self::assertSame(201, $this->owner->ocs('POST', "/versions/{$cut['versionId']}/comments", ['inFrame' => 3, 'body' => 'logo late'])['status']);

		// The guest can open one file of the Project, read-only
		$this->shareWithGuest('clients/acme/cut.mp4', 1);
		$listed = array_column($this->guest->ocs('GET', '/projects')['data'], null, 'id');
		self::assertArrayHasKey($project, $listed, 'a Project shows up for whoever can open one of its files');
		self::assertSame(1, $listed[$project]['activity']['assets']);
		self::assertFalse($listed[$project]['manages'], 'only who made it changes it');
		$shown = $this->guest->ocs('GET', "/projects/$project")['data'];
		self::assertSame(['cut'], array_column($shown['assets'], 'name'), 'and only the Assets they can open');
		self::assertFalse($shown['assets'][0]['manages']);

		$comments = $this->guest->ocs('GET', "/versions/{$cut['versionId']}/comments");
		self::assertSame([200, 'logo late'], [$comments['status'], $comments['data']['comments'][0]['body']]);
		self::assertSame(201, $this->guest->ocs('POST', "/versions/{$cut['versionId']}/comments", ['inFrame' => 5, 'body' => 'agreed'])['status'], 'read access comments');
		self::assertSame(403, $this->guest->ocs('PUT', "/comments/{$comments['data']['comments'][0]['id']}/resolved", ['resolved' => true])['status'], 'but does not resolve');
		self::assertSame(403, $this->guest->ocs('PUT', "/projects/$project", ['name' => 'Mine now'])['status']);
		self::assertSame(403, $this->guest->ocs('PUT', "/assets/{$cut['assetId']}/project", ['projectId' => 0])['status'], 'nor assigns');
		self::assertEqualsCanonicalizing([$this->ownerId, $this->guestId], array_column($this->owner->ocs('GET', "/versions/{$cut['versionId']}/members")['data'], 'id'), 'whoever can open the file can be mentioned');

		$mix = $this->owner->ocs('GET', '/files/' . $this->owner->fileId('sound/mix.wav') . '/asset')['data'];
		self::assertSame(404, $this->guest->ocs('GET', "/versions/{$mix['versionId']}/comments")['status'], 'a file they cannot open stays closed');
		self::assertSame([], $this->guest->ocs('GET', '/projects/0')['data']['assets'], 'No Project lists only what the guest enabled');
	}

	public function testAFolderTheOwnerTrashedLeavesTheGuestsList(): void {
		$project = $this->owner->ocs('POST', '/projects', ['name' => 'Acme spot'])['data']['id'];
		$this->enable('clients/acme/cut.mp4', $project);
		$this->shareWithGuest('clients', 1);
		self::assertContains($project, array_column($this->guest->ocs('GET', '/projects')['data'], 'id'));

		// The list reads Nextcloud's mount cache (#64), which has to let go of the share
		$this->owner->delete('clients');
		self::assertNotContains($project, array_column($this->guest->ocs('GET', '/projects')['data'], 'id'), 'a file in the owner\'s trash opens for nobody else');
	}

	public function testAFileItsOwnerTrashedKeepsTheReviewOfWhoeverItWasSharedWith(): void {
		$this->shareWithGuest('clients/acme/cut.mp4', 19);
		$project = $this->guest->ocs('POST', '/projects', ['name' => 'Guest cut'])['data']['id'];
		// The lock would stop what this tests: the owner deleting the file under its Comments
		$this->guest->ocs('PUT', "/projects/$project", ['lockFiles' => false]);
		$enabled = $this->guest->ocs('POST', '/assets', ['fileId' => $this->guest->fileId('cut.mp4'), 'projectId' => $project]);
		self::assertSame(201, $enabled['status'], json_encode($enabled['data']));
		$versionId = $enabled['data']['versionId'];
		self::assertSame(201, $this->guest->ocs('POST', "/versions/$versionId/comments", ['inFrame' => 4, 'body' => 'keep me'])['status']);

		// In the owner's trash the file is out of the guest's reach, but not gone
		$this->owner->delete('clients/acme/cut.mp4');
		$shown = $this->guest->ocs('GET', "/projects/$project");
		self::assertSame(200, $shown['status']);
		self::assertSame(['missing'], array_column($shown['data']['assets'][0]['versions'] ?? [], 'state'), 'Missing while it waits in the trash');

		$this->owner->restoreFromTrash('cut.mp4');
		$assets = $this->guest->ocs('GET', "/projects/$project")['data']['assets'];
		self::assertSame(['cut'], array_column($assets, 'name'), 'restored, the file brings its Asset back');
		$comments = $this->guest->ocs('GET', "/versions/$versionId/comments")['data']['comments'];
		self::assertSame(['keep me'], array_column($comments, 'body'), 'with the Comments made while it was shared');

		// Deleted for good, it takes its review with it (story 19)
		$this->owner->delete('clients/acme/cut.mp4');
		$this->owner->emptyTrash();
		self::assertSame([], $this->guest->ocs('GET', "/projects/$project")['data']['assets']);
		self::assertSame(404, $this->guest->ocs('GET', "/versions/$versionId/comments")['status']);
	}

	public function testAVersionWhoseFileIsNotSharedStaysClosed(): void {
		$project = $this->owner->ocs('POST', '/projects', ['name' => 'Acme spot'])['data']['id'];
		$cut = $this->enable('clients/acme/cut.mp4', $project);
		$this->owner->put('clients/acme/cut_v2.mp4', 'not really a video');
		$final = $this->owner->ocs('POST', '/assets', ['fileId' => $this->owner->fileId('clients/acme/cut_v2.mp4'), 'assetId' => $cut['assetId']]);
		self::assertSame([201, $cut['assetId']], [$final['status'], $final['data']['assetId']], json_encode($final['data']));
		$this->owner->ocs('POST', "/versions/{$final['data']['versionId']}/comments", ['inFrame' => 1, 'body' => 'final only']);

		// The guest can open the first cut of the Stack, not the second
		$this->shareWithGuest('clients/acme/cut.mp4', 1);
		$stack = $this->guest->ocs('GET', "/versions/{$cut['versionId']}")['data']['versions'];
		self::assertSame([$cut['versionId']], array_column($stack, 'id'), 'the Stack shows only the Versions they can open');
		self::assertSame(404, $this->guest->ocs('GET', "/versions/{$final['data']['versionId']}/comments")['status'], 'a file they cannot open stays closed, whatever its Stack');
		self::assertSame(404, $this->guest->ocs('GET', "/versions/{$final['data']['versionId']}")['status']);
	}

	public function testALinkListsTheCommentsAndDecisionOfTheNewestVersion(): void {
		$project = $this->owner->ocs('POST', '/projects', ['name' => 'Acme spot'])['data']['id'];
		$cut = $this->enable('clients/acme/cut.mp4', $project);
		// Two Comments and an approval on the first Version, written before it has a newer one (a Stack takes review data on its newest Version only)
		foreach ([['POST', 'comments', ['inFrame' => 1, 'body' => 'first']], ['POST', 'comments', ['inFrame' => 2, 'body' => 'second']], ['PUT', 'approval', ['status' => 'approved']]] as [$verb, $what, $data]) {
			$done = $this->owner->ocs($verb, "/versions/{$cut['versionId']}/$what", $data);
			self::assertContains($done['status'], [200, 201], json_encode($done['data']));
		}
		$this->owner->put('clients/acme/cut_v2.mp4', 'not really a video');
		$final = $this->owner->ocs('POST', '/assets', ['fileId' => $this->owner->fileId('clients/acme/cut_v2.mp4'), 'assetId' => $cut['assetId']])['data'];
		// One Comment and a request for changes on the newest
		foreach ([['POST', 'comments', ['inFrame' => 1, 'body' => 'final']], ['PUT', 'approval', ['status' => 'changes']]] as [$verb, $what, $data]) {
			$done = $this->owner->ocs($verb, "/versions/{$final['versionId']}/$what", $data);
			self::assertContains($done['status'], [200, 201], json_encode($done['data']));
		}

		$link = $this->owner->ocs('POST', "/projects/$project/links")['data'];
		$visitor = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $link['token']);
		$entry = $visitor->call('GET', '/api/assets')['data'][0];
		self::assertSame([1, ['approved' => 0, 'changes' => 1]], [$entry['comments'], $entry['approvals']], 'the list shows the newest Version, not the Stack');
		self::assertArrayHasKey('durationFrames', $entry);
	}

	public function testALinkOnNoProjectShowsThePickedAssets(): void {
		$project = $this->owner->ocs('POST', '/projects', ['name' => 'Acme spot'])['data']['id'];
		$this->enable('clients/acme/cut.mp4', $project);
		$teaser = $this->enable('clients/acme/teaser.mp4', 0);

		self::assertSame(400, $this->owner->ocs('POST', '/projects/0/links')['status'], 'No Project is never shared whole');
		$link = $this->owner->ocs('POST', '/projects/0/links', ['assetIds' => [$teaser['assetId']]]);
		self::assertSame(201, $link['status'], json_encode($link['data']));
		self::assertSame([0, [$teaser['assetId']]], [$link['data']['projectId'], $link['data']['assetIds']]);
		$visitor = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $link['data']['token']);
		self::assertSame(['teaser'], array_column($visitor->call('GET', '/api/assets')['data'], 'name'));
		self::assertSame([$link['data']['id']], array_column($this->owner->ocs('GET', '/projects/0/links')['data']['links'], 'id'), 'No Project lists its links');

		$this->owner->ocs('PUT', "/assets/{$teaser['assetId']}/project", ['projectId' => $project]);
		self::assertSame([], $visitor->call('GET', '/api/assets')['data'], 'an Asset leaves the link once it joins a Project');
	}

	public function testReviewersBelongToTheMemberAndProjectThatInvitedThem(): void {
		$first = $this->owner->ocs('POST', '/projects', ['name' => 'Acme spot'])['data']['id'];
		$this->enable('clients/acme/cut.mp4', $first);
		$mix = $this->enable('sound/mix.wav', 0);
		$cutLink = $this->owner->ocs('POST', "/projects/$first/links")['data'];
		$mixLink = $this->owner->ocs('POST', '/projects/0/links', ['assetIds' => [$mix['assetId']]])['data'];

		$invited = $this->owner->ocs('POST', "/links/{$cutLink['id']}/reviewers", ['name' => 'Kim']);
		self::assertSame(201, $invited['status'], json_encode($invited['data']));
		self::assertSame([], $this->owner->ocs('GET', "/links/{$mixLink['id']}/reviewers")['data'], 'the Member\'s link on No Project lists none of the Project\'s Reviewers');

		$asKim = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $mixLink['token']);
		$mixVersion = $asKim->call('GET', '/api/assets')['data'][0]['newestId'];
		$context = $asKim->call('GET', "/api/context?versionId=$mixVersion&r={$invited['data']['key']}");
		self::assertSame('unnamed', $context['data']['me']['type'], 'nor does it know Kim');

		// Another Member's link does not know Kim
		$this->owner->put('sound/other.wav', 'not really audio');
		$this->shareWithGuest('sound', 31);
		$other = $this->guest->ocs('POST', '/assets', ['fileId' => $this->guest->fileId('sound/other.wav')]);
		self::assertSame(201, $other['status']);
		$guestLink = $this->guest->ocs('POST', '/projects/0/links', ['assetIds' => [$other['data']['assetId']]])['data'];
		$asStranger = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $guestLink['token']);
		$otherVersion = $asStranger->call('GET', '/api/assets')['data'][0]['newestId'];
		$context = $asStranger->call('GET', "/api/context?versionId=$otherVersion&r={$invited['data']['key']}");
		self::assertSame('unnamed', $context['data']['me']['type']);
	}
}
