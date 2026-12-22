<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Unit;

use OCA\Deliver\Service\ExportService;
use PHPUnit\Framework\TestCase;

/** The export writers on their own, with Comments as the API serializes them */
class ExportTest extends TestCase {
	private const CLIP = [
		'title' => 'cut v3',
		'file' => 'cut_v3.mov',
		'num' => 25,
		'den' => 1,
		'dropFrame' => false,
		'start' => 90000,
		'duration' => 250,
		'width' => 1920,
		'height' => 1080,
	];

	/** @return list<array<string, mixed>> */
	private static function markers(bool $unresolvedOnly = false, bool $excludeInternal = false, bool $withInternal = false): array {
		$comment = static fn (int $id, int $in, ?int $out, string $body, ?int $parent = null, bool $resolved = false, bool $internal = false) => [
			'id' => $id, 'parentId' => $parent, 'inFrame' => $in, 'outFrame' => $out,
			'author' => ['name' => $parent === null ? 'Mara' : 'Jo'], 'body' => $body, 'resolved' => $resolved, 'internal' => $internal,
		];
		$internal = $withInternal ? [
			$comment(4, 30, null, 'client will hate this', null, false, true),
			$comment(5, 30, null, 'keep it anyway', 4, false, true),
		] : [];
		return ExportService::markers([
			$comment(1, 50, 74, "longer\nplease"),
			$comment(2, 50, 74, 'agreed', 1),
			$comment(3, 10, null, 'logo | too small', null, true),
			...$internal,
		], $unresolvedOnly, $excludeInternal);
	}

	public function testMarkersFollowTheFramesAndCarryTheirReplies(): void {
		$markers = self::markers();
		self::assertSame([10, 50], array_column($markers, 'in'));
		self::assertSame('Mara: longer please / Jo: agreed', ExportService::note($markers[1]));
		self::assertSame([50], array_column(self::markers(true), 'in'), 'unresolved only');
	}

	public function testInternalCommentsStayUnlessLeftOut(): void {
		$markers = self::markers(withInternal: true);
		self::assertSame([10, 30, 50], array_column($markers, 'in'), 'included by default');
		self::assertSame('Mara: client will hate this / Jo: keep it anyway', ExportService::note($markers[1]));
		$without = self::markers(excludeInternal: true, withInternal: true);
		self::assertSame([10, 50], array_column($without, 'in'), 'left out with their Replies');
		self::assertSame('Mara: longer please / Jo: agreed', ExportService::note($without[1]));
		self::assertSame([50], array_column(self::markers(true, true, true), 'in'), 'with unresolved only');
	}

	public function testCommentsOfTheOtherSideAreClippedAndSayWhereTheyAreFrom(): void {
		$from = ['versionId' => 7, 'assetId' => 3, 'assetName' => 'Concert', 'number' => 2];
		$comments = ExportService::clipped([
			['id' => 1, 'parentId' => null, 'inFrame' => -40, 'outFrame' => 30, 'author' => ['name' => 'Mara'], 'body' => 'breath', 'resolved' => false, 'internal' => false, 'from' => $from],
			['id' => 2, 'parentId' => null, 'inFrame' => 240, 'outFrame' => 400, 'author' => ['name' => 'Mara'], 'body' => 'tail', 'resolved' => false, 'internal' => false, 'from' => $from],
			['id' => 3, 'parentId' => null, 'inFrame' => -5, 'outFrame' => null, 'author' => ['name' => 'Jo'], 'body' => 'own', 'resolved' => false, 'internal' => false, 'from' => null],
		], 250);
		self::assertSame([[0, 30], [240, 249], [-5, null]], array_map(static fn (array $comment) => [$comment['inFrame'], $comment['outFrame']], $comments), 'only the other side\'s, to the Version\'s ends');
		$markers = ExportService::markers($comments, false, false);
		self::assertSame('From Concert v2 – Mara: breath', ExportService::note($markers[1]));
		self::assertSame('Jo: own', ExportService::note($markers[0]));
		self::assertStringContainsString('From Concert v2 – tail', ExportService::csv(self::CLIP, $markers));
	}

	public function testEdlCarriesResolveMarkers(): void {
		$edl = ExportService::edl(self::CLIP, self::markers());
		self::assertStringStartsWith("TITLE: cut v3\r\nFCM: NON-DROP FRAME\r\n", $edl);
		self::assertStringContainsString("001  001      V     C        01:00:00:10 01:00:00:11 01:00:00:10 01:00:00:11\r\n |C:ResolveColorGreen |M:Mara: logo / too small |D:1", $edl);
		// 50 to 74 inclusive is 25 Frames, one second
		self::assertStringContainsString("002  001      V     C        01:00:02:00 01:00:03:00 01:00:02:00 01:00:03:00\r\n |C:ResolveColorBlue |M:Mara: longer please / Jo: agreed |D:25", $edl);
	}

