<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

use PHPUnit\Framework\TestCase;

/**
 * Excerpts (ADR 0026, stories 208 to 213): a piece cut from a concert names
 * the concert's Version as its Source, and where the two overlap on the
 * session's timeline each shows the other's Comments to Members who open
 * both, placed by the start each file carries. Resolved counts per Asset.
 *
 * The concert lies in one Project, the pieces in another: an Excerpt may.
 * Audio counts in milliseconds, so the concert's Frame 3500 lies at 103.5 s of
 * the session and on the piece, which starts at 103 s, at its Frame 500.
 */
class ExcerptTest extends TestCase {
	private NextcloudClient $nc;
	/** @var list<string> */
	private array $roots = [];
	/** @var list<int> */
	private array $projects = [];
	/** @var list<string> */
	private array $users = [];
	private int $concert;
	private int $piece;

	protected function setUp(): void {
		exec('ffmpeg -version 2>&1', $output, $code);
		if ($code !== 0) {
			self::markTestSkipped('no ffmpeg to make the fixtures');
		}
		$this->nc = new NextcloudClient(
			getenv('DELIVER_TEST_URL') ?: 'http://localhost',
			getenv('DELIVER_TEST_USER') ?: 'admin',
			getenv('DELIVER_TEST_PASSWORD') ?: 'adminadmin123',
		);
		$this->concert = $this->deliver('concert', 10, 100.0);
		$this->piece = $this->deliver('piece', 3, 103.0);
	}

	protected function tearDown(): void {
		foreach ($this->projects as $id) {
			$this->nc->deleteProject($id);
		}
		foreach ($this->roots as $root) {
			$this->nc->delete($root);
		}
		foreach ($this->users as $user) {
			$this->nc->ocsForm('DELETE', "/ocs/v2.php/cloud/users/$user");
		}
	}

	/**
	 * A FLAC whose start in the session (ADR 0012) is given in seconds, null
	 * for none, as the only file of a Project of its own, read by the worker
	 *
	 * @return int its Version
	 */
	private function deliver(string $name, int $seconds, ?float $start, ?string $root = null): int {
		$tag = $start === null ? '' : ' -metadata ' . escapeshellarg('DELIVER_TIME_REFERENCE=' . (int)round($start * 44100));
		$version = $this->enable("$name.flac", ["-f lavfi -i sine=duration=$seconds -ar 44100 -c:a flac$tag"], $root);
		self::assertSame($start === null ? 0 : (int)round($start * 1000), $version['startFrame'], "$name starts where its file says");
		return $version['id'];
	}

	/**
	 * A video whose Frames differ in length, so its rate is a fraction of two
	 * large numbers: `$ticks` of 1/90000 s each, all but the first `$late` more behind
	 *
	 * @return array<string, mixed> its Version
	 */
	private function deliverVariable(string $name, int $frames, int $ticks, int $late, string $timecode, ?string $root = null): array {
		return $this->enable("$name.mov", [
			"-f lavfi -i testsrc=size=64x36:rate=30 -frames:v $frames -vf " . escapeshellarg("settb=1/90000,setpts='N*$ticks+$late*gte(N,1)'")
				. ' -fps_mode passthrough -enc_time_base 1/90000 -video_track_timescale 90000 -c:v libx264 -bf 0 -preset ultrafast -pix_fmt yuv420p',
			// The timecode track takes the rate of a finished file
			"-i {} -c copy -video_track_timescale 90000 -timecode $timecode",
		], $root);
	}

