<?php

declare(strict_types=1);

namespace OCA\Deliver\Migration;

use OCA\Deliver\AppInfo\Application;
use OCA\Deliver\Db\VersionMapper;
use OCA\Deliver\Service\FileLock;
use OCP\IAppConfig;
use OCP\IDBConnection;
use OCP\Migration\IOutput;
use OCP\Migration\IRepairStep;

/**
 * Deliver's uninstall step. Nextcloud runs it whenever Deliver is disabled,
 * not only when it is removed (`disableApp()` runs the uninstall steps), so it
 * keeps every row and only lifts what would stand in people's way while
 * Deliver is off: its file locks (ADR 0018), which nothing would release
 * otherwise. The hourly scan sets them again once Deliver is enabled.
 * Deleting Deliver's data is `occ deliver:purge`.
 */
class LiftFileLocks implements IRepairStep {
	public function __construct(
		private VersionMapper $versions,
		private FileLock $locks,
		private IAppConfig $config,
		private IDBConnection $db,
	) {
	}

	public function getName(): string {
		return 'Lift the file locks of Deliver while it is disabled';
	}

	public function run(IOutput $output): void {
		// After `occ deliver:purge` there is nothing left to lift
		if (!$this->locks->available() || !$this->db->tableExists('deliver_versions')) {
			return;
		}
		// So that FileLock::lockExisting() locks the files in review again on the first scan after Deliver is enabled;
		// before the first lock goes, as what is cut off halfway has lifted some for good otherwise
		$this->config->deleteKey(Application::APP_ID, 'files_in_review_locked');
		foreach ($this->versions->findAll() as $version) {
			$this->locks->release($version);
		}
	}
}
