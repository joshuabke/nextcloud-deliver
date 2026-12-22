<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCA\Deliver\AppInfo\Application;
use OCP\IAppConfig;
use Psr\Log\LoggerInterface;

/**
 * Runs ffmpeg and ffprobe. The paths come from the admin settings, else PATH.
 * ffmpeg is optional (ADR 0003): a missing binary is a failed run, not an exception.
 */
class Ffmpeg {
	/**
	 * The demuxers of the video and audio formats Deliver takes, by ffmpeg's
	 * names. Playlists and other formats that refer to further files or URLs
	 * are not among them, so a file never makes ffmpeg read anything but itself.
	 */
	private const FORMATS = 'mov,matroska,avi,mxf,mpegts,mpeg,mpegvideo,flv,asf,ogg,wav,w64,mp3,flac,aac,aiff,caf,dv,gxf,m4v,h264,hevc,mjpeg,'
		. 'wv,ape,amr,ac3,eac3,dts,truehd,au,nut,ivf,yuv4mpegpipe,obu,vc1,rm,dsf,iff,tta,tak,mpc,mpc8,xwma';

	/**
	 * A file from Files as ffmpeg's or ffprobe's input: a local file in one of
	 * the formats Deliver takes, and nothing it might point to
	 *
	 * @return list<string>
	 */
	public static function input(string $path): array {
		return ['-protocol_whitelist', 'file', '-format_whitelist', self::FORMATS, '-i', $path];
	}

	public function __construct(
		private IAppConfig $config,
		private LoggerInterface $logger,
	) {
	}

	/** The configured path, or whatever `ffmpeg` is on PATH */
	public function ffmpeg(): string {
		return $this->config->getValueString(Application::APP_ID, 'ffmpeg_path') ?: 'ffmpeg';
	}

	/** The configured path, or whatever `ffprobe` is on PATH */
	public function ffprobe(): string {
		return $this->config->getValueString(Application::APP_ID, 'ffprobe_path') ?: 'ffprobe';
	}

	/** The first line of `ffmpeg -version` as last probed, empty when it did not run */
	private const VERSION = 'ffmpeg_version';

	/** Whether ffmpeg ran when last probed, without starting it: asked on every page and poll (#56) */
	public function available(): bool {
		if (!$this->config->hasKey(Application::APP_ID, self::VERSION)) {
			return $this->probe() !== null;
		}
		return $this->config->getValueString(Application::APP_ID, self::VERSION) !== '';
	}

	/**
	 * Runs `ffmpeg -version` and keeps the answer for available(): on the
	 * admin page and before a browser would decode a Waveform for want of
	 * ffmpeg, both in the web server, whose PATH the answer is about
	 */
	public function probe(): ?string {
		$version = $this->version($this->ffmpeg());
		$this->config->setValueString(Application::APP_ID, self::VERSION, $version ?? '');
		return $version;
	}

	/** @return ?string the first line of `-version`, or null when the binary is not there */
	public function version(string $binary): ?string {
		$result = $this->run($binary, ['-version'], 10);
		if ($result['code'] !== 0) {
			return null;
		}
		return strtok($result['stdout'], "\n") ?: null;
	}

	/**
	 * @param list<string> $args
	 * @param ?callable(string): (bool|void) $onStdout gets stdout as it arrives, for progress or PCM, which then is not kept; false stops ffmpeg, as a success
	 * @return array{code: int, stdout: string, stderr: string} stdout only without $onStdout
	 */
	public function run(string $binary, array $args, int $timeout = 3600, ?callable $onStdout = null): array {
		$descriptors = [1 => ['pipe', 'w'], 2 => ['pipe', 'w']];
		// Shared hosting may forbid it, and a forbidden function is an undefined one: then there is no ffmpeg
		$process = function_exists('proc_open') ? @proc_open([$binary, ...$args], $descriptors, $pipes) : false;
		if (!is_resource($process)) {
			return ['code' => 127, 'stdout' => '', 'stderr' => "$binary not found"];
		}
		stream_set_blocking($pipes[1], false);
		stream_set_blocking($pipes[2], false);

		$stdout = '';
		$stderr = '';
		$deadline = time() + $timeout;
		$code = null;
		$enough = false;
		$take = function () use ($pipes, $onStdout, &$stdout, &$enough): void {
			$chunk = (string)stream_get_contents($pipes[1]);
			if ($onStdout === null) {
				$stdout .= $chunk;
			} elseif ($chunk !== '' && !$enough) {
				$enough = $onStdout($chunk) === false;
			}
		};
		while ($code === null) {
			$take();
			$stderr .= stream_get_contents($pipes[2]);
			$status = proc_get_status($process);
			if ($enough && $status['running']) {
				// Stopped, not left waiting on a full pipe until the timeout
				proc_terminate($process, 9);
				$code = 0;
			} elseif (!$status['running']) {
				// Before PHP 8.3 only this first status after the exit knows the code
				$code = $status['exitcode'];
			} elseif (time() > $deadline) {
				proc_terminate($process, 9);
				$stderr .= "\ntimed out after {$timeout}s";
				$code = 124;
			} else {
				// Wakes as soon as there is output, so PCM streams at the speed ffmpeg makes it
				$read = [$pipes[1], $pipes[2]];
				$none = null;
				@stream_select($read, $none, $none, 0, 200000);
			}
		}
		$take();
		$stderr .= stream_get_contents($pipes[2]);
		fclose($pipes[1]);
		fclose($pipes[2]);
		proc_close($process);

		if ($code !== 0) {
			$this->logger->debug('Deliver: ' . $binary . ' exited with ' . $code, ['stderr' => $this->tail($stderr)]);
		}
		return ['code' => $code, 'stdout' => $stdout, 'stderr' => $stderr];
	}

	/** The end of stderr, where ffmpeg puts the actual error */
	public function tail(string $stderr, int $bytes = 2000): string {
		return trim(mb_substr($stderr, -$bytes));
	}
}
