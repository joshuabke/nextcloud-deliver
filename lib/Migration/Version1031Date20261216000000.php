<?php

declare(strict_types=1);

namespace OCA\Deliver\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/** A deleted Asset is kept as a Deleted Asset for a while before it goes for good (ADR 0025) */
class Version1031Date20261216000000 extends SimpleMigrationStep {
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		$assets = $schema->getTable('deliver_assets');
		if ($assets->hasColumn('deleted_at')) {
			return null;
		}
		// Both null while the Asset is in use
		$assets->addColumn('deleted_at', Types::BIGINT, ['notnull' => false]);
		$assets->addColumn('deleted_by', Types::STRING, ['notnull' => false, 'length' => 64]);
		return $schema;
	}
}
