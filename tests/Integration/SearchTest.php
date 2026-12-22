<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\TestCase;

/**
 * The search on the Project list (story 198) finds Projects, Assets and the
 * text of Comments in every Project the Member sees, and nothing of what
 * they could not open: access follows the file (ADR 0009) and the Access
 * level (ADR 0016).
 */
class SearchTest extends TestCase {
	private NextcloudClient $admin;
	private NextcloudClient $owner;
	private NextcloudClient $guest;
	private string $ownerId;
	private string $guestId;
	/** Unique to this test, so what other tests left finds nothing */
	private string $word;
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
		$this->word = 'zebra' . bin2hex(random_bytes(3));
		$this->owner->mkdir('spot');
		$this->owner->put("spot/{$this->word}_cut.mp4", 'not really a video');
		$this->owner->put('spot/teaser.mp4', 'not really a video');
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

	private function comment(int $versionId, string $body, ?int $inFrame = 3): int {
		$made = $this->owner->ocs('POST', "/versions/$versionId/comments", ['inFrame' => $inFrame, 'body' => $body]);
		self::assertSame(201, $made['status'], json_encode($made['data']));
		return $made['data']['id'];
	}

	/** @return array{projects: list<array>, assets: list<array>, comments: list<array>} */
	private function search(NextcloudClient $who, string $text): array {
		$found = $who->ocs('GET', '/search?' . http_build_query(['q' => $text]));
		self::assertSame(200, $found['status'], json_encode($found['data']));
		return $found['data'];
	}

	public function testFindsProjectsAssetsAndCommentsOnlyWhereTheMemberReaches(): void {
		$project = $this->owner->ocs('POST', '/projects', ['name' => "Spot {$this->word}"])['data']['id'];
		$cut = $this->enable("spot/{$this->word}_cut.mp4", $project);
		$teaser = $this->enable('spot/teaser.mp4', $project);
		$onCut = $this->comment($cut['versionId'], "the {$this->word} jumps too early", 12);
		$this->comment($teaser['versionId'], "the {$this->word} is missing here");

		$mine = $this->search($this->owner, strtoupper($this->word));
		self::assertSame([[$project, "Spot {$this->word}", false]], array_map(static fn (array $hit) => [$hit['id'], $hit['name'], $hit['archived']], $mine['projects']), 'case does not matter');
		self::assertSame([["{$this->word}_cut", $cut['versionId'], $project]], array_map(static fn (array $hit) => [$hit['name'], $hit['versionId'], $hit['project']['id']], $mine['assets']));
		self::assertCount(2, $mine['comments']);
		$hit = array_column($mine['comments'], null, 'id')[$onCut];
		self::assertSame([$cut['versionId'], "the {$this->word} jumps too early", 12, null, $this->ownerId, "{$this->word}_cut", "Spot {$this->word}"], [
			$hit['versionId'], $hit['body'], $hit['inFrame'], $hit['outFrame'], $hit['author']['id'], $hit['asset']['name'], $hit['project']['name'],
		]);
		self::assertSame(['num' => 25, 'den' => 1], $hit['clock']['fps'], 'with what the timecode is told by');

		self::assertSame(['projects' => [], 'assets' => [], 'comments' => []], $this->search($this->guest, $this->word), 'another user\'s Project never shows, nor anything in it');

		// Shared on its own, one file brings its Comments along, and its Project, not the rest
		$this->share("spot/{$this->word}_cut.mp4");
		$theirs = $this->search($this->guest, $this->word);
		self::assertSame([$project], array_column($theirs['projects'], 'id'));
		self::assertSame([$cut['assetId']], array_column($theirs['assets'], 'id'));
		self::assertSame([$onCut], array_column($theirs['comments'], 'id'), 'the Comment on the shared file, not the one on the file they cannot open');

		// With None, the Project and all in it are out of their sight (ADR 0016)
		$none = $this->owner->ocs('PUT', "/projects/$project/members", ['type' => 'user', 'principal' => $this->guestId, 'level' => 'none']);
		self::assertSame(200, $none['status'], json_encode($none['data']));
		self::assertSame(['projects' => [], 'assets' => [], 'comments' => []], $this->search($this->guest, $this->word));

		// A Deleted Project is found by nobody (ADR 0015)
		self::assertSame(200, $this->owner->ocs('DELETE', "/projects/$project")['status']);
		self::assertSame(['projects' => [], 'assets' => [], 'comments' => []], $this->search($this->owner, $this->word));
	}

