<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\TestCase;

/**
 * A deleted Asset waits under Deleted Assets of its Project with its review
 * data, its files in the trash of Files, until it is restored with them or
 * goes for good (story 202, ADR 0025).
 */
class DeletedAssetTest extends TestCase {
	private NextcloudClient $nc;
	private string $root;
	private string $admin;
	/** @var list<int> Projects to remove before their folders go */
	private array $projects = [];
	/** @var list<string> */
	private array $users = [];

	protected function setUp(): void {
		$this->admin = getenv('DELIVER_TEST_USER') ?: 'admin';
		$this->nc = new NextcloudClient(
			getenv('DELIVER_TEST_URL') ?: 'http://localhost',
			$this->admin,
			getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123',
		);
		$this->root = 'deliver-test-' . bin2hex(random_bytes(4));
		$this->nc->mkdir($this->root);
		$this->nc->emptyTrash();
	}

	protected function tearDown(): void {
		foreach (array_reverse($this->projects) as $id) {
			$this->nc->deleteProject($id);
		}
		foreach ($this->users as $user) {
			$this->nc->ocsForm('DELETE', "/ocs/v2.php/cloud/users/$user");
		}
		$this->nc->delete($this->root);
	}

	/** @return int a Folder Project of the test folder with these files in it */
	private function project(string ...$names): int {
		foreach ($names as $name) {
			$this->nc->put("{$this->root}/$name", 'not really a video');
		}
		$created = $this->nc->ocs('POST', '/projects', ['folderId' => $this->nc->fileId($this->root)]);
		self::assertSame(201, $created['status'], json_encode($created['data']));
		$this->projects[] = $created['data']['id'];
		return $created['data']['id'];
	}

	/** @return array<string, array<string, mixed>> the Assets of a Project by name */
	private function assets(int $projectId): array {
		$shown = $this->nc->ocs('GET', "/projects/$projectId");
		self::assertSame(200, $shown['status'], json_encode($shown['data']));
		return array_column($shown['data']['assets'], null, 'name');
	}

	/** @return array<string, array<string, mixed>> the Deleted Assets of a Project by name */
	private function deleted(int $projectId): array {
		$listed = $this->nc->ocs('GET', "/projects/$projectId/deleted-assets");
		self::assertSame(200, $listed['status'], json_encode($listed['data']));
		return array_column($listed['data']['assets'], null, 'name');
	}

	/** The name a top-level file has in the trash of Files */
	private function trashName(string $name): string {
		$trash = $this->nc->request('PROPFIND', '/remote.php/dav/trashbin/' . rawurlencode($this->admin) . '/trash', null, ['Depth: 1'])['body'];
		self::assertSame(1, preg_match('#/trash/(' . preg_quote(rawurlencode($name), '#') . '\.d\d+)/?<#', $trash, $m), "$name is not in the trash");
		return $m[1];
	}

