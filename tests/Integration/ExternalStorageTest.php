<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\Attributes\TestWith;
use PHPUnit\Framework\TestCase;

/**
 * Files on an external storage (files_external, the Local backend) are on a
 * Review Link like any other, as far as Files lets the Member who made it
 * share them (ADR 0010). files_external makes a storage with "Enable
 * sharing" off, so the Project says which Assets its Member's links leave out
 * instead of the link silently showing nothing.
 */
class ExternalStorageTest extends TestCase {
	private NextcloudClient $admin;
	private NextcloudClient $member;
	private string $uid;
	private string $dir;
	private int $storageId;
	private int $projectId;
	/** Whether this test switched files_external on, to switch it off again for the rest of the run */
	private bool $enabledApp = false;
	/** @var list<string> */
	private array $others = [];

	protected function setUp(): void {
		$this->admin = new NextcloudClient(
			getenv('DELIVER_TEST_URL') ?: 'http://localhost',
			getenv('DELIVER_TEST_USER') ?: 'admin',
			getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123',
		);
		// Through the web server: an app enabled by occ stays off for Apache until its cached app config expires
		$enabled = $this->admin->ocsForm('GET', '/ocs/v2.php/cloud/apps?filter=enabled');
		self::assertSame(200, $enabled['status'], json_encode($enabled['data']));
		if (!in_array('files_external', $enabled['data']['apps'], true)) {
			$on = $this->admin->ocsForm('POST', '/ocs/v2.php/cloud/apps/files_external');
			self::assertSame(200, $on['status'], json_encode($on['data']));
			$this->enabledApp = true;
		}
		$this->uid = 'deliver-ext-' . bin2hex(random_bytes(4));
		$password = 'Member-' . bin2hex(random_bytes(8));
		$made = $this->admin->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $this->uid, 'password' => $password]);
		self::assertSame(200, $made['status'], json_encode($made['data']));
		$this->member = $this->admin->withUser($this->uid, $password);

		// A host directory as the tester has it, readable and writable by the web server, mounted for this Member alone
		$this->dir = sys_get_temp_dir() . '/' . $this->uid;
		mkdir($this->dir);
		file_put_contents("{$this->dir}/track.mp3", 'not really audio');
		file_put_contents("{$this->dir}/track-v2.mp3", 'not really audio either');
		$created = $this->occ('files_external:create /Music local null::null -c datadir=' . escapeshellarg($this->dir));
		self::assertSame(1, preg_match('/id (\d+)/', $created, $m), $created);
		$this->storageId = (int)$m[1];
		$this->occ("files_external:applicable {$this->storageId} --add-user " . escapeshellarg($this->uid));
		// Making the user set up their mounts and cached them for minutes, without this one; listing their root sets all of them up again
		$listed = $this->member->request('PROPFIND', "/remote.php/dav/files/{$this->uid}/", null, ['Depth: 1']);
		self::assertSame(207, $listed['status']);

		$project = $this->member->ocs('POST', '/projects', ['name' => 'Album']);
		self::assertSame(201, $project['status'], json_encode($project['data']));
		$this->projectId = $project['data']['id'];
		$enabled = $this->member->ocs('POST', '/assets', ['fileId' => $this->member->fileId('Music/track.mp3'), 'projectId' => $this->projectId, 'newAsset' => true]);
		self::assertSame(201, $enabled['status'], json_encode($enabled['data']));
	}

	protected function tearDown(): void {
		if (isset($this->projectId)) {
			$this->member->deleteProject($this->projectId);
		}
		if (isset($this->storageId)) {
			$this->occ("files_external:delete -y {$this->storageId}");
		}
		foreach (isset($this->uid) ? [$this->uid, ...$this->others] : [] as $uid) {
			$this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/$uid");
		}
		if ($this->enabledApp) {
			$this->admin->ocsForm('DELETE', '/ocs/v2.php/cloud/apps/files_external');
		}
		if (isset($this->dir)) {
			array_map('unlink', glob("{$this->dir}/*") ?: []);
			@rmdir($this->dir);
		}
	}

	private function occ(string $args): string {
		exec("php /var/www/html/occ $args 2>&1", $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
		return implode("\n", $output);
	}

	/** @return array{PublicClient, list<array<string, mixed>>} a Reviewer on a new Review Link of the Member's, and the Assets it shows them */
	private function onNewLink(): array {
		$link = $this->member->ocs('POST', "/projects/{$this->projectId}/links");
		self::assertSame(201, $link['status'], json_encode($link['data']));
		$reviewer = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $link['data']['token']);
		$shown = $reviewer->call('GET', '/api/assets');
		self::assertSame(200, $shown['status'], json_encode($shown['data']));
		return [$reviewer, $shown['data']];
	}

	/** @return list<bool> each Asset's offLinks on the Project page */
	private function offLinks(): array {
		$project = $this->member->ocs('GET', "/projects/{$this->projectId}");
		self::assertSame(200, $project['status'], json_encode($project['data']));
		return array_column($project['data']['assets'], 'offLinks');
	}

	/** @return array{string, int} what the Member calls a new file of this size on the storage, and its Asset in the Project */
	private function onTheStorage(string $folder, int $bytes): array {
		mkdir("{$this->dir}/$folder");
		file_put_contents("{$this->dir}/$folder/cut.mp3", str_repeat('x', $bytes));
		foreach (['Music', "Music/$folder"] as $path) {
			self::assertSame(207, $this->member->davStatus('PROPFIND', "$path/"));
		}
		$enabled = $this->member->ocs('POST', '/assets', ['fileId' => $this->member->fileId("Music/$folder/cut.mp3"), 'projectId' => $this->projectId, 'newAsset' => true]);
		self::assertSame(201, $enabled['status'], json_encode($enabled['data']));
		return ["$folder/cut.mp3", $enabled['data']['assetId']];
	}

	private function removeFromTheStorage(string $folder): void {
		@chmod("{$this->dir}/$folder", 0755);
		array_map('unlink', glob("{$this->dir}/$folder/*") ?: []);
		@rmdir("{$this->dir}/$folder");
	}

	/** @return array<string, string> the state of each file's Version in the Project, by name */
	private function states(): array {
		$assets = $this->member->ocs('GET', "/projects/{$this->projectId}")['data']['assets'];
		return array_column(array_merge(...array_column($assets, 'versions')), 'state', 'name');
	}

	public function testAFileThatDoesNotFitIntoTheQuotaStaysAsTheTrashIsAtHome(): void {
		try {
			[$path, $assetId] = $this->onTheStorage('Mixes', 5000);
			self::assertSame(200, $this->admin->ocsForm('PUT', "/ocs/v2.php/cloud/users/{$this->uid}", ['key' => 'quota', 'value' => '1 KB'])['status']);

			$refused = $this->member->ocs('DELETE', "/assets/$assetId/files");
			self::assertFileExists("{$this->dir}/$path");
			self::assertSame(403, $refused['status']);
			self::assertStringContainsString('cut.mp3', $refused['data']['message']);
			self::assertSame('ready', $this->states()['cut.mp3'] ?? null);
			self::assertSame(['cut.mp3'], $this->member->ocs('GET', "/projects/{$this->projectId}/files")['data']['kept'], 'told as well before a Project is deleted with its files');

			// Room for it, or no limit: it goes to the trash
			self::assertSame(200, $this->admin->ocsForm('PUT', "/ocs/v2.php/cloud/users/{$this->uid}", ['key' => 'quota', 'value' => 'none'])['status']);
			self::assertSame(200, $this->member->ocs('DELETE', "/assets/$assetId/files")['status']);
			self::assertFileDoesNotExist("{$this->dir}/$path");
			$this->member->restoreFromTrash('cut.mp3');
		} finally {
			$this->removeFromTheStorage('Mixes');
		}
	}

	public function testAnAssetWhoseFileTheStorageDoesNotLetGoStays(): void {
		try {
			[$path, $assetId] = $this->onTheStorage('Locked', 5);
			// Files thinks it may be deleted, as it has not looked since
			chmod("{$this->dir}/Locked", 0555);
			$refused = $this->member->ocs('DELETE', "/assets/$assetId/files");
			self::assertFileExists("{$this->dir}/$path");
			self::assertSame(403, $refused['status'], 'not told it is deleted');
			self::assertStringContainsString('cut.mp3', $refused['data']['message']);
			self::assertSame('ready', $this->states()['cut.mp3'] ?? null, 'the Asset is still in its Project');
			self::assertSame([], $this->member->ocs('GET', "/projects/{$this->projectId}/deleted-assets")['data']['assets']);
		} finally {
			$this->removeFromTheStorage('Locked');
		}
	}

	public function testAStorageWithoutSharingIsOffTheLinksAndTheProjectSaysSo(): void {
		self::assertSame([], $this->onNewLink()[1], 'Files does not let the Member share it, as Nextcloud would not reshare it');
		self::assertSame([true], $this->offLinks(), 'the Project page still shows it, and says the links leave it out');
	}

	public function testAStorageWithSharingIsOnTheLinkLikeAnyOtherFile(): void {
		$this->occ("files_external:option {$this->storageId} enable_sharing true");

		[$reviewer, $shown] = $this->onNewLink();
		self::assertSame(['track'], array_column($shown, 'name'));
		$played = $reviewer->raw("/media/{$shown[0]['newestId']}/original");
		self::assertSame([200, 'not really audio'], [$played['status'], $played['body']], 'and plays from the storage');
		self::assertSame([false], $this->offLinks());
	}

	public function testAnAssetWithAnOlderVersionToShareIsOnTheLinkAndNotMarked(): void {
		// V1 in the Member's home, which they may share; V2 on the storage, which they may not
		$this->member->put('cut.mp3', 'not really audio at home');
		$asset = $this->member->ocs('POST', '/assets', ['fileId' => $this->member->fileId('cut.mp3'), 'projectId' => $this->projectId, 'newAsset' => true]);
		self::assertSame(201, $asset['status'], json_encode($asset['data']));
		$assetId = $asset['data']['assetId'];
		$stacked = $this->member->ocs('POST', '/assets', ['fileId' => $this->member->fileId('Music/track-v2.mp3'), 'projectId' => $this->projectId, 'assetId' => $assetId]);
		self::assertSame(201, $stacked['status'], json_encode($stacked['data']));

		$shown = array_column($this->onNewLink()[1], 'count', 'assetId');
		self::assertSame([$assetId => 1], $shown, 'the link shows the Asset with the Version it may share');
		$project = $this->member->ocs('GET', "/projects/{$this->projectId}");
		self::assertSame([$assetId => false], array_column(array_filter($project['data']['assets'], static fn (array $each) => $each['id'] === $assetId), 'offLinks', 'id'), 'so the Project does not mark it');
		self::assertSame([true], array_values(array_column(array_filter($project['data']['assets'], static fn (array $each) => $each['id'] !== $assetId), 'offLinks')), 'the Asset of the storage alone stays marked');
	}

	/** The whole hourly scan, in a process of its own as cron runs it; whatever stops it fails the test */
	private function scan(): void {
		$this->inNextcloud('$job = \\OCP\\Server::get(\\OCA\\Deliver\\BackgroundJob\\ScanProjects::class); (new \\ReflectionMethod($job, "run"))->invoke($job, null);');
	}

	/** Runs PHP inside this Nextcloud and returns what it prints */
	private function inNextcloud(string $code): string {
		exec('php -r ' . escapeshellarg('require "/var/www/html/lib/base.php"; \\OCP\\Server::get(\\OCP\\App\\IAppManager::class)->loadApp("deliver"); ' . $code) . ' 2>&1', $output, $status);
		self::assertSame(0, $status, implode("\n", $output));
		return implode("\n", $output);
	}

	/** @return array{0: ?int, 1: bool} the folder a Project has and whether it has Auto Intake, also while nobody reaches the folder */
	private function folderAndIntake(int $projectId): array {
		return json_decode($this->inNextcloud("\$project = \\OCP\\Server::get(\\OCA\\Deliver\\Db\\ProjectMapper::class)->find($projectId); echo json_encode([\$project->getFolderId(), (bool)\$project->getAutoIntake()]);"), true);
	}

	public function testAFolderProjectOutlastsAnOutageOfItsStorage(): void {
		// As a storage made in the settings has it, one made by occ never looks again
		$this->occ("files_external:option {$this->storageId} filesystem_check_changes 1");
		mkdir("{$this->dir}/Mixes");
		file_put_contents("{$this->dir}/Mixes/first.mp3", 'not really audio');
		// Listing a folder of the storage puts what somebody changed there into Files
		$list = fn (string $path) => $this->member->request('PROPFIND', "/remote.php/dav/files/{$this->uid}/$path/", null, ['Depth: 1'])['status'];
		self::assertSame([207, 207], [$list('Music'), $list('Music/Mixes')]);
		$folderId = $this->member->fileId('Music/Mixes');
		$made = $this->member->ocs('POST', '/projects', ['folderId' => $folderId]);
		self::assertSame(201, $made['status'], json_encode($made['data']));
		$id = $made['data']['id'];
		$assets = fn () => array_map(static fn (array $versions) => $versions[0]['state'], array_column($this->member->ocs('GET', "/projects/$id")['data']['assets'], 'versions', 'name'));
		try {
			self::assertSame([$folderId, true], $this->folderAndIntake($id));
			self::assertSame(['first' => 'ready'], $assets());

			rename($this->dir, "{$this->dir}-offline");
			try {
				$this->scan();
				self::assertSame([$folderId, true], $this->folderAndIntake($id), 'out of reach, not deleted');
			} finally {
				rename("{$this->dir}-offline", $this->dir);
			}

			file_put_contents("{$this->dir}/Mixes/second.mp3", 'not really audio');
			// Nextcloud reads a folder again only once its mtime is later by a whole second
			touch("{$this->dir}/Mixes", time() + 5);
			self::assertSame([207, 207, 207], [$list(''), $list('Music'), $list('Music/Mixes')]);
			$this->scan();
			self::assertEquals(['first' => 'ready', 'second' => 'ready'], $assets(), 'back, it takes in new files as before');

			array_map('unlink', glob("{$this->dir}/Mixes/*"));
			rmdir("{$this->dir}/Mixes");
			touch($this->dir, time() + 5);
			$list('Music');
			$this->scan();
			self::assertSame([null, false], $this->folderAndIntake($id), 'deleted on the storage, it is gone for good (story 11)');
		} finally {
			$this->member->deleteProject($id);
			array_map('unlink', glob("{$this->dir}/Mixes/*") ?: []);
			@rmdir("{$this->dir}/Mixes");
		}
	}

	/** Mounts a folder of the admin's as /Cloud for the Member through WebDAV, as another server would be */
	private function mountCloud(string $folder): int {
		$user = getenv('DELIVER_TEST_USER') ?: 'admin';
		$created = $this->occ('files_external:create /Cloud dav password::password -c host=localhost -c secure=false -c user=' . escapeshellarg($user)
			. ' -c password=' . escapeshellarg(getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123') . ' -c root=' . escapeshellarg("/remote.php/dav/files/$user/$folder"));
		self::assertSame(1, preg_match('/id (\d+)/', $created, $m), $created);
		$this->occ("files_external:applicable {$m[1]} --add-user " . escapeshellarg($this->uid));
		self::assertSame(207, $this->member->request('PROPFIND', "/remote.php/dav/files/{$this->uid}/", null, ['Depth: 1'])['status']);
		return (int)$m[1];
	}

	/** A directory that is gone, which Nextcloud notes as unavailable, and a server that takes the login no longer, which it does not */
	#[TestWith(['local'])]
	#[TestWith(['webdav'])]
	public function testDeliverOpensWhileAStorageIsOutOfReach(string $kind): void {
		$source = "deliver-test-{$this->uid}";
		$cloud = null;
		$folderProject = null;
		try {
			if ($kind === 'webdav') {
				$this->admin->mkdir($source);
				$this->admin->mkdir("$source/Mixes");
				$this->admin->put("$source/track.mp3", 'not really audio');
				$this->admin->put("$source/Mixes/first.mp3", 'not really audio');
				$cloud = $this->mountCloud($source);
				$password = escapeshellarg(getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123');
				[$mount, $out, $back] = ['Cloud', fn () => $this->occ("files_external:config $cloud password wrong"), fn () => $this->occ("files_external:config $cloud password $password")];
			} else {
				mkdir("{$this->dir}/Mixes");
				file_put_contents("{$this->dir}/Mixes/first.mp3", 'not really audio');
				[$mount, $out, $back] = ['Music', fn () => rename($this->dir, "{$this->dir}-offline"), fn () => rename("{$this->dir}-offline", $this->dir)];
			}
			$storageId = $cloud ?? $this->storageId;
			$this->occ("files_external:option $storageId enable_sharing true");
			$this->occ("files_external:option $storageId filesystem_check_changes 1");
			foreach ([$mount, "$mount/Mixes"] as $path) {
				self::assertSame(207, $this->member->davStatus('PROPFIND', "$path/"));
			}
			$folderProject = $this->member->ocs('POST', '/projects', ['folderId' => $this->member->fileId("$mount/Mixes")])['data']['id'];
			// Besides the Folder Project, one of picked files
			if ($kind === 'webdav') {
				self::assertSame(201, $this->member->ocs('POST', '/assets', ['fileId' => $this->member->fileId('Cloud/track.mp3'), 'projectId' => $this->projectId, 'newAsset' => true])['status']);
			}
			// While its folder is out of reach a Folder Project opens for its owner alone
			$owned = in_array(true, array_column($this->member->ocs('GET', "/projects/$folderProject/members")['data'], 'owner'), true);
			$asked = ['/projects' => fn () => $this->member->ocs('GET', '/projects')];
			foreach ([$folderProject, $this->projectId] as $id) {
				$assets = $this->member->ocs('GET', "/projects/$id")['data']['assets'];
				$versionId = max(array_map(static fn (array $asset) => $asset['versions'][0]['id'], $assets));
				self::assertSame(201, $this->member->ocs('POST', "/versions/$versionId/comments", ['inFrame' => 1, 'body' => 'note'])['status']);
				// Theirs already where the Member owns the Project; where nobody does, whoever manages it gives it
				$this->member->ocs('PUT', "/projects/$id/members", ['type' => 'user', 'principal' => $this->uid, 'level' => 'manage', 'share' => true, 'approve' => true]);
				$made = $this->member->ocs('POST', "/projects/$id/links");
				self::assertSame(201, $made['status'], json_encode($made['data']));
				$link = $made['data'];
				$reviewer = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $link['token']);
				foreach (['', '/members', '/links', '/files', '/deleted-assets'] as $part) {
					$asked["/projects/$id$part"] = fn () => $this->member->ocs('GET', "/projects/$id$part");
				}
				$asked["the page of link $id"] = fn () => $this->member->request('GET', "/index.php/apps/deliver/s/{$link['token']}");
				$asked["the Assets of link $id"] = fn () => $reviewer->call('GET', '/api/assets');
				$asked["/versions/$versionId"] = fn () => $this->member->ocs('GET', "/versions/$versionId");
				$asked["/versions/$versionId/comments"] = fn () => $this->member->ocs('GET', "/versions/$versionId/comments");
				$asked["the Comments of link $id"] = fn () => $reviewer->call('GET', "/api/versions/$versionId/comments");
			}
			$answers = static fn () => array_map(static fn (callable $ask) => $ask()['status'], $asked);
			$whole = array_map(static fn () => 200, $asked);
			self::assertSame($whole, $answers());

			$out();
			try {
				foreach (['at once', 'once the hourly scan has looked'] as $when) {
					foreach ($answers() as $what => $status) {
						// A Version is out of reach with its file, everything else opens without it
						self::assertContains($status, match (true) {
							preg_match('#^/versions|Comments#', $what) === 1 => [200, 404],
							!$owned && str_starts_with($what, "/projects/$folderProject") => [404],
							default => [200],
						}, "$what, $when");
					}
					self::assertSame($owned, in_array($folderProject, array_column($this->member->ocs('GET', '/projects')['data'], 'id'), true), $when);
					$this->scan();
				}
				self::assertTrue($this->folderAndIntake($folderProject)[1]);
			} finally {
				$back();
			}
			// Listing what is above it first sets its mount up again
			foreach (['', "$mount/", "$mount/Mixes/"] as $path) {
				self::assertSame(207, $this->member->request('PROPFIND', "/remote.php/dav/files/{$this->uid}/$path", null, ['Depth: 1'])['status']);
			}
			$versions = $this->member->ocs('GET', "/projects/$folderProject")['data']['assets'][0]['versions'];
			self::assertSame(['ready', 1], [$versions[0]['state'], $versions[0]['comments']], 'back with its Comments');
			self::assertSame($whole, $answers());
		} finally {
			if ($folderProject !== null) {
				$this->member->deleteProject($folderProject);
			}
			if ($cloud !== null) {
				$this->occ("files_external:delete -y $cloud");
			}
			if ($kind === 'webdav') {
				$this->admin->delete($source);
			}
			array_map('unlink', glob("{$this->dir}/Mixes/*") ?: []);
			@rmdir("{$this->dir}/Mixes");
		}
	}

	/** @return array{string, NextcloudClient} someone else, whom the storage is for as well */
	private function another(int $storageId): array {
		$uid = $this->uid . '-' . count($this->others);
		$password = 'Member-' . bin2hex(random_bytes(8));
		$made = $this->admin->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $uid, 'password' => $password]);
		self::assertSame(200, $made['status'], json_encode($made['data']));
		$this->others[] = $uid;
		$this->occ("files_external:applicable $storageId --add-user " . escapeshellarg($uid));
		$client = $this->admin->withUser($uid, $password);
		$this->comeBy($uid, $client);
		return [$uid, $client];
	}

	/** Lists their files, so that Nextcloud sets up all their mounts and remembers which there are */
	private function comeBy(string $uid, NextcloudClient $client): void {
		self::assertSame(207, $client->request('PROPFIND', "/remote.php/dav/files/$uid/", null, ['Depth: 1'])['status']);
	}

	/** As Nextcloud notes a storage that did not answer: nobody's mounts have it until it is looked at again */
	private function noteAvailable(int $fileId, bool $available): void {
		$this->inNextcloud('$file = \\OCP\\Server::get(\\OCP\\Files\\Cache\\IFileAccess::class)->getByFileId(' . $fileId . ');'
			. '$db = \\OCP\\Server::get(\\OCP\\IDBConnection::class)->getQueryBuilder();'
			. '$db->update("storages")->set("available", $db->createNamedParameter(' . (int)$available . ', \\OCP\\DB\\QueryBuilder\\IQueryBuilder::PARAM_INT))->set("last_checked", $db->createNamedParameter(time()))'
			. '->where($db->expr()->eq("numeric_id", $db->createNamedParameter($file->getStorageId())))->executeStatement();');
	}

	/**
	 * An outage shows in three ways: a file is not found, as Nextcloud noted
	 * the storage as unavailable; asking for it fails; or it is found, from
	 * what Nextcloud knows, and only reading the folder above it fails.
	 */
	#[TestWith(['noted'])]
	#[TestWith(['gone'])]
	#[TestWith(['refused'])]
	public function testNobodyLosesTheirPlaceInAProjectOverAnOutage(string $kind): void {
		$source = "deliver-test-{$this->uid}";
		$cloud = null;
		$other = null;
		$password = escapeshellarg(getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123');
		try {
			// A file in a folder of the storage, not at its top
			if ($kind === 'refused') {
				$this->admin->mkdir($source);
				$this->admin->mkdir("$source/Mixes");
				$this->admin->put("$source/Mixes/first.mp3", 'not really audio');
				$cloud = $this->mountCloud($source);
			} else {
				mkdir("{$this->dir}/Mixes");
				file_put_contents("{$this->dir}/Mixes/first.mp3", 'not really audio');
			}
			$mount = $kind === 'refused' ? 'Cloud' : 'Music';
			$this->occ('files_external:option ' . ($cloud ?? $this->storageId) . ' filesystem_check_changes 1');
			foreach (["$mount/", "$mount/Mixes/"] as $path) {
				self::assertSame(207, $this->member->request('PROPFIND', "/remote.php/dav/files/{$this->uid}/$path", null, ['Depth: 1'])['status']);
			}
			$fileId = $this->member->fileId("$mount/Mixes/first.mp3");
			[$out, $back] = match ($kind) {
				'noted' => [fn () => $this->noteAvailable($fileId, false), fn () => $this->noteAvailable($fileId, true)],
				'gone' => [fn () => rename($this->dir, "{$this->dir}-offline"), fn () => rename("{$this->dir}-offline", $this->dir)],
				'refused' => [fn () => $this->occ("files_external:config $cloud password wrong"), fn () => $this->occ("files_external:config $cloud password $password")],
			};
			[$cara, $asCara] = $this->another($cloud ?? $this->storageId);
			[$dana, $asDana] = $this->another($cloud ?? $this->storageId);

			// One file at home, which Cara does not reach, and one on the storage, which she does
			$project = $this->member->ocs('POST', '/projects', ['name' => 'Both'])['data']['id'];
			$this->member->put('home.mp3', 'not really audio');
			foreach (['home.mp3', "$mount/Mixes/first.mp3"] as $path) {
				self::assertSame(201, $this->member->ocs('POST', '/assets', ['fileId' => $this->member->fileId($path), 'projectId' => $project, 'newAsset' => true])['status']);
			}
			// Looked at after it: a Project that Dana lost, whom the same scan forgets
			$other = $this->member->ocs('POST', '/projects', ['name' => 'Home alone'])['data']['id'];
			$this->member->put('other.mp3', 'not really audio');
			self::assertSame(201, $this->member->ocs('POST', '/assets', ['fileId' => $this->member->fileId('other.mp3'), 'projectId' => $other, 'newAsset' => true])['status']);
			$share = fn () => $this->member->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', ['path' => '/other.mp3', 'shareType' => 0, 'shareWith' => $dana, 'permissions' => 1])['data'];
			$shared = $share();
			$level = static fn (NextcloudClient $client, int $id) => $client->ocs('GET', "/projects/$id")['data']['access']['level'] ?? null;
			foreach ([$project, $other] as $id) {
				self::assertSame(200, $this->member->ocs('PUT', "/projects/$id", ['newcomers' => 'none'])['status']);
			}
			$caras = $level($asCara, $project);
			self::assertContains($caras, ['comment', 'manage'], 'there before the setting changed');
			self::assertSame('comment', $level($asDana, $other));
			self::assertSame(200, $this->member->ocsForm('DELETE', "/ocs/v2.php/apps/files_sharing/api/v1/shares/{$shared['id']}")['status']);

			$out();
			try {
				$this->scan();
				$this->comeBy($cara, $asCara);
				$members = $this->member->ocs('GET', "/projects/$project/members");
				self::assertSame(200, $members['status'], json_encode($members['data']));
				// Who reaches the file on the storage cannot be told now, so nobody becomes a newcomer by it
				$changed = $this->member->ocs('PUT', "/projects/$project", ['newcomers' => 'view', 'timecodeMode' => 'frames']);
				self::assertSame(409, $changed['status'], json_encode($changed['data']));
				$now = $this->member->ocs('GET', "/projects/$project")['data'];
				self::assertSame(['none', 'smpte'], [$now['newcomers'], $now['timecodeMode']], 'all of it or nothing');
				$this->scan();
			} finally {
				$back();
			}
			// Before Cara comes by again, whose mounts Nextcloud remembers without the storage
			$this->scan();
			$this->comeBy($cara, $asCara);
			self::assertSame($caras, $level($asCara, $project), 'in the Project as before');
			self::assertSame(200, $this->member->ocs('PUT', "/projects/$project", ['newcomers' => 'view'])['status']);

			$share();
			self::assertNull($level($asDana, $other), 'the scan went on to the other Projects: a newcomer now, under None');
		} finally {
			foreach (array_filter([$project ?? null, $other]) as $id) {
				$this->member->deleteProject($id);
			}
			if ($cloud !== null) {
				$this->occ("files_external:delete -y $cloud");
				$this->admin->delete($source);
			}
			array_map('unlink', glob("{$this->dir}/Mixes/*") ?: []);
			@rmdir("{$this->dir}/Mixes");
		}
	}

	public function testAFolderProjectOutlastsWhoMadeItAndAnAssetStaysRemovedOverAnOutage(): void {
		$this->occ("files_external:option {$this->storageId} filesystem_check_changes 1");
		foreach (['Mixes', 'Stems'] as $folder) {
			mkdir("{$this->dir}/$folder");
			file_put_contents("{$this->dir}/$folder/first.mp3", 'not really audio');
		}
		[$gone, $asGone] = $this->another($this->storageId);
		$list = fn (string $path) => self::assertSame(207, $this->member->request('PROPFIND', "/remote.php/dav/files/{$this->uid}/$path", null, ['Depth: 1'])['status']);
		array_map($list, ['Music/', 'Music/Mixes/', 'Music/Stems/']);
		$made = $asGone->ocs('POST', '/projects', ['folderId' => $asGone->fileId('Music/Mixes')])['data']['id'];
		$own = $this->member->ocs('POST', '/projects', ['folderId' => $stems = $this->member->fileId('Music/Stems')])['data']['id'];
		try {
			$asset = $this->member->ocs('GET', "/projects/$own")['data']['assets'][0]['id'];
			$this->noteAvailable($stems, false);
			try {
				self::assertSame(200, $this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/$gone")['status']);
				$this->scan();
				self::assertSame(200, $this->member->ocs('DELETE', "/assets/$asset")['status']);
			} finally {
				$this->noteAvailable($stems, true);
			}
			array_map($list, ['', 'Music/', 'Music/Mixes/', 'Music/Stems/']);
			$this->scan();
			self::assertSame(['first'], array_column($this->member->ocs('GET', "/projects/$made")['data']['assets'], 'name'), 'nobody deleted its folder');
			self::assertSame([], $this->member->ocs('GET', "/projects/$own")['data']['assets'], 'removed, Auto Intake leaves it out (story 132)');
		} finally {
			foreach ([$made, $own] as $id) {
				$this->member->deleteProject($id);
			}
			foreach (['Mixes', 'Stems'] as $folder) {
				unlink("{$this->dir}/$folder/first.mp3");
				rmdir("{$this->dir}/$folder");
			}
		}
	}

	/**
	 * Nextcloud may still know the mounts of an account just deleted, and one
	 * of its Projects may not let itself be deleted; whoever gets the user id
	 * next still inherits nothing.
	 */
	public function testANewAccountInheritsNothingThoughHandingOverAProjectFails(): void {
		[$gone, $asGone] = $this->another($this->storageId);
		mkdir("{$this->dir}/Mixes");
		file_put_contents("{$this->dir}/Mixes/first.mp3", 'not really audio');
		foreach (['Music/', 'Music/Mixes/'] as $path) {
			self::assertSame(207, $asGone->request('PROPFIND', "/remote.php/dav/files/$gone/$path", null, ['Depth: 1'])['status']);
		}
		$stuck = $asGone->ocs('POST', '/projects', ['name' => 'Stuck'])['data']['id'];
		$asGone->put('own.mp3', 'not really audio');
		self::assertSame(201, $asGone->ocs('POST', '/assets', ['fileId' => $asGone->fileId('own.mp3'), 'projectId' => $stuck, 'newAsset' => true])['status']);
		$shared = $asGone->ocs('POST', '/projects', ['folderId' => $asGone->fileId('Music/Mixes')])['data']['id'];
		$version = $asGone->ocs('GET', "/projects/$shared")['data']['assets'][0]['versions'][0]['id'];
		self::assertSame(201, $asGone->ocs('POST', "/versions/$version/comments", ['inFrame' => 1, 'body' => 'mine'])['status']);
		// Noted as a Member from before, and with an entry, on a Project of someone else
		self::assertSame(200, $this->member->ocs('PUT', "/projects/{$this->projectId}", ['newcomers' => 'none'])['status']);
		self::assertSame(200, $this->member->ocs('PUT', "/projects/{$this->projectId}/members", ['type' => 'user', 'principal' => $gone, 'level' => 'manage', 'share' => false, 'approve' => false])['status']);
		try {
			// The account's mounts are back before Deliver hears of it, and the notifications of its Versions cannot be dismissed
			$this->inNextcloud('
				class Stuck implements \OCP\Notification\IApp {
					public function notify(\OCP\Notification\INotification $notification): void {}
					public function getCount(\OCP\Notification\INotification $notification): int { return 0; }
					public function markProcessed(\OCP\Notification\INotification $notification): void {
						if ($notification->getApp() === "deliver") { throw new \RuntimeException("stuck"); }
					}
				}
				$db = \OCP\Server::get(\OCP\IDBConnection::class);
				$select = $db->getQueryBuilder();
				$mounts = $select->select("*")->from("mounts")->where($select->expr()->eq("user_id", $select->createNamedParameter("' . $gone . '")))->executeQuery()->fetchAll();
				if ($mounts === []) { exit(1); }
				\OCP\Server::get(\OCP\EventDispatcher\IEventDispatcher::class)->addListener(\OCP\User\Events\UserDeletedEvent::class, function () use ($db, $mounts) {
					foreach ($mounts as $mount) { unset($mount["id"]); $db->insertIfNotExist("*PREFIX*mounts", $mount, ["user_id", "root_id", "mount_point_hash"]); }
				}, 1000);
				\OCP\Server::get(\OCP\Notification\IManager::class)->registerApp(Stuck::class);
				if (!\OCP\Server::get(\OCP\IUserManager::class)->get("' . $gone . '")->delete()) { exit(1); }
			');
			$rows = json_decode($this->inNextcloud('
				$db = \OCP\Server::get(\OCP\IDBConnection::class);
				$count = [];
				foreach ([["deliver_projects", "owner_uid"], ["deliver_members", "principal_id"], ["deliver_members_seen", "principal_id"], ["deliver_seen", "user_id"], ["deliver_comments", "user_id"], ["deliver_assets", "enabled_by"], ["deliver_versions", "delivered_by"], ["mounts", "user_id"]] as [$table, $column]) {
					$qb = $db->getQueryBuilder();
					$count[$table] = (int)$qb->select($qb->func()->count("*"))->from($table)->where($qb->expr()->eq($column, $qb->createNamedParameter("' . $gone . '")))->executeQuery()->fetchOne();
				}
				echo json_encode($count);
			'), true);
			self::assertGreaterThan(0, $rows['mounts'], 'Nextcloud still knows them');
			unset($rows['mounts']);
			self::assertSame(array_map(static fn () => 0, $rows), $rows);

			$password = 'Member-' . bin2hex(random_bytes(8));
			self::assertSame(200, $this->admin->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $gone, 'password' => $password])['status']);
			$again = $this->admin->withUser($gone, $password);
			self::assertSame([], $again->ocs('GET', '/projects')['data']);
			foreach ([$stuck, $shared, $this->projectId] as $id) {
				self::assertSame(404, $again->ocs('GET', "/projects/$id")['status']);
			}
			self::assertSame(200, $this->member->ocs('GET', "/projects/$shared")['status'], 'whoever else has the folder has the Project');
		} finally {
			$this->member->deleteProject($shared);
			// Nobody is left to delete it
			$this->inNextcloud('$projects = \OCP\Server::get(\OCA\Deliver\Db\ProjectMapper::class); foreach ($projects->findAll() as $project) { if ($project->getId() === ' . $stuck . ') { \OCP\Server::get(\OCA\Deliver\Service\StackService::class)->deleteProject($project, "a test made it"); } }');
			unlink("{$this->dir}/Mixes/first.mp3");
			rmdir("{$this->dir}/Mixes");
		}
	}
}
