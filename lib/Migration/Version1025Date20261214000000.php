<?php

declare(strict_types=1);

namespace OCA\Deliver\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/** A Project can be archived (ADR 0024) */
class Version1025Date20261214000000 extends SimpleMigrationStep {
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		$projects = $schema->getTable('deliver_projects');
		// All null while the Project is in use; a test instance may have the first two from before
		if (!$projects->hasColumn('archived_at')) {
			$projects->addColumn('archived_at', Types::BIGINT, ['notnull' => false]);
			$projects->addColumn('archived_by', Types::STRING, ['notnull' => false, 'length' => 64]);
		}
		if ($projects->hasColumn('archived_keepers')) {
			return null;
		}
		// JSON list of user ids
		$projects->addColumn('archived_keepers', Types::TEXT, ['notnull' => false]);
		return $schema;
	}
}
