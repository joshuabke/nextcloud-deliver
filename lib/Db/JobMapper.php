<?php

declare(strict_types=1);

namespace OCA\Deliver\Db;

use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

/** @template-extends Mapper<Job> */
class JobMapper extends Mapper {
	public function __construct(IDBConnection $db) {
		parent::__construct($db, 'deliver_jobs', Job::class);
	}

	/**
	 * @param ?string $kind only jobs of this kind
	 * @return Job[] probes first, then the Waveforms of audio, which take seconds and make a fresh upload of audio reviewable, then the rest, the oldest first, then Scrub Proxies, the newest Version's first, and the Proxies made anew for Outdated ones, which hold up no new upload; a Deleted Project's or Deleted Asset's waits until it is restored (ADR 0015, 0025)
	 */
	public function findQueued(int $limit, ?string $kind = null): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('j.*')->from($this->getTableName(), 'j')
			->leftJoin('j', 'deliver_versions', 'v', $qb->expr()->eq('v.id', 'j.version_id'))
			->leftJoin('v', 'deliver_projects', 'p', $qb->expr()->eq('p.id', 'v.project_id'))
			->leftJoin('v', 'deliver_assets', 'a', $qb->expr()->eq('a.id', 'v.asset_id'))
			->where($qb->expr()->eq('j.state', $qb->createNamedParameter(Job::STATE_QUEUED)))
			->andWhere($qb->expr()->isNull('p.deleted_at'))
			->andWhere($qb->expr()->isNull('a.deleted_at'))
			// The Waveform of audio before the rest; a video's reads the whole master, so it keeps its place
			->orderBy($qb->createFunction('CASE WHEN j.kind = ' . $qb->expr()->literal(Job::KIND_PROBE) . ' THEN 0 WHEN j.kind = ' . $qb->expr()->literal(Job::KIND_WAVEFORM) . ' AND v.has_video = ' . $qb->createNamedParameter(false, IQueryBuilder::PARAM_BOOL) . ' THEN 1 WHEN j.kind = ' . $qb->expr()->literal(Job::KIND_SCRUB) . ' THEN 3 WHEN j.kind = ' . $qb->expr()->literal(Job::KIND_PROXY) . ' AND v.proxy_outdated = ' . $qb->createNamedParameter(true, IQueryBuilder::PARAM_BOOL) . ' THEN 3 WHEN j.kind = ' . $qb->expr()->literal(Job::KIND_LOUDNESS) . ' THEN 4 ELSE 2 END'))
			// A fresh upload's before the batch of older Versions (DerivedMedia::queueMissingScrubs)
			->addOrderBy($qb->createFunction('CASE WHEN j.kind = ' . $qb->expr()->literal(Job::KIND_SCRUB) . ' THEN j.version_id ELSE 0 END'), 'DESC')
			->addOrderBy('j.id')
			->setMaxResults($limit);
		if ($kind !== null) {
			$qb->andWhere($qb->expr()->eq('j.kind', $qb->createNamedParameter($kind)));
		}
		return $this->findEntities($qb);
	}

	public function findPending(int $versionId, string $kind): ?Job {
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName())
			->where($qb->expr()->eq('version_id', $qb->createNamedParameter($versionId)))
			->andWhere($qb->expr()->eq('kind', $qb->createNamedParameter($kind)))
			->andWhere($qb->expr()->in('state', $qb->createNamedParameter(
				[Job::STATE_QUEUED, Job::STATE_RUNNING],
				IQueryBuilder::PARAM_STR_ARRAY,
			)));
		return $this->findEntities($qb)[0] ?? null;
	}

	/**
	 * @param list<int> $versionIds
	 * @return Job[] the queued and running Proxies and Scrub Proxies of these Versions
	 */
	public function findPendingProxies(array $versionIds): array {
		$found = [];
		// Databases cap the length of an IN list
		foreach (array_chunk($versionIds, 1000) as $chunk) {
			$qb = $this->db->getQueryBuilder();
			$qb->select('*')->from($this->getTableName())
				->where($qb->expr()->in('version_id', $qb->createNamedParameter($chunk, IQueryBuilder::PARAM_INT_ARRAY)))
				->andWhere($qb->expr()->in('kind', $qb->createNamedParameter([Job::KIND_PROXY, Job::KIND_SCRUB], IQueryBuilder::PARAM_STR_ARRAY)))
				->andWhere($qb->expr()->in('state', $qb->createNamedParameter([Job::STATE_QUEUED, Job::STATE_RUNNING], IQueryBuilder::PARAM_STR_ARRAY)));
			array_push($found, ...$this->findEntities($qb));
		}
		return $found;
	}

	/** Claims a queued job; false when another worker claimed it first */
	public function claim(Job $job, string $worker, int $now): bool {
		$qb = $this->db->getQueryBuilder();
		$updated = $qb->update($this->getTableName())
			->set('state', $qb->createNamedParameter(Job::STATE_RUNNING))
			->set('claimed_by', $qb->createNamedParameter($worker))
			->set('started_at', $qb->createNamedParameter($now, IQueryBuilder::PARAM_INT))
			->set('attempts', $qb->createFunction('attempts + 1'))
			->set('finished_at', $qb->createNamedParameter(null))
			->where($qb->expr()->eq('id', $qb->createNamedParameter($job->getId())))
			->andWhere($qb->expr()->eq('state', $qb->createNamedParameter(Job::STATE_QUEUED)))
			->executeStatement();
		return $updated === 1;
	}

	/**
	 * Marks a running job as storing what it made (`finished_at`, which a
	 * failure sets too): from then on a hand-in no longer withdraws it (withdraw)
	 */
	public function reserve(int $jobId, int $now): void {
		$qb = $this->db->getQueryBuilder();
		$qb->update($this->getTableName())
			->set('finished_at', $qb->createNamedParameter($now, IQueryBuilder::PARAM_INT))
			->where($qb->expr()->eq('id', $qb->createNamedParameter($jobId, IQueryBuilder::PARAM_INT)))
			->andWhere($qb->expr()->isNull('finished_at'))
			->executeStatement();
	}

	/**
	 * Deletes every pending job of a kind for a Version, as requests at the same
	 * moment can queue more than one; what is storing what it made stays (reserve)
	 *
	 * @return int how many
	 */
	public function withdraw(int $versionId, string $kind): int {
		$qb = $this->db->getQueryBuilder();
		return $qb->delete($this->getTableName())
			->where($qb->expr()->eq('version_id', $qb->createNamedParameter($versionId, IQueryBuilder::PARAM_INT)))
			->andWhere($qb->expr()->eq('kind', $qb->createNamedParameter($kind)))
			->andWhere($qb->expr()->in('state', $qb->createNamedParameter([Job::STATE_QUEUED, Job::STATE_RUNNING], IQueryBuilder::PARAM_STR_ARRAY)))
			->andWhere($qb->expr()->isNull('finished_at'))
			->executeStatement();
	}

	/** @return array<string, int> how many jobs sit in each state */
	public function countByState(): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('state')->selectAlias($qb->func()->count('*'), 'amount')
			->from($this->getTableName())
			->groupBy('state');
		$result = $qb->executeQuery();
		$counts = [];
		foreach ($result->fetchAll() as $row) {
			$counts[(string)$row['state']] = (int)$row['amount'];
		}
		$result->closeCursor();
		return $counts;
	}

	public function setProgress(int $jobId, int $percent): void {
		$qb = $this->db->getQueryBuilder();
		$qb->update($this->getTableName())
			->set('progress', $qb->createNamedParameter($percent, IQueryBuilder::PARAM_INT))
			->where($qb->expr()->eq('id', $qb->createNamedParameter($jobId, IQueryBuilder::PARAM_INT)))
			->executeStatement();
	}

	/** Puts back jobs whose worker died: running, but started before a cutoff; a browser's Proxy lapses instead (DerivedMedia::lapse) */
	public function requeueStale(int $startedBefore): void {
		$qb = $this->db->getQueryBuilder();
		$qb->update($this->getTableName())
			->set('state', $qb->createNamedParameter(Job::STATE_QUEUED))
			->set('claimed_by', $qb->createNamedParameter(null))
			->where($qb->expr()->eq('state', $qb->createNamedParameter(Job::STATE_RUNNING)))
			->andWhere($qb->expr()->lt('started_at', $qb->createNamedParameter($startedBefore, IQueryBuilder::PARAM_INT)))
			->andWhere($this->onServer($qb))
			->executeStatement();
	}

	/** @return Job[] the jobs `occ deliver:worker` runs, tried at most $attempts times */
	public function findRunningInWorkers(int $attempts): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName())
			->where($qb->expr()->eq('state', $qb->createNamedParameter(Job::STATE_RUNNING)))
			->andWhere($qb->expr()->like('claimed_by', $qb->createNamedParameter('occ:%')))
			->andWhere($qb->expr()->lte('attempts', $qb->createNamedParameter($attempts, IQueryBuilder::PARAM_INT)));
		return $this->findEntities($qb);
	}

	/** Puts back a job whose worker died, unless another put it back first and it has been claimed since */
	public function release(Job $job): void {
		$qb = $this->db->getQueryBuilder();
		$qb->update($this->getTableName())
			->set('state', $qb->createNamedParameter(Job::STATE_QUEUED))
			->set('claimed_by', $qb->createNamedParameter(null))
			->where($qb->expr()->eq('id', $qb->createNamedParameter($job->getId(), IQueryBuilder::PARAM_INT)))
			->andWhere($qb->expr()->eq('state', $qb->createNamedParameter(Job::STATE_RUNNING)))
			->andWhere($qb->expr()->eq('claimed_by', $qb->createNamedParameter($job->getClaimedBy())))
			->executeStatement();
	}

	/** Puts a claimed job back for whoever works the queue next; written directly, as the entity still holds the state from before its claim */
	public function requeue(int $jobId): void {
		$qb = $this->db->getQueryBuilder();
		$qb->update($this->getTableName())
			->set('state', $qb->createNamedParameter(Job::STATE_QUEUED))
			->set('claimed_by', $qb->createNamedParameter(null))
			->where($qb->expr()->eq('id', $qb->createNamedParameter($jobId, IQueryBuilder::PARAM_INT)))
			->executeStatement();
	}

	/** Puts back jobs a request claimed and did not finish, as a request that died leaves them: none takes that long */
	public function requeueStaleRequests(int $startedBefore): void {
		$qb = $this->db->getQueryBuilder();
		$qb->update($this->getTableName())
			->set('state', $qb->createNamedParameter(Job::STATE_QUEUED))
			->set('claimed_by', $qb->createNamedParameter(null))
			->where($qb->expr()->eq('state', $qb->createNamedParameter(Job::STATE_RUNNING)))
			->andWhere($qb->expr()->eq('claimed_by', $qb->createNamedParameter(Job::REQUEST)))
			->andWhere($qb->expr()->lt('started_at', $qb->createNamedParameter($startedBefore, IQueryBuilder::PARAM_INT)))
			->executeStatement();
	}

	/** How many jobs requests run themselves right now */
	public function countRunningInRequests(): int {
		$qb = $this->db->getQueryBuilder();
		$qb->select($qb->func()->count('*', 'amount'))
			->from($this->getTableName())
			->where($qb->expr()->eq('state', $qb->createNamedParameter(Job::STATE_RUNNING)))
			->andWhere($qb->expr()->eq('claimed_by', $qb->createNamedParameter(Job::REQUEST)));
		$result = $qb->executeQuery();
		$amount = (int)$result->fetchOne();
		$result->closeCursor();
		return $amount;
	}

	/**
	 * How many jobs the server runs right now, without the Proxies browsers make
	 *
	 * @param list<string> $except without the jobs of these kinds
	 */
	public function countRunningOnServer(array $except = []): int {
		$qb = $this->db->getQueryBuilder();
		$qb->select($qb->func()->count('*', 'amount'))
			->from($this->getTableName())
			->where($qb->expr()->eq('state', $qb->createNamedParameter(Job::STATE_RUNNING)))
			->andWhere($this->onServer($qb));
		if ($except !== []) {
			$qb->andWhere($qb->expr()->notIn('kind', $qb->createNamedParameter($except, IQueryBuilder::PARAM_STR_ARRAY)));
		}
		$result = $qb->executeQuery();
		$amount = (int)$result->fetchOne();
		$result->closeCursor();
		return $amount;
	}

	/** Jobs the queue's workers run: not a browser's Proxy, nor a request's own work, which has a limit of its own and a lapse of minutes (requeueStaleRequests) */
	private function onServer(IQueryBuilder $qb): string {
		// Every running row has a claimed_by (claim(), DerivedMedia::proxyProgress)
		return $qb->expr()->notIn('claimed_by', $qb->createNamedParameter([Job::BROWSER, Job::REQUEST], IQueryBuilder::PARAM_STR_ARRAY));
	}

	/** @return Job[] failed jobs, the latest first; all of them without a limit */
	public function findFailed(?int $limit = null): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName())
			->where($qb->expr()->eq('state', $qb->createNamedParameter(Job::STATE_FAILED)))
			->orderBy('finished_at', 'DESC')
			->setMaxResults($limit);
		return $this->findEntities($qb);
	}

	public function findLastFailed(): ?Job {
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName())
			->where($qb->expr()->eq('state', $qb->createNamedParameter(Job::STATE_FAILED)))
			->orderBy('finished_at', 'DESC')
			->setMaxResults(1);
		return $this->findEntities($qb)[0] ?? null;
	}
}
