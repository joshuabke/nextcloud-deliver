<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCA\Deliver\Db\AssetMapper;
use OCA\Deliver\Db\Project;
use OCA\Deliver\Db\Version;
use OCP\Files\File;
use OCP\Files\IRootFolder;

/**
 * Exports the Comments of one Version for an editing application or an
 * audio workstation (spec: Export): CMX3600 EDL with DaVinci Resolve's marker
 * notes, FCP7 XML for Premiere Pro, FCPXML for Final Cut Pro, CSV, and for audio a WAV with embedded
 * markers, a MIDI marker file, REAPER's marker CSV and locators in an Ableton
 * Live Set. Timecodes start at the file's embedded start unless the export
 * is zero-based. Internal Comments go in unless the export leaves them out (#425).
 * The Comments of its Source and Excerpts shown on it go in too, at their
 * place on it, clipped to its ends, each noting where it belongs (ADR 0026).
 */
class ExportService {
	/** Format => [MIME type, file name ending] */
	private const FORMATS = [
		'edl' => ['text/plain', '.edl'],
		'fcpxml' => ['application/xml', '.xml'],
		'fcpx' => ['application/xml', '.fcpxml'],
		'csv' => ['text/csv', '.csv'],
		'wav' => ['audio/wav', ' markers.wav'],
		'midi' => ['audio/midi', ' markers.mid'],
		'reaper' => ['text/csv', ' REAPER markers.csv'],
		'ableton' => ['application/octet-stream', ' with locators.als'],
	];

	public function __construct(
		private CommentService $comments,
		private AssetMapper $assets,
		private StackService $stacks,
		private WavExport $wav,
		private IRootFolder $root,
	) {
	}

	/**
	 * @param ?string $liveSet for `ableton`: the uploaded .als to add the locators to
	 * @throws AccessDeniedException exporting needs Manage (stories 67 to 69)
	 * @throws InvalidRequestException an unknown format, or an Ableton export without a Live Set
	 * @return array{name: string, mime: string, body?: string, path?: string} the file, as content or as a temporary file the caller deletes
	 */
	public function export(Viewer $viewer, Version $version, Project $project, string $format, bool $unresolvedOnly, bool $zeroBased, bool $excludeInternal, ?string $liveSet = null): array {
		if (!$viewer->manages) {
			throw new AccessDeniedException('Exporting needs Manage');
		}
		if (!isset(self::FORMATS[$format])) {
			throw new InvalidRequestException('Exports come as ' . implode(', ', array_keys(self::FORMATS)));
		}
		if ($format === 'ableton' && $liveSet === null) {
			throw new InvalidRequestException('Upload a Live Set to add the locators to');
		}
		$asset = $this->assets->find($version->getAssetId());
		$title = ($asset === null ? pathinfo($version->getName(), PATHINFO_FILENAME) : $this->stacks->nameOf($asset))
			. ' v' . $version->getNumber();
		$clip = [
			'title' => $title,
			'file' => $version->getName(),
			'num' => $version->getFpsNum() ?? $project->getFpsNum(),
			'den' => $version->getFpsDen() ?? $project->getFpsDen(),
			'dropFrame' => (bool)$version->getDropFrame(),
			// Audio counts in milliseconds; its timecode is read at the Project's frame rate (ADR 0007)
			'timecode' => $version->getHasAudio() && !$version->getHasVideo() ? [$project->getFpsNum(), $project->getFpsDen()] : null,
			'start' => $zeroBased ? 0 : ($version->getStartFrame() ?? 0),
			'duration' => $version->getDurationFrames(),
			'width' => $version->getWidth(),
			'height' => $version->getHeight(),
		];
		$markers = self::markers(self::clipped($this->comments->list($viewer, $version, true)['comments'], $version->getDurationFrames()), $unresolvedOnly, $excludeInternal);
		if ($format !== 'csv') {
			// A Comment about the whole Asset has no place on a timeline; only the CSV lists it (#398)
			$markers = array_values(array_filter($markers, static fn (array $marker) => $marker['in'] !== null));
		}
		[$mime, $ending] = self::FORMATS[$format];
		$file = ['name' => $title . $ending, 'mime' => $mime];
		if ($format === 'wav') {
			return $file + ['path' => $this->wav->render($this->fileOf($viewer, $version), $clip, $markers)];
		}
		return $file + ['body' => match ($format) {
			'edl' => self::edl($clip, $markers),
			'fcpxml' => self::fcpXml($clip, $markers),
			'fcpx' => self::fcpx($clip, $markers),
			'csv' => self::csv($clip, $markers),
			'midi' => DawMarkers::midi($clip, $markers),
			'reaper' => DawMarkers::reaper($clip, $markers),
			'ableton' => DawMarkers::ableton($liveSet, $clip, $markers),
		}];
	}

