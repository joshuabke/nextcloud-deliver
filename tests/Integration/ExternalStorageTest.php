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
		if (isset($this->uid)) {
			$this->admin->ocsForm('DELETE', "/ocs/v2.php/cloud/users/{$this->uid}");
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

	/** The hourly scan, in a process of its own as cron runs it */
	private function scan(): void {
		$this->inNextcloud('\\OCP\\Server::get(\\OCA\\Deliver\\Service\\ProjectService::class)->scanAll();');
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
			self::assertSame([207, 207, 207], [$list(''), $list('Music'), $list('Music/Mixes')]);
			$this->scan();
			self::assertEquals(['first' => 'ready', 'second' => 'ready'], $assets(), 'back, it takes in new files as before');

			array_map('unlink', glob("{$this->dir}/Mixes/*"));
			rmdir("{$this->dir}/Mixes");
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
}
