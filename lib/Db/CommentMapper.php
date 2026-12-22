<?php

declare(strict_types=1);

namespace OCA\Deliver\Db;

use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\EventDispatcher\IEventDispatcher;
use OCP\IDBConnection;

/** @template-extends ReviewDataMapper<Comment> */
class CommentMapper extends ReviewDataMapper {
	public function __construct(IDBConnection $db, IEventDispatcher $events) {
		parent::__construct($db, 'deliver_comments', Comment::class, $events);
	}

	/**
	 * In Frame order, like the marker strip, those about the whole Asset
	 * first. Replies share their parent's anchor, so they sort next to it,
	 * in the order they were written.
	 *
	 * @return Comment[]
	 */
	public function findByVersion(int $versionId): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName())
			->where($qb->expr()->eq('version_id', $qb->createNamedParameter($versionId)));
		return $this->findEntities($this->inFrameOrder($qb));
	}

	/**
	 * @param list<int> $versionIds
	 * @return Comment[] the Comments of these Versions, in Frame order
	 */
	public function findByVersions(array $versionIds): array {
		if ($versionIds === []) {
			return [];
		}
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName())
			->where($qb->expr()->in('version_id', $qb->createNamedParameter($versionIds, IQueryBuilder::PARAM_INT_ARRAY)));
		return $this->findEntities($this->inFrameOrder($qb));
	}

	/** @return Comment[] Comments written or changed at or after a timestamp, in Frame order */
	public function findChangedSince(int $versionId, int $since): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName())
			->where($qb->expr()->eq('version_id', $qb->createNamedParameter($versionId)))
			->andWhere($qb->expr()->gte('updated_at', $qb->createNamedParameter($since)));
		return $this->findEntities($this->inFrameOrder($qb));
	}

	/** Those without a Frame first, as databases put a null first or last as they like */
	private function inFrameOrder(IQueryBuilder $qb): IQueryBuilder {
		return $qb->orderBy($qb->createFunction('CASE WHEN in_frame IS NULL THEN 0 ELSE 1 END'))
			->addOrderBy('in_frame')->addOrderBy('id');
	}

	/**
	 * Comments and Replies whose text holds the text, the newest first; not
	 * those of Deleted Assets or Deleted Projects (ADR 0015, 0025). Who may
	 * read them is the caller's to decide.
	 *
	 * @return list<Comment>
	 */
	public function search(string $text, int $limit, int $offset): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('c.*')->from($this->getTableName(), 'c')
			->innerJoin('c', 'deliver_versions', 'v', $qb->expr()->eq('v.id', 'c.version_id'))
			->innerJoin('v', 'deliver_assets', 'a', $qb->expr()->eq('a.id', 'v.asset_id'))
			->leftJoin('v', 'deliver_projects', 'p', $qb->expr()->eq('p.id', 'v.project_id'))
			->where($qb->expr()->isNull('p.deleted_at'))
			->andWhere($qb->expr()->isNull('a.deleted_at'))
			->andWhere($qb->expr()->iLike('c.body', $qb->createNamedParameter('%' . $this->db->escapeLikeParameter($text) . '%')))
			->orderBy('c.created_at', 'DESC')
			->addOrderBy('c.id', 'DESC')
			->setFirstResult($offset)
			->setMaxResults($limit);
		return $this->findEntities($qb);
	}

	/** @return Comment[] the Replies of one Comment */
	public function findByParent(int $parentId): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName())
			->where($qb->expr()->eq('parent_id', $qb->createNamedParameter($parentId)));
		return $this->findEntities($qb);
	}

	/**
	 * @param list<int> $versionIds
	 * @param bool $withInternal whether Internal Comments count: for Members, never for Reviewers (story 196)
	 * @return array<int, int> Version id → how many Comments and Replies it has
	 */
	public function countByVersions(array $versionIds, bool $withInternal): array {
		if ($versionIds === []) {
			return [];
		}
		$qb = $this->db->getQueryBuilder();
		$qb->select('version_id')->selectAlias($qb->func()->count('*'), 'amount')
			->from($this->getTableName())
			->where($qb->expr()->in('version_id', $qb->createNamedParameter($versionIds, IQueryBuilder::PARAM_INT_ARRAY)))
			->groupBy('version_id');
		if (!$withInternal) {
			$qb->andWhere($qb->expr()->orX(
				$qb->expr()->isNull('internal'),
				$qb->expr()->eq('internal', $qb->createNamedParameter(false, IQueryBuilder::PARAM_BOOL)),
			));
		}
		return $this->amounts($qb);
	}

	/**
	 * Comments and Replies by others that came after the person's Unseen mark,
	 * or all of them where the person never had the Version on screen.
	 *
	 * @param list<int> $versionIds
	 * @return array<int, int> Version id → how many are Unseen
	 */
	public function countUnseenByVersions(array $versionIds, string $uid): array {
		if ($versionIds === []) {
			return [];
		}
		$qb = $this->db->getQueryBuilder();
		$qb->select('c.version_id')->selectAlias($qb->func()->count('*'), 'amount')
			->from($this->getTableName(), 'c')
			->leftJoin('c', 'deliver_seen', 's', $qb->expr()->andX(
				$qb->expr()->eq('s.version_id', 'c.version_id'),
				$qb->expr()->eq('s.user_id', $qb->createNamedParameter($uid)),
			))
			->where($qb->expr()->in('c.version_id', $qb->createNamedParameter($versionIds, IQueryBuilder::PARAM_INT_ARRAY)))
			->andWhere($qb->expr()->orX(
				$qb->expr()->isNull('c.user_id'),
				$qb->expr()->neq('c.user_id', $qb->createNamedParameter($uid)),
			))
			->andWhere($qb->expr()->orX(
				$qb->expr()->isNull('s.seen_until'),
				$qb->expr()->gt('c.created_at', 's.seen_until'),
			))
			->groupBy('c.version_id');
		return $this->amounts($qb);
	}

	/**
	 * @param list<int> $versionIds
	 * @return array<int, int> Version id → when its newest Comment or Reply was written
	 */
	public function latestByVersions(array $versionIds): array {
		if ($versionIds === []) {
			return [];
		}
		$qb = $this->db->getQueryBuilder();
		$qb->select('version_id')->selectAlias($qb->func()->max('created_at'), 'amount')
			->from($this->getTableName())
			->where($qb->expr()->in('version_id', $qb->createNamedParameter($versionIds, IQueryBuilder::PARAM_INT_ARRAY)))
			->groupBy('version_id');
		return $this->amounts($qb);
	}

	/** @return array<int, int> version_id → amount of a grouped query */
	private function amounts(IQueryBuilder $qb): array {
		$result = $qb->executeQuery();
		$counts = [];
		foreach ($result->fetchAll() as $row) {
			$counts[(int)$row['version_id']] = (int)$row['amount'];
		}
		$result->closeCursor();
		return $counts;
	}
}
