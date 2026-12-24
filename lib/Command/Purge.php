<?php

declare(strict_types=1);

namespace OCA\Deliver\Command;

use OCA\Deliver\AppInfo\Application;
use OCA\Deliver\BackgroundJob\AskBrowserPass;
use OCA\Deliver\BackgroundJob\FindOutdatedProxies;
use OCA\Deliver\BackgroundJob\KeepLinkMakersSharing;
use OCA\Deliver\BackgroundJob\ProcessDerivedMedia;
use OCA\Deliver\BackgroundJob\RemindDueDates;
use OCA\Deliver\BackgroundJob\ScanProjects;
use OCA\Deliver\BackgroundJob\SendDigests;
use OCA\Deliver\Db\Tables;
use OCA\Deliver\Db\Version;
use OCA\Deliver\Db\VersionMapper;
use OCA\Deliver\Service\FileHome;
use OCA\Deliver\Service\FileLock;
use OCP\App\IAppManager;
use OCP\BackgroundJob\IJobList;
use OCP\Files\AppData\IAppDataFactory;
use OCP\Files\IRootFolder;
use OCP\Files\NotFoundException;
use OCP\IAppConfig;
use OCP\IConfig;
use OCP\IDBConnection;
use OCP\Notification\IManager as INotificationManager;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Formatter\OutputFormatter;
use Symfony\Component\Console\Helper\QuestionHelper;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Input\InputOption;
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\Console\Question\ConfirmationQuestion;

/**
 * Takes everything Deliver keeps out of the instance and disables it, before
 * `occ app:remove deliver`. Nextcloud has no step that runs only on removal:
 * an app's uninstall steps run on every disable, where deleting data would
 * lose it to a mere switch-off. So this is a command an admin runs on purpose.
 * The files in review stay as they are; only Deliver's locks on them go.
 */
class Purge extends Command {
	/** Every class in lib/BackgroundJob, with those only code adds (tests/Unit/PurgeJobsTest.php) */
	private const JOBS = [
		AskBrowserPass::class,
		FindOutdatedProxies::class,
		KeepLinkMakersSharing::class,
		ProcessDerivedMedia::class,
		RemindDueDates::class,
		ScanProjects::class,
		SendDigests::class,
	];

	/** Seconds the web server may go on taking Deliver for enabled: Nextcloud keeps the app config in its local cache for 3 */
	private const WEB_SERVER_LAG = 4;

	public function __construct(
		private VersionMapper $versions,
		private FileLock $locks,
		private FileHome $home,
		private IAppDataFactory $appDataFactory,
		private IRootFolder $root,
		private IJobList $jobList,
		private INotificationManager $notifications,
		private IConfig $config,
		private IAppConfig $appConfig,
		private IAppManager $appManager,
		private IDBConnection $db,
	) {
		parent::__construct();
	}

	protected function configure(): void {
		$this->setName('deliver:purge')
			->setDescription('Delete everything Deliver keeps (Projects, Comments, Review Links, Reviewers, derived media, file locks, jobs, settings) and disable it; the files stay')
			->addOption('yes', 'y', InputOption::VALUE_NONE, 'Purge without asking');
	}

	protected function execute(InputInterface $input, OutputInterface $output): int {
		if (!$input->getOption('yes')) {
			if (!$input->isInteractive()) {
				$output->writeln('<error>Nothing deleted: pass --yes to purge without a question</error>');
				return self::FAILURE;
			}
			/** @var QuestionHelper $helper */
			$helper = $this->getHelper('question');
			$question = new ConfirmationQuestion('Delete every Project, Comment, Review Link, Reviewer and derived medium of Deliver for good? The files stay. [y/N] ', false);
			if (!$helper->ask($input, $output, $question)) {
				$output->writeln('Nothing deleted');
				return self::FAILURE;
			}
		}

		try {
			$this->purge($output);
		} catch (\Throwable $e) {
			// Disabled, Deliver has no commands, this one included
			$output->writeln('<error>The purge stopped halfway, with Deliver disabled. To finish it, run `occ app:enable deliver` and `occ deliver:purge` again.</error>');
			throw $e;
		}
		return self::SUCCESS;
	}