	public function testFcpXmlPutsTheMarkersOnOneClip(): void {
		$xml = simplexml_load_string(ExportService::fcpXml(self::CLIP, self::markers()));
		self::assertNotFalse($xml);
		self::assertSame('01:00:00:00', (string)$xml->sequence->timecode->string);
		self::assertSame('25', (string)$xml->sequence->rate->timebase);
		$markers = $xml->sequence->media->video->track->clipitem->marker;
		self::assertCount(2, $markers);
		self::assertSame(['10', '-1'], [(string)$markers[0]->in, (string)$markers[0]->out]);
		self::assertSame(['50', '75'], [(string)$markers[1]->in, (string)$markers[1]->out]);
	}

	/** A frame rate as ffprobe gives it for a video whose Frames differ in length: some 60 a second */
	public function testTimecodesOfAVariableFrameRate(): void {
		$clip = ['num' => 16_200_000, 'den' => 270179, 'start' => 2_160_120] + self::CLIP;
		$xml = simplexml_load_string(ExportService::fcpXml($clip, self::markers()));
		self::assertNotFalse($xml);
		self::assertSame('10:00:02:00', (string)$xml->sequence->timecode->string);
		self::assertStringContainsString('10:00:02:50 10:00:03:15', ExportService::edl($clip, self::markers()));
		self::assertStringContainsString(',10:00:02:50,10:00:03:14,', ExportService::csv($clip, self::markers()));
		$last = [['in' => 2 ** 31 - 1, 'out' => null, 'author' => 'Mara', 'body' => 'far out', 'resolved' => false, 'replies' => []]];
		$xml = simplexml_load_string(ExportService::fcpx(['num' => 2 ** 31 - 1, 'den' => 2 ** 31 - 2, 'start' => 0] + $clip, $last));
		self::assertNotFalse($xml);
		self::assertSame('2147483646s', (string)$xml->library->event->project->sequence->spine->{'asset-clip'}->marker['start']);
	}

	public function testFcpxMarksTheClipInRationalSeconds(): void {
		$xml = simplexml_load_string(ExportService::fcpx(self::CLIP, self::markers()));
		self::assertNotFalse($xml);
		self::assertSame('1/25s', (string)$xml->resources->format['frameDuration']);
		$sequence = $xml->library->event->project->sequence;
		self::assertSame(['3600s', 'NDF'], [(string)$sequence['tcStart'], (string)$sequence['tcFormat']]);
		$markers = $sequence->spine->{'asset-clip'}->marker;
		self::assertCount(2, $markers);
		// Frame 10 after 01:00:00:00 at 25 fps; a single Frame lasts one
		self::assertSame(['18002/5s', '1/25s', '1'], [(string)$markers[0]['start'], (string)$markers[0]['duration'], (string)$markers[0]['completed']]);
		self::assertSame(['3602s', '1s', 'Mara: longer please / Jo: agreed'], [(string)$markers[1]['start'], (string)$markers[1]['duration'], (string)$markers[1]['value']]);
	}

	public function testFcpxCountsNtscInThousandths(): void {
		$xml = simplexml_load_string(ExportService::fcpx(['num' => 24000, 'den' => 1001, 'start' => 0, 'width' => null, 'height' => null] + self::CLIP, self::markers()));
		self::assertSame('1001/24000s', (string)$xml->resources->format['frameDuration']);
		self::assertSame('1001/2400s', (string)$xml->library->event->project->sequence->spine->{'asset-clip'}->marker[0]['start']);
	}

	public function testCsvHasOneRowPerComment(): void {
		$handle = fopen('php://memory', 'r+');
		fwrite($handle, ExportService::csv(self::CLIP, self::markers()));
		rewind($handle);
		$rows = [];
		while (($row = fgetcsv($handle, null, ',', '"', '')) !== false) {
			$rows[] = $row;
		}
		fclose($handle);
		self::assertSame(['frame_in', 'frame_out', 'timecode_in', 'timecode_out', 'author', 'comment', 'replies', 'resolved'], $rows[0]);
		self::assertSame(['10', '', '01:00:00:10', '', 'Mara', 'logo | too small', '', 'yes'], $rows[1]);
		self::assertSame(['50', '74', '01:00:02:00', '01:00:02:24', 'Mara', "longer\nplease", 'Jo: agreed', 'no'], $rows[2]);
	}

	public function testCsvCellsNeverStartAFormula(): void {
		$marker = ['in' => 0, 'out' => null, 'author' => '=1+1', 'body' => '@SUM(A1)', 'resolved' => false, 'replies' => [['author' => '+Jo', 'body' => 'yes']]];
		$row = str_getcsv(explode("\n", ExportService::csv(self::CLIP, [$marker]))[1], ',', '"', '');
		self::assertSame(["'=1+1", "'@SUM(A1)", "'+Jo: yes"], array_slice($row, 4, 3));
		self::assertSame('logo | too small', ExportService::cell('logo | too small'), 'other text stays as it is');
	}
}
