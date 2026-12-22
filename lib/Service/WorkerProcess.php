<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

/**
 * The process of `occ deliver:worker`: the name it claims jobs under, whether
 * the one behind such a name still runs, and how it starts itself anew.
 */
final class WorkerProcess {
	private const PREFIX = 'occ:';

	/**
	 * `occ:<machine>:<pid>:<when it started>`. The machine is more than the
	 * hostname, which containers may share while each counts its processes from 1;
	 * the start tells a process from a later one under the same id.
	 */
	public static function name(): string {
		$pid = (int)getmypid();
		return self::PREFIX . self::machine() . ':' . $pid . ':' . self::started($pid);
	}

	/**
	 * Whether the worker that claimed a job under this name runs no more; false
	 * where that cannot be told, as for a worker on another machine. Asked
	 * before the asking process claims anything, so its own id is an earlier one's.
	 */
	public static function gone(string $name): bool {
		$parts = explode(':', substr($name, strlen(self::PREFIX)));
		// Up to 0.25.0 a name was `occ:<hostname>:<pid>`: a worker that runs through the update dies at its next job and leaves one
		$here = count($parts) === 2 ? $parts[0] === gethostname() : $parts[0] === self::machine();
		if (!str_starts_with($name, self::PREFIX) || !$here || !function_exists('posix_kill')) {
			return false;
		}
		$pid = (int)($parts[1] ?? 0);
		// 1 is EPERM: it runs, as another user
		if ($pid === getmypid() || !posix_kill($pid, 0) && posix_get_last_error() !== 1) {
			return true;
		}
		return isset($parts[2]) && $parts[2] !== self::started($pid);
	}

	/** Whether occ, asked in a process of its own, knows the command now: not in maintenance mode, nor before an upgrade that is due */
	public static function canStart(string $command): bool {
		if (!function_exists('proc_open')) {
			return true;
		}
		$nothing = ['file', '/dev/null', 'r+'];
		$occ = proc_open(self::command([$command, '--help', '--no-interaction']), [$nothing, $nothing, $nothing], $pipes);
		return $occ !== false && proc_close($occ) === 0;
	}

	/**
	 * Replaces this process by a new one with the same command line, under the
	 * same process id, so that whatever watches over it notices nothing. Returns
	 * only where that failed. What Nextcloud and Deliver do at the end of a
	 * process has to be done before.
	 */
	public static function restart(): void {
		$command = self::command(array_slice($_SERVER['argv'], 1));
		// A new process inherits every file and connection PHP leaves open, and each restart would add some. Those of
		// PHP's streams are closed here, a cache's persistent ones among them; the script's own, which PHP offers no
		// way to close, by the shell, that knows descriptors up to 9
		foreach (['stream', 'persistent stream'] as $type) {
			foreach (get_resources($type) as $stream) {
				if (!in_array($stream, [STDIN, STDOUT, STDERR], true)) {
					try {
						@fclose($stream);
					} catch (\Throwable) {
						// Closed along with one before it, as those of a file read through smbclient
					}
				}
			}
		}
		self::endChildren();
		$close = implode(' ', array_map(static fn (int $descriptor) => $descriptor . '>&-', range(3, 9)));
		pcntl_exec('/bin/sh', ['-c', "exec $close; exec \"$@\"", 'sh', ...$command]);
	}

	/**
	 * This occ with other arguments, as it was started itself
	 *
	 * @param list<string> $args
	 * @return list<string>
	 */
	private static function command(array $args): array {
		// The options PHP itself was started with, such as `-d apc.enable_cli=1`, are not in argv
		$line = explode("\0", (string)@file_get_contents('/proc/self/cmdline'));
		$options = array_slice($line, 1, max(0, (int)array_search($_SERVER['argv'][0], $line, true) - 1));
		// occ goes to its own folder, so the path it was called by may lead nowhere now
		return [PHP_BINARY, ...$options, get_included_files()[0], ...$args];
	}

	/**
	 * Collects the programs this process started, such as smbclient, which the
	 * new process would not know of: each would stay in the process table as
	 * long as the worker runs. They end once their pipes are closed; one that
	 * does not is killed, and none is waited for without end.
	 */
	private static function endChildren(): void {
		$ended = static function (): bool {
			$until = microtime(true) + 1;
			do {
				$child = pcntl_waitpid(-1, $status, WNOHANG);
				if ($child === 0) {
					usleep(20_000);
				}
			} while ($child > 0 || $child === 0 && microtime(true) < $until);
			return $child !== 0;
		};
		if ($ended()) {
			return;
		}
		foreach (get_resources('process') as $process) {
			if (proc_get_status($process)['running']) {
				proc_terminate($process, 9);
			}
		}
		$ended();
	}

	/** This machine or container: the same after a restart, another for each container, by where its root file system lies */
	private static function machine(): string {
		preg_match_all('~^\S+ \S+ \S+ (\S+) / .*? - (.*)$~m', (string)@file_get_contents('/proc/self/mountinfo'), $roots);
		return substr(hash('sha256', gethostname() . ' ' . end($roots[1]) . ' ' . end($roots[2])), 0, 16);
	}

	/** When a process started, in the kernel's ticks since the machine did; empty where the system does not tell */
	private static function started(int $pid): string {
		$stat = (string)@file_get_contents("/proc/$pid/stat");
		// The name of the program, in parentheses, may hold anything
		return explode(' ', substr($stat, (int)strrpos($stat, ')')))[20] ?? '';
	}
}