	/**
	 * The Version's file as the Member reaches it, for an export that copies its audio
	 *
	 * @throws ProjectConflictException the Version's file is gone
	 * @throws AccessDeniedException the Member may view the file but not download it
	 */
	private function fileOf(Viewer $viewer, Version $version): File {
		$file = $this->root->getUserFolder((string)$viewer->uid)->getFirstNodeById($version->getFileId());
		if (!$file instanceof File) {
			throw new ProjectConflictException('The file of this Version is gone');
		}
		if (!ProjectService::downloadable($file)) {
			throw new AccessDeniedException('This file may be viewed but not downloaded, and a WAV with markers is a copy of it');
		}
		return $file;
	}

	/**
	 * The other side's Comments within the Version's ends: a Range reaching
	 * past either is cut there
	 *
	 * @param list<array<string, mixed>> $comments as CommentService serializes them, with `across`
	 * @return list<array<string, mixed>>
	 */
	public static function clipped(array $comments, ?int $duration): array {
		return array_map(static function (array $comment) use ($duration): array {
			if (($comment['from'] ?? null) === null || $comment['inFrame'] === null) {
				return $comment;
			}
			$last = $duration === null ? null : max(0, $duration - 1);
			$comment['inFrame'] = max(0, $last === null ? $comment['inFrame'] : min($last, $comment['inFrame']));
			if ($comment['outFrame'] !== null) {
				$comment['outFrame'] = max($comment['inFrame'], $last === null ? $comment['outFrame'] : min($last, $comment['outFrame']));
			}
			return $comment;
		}, $comments);
	}

	/**
	 * Top-level Comments in Frame order, those about the whole Asset first, each with its Replies (story 71).
	 * Without Internal Comments, a Comment that is internal goes with its Replies, which are internal too (story 196).
	 *
	 * @param list<array<string, mixed>> $comments as CommentService serializes them
	 * @return list<array{in: ?int, out: ?int, author: string, body: string, resolved: bool, from: ?string, replies: list<array{author: string, body: string}>}>
	 */
	public static function markers(array $comments, bool $unresolvedOnly, bool $excludeInternal): array {
		if ($excludeInternal) {
			$comments = array_filter($comments, static fn (array $comment) => !$comment['internal']);
		}
		$replies = [];
		foreach ($comments as $comment) {
			if ($comment['parentId'] !== null) {
				$replies[$comment['parentId']][] = ['author' => $comment['author']['name'], 'body' => self::readable($comment)];
			}
		}
		$markers = [];
		foreach ($comments as $comment) {
			if ($comment['parentId'] !== null || ($unresolvedOnly && $comment['resolved'])) {
				continue;
			}
			$markers[] = [
				'in' => $comment['inFrame'],
				'out' => $comment['outFrame'],
				'author' => $comment['author']['name'],
				'body' => self::readable($comment),
				'resolved' => (bool)$comment['resolved'],
				// The Asset and Version a Comment shown across belongs to (ADR 0026)
				'from' => ($comment['from'] ?? null) === null ? null : $comment['from']['assetName'] . ' v' . $comment['from']['number'],
				'replies' => $replies[$comment['id']] ?? [],
			];
		}
		usort($markers, static fn (array $a, array $b) => [$a['in'] !== null, $a['in']] <=> [$b['in'] !== null, $b['in']]);
		return $markers;
	}