	public function testACommentAboutTheWholeAssetIsFoundWithoutAFrame(): void {
		$project = $this->owner->ocs('POST', '/projects', ['name' => 'Spot'])['data']['id'];
		$cut = $this->enable("spot/{$this->word}_cut.mp4", $project);
		$whole = $this->comment($cut['versionId'], "{$this->word} fine overall", null);
		$hit = array_column($this->search($this->owner, "{$this->word} fine")['comments'], null, 'id')[$whole];
		self::assertSame([null, null, $cut['versionId']], [$hit['inFrame'], $hit['outFrame'], $hit['versionId']], 'no Frame, so the client shows none (story 195)');
	}

	public function testAnInternalCommentAndItsRepliesAreMarkedInTheHits(): void {
		$project = $this->owner->ocs('POST', '/projects', ['name' => 'Spot'])['data']['id'];
		$cut = $this->enable("spot/{$this->word}_cut.mp4", $project);
		$made = $this->owner->ocs('POST', "/versions/{$cut['versionId']}/comments", ['inFrame' => 3, 'body' => "{$this->word} between us", 'internal' => true]);
		self::assertSame(201, $made['status'], json_encode($made['data']));
		$reply = $this->owner->ocs('POST', "/versions/{$cut['versionId']}/comments", ['inFrame' => 3, 'body' => "{$this->word} agreed", 'parentId' => $made['data']['id']]);
		self::assertSame(201, $reply['status'], json_encode($reply['data']));
		$open = $this->comment($cut['versionId'], "{$this->word} for the client");
		$hits = array_column($this->search($this->owner, $this->word)['comments'], 'internal', 'id');
		self::assertSame([$made['data']['id'] => true, $reply['data']['id'] => true, $open => false], [
			$made['data']['id'] => $hits[$made['data']['id']] ?? null,
			$reply['data']['id'] => $hits[$reply['data']['id']] ?? null,
			$open => $hits[$open] ?? null,
		], 'a Member learns from the hit that only Members see it (story 196)');
	}

	public function testAVersionOrNameTheMemberDoesNotSeeIsNeverTold(): void {
		$project = $this->owner->ocs('POST', '/projects', ['name' => 'Spot'])['data']['id'];
		// The first Version's file name holds the word, the newest one's, which names the Asset, does not
		$old = $this->enable("spot/{$this->word}_cut.mp4", $project);
		$this->owner->put('spot/cut_v2.mp4', 'not really a video');
		$newest = $this->owner->ocs('POST', '/assets', ['fileId' => $this->owner->fileId('spot/cut_v2.mp4'), 'assetId' => $old['assetId']]);
		self::assertSame([201, $old['assetId']], [$newest['status'], $newest['data']['assetId']], json_encode($newest['data']));
		self::assertSame([['cut', $newest['data']['versionId']]], array_map(static fn (array $hit) => [$hit['name'], $hit['versionId']], $this->search($this->owner, $this->word)['assets']), 'found by an older Version\'s file name');

		// Shared only the newest file: the guest sees the Asset, not the older file's name
		$this->share('spot/cut_v2.mp4');
		self::assertSame([['cut', $newest['data']['versionId']]], array_map(static fn (array $hit) => [$hit['name'], $hit['versionId']], $this->search($this->guest, 'cut')['assets']));
		self::assertSame([], $this->search($this->guest, $this->word)['assets'], 'the name of a file they cannot open tells nothing');

		// A Folder Project is found by its name as the Member has the folder
		$this->owner->mkdir("{$this->word}_folder");
		$folder = $this->owner->ocs('POST', '/projects', ['folderId' => $this->owner->fileId("{$this->word}_folder")]);
		self::assertSame(201, $folder['status'], json_encode($folder['data']));
		$this->share("{$this->word}_folder");
		self::assertSame([$folder['data']['id']], array_column($this->search($this->guest, $this->word)['projects'], 'id'));
		$this->guest->move("{$this->word}_folder", 'renamed');
		self::assertSame([], $this->search($this->guest, $this->word)['projects'], 'under another name in their Files, not by the owner\'s');
	}

