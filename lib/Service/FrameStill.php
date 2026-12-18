<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCA\Deliver\Db\Version;
use OCP\Files\File;
use OCP\Files\NotFoundException;
use OCP\Lock\ILockingProvider;
use OCP\Lock\LockedException;

/**
 * The Frame under the playhead as a PNG at the original's full size (story
 * 192, #396): ffmpeg cuts that one Frame out of the file itself, so nobody
 * downloads the whole original for a picture of it. Seconds are derived here
 * from the Version's rate and go no further.
 */
class FrameStill {
	/** ffmpeg's time for one Frame, as someone waits for it */
	public const TIMEOUT = 20;
	/**
	 * How far before the Frame ffmpeg jumps by keyframe; from there it decodes
	 * up to the Frame, as a jump straight to it lands a few Frames late in
	 * MPEG-TS
	 */
	private const LEAD = 2;

	public function __construct(
		private Ffmpeg $ffmpeg,
		private ILockingProvider $locks,
	) {
	}

	/**
	 * Whether the server cuts Frames of this file: ffmpeg is there, the file
	 * is a video it has read, and it lies on local, unencrypted storage, which
	 * ffmpeg reads where it is instead of from a copy of the whole file
	 */
	public function offered(Version $version, ?File $file): bool {
		return $file !== null && $version->getHasVideo() && $version->getFpsNum() && $version->getFpsDen()
			&& str_starts_with($file->getMimeType(), 'video/')
			&& $file->getStorage()->isLocal() && !$file->isEncrypted()
			&& $this->ffmpeg->available();
	}

	/**
	 * Frame N exactly: the first picture from the middle of Frame N - 1 on,
	 * which for a constant rate is the one a browser shows from the start of
	 * Frame N to its end. ffmpeg tells when the picture it took is, and one
	 * from after the middle of Frame N is the wrong one: then it decodes from
	 * the start, and failing that the browser draws the Frame itself. Turned
	 * as the file says, and pixels that are not square stretched as browsers
	 * show them, so it is the picture the player shows at the original's size.
	 *
	 * @param string $who whose Frame this is: one at a time each
	 * @return string a temporary PNG, which the caller deletes
	 * @throws InvalidRequestException a Frame before the first
	 * @throws NotFoundException the server cuts no Frames of this file, or the file has no such Frame
	 * @throws LockedException another of theirs is still being cut
	 * @throws \RuntimeException ffmpeg failed or ran out of time
	 */
	public function cut(Version $version, ?File $file, int $frame, string $who): string {
		if ($frame < 0) {
			throw new InvalidRequestException('Frames count from 0');
		}
		$duration = $version->getDurationFrames();
		if (!$this->offered($version, $file) || ($duration !== null && $frame >= $duration)) {
			throw new NotFoundException('No such Frame here');
		}
		/** @var File $file offered() found it */
		$path = $file->getStorage()->getLocalFile($file->getInternalPath());
		if (!is_string($path) || $path === '') {
			throw new NotFoundException('No such Frame here');
		}
		$num = (int)$version->getFpsNum();
		$den = (int)$version->getFpsDen();
		$at = max(0.0, ($frame - 0.5) * $den / $num);
		$jump = max(0.0, $at - self::LEAD);

		$key = 'deliver-frame-' . md5($who);
		$this->locks->acquireLock($key, ILockingProvider::LOCK_EXCLUSIVE);
		$png = tempnam(sys_get_temp_dir(), 'deliver-frame-') ?: throw new \RuntimeException('No temporary file for the Frame');
		try {
			$deadline = time() + self::TIMEOUT;
			// A jump that lands too late, as one into MPEG-TS or MPEG-PS between keyframes far apart can, decodes from the start instead
			foreach (array_unique([$jump, 0.0]) as $from) {
				$taken = $this->take($path, $from, $at - $from, $png, max(1, $deadline - time()));
				if ($taken !== null && $taken < $at - $from + $den / $num) {
					return $png;
				}
				if ($taken === null && $from <= 0) {
					throw new NotFoundException('The file has no such Frame');
				}
			}
			throw new \RuntimeException("ffmpeg gave no picture of Frame $frame, only a later one");
		} catch (\Throwable $e) {
			@unlink($png);
			throw $e;
		} finally {
			$this->locks->releaseLock($key, ILockingProvider::LOCK_EXCLUSIVE);
		}
	}

	/**
	 * Writes the first picture from `$after` seconds past `$from` on into the PNG
	 *
	 * @return ?float when that picture is, in seconds past `$from`, read back from ffmpeg; null where none came
	 * @throws \RuntimeException ffmpeg failed or ran out of time
	 */
	private function take(string $path, float $from, float $after, string $png, int $timeout): ?float {
		$result = $this->ffmpeg->run($this->ffmpeg->ffmpeg(), [
			// showinfo tells the picture's time at info
			'-v', 'info', '-hide_banner', '-nostats', '-nostdin',
			...($from > 0 ? ['-ss', sprintf('%.6F', $from)] : []),
			...Ffmpeg::input($path),
			'-map', '0:V:0',
			// Browsers show non-square pixels wider, or taller where they are narrow
			'-vf', sprintf("select='gte(t,%.6F)',showinfo,", $after)
				. "scale='if(gt(sar,1),round(iw*sar),iw)':'if(lt(sar,1),round(ih/sar),ih)',setsar=1",
			'-frames:v', '1',
			'-pix_fmt', 'rgb24',
			'-c:v', 'png',
			'-f', 'image2pipe',
			'-y', $png,
		], $timeout);
		if ($result['code'] !== 0) {
			throw new \RuntimeException('ffmpeg could not cut the Frame: ' . ($this->ffmpeg->tail($result['stderr']) ?: 'exit ' . $result['code']));
		}
		clearstatcache(true, $png);
		if ((int)filesize($png) === 0 || preg_match('/pts_time:\s*(-?[0-9.]+)/', $result['stderr'], $match) !== 1) {
			return null;
		}
		return (float)$match[1];
	}

	/** `clip_01-00-00-12.png`: as the browser names it, from the Version's start timecode (src/lib/frameImage.js) */
	public static function fileName(Version $version, int $frame): string {
		$timecode = Timecode::format(($version->getStartFrame() ?? 0) + $frame, (int)$version->getFpsNum(), (int)$version->getFpsDen(), (bool)$version->getDropFrame());
		return preg_replace('/(.)\.[^.]*$/', '$1', (string)$version->getName()) . '_' . str_replace([':', ';'], '-', $timecode) . '.png';
	}
}
