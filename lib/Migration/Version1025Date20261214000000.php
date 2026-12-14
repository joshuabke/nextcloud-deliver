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
		if ($projects->hasColumn('archived_at')) {
			return null;
		}
		// Both null while the Project is in use
		$projects->addColumn('archived_at', Types::BIGINT, ['notnull' => false]);
		$projects->addColumn('archived_by', Types::STRING, ['notnull' => false, 'length' => 64]);
		return $schema;
	}
}
