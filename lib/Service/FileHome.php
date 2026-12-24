<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OC\User\NoUserException;
use OCP\Files\Cache\IFileAccess;
use OCP\Files\Config\ICachedMountInfo;
use OCP\Files\Config\IUserMountCache;
use OCP\Files\IRootFolder;
use OCP\Files\Node;
use OCP\IUserManager;
use OCP\IUserSession;

/**
 * Whose a file or folder is, where it lies, and what it means that it is not
 * found, whoever asks: a request finds files only through the mounts of its
 * own user, and a storage that does not answer shows none, while Nextcloud's
 * file cache and mount cache know every user's. The one whose home holds it
 * owns it; what lies in a group folder or on an external storage is nobody's
 * (ADR 0016). The one place that tells deleted for good and out of everyone's
 * reach apart, before anything is forgotten, deleted or passed on.
 */
class FileHome {
	public function __construct(
		private IRootFolder $root,
		private IUserMountCache $mounts,
		private IFileAccess $files,
		private IUserSession $session,
		private IUserManager $users,
	) {
	}

	/**
	 * Who owns it: in whose own files it is; null for what is nobody's. A
	 * trash makes nobody an owner, as what someone deletes on an external
	 * storage goes to their own: there, and once it is deleted for good, it is
	 * whose it was.
	 *
	 * @param ?string $last who owned it when last looked; null for nobody, or where nobody noted it
	 */
	public function ownerOf(int $fileId, ?string $last = null): ?string {
		foreach ($this->mounts->getMountsForFileId($fileId) as $mount) {
			if (self::isHome($mount)) {
				return Access::inFiles($mount->getPath()) ? $mount->getUser()->getUID() : $last;
			}
		}
		return $last === null || $this->exists($fileId) ? null : $last;
	}

	/**
	 * The home, group folder or external storage it lies in, by the file id of
	 * its top; null where nobody has it mounted. A share of a folder in there
	 * is no place of its own.
	 */
	public function placeOf(int $fileId): ?int {
		$tops = [];
		foreach ($this->mounts->getMountsForFileId($fileId) as $mount) {
			$tops[$mount->getRootId()] = strlen($mount->getRootInternalPath());
		}
		asort($tops);
		return array_key_first($tops);
	}

	/** Whose own files or trash it is in; null for what is in nobody's */
	public function homeOf(int $fileId): ?string {
		foreach ($this->mounts->getMountsForFileId($fileId) as $mount) {
			if (self::isHome($mount)) {
				return $mount->getUser()->getUID();
			}
		}
		return null;
	}

	/** Whether it is in this account's own files or trash, also of an account just deleted that Nextcloud still knows a home of */
	public function isInHomeOf(string $uid, int $fileId): bool {
		return array_filter($this->mounts->getMountsForFileId($fileId, $uid), self::isHome(...)) !== [];
	}

	/** Whether it is there at all, in a trash or on a storage out of reach too: false once deleted for good */
	public function exists(int $fileId): bool {
		return $this->files->getByFileId($fileId) !== null;
	}

	/**
	 * Whether it is there while its storage does not answer, so that finding
	 * nobody who reaches it says nothing about who may. Nextcloud then leaves
	 * the storage out of everyone's mounts. A file in a trash is not out of
	 * reach: its storage answers.
	 */
	public function outOfReach(int $fileId): bool {
		$file = $this->files->getByFileId($fileId);
		// It answers whoever of those it is mounted for still finds its top
		foreach ($file === null ? [] : $this->mounts->getMountsForStorageId($file->getStorageId()) as $mount) {
			$uid = $mount->getUser()->getUID();
			// Of a storage as a whole Nextcloud also names accounts that are gone, of a file it does not
			if ($this->users->userExists($uid) && (self::isHome($mount) || $this->nodeFor($uid, $mount->getRootId()) !== null)) {
				return false;
			}
		}
		return $file !== null;
	}

	/**
	 * Whether it is among the files of a disabled account: Nextcloud hides what
	 * that shares until it is enabled again, so finding nobody else who reaches
	 * it says nothing about who may.
	 */
	public function isHidden(int $fileId): bool {
		$owner = $this->ownerOf($fileId);
		return $owner !== null && $this->users->get($owner)?->isEnabled() === false;
	}

	/**
	 * The node as its owner has it, not as a share of it; where nobody owns
	 * it, as someone who reaches it does, the request's own user if they do.
	 * ponytail: tries one user after the other there; ask for one mount per storage if hundreds of them ever slow a scan down during an outage,
	 * and the group folder for its writers if hundreds of readers ever slow a lock down
	 *
	 * @param bool $writable only through someone who may write it
	 * @return ?Node null in the trash or out of everyone's reach
	 */
	public function node(int $fileId, bool $writable = false): ?Node {
		$uids = [];
		foreach ($this->mounts->getMountsForFileId($fileId) as $mount) {
			$uid = $mount->getUser()->getUID();
			if (self::isHome($mount)) {
				$uids = [$uid];
				break;
			}
			$uids[] = $uid;
		}
		$own = $this->session->getUser()?->getUID();
		if ($own !== null && in_array($own, $uids, true)) {
			array_unshift($uids, $own);
		}
		foreach (array_unique($uids) as $uid) {
			$node = $this->nodeFor((string)$uid, $fileId);
			if ($node !== null && (!$writable || Access::canWrite($node))) {
				return $node;
			}
		}
		return null;
	}

	/** The node in the trash of the one whose home it was in; null where it is in none, or in a group folder's */
	public function inTrash(int $fileId): ?Node {
		$uid = $this->homeOf($fileId);
		return $uid === null ? null : Access::reached(fn () => $this->root->getFirstNodeByIdInPath($fileId, "/$uid/files_trashbin"));
	}

	/** The node as this person has it among their files; null in the trash, where an external storage does not answer or takes no login, or without such an account */
	public function nodeFor(string $uid, int $fileId): ?Node {
		try {
			$node = Access::nodeIn($this->root->getUserFolder($uid), $fileId);
		} catch (NoUserException) {
			return null;
		}
		// Nextcloud, asked for a node in /<uid>/files, also takes one from /<uid>/files_trashbin that it has seen before
		return $node !== null && Access::isOwnersCopy($node) ? $node : null;
	}

	private static function isHome(ICachedMountInfo $mount): bool {
		return $mount->getMountPoint() === '/' . $mount->getUser()->getUID() . '/';
	}
}
