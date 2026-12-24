<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCA\Deliver\AppInfo\Application;
use OCA\Deliver\Db\ApprovalMapper;
use OCA\Deliver\Db\AssetMapper;
use OCA\Deliver\Db\CommentMapper;
use OCA\Deliver\Db\ProjectMapper;
use OCA\Deliver\Db\Version;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\Files\Lock\ILock;
use OCP\Files\Lock\ILockManager;
use OCP\Files\Lock\LockContext;
use OCP\Files\Node;
use OCP\IAppConfig;
use OCP\PreConditionNotMetException;
use Psr\Log\LoggerInterface;

/**
 * Deliver's app lock on the file of a Version with Comments or Approvals
 * (ADR 0018), through Nextcloud's lock API (`files_lock`). Overwriting,
 * renaming and deleting the file then fail for everyone outside Deliver;
 * Deliver's own actions run in its lock scope. Without a lock provider every
 * method does nothing. A lock the file's owner lifted in Files stays lifted
 * until the next Comment or Approval changes the Version, its file comes back
 * after it was Missing, or Deliver is disabled, which lifts them all, and
 * enabled again.
 */
class FileLock {
	public function __construct(
		private ILockManager $locks,
		private FileHome $home,
		private CommentMapper $comments,
		private ApprovalMapper $approvals,
		private ProjectMapper $projects,
		private AssetMapper $assets,
		private IAppConfig $config,
		private LoggerInterface $logger,
	) {
	}

	/** Whether Nextcloud has a lock provider (`files_lock`), without which Deliver locks nothing */
	public function available(): bool {
		return $this->locks->isLockProviderAvailable();
	}

	/** Brings the lock of a Version's file in line with what it has: locked while it has Comments or Approvals, its Project locks files and neither it nor its Asset is deleted; an Archived Project keeps its locks (ADR 0024, 0025) */
	public function sync(Version $version): void {
		if (!$this->available()) {
			return;
		}
		try {
			$project = $version->getProjectId() === null ? null : $this->projects->find($version->getProjectId());
		} catch (DoesNotExistException) {
			return;
		}
		$wanted = $version->getState() === Version::STATE_READY
			&& !($project?->isDeleted() ?? false)
			&& !$this->assets->isDeleted($version->getAssetId())
			&& ($project === null || $project->locksFiles())
			&& ($this->comments->findByVersion($version->getId()) !== [] || $this->approvals->findByVersion($version->getId()) !== []);
		$this->apply($version, $wanted);
	}

	/**
	 * Once, when Deliver first can lock, and once after it was disabled (LiftFileLocks):
	 * the Versions that already have Comments or Approvals get it. Later, a lock
	 * the file's owner lifted stays lifted.
	 * Asked by the hourly scan, where Nextcloud has loaded its apps.
	 *
	 * @param iterable<Version> $versions every Version
	 */
	public function lockExisting(iterable $versions): void {
		if ($this->config->getValueBool(Application::APP_ID, 'files_in_review_locked') || !$this->available()) {
			return;
		}
		foreach ($versions as $version) {
			$this->sync($version);
		}
		$this->config->setValueBool(Application::APP_ID, 'files_in_review_locked', true);
	}

	/**
	 * Lifts the lock, as the Version leaves Deliver, it or its Project is deleted or its file goes to the trash with an Archived Project
	 *
	 * @param bool $ask false to try without asking files_lock first, which remembers per process what is locked and misses a lock another request set since
	 * @return bool whether it lifted one
	 */
	public function release(Version $version, bool $ask = true): bool {
		return $this->available() && $this->apply($version, false, $ask);
	}

	/** Whether someone else, or another app, has locked the file: deleting it through Files' own API would pass their lock */
	public function heldByAnother(Node $node, string $uid): bool {
		return $this->available() && array_filter(
			$this->locks->getLocks($node->getId()),
			static fn (ILock $lock) => $lock->getOwner() !== ($lock->getType() === ILock::TYPE_APP ? Application::APP_ID : $uid),
		) !== [];
	}

	/** Whether Deliver holds its lock on the file, for the reason Files does not show; asked by file id, so also where nobody reaches the file */
	public function heldByDeliver(int $fileId): bool {
		return $this->available() && array_filter(
			$this->locks->getLocks($fileId),
			static fn (ILock $lock) => $lock->getType() === ILock::TYPE_APP && $lock->getOwner() === Application::APP_ID,
		) !== [];
	}

	/** Runs an action of Deliver's own on a file, which passes the lock; the action's result is returned */
	public function inScope(Node $node, callable $action): mixed {
		$result = null;
		$this->locks->runInScope($this->context($node), static function () use (&$result, $action): void {
			$result = $action();
		});
		return $result;
	}

	/** Whether the running code is in Deliver's lock scope: a write now is Deliver's own */
	public function inOwnScope(): bool {
		return $this->available() && $this->locks->getLockInScope()?->getOwner() === Application::APP_ID;
	}

	/** @return bool whether it changed the lock */
	private function apply(Version $version, bool $wanted, bool $ask = true): bool {
		try {
			if ($ask && $this->heldByDeliver($version->getFileId()) === $wanted) {
				return false;
			}
			// Through someone who may write it, since a Reviewer has no files and read access cannot lock
			$node = $this->home->node($version->getFileId(), writable: true);
			if ($wanted && $node !== null) {
				$this->locks->lock($this->context($node));
				return true;
			} elseif (!$wanted && ($node ??= $this->home->inTrash($version->getFileId())) !== null) {
				// A locked file goes to the trash with the folder it lies in, and would come back locked
				$this->locks->unlock($this->context($node));
				return true;
			}
		} catch (PreConditionNotMetException) {
			// No lock of Deliver's there to lift
		} catch (\Throwable $e) {
			// Another holder's lock stays theirs; a lock that fails never fails the Comment
			$this->logger->warning('Deliver could not change the lock of the file of Version ' . $version->getId(), ['exception' => $e]);
		}
		return false;
	}

	private function context(Node $node): LockContext {
		return new LockContext($node, ILock::TYPE_APP, Application::APP_ID);
	}
}
