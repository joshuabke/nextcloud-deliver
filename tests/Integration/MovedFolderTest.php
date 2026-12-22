<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * A Folder Project whose folder is moved to somebody else or on from where
 * nobody owns it (ADR 0016): nobody has more of the Project by that than
 * before, and only who managed it owns it with its folder. Each in a Team
 * folder, where nobody owns the Project, and in what Alice shares of her own;
 * what a move notes on an external storage as well, which nobody owns either.
 */
class MovedFolderTest extends TestCase {
	private const READ = 1;
	private const DELETE = 8;
	private const ALL = 31;

	private NextcloudClient $admin;
	private string $alice;
	private string $bob;
	private string $carl;
	private NextcloudClient $asAlice;
	private NextcloudClient $asBob;
	private NextcloudClient $asCarl;
	/** What holds the Project's folder, as everyone who has it calls it */
	private string $top;
	/** Whether nobody owns the Project: in a Team folder or on an external storage */
	private bool $team;
	private ?int $storageId = null;
	private string $dir;
	/** Whether this test switched files_external on */
	private bool $enabledApp = false;
	private int $projectId = 0;
	private string $token;
	/** @var list<int> */
	private array $teamFolders = [];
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
		[$this->alice, $this->asAlice] = $this->user();
		[$this->bob, $this->asBob] = $this->user();
		[$this->carl, $this->asCarl] = $this->user();
	}

	protected function tearDown(): void {
		if ($this->projectId !== 0) {
			$this->inNextcloud('try { \\OCP\\Server::get(\\OCA\\Deliver\\Service\\StackService::class)->deleteProject(\\OCP\\Server::get(\\OCA\\Deliver\\Db\\ProjectMapper::class)->find(' . $this->projectId . '), "the test is over"); } catch (\\OCP\\AppFramework\\Db\\DoesNotExistException) { }');
		}
		foreach ($this->teamFolders as $id) {
			$this->admin->ocsForm('DELETE', "/apps/groupfolders/folders/$id");
		}
		if ($this->storageId !== null) {
			$this->occ("files_external:delete -y {$this->storageId}");
			exec('rm -rf ' . escapeshellarg($this->dir));
		}
		if ($this->enabledApp) {
			$this->admin->ocsForm('DELETE', '/ocs/v2.php/cloud/apps/files_external');
		}
		foreach ($this->users as $user) {
			$this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/$user");
		}
		foreach ($this->groups as $group) {
			$this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/groups/$group");
		}
	}

	/** @return array{string, NextcloudClient} */
	private function user(): array {
		$user = 'deliver-mv-' . bin2hex(random_bytes(4));
		$password = 'Member-' . bin2hex(random_bytes(8));
		self::assertSame(200, $this->admin->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $user, 'password' => $password])['status']);
		$this->users[] = $user;
		return [$user, $this->admin->withUser($user, $password)];
	}

	private function group(string ...$members): string {
		$group = 'deliver-mv-group-' . bin2hex(random_bytes(4));
		$this->admin->ocsForm('POST', '/ocs/v2.php/cloud/groups', ['groupid' => $group]);
		$this->groups[] = $group;
		foreach ($members as $user) {
			$this->admin->ocsForm('POST', "/ocs/v2.php/cloud/users/$user/groups", ['groupid' => $group]);
		}
		return $group;
	}

	/** @param array<string, int> $groups permissions by group */
	private function teamFolder(array $groups): string {
		$mount = 'Team-' . bin2hex(random_bytes(4));
		$created = $this->admin->ocsForm('POST', '/apps/groupfolders/folders', ['mountpoint' => $mount]);
		if ($created['status'] !== 200) {
			self::markTestSkipped('The groupfolders app is not installed in this instance (make up enables it): ' . $created['status']);
		}
		$id = $this->teamFolders[] = (int)$created['data']['id'];
		foreach ($groups as $group => $permissions) {
			self::assertSame(200, $this->admin->ocsForm('POST', "/apps/groupfolders/folders/$id/groups", ['group' => $group])['status']);
			self::assertSame(200, $this->admin->ocsForm('POST', "/apps/groupfolders/folders/$id/groups/" . rawurlencode($group), ['permissions' => $permissions])['status']);
		}
		return $mount;
	}

	private function occ(string $args): string {
		exec("php /var/www/html/occ $args 2>&1", $output, $status);
		self::assertSame(0, $status, implode("\n", $output));
		return implode("\n", $output);
	}

	/** An external storage Alice and Bob write, where files may be shared */
	private function storage(): string {
		// Through the web server: an app enabled by occ stays off for Apache until its cached app config expires
		if (!in_array('files_external', $this->admin->ocsForm('GET', '/ocs/v2.php/cloud/apps?filter=enabled')['data']['apps'], true)) {
			self::assertSame(200, $this->admin->ocsForm('POST', '/ocs/v2.php/cloud/apps/files_external')['status']);
			$this->enabledApp = true;
		}
		$mount = 'Storage-' . bin2hex(random_bytes(4));
		$this->dir = sys_get_temp_dir() . "/$mount";
		mkdir($this->dir);
		self::assertSame(1, preg_match('/id (\d+)/', $this->occ("files_external:create /$mount local null::null -c datadir=" . escapeshellarg($this->dir)), $m));
		$this->storageId = (int)$m[1];
		$this->occ("files_external:option {$this->storageId} enable_sharing true");
		$this->occ("files_external:applicable {$this->storageId} --add-user {$this->alice} --add-user {$this->bob}");
		foreach ([[$this->alice, $this->asAlice], [$this->bob, $this->asBob]] as [$uid, $as]) {
			self::assertSame(207, $as->request('PROPFIND', "/remote.php/dav/files/$uid/", null, ['Depth: 1'])['status']);
		}
		return $mount;
	}

	private function share(NextcloudClient $from, string $path, string $with, int $permissions, bool $group = false): void {
		$shared = $from->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', [
			'path' => "/$path", 'shareType' => $group ? 1 : 0, 'shareWith' => $with, 'permissions' => $permissions,
		]);
		self::assertSame(200, $shared['status'], json_encode($shared['data']));
	}

	/**
	 * Alice's Project on Day/Cut, with a Review Link, in a Team folder or in
	 * what she shares of her own, which Bob has through a group, or on an
	 * external storage, which Bob writes whatever $bobs says.
	 *
	 * @return string Bob's group
	 */
	private function project(bool $team, int $bobs, bool $external = false): string {
		$this->team = $team;
		$group = $this->group($this->bob);
		if ($external) {
			$this->top = $this->storage();
		} elseif ($team) {
			$this->top = $this->teamFolder([$this->group($this->alice) => self::ALL, $group => $bobs]);
		} else {
			$this->top = 'Job-' . bin2hex(random_bytes(4));
			$this->asAlice->mkdir($this->top);
			$this->share($this->asAlice, $this->top, $group, $bobs, group: true);
		}
		$this->asAlice->mkdir("{$this->top}/Day");
		$this->asAlice->mkdir("{$this->top}/Day/Cut");
		$this->asAlice->put("{$this->top}/Day/Cut/cut.mp4", 'not really a video');
		$made = $this->asAlice->ocs('POST', '/projects', ['folderId' => $this->asAlice->fileId("{$this->top}/Day/Cut")]);
		self::assertSame(201, $made['status'], json_encode($made['data']));
		$this->projectId = $made['data']['id'];
		if ($team) {
			// Nobody has Share there unless somebody gives it, and Alice should not become the owner by an entry of her own
			$this->inNextcloud('$members = \\OCP\\Server::get(\\OCA\\Deliver\\Db\\MemberMapper::class);'
				. " \$members->set({$this->projectId}, 'user', '{$this->alice}', new \\OCA\\Deliver\\Service\\Grant('manage', true, true));");
		}
		$link = $this->asAlice->ocs('POST', "/projects/{$this->projectId}/links");
		self::assertSame(201, $link['status'], json_encode($link['data']));
		$this->token = $link['data']['token'];
		if ($team) {
			self::assertSame(200, $this->asAlice->ocs('DELETE', "/projects/{$this->projectId}/members?type=user&principal={$this->alice}")['status']);
		}
		self::assertSame(200, $this->visit());
		return $group;
	}

	private function visit(): int {
		return (new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $this->token))->call('GET', '/api/assets')['status'];
	}

	private function setLevel(string $type, string $principal, string $level): void {
		$set = $this->asAlice->ocs('PUT', "/projects/{$this->projectId}/members", ['type' => $type, 'principal' => $principal, 'level' => $level, 'share' => false, 'approve' => false]);
		self::assertSame(200, $set['status'], json_encode($set['data']));
	}

	/** Runs PHP inside this Nextcloud and returns what it prints */
	private function inNextcloud(string $code): string {
		exec('php -r ' . escapeshellarg('require "/var/www/html/lib/base.php"; \\OCP\\Server::get(\\OCP\\App\\IAppManager::class)->loadApp("deliver"); ' . $code) . ' 2>&1', $output, $status);
		self::assertSame(0, $status, implode("\n", $output));
		return implode("\n", $output);
	}

	private function scan(): void {
		$this->inNextcloud('\\OCP\\Server::get(\\OCA\\Deliver\\Service\\ProjectService::class)->scanAll();');
	}

	/** What Nextcloud's admin or, from a background job, whoever's files they are does to pass them on */
	private function transfer(string $from, string $to, string $path): string {
		exec('php /var/www/html/occ files:transfer-ownership ' . implode(' ', array_map('escapeshellarg', [$from, $to, "--path=$path"])) . ' 2>&1', $output, $status);
		self::assertSame(0, $status, implode("\n", $output));
		$there = $this->inNextcloud('foreach (\\OCP\\Server::get(\\OCP\\Files\\IRootFolder::class)->getUserFolder(' . "'$to'" . ')->getDirectoryListing() as $node) { if (str_starts_with($node->getName(), "Transferred")) { echo $node->getName(); } }');
		self::assertNotSame('', $there);
		return "$there/$path";
	}

	/** @return array{int, ?string, ?bool} how the Project answers, with the level and Share they have */
	private function has(NextcloudClient $as): array {
		$project = $as->ocs('GET', "/projects/{$this->projectId}");
		return [$project['status'], $project['data']['access']['level'] ?? null, $project['data']['access']['share'] ?? null];
	}

	/**
	 * What somebody has, at once and after the hourly scan, while nobody else
	 * lost or won anything: Alice has her own Project, and the one nobody
	 * owns is nobody's, with its Review Link closed.
	 *
	 * @param array{int, ?string, ?bool} $has
	 */
	private function assertStays(array $has, NextcloudClient $as, string $what): void {
		foreach (['at once', 'after the hourly scan'] as $when) {
			self::assertSame($has, $this->has($as), "$what, $when");
			self::assertSame($has[0] === 404 ? 404 : 403, $as->ocs('GET', "/projects/{$this->projectId}/links")['status'], "$what, $when");
			self::assertSame($this->team ? [404, null, null] : [200, 'manage', true], $this->has($this->asAlice), "$what, $when");
			self::assertSame($this->team ? 404 : 200, $this->visit(), "$what, $when");
			$this->scan();
		}
	}

	/** @return array<string, array{bool}> */
	public static function places(): array {
		return ['in a Team folder' => [true], 'in a share' => [false]];
	}

	#[DataProvider('places')]
	public function testWhoOnlyCommentedStillDoes(bool $team): void {
		$this->project($team, self::READ | self::DELETE);
		self::assertSame([200, 'comment', false], $this->has($this->asBob));
		// With the folder it lies in
		$this->asBob->move("{$this->top}/Day", 'Mine');
		$this->assertStays([200, 'comment', false], $this->asBob, 'moved home');

		$this->asBob->delete('Mine');
		self::assertSame($team ? 404 : 200, $this->visit(), 'in the trash');
		self::assertSame(404, $this->has($this->asBob)[0]);
		$this->asBob->restoreFromTrash('Mine');
		$this->assertStays([200, 'comment', false], $this->asBob, 'back from the trash');
	}

	/** @return array<string, array{bool, string, string}> */
	public static function groupEnds(): array {
		return [
			'in a Team folder, no longer in the group' => [true, 'view', 'leave'],
			'in a Team folder, the group deleted' => [true, 'none', 'delete'],
			'in a share, no longer in the group' => [false, 'view', 'leave'],
			'in a share, the group deleted' => [false, 'none', 'delete'],
		];
	}

	#[DataProvider('groupEnds')]
	public function testALevelOfTheirGroupOutlastsTheGroup(bool $team, string $level, string $end): void {
		$group = $this->project($team, self::ALL);
		$this->setLevel('group', $group, $level);
		$has = $level === 'none' ? [404, null, null] : [200, $level, false];
		self::assertSame($has, $this->has($this->asBob));
		$this->asBob->move("{$this->top}/Day/Cut", 'Mine');
		$this->assertStays($has, $this->asBob, 'moved home');

		self::assertSame(200, $end === 'leave'
			? $this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->bob}/groups", ['groupid' => $group])['status']
			: $this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/groups/$group")['status']);
		$this->assertStays($has, $this->asBob, 'without the group');
	}

	#[DataProvider('places')]
	public function testWhoeverItIsMovedToHasNoMoreThanBefore(bool $team): void {
		$this->project($team, self::ALL);
		$this->setLevel('user', $this->bob, 'none');
		$this->asCarl->mkdir('Inbox');
		$this->share($this->asCarl, 'Inbox', $this->bob, self::ALL);
		self::assertSame(404, $this->has($this->asCarl)[0]);
		$this->asBob->move("{$this->top}/Day/Cut", 'Inbox/Cut');
		self::assertGreaterThan(0, $this->asCarl->fileId('Inbox/Cut'));
		$this->assertStays([404, null, null], $this->asCarl, 'moved to Carl');
		$this->assertStays([404, null, null], $this->asBob, 'moved to Carl');
	}

	#[DataProvider('places')]
	public function testWhoeverTheySharedItWithHasNoMoreThanBefore(bool $team): void {
		$this->project($team, self::READ | self::DELETE);
		$this->asBob->move("{$this->top}/Day", 'Mine');
		$this->share($this->asBob, 'Mine', $this->carl, self::ALL);
		$this->assertStays([200, 'comment', false], $this->asCarl, 'shared');
		$this->asCarl->move('Mine/Cut', 'Mine too');
		$this->assertStays([200, 'comment', false], $this->asCarl, 'moved on');
		$this->assertStays([404, null, null], $this->asBob, 'moved on');
	}

	/** @return array<string, array{bool, bool}> */
	public static function everywhere(): array {
		return ['in a Team folder' => [true, false], 'on an external storage' => [true, true], 'in a share' => [false, false]];
	}

	/** Alice's Project, in which Bob has Comment */
	private function projectBobComments(bool $team, bool $external): void {
		$this->project($team, self::READ | self::DELETE, $external);
		if ($external) {
			$this->setLevel('user', $this->bob, 'comment');
		}
		self::assertSame([200, 'comment', false], $this->has($this->asBob));
	}

	/** Everyone has what they had before the folder was moved, and Alice runs the Project */
	private function assertAsBefore(string $what): void {
		foreach (['at once', 'after the hourly scan'] as $when) {
			self::assertSame([200, 'manage', !$this->team], $this->has($this->asAlice), "$what, $when");
			self::assertSame([200, 'comment', false], $this->has($this->asBob), "$what, $when");
			self::assertSame(404, $this->has($this->asCarl)[0], "$what, $when");
			self::assertSame(200, $this->visit(), "$what, $when");
			$this->scan();
		}
		$this->setLevel('user', $this->bob, 'view');
		self::assertSame([200, 'view', false], $this->has($this->asBob));
	}

	#[DataProvider('everywhere')]
	public function testWhoeverMovesTheFolderBackManagesTheProjectAsBefore(bool $team, bool $external): void {
		$this->projectBobComments($team, $external);
		$this->asBob->move("{$this->top}/Day", 'Mine');
		$this->share($this->asBob, 'Mine', $this->alice, self::ALL);
		self::assertSame($team ? [200, 'comment', false] : [200, 'manage', true], $this->has($this->asAlice));
		$this->asAlice->move('Mine/Cut', "{$this->top}/Cut");
		$this->assertAsBefore('moved back');
	}

	#[DataProvider('everywhere')]
	public function testMovedToSomebodyElseAndBackByWhoManagesItEverythingIsAsBefore(bool $team, bool $external): void {
		$this->projectBobComments($team, $external);
		$this->asCarl->mkdir('Inbox');
		$this->share($this->asCarl, 'Inbox', $this->alice, self::ALL);
		$this->asAlice->move("{$this->top}/Day/Cut", 'Inbox/Cut');
		foreach (['at once', 'after the hourly scan'] as $when) {
			self::assertSame([200, 'comment', false], $this->has($this->asCarl), $when);
			self::assertSame($team ? [200, 'comment', false] : [200, 'manage', true], $this->has($this->asAlice), $when);
			self::assertSame($team ? 404 : 200, $this->visit(), $when);
			$this->scan();
		}
		$this->asAlice->move('Inbox/Cut', "{$this->top}/Day/Cut");
		$this->assertAsBefore('moved back');
	}

	/** @return array<string, array{bool, bool, ?string, array{int, ?string, ?bool}}> what is set for Carl, and what he has once Alice's account is gone */
	public static function heirs(): array {
		return [
			'in a Team folder' => [true, false, null, [200, 'comment', false]],
			'on an external storage' => [true, true, null, [200, 'comment', false]],
			'in a share' => [false, false, null, [200, 'manage', true]],
			'in a share, less set for them' => [false, false, 'view', [200, 'view', false]],
		];
	}

	/** @param array{int, ?string, ?bool} $has */
	#[DataProvider('heirs')]
	public function testTheProjectOfADeletedAccountGoesToWhomItsFolderWasMovedTo(bool $team, bool $external, ?string $level, array $has): void {
		$this->projectBobComments($team, $external);
		$this->asCarl->mkdir('Inbox');
		$this->share($this->asCarl, 'Inbox', $this->alice, self::ALL);
		$this->asAlice->move("{$this->top}/Day/Cut", 'Inbox/Cut');
		$versionId = $this->asCarl->ocs('GET', '/files/' . $this->asCarl->fileId('Inbox/Cut/cut.mp4') . '/asset')['data']['versionId'];
		self::assertSame(201, $this->asCarl->ocs('POST', "/versions/$versionId/comments", ['inFrame' => 3, 'body' => 'logo late'])['status']);
		if ($level !== null) {
			$this->setLevel('user', $this->carl, $level);
		}
		self::assertSame(200, $this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->alice}")['status']);
		foreach (['at once', 'after the hourly scan'] as $when) {
			// Where nobody owned it, it is nobody's until the folder is back
			self::assertSame($has, $this->has($this->asCarl), $when);
			self::assertSame(['logo late'], array_column($this->asCarl->ocs('GET', "/versions/$versionId/comments")['data']['comments'], 'body'), $when);
			$this->scan();
		}
	}

	/** @return array<string, array{bool}> */
	public static function passedOn(): array {
		return ['moved by somebody without Manage' => [true], 'handed over' => [false]];
	}

	#[DataProvider('passedOn')]
	public function testTheProjectOfADeletedAccountGoesToNobodyItsFolderWasOnlyPassedOnTo(bool $moved): void {
		$this->projectBobComments(false, false);
		$this->asCarl->mkdir('Inbox');
		$this->share($this->asCarl, 'Inbox', $this->alice, self::ALL);
		$this->share($this->asCarl, 'Inbox', $this->bob, self::ALL);
		$this->asAlice->move("{$this->top}/Day/Cut", 'Inbox/Cut');
		if ($moved) {
			$this->asBob->move('Inbox/Cut', 'Mine');
		} else {
			$this->transfer($this->carl, $this->bob, 'Inbox');
		}
		$this->assertStays([200, 'comment', false], $this->asBob, 'passed on');
		self::assertSame(200, $this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->alice}")['status']);
		foreach (['at once', 'after the hourly scan'] as $when) {
			self::assertSame([200, 'comment', false], $this->has($this->asBob), $when);
			self::assertSame(404, $this->visit(), $when);
			$this->scan();
		}
	}

	#[DataProvider('everywhere')]
	public function testDeletingAFolderMovedToThemGivesNobodyTheProjectOfItsFiles(bool $team, bool $external): void {
		$this->projectBobComments($team, $external);
		$this->asCarl->mkdir('Inbox');
		$this->share($this->asCarl, 'Inbox', $this->alice, self::ALL);
		$this->asAlice->move("{$this->top}/Day/Cut", 'Inbox/Cut');
		$this->asCarl->move('Inbox/Cut/cut.mp4', 'cut.mp4');
		$this->asCarl->delete('Inbox/Cut');
		$this->asCarl->emptyTrash();
		$this->scan();
		$this->assertStays([200, 'comment', false], $this->asCarl, 'the folder deleted');
	}

	#[DataProvider('everywhere')]
	public function testAFileMovedToWhoManagesTheProjectLeavesThemManageOnceTheFolderIsBack(bool $team, bool $external): void {
		$this->project($team, self::ALL, $external);
		$this->setLevel('user', $this->bob, 'comment');
		$this->asAlice->mkdir('Inbox');
		$this->share($this->asAlice, 'Inbox', $this->bob, self::ALL);
		$this->asBob->move("{$this->top}/Day/Cut", 'Mine');
		$this->asBob->move('Mine/cut.mp4', 'Inbox/cut.mp4');
		self::assertSame($team ? [200, 'comment', false] : [200, 'manage', true], $this->has($this->asAlice));
		$this->asBob->move('Mine', "{$this->top}/Day/Cut");
		$this->assertAsBefore('moved back');
	}

	public function testAFileTakenOutWhileTheFolderWasAwayGivesNoProjectLaterEither(): void {
		$this->projectBobComments(true, false);
		$this->asBob->move("{$this->top}/Day", 'Mine');
		$this->share($this->asBob, 'Mine', $this->alice, self::ALL);
		$this->share($this->asBob, 'Mine', $this->carl, self::ALL);
		$this->asCarl->move('Mine/Cut/cut.mp4', 'cut.mp4');
		$this->asAlice->move('Mine/Cut', "{$this->top}/Cut");
		self::assertSame([200, 'manage', false], $this->has($this->asAlice));
		self::assertSame(200, $this->admin->ocsForm('DELETE', "/apps/groupfolders/folders/{$this->teamFolders[0]}")['status']);
		$this->scan();
		$this->assertStays([200, 'comment', false], $this->asCarl, 'the folder deleted');
	}

	#[DataProvider('everywhere')]
	public function testFilesTakenOutOfAFolderMovedAwayGiveNoProjectOnceItIsDeleted(bool $team, bool $external): void {
		$this->projectBobComments($team, $external);
		$this->asBob->move("{$this->top}/Day", 'Mine');
		$this->share($this->asBob, 'Mine', $this->carl, self::ALL);
		$this->asCarl->move('Mine/Cut/cut.mp4', 'cut.mp4');
		$this->asBob->delete('Mine');
		$this->asBob->emptyTrash();
		$this->scan();
		$this->assertStays([200, 'comment', false], $this->asCarl, 'the folder deleted');
	}

	#[DataProvider('places')]
	public function testPassingOnFilesThatWereNotTheirsToHavePassesOnNoProject(bool $team): void {
		$this->project($team, self::READ | self::DELETE);
		$this->asBob->move("{$this->top}/Day", 'Mine');
		$this->transfer($this->bob, $this->carl, 'Mine');
		$this->assertStays([200, 'comment', false], $this->asCarl, 'passed on');
	}

	public function testMovedToWhereNobodyOwnsItTheProjectStaysWithItsOwner(): void {
		$this->project(false, self::READ | self::DELETE);
		$bobs = $this->teamFolder([$this->group($this->bob) => self::ALL]);
		$this->asBob->move("{$this->top}/Day/Cut", "$bobs/Cut");
		$this->assertStays([200, 'comment', false], $this->asBob, 'moved to a Team folder');

		// Back among its owner's, everyone has it as ever, but for who moved it
		$this->asAlice->mkdir('Inbox');
		$this->share($this->asAlice, 'Inbox', $this->bob, self::ALL);
		$this->share($this->asAlice, 'Inbox', $this->carl, self::ALL);
		$this->asBob->move("$bobs/Cut", 'Inbox/Cut');
		$this->assertStays([200, 'comment', false], $this->asBob, 'moved back');
		self::assertSame([200, 'manage', false], $this->has($this->asCarl));
	}

	public function testMovedBackToATeamFolderItsMembersRunTheProject(): void {
		$this->project(true, self::ALL);
		$this->setLevel('user', $this->bob, 'view');
		$this->asBob->move("{$this->top}/Day/Cut", 'Mine');
		$this->assertStays([200, 'view', false], $this->asBob, 'moved home');
		$this->asBob->move('Mine', "{$this->top}/Day/Cut");
		$this->scan();
		self::assertSame([200, 'view', false], $this->has($this->asBob));
		self::assertSame([200, 'manage', false], $this->has($this->asAlice));
		self::assertSame(200, $this->visit());
	}

	public function testMovedToAnotherTeamFolderNobodyThereHasMoreThanBefore(): void {
		$this->project(true, self::ALL);
		$this->setLevel('user', $this->bob, 'view');
		$theirs = $this->teamFolder([$this->group($this->bob, $this->carl) => self::ALL]);
		$this->asBob->move("{$this->top}/Day/Cut", "$theirs/Cut");
		self::assertGreaterThan(0, $this->asCarl->fileId("$theirs/Cut"));
		$this->assertStays([200, 'view', false], $this->asBob, 'moved to another Team folder');
		$this->assertStays([200, 'comment', false], $this->asCarl, 'moved to another Team folder');

		// On through somebody's own files, and back where it was taken from
		$this->asBob->move("$theirs/Cut", 'Mine');
		$this->asBob->move('Mine', "$theirs/Cut");
		$this->assertStays([200, 'comment', false], $this->asCarl, 'moved there again');
		$this->asBob->move("$theirs/Cut", "{$this->top}/Day/Cut");
		$this->scan();
		self::assertSame([[200, 'manage', false], [200, 'view', false], [404, null, null]], [$this->has($this->asAlice), $this->has($this->asBob), $this->has($this->asCarl)]);
		self::assertSame(200, $this->visit());
	}

	public function testMovedToAnotherShareOfItsOwnerWhoMovedItHasNoMoreThanBefore(): void {
		$this->project(false, self::READ | self::DELETE);
		$this->asAlice->mkdir('Inbox');
		$this->share($this->asAlice, 'Inbox', $this->bob, self::ALL);
		$this->asBob->move("{$this->top}/Day/Cut", 'Inbox/Cut');
		$this->assertStays([200, 'comment', false], $this->asBob, 'moved to another share');
	}

	public function testMovingTheFilesOneByOneGivesNoProjectEither(): void {
		$this->project(true, self::READ | self::DELETE);
		$this->asBob->move("{$this->top}/Day/Cut/cut.mp4", 'cut.mp4');
		self::assertSame([200, 'comment', false], $this->has($this->asBob));
		self::assertSame(200, $this->admin->ocsForm('DELETE', "/apps/groupfolders/folders/{$this->teamFolders[0]}")['status']);
		$this->scan();
		$this->assertStays([200, 'comment', false], $this->asBob, 'the folder gone');
	}

	#[DataProvider('places')]
	public function testAnArchivedProjectGoesToNobodyEither(bool $team): void {
		$this->project($team, self::READ | self::DELETE);
		self::assertSame(200, $this->asAlice->ocs('POST', "/projects/{$this->projectId}/archive")['status']);
		$this->asBob->move("{$this->top}/Day", 'Mine');
		self::assertSame([200, 'view', false], $this->has($this->asBob));
		self::assertSame(403, $this->asBob->ocs('DELETE', "/projects/{$this->projectId}/archive")['status']);
		self::assertSame(403, $this->asBob->ocs('DELETE', "/projects/{$this->projectId}")['status']);
		if ($team) {
			return;
		}

		self::assertSame(200, $this->asAlice->ocs('DELETE', "/projects/{$this->projectId}/archive")['status']);
		$link = $this->asAlice->ocs('GET', "/projects/{$this->projectId}/links")['data']['links'][0]['id'];
		self::assertSame(200, $this->asAlice->ocs('PUT', "/links/$link", ['review' => true])['status']);
		$this->assertStays([200, 'comment', false], $this->asBob, 'in use again');
	}

	#[DataProvider('places')]
	public function testADeletedProjectGoesToNobodyEither(bool $team): void {
		$this->project($team, self::READ | self::DELETE);
		self::assertSame(200, $this->asAlice->ocs('DELETE', "/projects/{$this->projectId}")['status']);
		$this->asBob->move("{$this->top}/Day", 'Mine');
		$this->share($this->asBob, 'Mine', $this->carl, self::ALL);
		$this->asCarl->move('Mine/Cut', 'Mine too');
		foreach ([$this->asBob, $this->asCarl] as $as) {
			self::assertSame([], $as->ocs('GET', '/deleted-projects')['data']['projects']);
			self::assertSame(404, $as->ocs('POST', "/deleted-projects/{$this->projectId}/restore")['status']);
			self::assertSame(404, $as->ocs('DELETE', "/deleted-projects/{$this->projectId}")['status']);
		}
		if ($team) {
			return;
		}

		self::assertSame(200, $this->asAlice->ocs('POST', "/deleted-projects/{$this->projectId}/restore")['status']);
		$this->assertStays([200, 'comment', false], $this->asCarl, 'restored');
	}

	public function testWhoeverIsGivenTheOwnersFilesHasTheProject(): void {
		$this->project(false, self::READ);
		self::assertSame(200, $this->asAlice->ocs('PUT', "/projects/{$this->projectId}", ['newcomers' => 'none'])['status']);
		$this->transfer($this->alice, $this->carl, $this->top);
		self::assertSame([200, 'manage', true], $this->has($this->asCarl), 'whatever newcomers start with');
		self::assertSame(200, $this->visit());
		self::assertSame(200, $this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->alice}")['status']);
		self::assertSame([200, 'manage', true], $this->has($this->asCarl));
		$this->scan();
		self::assertSame([200, 'manage', true], $this->has($this->asCarl));
	}

	public function testWhoeverIsGivenTheOwnersFilesHasNoMoreThanSetForThem(): void {
		$this->project(false, self::READ);
		$this->share($this->asAlice, $this->top, $this->carl, self::READ);
		$this->setLevel('user', $this->carl, 'view');
		$path = $this->transfer($this->alice, $this->carl, $this->top);
		$this->assertStays([200, 'view', false], $this->asCarl, 'passed on');

		// Nor once nobody has it and it went to somebody else and back
		self::assertSame(200, $this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->alice}")['status']);
		$this->asBob->mkdir('Inbox');
		$this->share($this->asBob, 'Inbox', $this->carl, self::ALL);
		$this->asCarl->move("$path/Day/Cut", 'Inbox/Cut');
		$this->asCarl->move('Inbox/Cut', 'Cut');
		foreach (['at once', 'after the hourly scan'] as $when) {
			self::assertSame([200, 'view', false], $this->has($this->asCarl), $when);
			self::assertSame(404, $this->visit(), $when);
			$this->scan();
		}
	}
}