	private function createUser(): NextcloudClient {
		$user = 'deliver-member-' . bin2hex(random_bytes(4));
		$password = 'Member-' . bin2hex(random_bytes(8));
		$created = $this->nc->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $user, 'password' => $password]);
		self::assertSame(200, $created['status'], json_encode($created['data']));
		$this->users[] = $user;
		return $this->nc->withUser($user, $password);
	}

	/** Runs PHP inside this Nextcloud, for what no API does: the days passing */
	private function inNextcloud(string $code): void {
		exec('php -r ' . escapeshellarg('require "/var/www/html/lib/base.php"; \\OCP\\Server::get(\\OCP\\App\\IAppManager::class)->loadApp("deliver"); ' . $code) . ' 2>&1', $output, $status);
		self::assertSame(0, $status, implode("\n", $output));
	}

	public function testADeletedAssetIsRestoredWithItsFilesAndItsReview(): void {
		$projectId = $this->project('cut_v1.mp4', 'cut_v2.mp4', 'other.mp4');
		$cut = $this->assets($projectId)['cut'];
		[$v2, $v1] = $cut['versions'];
		self::assertSame(201, $this->nc->ocs('POST', "/versions/{$v2['id']}/comments", ['inFrame' => 1, 'body' => 'note'])['status']);
		self::assertSame(200, $this->nc->ocs('PUT', "/versions/{$v2['id']}/approval", ['status' => 'changes'])['status']);
		$link = $this->nc->ocs('POST', "/projects/$projectId/links")['data'];
		$leon = $this->nc->ocs('POST', "/links/{$link['id']}/reviewers", ['name' => 'Leon'])['data'];
		$visitor = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $link['token']);
		self::assertSame(200, $visitor->call('GET', "/api/context?versionId={$v2['id']}&r={$leon['key']}")['status']);

		$before = time();
		self::assertSame(200, $this->nc->ocs('DELETE', "/assets/{$cut['id']}/files")['status']);
		self::assertSame(['other'], array_keys($this->assets($projectId)), 'gone from the Project, not Missing');
		self::assertSame(404, $this->nc->davStatus('PROPFIND', "{$this->root}/cut_v2.mp4"), 'its files in the trash of Files');
		self::assertSame(404, $this->nc->ocs('GET', "/versions/{$v2['id']}/comments")['status'], 'nobody opens it meanwhile');
		self::assertSame(404, $visitor->call('GET', "/api/context?versionId={$v2['id']}&r={$leon['key']}")['status'], 'nor on a Review Link');
		$listedProject = array_column($this->nc->ocs('GET', '/projects')['data'], null, 'id')[$projectId];
		self::assertSame([1, 1], [$listedProject['deletedAssets'], $listedProject['activity']['assets']], 'counted apart, for the menu of the Project');
		self::assertSame(1, $this->nc->ocs('GET', "/projects/$projectId")['data']['deletedAssets'], 'and for the end of the Project, where it was deleted');

		$listed = $this->deleted($projectId)['cut'] ?? null;
		self::assertNotNull($listed, 'listed under Deleted Assets of its Project');
		self::assertSame([$cut['id'], 2, 1, 'admin'], [$listed['id'], $listed['versions'], $listed['comments'], $listed['deletedBy']]);
		self::assertGreaterThanOrEqual($before, $listed['deletedAt']);
		self::assertSame($listed['deletedAt'] + 30 * 86400, $listed['goesAt'], 'for 30 days unless the admin set otherwise');
		$stranger = $this->createUser();
		self::assertSame(404, $stranger->ocs('GET', "/projects/$projectId/deleted-assets")['status']);
		self::assertSame(404, $stranger->ocs('POST', "/deleted-assets/{$cut['id']}/restore")['status'], 'only whoever may change the Project knows of it');
		self::assertSame(404, $stranger->ocs('DELETE', "/deleted-assets/{$cut['id']}")['status']);

		// The older cut is deleted for good in Files meanwhile
		$this->nc->request('DELETE', '/remote.php/dav/trashbin/' . rawurlencode($this->admin) . '/trash/' . $this->trashName('cut_v1.mp4'));

		self::assertSame(200, $this->nc->ocs('POST', "/deleted-assets/{$cut['id']}/restore")['status']);
		$back = $this->assets($projectId)['cut'] ?? null;
		self::assertNotNull($back, 'back in its Project');
		self::assertSame([$cut['id'], [2 => 'ready', 1 => 'missing']], [$back['id'], array_column($back['versions'], 'state', 'number')], 'with the file still in the trash, the other one Missing');
		self::assertSame(207, $this->nc->davStatus('PROPFIND', "{$this->root}/cut_v2.mp4"), 'back where it was');
		$comments = $this->nc->ocs('GET', "/versions/{$v2['id']}/comments")['data'];
		self::assertSame('note', $comments['comments'][0]['body'] ?? null, 'its Comments back');
		self::assertSame('changes', $comments['approvals'][0]['status'] ?? null, 'and its Approvals');
		self::assertSame('Deliver', $this->nc->lockedBy("{$this->root}/cut_v2.mp4"), 'locked again');
		self::assertSame(200, $visitor->call('GET', "/api/context?versionId={$v2['id']}&r={$leon['key']}")['status'], 'on its Review Link again');
		self::assertSame([], $this->deleted($projectId));
		self::assertSame(404, $this->nc->ocs('POST', "/deleted-assets/{$cut['id']}/restore")['status'], 'once');
	}

	public function testAFileRestoredByHandWaitsForItsAsset(): void {
		$projectId = $this->project('cut.mp4');
		$cut = $this->assets($projectId)['cut'];
		self::assertSame(201, $this->nc->ocs('POST', "/versions/{$cut['versions'][0]['id']}/comments", ['inFrame' => 1, 'body' => 'note'])['status']);
		$this->nc->ocs('DELETE', "/assets/{$cut['id']}/files");
		$this->nc->restoreFromTrash('cut.mp4');
		self::assertNull($this->nc->lockedBy("{$this->root}/cut.mp4"), 'not locked meanwhile');

		self::assertSame([], $this->assets($projectId), 'Auto Intake leaves it to its Deleted Asset');
		self::assertSame(404, $this->nc->ocs('GET', "/files/{$cut['versions'][0]['fileId']}/asset")['status']);
		$enabled = $this->nc->ocs('POST', '/assets', ['fileId' => $cut['versions'][0]['fileId']]);
		self::assertSame(409, $enabled['status'], json_encode($enabled['data']));
		self::assertStringContainsString('Deleted Assets', $enabled['data']['message']);

		self::assertSame(200, $this->nc->ocs('POST', "/deleted-assets/{$cut['id']}/restore")['status']);
		self::assertSame('ready', $this->assets($projectId)['cut']['versions'][0]['state']);
	}

	public function testADeletedAssetGoesForGoodAtOnceOrWhenItsTimeIsUp(): void {
		$projectId = $this->project('cut.mp4', 'other.mp4');
		$assets = $this->assets($projectId);
		$versionId = $assets['cut']['versions'][0]['id'];
		$this->nc->ocs('POST', "/versions/$versionId/comments", ['inFrame' => 1, 'body' => 'note']);
		foreach ($assets as $asset) {
			self::assertSame(200, $this->nc->ocs('DELETE', "/assets/{$asset['id']}/files")['status']);
		}

		self::assertSame(200, $this->nc->ocs('DELETE', "/deleted-assets/{$assets['cut']['id']}")['status']);
		self::assertSame(['other'], array_keys($this->deleted($projectId)));
		self::assertSame(404, $this->nc->ocs('POST', "/deleted-assets/{$assets['cut']['id']}/restore")['status'], 'gone with its review');
		$this->trashName('cut.mp4');

		$days = $this->nc->ocs('GET', '/admin/settings')['data']['settings']['deletedDays'];
		$other = $assets['other']['id'];
		try {
			self::assertSame(200, $this->nc->ocs('PUT', '/admin/settings', ['deletedDays' => 2])['status']);
			$this->inNextcloud("\\OCP\\Server::get(\\OCP\\IDBConnection::class)->executeStatement('UPDATE *PREFIX*deliver_assets SET deleted_at = deleted_at - 86400 WHERE id = $other');");
			$this->inNextcloud('\\OCP\\Server::get(\\OCA\\Deliver\\Service\\ProjectService::class)->scanAll();');
			self::assertSame(['other'], array_keys($this->deleted($projectId)), 'a day of two');

			$this->inNextcloud("\\OCP\\Server::get(\\OCP\\IDBConnection::class)->executeStatement('UPDATE *PREFIX*deliver_assets SET deleted_at = deleted_at - 86400 WHERE id = $other');");
			$this->inNextcloud('\\OCP\\Server::get(\\OCA\\Deliver\\Service\\ProjectService::class)->scanAll();');
			self::assertSame([], $this->deleted($projectId), 'gone for good after two days');
			$this->trashName('other.mp4');
		} finally {
			$this->nc->ocs('PUT', '/admin/settings', ['deletedDays' => $days]);
		}
	}

	public function testTheTimeOfADeletedAssetRunsOnInTheArchive(): void {
		$projectId = $this->project('cut.mp4', 'other.mp4');
		$cut = $this->assets($projectId)['cut'];
		self::assertSame(200, $this->nc->ocs('DELETE', "/assets/{$cut['id']}/files")['status']);
		self::assertSame(200, $this->nc->ocs('POST', "/projects/$projectId/archive")['status']);
		try {
			$days = $this->nc->ocs('GET', '/admin/settings')['data']['settings']['deletedDays'];
			$this->inNextcloud("\\OCP\\Server::get(\\OCP\\IDBConnection::class)->executeStatement('UPDATE *PREFIX*deliver_assets SET deleted_at = deleted_at - 86400 * ($days + 1) WHERE id = {$cut['id']}');");
			$this->inNextcloud('\\OCP\\Server::get(\\OCA\\Deliver\\Service\\ProjectService::class)->scanAll();');
			// Gone for good though nobody could restore it from the archive (decided 2026-12-17, Joshua)
			$this->inNextcloud("echo \\OCP\\Server::get(\\OCA\\Deliver\\Db\\AssetMapper::class)->find({$cut['id']}) === null ? '' : exit(1);");
		} finally {
			$this->nc->ocs('DELETE', "/projects/$projectId/archive");
		}
		self::assertSame([], $this->deleted($projectId));
		self::assertSame(['other'], array_keys($this->assets($projectId)));
	}

	public function testDeletedAssetsStayDeletedWithTheirProject(): void {
		$projectId = $this->project('cut.mp4', 'other.mp4');
		$cut = $this->assets($projectId)['cut'];
		$this->nc->ocs('DELETE', "/assets/{$cut['id']}/files");

		// A Deleted Project keeps its Deleted Assets as they were
		self::assertSame(200, $this->nc->ocs('DELETE', "/projects/$projectId")['status']);
		self::assertSame(404, $this->nc->ocs('POST', "/deleted-assets/{$cut['id']}/restore")['status'], 'restored with the Project first');
		self::assertSame(200, $this->nc->ocs('POST', "/deleted-projects/$projectId/restore")['status']);
		self::assertSame(['other'], array_keys($this->assets($projectId)));
		self::assertSame(['cut'], array_keys($this->deleted($projectId)));

		// An Archived Project is read only, its Deleted Assets too
		self::assertSame(200, $this->nc->ocs('POST', "/projects/$projectId/archive")['status']);
		self::assertSame(403, $this->nc->ocs('GET', "/projects/$projectId/deleted-assets")['status']);
		self::assertSame(0, $this->nc->ocs('GET', "/projects/$projectId")['data']['deletedAssets'], 'nor offered at its end');
		self::assertSame(404, $this->nc->ocs('POST', "/deleted-assets/{$cut['id']}/restore")['status']);
		self::assertSame(200, $this->nc->ocs('DELETE', "/projects/$projectId/archive")['status']);

		// Deleted for good, the Project takes them along
		$this->nc->ocs('DELETE', "/projects/$projectId");
		self::assertSame(200, $this->nc->ocs('DELETE', "/deleted-projects/$projectId")['status']);
		array_pop($this->projects);
		$this->inNextcloud("echo \\OCP\\Server::get(\\OCA\\Deliver\\Db\\AssetMapper::class)->find({$cut['id']}) === null ? '' : exit(1);");
	}
}
