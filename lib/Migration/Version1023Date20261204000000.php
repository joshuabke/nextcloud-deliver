<?php

declare(strict_types=1);

namespace OCA\Deliver\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/**
 * The modification time the file had on the computer it was uploaded from
 * through Deliver, so that a local copy of the original is recognised by it
 * while Files shows the upload time (#357).
 */
class Version1023Date20261204000000 extends SimpleMigrationStep {
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		$versions = $schema->getTable('deliver_versions');
		if ($versions->hasColumn('local_modified')) {
			return null;
		}
		$versions->addColumn('local_modified', Types::BIGINT, ['notnull' => false]);
		return $schema;
	}
}
