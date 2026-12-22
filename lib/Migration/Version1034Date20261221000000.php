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
		if ($schema->hasTable('deliver_resolutions')) {
			return null;
		}
		$versions = $schema->getTable('deliver_versions');
		// Null for none; the way back from a Source to its Excerpts goes through the index
		$versions->addColumn('source_id', Types::BIGINT, ['notnull' => false]);
		$versions->addIndex(['source_id'], 'deliver_ver_source_idx');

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
		$select = $this->db->getQueryBuilder();
		$select->select('id', 'version_id')->from('deliver_comments')
			->where($select->expr()->eq('resolved', $select->createNamedParameter(true, IQueryBuilder::PARAM_BOOL)))
			->andWhere($select->expr()->isNull('parent_id'));
		$result = $select->executeQuery();
		$insert = $this->db->getQueryBuilder();
		$insert->insert('deliver_resolutions')->values([
			'comment_id' => $insert->createParameter('comment'),
			'version_id' => $insert->createParameter('version'),
		]);
		while (($row = $result->fetch()) !== false) {
			$insert->setParameter('comment', (int)$row['id'], IQueryBuilder::PARAM_INT);
			$insert->setParameter('version', (int)$row['version_id'], IQueryBuilder::PARAM_INT);
			$insert->executeStatement();
		}
		$result->closeCursor();
	}
}