	private function share(string $path): void {
		$shared = $this->owner->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', [
			'path' => "/$path", 'shareType' => 0, 'shareWith' => $this->guestId, 'permissions' => 1,
		]);
		self::assertSame(200, $shared['status'], json_encode($shared['data']));
		$this->shareIds[] = (int)$shared['data']['id'];
	}

	public function testNextcloudsUnifiedSearchFindsTheSame(): void {
		$project = $this->owner->ocs('POST', '/projects', ['name' => 'Spot'])['data']['id'];
		$cut = $this->enable("spot/{$this->word}_cut.mp4", $project);
		$this->comment($cut['versionId'], "the {$this->word} jumps too early");
		$unified = fn (NextcloudClient $who) => $who->ocsForm('GET', '/ocs/v2.php/search/providers/deliver/search?' . http_build_query(['term' => $this->word]));

		$found = $unified($this->owner);
		self::assertSame(200, $found['status'], json_encode($found['data']));
		self::assertSame(["{$this->word}_cut", "the {$this->word} jumps too early"], array_column($found['data']['entries'], 'title'));
		self::assertStringEndsWith("/versions/{$cut['versionId']}", $found['data']['entries'][0]['resourceUrl']);
		self::assertSame([], $unified($this->guest)['data']['entries'], 'nothing of a Project they do not see');
	}

	public function testADeletedAssetIsFoundByNobody(): void {
		$project = $this->owner->ocs('POST', '/projects', ['name' => 'Spot'])['data']['id'];
		$cut = $this->enable("spot/{$this->word}_cut.mp4", $project);
		$this->comment($cut['versionId'], "the {$this->word} jumps too early");
		self::assertSame(200, $this->owner->ocs('DELETE', "/assets/{$cut['assetId']}/files")['status']);
		// Its file restored by hand in Files, it still waits for its Asset (story 202)
		$this->owner->restoreFromTrash("{$this->word}_cut.mp4");

		$found = $this->search($this->owner, $this->word);
		self::assertSame([[], []], [$found['assets'], $found['comments']], 'neither the Asset nor its Comments (ADR 0025)');
		$unified = $this->owner->ocsForm('GET', '/ocs/v2.php/search/providers/deliver/search?' . http_build_query(['term' => $this->word]));
		self::assertSame([], $unified['data']['entries'], 'nor in Nextcloud\'s unified search');
	}

	public function testNextcloudsUnifiedSearchMarksAnInternalCommentAndItsReplies(): void {
		$project = $this->owner->ocs('POST', '/projects', ['name' => 'Spot'])['data']['id'];
		$cut = $this->enable("spot/{$this->word}_cut.mp4", $project);
		$made = $this->owner->ocs('POST', "/versions/{$cut['versionId']}/comments", ['inFrame' => 3, 'body' => "{$this->word} between us", 'internal' => true]);
		self::assertSame(201, $made['status'], json_encode($made['data']));
		$reply = $this->owner->ocs('POST', "/versions/{$cut['versionId']}/comments", ['inFrame' => 3, 'body' => "{$this->word} agreed", 'parentId' => $made['data']['id']]);
		self::assertSame(201, $reply['status'], json_encode($reply['data']));
		$this->comment($cut['versionId'], "{$this->word} for the client");

		$found = $this->owner->ocsForm('GET', '/ocs/v2.php/search/providers/deliver/search?' . http_build_query(['term' => $this->word]));
		self::assertSame(200, $found['status'], json_encode($found['data']));
		$sublines = array_column($found['data']['entries'], 'subline', 'title');
		$where = "{$this->word}_cut · V1 · Spot";
		self::assertSame(
			["Internal · {$this->ownerId} on $where", "Internal · {$this->ownerId} on $where", "{$this->ownerId} on $where"],
			[$sublines["{$this->word} between us"] ?? null, $sublines["{$this->word} agreed"] ?? null, $sublines["{$this->word} for the client"] ?? null],
			'marked as the Comment list marks it (story 196)',
		);
	}

	public function testPercentAndUnderscoreAreTakenLiterallyAndOneLetterFindsNothing(): void {
		$project = $this->owner->ocs('POST', '/projects', ['name' => "Spot {$this->word}"])['data']['id'];
		$cut = $this->enable("spot/{$this->word}_cut.mp4", $project);
		$percent = $this->comment($cut['versionId'], "{$this->word} 100% louder");
		$this->comment($cut['versionId'], "{$this->word} 1000 frames");
		$underscore = $this->comment($cut['versionId'], "{$this->word} a_b");
		$this->comment($cut['versionId'], "{$this->word} axb");

		self::assertSame([$percent], array_column($this->search($this->owner, "{$this->word} 100%")['comments'], 'id'));
		self::assertSame([$underscore], array_column($this->search($this->owner, "{$this->word} a_b")['comments'], 'id'));
		self::assertSame(['projects' => [], 'assets' => [], 'comments' => []], $this->search($this->owner, 'z'), 'a single letter is in everything');
	}
}
