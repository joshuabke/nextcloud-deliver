<?php

declare(strict_types=1);

namespace OCA\Deliver\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/** The Poster Frame of a video Version: which Frame it is, and when it was set, which its URL carries so browsers load a new one at once (#391) */
class Version1033Date20261219000000 extends SimpleMigrationStep {
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		$versions = $schema->getTable('deliver_versions');
		if ($versions->hasColumn('poster_frame')) {
			return null;
		}
		// Both null for none
		$versions->addColumn('poster_frame', Types::BIGINT, ['notnull' => false]);
		$versions->addColumn('poster_at', Types::BIGINT, ['notnull' => false]);
		return $schema;
	}
}