	/**
	 * A file made with ffmpeg, as the only one of a Project of its own unless it goes into one, read by the worker
	 *
	 * @param list<string> $steps ffmpeg's arguments, {} for what the step before made
	 * @return array<string, mixed> its Version
	 */
	private function enable(string $file, array $steps, ?string $root): array {
		if ($root === null) {
			$root = 'deliver-test-' . bin2hex(random_bytes(4));
			$this->nc->mkdir($root);
			$this->roots[] = $root;
			$created = $this->nc->ocs('POST', '/projects', ['folderId' => $this->nc->fileId($root)]);
			self::assertSame(201, $created['status'], json_encode($created['data']));
			$this->projects[] = $created['data']['id'];
		}
		$made = [];
		foreach ($steps as $step) {
			$fixture = sys_get_temp_dir() . '/deliver-excerpt-' . bin2hex(random_bytes(4)) . '-' . basename($file);
			exec('ffmpeg -v error -y ' . str_replace('{}', escapeshellarg((string)end($made)), $step) . ' ' . escapeshellarg($fixture) . ' 2>&1', $output, $code);
			self::assertSame(0, $code, implode("\n", $output));
			$made[] = $fixture;
		}
		$this->nc->put("$root/$file", (string)file_get_contents((string)end($made)));
		array_map('unlink', $made);
		exec('php /var/www/html/occ deliver:worker --once 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));
		$id = $this->nc->ocs('GET', '/files/' . $this->nc->fileId("$root/$file") . '/asset')['data']['versionId'];
		return $this->nc->ocs('GET', "/versions/$id")['data']['versions'][0];
	}

	/** @return array<string, mixed> the Comment as written */
	private function comment(int $versionId, ?int $in, string $body, array $more = [], ?NextcloudClient $as = null): array {
		$created = ($as ?? $this->nc)->ocs('POST', "/versions/$versionId/comments", ['inFrame' => $in, 'body' => $body] + $more);
		self::assertSame(201, $created['status'], json_encode($created['data']));
		return $created['data'];
	}

	/** @return array<int, array<string, mixed>> the Comments a Version shows, by id */
	private function shown(int $versionId, bool $across = true, ?NextcloudClient $as = null): array {
		$listed = ($as ?? $this->nc)->ocs('GET', "/versions/$versionId/comments" . ($across ? '?across=1' : ''));
		self::assertSame(200, $listed['status'], json_encode($listed['data']));
		return array_column($listed['data']['comments'], null, 'id');
	}

	/** The server's time once it has passed the second given, read as the client reads it before a poll */
	private function secondAfter(int $at): int {
		for ($tries = 0; $tries < 30; $tries++) {
			$now = $this->nc->ocs('GET', "/versions/{$this->piece}/comments")['data']['now'];
			if ($now > $at) {
				return $now;
			}
			usleep(100000);
		}
		self::fail("The server's clock stays at $at");
	}

	private function link(int $excerpt, int $source, int $status = 200, ?NextcloudClient $as = null): array {
		$linked = ($as ?? $this->nc)->ocs('PUT', "/versions/$excerpt/source", ['versionId' => $source]);
		self::assertSame($status, $linked['status'], json_encode($linked['data']));
		return $linked['data'];
	}

	private function resolve(int $commentId, bool $resolved, ?int $at = null, int $status = 200, ?NextcloudClient $as = null): array {
		$answer = ($as ?? $this->nc)->ocs('PUT', "/comments/$commentId/resolved", ['resolved' => $resolved] + ($at === null ? [] : ['versionId' => $at]));
		self::assertSame($status, $answer['status'], json_encode($answer['data']));
		return $answer['data'];
	}

	/** @return array{string, NextcloudClient} a new account with every Project folder shared to it to read, not to write */
	private function reader(): array {
		$user = 'deliver-reader-' . bin2hex(random_bytes(4));
		$password = bin2hex(random_bytes(12));
		$this->nc->ocsForm('POST', '/ocs/v2.php/cloud/users', ['userid' => $user, 'password' => $password]);
		$this->users[] = $user;
		return [$user, $this->nc->withUser($user, $password)];
	}

	private function share(string $root, string $with): void {
		$shared = $this->nc->ocsForm('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares', ['path' => "/$root", 'shareType' => 0, 'shareWith' => $with, 'permissions' => 1]);
		self::assertSame(200, $shared['status'], json_encode($shared['data']));
	}

	public function testEachSideShowsTheOthersCommentsWhereTheyOverlapOnlyWhenAskedFor(): void {
		$inside = $this->comment($this->concert, 3500, 'the second note is late');
		$before = $this->comment($this->concert, 1000, 'nice applause');
		$range = $this->comment($this->concert, 2500, 'a breath across the cut', ['outFrame' => 3500]);
		$whole = $this->comment($this->concert, null, 'too quiet overall');
		$internal = $this->comment($this->concert, 4000, 'between us', ['internal' => true]);
		$own = $this->comment($this->piece, 1000, 'the hall hum is back');
		self::assertSame([$own['id']], array_keys($this->shown($this->piece)), 'nothing across before the link');

		$context = $this->link($this->piece, $this->concert);
		$source = $context['versions'][0]['source'];
		self::assertSame([$this->concert, 1, 'concert', true], [$source['versionId'], $source['number'], $source['assetName'], $source['placed']]);
		self::assertSame([], $context['versions'][0]['excerpts']);
		$concert = $this->nc->ocs('GET', "/versions/{$this->concert}")['data']['versions'][0];
		self::assertSame([[$this->piece, 'piece', true]], array_map(static fn (array $ref) => [$ref['versionId'], $ref['assetName'], $ref['placed']], $concert['excerpts']));
		self::assertNull($concert['source']);

		$plain = $this->shown($this->piece, false);
		self::assertSame([$own['id']], array_keys($plain), 'a client that does not ask gets the Version\'s own, as it always did');
		self::assertArrayNotHasKey('from', $plain[$own['id']]);

		$piece = $this->shown($this->piece);
		self::assertEqualsCanonicalizing([$own['id'], $inside['id'], $range['id'], $internal['id']], array_keys($piece), 'neither the applause before the piece nor the note about the whole concert');
		self::assertNull($piece[$own['id']]['from']);
		self::assertSame([$this->concert, 'concert', 1], [$piece[$inside['id']]['from']['versionId'], $piece[$inside['id']]['from']['assetName'], $piece[$inside['id']]['from']['number']]);
		self::assertSame($this->concert, $piece[$inside['id']]['versionId'], 'it stays the concert\'s');
		self::assertSame([500, null], [$piece[$inside['id']]['inFrame'], $piece[$inside['id']]['outFrame']]);
		self::assertSame([-500, 500], [$piece[$range['id']]['inFrame'], $piece[$range['id']]['outFrame']], 'placed, not clipped');
		self::assertSame(1000, $piece[$internal['id']]['inFrame']);
		self::assertTrue($piece[$inside['id']]['from']['canReply']);

		$concertShows = $this->shown($this->concert);
		self::assertSame(4000, $concertShows[$own['id']]['inFrame'], 'and the piece\'s on the concert, both ways');
		self::assertSame($this->piece, $concertShows[$own['id']]['from']['versionId']);
		self::assertArrayNotHasKey($whole['id'], $piece);
		self::assertArrayNotHasKey($before['id'], $piece);

		// A Reply goes into the one thread, on the Comment's own Version, and the other side's next poll brings it.
		// `since` counts whole seconds and takes the second it names, so it starts past the second the piece's own was written in
		$since = $this->secondAfter($own['updatedAt']);
		$reply = $this->comment($this->concert, null, 'fixed in the edit', ['parentId' => $inside['id']]);
		$changes = $this->nc->ocs('GET', "/versions/{$this->piece}/changes?since=$since&across=1")['data'];
		$changed = array_column($changes['comments'], null, 'id');
		self::assertArrayHasKey($reply['id'], $changed);
		self::assertSame([500, $inside['id']], [$changed[$reply['id']]['inFrame'], $changed[$reply['id']]['parentId']]);
		self::assertArrayNotHasKey($own['id'], $changed, 'only what changed');
		self::assertContains($inside['id'], $changes['ids']);
		self::assertContains($reply['id'], $changes['ids']);
		self::assertNotContains($before['id'], $changes['ids']);
		$plainChanges = $this->nc->ocs('GET', "/versions/{$this->piece}/changes?since=$since")['data'];
		self::assertSame([$own['id']], $plainChanges['ids']);

		// Removing the link takes them away again
		$unlinked = $this->nc->ocs('DELETE', "/versions/{$this->piece}/source");
		self::assertSame(200, $unlinked['status'], json_encode($unlinked['data']));
		self::assertNull($unlinked['data']['versions'][0]['source']);
		self::assertSame([$own['id']], array_keys($this->shown($this->piece)));
	}

	public function testResolvedCountsOnTheAssetItIsResolvedOnAndNamesTheOther(): void {
		$note = $this->comment($this->concert, 3500, 'the second note is late');
		$this->link($this->piece, $this->concert);

		$answer = $this->resolve($note['id'], true, $this->piece);
		self::assertSame([true, $this->concert, 500], [$answer['resolved'], $answer['from']['versionId'], $answer['inFrame']], 'answered as the piece shows it');
		self::assertTrue($this->shown($this->piece)[$note['id']]['resolved']);
		$onConcert = $this->shown($this->concert)[$note['id']];
		self::assertFalse($onConcert['resolved'], 'still open on the concert');
		self::assertSame([[$this->piece, 'piece', 1]], array_map(static fn (array $ref) => [$ref['versionId'], $ref['assetName'], $ref['number']], $onConcert['resolvedIn']));
		$plain = $this->shown($this->concert, false)[$note['id']];
		self::assertFalse($plain['resolved']);
		self::assertArrayNotHasKey('resolvedIn', $plain, 'only with across');
		$hit = array_column($this->nc->ocs('GET', '/search?q=' . rawurlencode('second note is late'))['data']['comments'], null, 'id')[$note['id']];
		self::assertFalse($hit['resolved'], 'a search hit reads its own Asset');

		$csv = fn (string $query = '') => $this->nc->request('GET', "/index.php/apps/deliver/versions/{$this->piece}/export/csv$query")['body'];
		$rows = array_map(static fn (string $line) => str_getcsv($line, ',', '"', ''), explode("\n", trim($csv())));
		self::assertSame(['500', 'From concert v1 – the second note is late', 'yes'], [$rows[1][0], $rows[1][5], $rows[1][7]], 'at its place here, saying where it is from');
		self::assertStringContainsString('From concert v1 – admin: the second note is late', $this->nc->request('GET', "/index.php/apps/deliver/versions/{$this->piece}/export/edl")['body']);
		self::assertStringNotContainsString('the second note is late', $csv('?unresolvedOnly=1'), 'resolved on the piece');
		$edl = $this->nc->request('GET', "/index.php/apps/deliver/versions/{$this->concert}/export/edl?unresolvedOnly=1")['body'];
		self::assertStringContainsString('the second note is late', $edl, 'open on the concert');

		$this->resolve($note['id'], true);
		self::assertTrue($this->shown($this->concert)[$note['id']]['resolved'], 'resolved on its own Asset as well, apart');
		self::assertTrue($this->search('second note is late')['resolved']);
		$this->resolve($note['id'], false, $this->piece);
		self::assertFalse($this->shown($this->piece)[$note['id']]['resolved'], 'reopened on the piece');
		$onConcert = $this->shown($this->concert)[$note['id']];
		self::assertSame([true, []], [$onConcert['resolved'], $onConcert['resolvedIn']], 'which leaves the concert\'s check alone');
	}

	/** @return array<string, mixed> the search hit of a Comment */
	private function search(string $text): array {
		return $this->nc->ocs('GET', '/search?q=' . rawurlencode($text))['data']['comments'][0];
	}

	public function testResolvingReplacesWhateverTheAssetHadAlsoAfterStacking(): void {
		$second = $this->deliver('second piece', 2, 105.0, $this->rootOf($this->piece));
		$this->link($this->piece, $this->concert);
		$this->link($second, $this->concert);
		// 102.5 s to 105.5 s: on both pieces
		$note = $this->comment($this->concert, 2500, 'the turn of the page', ['outFrame' => 5500]);
		$this->resolve($note['id'], true, $this->piece);
		$this->resolve($note['id'], true, $second);
		$pieceAsset = $this->nc->ocs('GET', "/versions/{$this->piece}")['data']['asset']['id'];
		$stacked = $this->nc->ocs('POST', "/versions/$second/stack", ['assetId' => $pieceAsset]);
		self::assertSame(200, $stacked['status'], json_encode($stacked['data']));
		self::assertTrue($this->shown($second)[$note['id']]['resolved']);

		// Two Resolutions on one Asset now; resolving again leaves one, at the Version it was set on
		$this->resolve($note['id'], true, $second);
		self::assertSame([$second], array_column($this->shown($this->concert)[$note['id']]['resolvedIn'], 'versionId'));
		$this->resolve($note['id'], true, $this->piece);
		self::assertSame([$this->piece], array_column($this->shown($this->concert)[$note['id']]['resolvedIn'], 'versionId'));
		$this->resolve($note['id'], true, $second);
		$this->resolve($note['id'], false, $this->piece);
		self::assertFalse($this->shown($second)[$note['id']]['resolved'], 'reopening takes every Resolution of the Asset');
		self::assertSame([], $this->shown($this->concert)[$note['id']]['resolvedIn']);
	}

	private function rootOf(int $versionId): string {
		$context = $this->nc->ocs('GET', "/versions/$versionId")['data'];
		return $this->roots[array_search($context['project']['id'], $this->projects, true)];
	}

	public function testRepliesAndReactionsAcrossFollowTheVersionShown(): void {
		$note = $this->comment($this->concert, 3500, 'the second note is late');
		$this->link($this->piece, $this->concert);
		// A second Version of the concert closes the first for Comments: its Project keeps Comments on older Versions off
		$newer = $this->deliver('concert again', 10, 100.0, $this->rootOf($this->concert));
		$asset = $this->nc->ocs('GET', "/versions/{$this->concert}")['data']['asset']['id'];
		$stacked = $this->nc->ocs('POST', "/versions/$newer/stack", ['assetId' => $asset]);
		self::assertSame(200, $stacked['status'], json_encode($stacked['data']));
		$reply = fn (int $at, ?NextcloudClient $as = null) => ($as ?? $this->nc)->ocs('POST', "/versions/$at/comments", ['inFrame' => null, 'body' => 'cut at the breath', 'parentId' => $note['id']]);
		$react = fn (?int $at, ?NextcloudClient $as = null) => ($as ?? $this->nc)->ocs('PUT', "/comments/{$note['id']}/reactions", ['emoji' => '👍', 'on' => true] + ($at === null ? [] : ['versionId' => $at]));
		self::assertSame(409, $reply($this->concert)['status'], 'on its own Version, as today: closed');
		self::assertSame(409, $react(null)['status']);

		// Whoever may comment on the piece answers what it shows, however old its Version (Q12)
		self::assertTrue($this->shown($this->piece)[$note['id']]['from']['canReply']);
		$answer = $reply($this->piece);
		self::assertSame(201, $answer['status'], json_encode($answer['data']));
		$written = $answer['data'];
		self::assertSame([$this->concert, $note['id'], 500, $this->concert], [$written['versionId'], $written['parentId'], $written['inFrame'], $written['from']['versionId']], 'into the concert\'s thread, answered as the piece shows it');
		self::assertArrayHasKey($written['id'], $this->shown($this->concert, false), 'the concert has it as its own');
		$reacted = $react($this->piece);
		self::assertSame(200, $reacted['status'], json_encode($reacted['data']));
		self::assertSame([['👍'], $this->concert, 500], [array_column($reacted['data']['reactions'], 'emoji'), $reacted['data']['from']['versionId'], $reacted['data']['inFrame']]);

		// Only where the Version named shows it, to a Member who opens both
		$loose = $this->deliver('loose piece', 2, 200.0, $this->rootOf($this->piece));
		self::assertSame([404, 404], [$reply($loose)['status'], $react($loose)['status']], 'not linked');
		[$user, $reader] = $this->reader();
		$this->share($this->rootOf($this->piece), $user);
		self::assertSame([404, 404], [$reply($this->piece, $reader)['status'], $react($this->piece, $reader)['status']], 'the concert out of their reach');
		$this->share($this->rootOf($this->concert), $user);
		self::assertSame(201, $reply($this->piece, $reader)['status'], 'once they open it, as any Member who comments on the piece');
		$link = $this->nc->ocs('POST', '/projects/' . $this->nc->ocs('GET', "/versions/{$this->piece}")['data']['project']['id'] . '/links');
		self::assertSame(201, $link['status'], json_encode($link['data']));
		$reviewer = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $link['data']['token']);
		$reviewer->call('POST', '/api/reviewer', ['name' => 'Mara']);
		self::assertSame(404, $reviewer->call('POST', "/api/versions/{$this->piece}/comments", ['inFrame' => null, 'body' => 'me too', 'parentId' => $note['id']])['status'], 'never on a Review Link');

		// An Archived Project on the other side only reads
		$concertProject = $this->nc->ocs('GET', "/versions/{$this->concert}")['data']['project']['id'];
		self::assertSame(200, $this->nc->ocs('POST', "/projects/$concertProject/archive", ['trashFiles' => false])['status']);
		self::assertFalse($this->shown($this->piece)[$note['id']]['from']['canReply']);
		self::assertSame([403, 403], [$reply($this->piece)['status'], $react($this->piece)['status']]);
	}

