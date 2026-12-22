<?php

declare(strict_types=1);

// Inside the instance of dev/upgrade-test.sh: `write` makes a review with some
// of everything a migration could lose, `show` prints what the API shows of it.

use OCA\Deliver\Tests\Integration\NextcloudClient;

require __DIR__ . '/NextcloudClient.php';

$nc = new NextcloudClient('http://localhost', 'admin', 'adminadmin123');
$call = static function (string $method, string $path, array $json = []) use ($nc): array {
	$answer = $nc->ocs($method, $path, $json);
	if ($answer['status'] >= 300) {
		fwrite(STDERR, "$method $path: {$answer['status']} " . json_encode($answer['data']) . "\n");
		exit(1);
	}
	return $answer['data'];
};
$versions = static fn (int $project): array => array_merge(...array_column($call('GET', "/projects/$project")['assets'], 'versions'));

if ($argv[1] === 'write') {
	$nc->mkdir('review');
	$project = $call('POST', '/projects', ['folderId' => $nc->fileId('review')])['id'];
	$seen = [];
	// One after the other, as only the newest Version of an Asset takes Comments
	foreach (['cut_v1.mp4', 'cut_v2.mp4', 'mix.wav'] as $i => $file) {
		$nc->put("review/$file", 'not really media');
		[$id] = array_values(array_diff(array_column($versions($project), 'id'), $seen));
		$seen[] = $id;
		$path = "/versions/$id";
		$comment = static fn (string $body, array $more = []): int => $call('POST', "$path/comments", $more + ['inFrame' => 10, 'body' => $body])['id'];
		$resolved = $comment('resolved', ['outFrame' => 20]);
		$comment('a Reply', ['parentId' => $resolved]);
		$call('PUT', "/comments/$resolved/resolved", ['resolved' => true]);
		$call('PUT', "/comments/$resolved/reactions", ['emoji' => '👍', 'on' => true]);
		$comment('open', ['annotation' => [['tool' => 'arrow', 'color' => '#ff0000', 'points' => [[0.1, 0.1], [0.5, 0.4]]]]]);
		$call('PUT', "$path/approval", ['status' => $i === 0 ? 'changes' : 'approved']);
	}
	// A folder on an external storage is nobody's, so its Project loses its owner with the update to 0.26 (ADR 0016)
	$nc->request('PROPFIND', '/remote.php/dav/files/admin/Storage/', null, ['Depth: 1']);
	$project = $call('POST', '/projects', ['folderId' => $nc->fileId('Storage/Job')])['id'];
	$call('POST', "/projects/$project/links");
	exit(0);
}

$pick = static fn (array $row, array $keys): array => array_intersect_key($row, array_flip($keys));
$shown = [];
foreach ($call('GET', '/projects') as $project) {
	if ($project['id'] === null) {
		continue;
	}
	$shown[] = $pick($call('GET', "/projects/{$project['id']}"), ['id', 'name', 'access']) + ['links' => count($call('GET', "/projects/{$project['id']}/links")['links'])];
	foreach ($versions($project['id']) as $version) {
		$review = $call('GET', "/versions/{$version['id']}/comments");
		$shown[] = $pick($version, ['id', 'number', 'name']) + [
			'approvals' => array_map(static fn (array $row): array => $pick($row, ['status', 'author']), $review['approvals']),
			// What the API shows of a Comment may grow; these are its own
			'comments' => array_map(static fn (array $row): array => $pick($row, ['id', 'parentId', 'inFrame', 'outFrame', 'body', 'annotation', 'resolved', 'reactions', 'createdAt', 'author']), $review['comments']),
		];
	}
}
echo json_encode($shown, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR), "\n";
