<?php

declare(strict_types=1);

namespace OCA\Deliver\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/** A Reviewer's mails can come hourly or daily, bundled into a Digest (story 200) */
class Version1028Date20261216000000 extends SimpleMigrationStep {
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		$reviewers = $schema->getTable('deliver_reviewers');
		if ($reviewers->hasColumn('mail_every')) {
			return null;
		}
		// hour or day; null: at once
		$reviewers->addColumn('mail_every', Types::STRING, ['notnull' => false, 'length' => 8]);

		$t = $schema->createTable('deliver_digest_items');
		$t->addColumn('id', Types::BIGINT, ['autoincrement' => true, 'notnull' => true]);
		$t->addColumn('reviewer_id', Types::BIGINT, ['notnull' => true]);
		$t->addColumn('version_id', Types::BIGINT, ['notnull' => true]);
		// The Comment or Reply it is about; null for a new Version
		$t->addColumn('comment_id', Types::BIGINT, ['notnull' => false]);
		// reply, comment or version
		$t->addColumn('kind', Types::STRING, ['notnull' => true, 'length' => 16]);
		$t->addColumn('author', Types::STRING, ['notnull' => false, 'length' => 255]);
		$t->addColumn('created_at', Types::BIGINT, ['notnull' => true]);
		$t->setPrimaryKey(['id']);
		$t->addIndex(['reviewer_id'], 'deliver_digest_reviewer_idx');
		return $schema;
	}
}