	public function testOnlyThoseWhoOpenTheOtherSideSeeAcrossAndOnlyManageLinks(): void {
		$note = $this->comment($this->concert, 3500, 'the second note is late');
		$pieceNote = $this->comment($this->piece, 1000, 'the hall hum is back');
		$this->link($this->piece, $this->concert);
		$this->resolve($note['id'], true, $this->piece);
		[$user, $reader] = $this->reader();
		$this->share($this->rootOf($this->concert), $user);

		$shown = $this->shown($this->concert, true, $reader);
		self::assertSame([$note['id']], array_keys($shown), 'nothing of the piece they cannot open');
		self::assertSame([], $shown[$note['id']]['resolvedIn'], 'not even its name');
		self::assertSame([], $reader->ocs('GET', "/versions/{$this->concert}")['data']['versions'][0]['excerpts']);
		$this->link($this->piece, $this->concert, 404, $reader);
		self::assertSame(404, $reader->ocs('PUT', "/comments/{$note['id']}/resolved", ['resolved' => true, 'versionId' => $this->piece])['status']);

		$this->share($this->rootOf($this->piece), $user);
		self::assertArrayHasKey($pieceNote['id'], $this->shown($this->concert, true, $reader), 'once they open it, they see it');
		self::assertSame([$this->piece], array_column($this->shown($this->concert, true, $reader)[$note['id']]['resolvedIn'], 'versionId'));
		$this->link($this->piece, $this->concert, 403, $reader);
		self::assertSame(403, $reader->ocs('DELETE', "/versions/{$this->piece}/source")['status']);
		$this->resolve($note['id'], false, $this->piece, 403, $reader);

		// A Review Link on the piece shows its own Comments alone
		$link = $this->nc->ocs('POST', '/projects/' . $this->nc->ocs('GET', "/versions/{$this->piece}")['data']['project']['id'] . '/links');
		self::assertSame(201, $link['status'], json_encode($link['data']));
		$reviewer = new PublicClient(getenv('DELIVER_TEST_URL') ?: 'http://localhost', $link['data']['token']);
		$reviewer->call('POST', '/api/reviewer', ['name' => 'Mara']);
		$seen = $reviewer->call('GET', "/api/versions/{$this->piece}/comments?across=1")['data']['comments'];
		self::assertSame([$pieceNote['id']], array_column($seen, 'id'));
		self::assertArrayNotHasKey('from', $seen[0]);
	}

