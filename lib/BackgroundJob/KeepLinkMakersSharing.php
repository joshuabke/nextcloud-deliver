<?php

declare(strict_types=1);

namespace OCA\Deliver\BackgroundJob;

use OCA\Deliver\Db\MemberMapper;
use OCA\Deliver\Db\ProjectMapper;
use OCA\Deliver\Db\ReviewLinkMapper;
use OCA\Deliver\Db\ReviewLinkRecord;
use OCA\Deliver\Service\Access;
use OCA\Deliver\Service\FileHome;
use OCA\Deliver\Service\Grant;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\BackgroundJob\IJobList;
use OCP\BackgroundJob\QueuedJob;
use OCP\Files\Folder;

/**
 * After the update that leaves a Folder Project on an external storage
 * without an owner (ADR 0016): whoever made a Review Link in one and still
 * manages it gets Share there, so that its links stay in somebody's hands. A
 * job and not part of the migration, as Files tells who manages a Project, and
 * an update has not every storage at hand; one for each Project and Member, so
 * that none holds up another. While the storage does not answer it asks again
 * every day, for a month at most: one whose login only a session has never
 * answers cron, and any Member with Manage gives Share there.
 */
class KeepLinkMakersSharing extends QueuedJob {
	private const DAY = 86400;
	private const DAYS = 30;

	public function __construct(
		ITimeFactory $time,
		private IJobList $jobList,
		private ReviewLinkMapper $links,
		private ProjectMapper $projects,
		private MemberMapper $members,
		private Access $access,
		private FileHome $home,
	) {
		parent::__construct($time);
	}

	/** @param array{project: int, uid: string, until?: int} $argument */
	protected function run($argument): void {
		$now = $this->time->getTime();
		$again = ['project' => $argument['project'], 'uid' => $argument['uid'], 'until' => $argument['until'] ?? $now + self::DAYS * self::DAY];
		// Before anything is asked, so that a run that fails or never comes back is made up for
		if ($now < $again['until']) {
			$this->jobList->scheduleAfter(self::class, $now + self::DAY, $again);
		}
		if ($this->settled($again['project'], $again['uid'])) {
			$this->jobList->remove(self::class, $again);
		}
	}

	/** @return bool whether it is decided, with Share or without; false while the storage does not answer */
	private function settled(int $projectId, string $uid): bool {
		try {
			$project = $this->projects->find($projectId);
		} catch (DoesNotExistException) {
			return true;
		}
		$folderId = $project->getFolderId();
		// Their links go with an account, so a new one under its user id made none
		if ($folderId === null || $this->access->ownerOf($project) !== null
			|| array_filter($this->links->findAllOf($projectId), static fn (ReviewLinkRecord $link) => $link->getOwnerUid() === $uid) === []) {
			return true;
		}
		$folder = $this->home->nodeFor($uid, $folderId);
		if (!$folder instanceof Folder) {
			return !$this->home->outOfReach($folderId);
		}
		$grant = $this->access->asInUse(fn () => $this->access->projectGrant($uid, $project, $folder));
		if ($grant->manages() && !$grant->share) {
			$this->members->set($projectId, MemberMapper::USER, $uid, new Grant(Grant::MANAGE, true, $grant->approve));
			$this->access->forget($project);
		}
		return true;
	}
}
