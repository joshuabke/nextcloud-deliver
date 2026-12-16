<?php

declare(strict_types=1);

namespace OCA\Deliver\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/** A Comment can be internal: only Members see it, never a Reviewer (story 196) */
class Version1026Date20261216000000 extends SimpleMigrationStep {
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		$comments = $schema->getTable('deliver_comments');
		if ($comments->hasColumn('internal')) {
			return null;
		}
		$comments->addColumn('internal', Types::BOOLEAN, ['notnull' => false, 'default' => false]);
		return $schema;
	}
}
