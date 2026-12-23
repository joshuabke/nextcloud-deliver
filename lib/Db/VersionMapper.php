<?php

declare(strict_types=1);

namespace OCA\Deliver\Db;

use OCP\AppFramework\Db\DoesNotExistException;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

/** @template-extends Mapper<Version> */
class VersionMapper extends Mapper {
	public function __construct(IDBConnection $db) {
		parent::__construct($db, 'deliver_versions', Version::class);
	}

	/** @return Version[] the Version Stack of one Asset, lowest Version Number first */
	public function findByAsset(int $assetId): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName())
			->where($qb->expr()->eq('asset_id', $qb->createNamedParameter($assetId)))
			->orderBy('number');
		return $this->findEntities($qb);
	}

	/** The top of an Asset's Version Stack: its highest Version Number */
	public function findNewest(int $assetId): ?Version {
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName())
			->where($qb->expr()->eq('asset_id', $qb->createNamedParameter($assetId)))
			->orderBy('number', 'DESC')
			->setMaxResults(1);
		return $this->findEntities($qb)[0] ?? null;
	}

	/** @return Version[] all Versions of every Asset in the Project, newest Version Number first; none of a Deleted Asset (ADR 0025) */
	public function findByProject(int $projectId): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('v.*')->from($this->getTableName(), 'v')
			->innerJoin('v', 'deliver_assets', 'a', $qb->expr()->eq('a.id', 'v.asset_id'))
			->where($qb->expr()->eq('v.project_id', $qb->createNamedParameter($projectId)))
			->andWhere($qb->expr()->isNull('a.deleted_at'))
			->orderBy('v.number', 'DESC');
		return $this->findEntities($qb);
	}

	/** @return list<int> the files of every Version in the Project, those of its Deleted Assets too */
	public function fileIdsOf(int $projectId): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('file_id')->from($this->getTableName())
			->where($qb->expr()->eq('project_id', $qb->createNamedParameter($projectId)));
		return array_map('intval', array_column($qb->executeQuery()->fetchAll(), 'file_id'));
	}

	/** A file is one Version at most, wherever it lies (ADR 0009) */
	public function findByFile(int $fileId): ?Version {
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName())
			->where($qb->expr()->eq('file_id', $qb->createNamedParameter($fileId)));
		try {
			return $this->findEntity($qb);
		} catch (DoesNotExistException) {
			return null;
		}
	}

	/**
	 * @param list<int> $fileIds
	 * @return Version[] the Versions of these files, newest Version Number first
	 */
	public function findByFiles(array $fileIds): array {
		$found = [];
		// Databases cap the length of an IN list
		foreach (array_chunk(array_values(array_unique($fileIds)), 1000) as $chunk) {
			$qb = $this->db->getQueryBuilder();
			$qb->select('*')->from($this->getTableName())
				->where($qb->expr()->in('file_id', $qb->createNamedParameter($chunk, IQueryBuilder::PARAM_INT_ARRAY)))
				->orderBy('number', 'DESC');
			array_push($found, ...$this->findEntities($qb));
		}
		return $found;
	}

	/**
	 * @param list<int> $assetIds
	 * @return Version[] all Versions of these Assets, newest Version Number first; none of a Deleted Asset (ADR 0025)
	 */
	public function findByAssets(array $assetIds): array {
		if ($assetIds === []) {
			return [];
		}
		$qb = $this->db->getQueryBuilder();
		$qb->select('v.*')->from($this->getTableName(), 'v')
			->innerJoin('v', 'deliver_assets', 'a', $qb->expr()->eq('a.id', 'v.asset_id'))
			->where($qb->expr()->in('v.asset_id', $qb->createNamedParameter($assetIds, IQueryBuilder::PARAM_INT_ARRAY)))
			->andWhere($qb->expr()->isNull('a.deleted_at'))
			->orderBy('v.number', 'DESC');
		return $this->findEntities($qb);
	}

	/**
	 * The other side of these Versions' links (ADR 0026): the Sources they
	 * name and the Excerpts that name any of them, in one query.
	 *
	 * @param list<Version> $versions
	 * @return list<Version>
	 */
	public function findLinked(array $versions): array {
		$ids = array_map(static fn (Version $version) => $version->getId(), $versions);
		$sources = array_values(array_filter(array_map(static fn (Version $version) => $version->getSourceId(), $versions)));
		if ($ids === []) {
			return [];
		}
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName())
			->where($qb->expr()->in('source_id', $qb->createNamedParameter($ids, IQueryBuilder::PARAM_INT_ARRAY)));
		if ($sources !== []) {
			$qb->orWhere($qb->expr()->in('id', $qb->createNamedParameter($sources, IQueryBuilder::PARAM_INT_ARRAY)));
		}
		return $this->findEntities($qb->orderBy('id'));
	}

	/** Whether any Version is an Excerpt of this one */
	public function hasExcerpts(int $versionId): bool {
		$qb = $this->db->getQueryBuilder();
		$qb->select('id')->from($this->getTableName())
			->where($qb->expr()->eq('source_id', $qb->createNamedParameter($versionId)))
			->setMaxResults(1);
		return $this->findEntities($qb) !== [];
	}

	/** Unlinks the Excerpts of a Version that goes */
	public function clearSource(int $versionId): void {
		$qb = $this->db->getQueryBuilder();
		$qb->update($this->getTableName())
			->set('source_id', $qb->createNamedParameter(null, IQueryBuilder::PARAM_NULL))
			->where($qb->expr()->eq('source_id', $qb->createNamedParameter($versionId)))
			->executeStatement();
	}

	/** Every Version, for the periodic check of their files */
	public function findAll(): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName());
		return $this->findEntities($qb);
	}

	/** @return Version[] video Versions that were read but have no Scrub Proxy, the newest first, without those of Deleted Assets and of Deleted and Archived Projects */
	public function findWithoutScrub(int $limit): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('v.*')->from($this->getTableName(), 'v')
			->leftJoin('v', 'deliver_projects', 'p', $qb->expr()->eq('p.id', 'v.project_id'))
			->innerJoin('v', 'deliver_assets', 'a', $qb->expr()->eq('a.id', 'v.asset_id'))
			->where($qb->expr()->eq('v.has_video', $qb->createNamedParameter(true, IQueryBuilder::PARAM_BOOL)))
			->andWhere($qb->expr()->eq('v.scrub_state', $qb->createNamedParameter('none')))
			->andWhere($qb->expr()->eq('v.state', $qb->createNamedParameter(Version::STATE_READY)))
			->andWhere($qb->expr()->isNotNull('v.playable'))
			->andWhere($qb->expr()->isNull('p.deleted_at'))
			->andWhere($qb->expr()->isNull('p.archived_at'))
			->andWhere($qb->expr()->isNull('a.deleted_at'))
			->orderBy('v.id', 'DESC')
			->setMaxResults($limit);
		return $this->findEntities($qb);
	}

	/** @return Version[] Versions with sound that were read but have no Waveform, the newest first (below an id, where given), without those of Deleted Assets and of Deleted and Archived Projects */
	public function findWithoutWaveform(int $limit, ?int $below = null): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('v.*')->from($this->getTableName(), 'v')
			->leftJoin('v', 'deliver_projects', 'p', $qb->expr()->eq('p.id', 'v.project_id'))
			->innerJoin('v', 'deliver_assets', 'a', $qb->expr()->eq('a.id', 'v.asset_id'))
			->where($qb->expr()->eq('v.has_audio', $qb->createNamedParameter(true, IQueryBuilder::PARAM_BOOL)))
			->andWhere($qb->expr()->eq('v.waveform_state', $qb->createNamedParameter('none')))
			->andWhere($qb->expr()->eq('v.state', $qb->createNamedParameter(Version::STATE_READY)))
			->andWhere($qb->expr()->isNotNull('v.playable'))
			->andWhere($qb->expr()->isNull('p.deleted_at'))
			->andWhere($qb->expr()->isNull('p.archived_at'))
			->andWhere($qb->expr()->isNull('a.deleted_at'))
			->orderBy('v.id', 'DESC')
			->setMaxResults($limit);
		if ($below !== null) {
			$qb->andWhere($qb->expr()->lt('v.id', $qb->createNamedParameter($below, IQueryBuilder::PARAM_INT)));
		}
		return $this->findEntities($qb);
	}

	/** @return Version[] the next Versions after an id whose Proxy or Scrub Proxy nobody has looked at yet (DerivedMedia::lookIfOutdated) */
	public function findNeverLookedAt(int $after, int $limit): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName())
			->where($qb->expr()->gt('id', $qb->createNamedParameter($after, IQueryBuilder::PARAM_INT)))
			->andWhere($qb->expr()->orX(
				$qb->expr()->andX(
					$qb->expr()->eq('proxy_state', $qb->createNamedParameter('ready')),
					$qb->expr()->isNull('proxy_outdated'),
				),
				$qb->expr()->andX(
					$qb->expr()->eq('scrub_state', $qb->createNamedParameter('ready')),
					$qb->expr()->isNull('scrub_outdated'),
				),
			))
			->orderBy('id')
			->setMaxResults($limit);
		return $this->findEntities($qb);
	}

	/**
	 * Notes whether the Proxy or Scrub Proxy a look has read is outdated, unless
	 * another came meanwhile: whatever stores one notes it in the same write
	 *
	 * @param 'proxy'|'scrub' $kind
	 */
	public function noteOutdated(int $id, string $kind, bool $outdated): void {
		$qb = $this->db->getQueryBuilder();
		$qb->update($this->getTableName())
			->set($kind . '_outdated', $qb->createNamedParameter($outdated, IQueryBuilder::PARAM_BOOL))
			->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)))
			->andWhere($qb->expr()->isNull($kind . '_outdated'))
			->andWhere($qb->expr()->eq($kind . '_state', $qb->createNamedParameter('ready')))
			->executeStatement();
	}

	/**
	 * Notes that the Managers were told a browser has to make the Proxy of this content of the file, unless the
	 * Proxy came meanwhile: its hand-in cleared the note, and writing it back would keep a later one from being told
	 */
	public function setBrowserPassTold(int $id, string $content): void {
		$qb = $this->db->getQueryBuilder();
		$qb->update($this->getTableName())
			->set('browser_pass_told', $qb->createNamedParameter($content))
			->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)))
			->andWhere($qb->expr()->neq('proxy_state', $qb->createNamedParameter('ready')))
			->executeStatement();
	}

	/**
	 * Notes that the Version's Members and Reviewers are told of it now (story 201)
	 *
	 * @return bool whether this call noted it, false where another did first
	 */
	public function claimTold(int $id, int $now): bool {
		$qb = $this->db->getQueryBuilder();
		$qb->update($this->getTableName())
			->set('told_at', $qb->createNamedParameter($now, IQueryBuilder::PARAM_INT))
			->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)))
			->andWhere($qb->expr()->isNull('told_at'));
		return $qb->executeStatement() === 1;
	}

	/**
	 * Notes that the Managers are told the derived media of this content of the
	 * file failed, while the Version is not told of yet
	 *
	 * @return bool whether this call noted it, false where they were told of this content already
	 */
	public function claimFailureTold(int $id, string $content): bool {
		$qb = $this->db->getQueryBuilder();
		$qb->update($this->getTableName())
			->set('failure_told', $qb->createNamedParameter($content))
			->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)))
			->andWhere($qb->expr()->isNull('told_at'))
			->andWhere($qb->expr()->orX(
				$qb->expr()->isNull('failure_told'),
				$qb->expr()->neq('failure_told', $qb->createNamedParameter($content)),
			));
		return $qb->executeStatement() === 1;
	}

	/** Notes that a browser's pass was heard of now, or the original read (story 201) */
	public function setPassAt(int $id, int $now): void {
		$qb = $this->db->getQueryBuilder();
		$qb->update($this->getTableName())
			->set('pass_at', $qb->createNamedParameter($now, IQueryBuilder::PARAM_INT))
			->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)))
			->executeStatement();
	}

	/**
	 * Versions nobody was told of yet, whose file is there, the newest first;
	 * without those whose failure their Managers heard of, which only a
	 * regeneration moves on, and those of Deleted Assets and of Deleted and
	 * Archived Projects (ADR 0015, 0024, 0025)
	 *
	 * @param bool $skipAsked also leave out those for which a browser's pass was asked, which only its hand-in moves on
	 * @return Version[]
	 */
	public function findUntold(int $limit, bool $skipAsked): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('v.*')->from($this->getTableName(), 'v')
			->leftJoin('v', 'deliver_projects', 'p', $qb->expr()->eq('p.id', 'v.project_id'))
			->innerJoin('v', 'deliver_assets', 'a', $qb->expr()->eq('a.id', 'v.asset_id'))
			->where($qb->expr()->isNull('v.told_at'))
			->andWhere($qb->expr()->isNull('v.failure_told'))
			->andWhere($qb->expr()->eq('v.state', $qb->createNamedParameter(Version::STATE_READY)))
			->andWhere($qb->expr()->isNull('p.deleted_at'))
			->andWhere($qb->expr()->isNull('p.archived_at'))
			->andWhere($qb->expr()->isNull('a.deleted_at'))
			->orderBy('v.id', 'DESC')
			->setMaxResults($limit);
		if ($skipAsked) {
			$qb->andWhere($qb->expr()->isNull('v.browser_pass_told'));
		}
		return $this->findEntities($qb);
	}

	/** Copies an Asset's Project onto its Versions */
	public function setProjectOfAsset(int $assetId, ?int $projectId): void {
		$qb = $this->db->getQueryBuilder();
		$qb->update($this->getTableName())
			->set('project_id', $qb->createNamedParameter($projectId))
			->where($qb->expr()->eq('asset_id', $qb->createNamedParameter($assetId)))
			->executeStatement();
	}
}
