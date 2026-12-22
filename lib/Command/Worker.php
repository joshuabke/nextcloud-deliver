<?php

declare(strict_types=1);

namespace OCA\Deliver\Command;

use OCA\Deliver\AppInfo\Application;
use OCA\Deliver\Service\JobRunner;
use OCA\Deliver\Service\WorkerProcess;
use OCP\IAppConfig;
use OCP\IDBConnection;
use OCP\ITempManager;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Input\InputOption;
use Symfony\Component\Console\Output\OutputInterface;

/**
 * Works through the derived-media queue without waiting for cron. Nextcloud
 * expects a process to end after minutes: it keeps folders, copies of files
 * from other storage and more until then. So a worker that keeps running
 * starts itself anew after each job.
 */
class Worker extends Command {
	public function __construct(
		private JobRunner $runner,
		private IAppConfig $config,
		private ITempManager $temporary,
		private IDBConnection $db,
	) {
		parent::__construct();
	}

	protected function configure(): void {
		$this->setName('deliver:worker')
			->setDescription('Generate Proxies, Thumbnail Strips and Waveforms as they are queued')
			->addOption('once', null, InputOption::VALUE_NONE, 'Stop when the queue is empty')
			->addOption('sleep', null, InputOption::VALUE_REQUIRED, 'Seconds to wait when the queue is empty', '5');
	}

	protected function execute(InputInterface $input, OutputInterface $output): int {
		$name = WorkerProcess::name();
		$once = (bool)$input->getOption('once');
		$sleep = max(1, (int)$input->getOption('sleep'));
		$version = $this->version();
		$system = $this->systemConfig();
		$this->runner->releaseDead();
		while (true) {
			// Maintenance mode is a line in config.php: no job starts then, and the code may be another afterwards
			if ($this->systemConfig() !== $system) {
				if (function_exists('pcntl_exec')) {
					return $this->restart($output, $sleep);
				}
				$this->await($output, $sleep);
				$system = $this->systemConfig();
			}
			// The settings as they are now, not as they were when the worker started
			$this->config->clearCache();
			// The code of before an update may not know the tables of after it
			if ($this->version() !== $version) {
				$output->writeln('<info>Deliver was updated, starting anew</info>', OutputInterface::VERBOSITY_VERBOSE);
				return $this->restart($output, $sleep);
			}
			// A run that stops when the queue is empty takes nothing that comes later
			if (!$once) {
				$this->runner->beat($sleep);
			}
			if ($this->runner->runNext($name)) {
				$output->writeln('<info>ran a job</info>', OutputInterface::VERBOSITY_VERBOSE);
				if (!$once && function_exists('pcntl_exec')) {
					return $this->restart($output, $sleep);
				}
			} elseif ($once) {
				return self::SUCCESS;
			} else {
				sleep($sleep);
			}
		}
	}

	private function version(): string {
		return $this->config->getValueString(Application::APP_ID, 'installed_version');
	}

	/** Nextcloud's own settings as they are on disk now: a process reads them once, when it starts */
	private function systemConfig(): string {
		return implode(' ', array_map('md5_file', glob(\OC::$configDir . '*config.php') ?: []));
	}

	/**
	 * Waits until occ knows this command: in maintenance mode, and while an
	 * upgrade is due, a new process would end at once, and systemd gives up
	 * on a unit that does so a few times in a row
	 */
	private function await(OutputInterface $output, int $sleep): void {
		// The database may be restarted or restored meanwhile
		$this->db->close();
		$waits = false;
		while (true) {
			$system = $this->systemConfig();
			$can = WorkerProcess::canStart((string)$this->getName());
			// The answer takes half a second, in which maintenance mode may have begun
			if ($can && $this->systemConfig() === $system) {
				return;
			}
			if (!$can) {
				if (!$waits) {
					$output->writeln('<comment>Nextcloud is in maintenance mode or waits for an upgrade, the worker goes on afterwards</comment>');
				}
				$waits = true;
				sleep($sleep);
			}
		}
	}

	/** @return int the exit code where the worker could not start anew: whatever watches over it has to */
	private function restart(OutputInterface $output, int $sleep): int {
		if (function_exists('pcntl_exec')) {
			$this->temporary->clean();
		}
		$this->await($output, $sleep);
		if (function_exists('pcntl_exec')) {
			WorkerProcess::restart();
		}
		$output->writeln('<error>The worker could not start itself anew</error>');
		return self::FAILURE;
	}
}
