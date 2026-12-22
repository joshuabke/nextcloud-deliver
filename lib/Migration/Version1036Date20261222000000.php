<?php

declare(strict_types=1);

namespace OCA\Deliver\Migration;

use Closure;
use OCA\Deliver\BackgroundJob\KeepLinkMakersSharing;
use OCA\Deliver\Service\FileHome;
use OCP\BackgroundJob\IJobList;
use OCP\DB\ISchemaWrapper;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\DB\Types;
use OCP\IDBConnection;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/**
 * A Folder Project's owner is its folder's (ADR 0016), which the column noted
 * as whoever made it so far; '' where the folder has none, or is in a trash or
 * gone, which tells nobody whose it was. Back from the trash it is its owner's
 * as ever. From now on a Project notes where its folder was moved from by or
 * to somebody who may not have it, and whom a Member with Manage gave it to. Whoever made a Review Link in one without
 * an owner keeps Share, from a job. May run again after an update that was interrupted.
 */
class Version1036Date20261222000000 extends SimpleMigrationStep {
	public function __construct(
		private IDBConnection $db,
		private FileHome $home,
		private IJobList $jobList,
	) {
	}

	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		$projects = $schema->getTable('deliver_projects');
		if (!$projects->hasColumn('taken_from')) {
			$projects->addColumn('taken_from', Types::BIGINT, ['notnull' => false]);
		}
		if (!$projects->hasColumn('given_to')) {
			$projects->addColumn('given_to', Types::STRING, ['notnull' => false, 'length' => 64]);
		}
		return $schema;
	}

	public function postSchemaChange(IOutput $output, Closure $schemaClosure, array $options): void {
		$select = $this->db->getQueryBuilder();
		$folders = $select->select('id', 'folder_id')->from('deliver_projects')->where($select->expr()->isNotNull('folder_id'))->executeQuery()->fetchAll();
		foreach ($folders as $row) {
			$id = (int)$row['id'];
			// What the column says now is no hint: whoever made the Project may have lost the folder long ago. Whose files it is among owned it before as well
			$owner = $this->home->ownerOf((int)$row['folder_id']) ?? '';
			$qb = $this->db->getQueryBuilder();
			$qb->update('deliver_projects')->set('owner_uid', $qb->createNamedParameter($owner))
				->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)))->executeStatement();
			if ($owner !== '') {
				continue;
			}
			$qb = $this->db->getQueryBuilder();
			$makers = $qb->selectDistinct('owner_uid')->from('deliver_review_links')
				->where($qb->expr()->eq('project_id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)))->executeQuery()->fetchAll();
			foreach ($makers as $maker) {
				$this->jobList->add(KeepLinkMakersSharing::class, ['project' => $id, 'uid' => (string)$maker['owner_uid']]);
			}
		}
	}
}
