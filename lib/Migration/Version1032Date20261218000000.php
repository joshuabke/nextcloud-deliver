<?php

declare(strict_types=1);

namespace OCA\Deliver\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/** The background of a Project's Review Links: one to three colours, how strongly they tint the page, grain (story 199) */
class Version1032Date20261218000000 extends SimpleMigrationStep {
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		$projects = $schema->getTable('deliver_projects');
		if ($projects->hasColumn('brand_background')) {
			return null;
		}
		// All null for the page's own background: up to three #rrggbb joined by commas, then 0 to 100 each
		$projects->addColumn('brand_background', Types::STRING, ['notnull' => false, 'length' => 23]);
		$projects->addColumn('brand_tint', Types::SMALLINT, ['notnull' => false]);
		$projects->addColumn('brand_grain', Types::SMALLINT, ['notnull' => false]);
		return $schema;
	}
}
