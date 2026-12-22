<?php

declare(strict_types=1);

namespace OCA\Deliver\Migration;

use Closure;
use OCA\Deliver\BackgroundJob\FindOutdatedProxies;
use OCP\BackgroundJob\IJobList;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/**
 * Proxies and Scrub Proxies browsers made so far may show the next picture on
 * a Frame. Which Versions have one is found once, in the background, and noted
 * on them; a Project notes when its Managers leave them as they are.
 */
class Version1037Date20261222000000 extends SimpleMigrationStep {
	public function __construct(
		private IJobList $jobs,
	) {
	}

	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		$versions = $schema->getTable('deliver_versions');
		foreach (['proxy_outdated', 'scrub_outdated'] as $column) {
			if (!$versions->hasColumn($column)) {
				$versions->addColumn($column, Types::BOOLEAN, ['notnull' => false]);
			}
		}
		$projects = $schema->getTable('deliver_projects');
		if (!$projects->hasColumn('keep_outdated')) {
			$projects->addColumn('keep_outdated', Types::BOOLEAN, ['notnull' => false]);
		}
		return $schema;
	}

	public function postSchemaChange(IOutput $output, Closure $schemaClosure, array $options): void {
		$this->jobs->add(FindOutdatedProxies::class, ['after' => 0, 'round' => 1]);
	}
}
