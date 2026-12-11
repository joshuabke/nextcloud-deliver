<?php

declare(strict_types=1);

namespace OCA\Deliver\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/** A Project can be archived, and its Versions then outlast their files (ADR 0024) */
class Version1024Date20261211000000 extends SimpleMigrationStep {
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
		// Null while the file is there, or may come back from the trash
		$schema->getTable('deliver_versions')->addColumn('file_gone_at', Types::BIGINT, ['notnull' => false]);
		return $schema;
	}
}
