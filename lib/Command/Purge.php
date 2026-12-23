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
use OCA\Deliver\Db\VersionMapper;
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

		// Disabled first, and only then its data goes: the web server hears of it once its copy
		// of the app config has run out, and until then a request could still write or read
		$this->appManager->disableApp(Application::APP_ID);
		$output->writeln('Disabled Deliver, waiting ' . self::WEB_SERVER_LAG . ' seconds for the web server to follow');
		sleep(self::WEB_SERVER_LAG);

		// The locks live in files_lock, not in Deliver's tables, and stay unless lifted
		$versions = $this->db->tableExists('deliver_versions') ? $this->versions->findAll() : [];
		foreach ($versions as $version) {
			$this->locks->release($version);
		}
		$output->writeln('Lifted the locks of ' . count($versions) . ' Version(s)');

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

		$output->writeln('<info>Deliver is disabled and keeps nothing. `occ app:remove deliver` deletes its code, `occ app:enable deliver` starts it afresh.</info>');
		return self::SUCCESS;
	}
}
