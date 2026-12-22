<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OC\User\NoUserException;
use OCP\Files\Cache\IFileAccess;
use OCP\Files\Config\ICachedMountFileInfo;
use OCP\Files\Config\ICachedMountInfo;
use OCP\Files\Config\IUserMountCache;
use OCP\Files\IRootFolder;
use OCP\Files\Node;
use OCP\IUserManager;
use OCP\IUserSession;

/**
 * Where a file or folder lies, whoever asks, and what it means that it is not
 * found: a request finds files only through the mounts of its own user, and a
 * storage that does not answer shows none, while Nextcloud's file cache and
 * mount cache know every user's. The one place that tells deleted for good
 * and out of everyone's reach apart, before anything is forgotten or deleted.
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
			if ($this->users->userExists($uid) && (self::isHome($mount) || $this->nodeFor($uid, $mount->getRootId()) !== null)) {
				return false;
			}
		}
		return $file !== null;
	}

	/**
	 * The node as its owner has it, not as a share of it; where nobody owns
	 * it, as someone who reaches it does, the request's own user if they do.
	 * ponytail: tries one user after the other there; ask for one mount per storage if hundreds of them ever slow a scan down during an outage
	 *
	 * @return ?Node null in the trash or out of everyone's reach
	 */
	public function node(int $fileId): ?Node {
		$uids = [];
		foreach ($this->mountsOf($fileId) as $mount) {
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
			if ($node !== null) {
				return $node;
			}
		}
		return null;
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

	/** @return list<ICachedMountFileInfo> where Nextcloud knows it to be mounted, not for an account that is gone, whose mounts it may still know */
	private function mountsOf(int $fileId): array {
		return array_values(array_filter($this->mounts->getMountsForFileId($fileId), fn (ICachedMountInfo $mount) => $this->users->userExists($mount->getUser()->getUID())));
	}

	private static function isHome(ICachedMountInfo $mount): bool {
		return $mount->getMountPoint() === '/' . $mount->getUser()->getUID() . '/';
	}
}
