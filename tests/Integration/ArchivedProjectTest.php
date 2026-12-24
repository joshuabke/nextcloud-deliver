<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/** Archived Projects (ADR 0024): read, never changed, and their review outlasts their files */
class ArchivedProjectTest extends TestCase {
	private const USER = 'deliver-archive';
	private const MATE = 'deliver-archive-mate';
	private const PASSWORD = 'deliver-archive-4711';

	private NextcloudClient $admin;
	private NextcloudClient $nc;
	private NextcloudClient $mate;
	private string $root;
	private int $projectId;

	protected function setUp(): void {
		$this->admin = new NextcloudClient(
			getenv('DELIVER_TEST_URL') ?: 'http://localhost',
			getenv('DELIVER_TEST_USER') ?: 'admin',
			getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123',
		);
		foreach ([self::USER, self::MATE] as $uid) {
			$this->admin->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $uid, 'password' => self::PASSWORD]);
		}
		$this->nc = $this->admin->withUser(self::USER, self::PASSWORD);
		$this->mate = $this->admin->withUser(self::MATE, self::PASSWORD);
		$this->root = 'archive-' . bin2hex(random_bytes(4));
		$this->nc->mkdir($this->root);
		$this->nc->put("{$this->root}/cut.mp4", 'not really a video');
		$this->nc->put("{$this->root}/teaser.mp4", 'not really a video');
		$created = $this->nc->ocs('POST', '/projects', ['folderId' => $this->nc->fileId($this->root)]);
		self::assertSame(201, $created['status'], json_encode($created['data']));
		$this->projectId = $created['data']['id'];
	}

	protected function tearDown(): void {
		$this->nc->deleteProject($this->projectId);
		foreach ([self::USER, self::MATE] as $uid) {
			$this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/$uid");
		}
	}

	/** @return array<string, mixed> the Project as a Member sees it */
	private function project(?NextcloudClient $as = null): array {
		return ($as ?? $this->nc)->ocs('GET', "/projects/{$this->projectId}")['data'];
	}

	/** @return array<string, mixed> the newest Version of an Asset */
	private function version(string $asset): array {
		return array_column($this->project()['assets'], null, 'name')[$asset]['versions'][0];
	}

	private function archive(bool $trashFiles = false): void {
		self::assertSame(
			['status' => 200, 'data' => ['kept' => []]],
			$this->nc->ocs('POST', "/projects/{$this->projectId}/archive", ['trashFiles' => $trashFiles]),
		);
	}

	private function unarchive(): void {
		self::assertSame(200, $this->nc->ocs('DELETE', "/projects/{$this->projectId}/archive")['status']);
	}

	/** Runs PHP inside this Nextcloud, for what no API does: the days passing */
	private function inNextcloud(string $code): string {
		exec('php -r ' . escapeshellarg('require "/var/www/html/lib/base.php"; \\OCP\\Server::get(\\OCP\\App\\IAppManager::class)->loadApp("deliver"); ' . $code) . ' 2>&1', $output, $status);
		self::assertSame(0, $status, implode("\n", $output));
		return implode("\n", $output);
	}

	private function scan(): void {
		$this->inNextcloud('\\OCP\\Server::get(\\OCA\\Deliver\\Service\\ProjectService::class)->scanAll();');
	}

	public function testAnArchivedProjectIsOnlyReadUntilItIsUnarchived(): void {
		$cut = $this->version('cut');
		$commented = $this->nc->ocs('POST', "/versions/{$cut['id']}/comments", ['inFrame' => 1, 'body' => 'note']);
		self::assertSame(201, $commented['status']);
		self::assertSame('Deliver', $this->nc->lockedBy("{$this->root}/cut.mp4"));
		$link = $this->nc->ocs('POST', "/projects/{$this->projectId}/links")['data'];
		$visitor = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $link['token']);
		self::assertSame(200, $visitor->call('GET', '/api/assets')['status']);

		$before = time();
		$this->archive();
		$listed = array_column($this->nc->ocs('GET', '/projects')['data'], null, 'id')[$this->projectId];
		self::assertGreaterThanOrEqual($before, $listed['archivedAt']);
		self::assertSame([self::USER, true, false], [$listed['archivedBy'], $listed['unarchives'], $listed['manages']]);
		self::assertSame('Deliver', $this->nc->lockedBy("{$this->root}/cut.mp4"), 'its files stay locked');
		$sidebar = $this->nc->ocs('GET', "/files/{$cut['fileId']}/asset")['data'];
		self::assertSame([true, true], [$sidebar['locked'], $sidebar['archived']], 'and the Files sidebar tells why');
		self::assertSame(404, $visitor->call('GET', '/api/assets')['status'], 'its Review Links are closed');

		$comments = $this->nc->ocs('GET', "/versions/{$cut['id']}/comments");
		self::assertSame([200, 'note', false], [$comments['status'], $comments['data']['comments'][0]['body'], $comments['data']['canComment']], 'read, but not written');
		$assetId = array_column($this->project()['assets'], 'id', 'name')['cut'];
		$commentId = $commented['data']['id'];
		foreach ([
			['POST', "/versions/{$cut['id']}/comments", ['inFrame' => 2, 'body' => 'another']],
			['PUT', "/comments/$commentId", ['body' => 'changed']],
			['DELETE', "/comments/$commentId", []],
			['PUT', "/assets/$assetId", ['dueDate' => '2030-01-01']],
			['PUT', "/assets/$assetId/project", ['projectId' => 0]],
			['DELETE', "/assets/$assetId/files", []],
			['PUT', "/versions/{$cut['id']}", ['number' => 7]],
			['PUT', "/projects/{$this->projectId}", ['fpsNum' => 24]],
			['POST', "/projects/{$this->projectId}/links", []],
			['GET', "/projects/{$this->projectId}/members", []],
			['POST', "/projects/{$this->projectId}/archive", []],
		] as [$method, $path, $json]) {
			self::assertSame(403, $this->nc->ocs($method, $path, $json)['status'], "$method $path");
		}
		self::assertSame(409, $this->nc->ocs('POST', '/assets', ['fileId' => $cut['fileId'], 'newAsset' => true])['status'], 'nor is its file taken elsewhere');

		$this->unarchive();
		self::assertNull($this->project()['archivedAt']);
		self::assertTrue($this->project()['manages']);
		self::assertSame('Deliver', $this->nc->lockedBy("{$this->root}/cut.mp4"));
		self::assertSame(404, $visitor->call('GET', '/api/assets')['status'], 'its Review Links paused');
		self::assertFalse($this->nc->ocs('GET', "/projects/{$this->projectId}/links")['data']['links'][0]['review']);
		self::assertSame(200, $this->nc->ocs('PUT', "/links/{$link['id']}", ['review' => true])['status']);
		self::assertSame(200, $visitor->call('GET', '/api/assets')['status'], 'until a Member switches them on');
	}

	/** @return list<array{bool}> whether the hourly scan sees the files gone before the Project is unarchived */
	public static function scanned(): array {
		return [[true], [false]];
	}

	#[DataProvider('scanned')]
	public function testTheReviewOutlastsTheFiles(bool $scanned): void {
		$cut = $this->version('cut');
		$this->nc->ocs('POST', "/versions/{$cut['id']}/comments", ['inFrame' => 1, 'body' => 'note']);
		$this->archive(true);
		self::assertSame(404, $this->nc->davStatus('PROPFIND', "{$this->root}/cut.mp4"), 'its lock does not keep it from the trash');
		$this->nc->emptyTrash();
		if ($scanned) {
			$this->scan();
			self::assertSame('missing', $this->version('cut')['state']);
			self::assertSame('missing', $this->version('teaser')['state']);
			self::assertSame('note', $this->nc->ocs('GET', "/versions/{$cut['id']}/comments")['data']['comments'][0]['body'] ?? null);
		}

		$this->unarchive();
		$this->scan();
		self::assertSame('note', $this->nc->ocs('GET', "/versions/{$cut['id']}/comments")['data']['comments'][0]['body'] ?? null, 'also once the Project is in use again');
		self::assertSame(201, $this->nc->ocs('POST', "/versions/{$cut['id']}/comments", ['inFrame' => 2, 'body' => 'another'])['status']);
	}

	public function testAFileBackFromTheTrashIsReviewedAgain(): void {
		$this->archive(true);
		self::assertSame('missing', $this->version('cut')['state']);
		$this->nc->restoreFromTrash('cut.mp4');
		self::assertSame('ready', $this->version('cut')['state']);
		// Once in use again, a file deleted for good takes its review along as ever
		$this->unarchive();
		$this->nc->delete("{$this->root}/cut.mp4");
		$this->nc->emptyTrash();
		$this->scan();
		self::assertNotContains('cut', array_column($this->project()['assets'], 'name'));
	}

	public function testAFileBackFromTheTrashIsLockedOnceItsProjectIsInUseAgain(): void {
		$path = "{$this->root}/cut.mp4";
		self::assertSame(201, $this->nc->ocs('POST', "/versions/{$this->version('cut')['id']}/comments", ['inFrame' => 1, 'body' => 'note'])['status']);
		$this->archive(true);
		$this->nc->restoreFromTrash('cut.mp4');
		self::assertSame('ready', $this->version('cut')['state']);
		self::assertNull($this->nc->lockedBy($path), 'archiving freed what it sent to the trash');
		$this->unarchive();
		self::assertSame('Deliver', $this->nc->lockedBy($path));
	}

	public function testAFileBackAfterTheArchiveGetsItsDerivedMedia(): void {
		$id = $this->version('cut')['id'];
		$queued = fn () => $this->inNextcloud("echo \\OCP\\Server::get(\\OCA\\Deliver\\Db\\JobMapper::class)->findPending($id, 'probe') === null ? 'none' : 'queued';");
		self::assertSame('queued', $queued(), 'not read yet');
		$this->archive(true);
		self::assertSame('none', $queued(), 'nothing to read');
		$this->unarchive();
		self::assertSame('none', $queued());
		$this->nc->restoreFromTrash('cut.mp4');
		self::assertSame('queued', $queued());
	}

	public function testNothingNewJoinsAnArchivedProject(): void {
		$this->archive();
		$this->nc->put("{$this->root}/late.mp4", 'not really a video');
		$this->scan();
		$names = fn () => array_column($this->project()['assets'], 'name');
		self::assertNotContains('late', $names(), 'Auto Intake takes nothing in');
		self::assertSame([], $this->project()['notEnabled'], 'nor is it offered');
		$refused = $this->nc->ocs('POST', '/assets', ['fileId' => $this->nc->fileId("{$this->root}/late.mp4")]);
		self::assertSame(403, $refused['status']);
		self::assertStringContainsString('archived', $refused['data']['message']);

		$this->unarchive();
		self::assertContains('late', $names());
	}

	public function testProxiesGoAfterAWhileAndPreviewsStay(): void {
		$id = $this->version('cut')['id'];
		$this->archive();
		$sql = fn (string $query) => $this->inNextcloud("\\OCP\\Server::get(\\OCP\\IDBConnection::class)->executeStatement('$query');");
		$sql("UPDATE *PREFIX*deliver_versions SET proxy_state = \\'ready\\', scrub_state = \\'ready\\', thumbs_state = \\'ready\\', waveform_state = \\'ready\\' WHERE id = $id");
		$states = function () use ($id): array {
			$derived = array_column($this->nc->ocs('GET', "/versions/$id")['data']['versions'], null, 'id')[$id]['derived'];
			return array_map(static fn (string $kind) => $derived[$kind]['state'], ['proxy', 'scrub', 'thumbs', 'waveform']);
		};
		$this->scan();
		self::assertSame(['ready', 'ready', 'ready', 'ready'], $states(), 'an archive by mistake costs none');
		$sql("UPDATE *PREFIX*deliver_projects SET archived_at = archived_at - 30 * 86400 WHERE id = {$this->projectId}");
		$this->scan();
		self::assertSame(['none', 'none', 'ready', 'ready'], $states());
	}

	public function testAnEntryDoesNotKeepAnArchiveWhoseFilesAreThereInSight(): void {
		$share = $this->nc->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', ['path' => "/{$this->root}/cut.mp4", 'shareType' => 0, 'shareWith' => self::MATE, 'permissions' => 19]);
		self::assertSame(200, $this->nc->ocs('PUT', "/projects/{$this->projectId}/members", ['type' => 'user', 'principal' => self::MATE, 'level' => 'manage'])['status']);
		$this->archive();
		self::assertSame(200, $this->mate->ocs('GET', "/projects/{$this->projectId}")['status']);
		$this->nc->ocsForm('DELETE', "/ocs/v2.php/apps/files_sharing/api/v1/shares/{$share['data']['id']}");
		self::assertSame(404, $this->mate->ocs('GET', "/projects/{$this->projectId}")['status'], 'Files took it away');
	}

	public function testAnEntryWithoutFilesInReachKeepsNoArchiveInSight(): void {
		$share = $this->nc->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', ['path' => "/{$this->root}/cut.mp4", 'shareType' => 0, 'shareWith' => self::MATE, 'permissions' => 19]);
		self::assertSame(200, $this->nc->ocs('PUT', "/projects/{$this->projectId}/members", ['type' => 'user', 'principal' => self::MATE, 'level' => 'manage'])['status']);
		$this->nc->ocsForm('DELETE', "/ocs/v2.php/apps/files_sharing/api/v1/shares/{$share['data']['id']}");
		$this->archive(true);
		self::assertSame(404, $this->mate->ocs('GET', "/projects/{$this->projectId}")['status'], 'their entry stayed, their access did not');
		self::assertSame(404, $this->mate->ocs('DELETE', "/projects/{$this->projectId}/archive")['status']);
	}

	public function testWhoeverManagesItKeepsItInSightOnceItsFilesAreGone(): void {
		$this->nc->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', ['path' => "/{$this->root}/cut.mp4", 'shareType' => 0, 'shareWith' => self::MATE, 'permissions' => 19]);
		self::assertSame(200, $this->nc->ocs('PUT', "/projects/{$this->projectId}/members", ['type' => 'user', 'principal' => self::MATE, 'level' => 'manage'])['status']);
		$cut = $this->version('cut');
		$this->archive();
		$this->nc->delete($this->root);
		$this->nc->emptyTrash();
		$this->scan();
		$this->inNextcloud('\\OCP\\Server::get(\\OCA\\Deliver\\Service\\ProjectMembers::class)->forgetLostAll();');
		self::assertNotNull($this->project($this->mate)['archivedAt'] ?? null, 'Files no longer tells, their entry does');
		self::assertSame(200, $this->mate->ocs('GET', "/versions/{$cut['id']}/comments")['status']);
		self::assertSame(200, $this->mate->ocs('DELETE', "/projects/{$this->projectId}/archive")['status']);
	}

	public function testOnlyWhoeverMayDeleteAProjectArchivesIt(): void {
		$this->nc->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', ['path' => "/{$this->root}", 'shareType' => 0, 'shareWith' => self::MATE, 'permissions' => 1]);
		self::assertSame(403, $this->mate->ocs('POST', "/projects/{$this->projectId}/archive")['status']);
		$this->archive();
		self::assertSame([false, 'view'], [$this->project($this->mate)['unarchives'], $this->project($this->mate)['access']['level']], 'a Member reads it');
		self::assertSame(403, $this->mate->ocs('DELETE', "/projects/{$this->projectId}/archive")['status']);
		self::assertSame(403, $this->mate->ocs('DELETE', "/projects/{$this->projectId}")['status']);

		self::assertSame(200, $this->nc->ocs('DELETE', "/projects/{$this->projectId}")['status'], 'deleted from the archive');
		self::assertSame(200, $this->nc->ocs('POST', "/deleted-projects/{$this->projectId}/restore")['status']);
		self::assertNotNull($this->project()['archivedAt'], 'and restored to it');
	}
}
