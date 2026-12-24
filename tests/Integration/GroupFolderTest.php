<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\TestCase;

/**
 * A Folder Project in a group folder (Team folders, the groupfolders app):
 * the folder's groups are Project Members as groups, and the Project has no
 * owner, so the last Member with Manage stays (ADR 0016). `make up` installs
 * the app.
 */
class GroupFolderTest extends TestCase {
	private NextcloudClient $admin;
	private int $folderId;
	private int $projectId;
	private string $team;
	private string $readers;
	private string $alice;
	private string $bob;
	private string $dana;
	private NextcloudClient $asAlice;
	private NextcloudClient $asBob;
	private NextcloudClient $asDana;
	/** @var list<string> */
	private array $users = [];
	/** @var list<string> */
	private array $groups = [];

	protected function setUp(): void {
		$this->admin = new NextcloudClient(
			getenv('DELIVER_TEST_URL') ?: 'http://localhost',
			getenv('DELIVER_TEST_USER') ?: 'admin',
			getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123',
		);
		$created = $this->admin->ocsForm('POST', '/apps/groupfolders/folders', ['mountpoint' => 'Team-' . bin2hex(random_bytes(4))]);
		if ($created['status'] !== 200) {
			self::markTestSkipped('The groupfolders app is not installed in this instance (make up enables it): ' . $created['status']);
		}
		$this->folderId = (int)$created['data']['id'];
		[$this->alice, $this->asAlice] = $this->user();
		[$this->bob, $this->asBob] = $this->user();
		[$this->dana, $this->asDana] = $this->user();
		$this->team = $this->group($this->alice, $this->bob);
		$this->readers = $this->group($this->dana);
		$this->giveFolder($this->team, 31);
		$this->giveFolder($this->readers, 1);

		$mount = $this->admin->ocsForm('GET', "/apps/groupfolders/folders/{$this->folderId}")['data']['mount_point'];
		$this->asAlice->mkdir("$mount/Cut");
		$this->asAlice->put("$mount/Cut/cut.mp4", 'not really a video');
		$project = $this->asAlice->ocs('POST', '/projects', ['folderId' => $this->asAlice->fileId("$mount/Cut")]);
		self::assertSame(201, $project['status'], json_encode($project['data']));
		$this->projectId = $project['data']['id'];
	}

	protected function tearDown(): void {
		if (!isset($this->folderId)) {
			return;
		}
		if (isset($this->projectId)) {
			$this->asAlice->deleteProject($this->projectId);
		}
		$this->admin->ocsForm('DELETE', "/apps/groupfolders/folders/{$this->folderId}");
		foreach ($this->users as $user) {
			$this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/$user");
		}
		foreach ($this->groups as $group) {
			$this->admin->ocsForm('DELETE', '/ocs/v2.php/cloud/groups/' . rawurlencode($group));
		}
	}

