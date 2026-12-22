<?php

declare(strict_types=1);

namespace OCA\Deliver\Listener;

use OCA\Deliver\Db\MemberMapper;
use OCA\Deliver\Db\Project;
use OCA\Deliver\Db\ProjectMapper;
use OCA\Deliver\Db\ResolutionMapper;
use OCA\Deliver\Db\ReviewerMapper;
use OCA\Deliver\Db\ReviewLinkMapper;
use OCA\Deliver\Db\Scope;
use OCA\Deliver\Service\Access;
use OCA\Deliver\Service\FileHome;
use OCA\Deliver\Service\ReviewerService;
use OCA\Deliver\Service\StackService;
use OCP\EventDispatcher\Event;
use OCP\EventDispatcher\IEventListener;
use OCP\IDBConnection;
use OCP\User\Events\UserDeletedEvent;
use Psr\Log\LoggerInterface;

/**
 * Nextcloud hands a deleted account's user id to whoever is created under it
 * next, so nothing of Deliver may stay tied to it. A Folder Project passes to
 * whoever owns the folder, or to nobody where the folder has no owner, any
 * other Project is deleted for good, as nobody else could restore it
 * (story 152), the links the account made go, and so do its Reviewers on No
 * Project; those of a Project stay with it (ADR 0017). Its Comments,
 * Approvals, Reactions and Resolutions stay, by a Deleted user.
 *
 * @template-implements IEventListener<UserDeletedEvent>
 */
class UserDeletedListener implements IEventListener {
	public function __construct(
		private ProjectMapper $projects,
		private MemberMapper $members,
		private ReviewLinkMapper $linkRecords,
		private ReviewerMapper $reviewerMapper,
		private ReviewerService $reviewers,
		private StackService $stacks,
		private FileHome $home,
		private Access $access,
		private IDBConnection $db,
		private ResolutionMapper $resolutions,
		private LoggerInterface $logger,
	) {
	}

	public function handle(Event $event): void {
		if (!$event instanceof UserDeletedEvent) {
			return;
		}
		$uid = $event->getUser()->getUID();
		foreach ($this->projects->findAll() as $project) {
			// One that fails holds up neither the others nor what is forgotten of the account below, its owner's column among it
			try {
				$this->handOver($project, $uid);
			} catch (\Throwable $e) {
				$this->logger->error('Could not hand over Project ' . $project->getId() . ' of a deleted account', ['exception' => $e]);
			}
		}
		$qb = $this->db->getQueryBuilder();
		$qb->update('deliver_projects')->set('owner_uid', $qb->createNamedParameter(''))
			->where($qb->expr()->eq('owner_uid', $qb->createNamedParameter($uid)))->executeStatement();
		foreach ($this->linkRecords->findByOwner($uid) as $link) {
			$this->linkRecords->forget($link);
		}
		foreach ($this->reviewerMapper->findInProject(Scope::noProject($uid)) as $reviewer) {
			$this->reviewers->remove($reviewer);
		}
		$this->reviewerMapper->releaseOwner($uid);
		$this->members->deleteByPrincipal(MemberMapper::USER, $uid);
		foreach (['deliver_seen', 'deliver_mutes'] as $table) {
			$qb = $this->db->getQueryBuilder();
			$qb->delete($table)->where($qb->expr()->eq('user_id', $qb->createNamedParameter($uid)))->executeStatement();
		}
		$this->resolutions->forgetUser($uid);
		foreach ([['deliver_comments', 'user_id'], ['deliver_approvals', 'user_id'], ['deliver_reactions', 'user_id'], ['deliver_assets', 'enabled_by'], ['deliver_assets', 'deleted_by'], ['deliver_versions', 'delivered_by'], ['deliver_projects', 'deleted_by'], ['deliver_projects', 'archived_by'], ['deliver_projects', 'given_to']] as [$table, $column]) {
			$qb = $this->db->getQueryBuilder();
			$qb->update($table)->set($column, $qb->createNamedParameter(null))
				->where($qb->expr()->eq($column, $qb->createNamedParameter($uid)))->executeStatement();
		}
	}

	private function handOver(Project $project, string $uid): void {
		if ($project->getOwnerUid() === $uid) {
			$folderId = $project->getFolderId();
			// The account's own files go with it, and their folders with them, even while Nextcloud still knows them
			$goes = $folderId === null || !$this->home->exists($folderId) || $this->home->isInHomeOf($uid, $folderId);
			$project->setOwnerUid('');
			if ($goes) {
				// Without its folder first, so that one that cannot be deleted is not the next account's under the user id
				$project->setFolderId(null);
			} else {
				$this->access->forget($project);
				$project->setOwnerUid($this->access->ownerOf($project) ?? '');
			}
			$this->projects->update($project);
			if ($goes) {
				$this->stacks->deleteProject($project, 'its owner\'s account was deleted');
				return;
			}
		}
		if (in_array($uid, $project->keepers(), true)) {
			$project->setArchivedKeepers(json_encode(array_values(array_diff($project->keepers(), [$uid])), JSON_THROW_ON_ERROR));
			$this->projects->update($project);
		}
	}
}
