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

	public function testAClaimFitsItsColumn(): void {
		self::assertLessThanOrEqual(64, strlen(WorkerProcess::name()));
	}
}