	/** A Comment's body with its @mentions as display names */
	private static function readable(array $comment): string {
		return Mentions::render((string)$comment['body'], (array)($comment['mentions'] ?? []));
	}

	/** The marker text: where it is from, author, body and Replies on one line, as marker notes are single lines */
	public static function note(array $marker): string {
		$text = (($marker['from'] ?? null) === null ? '' : 'From ' . $marker['from'] . ' – ') . $marker['author'] . ': ' . $marker['body'];
		foreach ($marker['replies'] as $reply) {
			$text .= ' / ' . $reply['author'] . ': ' . $reply['body'];
		}
		return self::oneLine($text);
	}

	/** A Range is inclusive, so its duration counts the out Frame; a single Frame lasts one */
	private static function duration(array $marker): int {
		return $marker['out'] === null ? 1 : $marker['out'] - $marker['in'] + 1;
	}

	/** The clip's length in Frames, long enough for its last marker */
	private static function length(array $clip, array $markers): int {
		$lastMarker = 0;
		foreach ($markers as $marker) {
			$lastMarker = max($lastMarker, $marker['in'] + self::duration($marker));
		}
		return max((int)$clip['duration'], $lastMarker, 1);
	}

	/** The timecode of a Frame, counted from the clip's start */
	private static function tc(array $clip, int $frame): string {
		[$num, $den] = $clip['timecode'] ?? [$clip['num'], $clip['den']];
		$at = Timecode::scaled($clip['start'] + $frame, $num * $clip['den'], $den * $clip['num']);
		return Timecode::format($at, $num, $den, $clip['dropFrame']);
	}

	/**
	 * CMX3600 with one event per Comment and Resolve's marker line under it,
	 * which Resolve reads through "Import Timeline Markers from EDL" (story 67).
	 *
	 * @param list<array<string, mixed>> $markers
	 */
	public static function edl(array $clip, array $markers): string {
		$lines = [
			'TITLE: ' . self::oneLine($clip['title']),
			'FCM: ' . ($clip['dropFrame'] ? 'DROP FRAME' : 'NON-DROP FRAME'),
			'',
		];
		foreach ($markers as $index => $marker) {
			$in = self::tc($clip, $marker['in']);
			$out = self::tc($clip, $marker['in'] + self::duration($marker));
			$lines[] = sprintf('%03d  001      V     C        %s %s %s %s', $index + 1, $in, $out, $in, $out);
			// Resolve splits marker fields at "|", so the note must not contain one
			$lines[] = sprintf(
				' |C:%s |M:%s |D:%d',
				$marker['resolved'] ? 'ResolveColorGreen' : 'ResolveColorBlue',
				str_replace('|', '/', self::note($marker)),
				self::duration($marker),
			);
			$lines[] = '';
		}
		return implode("\r\n", $lines) . "\r\n";
	}

