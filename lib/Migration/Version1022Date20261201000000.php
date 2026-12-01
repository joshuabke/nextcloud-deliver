<?php

declare(strict_types=1);

namespace OCA\Deliver\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/**
 * The modification time and size ("mtime:size") of the file whose Proxy the
 * Managers were told a browser has to make (ADR 0019), so that reading the
 * same content again tells them nothing new (#205).
 */
class Version1022Date20261201000000 extends SimpleMigrationStep {
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		$versions = $schema->getTable('deliver_versions');
		if ($versions->hasColumn('browser_pass_told')) {
			return null;
		}
		$versions->addColumn('browser_pass_told', Types::STRING, ['notnull' => false, 'length' => 64]);
		return $schema;
	}
}
