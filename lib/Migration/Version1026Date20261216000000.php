<?php

declare(strict_types=1);

namespace OCA\Deliver\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/** A Comment about the whole Asset has no Frame (#398) */
class Version1026Date20261216000000 extends SimpleMigrationStep {
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		$inFrame = $schema->getTable('deliver_comments')->getColumn('in_frame');
		if (!$inFrame->getNotnull()) {
			return null;
		}
		$inFrame->setNotnull(false);
		return $schema;
	}
}
