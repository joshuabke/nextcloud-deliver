<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Unit;

use OCA\Deliver\Service\WorkerProcess;
use PHPUnit\Framework\TestCase;

/** Which claims in the queue were made by a worker that runs no more */
class WorkerProcessTest extends TestCase {
	/** @var resource another process of this machine */
	private $process;
	private int $pid;

	protected function setUp(): void {
		$this->process = proc_open(['sleep', '60'], [], $pipes);
		$this->pid = proc_get_status($this->process)['pid'];
	}

	protected function tearDown(): void {
		proc_terminate($this->process, 9);
		proc_close($this->process);
	}

	/** The name of that process, had it been a worker */
	private function claim(): string {
		[$occ, $machine] = explode(':', WorkerProcess::name());
		return "$occ:$machine:{$this->pid}:" . explode(' ', (string)file_get_contents("/proc/{$this->pid}/stat"))[21];
	}

	public function testAWorkerIsGoneOnceItsProcessIs(): void {
		$name = $this->claim();
		self::assertFalse(WorkerProcess::gone($name));
		proc_terminate($this->process, 9);
		while (proc_get_status($this->process)['running']) {
			usleep(10_000);
		}
		self::assertTrue(WorkerProcess::gone($name));
	}

	public function testAnotherProcessUnderItsIdIsNotTheWorker(): void {
		self::assertTrue(WorkerProcess::gone($this->claim() . '0'), 'one that started at another time');
		self::assertTrue(WorkerProcess::gone(WorkerProcess::name()), 'nor is the asking one, as in a container, whose first process is always 1');
	}

	public function testAWorkerElsewhereIsNeverCalledGone(): void {
		[$occ, , $pid, $started] = explode(':', WorkerProcess::name());
		self::assertFalse(WorkerProcess::gone("$occ:0123456789abcdef:$pid:$started"), 'in another container, which counts its processes from 1 too');
		self::assertFalse(WorkerProcess::gone('cron'));
		self::assertFalse(WorkerProcess::gone('request'));
		self::assertFalse(WorkerProcess::gone('browser'));
	}

	public function testAWorkerFromBeforeTheUpdateTo026(): void {
		self::assertFalse(WorkerProcess::gone('occ:' . gethostname() . ":{$this->pid}"), 'it runs');
		self::assertTrue(WorkerProcess::gone('occ:' . gethostname() . ':' . getmypid()));
		self::assertFalse(WorkerProcess::gone('occ:elsewhere:' . getmypid()));
	}

	public function testANewStartLeavesNoStreamAndNoProgramOfTheOldOneBehind(): void {
		$script = tempnam(sys_get_temp_dir(), 'deliver-worker-');
		// As Nextcloud reads a file on SMB through the program smbclient: a stream that closes another, and a program that ends once its pipes are closed.
		// One that does not end must not hold up the worker
		file_put_contents($script, '<?php
			require ' . var_export((new \ReflectionClass(WorkerProcess::class))->getFileName(), true) . ';
			class Outer {
				public $context;
				private $inner;
				public function stream_open() { return true; }
				public function stream_write($data) { $this->inner = fopen("php://memory", "r+"); $GLOBALS["inner"] = $this->inner; return strlen($data); }
				public function stream_close() { fclose($this->inner); }
			}
			if (!file_exists(__FILE__ . ".pid")) {
				file_put_contents(__FILE__ . ".pid", getmypid());
				stream_wrapper_register("outer", Outer::class);
				$outer = fopen("outer://", "w");
				fwrite($outer, "x");
				fflush($outer);
				$ends = proc_open(["cat"], [["pipe", "r"], ["pipe", "w"]], $pipes);
				$stays = proc_open(["sleep", "60"], [], $none);
				OCA\Deliver\Service\WorkerProcess::restart();
			}
			echo json_encode([$argv[1], getmypid() === (int)file_get_contents(__FILE__ . ".pid"), pcntl_waitpid(-1, $status, WNOHANG)]);
		');
		try {
			$started = microtime(true);
			exec(implode(' ', array_map('escapeshellarg', [PHP_BINARY, $script, 'an argument'])) . ' 2>&1', $output);
			self::assertSame('["an argument",true,-1]', implode("\n", $output), 'the same process, with no child that runs or waits to be collected');
			self::assertLessThan(20, microtime(true) - $started);
		} finally {
			array_map('unlink', glob("$script*") ?: []);
		}
	}

	public function testAClaimFitsItsColumn(): void {
		self::assertLessThanOrEqual(64, strlen(WorkerProcess::name()));
	}
}
