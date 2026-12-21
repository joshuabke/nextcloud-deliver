<?php

declare(strict_types=1);

namespace OCA\Deliver\Db;

use OCP\DB\Exception as DbException;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

/**
 * Where Comments are resolved, one Resolution per Comment and Asset (ADR
 * 0026). A database cannot hold that as a unique index, since the Asset is
 * the Version's, so resolving replaces whatever the Asset had and reopening
 * takes all of it, also where stacking brought two together.
 *
 * @template-extends Mapper<Resolution>
 */
class ResolutionMapper extends Mapper {
	public function __construct(IDBConnection $db) {
		parent::__construct($db, 'deliver_resolutions', Resolution::class);
	}

	/**
	 * @param list<int> $commentIds
	 * @return array<int, list<array{versionId: int, assetId: int}>> per Comment, where it is resolved
	 */
	public function placesOf(array $commentIds): array {
		$places = [];
		foreach (array_chunk(array_values(array_unique($commentIds)), 1000) as $chunk) {
			$qb = $this->db->getQueryBuilder();
			$qb->select('r.comment_id', 'r.version_id', 'v.asset_id')->from($this->getTableName(), 'r')
				->innerJoin('r', 'deliver_versions', 'v', $qb->expr()->eq('v.id', 'r.version_id'))
				->where($qb->expr()->in('r.comment_id', $qb->createNamedParameter($chunk, IQueryBuilder::PARAM_INT_ARRAY)))
				->orderBy('r.id');
			$result = $qb->executeQuery();
			foreach ($result->fetchAll() as $row) {
				$places[(int)$row['comment_id']][] = ['versionId' => (int)$row['version_id'], 'assetId' => (int)$row['asset_id']];
			}
			$result->closeCursor();
		}
		return $places;
	}

	/** Who resolved goes with a deleted account, whose user id Nextcloud hands to the next one created under it */
	public function forgetUser(string $uid): void {
		$qb = $this->db->getQueryBuilder();
		$qb->update($this->getTableName())
			->set('user_id', $qb->createNamedParameter(null, IQueryBuilder::PARAM_NULL))
			->where($qb->expr()->eq('user_id', $qb->createNamedParameter($uid)))
			->executeStatement();
	}

	/**
	 * Resolves a Comment on the Asset of a Version, at that Version, or reopens
	 * it there: either way the Asset's Resolutions go first, in one transaction.
	 * Two who resolve it at the same Version in the same moment both succeed:
	 * the second finds the first's Resolution, which is what it asked for.
	 *
	 * @param list<int> $stack the ids of the Asset's Versions
	 */
	public function settle(int $commentId, array $stack, ?Resolution $resolution): void {
		$this->db->beginTransaction();
		try {
			$qb = $this->db->getQueryBuilder();
			$qb->delete($this->getTableName())
				->where($qb->expr()->eq('comment_id', $qb->createNamedParameter($commentId)))
				->andWhere($qb->expr()->in('version_id', $qb->createNamedParameter($stack, IQueryBuilder::PARAM_INT_ARRAY)))
				->executeStatement();
			if ($resolution !== null) {
				$this->insert($resolution);
			}
			$this->db->commit();
		} catch (DbException $e) {
			$this->db->rollBack();
			if ($e->getReason() !== DbException::REASON_UNIQUE_CONSTRAINT_VIOLATION) {
				throw $e;
			}
		} catch (\Throwable $e) {
			$this->db->rollBack();
			throw $e;
		}
	}
}
