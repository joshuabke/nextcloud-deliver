<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCA\Deliver\Db\Version;
use OCA\Deliver\Db\VersionMapper;
use OCA\Files_Trashbin\Trash\ITrashManager;
use OCP\App\IAppManager;
use OCP\Config\IUserConfig;
use OCP\Files\File;
use OCP\Files\IRootFolder;
use OCP\IAppConfig;
use OCP\IUserManager;
use OCP\Server;
use Psr\Log\LoggerInterface;

/**
 * The files of a Project's Versions, which a Member may send to the trash of
 * Files as a whole when the job is done (ADR 0015). Whatever else lies in its
 * folder is none of Deliver's.
 */
class ProjectFiles {
	public function __construct(
		private VersionMapper $versions,
		private IRootFolder $root,
		private IAppManager $apps,
		private IUserManager $users,
		private FileLock $fileLock,
		private IUserConfig $userConfig,
		private IAppConfig $appConfig,
		private GroupFolders $groupFolders,
		private LoggerInterface $logger,
	) {
	}

	/** Whether there is a trash to send them to: without it Files deletes for good at once */
	public function trashAvailable(string $uid): bool {
		return $this->apps->isEnabledForUser('files_trashbin', $this->users->get($uid));
	}

	/**
	 * What sending them to the trash would take, asked before it is done.
	 *
	 * @return array{trash: bool, count: int, size: int, kept: list<string>, unseen: int} whether there is a trash; how many files would go and their bytes; the names of those that stay, as this Member may not delete them or the trash does not take them, and how many more they cannot open
	 */
	public function summary(string $uid, int $projectId): array {
		[$files, $kept, $unseen] = $this->sort($uid, $projectId);
		return [
			'trash' => $this->trashAvailable($uid),
			'count' => count($files),
			'size' => array_sum(array_map(static fn (File $file) => (int)$file->getSize(), $files)),
			'kept' => array_map(static fn (File $file) => $file->getName(), $kept),
			'unseen' => $unseen,
		];
	}

	/**
	 * Sends every file this Member may delete to the trash. Once one does not
	 * go after all, the others stay too: Nextcloud's trash then takes nothing
	 * more in the same request, and Files would delete them for good.
	 *
	 * @return list<string> the names of those that did not go
	 */
	public function trash(string $uid, int $projectId): array {
		$files = $this->sort($uid, $projectId)[0];
		foreach ($files as $index => $file) {
			try {
				$this->toTrash($file);
			} catch (\Throwable $e) {
				$this->logger->warning('Deliver could not send a file of Project ' . $projectId . ' to the trash', ['exception' => $e]);
				return array_map(static fn (File $left) => $left->getName(), array_slice($files, $index));
			}
		}
		return [];
	}

	/**
	 * Sends one file to the trash, asked with goesToTrash() before
	 *
	 * @throws \Throwable Files did not let it go
	 */
	public function toTrash(File $file): void {
		$path = $file->getPath();
		$file->delete();
		// Files can fail to delete one without a word
		if ($this->root->nodeExists($path)) {
			throw new \RuntimeException('The file is still there');
		}
	}

	/**
	 * Brings these files back from the trash of Files where this Member's own
	 * trash holds them, as Files' own restore does (ADR 0025). A file in
	 * somebody else's trash stays there for its owner to restore; one that
	 * does not come back is left to them as well.
	 *
	 * @param list<int> $fileIds
	 */
	public function untrash(string $uid, array $fileIds): void {
		$user = $this->users->get($uid);
		if ($fileIds === [] || $user === null || !$this->trashAvailable($uid)) {
			return;
		}
		$wanted = array_flip($fileIds);
		$trash = Server::get(ITrashManager::class);
		foreach ($trash->listTrashRoot($user) as $item) {
			if (!isset($wanted[$item->getId()])) {
				continue;
			}
			try {
				$trash->restoreItem($item);
			} catch (\Throwable $e) {
				$this->logger->warning('Deliver could not restore a file from the trash', ['exception' => $e]);
			}
		}
	}

	/** @return array{0: list<File>, 1: list<File>, 2: int} the files this Member may send to the trash, those they may not, and how many they cannot open; none that is in the trash already */
	private function sort(string $uid, int $projectId): array {
		$home = $this->root->getUserFolder($uid);
		$deletable = $kept = [];
		$unseen = 0;
		foreach ($this->versions->findByProject($projectId) as $version) {
			if ($version->getState() !== Version::STATE_READY) {
				continue;
			}
			$file = $home->getFirstNodeById($version->getFileId());
			if (!$file instanceof File) {
				$unseen++;
			} elseif ($this->goesToTrash($file, $uid)) {
				$deletable[] = $file;
			} else {
				$kept[] = $file;
			}
		}
		return [$deletable, $kept, $unseen];
	}

	/** Whether deleting the file as this Member puts it into the trash of Files, which has to be there (trashAvailable()): they may delete it, nobody else has locked it and the trash has room for it */
	public function goesToTrash(File $file, string $uid): bool {
		return self::deletable($file) && !$this->fileLock->heldByAnother($file, $uid) && $this->fitsTheTrash($file, $uid);
	}

	/**
	 * Files deletes for good at once what is as large as the size an admin or
	 * its owner set for their trash, and what lies on another storage and is
	 * as large as the room their quota leaves: the trash is in their home, so
	 * it is copied there, while a file of their home only moves.
	 */
	private function fitsTheTrash(File $file, string $uid): bool {
		// A group folder keeps a trash of its own, which knows neither limit
		if ($this->groupFolders->takesTrashOf($file)) {
			return true;
		}
		$owner = $file->getOwner()?->getUID() ?? $uid;
		$home = $this->root->getUserFolder($owner);
		if ($file->getMountPoint()->getNumericStorageId() !== $home->getMountPoint()->getNumericStorageId()) {
			// Negative or none where Files does not know it or sets no limit
			$free = $home->getFreeSpace();
			if (is_numeric($free) && $free >= 0 && $file->getSize() >= $free) {
				return false;
			}
		}
		$limit = $this->userConfig->getValueString($owner, 'files_trashbin', 'trashbin_size', '-1');
		if (!is_numeric($limit) || $limit < 0) {
			$limit = $this->appConfig->getValueString('files_trashbin', 'trashbin_size', '-1');
		}
		return !is_numeric($limit) || $limit < 0 || $file->getSize() < $limit;
	}

	/** Not a file shared with them on its own: deleting that takes it from their Files alone and leaves it where it is */
	private static function deletable(File $file): bool {
		return $file->isDeletable() && $file->getInternalPath() !== '';
	}
}
