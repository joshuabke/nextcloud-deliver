<?php

declare(strict_types=1);

namespace OCA\Deliver\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\IDBConnection;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/**
 * Members and Reviewers hear of a new Version once its derived media are made
 * (story 201): when they were told, the content its Managers last heard
 * failed, and when a browser's pass was last heard of. Every Version from
 * before was told when it arrived.
 */
class Version1030Date20261216000000 extends SimpleMigrationStep {
	public function __construct(
		private IDBConnection $db,
	) {
	}

	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		$versions = $schema->getTable('deliver_versions');
		if ($versions->hasColumn('told_at')) {
			return null;
		}
		$versions->addColumn('told_at', Types::BIGINT, ['notnull' => false]);
		$versions->addColumn('failure_told', Types::STRING, ['notnull' => false, 'length' => 64]);
		$versions->addColumn('pass_at', Types::BIGINT, ['notnull' => false]);
		return $schema;
	}

	public function postSchemaChange(IOutput $output, Closure $schemaClosure, array $options): void {
		$qb = $this->db->getQueryBuilder();
		$qb->update('deliver_versions')
			->set('told_at', 'created_at')
			->where($qb->expr()->isNull('told_at'))
			->executeStatement();
	}
}
