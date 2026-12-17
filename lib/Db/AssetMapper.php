<?php

declare(strict_types=1);

namespace OCA\Deliver\Db;

use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

/** @template-extends Mapper<Asset> */
class AssetMapper extends Mapper {
	public function __construct(IDBConnection $db) {
		parent::__construct($db, 'deliver_assets', Asset::class);
	}

	public function countByProject(int $projectId): int {
		$qb = $this->db->getQueryBuilder();
		$qb->select($qb->func()->count('*'))->from($this->getTableName())
			->where($qb->expr()->eq('project_id', $qb->createNamedParameter($projectId)))
			->andWhere($qb->expr()->isNull('deleted_at'));
		$result = $qb->executeQuery();
		$count = (int)$result->fetchOne();
		$result->closeCursor();
		return $count;
	}

	/**
	 * @param bool $withDeleted its Deleted Assets too (ADR 0025), which nothing else sees
	 * @return Asset[]
	 */
	public function findByProject(int $projectId, bool $withDeleted = false): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName())
			->where($qb->expr()->eq('project_id', $qb->createNamedParameter($projectId)));
		if (!$withDeleted) {
			$qb->andWhere($qb->expr()->isNull('deleted_at'));
		}
		return $this->findEntities($qb);
	}

	/** @return Asset[] the Deleted Assets of every Project and of No Project, the longest deleted first (ADR 0025) */
	public function findDeleted(): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName())
			->where($qb->expr()->isNotNull('deleted_at'))
			->orderBy('deleted_at');
		return $this->findEntities($qb);
	}

	/** Whether the Asset is a Deleted Asset; one deleted for good is none */
	public function isDeleted(int $id): bool {
		$qb = $this->db->getQueryBuilder();
		$qb->select('id')->from($this->getTableName())
			->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)))
			->andWhere($qb->expr()->isNotNull('deleted_at'));
		$result = $qb->executeQuery();
		$found = $result->fetchOne() !== false;
		$result->closeCursor();
		return $found;
	}

	/**
	 * Assets whose name holds the text, the newest first: the name a Member
	 * gave, else the file name of any of their Versions. Not Deleted Assets nor
	 * those of Deleted Projects (ADR 0015, 0025); who may see them is the
	 * caller's to decide.
	 *
	 * @return list<Asset>
	 */
	public function search(string $text, int $limit, int $offset): array {
		$qb = $this->db->getQueryBuilder();
		$like = $qb->createNamedParameter('%' . $this->db->escapeLikeParameter($text) . '%');
		$qb->selectDistinct('a.*')->from($this->getTableName(), 'a')
			->innerJoin('a', 'deliver_versions', 'v', $qb->expr()->eq('v.asset_id', 'a.id'))
			->leftJoin('a', 'deliver_projects', 'p', $qb->expr()->eq('p.id', 'a.project_id'))
			->where($qb->expr()->isNull('p.deleted_at'))
			->andWhere($qb->expr()->isNull('a.deleted_at'))
			->andWhere($qb->expr()->orX(
				$qb->expr()->iLike('a.name_override', $like),
				$qb->expr()->andX($qb->expr()->isNull('a.name_override'), $qb->expr()->iLike('v.name', $like)),
			))
			->orderBy('a.id', 'DESC')
			->setFirstResult($offset)
			->setMaxResults($limit);
		return $this->findEntities($qb);
	}

	/** @return Asset[] the Assets of No Project a Member enabled (ADR 0009), but Deleted Assets */
	public function findUnassigned(string $uid): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName())
			->where($qb->expr()->isNull('project_id'))
			->andWhere($qb->expr()->eq('enabled_by', $qb->createNamedParameter($uid)))
			->andWhere($qb->expr()->isNull('deleted_at'));
		return $this->findEntities($qb);
	}

	/**
	 * @param list<string> $days YYYY-MM-DD
	 * @return list<Asset> the Assets due on one of the days, but Deleted Assets and those of a Deleted or Archived Project (ADR 0015, 0024, 0025)
	 */
	public function findDueOn(array $days): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('a.*')->from($this->getTableName(), 'a')
			->leftJoin('a', 'deliver_projects', 'p', $qb->expr()->eq('p.id', 'a.project_id'))
			->where($qb->expr()->in('a.due_date', $qb->createNamedParameter($days, IQueryBuilder::PARAM_STR_ARRAY)))
			->andWhere($qb->expr()->isNull('p.deleted_at'))
			->andWhere($qb->expr()->isNull('p.archived_at'))
			->andWhere($qb->expr()->isNull('a.deleted_at'));
		return $this->findEntities($qb);
	}
}