	private function purge(OutputInterface $output): void {
		$locked = $this->locked();
		// Disabled first, and only then its data goes: the web server hears of it once its copy
		// of the app config has run out, and until then a request could still write or read
		$this->appManager->disableApp(Application::APP_ID);
		$output->writeln('Disabled Deliver, waiting ' . self::WEB_SERVER_LAG . ' seconds for the web server to follow');
		sleep(self::WEB_SERVER_LAG);

		// The locks live in files_lock, not in Deliver's tables, and stay unless lifted. Disabling
		// lifted them, but a Comment made while waiting has locked its file again
		foreach ($this->allVersions() as $version) {
			if ($this->locks->release($version, ask: false)) {
				$locked[$version->getFileId()] = (string)$version->getName();
			}
		}
		$left = $this->locked();
		$output->writeln('Lifted ' . count(array_diff_key($locked, $left)) . ' file lock(s)');
		if ($left !== []) {
			$output->writeln('<comment>Deliver could not reach ' . count($left) . ' file(s) to lift its lock, as on a storage that does not answer. Nobody can overwrite, rename or delete them until you do; keep this list, as nothing else names them. Once a file is back, run its command with a user who has it in Files:</comment>');
			foreach ($left as $fileId => $name) {
				// The name on a line of its own and without control characters: it is whatever its storage calls it, and the command is there to be copied
				$output->writeln('  ' . OutputFormatter::escape(preg_replace('/[\p{C}\x{2028}\x{2029}]/u', '?', $name) ?? '?'));
				$output->writeln(OutputFormatter::escape("    occ files:lock --unlock $fileId <user>"));
			}
		}
		$lockApp = $this->locks->available();
		if (!$lockApp) {
			$output->writeln('<comment>Nextcloud\'s app files_lock is off: locks Deliver set while it was on are still there and hold again once it is back on</comment>');
		}

		// The whole folder of app data, appdata_<instance>/deliver/, with every Version's folder in it
		$folders = count($this->appDataFactory->get(Application::APP_ID)->getDirectoryListing());
		try {
			$this->root->get($this->root->getAppDataDirectoryName() . '/' . Application::APP_ID)->delete();
		} catch (NotFoundException) {
			// Nothing was ever stored
		}
		$output->writeln("Deleted $folders folder(s) of derived media, Captions, attachments and Branding");

		foreach (self::JOBS as $job) {
			$this->jobList->remove($job);
		}
		$notification = $this->notifications->createNotification();
		$notification->setApp(Application::APP_ID);
		$this->notifications->markProcessed($notification);
		$this->config->deleteAppFromAllUsers(Application::APP_ID);
		$output->writeln('Removed background jobs, notifications and personal settings');

		$dropped = 0;
		foreach (Tables::ALL as $table) {
			if ($this->db->tableExists($table)) {
				$this->db->dropTable($table);
				$dropped++;
			}
		}
		// So that enabling Deliver again creates its tables afresh
		$qb = $this->db->getQueryBuilder();
		$qb->delete('migrations')
			->where($qb->expr()->eq('app', $qb->createNamedParameter(Application::APP_ID)))
			->executeStatement();
		$this->appConfig->deleteApp(Application::APP_ID);
		$output->writeln("Dropped $dropped table(s) with their migrations, and Deliver's settings");

		$kept = $left === [] && $lockApp ? 'nothing' : 'nothing but the file locks named above';
		$output->writeln("<info>Deliver is disabled and keeps $kept. `occ app:remove deliver` deletes its code, `occ app:enable deliver` starts it afresh.</info>");
	}

	/** @return Version[] every Version; none once an earlier purge that stopped has dropped them */
	private function allVersions(): array {
		return $this->db->tableExists('deliver_versions') ? $this->versions->findAll() : [];
	}

	/** @return array<int, string> the names of the files Deliver holds its lock on, by file id, without those deleted for good */
	private function locked(): array {
		$names = [];
		foreach ($this->allVersions() as $version) {
			$fileId = $version->getFileId();
			if ($this->locks->heldByDeliver($fileId) && $this->home->exists($fileId)) {
				$names[$fileId] = (string)$version->getName();
			}
		}
		return $names;
	}
}