	public function testALinkTakesTwoVersionsOfTwoAssetsWithoutChains(): void {
		self::assertSame(400, $this->nc->ocs('PUT', "/versions/{$this->piece}/source", ['versionId' => $this->piece])['status'], 'one Asset');
		self::assertSame(404, $this->nc->ocs('PUT', "/versions/{$this->piece}/source", ['versionId' => 999999999])['status']);
		$this->link($this->piece, $this->concert);
		$second = $this->deliver('second piece', 2, 105.0, $this->rootOf($this->piece));
		$this->link($second, $this->piece, 409);
		$this->link($this->concert, $second, 409);
		// Linking anew replaces the Source
		$other = $this->deliver('rehearsal', 10, 100.0, $this->rootOf($this->concert));
		self::assertSame($other, $this->link($this->piece, $other)['versions'][0]['source']['versionId']);
		self::assertSame([], $this->nc->ocs('GET', "/versions/{$this->concert}")['data']['versions'][0]['excerpts']);
		self::assertSame(200, $this->nc->ocs('DELETE', "/versions/{$second}/source")['status'], 'none there is fine');
	}

	public function testWithoutAStartTheLinkStaysAndPlacesNothing(): void {
		$loose = $this->deliver('loose piece', 2, null, $this->rootOf($this->piece));
		$this->comment($this->concert, 3500, 'the second note is late');
		$own = $this->comment($loose, 100, 'clicks');
		$source = $this->link($loose, $this->concert)['versions'][0]['source'];
		self::assertSame([$this->concert, false], [$source['versionId'], $source['placed']]);
		self::assertSame([$own['id']], array_keys($this->shown($loose)));
	}

