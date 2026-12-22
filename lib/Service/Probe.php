<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCA\Deliver\Db\Version;
use OCP\Files\File;

/**
 * Reads a Version's metadata with ffprobe: the frame rate as a fraction, the
 * start timecode and the duration in Frames, the picture size and which
 * streams exist. Frames are the anchor (CONTEXT.md); seconds from ffprobe are
 * converted here and go no further.
 */
class Probe {
	public function __construct(
		private Ffmpeg $ffmpeg,
		private ContainerProbe $container,
	) {
	}

	/**
	 * Without ffprobe, the container's own headers still carry what Frames
	 * rest on; such an answer is marked `fallback`.
	 *
	 * @return array<string, mixed>|null the metadata, or null when neither
	 *                                   could read the file
	 */
	public function read(string $path, int $timeout = 120): ?array {
		$result = $this->ffmpeg->run($this->ffmpeg->ffprobe(), [
			'-v', 'error',
			'-print_format', 'json',
			'-show_format',
			'-show_streams',
			...Ffmpeg::input($path),
		], $timeout);
		// Out of time is no answer, and no reason to read it as if there were no ffmpeg
		if ($result['code'] === 124) {
			throw new \RuntimeException('ffprobe took longer than ' . $timeout . ' seconds', 124);
		}
		if ($result['code'] !== 0) {
			$read = $this->container->read($path);
			return $read === null ? null : $read + ['fallback' => true];
		}
		$probed = json_decode($result['stdout'], true);
		return is_array($probed) ? $probed : null;
	}

	private const MAX_RATE_PART = 2 ** 31 - 1;

	/** Audio has no frame rate of its own, so it counts in milliseconds (ADR 0007) */
	public const AUDIO_FPS = [1000, 1];

	/**
	 * Writes what ffprobe found onto the Version.
	 *
	 * @return array<string, mixed>|null the raw ffprobe answer, or null when it could not read the file
	 */
	public function apply(Version $version, string $path, int $timeout = 120): ?array {
		$probed = $this->read($path, $timeout);
		if ($probed === null) {
			return null;
		}
		$video = $this->stream($probed, 'video');
		$audio = $this->stream($probed, 'audio');
		$version->setHasVideo($video !== null);
		$version->setHasAudio($audio !== null);

		$fps = self::rate($video['avg_frame_rate'] ?? null) ?? self::rate($video['r_frame_rate'] ?? null);
		if ($fps === null && $video === null && $audio !== null) {
			$fps = self::AUDIO_FPS;
		}
		if ($fps !== null) {
			$version->setFpsNum($fps[0]);
			$version->setFpsDen($fps[1]);
		}
		if ($video !== null) {
			$version->setWidth((int)($video['width'] ?? 0));
			$version->setHeight((int)($video['height'] ?? 0));
		}

		$seconds = (float)($probed['format']['duration'] ?? $video['duration'] ?? $audio['duration'] ?? 0);
		$rate = $fps === null ? null : $fps[0] / $fps[1];
		if ($rate !== null && $seconds > 0) {
			$version->setDurationFrames((int)round($seconds * $rate));
		}

		$timecode = $probed['format']['tags']['timecode'] ?? $video['tags']['timecode'] ?? null;
		// A Broadcast WAV knows its place in the session as samples since midnight,
		// an MP3, FLAC or M4A from the delivering tool alike in its tag (ADR 0012).
		// ffprobe names a tag as written, and Vorbis comment keys are case-insensitive
		$tags = array_change_key_case((array)($probed['format']['tags'] ?? []), CASE_LOWER);
		$timeReference = $tags['time_reference'] ?? $tags['deliver_time_reference'] ?? null;
		$sampleRate = (int)($audio['sample_rate'] ?? 0);
		if (is_string($timecode) && $rate !== null) {
			$version->setStartFrame(Timecode::toFrames($timecode, $fps[0], $fps[1]));
			$version->setDropFrame(str_contains($timecode, ';'));
		} elseif (is_string($timeReference) && preg_match('/^\d{1,15}$/', $timeReference) && $sampleRate > 0 && $rate !== null) {
			$version->setStartFrame((int)round((int)$timeReference / $sampleRate * $rate));
		}
		return $probed;
	}

	/**
	 * `24000/1001` stays a fraction; 23.976 would not be exact. ffprobe keeps
	 * either part below 2^31, where Frames can be reckoned with them in whole
	 * numbers; ContainerProbe counts what the file says, so a rate with larger
	 * parts comes down to the nearest one within, as ffprobe does it. That is
	 * less than a millionth of a Frame off over any file.
	 *
	 * @return array{0: int, 1: int}|null
	 */
	public static function rate(?string $value): ?array {
		if ($value === null || !str_contains($value, '/')) {
			return null;
		}
		[$num, $den] = array_map('intval', explode('/', $value, 2));
		if (max($num, $den) > self::MAX_RATE_PART && $den > 0) {
			// The convergents of the continued fraction, up to the last whose parts both fit
			[$before, $rate, $rest] = [[0, 1], [1, 0], [$num, $den]];
			while ($rest[1] > 0) {
				$times = intdiv($rest[0], $rest[1]);
				$next = [$times * $rate[0] + $before[0], $times * $rate[1] + $before[1]];
				if (max($next) > self::MAX_RATE_PART) {
					break;
				}
				[$before, $rate, $rest] = [$rate, $next, [$rest[1], $rest[0] % $rest[1]]];
			}
			[$num, $den] = $rate;
		}
		return $num > 0 && $den > 0 ? [$num, $den] : null;
	}

	/**
	 * The media streams, without cover art: an MP3 with an embedded picture is
	 * still audio only.
	 *
	 * @param array{streams?: list<array<string, mixed>>} $probed
	 * @return list<array<string, mixed>>
	 */
	public function streams(array $probed): array {
		return array_values(array_filter(
			$probed['streams'] ?? [],
			static fn (array $stream) => ($stream['disposition']['attached_pic'] ?? 0) !== 1,
		));
	}

	/** @return array<string, mixed>|null the first stream of a kind */
	private function stream(array $probed, string $kind): ?array {
		foreach ($this->streams($probed) as $stream) {
			if (($stream['codec_type'] ?? '') === $kind) {
				return $stream;
			}
		}
		return null;
	}

	/** A path ffmpeg can open; for storage that is not on local disk, Nextcloud makes a temporary copy */
	public function localPath(File $file): ?string {
		$path = $file->getStorage()->getLocalFile($file->getInternalPath());
		return is_string($path) && $path !== '' ? $path : null;
	}
}
