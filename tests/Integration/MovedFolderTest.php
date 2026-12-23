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
	private const UPDATE = 2;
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
	/** What gives Bob the folder, where Alice shares it */
	private ?string $shareId = null;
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

	/** An external storage Alice and, unless he should not have it, Bob write, where files may be shared */
	private function storage(bool $bob): string {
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
		$this->occ("files_external:applicable {$this->storageId} --add-user {$this->alice}" . ($bob ? " --add-user {$this->bob}" : ''));
		foreach ([[$this->alice, $this->asAlice], [$this->bob, $this->asBob]] as [$uid, $as]) {
			self::assertSame(207, $as->request('PROPFIND', "/remote.php/dav/files/$uid/", null, ['Depth: 1'])['status']);
		}
		return $mount;
	}

	/** @return string its id */
	private function share(NextcloudClient $from, string $path, string $with, int $permissions, bool $group = false): string {
		$shared = $from->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', [
			'path' => "/$path", 'shareType' => $group ? 1 : 0, 'shareWith' => $with, 'permissions' => $permissions,
		]);
		self::assertSame(200, $shared['status'], json_encode($shared['data']));
		return (string)$shared['data']['id'];
	}

	/**
	 * Alice's Project on Day/Cut, with a Review Link, in a Team folder or in
	 * what she shares of her own, which Bob has through a group, or on an
	 * external storage, which Bob writes whatever $bobs says.
	 *
	 * @param int $bobs his permissions; 0 where the Team folder or storage is not his
	 * @return string Bob's group
	 */
	private function project(bool $team, int $bobs, bool $external = false): string {
		$this->team = $team;
		$group = $this->group($this->bob);
		if ($external) {
			$this->top = $this->storage($bobs !== 0);
		} elseif ($team) {
			$this->top = $this->teamFolder([$this->group($this->alice) => self::ALL] + ($bobs === 0 ? [] : [$group => $bobs]));
		} else {
			$this->top = 'Job-' . bin2hex(random_bytes(4));
			$this->asAlice->mkdir($this->top);
			$this->shareId = $this->share($this->asAlice, $this->top, $group, $bobs, group: true);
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

	/** What the hourly job does about folders and Members (ScanProjects) */
	private function scan(): void {
		$this->inNextcloud('\\OCP\\Server::get(\\OCA\\Deliver\\Service\\ProjectService::class)->scanAll(); \\OCP\\Server::get(\\OCA\\Deliver\\Service\\ProjectMembers::class)->forgetLostAll();');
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

	/** @return array<string, array{bool, bool, string, bool}> where the folder lies, who moves it: Alice, who runs the Project, Bob, who manages it by her share, or Bob with less, and whether Alice moved it there from her own files before */
	public static function trips(): array {
		$trips = [];
		foreach (self::everywhere() as $place => [$team, $external]) {
			foreach (['by who runs it' => 'alice', 'by Manage from a share' => 'share', 'by less than Manage' => 'less'] as $who => $mover) {
				$trips["$place, $who"] = [$team, $external, $mover, false];
			}
			if ($team) {
				$trips["$place, moved there by who ran it, by less than Manage"] = [$team, $external, 'less', true];
			}
		}
		return $trips;
	}

	/**
	 * Wherever the folder went and whoever moved it: once it is back everyone
	 * has exactly what they had, and nobody has more meanwhile but who managed
	 * the Project and took it. Not here, as Nextcloud has no such way: a Team
	 * folder has a trash of its own, which restores into it, and what lies in
	 * Alice's files goes to hers whoever deletes it, so neither lands in Bob's
	 * files from there.
	 */
	#[DataProvider('trips')]
	public function testBackInItsPlaceEveryoneHasWhatTheyHad(bool $team, bool $external, string $mover, bool $moved): void {
		$this->roundTrips($team, $external, $mover, $moved);
	}

	/** @return array<string, array{bool, bool, string, ?string, bool}> as trips(), with what newcomers start with, and whether Bob sets Comment for Alice while he has it */
	public static function settings(): array {
		return [
			'in a share, by Manage from a share, newcomers View' => [false, false, 'share', 'view', false],
			'in a share, by Manage from a share, newcomers None, less set for Alice' => [false, false, 'share', 'none', true],
			'in a Team folder, by less than Manage, newcomers None' => [true, false, 'less', 'none', false],
			'on an external storage, by less than Manage, newcomers View' => [true, true, 'less', 'view', false],
		];
	}

	#[DataProvider('settings')]
	public function testBackInItsPlaceNobodyIsANewcomerNorItsOwnerLowered(bool $team, bool $external, string $mover, ?string $newcomers, bool $lowers): void {
		$this->roundTrips($team, $external, $mover, false, $newcomers, $lowers);
	}

	private function roundTrips(bool $team, bool $external, string $mover, bool $moved, ?string $newcomers = null, bool $lowers = false): void {
		$shared = $team && $mover === 'share';
		$group = $this->project($team && !$moved, match (true) {
			$shared => 0,
			// Enough to take the folder and put it back, but not to write what is there
			$mover === 'less' => self::ALL & ~self::UPDATE,
			default => self::ALL,
		}, $external && !$moved);
		if ($moved) {
			$first = $this->top;
			$this->team = true;
			$this->top = $external ? $this->storage(true) : $this->teamFolder([$this->group($this->alice) => self::ALL, $group => self::ALL & ~self::UPDATE]);
			// Nextcloud finds a new mount as somebody lists their files
			$this->asAlice->request('PROPFIND', "/remote.php/dav/files/{$this->alice}/", null, ['Depth: 1']);
			$this->asAlice->move("$first/Day", "{$this->top}/Day");
			self::assertSame(200, $this->asAlice->ocsForm('DELETE', "/ocs/v2.php/apps/files_sharing/api/v1/shares/{$this->shareId}")['status']);
			$this->shareId = null;
		}
		if ($shared) {
			$this->shareId = $this->share($this->asAlice, "{$this->top}/Day", $this->bob, self::ALL);
		}
		$setsBob = $external && $mover === 'less';
		if ($setsBob) {
			$this->setLevel('user', $this->bob, 'comment');
		}
		if ($newcomers !== null) {
			self::assertSame(200, $this->asAlice->ocs('PUT', "/projects/{$this->projectId}", ['newcomers' => $newcomers])['status']);
		}
		$before = $this->everyone();
		self::assertSame([200, 'manage', !$team, true], $before['alice']);
		self::assertSame([200, $mover === 'less' ? 'comment' : 'manage', false, $mover !== 'less'], $before['bob']);
		self::assertSame(404, $before['carl'][0]);

		$uids = ['alice' => $this->alice, 'bob' => $this->bob, 'carl' => $this->carl];
		$who = $mover === 'alice' ? 'alice' : 'bob';
		$as = $who === 'alice' ? $this->asAlice : $this->asBob;
		$day = $shared ? 'Day' : "{$this->top}/Day";
		$this->asCarl->mkdir('Inbox');
		$this->share($this->asCarl, 'Inbox', $uids[$who], self::ALL);
		// Whose trash it goes to: whoever deletes it on a storage they have themselves
		$restores = $external && !$shared ? $who : 'alice';
		$trash = $restores === 'alice' ? $this->asAlice : $this->asBob;

		$ways = [
			'moved home' => [
				fn () => $as->move("$day/Cut", 'Mine'),
				fn () => $as->move('Mine', "$day/Cut"),
			],
			'moved to somebody else' => [
				fn () => $as->move("$day/Cut", 'Inbox/Cut'),
				fn () => $as->move('Inbox/Cut', "$day/Cut"),
			],
			'deleted' => [
				fn () => $as->delete("$day/Cut"),
				fn () => $trash->restoreFromTrash('Cut'),
			],
			'deleted, and restored elsewhere' => [
				function () use ($as, $day, $trash): void {
					$as->delete("$day/Cut");
					$this->asAlice->move("{$this->top}/Day", "{$this->top}/Night");
					$trash->restoreFromTrash('Cut');
				},
				function () use ($team, $external, $trash): void {
					$this->asAlice->move("{$this->top}/Night", "{$this->top}/Day");
					if ($external || !$team) {
						$trash->move('Cut', "{$this->top}/Day/Cut");
					}
				},
			],
		];
		if ($newcomers !== null && !$team) {
			// It never leaves Alice's files there but the folder she shares, so Bob has lost it, and comes anew
			unset($ways['deleted, and restored elsewhere']);
		}
		foreach ($ways as $way => [$go, $back]) {
			$go();
			self::assertSame(404, $this->asAlice->davStatus('PROPFIND', "{$this->top}/Day/Cut"), $way);
			foreach (['at once', 'after the hourly scan'] as $when) {
				$now = $this->everyone();
				$took = $way === 'deleted, and restored elsewhere' ? $restores : $who;
				$managed = $before[$took][1] === 'manage';
				self::assertContains($now['owner'], [$before['owner'], ...($managed ? [$uids[$took]] : [])], "$way, $when");
				foreach (['alice', 'bob', 'carl'] as $person) {
					$has = $now[$person];
					$mayHave = $before[$person];
					if ($managed && $way === 'moved to somebody else' && $person === 'carl') {
						// Who has Manage may give access
						$mayHave = [200, 'comment', false, false];
					}
					if (!$managed || $person !== $took) {
						$this->assertNoMore($mayHave, $has, "$person, $way, $when");
					}
				}
				$this->scan();
			}
			if ($lowers && $way === 'moved home') {
				$share = $this->share($as, 'Mine', $this->alice, self::ALL);
				$this->lowerAlice();
				self::assertSame(200, $as->ocsForm('DELETE', "/ocs/v2.php/apps/files_sharing/api/v1/shares/$share")['status']);
			}
			$back();
			foreach (['at once', 'after the hourly scan'] as $when) {
				self::assertSame($before, $this->everyone(), "back after $way, $when");
				$this->scan();
			}
			// The next way starts without what this one noted
			$this->inNextcloud('$members = \\OCP\\Server::get(\\OCA\\Deliver\\Db\\MemberMapper::class); foreach (' . var_export(array_values($uids), true)
				. " as \$uid) { \$members->remove({$this->projectId}, 'user', \$uid); }"
				. ($setsBob ? " \$members->set({$this->projectId}, 'user', '{$this->bob}', new \\OCA\\Deliver\\Service\\Grant('comment', false, false));" : ''));
		}

		if ($this->shareId !== null) {
			self::assertSame(200, $this->asAlice->ocsForm('DELETE', "/ocs/v2.php/apps/files_sharing/api/v1/shares/{$this->shareId}")['status']);
		} elseif ($external) {
			$this->occ("files_external:applicable {$this->storageId} --remove-user {$this->bob}");
		} else {
			self::assertSame(200, $this->admin->ocsForm('DELETE', "/apps/groupfolders/folders/{$this->teamFolders[0]}/groups/{$this->groups[0]}")['status']);
		}
		foreach (['at once', 'after the hourly scan'] as $when) {
			self::assertSame(404, $this->has($this->asBob)[0], $when);
			self::assertSame(404, $this->asBob->ocs('GET', "/projects/{$this->projectId}/links")['status'], $when);
			self::assertSame($before['alice'], $this->everyone()['alice'], $when);
			$this->scan();
		}
	}

	/**
	 * @param array{int, ?string, ?bool, ?bool} $before
	 * @param array{int, ?string, ?bool, ?bool} $now
	 */
	private function assertNoMore(array $before, array $now, string $what): void {
		$levels = [null, 'view', 'comment', 'manage'];
		self::assertLessThanOrEqual(array_search($before[1], $levels, true), array_search($now[1], $levels, true), $what);
		self::assertFalse(($now[2] === true && $before[2] !== true) || ($now[3] === true && $before[3] !== true), $what);
	}

	/** @return array<string, mixed> what each of them has in the Project, who owns it, and whether its Review Link opens */
	private function everyone(): array {
		$all = [];
		foreach (['alice' => $this->asAlice, 'bob' => $this->asBob, 'carl' => $this->asCarl] as $person => $as) {
			$access = $as->ocs('GET', "/projects/{$this->projectId}");
			$all[$person] = [$access['status'], $access['data']['access']['level'] ?? null, $access['data']['access']['share'] ?? null, $access['data']['access']['approve'] ?? null];
		}
		$owns = $this->inNextcloud('echo \\OCP\\Server::get(\\OCA\\Deliver\\Service\\Access::class)->ownerOf(\\OCP\\Server::get(\\OCA\\Deliver\\Db\\ProjectMapper::class)->find(' . $this->projectId . ')) ?? "nobody";');
		return $all + ['owner' => $owns, 'link' => $this->visit()];
	}

	/** Moved for good to where its Members run it, and once more taken from there */
	public function testBackWhereWhoManagedItPutItItsMembersRunTheProject(): void {
		$this->project(false, self::READ);
		$theirs = $this->teamFolder([$this->group($this->alice) => self::ALL, $this->group($this->bob) => self::ALL & ~self::UPDATE]);
		// Nextcloud finds a new mount as somebody lists their files
		$this->asAlice->request('PROPFIND', "/remote.php/dav/files/{$this->alice}/", null, ['Depth: 1']);
		$this->asAlice->move("{$this->top}/Day/Cut", "$theirs/Cut");
		$there = $this->everyone();
		self::assertSame([[200, 'manage', false, true], [200, 'comment', false, false], 'nobody', 200], [$there['alice'], $there['bob'], $there['owner'], $there['link']]);
		$this->asBob->move("$theirs/Cut", 'Mine');
		$this->assertStaysNobodys();
		$this->asBob->move('Mine', "$theirs/Cut");
		self::assertSame($there, $this->everyone());
		$this->scan();
		self::assertSame($there, $this->everyone());

		$this->asAlice->move("$theirs/Cut", "{$this->top}/Day/Cut");
		$back = $this->everyone();
		self::assertSame([[200, 'manage', true, true], [200, 'comment', false, false], $this->alice, 200], [$back['alice'], $back['bob'], $back['owner'], $back['link']]);
	}

	private function assertStaysNobodys(): void {
		$now = $this->everyone();
		self::assertSame(['nobody', 404, [200, 'comment', false, false]], [$now['owner'], $now['link'], $now['bob']]);
		$this->scan();
		self::assertSame($now, $this->everyone());
	}

	/** Bob, whose Project it is meanwhile, sets Comment for Alice */
	private function lowerAlice(): void {
		$set = $this->asBob->ocs('PUT', "/projects/{$this->projectId}/members", ['type' => 'user', 'principal' => $this->alice, 'level' => 'comment', 'share' => false, 'approve' => false]);
		self::assertSame(200, $set['status'], json_encode($set['data']));
		self::assertSame([200, 'comment', false], $this->has($this->asAlice));
	}

	/** Bob took it with Manage; Carl, who only comments, puts it back where Alice had it */
	public function testNobodyWithoutManageTakesTheProjectFromWhoTookItRightly(): void {
		$this->project(false, self::ALL);
		$this->share($this->asAlice, $this->top, $this->carl, self::ALL);
		$this->setLevel('user', $this->carl, 'comment');
		$this->asBob->mkdir('Mine');
		$this->asBob->move("{$this->top}/Day/Cut", 'Mine/Cut');
		$this->share($this->asBob, 'Mine', $this->carl, self::ALL);
		foreach (['put there', 'and once more'] as $what) {
			$this->asCarl->move($what === 'put there' ? 'Mine/Cut' : "{$this->top}/Day/Cut", 'His');
			$this->asCarl->move('His', "{$this->top}/Day/Cut");
			foreach (['at once', 'after the hourly scan'] as $when) {
				$now = $this->everyone();
				self::assertSame([$this->bob, [200, 'manage', true, true], [200, 'comment', false, false], [200, 'comment', false, false]], [$now['owner'], $now['bob'], $now['alice'], $now['carl']], "$what, $when");
				$this->scan();
			}
		}

		// Bob, whose it is, gives it back, whatever he set for Alice meanwhile
		$this->lowerAlice();
		$this->asBob->move("{$this->top}/Day/Cut", 'Mine/Cut');
		$this->asBob->move('Mine/Cut', "{$this->top}/Day/Cut");
		$now = $this->everyone();
		self::assertSame([$this->alice, [200, 'manage', true, true], [200, 'manage', false, true], [200, 'comment', false, false]], [$now['owner'], $now['alice'], $now['bob'], $now['carl']]);
		$rows = array_column($this->asAlice->ocs('GET', "/projects/{$this->projectId}/members")['data'], null, 'id');
		self::assertNull($rows[$this->alice]['stored']);
	}

	/** @return array<string, array{bool}> */
	public static function formerly(): array {
		return ['moved from a Team folder' => [false], 'deleted on an external storage, and restored elsewhere' => [true]];
	}

	/** Alice moved it for good to where nobody owns it, and has Comment there by now */
	#[DataProvider('formerly')]
	public function testWhoseItOnceWasHasItAgainOnlyFromWhoManagesIt(bool $external): void {
		$this->project(false, self::ALL);
		$first = $this->top;
		$this->team = true;
		$this->top = $external ? $this->storage(true) : $this->teamFolder([$this->group($this->alice) => self::ALL, $this->group($this->bob) => self::ALL]);
		foreach ([[$this->alice, $this->asAlice], [$this->bob, $this->asBob]] as [$uid, $as]) {
			// Nextcloud finds a new mount as somebody lists their files
			$as->request('PROPFIND', "/remote.php/dav/files/$uid/", null, ['Depth: 1']);
		}
		$this->asAlice->move("$first/Day", "{$this->top}/Day");
		$this->lowerAlice();
		$there = $this->everyone();
		self::assertSame([[200, 'comment', false, false], [200, 'manage', false, true], 'nobody', 200], [$there['alice'], $there['bob'], $there['owner'], $there['link']]);

		if ($external) {
			$this->asAlice->delete("{$this->top}/Day/Cut");
			$this->asBob->move("{$this->top}/Day", "{$this->top}/Night");
			$this->asAlice->restoreFromTrash('Cut');
			$this->asBob->move("{$this->top}/Night", "{$this->top}/Day");
		} else {
			$this->asAlice->move("{$this->top}/Day/Cut", 'Cut');
		}
		self::assertGreaterThan(0, $this->asAlice->fileId('Cut'));
		foreach (['at once', 'after the hourly scan'] as $when) {
			$now = $this->everyone();
			self::assertSame([[200, 'comment', false, false], 'nobody', 404], [$now['alice'], $now['owner'], $now['link']], $when);
			$this->scan();
		}
		$this->asAlice->move('Cut', "{$this->top}/Day/Cut");
		self::assertSame($there, $this->everyone());

		// From Bob, who manages it, it is hers again
		$this->asBob->move("{$this->top}/Day/Cut", "$first/Cut");
		self::assertSame([200, 'manage', true], $this->has($this->asAlice));
		self::assertSame($this->alice, $this->everyone()['owner']);
	}

	/** Alice alone manages it in the Team folder, by an entry of her own, takes it home and puts it back */
	public function testTheManageSetForItsOwnerOutlastsAStayAtHome(): void {
		$this->project(false, self::ALL);
		$first = $this->top;
		$groups = [$this->group($this->alice), $this->group($this->bob)];
		$this->team = true;
		$this->top = $this->teamFolder([$groups[0] => self::ALL, $groups[1] => self::ALL]);
		// Nextcloud finds a new mount as somebody lists their files
		$this->asAlice->request('PROPFIND', "/remote.php/dav/files/{$this->alice}/", null, ['Depth: 1']);
		$this->asAlice->move("$first/Day/Cut", "{$this->top}/Cut");
		$set = $this->asAlice->ocs('PUT', "/projects/{$this->projectId}/members", ['type' => 'user', 'principal' => $this->alice, 'level' => 'manage', 'share' => true, 'approve' => true]);
		self::assertSame(200, $set['status'], json_encode($set['data']));
		foreach ($groups as $group) {
			$this->setLevel('group', $group, 'comment');
		}
		$there = $this->everyone();
		self::assertSame([[200, 'manage', true, true], [200, 'comment', false, false], 'nobody', 200], [$there['alice'], $there['bob'], $there['owner'], $there['link']]);

		$this->asAlice->move("{$this->top}/Cut", "$first/Day/Cut");
		self::assertSame($this->alice, $this->everyone()['owner']);
		$this->asAlice->move("$first/Day/Cut", "{$this->top}/Cut");
		foreach (['at once', 'after the hourly scan'] as $when) {
			self::assertSame($there, $this->everyone(), $when);
			$this->scan();
		}
	}

	public function testWhoeverIsGivenTheFilesOfWhoTookTheFolderHasTheProject(): void {
		$this->project(false, self::ALL);
		$this->asBob->move("{$this->top}/Day/Cut", 'Mine');
		self::assertSame([200, 'manage', true], $this->has($this->asBob));
		$mine = $this->transfer($this->bob, $this->carl, 'Mine');
		self::assertSame([200, 'manage', true], $this->has($this->asCarl));
		$this->scan();
		self::assertSame([200, 'manage', true], $this->has($this->asCarl));

		$this->share($this->asAlice, $this->top, $this->carl, self::ALL);
		$this->asCarl->move($mine, "{$this->top}/Day/Cut");
		self::assertSame([[200, 'manage', true], [200, 'manage', false]], [$this->has($this->asAlice), $this->has($this->asCarl)]);
	}

	/** @return array<string, array{string}> */
	public static function newcomers(): array {
		return ['View' => ['view'], 'None' => ['none']];
	}

	/** Bob takes it with Manage and shares it with Alice, who takes it back */
	#[DataProvider('newcomers')]
	public function testWhoeverCameBeforeTheFolderWentIsNoNewcomerOnceItIsBack(string $newcomers): void {
		$this->project(false, self::ALL);
		$this->share($this->asAlice, $this->top, $this->carl, self::READ);
		self::assertSame(200, $this->asAlice->ocs('PUT', "/projects/{$this->projectId}", ['newcomers' => $newcomers])['status']);
		$before = $this->everyone();
		self::assertSame([200, 'comment', false, false], $before['carl']);
		$this->asBob->mkdir('Mine');
		$this->asBob->move("{$this->top}/Day/Cut", 'Mine/Cut');
		self::assertSame(404, $this->has($this->asCarl)[0]);
		$this->scan();
		$this->share($this->asBob, 'Mine', $this->alice, self::ALL);
		$this->asAlice->move('Mine/Cut', "{$this->top}/Day/Cut");
		foreach (['at once', 'after the hourly scan'] as $when) {
			self::assertSame($before, $this->everyone(), $when);
			$this->scan();
		}
	}

	public function testWhatNewcomersStartWithStaysWhileSomebodyHasTheFolderWhoMayNotHaveTheProject(): void {
		$this->projectBobComments(false, false);
		$newcomers = fn (string $start): int => $this->asAlice->ocs('PUT', "/projects/{$this->projectId}", ['newcomers' => $start])['status'];
		$this->asBob->move("{$this->top}/Day", 'Mine');
		self::assertSame(409, $newcomers('none'), 'who had the folder in its place cannot be told now');
		$this->share($this->asBob, 'Mine', $this->alice, self::ALL);
		$this->asAlice->move('Mine/Cut', "{$this->top}/Cut");
		self::assertSame(200, $newcomers('none'));
		$this->assertAsBefore('moved back');
	}

	/** @return array<string, array{string, string, string, string}> how Alice closes it, and how Carl opens it again */
	public static function closed(): array {
		return ['archived' => ['POST', '/projects/%d/archive', 'DELETE', '/projects/%d/archive'], 'deleted' => ['DELETE', '/projects/%d', 'POST', '/deleted-projects/%d/restore']];
	}

	/** Bob, who only comments, has the folder during the hourly scan */
	#[DataProvider('closed')]
	public function testAFolderTakenForAWhileTakesAClosedProjectFromNobody(string $method, string $close, string $again, string $open): void {
		$this->projectBobComments(false, false);
		$this->share($this->asAlice, $this->top, $this->carl, self::READ);
		$this->setLevel('user', $this->carl, 'manage');
		self::assertSame(200, $this->asAlice->ocs($method, sprintf($close, $this->projectId))['status']);

		$this->asBob->move("{$this->top}/Day", 'Mine');
		$this->scan();
		$this->share($this->asBob, 'Mine', $this->alice, self::ALL);
		$this->asAlice->move('Mine/Cut', "{$this->top}/Cut");
		$this->scan();

		$this->asAlice->delete("{$this->top}/Cut");
		self::assertSame(404, $this->asCarl->davStatus('PROPFIND', "{$this->top}/Cut"));
		self::assertSame(200, $this->asCarl->ocs($again, sprintf($open, $this->projectId))['status'], 'as they reached it until it went to the trash');
	}

	public function testAFolderInTheTrashKeepsNoClosedProjectForWhomFilesTookTheRestFrom(): void {
		$this->projectBobComments(false, false);
		$this->share($this->asAlice, $this->top, $this->carl, self::READ);
		$this->asAlice->put('other.mp4', 'not really a video');
		self::assertSame(201, $this->asAlice->ocs('POST', '/assets', ['fileId' => $this->asAlice->fileId('other.mp4'), 'projectId' => $this->projectId])['status']);
		$share = $this->share($this->asAlice, 'other.mp4', $this->carl, self::READ);
		$this->setLevel('user', $this->carl, 'manage');
		self::assertSame(200, $this->asAlice->ocs('DELETE', "/projects/{$this->projectId}")['status']);

		$this->asAlice->delete("{$this->top}/Day");
		self::assertSame([$this->projectId], array_column($this->asCarl->ocs('GET', '/deleted-projects')['data']['projects'], 'id'));
		self::assertSame(200, $this->asAlice->ocsForm('DELETE', "/ocs/v2.php/apps/files_sharing/api/v1/shares/$share")['status']);
		$this->scan();
		$this->asAlice->delete('other.mp4');
		self::assertSame(404, $this->asCarl->ocs('POST', "/deleted-projects/{$this->projectId}/restore")['status']);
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

	/** Bob is given Alice's files, and Alice stays the owner as less than Manage is set for him */
	public function testOnlyItsOwnerGivesTheProjectToWhomItsFolderIsNow(): void {
		$this->project(false, self::ALL);
		$this->share($this->asAlice, $this->top, $this->carl, self::ALL);
		$this->setLevel('user', $this->bob, 'comment');
		$set = fn (NextcloudClient $as, string $uid, bool $share): int => $as->ocs('PUT', "/projects/{$this->projectId}/members", ['type' => 'user', 'principal' => $uid, 'level' => 'manage', 'share' => $share, 'approve' => true])['status'];
		$reset = fn (NextcloudClient $as): int => $as->ocs('DELETE', "/projects/{$this->projectId}/members?type=user&principal={$this->bob}")['status'];
		$this->transfer($this->alice, $this->bob, $this->top);

		foreach ([false, true] as $share) {
			self::assertSame(200, $set($this->asAlice, $this->carl, $share));
			self::assertSame([403, 403], [$reset($this->asCarl), $set($this->asCarl, $this->bob, false)], $share ? 'with Share' : 'without Share');
			self::assertSame([[200, 'manage', true], [200, 'comment', false]], [$this->has($this->asAlice), $this->has($this->asBob)]);
		}
		self::assertSame(200, $reset($this->asAlice));
		self::assertSame([200, 'manage', true], $this->has($this->asBob));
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
