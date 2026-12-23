<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\TestCase;

/**
 * A deleted account leaves nothing to whoever is created under its user id
 * next: its Projects, links and Reviewers go or pass on, and its Comments and
 * Approvals stay, by a Deleted user.
 */
class DeletedUserTest extends TestCase {
	private NextcloudClient $admin;
	private NextcloudClient $keeper;
	private string $keeperId;
	private string $goneId;

	protected function setUp(): void {
		$this->admin = new NextcloudClient(
			getenv('DELIVER_TEST_URL') ?: 'http://localhost',
			getenv('DELIVER_TEST_USER') ?: 'admin',
			getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123',
		);
		$this->keeperId = 'deliver-keeper-' . bin2hex(random_bytes(4));
		$this->keeper = $this->user($this->keeperId);
		$this->goneId = 'deliver-gone-' . bin2hex(random_bytes(4));
	}

	protected function tearDown(): void {
		$this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->keeperId}");
		$this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->goneId}");
	}

	private function user(string $uid): NextcloudClient {
		$password = 'Deliver-' . bin2hex(random_bytes(8));
		$made = $this->admin->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $uid, 'password' => $password]);
		self::assertSame(200, $made['status'], json_encode($made['data']));
		return $this->admin->withUser($uid, $password);
	}

	private function shareSharedWith(string $uid): void {
		$shared = $this->keeper->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', [
			'path' => '/shared', 'shareType' => 0, 'shareWith' => $uid, 'permissions' => 31,
		]);
		self::assertSame(200, $shared['status'], json_encode($shared['data']));
	}

	/** Runs PHP inside this Nextcloud, with its database as `$db` */
	private function inNextcloud(string $code): string {
		exec('php -r ' . escapeshellarg('require "/var/www/html/lib/base.php"; \\OCP\\Server::get(\\OCP\\App\\IAppManager::class)->loadApp("deliver"); $db = \\OCP\\Server::get(\\OCP\\IDBConnection::class); ' . $code) . ' 2>&1', $output, $status);
		self::assertSame(0, $status, implode("\n", $output));
		return implode("\n", $output);
	}

	/** Asks this Nextcloud's database, for what nobody can see any more */
	private function ask(string $query): string {
		return $this->inNextcloud('echo $db->executeQuery("' . $query . '")->fetchOne();');
	}

	public function testANewAccountUnderTheSameUserIdKeepsNoArchive(): void {
		$this->closeAndAskAgain(
			fn (int $id) => $this->keeper->ocs('POST', "/projects/$id/archive")['status'],
			fn (NextcloudClient $as, int $id) => $as->ocs('GET', "/projects/$id")['status'],
		);
	}

	public function testANewAccountUnderTheSameUserIdRestoresNoDeletedProject(): void {
		$this->closeAndAskAgain(
			fn (int $id) => $this->keeper->ocs('DELETE', "/projects/$id")['status'],
			fn (NextcloudClient $as, int $id) => in_array($id, array_column($as->ocs('GET', '/deleted-projects')['data']['projects'], 'id'), true) ? 200 : 404,
		);
	}

	/**
	 * Of two people who manage a Project through their group, one account goes
	 * after it was closed and comes back under the same user id, into the same
	 * group, before the files are gone.
	 *
	 * @param \Closure(int): int $close
	 * @param \Closure(NextcloudClient, int): int $ask 200 for who keeps the Project, 404 for who does not
	 */
	private function closeAndAskAgain(\Closure $close, \Closure $ask): void {
		$group = 'deliver-group-' . bin2hex(random_bytes(4));
		$mateId = 'deliver-mate-' . bin2hex(random_bytes(4));
		$join = fn (string $uid) => $this->admin->ocsForm('POST', "/ocs/v2.php/cloud/users/$uid/groups", ['groupid' => $group]);
		$this->admin->ocsForm('POST', '/ocs/v2.php/cloud/groups', ['groupid' => $group]);
		try {
			$this->user($this->goneId);
			$mate = $this->user($mateId);
			$join($this->goneId);
			$join($mateId);
			$this->keeper->mkdir('old');
			$this->keeper->put('old/cut.mp4', 'not really a video');
			self::assertSame(200, $this->keeper->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', [
				'path' => '/old', 'shareType' => 1, 'shareWith' => $group, 'permissions' => 31,
			])['status']);
			$id = $this->keeper->ocs('POST', '/projects', ['folderId' => $this->keeper->fileId('old')])['data']['id'];
			self::assertSame(200, $this->keeper->ocs('PUT', "/projects/$id/members", ['type' => 'group', 'principal' => $group, 'level' => 'manage', 'share' => false, 'approve' => true])['status']);
			self::assertSame(200, $close($id));

			self::assertSame(200, $this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->goneId}")['status']);
			$again = $this->user($this->goneId);
			$join($this->goneId);
			$this->keeper->delete('old');
			$this->keeper->emptyTrash();
			$this->inNextcloud('\\OCP\\Server::get(\\OCA\\Deliver\\Service\\ProjectService::class)->scanAll();');
			self::assertSame(200, $ask($mate, $id), 'who managed it as it was closed keeps it (ADR 0015, 0024)');
			self::assertSame(404, $ask($again, $id));
			$this->keeper->deleteProject($id);
		} finally {
			$this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/$mateId");
			$this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/groups/$group");
		}
	}

	public function testNothingStaysTiedToAnAccountWhoseProjectsCouldNotBeHandedOver(): void {
		$gone = $this->user($this->goneId);
		$gone->mkdir('job');
		$gone->put('job/take.mp4', 'not really a video');
		$gone->put('own.mp4', 'not really a video');
		$own = $gone->ocs('POST', '/projects', ['folderId' => $gone->fileId('job')])['data']['id'];
		$named = $gone->ocs('POST', '/projects', ['name' => 'Named'])['data']['id'];
		self::assertSame(201, $gone->ocs('POST', '/assets', ['fileId' => $gone->fileId('own.mp4'), 'projectId' => $named])['status']);
		$versionId = $gone->ocs('GET', '/files/' . $gone->fileId('own.mp4') . '/asset')['data']['versionId'];
		self::assertSame(201, $gone->ocs('POST', "/versions/$versionId/comments", ['inFrame' => 1, 'body' => 'logo late'])['status']);
		$this->keeper->mkdir('shared');
		$this->shareSharedWith($this->goneId);
		$kept = $this->keeper->ocs('POST', '/projects', ['folderId' => $this->keeper->fileId('shared')])['data']['id'];
		self::assertSame(200, $this->keeper->ocs('PUT', "/projects/$kept/members", ['type' => 'user', 'principal' => $this->goneId, 'level' => 'manage', 'share' => true, 'approve' => true])['status']);

		// Told of the deletion while Nextcloud still knows the account's mounts and files, with no Project to be deleted and one unreadable
		$this->inNextcloud(<<<PHP
			\$db->executeStatement('UPDATE *PREFIX*deliver_projects SET owner_uid = ?, archived_keepers = ? WHERE id = $kept', ['{$this->goneId}', '{broken']);
			\$container = (new \OCP\AppFramework\App('deliver'))->getContainer();
			\$container->registerService(\OCA\Deliver\Service\StackService::class, static fn () => new class() extends \OCA\Deliver\Service\StackService {
				public function __construct() {
				}
				public function deleteProject(\OCA\Deliver\Db\Project \$project, string \$why): void {
					throw new \RuntimeException('not now');
				}
			});
			\$user = \OCP\Server::get(\OCP\IUserManager::class)->get('{$this->goneId}');
			\$container->get(\OCA\Deliver\Listener\UserDeletedListener::class)->handle(new \OCP\User\Events\UserDeletedEvent(\$user));
			PHP);
		self::assertSame('2', $this->ask("SELECT COUNT(*) FROM *PREFIX*deliver_projects WHERE id IN ($own, $named) AND owner_uid = '' AND folder_id IS NULL"));
		self::assertSame($this->keeperId, $this->ask("SELECT owner_uid FROM *PREFIX*deliver_projects WHERE id = $kept"));
		foreach (['deliver_members' => 'principal_id', 'deliver_comments' => 'user_id', 'deliver_assets' => 'enabled_by', 'deliver_seen' => 'user_id'] as $table => $column) {
			self::assertSame('0', $this->ask("SELECT COUNT(*) FROM *PREFIX*$table WHERE $column = '{$this->goneId}'"), $table);
		}

		self::assertSame(200, $this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->goneId}")['status']);
		$again = $this->user($this->goneId);
		self::assertSame([], $again->ocs('GET', '/projects')['data']);
		foreach ([$own, $named, $kept] as $id) {
			self::assertSame(404, $again->ocs('GET', "/projects/$id")['status']);
		}
		$this->inNextcloud("\$db->executeStatement('UPDATE *PREFIX*deliver_projects SET archived_keepers = NULL WHERE id = $kept');");
		$this->keeper->deleteProject($kept);
	}

	public function testANewAccountUnderTheSameUserIdInheritsNothing(): void {
		$this->keeper->mkdir('shared');
		$this->keeper->put('shared/cut.mp4', 'not really a video');
		$gone = $this->user($this->goneId);
		$this->shareSharedWith($this->goneId);
		$gone->put('own.mp4', 'not really a video');
		// Of a folder of their own, which goes with the account
		$gone->mkdir('job');
		$gone->put('job/take.mp4', 'not really a video');
		$own = $gone->ocs('POST', '/projects', ['folderId' => $gone->fileId('job')])['data']['id'];

		// A Folder Project on the keeper's folder, and a Project of their own, both made by the account that goes
		$folderProject = $gone->ocs('POST', '/projects', ['folderId' => $gone->fileId('shared')]);
		self::assertSame(201, $folderProject['status'], json_encode($folderProject['data']));
		$folderProject = $folderProject['data']['id'];
		// Resharing in Files is not Share in Deliver: the folder's owner gives it (ADR 0016)
		self::assertSame(200, $this->keeper->ocs('PUT', "/projects/$folderProject/members", ['type' => 'user', 'principal' => $this->goneId, 'level' => 'manage', 'share' => true, 'approve' => true])['status']);
		// Seen as a Member under "as in Files" when newcomers change to View
		self::assertSame(200, $this->keeper->ocs('PUT', "/projects/$folderProject", ['newcomers' => 'view'])['status']);
		$named = $gone->ocs('POST', '/projects', ['name' => 'Mine'])['data']['id'];
		self::assertSame(201, $gone->ocs('POST', '/assets', ['fileId' => $gone->fileId('own.mp4'), 'projectId' => $named])['status']);
		$cut = $gone->ocs('GET', '/files/' . $gone->fileId('shared/cut.mp4') . '/asset')['data'];
		$comment = $gone->ocs('POST', "/versions/{$cut['versionId']}/comments", ['inFrame' => 3, 'body' => 'logo late'])['data'];
		$gone->ocs('PUT', "/comments/{$comment['id']}/reactions", ['emoji' => '👍']);
		$gone->ocs('PUT', "/versions/{$cut['versionId']}/approval", ['status' => 'approved']);
		$link = $gone->ocs('POST', "/projects/$folderProject/links")['data'];
		$reviewer = $gone->ocs('POST', "/links/{$link['id']}/reviewers", ['name' => 'Kim', 'email' => 'kim@example.test'])['data'];

		self::assertSame(200, $this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->goneId}")['status']);
		$again = $this->user($this->goneId);

		self::assertSame([], $again->ocs('GET', '/projects')['data'], 'no Project of the old account, not even No Project');
		self::assertSame(404, $again->ocs('GET', "/projects/$named")['status']);
		self::assertSame('0', $this->ask("SELECT COUNT(*) FROM *PREFIX*deliver_projects WHERE id IN ($named, $own)"), 'both deleted for good');
		self::assertSame(404, $again->ocs('GET', "/links/{$link['id']}/reviewers")['status']);
		self::assertNotSame(200, $again->ocs('POST', "/reviewers/{$reviewer['id']}/key")['status'], 'nor its Reviewers');
		$visitor = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $link['token']);
		self::assertSame(404, $visitor->raw('')['status'], 'its links stop working');

		// The Folder Project passes to whoever owns the folder
		$kept = $this->keeper->ocs('GET', "/projects/$folderProject");
		self::assertSame(200, $kept['status']);
		self::assertTrue($kept['data']['manages']);
		$left = $this->keeper->ocs('GET', "/projects/$folderProject/links")['data'];
		self::assertSame([], $left['links'], 'the links the account made are gone');
		self::assertSame(['Kim'], array_column($left['reviewers'], 'name'), 'its Reviewers stay with the Project');

		// Comments and Approvals stay, by a Deleted user the new account is not
		$this->shareSharedWith($this->goneId);
		self::assertSame('view', $again->ocs('GET', "/projects/$folderProject")['data']['access']['level'], 'a newcomer, not who the old account was seen as');
		$listed = $again->ocs('GET', "/versions/{$cut['versionId']}/comments")['data'];
		self::assertSame('logo late', $listed['comments'][0]['body']);
		self::assertSame('deleted', $listed['comments'][0]['author']['type']);
		self::assertSame('deleted', $listed['comments'][0]['reactions'][0]['authors'][0]['type']);
		self::assertSame('deleted', $listed['approvals'][0]['author']['type']);
		self::assertSame(403, $again->ocs('PUT', "/comments/{$comment['id']}", ['body' => 'mine now'])['status']);
	}
}
