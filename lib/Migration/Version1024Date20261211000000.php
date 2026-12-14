<?php

declare(strict_types=1);

namespace OCA\Deliver\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/** A Version can outlast its file while its Project is deleted (ADR 0015) */
class Version1024Date20261211000000 extends SimpleMigrationStep {
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		$versions = $schema->getTable('deliver_versions');
		if ($versions->hasColumn('file_gone_at')) {
			return null;
		}
		// Null while the file is there, or may come back from the trash
		$versions->addColumn('file_gone_at', Types::BIGINT, ['notnull' => false]);
		return $schema;
	}
}
