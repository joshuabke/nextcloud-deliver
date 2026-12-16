<?php

declare(strict_types=1);

namespace OCA\Deliver\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/** A Project's branding of its Review Links: accent colour, light or dark, logo (story 199) */
class Version1027Date20261216000000 extends SimpleMigrationStep {
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		$projects = $schema->getTable('deliver_projects');
		if ($projects->hasColumn('brand_accent')) {
			return null;
		}
		// All null for a Project without branding: Nextcloud's colour, dark, no logo
		$projects->addColumn('brand_accent', Types::STRING, ['notnull' => false, 'length' => 7]);
		$projects->addColumn('brand_theme', Types::STRING, ['notnull' => false, 'length' => 8]);
		// When the logo in app data was handed in, which also names its URL's version
		$projects->addColumn('brand_logo_at', Types::BIGINT, ['notnull' => false]);
		return $schema;
	}
}