	/** Their rates are fractions of large numbers: 8100000/270089 and 16200000/270179 */
	public function testVideosOfVariableFrameRatePlaceAndExportToTheFrame(): void {
		$long = $this->deliverVariable('variable', 90, 3001, 32, '10:00:00:00');
		$cut = $this->deliverVariable('variable cut', 180, 1501, 7, '09:59:48:00', $this->rootOf($long['id']));
		self::assertSame([['num' => 8_100_000, 'den' => 270089], ['num' => 16_200_000, 'den' => 270179]], [$long['fps'], $cut['fps']]);
		self::assertSame([1_080_000, 2_159_280], [$long['startFrame'], $cut['startFrame']]);
		$this->link($cut['id'], $long['id']);
		$note = $this->comment($long['id'], 45, 'he blinks');
		$own = $this->comment($cut['id'], 100, 'the hall hum is back');
		$far = $this->comment($long['id'], 5_000_000, 'past the end', ['outFrame' => 2 ** 31 - 1]);

		// Worked out with integers of any size
		$shown = $this->shown($cut['id']);
		self::assertSame([90, null], [$shown[$note['id']]['inFrame'], $shown[$note['id']]['outFrame']]);
		self::assertArrayNotHasKey($far['id'], $shown);
		self::assertSame(49, $this->shown($long['id'])[$own['id']]['inFrame']);
		$changes = $this->nc->ocs('GET', "/versions/{$cut['id']}/changes?since=0&across=1");
		self::assertSame([200, [$own['id'], $note['id']]], [$changes['status'], $changes['data']['ids']]);

		foreach ([$long['id'], $cut['id']] as $id) {
			foreach (['csv', 'edl', 'fcpxml', 'fcpx', 'reaper', 'midi'] as $format) {
				self::assertSame(200, $this->nc->request('GET', "/apps/deliver/versions/$id/export/$format")['status'], "$format of $id");
			}
		}
		self::assertStringContainsString('90,,09:59:49:30,,admin,', $this->nc->request('GET', "/apps/deliver/versions/{$cut['id']}/export/csv")['body']);
	}

