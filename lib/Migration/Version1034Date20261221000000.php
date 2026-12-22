<?php

declare(strict_types=1);

namespace OCA\Deliver\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\DB\Types;
use OCP\IDBConnection;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/**
 * Excerpts (ADR 0026): a Version names the Version it was cut from, its
 * Source, and Resolved becomes a row per Comment and Asset, at the Version it
 * was set on. Every Comment resolved so far is resolved at its own Version;
 * who resolved it and when were never stored. The next step drops the flag.
 */
class Version1034Date20261221000000 extends SimpleMigrationStep {
	public function __construct(
		private IDBConnection $db,
	) {
	}

	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		// Each on its own: MySQL has no schema change in a transaction, so an upgrade stopped here leaves one without the other
		$versions = $schema->getTable('deliver_versions');
		if (!$versions->hasColumn('source_id')) {
			// Null for none
			$versions->addColumn('source_id', Types::BIGINT, ['notnull' => false]);
		}
		if (!$versions->hasIndex('deliver_ver_source_idx')) {
			// The way back from a Source to its Excerpts
			$versions->addIndex(['source_id'], 'deliver_ver_source_idx');
		}
		if ($schema->hasTable('deliver_resolutions')) {
			return $schema;
		}

		$t = $schema->createTable('deliver_resolutions');
		$t->addColumn('id', Types::BIGINT, ['autoincrement' => true, 'notnull' => true]);
		$t->addColumn('comment_id', Types::BIGINT, ['notnull' => true]);
		// Where it was resolved: its Asset is the one it counts on
		$t->addColumn('version_id', Types::BIGINT, ['notnull' => true]);
		// Unknown for those resolved before
		$t->addColumn('user_id', Types::STRING, ['notnull' => false, 'length' => 64]);
		$t->addColumn('resolved_at', Types::BIGINT, ['notnull' => false]);
		$t->setPrimaryKey(['id']);
		$t->addUniqueIndex(['comment_id', 'version_id'], 'deliver_resol_uniq');
		$t->addIndex(['version_id'], 'deliver_resol_version_idx');
		return $schema;
	}

	public function postSchemaChange(IOutput $output, Closure $schemaClosure, array $options): void {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		if (!$schema->getTable('deliver_comments')->hasColumn('resolved')) {
			// Taken over already
			return;
		}
		// One statement, so all of them or none, and only those without one: an upgrade stopped before
		// Nextcloud noted this step runs it again, and a second Resolution would break the unique index
		$this->db->executeStatement(
			'INSERT INTO `*PREFIX*deliver_resolutions` (`comment_id`, `version_id`)'
			. ' SELECT `c`.`id`, `c`.`version_id` FROM `*PREFIX*deliver_comments` `c`'
			. ' LEFT JOIN `*PREFIX*deliver_resolutions` `r` ON `r`.`comment_id` = `c`.`id` AND `r`.`version_id` = `c`.`version_id`'
			. ' WHERE `c`.`resolved` = ? AND `c`.`parent_id` IS NULL AND `r`.`id` IS NULL',
			[true],
			[IQueryBuilder::PARAM_BOOL],
		);
	}
}
