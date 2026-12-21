<?php

declare(strict_types=1);

namespace OCA\Deliver\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/** The Comment's resolved flag goes: the step before made a Resolution of each (ADR 0026) */
class Version1035Date20261221000001 extends SimpleMigrationStep {
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		$comments = $schema->getTable('deliver_comments');
		if (!$comments->hasColumn('resolved')) {
			return null;
		}
		$comments->dropColumn('resolved');
		return $schema;
	}
}