	/** An open Review view lists the Comments again when a poll's `placing` is another, or its `ids` name one it lacks */
	public function testAPollTellsThatTheOtherSidesCommentsCameOrMoved(): void {
		$note = $this->comment($this->concert, 3500, 'the second note is late');
		$list = fn () => $this->nc->ocs('GET', "/versions/{$this->piece}/comments?across=1")['data'];
		$poll = fn () => $this->nc->ocs('GET', "/versions/{$this->piece}/changes?since=" . $this->secondAfter($note['updatedAt']) . '&across=1')['data'];
		$unlinked = $list();
		self::assertSame($unlinked['placing'], $poll()['placing']);

		$this->link($this->piece, $this->concert);
		$linked = $poll();
		self::assertSame([[], [$note['id']]], [$linked['comments'], $linked['ids']], 'linking changed no Comment');
		self::assertNotSame($unlinked['placing'], $linked['placing']);
		$before = $list();
		self::assertSame([$linked['placing'], 500], [$before['placing'], $before['comments'][0]['inFrame']]);

		// Delivered again, cut from a second earlier
		$this->deliver('piece', 3, 102.0, $this->rootOf($this->piece));
		$moved = $poll();
		self::assertSame([[], [$note['id']]], [$moved['comments'], $moved['ids']], 'nor did the new start');
		self::assertNotSame($before['placing'], $moved['placing']);
		$after = $list();
		self::assertSame([$moved['placing'], 1500], [$after['placing'], $after['comments'][0]['inFrame']]);
		self::assertArrayNotHasKey('placing', $this->nc->ocs('GET', "/versions/{$this->piece}/changes?since=0")['data'], 'only with across');
	}