	/** FCP7 XML: one sequence holding the Version as one clip, the Comments as its markers (story 68) */
	public static function fcpXml(array $clip, array $markers): string {
		$ntsc = $clip['den'] === 1001 ? 'TRUE' : 'FALSE';
		$timebase = Timecode::nominal($clip['num'], $clip['den']);
		$duration = self::length($clip, $markers);

		$xml = new \XMLWriter();
		$xml->openMemory();
		$xml->setIndent(true);
		$xml->setIndentString("\t");
		$xml->startDocument('1.0', 'UTF-8');
		$xml->writeDtd('xmeml');
		$xml->startElement('xmeml');
		$xml->writeAttribute('version', '5');
		$xml->startElement('sequence');
		$xml->writeAttribute('id', 'sequence-1');
		$xml->writeElement('name', $clip['title']);
		$xml->writeElement('duration', (string)$duration);
		self::rate($xml, $timebase, $ntsc);
		$xml->startElement('timecode');
		self::rate($xml, $timebase, $ntsc);
		$xml->writeElement('string', self::tc($clip, 0));
		$xml->writeElement('frame', (string)$clip['start']);
		$xml->writeElement('displayformat', $clip['dropFrame'] ? 'DF' : 'NDF');
		$xml->endElement();
		$xml->startElement('media');
		$xml->startElement('video');
		$xml->startElement('track');
		$xml->startElement('clipitem');
		$xml->writeAttribute('id', 'clipitem-1');
		$xml->writeElement('name', $clip['file']);
		$xml->writeElement('duration', (string)$duration);
		self::rate($xml, $timebase, $ntsc);
		foreach (['start' => 0, 'end' => $duration, 'in' => 0, 'out' => $duration] as $name => $value) {
			$xml->writeElement($name, (string)$value);
		}
		$xml->startElement('file');
		$xml->writeAttribute('id', 'file-1');
		$xml->writeElement('name', $clip['file']);
		$xml->writeElement('pathurl', rawurlencode($clip['file']));
		self::rate($xml, $timebase, $ntsc);
		$xml->writeElement('duration', (string)$duration);
		$xml->endElement();
		foreach ($markers as $marker) {
			$xml->startElement('marker');
			$xml->writeElement('name', $marker['author']);
			$xml->writeElement('comment', self::note($marker));
			$xml->writeElement('in', (string)$marker['in']);
			$xml->writeElement('out', (string)($marker['out'] === null ? -1 : $marker['out'] + 1));
			$xml->endElement();
		}
		$xml->endElement(); // clipitem
		$xml->endElement(); // track
		$xml->endElement(); // video
		$xml->endElement(); // media
		$xml->endElement(); // sequence
		$xml->endElement(); // xmeml
		$xml->endDocument();
		return $xml->outputMemory();
	}

	private static function rate(\XMLWriter $xml, int $timebase, string $ntsc): void {
		$xml->startElement('rate');
		$xml->writeElement('timebase', (string)$timebase);
		$xml->writeElement('ntsc', $ntsc);
		$xml->endElement();
	}

