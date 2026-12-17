<?php

declare(strict_types=1);

namespace OCA\Deliver\Db;

use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

/** @template-extends Mapper<DigestItem> */
class DigestItemMapper extends Mapper {
	public function __construct(IDBConnection $db) {
		parent::__construct($db, 'deliver_digest_items', DigestItem::class);
	}

	/** @return array<int, int> per Reviewer with something waiting, when the oldest of it was queued */
	public function oldestByReviewer(): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('reviewer_id')->selectAlias($qb->func()->min('created_at'), 'oldest')
			->from($this->getTableName())
			->groupBy('reviewer_id')
			// In a stable order, never left to the database
			->orderBy('reviewer_id');
		$result = $qb->executeQuery();
		$oldest = [];
		foreach ($result->fetchAll() as $row) {
			$oldest[(int)$row['reviewer_id']] = (int)$row['oldest'];
		}
		$result->closeCursor();
		return $oldest;
	}

	/** @return DigestItem[] what waits for one Reviewer, in the order it happened */
	public function findByReviewer(int $reviewerId): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName())
			->where($qb->expr()->eq('reviewer_id', $qb->createNamedParameter($reviewerId, IQueryBuilder::PARAM_INT)))
			->orderBy('id');
		return $this->findEntities($qb);
	}

	/**
	 * Deletes what a Digest took, and only that: what came in while it went out waits for the next
	 *
	 * @param list<int> $ids
	 */
	public function deleteIds(array $ids): void {
		foreach (array_chunk($ids, 1000) as $chunk) {
			$qb = $this->db->getQueryBuilder();
			$qb->delete($this->getTableName())
				->where($qb->expr()->in('id', $qb->createNamedParameter($chunk, IQueryBuilder::PARAM_INT_ARRAY)))
				->executeStatement();
		}
	}
}