	public function testACommentShownAcrossTellsOfTheOverwriteOfItsOwnFile(): void {
		$note = $this->comment($this->concert, 3500, 'the second note is late');
		$own = $this->comment($this->piece, 1000, 'the hall hum is back');
		$this->link($this->piece, $this->concert);
		self::assertNull($this->shown($this->concert)[$own['id']]['from']['overwrittenAt']);
		$placing = fn () => $this->nc->ocs('GET', "/versions/{$this->concert}/changes?since=0&across=1")['data']['placing'];
		$before = $placing();

		$root = $this->rootOf($this->piece);
		$this->nc->put("$root/.deliver-replace-1", $this->nc->get("$root/piece.flac"));
		$replaced = $this->nc->ocs('POST', "/versions/{$this->piece}/replace", ['fileId' => $this->nc->fileId("$root/.deliver-replace-1"), 'confirm' => true]);
		self::assertSame(200, $replaced['status'], json_encode($replaced['data']));
		exec('php /var/www/html/occ deliver:worker --once 2>&1', $output, $code);
		self::assertSame(0, $code, implode("\n", $output));

		$at = $this->nc->ocs('GET', "/versions/{$this->piece}/comments")['data']['overwrittenAt'];
		self::assertGreaterThanOrEqual($own['createdAt'], $at);
		self::assertSame($at, $this->shown($this->concert)[$own['id']]['from']['overwrittenAt'], 'the piece\'s, on the concert');
		self::assertNotSame($before, $placing(), 'an open Review view of the concert lists the Comments again, though the start is the same');
		self::assertNull($this->shown($this->piece)[$note['id']]['from']['overwrittenAt'], 'the concert\'s file is as it was');
	}

	public function testAVersionThatGoesTakesItsLinksAndResolutionsAlong(): void {
		$note = $this->comment($this->concert, 3500, 'the second note is late');
		$this->link($this->piece, $this->concert);
		$this->resolve($note['id'], true, $this->piece);
		$asset = $this->nc->ocs('GET', "/versions/{$this->piece}")['data']['asset']['id'];
		self::assertSame(200, $this->nc->ocs('DELETE', "/assets/$asset")['status']);
		self::assertSame([], $this->nc->ocs('GET', "/versions/{$this->concert}")['data']['versions'][0]['excerpts']);
		self::assertSame([], $this->shown($this->concert)[$note['id']]['resolvedIn']);
	}
}
