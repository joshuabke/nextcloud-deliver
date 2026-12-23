<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\TestCase;

/**
 * A Folder Project belongs to whoever owns its folder, whoever made it (ADR
 * 0016), and everyone else is a Member of it only as long as Files gives them
 * its folder or one of its files (ADR 0009).
 */
class FolderOwnerTest extends TestCase {
	private NextcloudClient $admin;
	/** Owns the folder */
	private NextcloudClient $owner;
	/** Has the folder as a share and made the Project */
	private NextcloudClient $maker;
	private string $ownerId;
	private string $makerId;
	private string $shareId;
	private int $projectId;
	private int $versionId;

	protected function setUp(): void {
		$this->admin = new NextcloudClient(
			getenv('DELIVER_TEST_URL') ?: 'http://localhost',
			getenv('DELIVER_TEST_USER') ?: 'admin',
			getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123',
		);
		[$this->ownerId, $this->owner] = $this->user('owner');
		[$this->makerId, $this->maker] = $this->user('maker');
		$this->owner->mkdir('Job');
		$this->owner->put('Job/cut.mp4', 'not really a video');
		$shared = $this->owner->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', [
			'path' => '/Job', 'shareType' => 0, 'shareWith' => $this->makerId, 'permissions' => 31,
		]);
		self::assertSame(200, $shared['status'], json_encode($shared['data']));
		$this->shareId = (string)$shared['data']['id'];
		$created = $this->maker->ocs('POST', '/projects', ['folderId' => $this->maker->fileId('Job')]);
		self::assertSame(201, $created['status'], json_encode($created['data']));
		$this->projectId = $created['data']['id'];
		$this->versionId = $this->maker->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['versions'][0]['id'];
	}

	protected function tearDown(): void {
		$this->owner->deleteProject($this->projectId);
		foreach ([$this->makerId, $this->ownerId] as $uid) {
			$this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/$uid");
		}
	}

	/** @return array{string, NextcloudClient} */
	private function user(string $name): array {
		$uid = "deliver-$name-" . bin2hex(random_bytes(4));
		$password = 'Deliver-' . bin2hex(random_bytes(8));
		$made = $this->admin->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $uid, 'password' => $password]);
		self::assertSame(200, $made['status'], json_encode($made['data']));
		return [$uid, $this->admin->withUser($uid, $password)];
	}

	private function unshare(): void {
		self::assertSame(200, $this->owner->ocsForm('DELETE', "/ocs/v2.php/apps/files_sharing/api/v1/shares/{$this->shareId}")['status']);
	}

	private function scan(): void {
		exec('php -r ' . escapeshellarg('require "/var/www/html/lib/base.php"; \\OCP\\Server::get(\\OCP\\App\\IAppManager::class)->loadApp("deliver"); \\OCP\\Server::get(\\OCA\\Deliver\\Service\\ProjectService::class)->scanAll();') . ' 2>&1', $output, $status);
		self::assertSame(0, $status, implode("\n", $output));
	}

	/** The hourly scan's look at the Members */
	private function forgetLost(): void {
		exec('php -r ' . escapeshellarg('require "/var/www/html/lib/base.php"; \\OCP\\Server::get(\\OCP\\App\\IAppManager::class)->loadApp("deliver"); \\OCP\\Server::get(\\OCA\\Deliver\\Service\\ProjectMembers::class)->forgetLostAll();') . ' 2>&1', $output, $status);
		self::assertSame(0, $status, implode("\n", $output));
	}

	private function opened(NextcloudClient $as): int {
		return $as->ocs('GET', "/projects/{$this->projectId}")['status'];
	}

	/** @return list<string> who owns the Project, as its Members are listed to the folder's owner */
	private function listedOwners(): array {
		$listed = $this->owner->ocs('GET', "/projects/{$this->projectId}/members");
		self::assertSame(200, $listed['status'], json_encode($listed['data']));
		return array_values(array_column(array_filter($listed['data'], static fn (array $row) => $row['owner']), 'id'));
	}

	public function testAFolderProjectBelongsToItsFoldersOwnerWhoeverMadeIt(): void {
		self::assertSame([$this->ownerId], $this->listedOwners());
		$asMade = $this->maker->ocs('GET', "/projects/{$this->projectId}")['data']['access'];
		self::assertSame(['level' => 'manage', 'share' => false, 'approve' => true], $asMade, 'writing the folder gives the maker Manage, and no Share of their own');
		self::assertTrue($this->owner->ocs('GET', "/projects/{$this->projectId}")['data']['access']['share']);
	}

	public function testAccessToAFolderProjectEndsWithTheShareOfItsFolder(): void {
		self::assertSame(201, $this->owner->ocs('POST', "/projects/{$this->projectId}/links")['status']);
		self::assertSame(200, $this->opened($this->maker));

		$this->unshare();
		self::assertNotContains($this->projectId, array_column($this->maker->ocs('GET', '/projects')['data'], 'id'));
		foreach ([
			['GET', ''], ['PUT', '', ['lockFiles' => false]], ['DELETE', ''], ['GET', '/members'], ['GET', '/links'], ['POST', '/links'], ['POST', '/archive'],
		] as $call) {
			self::assertSame(404, $this->maker->ocs($call[0], "/projects/{$this->projectId}{$call[1]}", $call[2] ?? [])['status'], "$call[0] $call[1]");
		}
		self::assertSame(404, $this->maker->ocs('GET', "/versions/{$this->versionId}/comments")['status']);
		self::assertSame([$this->ownerId], $this->listedOwners());

		// Nor is it theirs once deleted
		self::assertSame(200, $this->owner->ocs('DELETE', "/projects/{$this->projectId}")['status']);
		self::assertSame([], $this->maker->ocs('GET', '/deleted-projects')['data']['projects']);
		self::assertSame(404, $this->maker->ocs('POST', "/deleted-projects/{$this->projectId}/restore")['status']);
		self::assertSame(404, $this->maker->ocs('DELETE', "/deleted-projects/{$this->projectId}")['status']);
		self::assertSame(200, $this->owner->ocs('POST', "/deleted-projects/{$this->projectId}/restore")['status']);
	}

	public function testAFolderInTheTrashLeavesTheProjectWithItsOwner(): void {
		$this->owner->delete('Job');
		self::assertSame(200, $this->opened($this->owner));
		self::assertTrue($this->owner->ocs('GET', "/projects/{$this->projectId}")['data']['manages']);
		self::assertSame(404, $this->opened($this->maker));

		// Deleted for good, before the hourly scan and after it: a Project without a folder, still theirs (story 11)
		$this->owner->emptyTrash();
		self::assertSame([200, 404], [$this->opened($this->owner), $this->opened($this->maker)]);
		$this->scan();
		$left = $this->owner->ocs('GET', "/projects/{$this->projectId}");
		self::assertSame([200, null, true], [$left['status'], $left['data']['folderId'], $left['data']['manages']]);
		self::assertSame(404, $this->opened($this->maker));
	}

	public function testARecipientWhoMovesTheFolderHomeOwnsTheProjectOnlyIfTheyManagedIt(): void {
		$this->owner->mkdir('Job/Day');
		$this->owner->put('Job/Day/take.mp4', 'not really a video');
		$this->owner->ocs('DELETE', "/projects/{$this->projectId}");
		$this->owner->ocs('DELETE', "/deleted-projects/{$this->projectId}");
		$this->projectId = $this->owner->ocs('POST', '/projects', ['folderId' => $this->owner->fileId('Job/Day')])['data']['id'];
		$set = fn (string $level) => $this->owner->ocs('PUT', "/projects/{$this->projectId}/members", ['type' => 'user', 'principal' => $this->makerId, 'level' => $level, 'share' => false, 'approve' => false])['status'];
		self::assertSame(200, $set('none'));
		$folderId = $this->maker->fileId('Job/Day');
		$this->maker->move('Job/Day', 'Mine');
		self::assertSame($folderId, $this->maker->fileId('Mine'), 'the same folder to Nextcloud');
		foreach (['at once', 'after the hourly scan'] as $when) {
			self::assertSame([200, 404], [$this->opened($this->owner), $this->opened($this->maker)], $when);
			$this->scan();
		}
		// In the trash of whoever moved it, it stays whose it was
		$this->maker->delete('Mine');
		$this->scan();
		self::assertSame([200, 404], [$this->opened($this->owner), $this->opened($this->maker)]);
		$this->maker->restoreFromTrash('Mine');
		self::assertSame(200, $set('manage'));
		self::assertSame([404, 200], [$this->opened($this->owner), $this->opened($this->maker)], 'who manages it has the Project with its folder');
		self::assertSame(200, $this->maker->ocs('DELETE', "/projects/{$this->projectId}")['status']);
	}

	public function testTheProjectOfADeletedAccountDoesNotGoToWhomItIsKeptFromWithItsFolder(): void {
		$this->owner->mkdir('Job/Day');
		$this->owner->ocs('DELETE', "/projects/{$this->projectId}");
		$this->owner->ocs('DELETE', "/deleted-projects/{$this->projectId}");
		$this->projectId = $this->owner->ocs('POST', '/projects', ['folderId' => $this->owner->fileId('Job/Day')])['data']['id'];
		self::assertSame(200, $this->owner->ocs('PUT', "/projects/{$this->projectId}/members", ['type' => 'user', 'principal' => $this->makerId, 'level' => 'none', 'share' => false, 'approve' => false])['status']);
		$this->maker->move('Job/Day', 'Mine');
		self::assertSame(200, $this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->ownerId}")['status']);
		self::assertSame(404, $this->opened($this->maker));
		$this->scan();
		self::assertSame(404, $this->opened($this->maker));
	}

	public function testTheProjectSaysItHasAnOwnerWhoIsNoneOfItsMembers(): void {
		$this->maker->put('own.mp4', 'not really a video');
		self::assertSame(201, $this->maker->ocs('POST', '/assets', ['fileId' => $this->maker->fileId('own.mp4'), 'projectId' => $this->projectId])['status']);
		self::assertSame(200, $this->owner->ocs('PUT', "/projects/{$this->projectId}/members", ['type' => 'user', 'principal' => $this->makerId, 'level' => 'manage'])['status']);
		$this->owner->delete('Job');
		self::assertTrue($this->maker->ocs('GET', "/projects/{$this->projectId}")['data']['owned']);
		self::assertNotContains(true, array_column($this->maker->ocs('GET', "/projects/{$this->projectId}/members")['data'], 'owner'), 'the owner opens nothing of it now');
	}

	public function testAFolderAwayForAWhileMakesNobodyANewcomer(): void {
		$this->owner->put('other.mp4', 'not really a video');
		self::assertSame(201, $this->owner->ocs('POST', '/assets', ['fileId' => $this->owner->fileId('other.mp4'), 'projectId' => $this->projectId])['status']);
		$newcomers = fn (string $start): int => $this->owner->ocs('PUT', "/projects/{$this->projectId}", ['newcomers' => $start])['status'];
		self::assertSame(200, $newcomers('none'));

		$this->owner->delete('Job');
		self::assertSame(409, $newcomers('view'), 'who has the folder cannot be told now');
		$this->owner->ocs('GET', "/projects/{$this->projectId}/members");
		$this->owner->restoreFromTrash('Job');
		self::assertSame(200, $this->opened($this->maker), 'a Member from before the setting');

		$account = "/ocs/v2.php/cloud/users/{$this->ownerId}";
		self::assertSame(200, $this->admin->ocsForm('PUT', "$account/disable")['status']);
		try {
			$this->forgetLost();
		} finally {
			self::assertSame(200, $this->admin->ocsForm('PUT', "$account/enable")['status']);
		}
		self::assertSame(200, $this->opened($this->maker));
	}

	public function testAccessTakenAwayDoesNotComeBackWithAnArchive(): void {
		self::assertSame(200, $this->owner->ocs('POST', "/projects/{$this->projectId}/archive")['status']);
		$this->unshare();
		self::assertSame(404, $this->opened($this->maker), 'while a file is there, Files decides (ADR 0024)');

		$this->owner->delete('Job');
		$this->owner->emptyTrash();
		$this->scan();
		self::assertSame(404, $this->opened($this->maker), 'and having made the Project gives nothing once they are gone');
		self::assertSame(200, $this->owner->ocs('GET', "/versions/{$this->versionId}/comments")['status']);
		self::assertTrue($this->owner->ocs('GET', "/projects/{$this->projectId}")['data']['unarchives'], 'it stays with the folder\'s owner');
	}
}