	/** @return array{string, NextcloudClient} */
	private function user(): array {
		$user = 'deliver-gf-' . bin2hex(random_bytes(4));
		$password = 'Member-' . bin2hex(random_bytes(8));
		$this->admin->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $user, 'password' => $password]);
		$this->admin->ocsForm('PUT', "/ocs/v2.php/cloud/users/$user", ['key' => 'language', 'value' => 'en']);
		$this->users[] = $user;
		return [$user, $this->admin->withUser($user, $password)];
	}

	private function group(string ...$members): string {
		$group = 'deliver-gf-group-' . bin2hex(random_bytes(4));
		$this->admin->ocsForm('POST', '/ocs/v2.php/cloud/groups', ['groupid' => $group]);
		$this->groups[] = $group;
		foreach ($members as $user) {
			$this->admin->ocsForm('POST', "/ocs/v2.php/cloud/users/$user/groups", ['groupid' => $group]);
		}
		return $group;
	}

	private function giveFolder(string $group, int $permissions): void {
		$base = "/apps/groupfolders/folders/{$this->folderId}/groups";
		self::assertSame(200, $this->admin->ocsForm('POST', $base, ['group' => $group])['status']);
		self::assertSame(200, $this->admin->ocsForm('POST', "$base/" . rawurlencode($group), ['permissions' => $permissions])['status']);
	}

	/** @return array<string, array<string, mixed>> */
	private function listed(?NextcloudClient $as = null): array {
		$listed = ($as ?? $this->asAlice)->ocs('GET', "/projects/{$this->projectId}/members");
		self::assertSame(200, $listed['status'], json_encode($listed['data']));
		$byId = [];
		foreach ($listed['data'] as $row) {
			$byId[$row['id']] = $row;
		}
		return $byId;
	}

	private function setLevel(string $type, string $principal, string $level, ?NextcloudClient $as = null, bool $share = false, bool $approve = false): array {
		return ($as ?? $this->asAlice)->ocs('PUT', "/projects/{$this->projectId}/members", [
			'type' => $type, 'principal' => $principal, 'level' => $level, 'share' => $share, 'approve' => $approve,
		]);
	}

	private function mount(): string {
		return $this->admin->ocsForm('GET', "/apps/groupfolders/folders/{$this->folderId}")['data']['mount_point'];
	}

	public function testTheFoldersGroupsAreListedAsGroups(): void {
		$listed = $this->listed();

		// The groups of the folder, each once, with what the folder gives them
		self::assertSame(['group', 'manage'], [$listed[$this->team]['type'], $listed[$this->team]['level']]);
		self::assertSame(['group', 'comment'], [$listed[$this->readers]['type'], $listed[$this->readers]['level']]);
		self::assertSame([true, false], [$listed[$this->team]['canShare'], $listed[$this->readers]['canShare']]);
		// Their people come in through them
		self::assertSame([$this->team], array_column($listed[$this->bob]['via'], 'id'));
		self::assertSame([$this->readers], array_column($listed[$this->dana]['via'], 'id'));
		// A group folder has no owner
		self::assertNotContains(true, array_column($listed, 'owner'));
	}

	public function testNobodyOwnsAProjectInAGroupFolder(): void {
		$listed = $this->listed();
		self::assertNotContains(true, array_column($listed, 'owner'));
		self::assertFalse($listed[$this->alice]['share'], 'Share is the owner\'s by default');
		self::assertFalse($listed[$this->bob]['share']);

		// Read access in the folder gives Comment, never Manage or Share
		$project = $this->asDana->ocs('GET', "/projects/{$this->projectId}");
		self::assertSame(200, $project['status']);
		self::assertSame(['comment', false], [$project['data']['access']['level'], $project['data']['access']['share']]);
		self::assertSame(403, $this->asDana->ocs('GET', "/projects/{$this->projectId}/members")['status']);
	}

	public function testTheLastMemberWithManageStays(): void {
		// Two people manage through the folder's group
		self::assertSame(200, $this->setLevel('user', $this->bob, 'view')['status']);
		$last = $this->setLevel('user', $this->alice, 'view');
		self::assertSame(409, $last['status'], 'the last Member with Manage cannot be lowered: ' . json_encode($last['data']));
		self::assertSame('manage', $this->listed()[$this->alice]['level']);
		self::assertNull($this->listed()[$this->alice]['stored'], 'and nothing was left behind');

		// Nor can the group they manage through be lowered under them
		$group = $this->setLevel('group', $this->team, 'view');
		self::assertSame(409, $group['status'], json_encode($group['data']));
		self::assertNull($this->listed()[$this->team]['stored']);

		// Another Member with Manage frees them
		self::assertSame(200, $this->setLevel('user', $this->bob, 'manage')['status']);
		self::assertSame(200, $this->setLevel('user', $this->alice, 'view')['status']);
		self::assertSame(409, $this->setLevel('user', $this->bob, 'comment', $this->asBob)['status'], 'bob is the last now');
	}

	public function testAFileGoesToTheGroupFoldersOwnTrashWhateverTheMembersTrashTakes(): void {
		$limit = fn (string $code) => exec('php -r ' . escapeshellarg('require "/var/www/html/lib/base.php"; \\OCP\\Server::get(\\OCP\\Config\\IUserConfig::class)->' . $code) . ' 2>&1', $output, $status);
		$limit("setValueString('{$this->alice}', 'files_trashbin', 'trashbin_size', '10');");
		self::assertSame([], $this->asAlice->ocs('GET', "/projects/{$this->projectId}/files")['data']['kept']);
		$assetId = $this->asAlice->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['id'];
		$deleted = $this->asAlice->ocs('DELETE', "/assets/$assetId/files");
		self::assertSame(200, $deleted['status'], json_encode($deleted['data']));
		$trash = $this->asAlice->request('PROPFIND', "/remote.php/dav/trashbin/{$this->alice}/trash", null, ['Depth: 1'])['body'];
		self::assertStringContainsString('cut.mp4', $trash);
	}

	public function testWhoNoLongerReachesTheFolderDoesNotKeepItManaged(): void {
		self::assertSame(200, $this->setLevel('user', $this->dana, 'manage')['status']);
		self::assertSame(200, $this->setLevel('user', $this->bob, 'view')['status']);
		// Dana leaves the folder's group, her entry stays
		self::assertSame(200, $this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->dana}/groups", ['groupid' => $this->readers])['status']);
		self::assertSame([false, 'manage'], [$this->listed()[$this->dana]['reaches'], $this->listed()[$this->dana]['level']]);

		$last = $this->setLevel('user', $this->alice, 'view');
		self::assertSame(409, $last['status'], 'a Member with Manage who no longer reaches the Project does not run it: ' . json_encode($last['data']));
	}

	public function testALevelForTheGroupReachesItsPeople(): void {
		self::assertSame(200, $this->setLevel('group', $this->readers, 'view')['status']);
		self::assertSame('view', $this->listed()[$this->dana]['level']);
		self::assertSame('view', $this->asDana->ocs('GET', "/projects/{$this->projectId}")['data']['access']['level']);
	}

	public function testAMemberWithManageGivesShareWhereNobodyOwnsTheProject(): void {
		self::assertSame(403, $this->asAlice->ocs('POST', "/projects/{$this->projectId}/links")['status'], 'nobody has it unasked');

		$given = $this->setLevel('user', $this->alice, 'manage', share: true, approve: true);
		self::assertSame([200, true], [$given['status'], $given['data']['share'] ?? null], json_encode($given['data']));
		self::assertSame(201, $this->asAlice->ocs('POST', "/projects/{$this->projectId}/links")['status']);
		// Files still bounds it
		self::assertSame(400, $this->setLevel('user', $this->dana, 'comment', share: true)['status']);
	}

	public function testAMemberWithManageGivesApproveWhereNobodyOwnsTheProject(): void {
		$reset = fn (string $type, string $id, NextcloudClient $as): array => $as->ocs('DELETE', "/projects/{$this->projectId}/members?type=$type&principal=$id");
		$approve = fn (NextcloudClient $as): ?bool => $as->ocs('GET', "/projects/{$this->projectId}")['data']['access']['approve'] ?? null;
		self::assertSame(200, $this->setLevel('user', $this->bob, 'view')['status']);
		self::assertSame(200, $this->setLevel('group', $this->team, 'manage')['status']);
		self::assertFalse($approve($this->asAlice), 'nobody has it now');

		// Taking an entry back gives it, to somebody else and to themselves
		self::assertSame(200, $reset('user', $this->bob, $this->asAlice)['status']);
		self::assertSame(200, $reset('group', $this->team, $this->asBob)['status']);
		self::assertSame([true, true], [$approve($this->asAlice), $approve($this->asBob)]);

		// And so does setting one
		self::assertSame(200, $this->setLevel('group', $this->team, 'manage')['status']);
		self::assertSame(200, $this->setLevel('user', $this->dana, 'comment', approve: true)['status']);
		self::assertSame(200, $this->setLevel('user', $this->alice, 'manage', approve: true)['status']);
		self::assertSame([true, true], [$approve($this->asDana), $approve($this->asAlice)]);
	}

	public function testWhoMadeItIsAMemberLikeAnyOther(): void {
		self::assertSame(200, $this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->alice}/groups", ['groupid' => $this->team])['status']);
		self::assertSame(404, $this->asAlice->ocs('GET', "/projects/{$this->projectId}")['status']);
		self::assertSame(200, $this->asBob->ocs('GET', "/projects/{$this->projectId}")['status']);
		$this->asBob->deleteProject($this->projectId);
	}

	/** Runs PHP inside this Nextcloud and returns what it prints */
	private function inNextcloud(string $code): string {
		exec('php -r ' . escapeshellarg('require "/var/www/html/lib/base.php"; \\OCP\\Server::get(\\OCP\\App\\IAppManager::class)->loadApp("deliver"); ' . $code) . ' 2>&1', $output, $status);
		self::assertSame(0, $status, implode("\n", $output));
		return implode("\n", $output);
	}

	/** The admin deletes the Team folder with all in it, and the hourly scan runs */
	private function deleteFolder(bool $scan = true): void {
		self::assertSame(200, $this->admin->ocsForm('DELETE', "/apps/groupfolders/folders/{$this->folderId}")['status']);
		if ($scan) {
			$this->scan();
		}
	}

	private function scan(): void {
		$this->inNextcloud('\\OCP\\Server::get(\\OCA\\Deliver\\Service\\ProjectService::class)->scanAll();');
	}

	/** Puts a file of the Member's own into the Project, which stays when the folder goes */
	private function addOwnFile(NextcloudClient $as): void {
		$as->put('own.mp4', 'not really a video');
		$added = $as->ocs('POST', '/assets', ['fileId' => $as->fileId('own.mp4'), 'projectId' => $this->projectId]);
		self::assertSame(201, $added['status'], json_encode($added['data']));
	}

	private function leaveTeam(string $uid): void {
		self::assertSame(200, $this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/$uid/groups", ['groupid' => $this->team])['status']);
	}

	/** @return array{int, ?string, ?bool} how the Project answers, with the level and Share they have */
	private function has(NextcloudClient $as): array {
		$project = $as->ocs('GET', "/projects/{$this->projectId}");
		return [$project['status'], $project['data']['access']['level'] ?? null, $project['data']['access']['share'] ?? null];
	}

	public function testOnceItsFolderIsGoneTheProjectGoesToAMemberWhoReachesWhatIsLeft(): void {
		$this->addOwnFile($this->asBob);
		self::assertSame(200, $this->setLevel('user', $this->bob, 'manage', share: true, approve: true)['status']);
		self::assertSame(201, $this->asBob->ocs('POST', "/projects/{$this->projectId}/links")['status']);
		$this->leaveTeam($this->alice);
		self::assertSame(404, $this->has($this->asAlice)[0]);

		$this->deleteFolder(scan: false);
		self::assertSame(404, $this->has($this->asAlice)[0], 'whoever made it is no Member any more');
		$this->scan();
		self::assertSame(404, $this->has($this->asAlice)[0]);
		self::assertSame(404, $this->asAlice->ocs('GET', "/projects/{$this->projectId}/links")['status']);
		self::assertSame([200, 'manage', true], $this->has($this->asBob));
		self::assertCount(1, $this->asBob->ocs('GET', "/projects/{$this->projectId}/links")['data']['links']);
		self::assertSame([$this->bob], array_column(array_filter($this->listed($this->asBob), static fn (array $row) => $row['owner']), 'id'));
		$this->asBob->deleteProject($this->projectId);
	}

	private function share(NextcloudClient $from, string $path, string $with, int $permissions): void {
		$shared = $from->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', [
			'path' => "/$path", 'shareType' => 0, 'shareWith' => $with, 'permissions' => $permissions,
		]);
		self::assertSame(200, $shared['status'], json_encode($shared['data']));
	}

	public function testHavingMadeTheProjectGivesNothingOnceItsFolderIsGone(): void {
		$this->addOwnFile($this->asBob);
		self::assertSame(200, $this->setLevel('user', $this->bob, 'manage', share: true, approve: true)['status']);
		self::assertSame(201, $this->asBob->ocs('POST', "/projects/{$this->projectId}/links")['status']);
		$this->leaveTeam($this->alice);
		$this->share($this->asBob, 'own.mp4', $this->alice, 1);
		self::assertSame([200, 'comment', false], $this->has($this->asAlice));

		$this->deleteFolder();
		self::assertSame([200, 'comment', false], $this->has($this->asAlice));
		self::assertSame(403, $this->asAlice->ocs('GET', "/projects/{$this->projectId}/links")['status']);
		self::assertSame([200, 'manage', true], $this->has($this->asBob));
		$this->asBob->deleteProject($this->projectId);
	}

	public function testOnceItsFolderIsGoneAnEntryWithManageComesBeforeOwningAFile(): void {
		$this->addOwnFile($this->asAlice);
		$this->share($this->asAlice, 'own.mp4', $this->bob, 1);
		self::assertSame(200, $this->setLevel('user', $this->bob, 'manage')['status']);
		$this->deleteFolder();
		self::assertSame([200, 'manage', true], $this->has($this->asBob));
		self::assertSame([200, 'comment', false], $this->has($this->asAlice));
		$this->asBob->deleteProject($this->projectId);
	}

	public function testWithFilesOfSeveralPeopleLeftItIsNobodysAndItsLinksAreClosed(): void {
		$this->addOwnFile($this->asBob);
		$this->addOwnFile($this->asAlice);
		self::assertSame(200, $this->setLevel('user', $this->alice, 'manage', share: true, approve: true)['status']);
		$token = $this->asAlice->ocs('POST', "/projects/{$this->projectId}/links")['data']['token'];
		self::assertSame(200, $this->asAlice->ocs('DELETE', "/projects/{$this->projectId}/members?type=user&principal={$this->alice}")['status']);
		$opened = static fn () => (new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $token))->call('GET', '/api/assets')['status'];
		self::assertSame(200, $opened());
		self::assertSame(200, $this->setLevel('group', $this->team, 'manage', share: true, approve: true)['status']);

		$this->deleteFolder();
		foreach ([$this->asAlice, $this->asBob] as $as) {
			self::assertSame([200, 'comment', false], $this->has($as));
			self::assertSame(403, $as->ocs('GET', "/projects/{$this->projectId}/links")['status']);
			self::assertSame(403, $as->ocs('DELETE', "/projects/{$this->projectId}")['status']);
			$asset = $as->ocs('GET', '/files/' . $as->fileId('own.mp4') . '/asset')['data'];
			self::assertSame(403, $as->ocs('PUT', "/assets/{$asset['assetId']}", ['name' => 'Mine'])['status'], 'nor by having the file');
		}
		self::assertSame(404, $opened(), 'nobody could close it');

		// Once the files left are one person's, it is theirs, and with it the links
		$this->asBob->delete('own.mp4');
		$this->scan();
		self::assertSame([200, 'comment', false], $this->has($this->asAlice), 'in the trash it is still somebody else\'s');
		$this->asBob->emptyTrash();
		$this->scan();
		self::assertSame([200, 'manage', true], $this->has($this->asAlice));
		self::assertSame(200, $opened());
		$this->asAlice->deleteProject($this->projectId);
	}

	public function testADeletedAssetOutlastsTheFolderAndMakesNobodyTheOwner(): void {
		$this->addOwnFile($this->asBob);
		$asset = $this->asBob->ocs('GET', '/files/' . $this->asBob->fileId('own.mp4') . '/asset')['data'];
		self::assertSame(201, $this->asBob->ocs('POST', "/versions/{$asset['versionId']}/comments", ['inFrame' => 1, 'body' => 'logo late'])['status']);
		self::assertSame(200, $this->asBob->ocs('DELETE', "/assets/{$asset['assetId']}/files")['status']);
		$this->deleteFolder();
		$comments = fn () => $this->inNextcloud("echo \\OCP\\Server::get(\\OCP\\IDBConnection::class)->executeQuery('SELECT COUNT(*) FROM *PREFIX*deliver_comments WHERE version_id = {$asset['versionId']}')->fetchOne();");
		self::assertSame('1', $comments(), 'a Deleted Asset goes when its own time is up');
		self::assertSame([404, 404], [$this->has($this->asBob)[0], $this->has($this->asAlice)[0]]);

		// Its file back among Bob's own, all that is left is his
		$this->asBob->restoreFromTrash('own.mp4');
		$this->scan();
		self::assertSame([200, 'manage', true], $this->has($this->asBob));
		self::assertSame(200, $this->asBob->ocs('POST', "/deleted-assets/{$asset['assetId']}/restore")['status']);
		self::assertSame(['logo late'], array_column($this->asBob->ocs('GET', "/versions/{$asset['versionId']}/comments")['data']['comments'], 'body'));
		$this->asBob->deleteProject($this->projectId);
	}

	public function testADisabledAccountDoesNotBecomeTheOwner(): void {
		$this->addOwnFile($this->asBob);
		$this->share($this->asBob, 'own.mp4', $this->dana, 1);
		self::assertSame(200, $this->setLevel('user', $this->dana, 'manage')['status']);
		self::assertSame(200, $this->admin->ocsForm('PUT', "/ocs/v2.php/cloud/users/{$this->dana}/disable")['status']);
		$this->deleteFolder();
		self::assertSame([200, 'manage', true], $this->has($this->asBob));
		$this->asBob->deleteProject($this->projectId);
	}

	public function testOnceItsFolderIsGoneWhoeverIsLeftManagesTheProjectOfADeletedAccount(): void {
		$this->addOwnFile($this->asBob);
		self::assertSame(200, $this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->alice}")['status']);
		$this->deleteFolder();
		self::assertSame([200, 'manage', true], $this->has($this->asBob));
		$this->asBob->deleteProject($this->projectId);
	}

	public function testAFileSharedToWriteDoesNotMakeItsRecipientTheOwner(): void {
		[$guest, $asGuest] = $this->user();
		$this->addOwnFile($this->asBob);
		self::assertSame(200, $this->asBob->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', [
			'path' => '/own.mp4', 'shareType' => 0, 'shareWith' => $guest, 'permissions' => 19,
		])['status']);
		self::assertSame(200, $this->has($asGuest)[0]);
		$this->leaveTeam($this->alice);
		// Bob, whose file it is, is lowered by someone else of the team, who leaves then
		[$eva, $asEva] = $this->user();
		$this->admin->ocsForm('POST', "/ocs/v2.php/cloud/users/$eva/groups", ['groupid' => $this->team]);
		self::assertSame(200, $this->setLevel('user', $this->bob, 'comment', $asEva)['status']);
		$this->deleteFolder();
		self::assertSame([200, 'comment', false], $this->has($asGuest));
		self::assertSame([200, 'comment', false], $this->has($this->asBob), 'nobody owns it, and it waits');
		// Nobody manages it either, so its files stay in it, whoever writes them (ADR 0016)
		$elsewhere = $asGuest->ocs('POST', '/projects', ['name' => 'Elsewhere'])['data']['id'];
		foreach ([0, $elsewhere] as $projectId) {
			self::assertSame(403, $asGuest->ocs('POST', '/assets', ['fileId' => $asGuest->fileId('own.mp4'), 'projectId' => $projectId, 'newAsset' => true])['status']);
		}
		self::assertSame(200, $this->has($asGuest)[0]);
		$asGuest->deleteProject($elsewhere);
	}

	public function testOfSeveralManagersTheOneSetFirstGetsTheProject(): void {
		[$guest] = $this->user();
		$this->addOwnFile($this->asBob);
		foreach ([$guest, $this->dana] as $uid) {
			self::assertSame(200, $this->asBob->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', [
				'path' => '/own.mp4', 'shareType' => 0, 'shareWith' => $uid, 'permissions' => 1,
			])['status']);
		}
		$order = [$guest, $this->dana];
		rsort($order);
		foreach ($order as $uid) {
			self::assertSame(200, $this->setLevel('user', $uid, 'manage', $this->asBob)['status']);
		}
		$this->leaveTeam($this->alice);
		$this->deleteFolder();
		$owner = $this->inNextcloud("echo \\OCP\\Server::get(\\OCP\\IDBConnection::class)->executeQuery('SELECT owner_uid FROM *PREFIX*deliver_projects WHERE id = {$this->projectId}')->fetchOne();");
		self::assertSame($order[0], $owner);
	}

	public function testAProjectWithNothingLeftGoesWithItsFolder(): void {
		$this->deleteFolder();
		self::assertSame('0', $this->inNextcloud("echo \\OCP\\Server::get(\\OCP\\IDBConnection::class)->executeQuery('SELECT COUNT(*) FROM *PREFIX*deliver_projects WHERE id = {$this->projectId}')->fetchOne();"));
	}

	public function testAnArchivedProjectWhoseFolderIsGoneIsOnlyRead(): void {
		$versionId = $this->asBob->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['versions'][0]['id'];
		self::assertSame(200, $this->asBob->ocs('POST', "/projects/{$this->projectId}/archive")['status']);
		$this->leaveTeam($this->alice);
		$this->deleteFolder();
		self::assertSame(404, $this->has($this->asAlice)[0], 'having made it gives nothing back');
		self::assertSame([200, 'view', false], $this->has($this->asBob), 'whoever archived it still reads it (ADR 0024)');
		self::assertSame(200, $this->asBob->ocs('GET', "/versions/$versionId/comments")['status']);
		self::assertSame(403, $this->asBob->ocs('DELETE', "/projects/{$this->projectId}/archive")['status']);
		self::assertSame(403, $this->asBob->ocs('DELETE', "/projects/{$this->projectId}")['status']);
	}

	public function testAnArchivedProjectIsNotTheirsWhoLostItBeforeItsFolderWent(): void {
		self::assertSame(200, $this->setLevel('group', $this->team, 'manage', approve: true)['status']);
		self::assertSame(200, $this->asAlice->ocs('POST', "/projects/{$this->projectId}/archive")['status']);
		self::assertSame(200, $this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->alice}")['status']);
		$this->leaveTeam($this->bob);
		self::assertSame(404, $this->has($this->asBob)[0]);
		$this->deleteFolder();
		self::assertSame(404, $this->has($this->asBob)[0]);
		self::assertSame(404, $this->asBob->ocs('DELETE', "/projects/{$this->projectId}/archive")['status']);
	}

	public function testAnArchivedProjectIsNotForWhomTheScanFindsWithoutItsFolder(): void {
		self::assertSame(200, $this->setLevel('user', $this->bob, 'manage')['status']);
		self::assertSame(200, $this->asAlice->ocs('POST', "/projects/{$this->projectId}/archive")['status']);
		$this->leaveTeam($this->bob);
		$this->inNextcloud('\\OCP\\Server::get(\\OCA\\Deliver\\Service\\ProjectMembers::class)->forgetLostAll();');
		// A group folder an admin deletes goes without a word from Files
		$this->deleteFolder();
		self::assertSame(200, $this->has($this->asAlice)[0], 'who archived it reads it');
		self::assertSame(404, $this->has($this->asBob)[0]);
	}

	public function testAnArchivedProjectIsNotUnarchivedByWhoLostItsFolder(): void {
		foreach ([$this->alice, $this->bob] as $uid) {
			self::assertSame(200, $this->setLevel('user', $uid, 'manage')['status']);
		}
		self::assertSame(['kept' => []], $this->asAlice->ocs('POST', "/projects/{$this->projectId}/archive", ['trashFiles' => true])['data']);
		self::assertTrue($this->asBob->ocs('GET', "/projects/{$this->projectId}")['data']['unarchives'], 'the folder is still there');
		$this->leaveTeam($this->bob);
		$this->inNextcloud('\\OCP\\Server::get(\\OCA\\Deliver\\Service\\ProjectMembers::class)->forgetLostAll();');

		foreach (['with the folder there', 'and once it is gone'] as $when) {
			self::assertSame(404, $this->asBob->ocs('GET', "/projects/{$this->projectId}")['status'], $when);
			self::assertSame(404, $this->asBob->ocs('DELETE', "/projects/{$this->projectId}/archive")['status'], $when);
			self::assertSame(404, $this->asBob->ocs('DELETE', "/projects/{$this->projectId}")['status'], $when);
			$this->asAlice->delete($this->mount() . '/Cut');
		}
		self::assertSame(200, $this->asAlice->ocs('DELETE', "/projects/{$this->projectId}/archive")['status']);
	}

	public function testAnArchivedProjectWithAFileLeftGoesToItsOwnerToo(): void {
		$this->addOwnFile($this->asBob);
		self::assertSame(200, $this->asBob->ocs('POST', "/projects/{$this->projectId}/archive")['status']);
		$this->deleteFolder();
		self::assertSame([200, 'view', false], $this->has($this->asBob));
		self::assertSame(200, $this->asBob->ocs('DELETE', "/projects/{$this->projectId}/archive")['status']);
		self::assertSame([200, 'manage', true], $this->has($this->asBob));
		$this->asBob->deleteProject($this->projectId);
	}

	public function testWhoLostTheFolderChangesNoDeletedProject(): void {
		self::assertSame(200, $this->setLevel('user', $this->bob, 'manage')['status']);
		self::assertSame(200, $this->asBob->ocs('DELETE', "/projects/{$this->projectId}")['status']);
		self::assertSame([$this->projectId], array_column($this->asBob->ocs('GET', '/deleted-projects')['data']['projects'], 'id'));
		$this->leaveTeam($this->bob);
		self::assertSame([], $this->asBob->ocs('GET', '/deleted-projects')['data']['projects']);
		self::assertSame(404, $this->asBob->ocs('POST', "/deleted-projects/{$this->projectId}/restore")['status']);
		self::assertSame(404, $this->asBob->ocs('DELETE', "/deleted-projects/{$this->projectId}")['status']);
		self::assertSame(200, $this->asAlice->ocs('POST', "/deleted-projects/{$this->projectId}/restore")['status']);
	}

	public function testWhoManagedADeletedProjectByAnEntryRestoresItWithItsFolderInTheTrash(): void {
		foreach ([$this->alice, $this->bob] as $uid) {
			self::assertSame(200, $this->setLevel('user', $uid, 'manage')['status']);
		}
		self::assertSame(200, $this->asAlice->ocs('DELETE', "/projects/{$this->projectId}")['status']);
		$this->leaveTeam($this->bob);
		self::assertSame(204, $this->asAlice->davStatus('DELETE', $this->mount() . '/Cut'));
		$this->scan();
		self::assertSame(404, $this->asBob->ocs('POST', "/deleted-projects/{$this->projectId}/restore")['status']);
		self::assertSame(404, $this->asBob->ocs('DELETE', "/deleted-projects/{$this->projectId}")['status']);
		self::assertSame([$this->projectId], array_column($this->asAlice->ocs('GET', '/deleted-projects')['data']['projects'], 'id'));
		self::assertSame(200, $this->asAlice->ocs('POST', "/deleted-projects/{$this->projectId}/restore")['status']);
	}

	public function testMovingTheFolderHomeGivesNothingToWhomTheProjectIsKeptFrom(): void {
		$this->addOwnFile($this->asBob);
		self::assertSame(200, $this->setLevel('user', $this->alice, 'manage', share: true, approve: true)['status']);
		self::assertSame(200, $this->setLevel('user', $this->bob, 'none')['status']);
		$this->asBob->move($this->mount() . '/Cut', 'Mine');
		foreach (['at once', 'after the hourly scan'] as $when) {
			self::assertSame([404, null, null], $this->has($this->asBob), $when);
			self::assertSame(404, $this->asBob->ocs('GET', "/projects/{$this->projectId}/links")['status'], $when);
			$this->scan();
		}

		// Nor does it to whom Bob passes the folder on: nobody manages the Project now, but who opens it reads it as Files gives it
		[$guest, $asGuest] = $this->user();
		$this->share($this->asBob, 'Mine', $guest, 31);
		self::assertSame([200, 'comment', false], $this->has($asGuest));
		// Alice, who was given Manage, still opens a file of it then, and has the Project instead
		$this->share($this->asBob, 'own.mp4', $this->alice, 1);
		$this->scan();
		self::assertSame([200, 'manage', true], $this->has($this->asAlice));
		self::assertSame(404, $this->has($this->asBob)[0]);
	}

	public function testWhoManagesTheProjectOwnsItWithTheFolderAmongTheirOwn(): void {
		self::assertSame(200, $this->asAlice->ocs('PUT', "/projects/{$this->projectId}", ['newcomers' => 'none'])['status']);
		$this->asBob->move($this->mount() . '/Cut', 'Mine');
		self::assertSame([200, 'manage', true], $this->has($this->asBob), 'a Member before newcomers started with None');
		$this->scan();
		self::assertSame([200, 'manage', true], $this->has($this->asBob));
		self::assertSame(404, $this->has($this->asAlice)[0]);
		$this->asBob->deleteProject($this->projectId);
	}

	public function testAFolderSharedOnHasNoOwnerForItsRecipientEither(): void {
		[$guest, $asGuest] = $this->user();
		$shared = $this->asAlice->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', [
			'path' => '/' . $this->mount() . '/Cut', 'shareType' => 0, 'shareWith' => $guest, 'permissions' => 31,
		]);
		self::assertSame(200, $shared['status'], json_encode($shared['data']));
		self::assertSame('manage', $asGuest->ocs('GET', "/projects/{$this->projectId}")['data']['access']['level'] ?? null);
		self::assertNotContains(true, array_column($this->listed($asGuest), 'owner'));
		self::assertSame(200, $this->setLevel('user', $this->alice, 'view', $asGuest)['status']);
	}

	public function testAReadersCommentLocksTheFile(): void {
		$path = $this->mount() . '/Cut/cut.mp4';
		$versionId = $this->asDana->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['versions'][0]['id'];
		$comment = $this->asDana->ocs('POST', "/versions/$versionId/comments", ['inFrame' => 1, 'body' => 'warmer please']);
		self::assertSame(201, $comment['status']);
		self::assertSame('Deliver', $this->asAlice->lockedBy($path));
		self::assertSame(423, $this->asAlice->davStatus('PUT', $path, 'another cut'));
		self::assertSame(200, $this->asDana->ocs('DELETE', "/comments/{$comment['data']['id']}")['status']);
		self::assertNull($this->asAlice->lockedBy($path));
	}

	public function testAFileInTheFoldersTrashIsMissing(): void {
		$this->asAlice->delete($this->mount() . '/Cut/cut.mp4');
		$versions = fn () => $this->asBob->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['versions'] ?? [];
		self::assertSame(['missing'], array_column($versions(), 'state'));
		self::assertSame(['missing'], array_column($versions(), 'state'), 'looked at again on every read');
	}

	public function testTheProjectOutlastsTheAccountThatMadeIt(): void {
		// Nobody else has opened the folder yet, so Nextcloud knows of no one who has it
		[$eva, $asEva] = $this->user();
		[$carl, $asCarl] = $this->user();
		$group = $this->group($eva, $carl);
		$created = $this->admin->ocsForm('POST', '/apps/groupfolders/folders', ['mountpoint' => 'Team-' . bin2hex(random_bytes(4))]);
		$folderId = (int)$created['data']['id'];
		$mount = $created['data']['mount_point'];
		try {
			$base = "/apps/groupfolders/folders/$folderId/groups";
			$this->admin->ocsForm('POST', $base, ['group' => $group]);
			$asEva->mkdir("$mount/Job");
			$asEva->put("$mount/Job/cut.mp4", 'not really a video');
			$project = $asEva->ocs('POST', '/projects', ['folderId' => $asEva->fileId("$mount/Job")]);
			self::assertSame(201, $project['status'], json_encode($project['data']));
			$id = $project['data']['id'];
			$versionId = $asEva->ocs('GET', "/projects/$id")['data']['assets'][0]['versions'][0]['id'];
			self::assertSame(201, $asEva->ocs('POST', "/versions/$versionId/comments", ['inFrame' => 1, 'body' => 'logo late'])['status']);

			self::assertSame(200, $this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/$eva")['status']);
			self::assertSame('manage', $asCarl->ocs('GET', "/projects/$id")['data']['access']['level'] ?? null);
			self::assertSame('logo late', $asCarl->ocs('GET', "/versions/$versionId/comments")['data']['comments'][0]['body'] ?? null);
			$asCarl->deleteProject($id);
		} finally {
			$this->admin->ocsForm('DELETE', "/apps/groupfolders/folders/$folderId");
		}
	}

	private function versionId(): int {
		return $this->asAlice->ocs('GET', "/projects/{$this->projectId}")['data']['assets'][0]['versions'][0]['id'];
	}

	/** @return list<string> who can be mentioned on the Version, as this Member sees them, sorted */
	private function members(NextcloudClient $as, ?int $versionId = null): array {
		$members = $as->ocs('GET', '/versions/' . ($versionId ?? $this->versionId()) . '/members');
		self::assertSame(200, $members['status'], json_encode($members['data']));
		return self::sorted(...array_column($members['data'], 'id'));
	}

	/** @return list<string> */
	private static function sorted(string ...$uids): array {
		sort($uids);
		return $uids;
	}

	/** @return list<string> what Deliver notified them of */
	private function notified(NextcloudClient $as): array {
		$listed = $as->ocsForm('GET', '/ocs/v2.php/apps/notifications/api/v2/notifications')['data'];
		return array_values(array_column(array_filter($listed, static fn (array $each) => $each['app'] === 'deliver'), 'subject'));
	}

	private function comment(NextcloudClient $as, string $body): void {
		$comment = $as->ocs('POST', "/versions/{$this->versionId()}/comments", ['inFrame' => 1, 'body' => $body]);
		self::assertSame(201, $comment['status'], json_encode($comment['data']));
	}

	/** Sets Advanced permissions on a file or folder, for a user or a group: those of the mask, reading unless told otherwise */
	private function rule(int $fileId, string $type, string $id, int $permissions, int $mask = 1): void {
		$this->inNextcloud(sprintf(
			'\\OCP\\Server::get(\\OCA\\GroupFolders\\ACL\\RuleManager::class)->saveRule(new \\OCA\\GroupFolders\\ACL\\Rule(new \\OCA\\GroupFolders\\ACL\\UserMapping\\UserMapping("%s", "%s"), %d, %d, %d));',
			$type, $id, $fileId, $mask, $permissions,
		));
	}

	public function testItsPeopleAreToldAndMentioned(): void {
		// Bob has not opened the folder yet, so Nextcloud knows of no mount of his
		self::assertSame(self::sorted($this->alice, $this->bob, $this->dana), $this->members($this->asDana));

		$this->comment($this->asDana, "@{$this->bob} warmer please");
		self::assertCount(1, $this->notified($this->asAlice));
		self::assertStringContainsString('commented', $this->notified($this->asAlice)[0]);
		self::assertCount(1, $this->notified($this->asBob));
		self::assertStringContainsString('mentioned you', $this->notified($this->asBob)[0]);
		self::assertSame([], $this->notified($this->asDana), 'not of what they do themselves');
		$comment = $this->asAlice->ocs('GET', "/versions/{$this->versionId()}/comments")['data']['comments'][0];
		self::assertSame([$this->bob], array_keys($comment['mentions']));
	}

	public function testWhoReachesItByAShareReachesItsPeople(): void {
		[$guest, $asGuest] = $this->user();
		$this->share($this->asAlice, $this->mount() . '/Cut', $guest, 1);
		self::assertSame(self::sorted($this->alice, $this->bob, $this->dana, $guest), $this->members($asGuest));
		$this->comment($asGuest, 'warmer please');
		self::assertCount(1, $this->notified($this->asBob));
	}

	public function testWhoHasNoAccessToItIsNotToldOfIt(): void {
		// None in the Project, a disabled account, and one who left the group after opening the folder
		[$carl] = $this->user();
		[$eva, $asEva] = $this->user();
		foreach ([$carl, $eva] as $uid) {
			$this->admin->ocsForm('POST', "/ocs/v2.php/cloud/users/$uid/groups", ['groupid' => $this->team]);
		}
		self::assertSame(200, $asEva->ocs('GET', "/projects/{$this->projectId}")['status']);
		self::assertSame(self::sorted($this->alice, $this->bob, $this->dana, $carl, $eva), $this->members($this->asAlice));

		self::assertSame(200, $this->setLevel('user', $this->dana, 'none')['status']);
		self::assertSame(200, $this->admin->ocsForm('PUT', "/ocs/v2.php/cloud/users/$carl/disable")['status']);
		$this->leaveTeam($eva);
		self::assertSame(self::sorted($this->alice, $this->bob), $this->members($this->asAlice));
		$this->comment($this->asAlice, "@{$this->dana} @$eva warmer please");
		self::assertSame([[], []], [$this->notified($this->asDana), $this->notified($asEva)]);
		self::assertCount(1, $this->notified($this->asBob));
	}

	public function testAGroupThatMayNotReadIsNotToldOfIt(): void {
		// Bob is in both groups: one that may is enough
		$this->admin->ocsForm('POST', "/ocs/v2.php/cloud/users/{$this->bob}/groups", ['groupid' => $this->readers]);
		self::assertSame(200, $this->admin->ocsForm('POST', "/apps/groupfolders/folders/{$this->folderId}/groups/" . rawurlencode($this->readers), ['permissions' => 0])['status']);
		self::assertSame(self::sorted($this->alice, $this->bob), $this->members($this->asAlice));
	}

	public function testAdvancedPermissionsDecideWhoIsToldOfAFile(): void {
		[$eva, $asEva] = $this->user();
		$this->admin->ocsForm('POST', "/ocs/v2.php/cloud/users/$eva/groups", ['groupid' => $this->readers]);
		self::assertSame(200, $this->admin->ocsForm('POST', "/apps/groupfolders/folders/{$this->folderId}/acl", ['acl' => 1])['status']);
		self::assertSame(self::sorted($this->alice, $this->bob, $this->dana, $eva), $this->members($this->asAlice), 'no rule yet');

		// The folder is kept from the group, and given back to one of it
		$folder = $this->asAlice->fileId($this->mount() . '/Cut');
		$this->rule($folder, 'group', $this->readers, 0);
		$this->rule($folder, 'user', $eva, 1);
		self::assertSame(200, $asEva->ocs('GET', "/projects/{$this->projectId}")['status']);
		self::assertSame(404, $this->has($this->asDana)[0]);
		self::assertSame(self::sorted($this->alice, $this->bob, $eva), $this->members($this->asAlice));
		// And the file from one more
		$this->rule($this->asAlice->fileId($this->mount() . '/Cut/cut.mp4'), 'user', $this->bob, 0);
		$this->comment($this->asAlice, "@{$this->dana} @{$this->bob} warmer please");
		self::assertSame([[], []], [$this->notified($this->asDana), $this->notified($this->asBob)]);
		self::assertCount(1, $this->notified($asEva));
	}

	public function testABackgroundJobFindsThePeopleWhomeverTheFileIsKeptFrom(): void {
		self::assertSame(200, $this->asDana->ocs('GET', "/projects/{$this->projectId}")['status']);
		self::assertSame(200, $this->admin->ocsForm('POST', "/apps/groupfolders/folders/{$this->folderId}/acl", ['acl' => 1])['status']);
		$fileId = $this->asAlice->fileId($this->mount() . '/Cut/cut.mp4');
		$found = fn (): array => $this->foundInBackground($fileId);
		foreach ([[$this->alice, $this->bob], [$this->bob, $this->dana]] as [$kept, $other]) {
			$this->rule($fileId, 'user', $kept, 0);
			self::assertSame(array_values(array_diff(self::sorted($this->alice, $this->bob, $this->dana), [$kept])), $found());
			$this->rule($fileId, 'user', $kept, 1);
		}
	}

	/** @return list<string> the Members of a file as a background job finds them, sorted */
	private function foundInBackground(int $fileId): array {
		return self::sorted(...json_decode($this->inNextcloud("echo json_encode(\\OCP\\Server::get(\\OCA\\Deliver\\Service\\Members::class)->of($fileId));"), true));
	}

	public function testABackgroundJobCountsNobodyInForHavingTheFolder(): void {
		// Alice is the one Nextcloud knows to have it, so hers is the copy that is found
		$fileId = $this->asAlice->fileId($this->mount() . '/Cut/cut.mp4');
		self::assertSame(200, $this->admin->ocsForm('PUT', "/ocs/v2.php/cloud/users/{$this->alice}/disable")['status']);
		$found = $this->foundInBackground($fileId);
		self::assertSame(200, $this->admin->ocsForm('PUT', "/ocs/v2.php/cloud/users/{$this->alice}/enable")['status']);
		self::assertSame(self::sorted($this->bob, $this->dana), $found);

		$groups = "/apps/groupfolders/folders/{$this->folderId}/groups";
		self::assertSame(200, $this->admin->ocsForm('POST', "$groups/" . rawurlencode($this->readers), ['permissions' => 31])['status']);
		self::assertSame(200, $this->admin->ocsForm('POST', "$groups/" . rawurlencode($this->team), ['permissions' => 0])['status']);
		self::assertSame([$this->dana], $this->foundInBackground($fileId));
		// A share of it lets her in whatever her group may
		$this->share($this->asDana, $this->mount() . '/Cut', $this->alice, 1);
		self::assertSame(self::sorted($this->alice, $this->dana), $this->foundInBackground($fileId));
	}

	public function testAProcessThatRunsOnTellsNobodyWhoLeftMeanwhile(): void {
		$fileId = $this->asAlice->fileId($this->mount() . '/Cut/cut.mp4');
		$found = json_decode($this->inNextcloud(
			"\$of = fn () => \\OCP\\Server::get(\\OCA\\Deliver\\Service\\Members::class)->of($fileId); \$before = \$of();"
			. " \\OCP\\Server::get(\\OCP\\IGroupManager::class)->get('{$this->team}')->removeUser(\\OCP\\Server::get(\\OCP\\IUserManager::class)->get('{$this->bob}'));"
			. ' echo json_encode([$before, $of()]);',
		), true);
		self::assertSame([self::sorted($this->alice, $this->bob, $this->dana), self::sorted($this->alice, $this->dana)], array_map(static fn (array $each) => self::sorted(...$each), $found));
	}

	public function testWhereNobodyReadsByDefaultWhoManagesTheRulesGivesNobodyMore(): void {
		[$manager, $asManager] = $this->user();
		[$editor, $asEditor] = $this->user();
		[$other, $asOther] = $this->user();
		$created = $this->admin->ocsForm('POST', '/apps/groupfolders/folders', ['mountpoint' => 'Team-' . bin2hex(random_bytes(4)), 'acl_default_no_permission' => 1]);
		$folderId = (int)$created['data']['id'];
		$mount = $created['data']['mount_point'];
		$base = "/apps/groupfolders/folders/$folderId";
		try {
			self::assertSame(200, $this->admin->ocsForm('POST', "$base/groups", ['group' => $this->group($manager, $editor, $other)])['status']);
			self::assertSame(200, $this->admin->ocsForm('POST', "$base/acl", ['acl' => 1])['status']);
			self::assertSame(200, $this->admin->ocsForm('POST', "$base/manageACL", ['mappingType' => 'user', 'mappingId' => $manager, 'manageAcl' => 1])['status']);
			$this->rule($asManager->fileId($mount), 'user', $editor, 31, 31);
			$asEditor->mkdir("$mount/Job");
			$asEditor->put("$mount/Job/cut.mp4", 'not really a video');
			$project = $asEditor->ocs('POST', '/projects', ['folderId' => $asEditor->fileId("$mount/Job")]);
			self::assertSame(201, $project['status'], json_encode($project['data']));
			$id = $project['data']['id'];
			$versionId = $asEditor->ocs('GET', "/projects/$id")['data']['assets'][0]['versions'][0]['id'];
			self::assertSame(404, $asOther->ocs('GET', "/projects/$id")['status']);
			self::assertSame(self::sorted($manager, $editor), $this->members($asManager, $versionId), 'asked by whom the app lets read as they manage the rules');
			self::assertSame(self::sorted($manager, $editor), $this->members($asEditor, $versionId));
			$asEditor->deleteProject($id);
		} finally {
			$this->admin->ocsForm('DELETE', $base);
		}
	}

	public function testThePeopleOfATeamAreToldToo(): void {
		[$eva, $asEva] = $this->user();
		$team = $this->asAlice->ocsForm('POST', '/ocs/v2.php/apps/circles/circles', ['name' => 'Team-' . bin2hex(random_bytes(4))]);
		if ($team['status'] !== 200) {
			self::markTestSkipped('The Teams app (circles) is not enabled in this instance: ' . $team['status']);
		}
		$teamId = $team['data']['id'];
		try {
			$added = $this->asAlice->ocsForm('POST', "/ocs/v2.php/apps/circles/circles/$teamId/members", ['userId' => $eva, 'type' => 1]);
			self::assertSame(200, $added['status']);
			// Teams does this in a request to itself, which this container does not answer
			$this->inNextcloud("\\OCP\\Server::get(\\OCA\\Circles\\Service\\MembershipService::class)->onUpdate('{$added['data']['singleId']}');");
			$this->giveFolder($teamId, 1);
			self::assertSame(200, $asEva->ocs('GET', "/projects/{$this->projectId}")['status']);
			self::assertSame(self::sorted($this->alice, $this->bob, $this->dana, $eva), $this->members($this->asAlice));
			$this->comment($this->asAlice, "@$eva warmer please");
			self::assertCount(1, $this->notified($asEva));
		} finally {
			$this->asAlice->ocsForm('DELETE', "/ocs/v2.php/apps/circles/circles/$teamId");
		}
	}
}