	/**
	 * FCPXML for Final Cut Pro: a project whose one clip is the Version, the
	 * Comments as its markers. The clip comes in offline and relinks to the
	 * original file; a resolved Comment is a completed to-do marker (story 86).
	 */
	public static function fcpx(array $clip, array $markers): string {
		// FCPXML counts time in rational seconds, so every value is Frames × den / num. An integer holds the product:
		// a Frame and den are each below 2^31, and a start is hours × 3600 × num / den, which den cancels
		$time = static function (int $frames) use ($clip): string {
			$numerator = $frames * $clip['den'];
			$divisor = self::gcd($numerator, $clip['num']);
			$denominator = intdiv($clip['num'], $divisor);
			return intdiv($numerator, $divisor) . ($denominator === 1 ? '' : '/' . $denominator) . 's';
		};
		$duration = $time(self::length($clip, $markers));
		$start = $time($clip['start']);

		$xml = new \XMLWriter();
		$xml->openMemory();
		$xml->setIndent(true);
		$xml->setIndentString("\t");
		$xml->startDocument('1.0', 'UTF-8');
		$xml->writeDtd('fcpxml');
		$xml->startElement('fcpxml');
		$xml->writeAttribute('version', '1.10');
		$xml->startElement('resources');
		$xml->startElement('format');
		$xml->writeAttribute('id', 'r1');
		$xml->writeAttribute('frameDuration', $time(1));
		if ($clip['width'] !== null && $clip['height'] !== null) {
			$xml->writeAttribute('width', (string)$clip['width']);
			$xml->writeAttribute('height', (string)$clip['height']);
		}
		$xml->endElement();
		$xml->startElement('asset');
		$xml->writeAttribute('id', 'r2');
		$xml->writeAttribute('name', $clip['file']);
		$xml->writeAttribute('start', $start);
		$xml->writeAttribute('duration', $duration);
		$xml->writeAttribute('hasVideo', '1');
		$xml->writeAttribute('hasAudio', '1');
		$xml->writeAttribute('format', 'r1');
		$xml->startElement('media-rep');
		$xml->writeAttribute('kind', 'original-media');
		$xml->writeAttribute('src', 'file:///' . rawurlencode($clip['file']));
		$xml->endElement();
		$xml->endElement(); // asset
		$xml->endElement(); // resources
		$xml->startElement('library');
		$xml->startElement('event');
		$xml->writeAttribute('name', 'Deliver');
		$xml->startElement('project');
		$xml->writeAttribute('name', $clip['title']);
		$xml->startElement('sequence');
		$xml->writeAttribute('format', 'r1');
		$xml->writeAttribute('tcStart', $start);
		$xml->writeAttribute('tcFormat', $clip['dropFrame'] ? 'DF' : 'NDF');
		$xml->writeAttribute('duration', $duration);
		$xml->startElement('spine');
		$xml->startElement('asset-clip');
		$xml->writeAttribute('ref', 'r2');
		$xml->writeAttribute('name', $clip['file']);
		$xml->writeAttribute('offset', $start);
		$xml->writeAttribute('start', $start);
		$xml->writeAttribute('duration', $duration);
		$xml->writeAttribute('format', 'r1');
		$xml->writeAttribute('tcFormat', $clip['dropFrame'] ? 'DF' : 'NDF');
		// Markers sit in the clip's own time, which starts at its start timecode
		foreach ($markers as $marker) {
			$xml->startElement('marker');
			$xml->writeAttribute('start', $time($clip['start'] + $marker['in']));
			$xml->writeAttribute('duration', $time(self::duration($marker)));
			$xml->writeAttribute('value', self::note($marker));
			$xml->writeAttribute('completed', $marker['resolved'] ? '1' : '0');
			$xml->endElement();
		}
		$xml->endElement(); // asset-clip
		$xml->endElement(); // spine
		$xml->endElement(); // sequence
		$xml->endElement(); // project
		$xml->endElement(); // event
		$xml->endElement(); // library
		$xml->endElement(); // fcpxml
		$xml->endDocument();
		return $xml->outputMemory();
	}

	private static function gcd(int $a, int $b): int {
		return $b === 0 ? max(1, abs($a)) : self::gcd($b, $a % $b);
	}

	/** One row per Comment, Replies in one column (story 69); one about the whole Asset has no Frames or timecodes */
	public static function csv(array $clip, array $markers): string {
		$handle = fopen('php://temp', 'r+');
		fputcsv($handle, ['frame_in', 'frame_out', 'timecode_in', 'timecode_out', 'author', 'comment', 'replies', 'resolved'], ',', '"', '');
		foreach ($markers as $marker) {
			fputcsv($handle, [
				$marker['in'] ?? '',
				$marker['out'] ?? '',
				$marker['in'] === null ? '' : self::tc($clip, $marker['in']),
				$marker['out'] === null ? '' : self::tc($clip, $marker['out']),
				self::cell($marker['author']),
				self::cell((($marker['from'] ?? null) === null ? '' : 'From ' . $marker['from'] . ' – ') . $marker['body']),
				self::cell(implode("\n", array_map(static fn (array $reply) => $reply['author'] . ': ' . $reply['body'], $marker['replies']))),
				$marker['resolved'] ? 'yes' : 'no',
			], ',', '"', '');
		}
		rewind($handle);
		$csv = (string)stream_get_contents($handle);
		fclose($handle);
		return $csv;
	}

	/**
	 * A cell a spreadsheet would read as a formula starts with an apostrophe
	 * instead, so that no Comment or Reviewer name runs as one when the CSV is opened
	 */
	public static function cell(string $text): string {
		return preg_match('/^[=+\-@\t\r]/', $text) === 1 ? "'" . $text : $text;
	}

	private static function oneLine(string $text): string {
		return trim((string)preg_replace('/\s+/', ' ', $text));
	}
}
