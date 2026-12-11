<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCA\Deliver\Db\Version;
use OCA\Deliver\Db\VersionMapper;
use OCP\App\IAppManager;
use OCP\Files\File;
use OCP\Files\IRootFolder;
use OCP\IUserManager;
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
	 * @return array{trash: bool, count: int, size: int, kept: list<string>, unseen: int} whether there is a trash; how many files would go and their bytes; the names of those this Member may not delete, and how many more they cannot open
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
	 * Sends every file this Member may delete to the trash. One that does not
	 * go after all stays and holds up none of the others.
	 *
	 * @return list<string> the names of those that did not go
	 */
	public function trash(string $uid, int $projectId): array {
		$failed = [];
		foreach ($this->sort($uid, $projectId)[0] as $file) {
			[$name, $path] = [$file->getName(), $file->getPath()];
			try {
				$file->delete();
				// Files can fail to delete one without a word
				if ($this->root->nodeExists($path)) {
					throw new \RuntimeException('The file is still there');
				}
			} catch (\Throwable $e) {
				$this->logger->warning('Deliver could not send a file of Project ' . $projectId . ' to the trash', ['exception' => $e]);
				$failed[] = $name;
			}
		}
		return $failed;
	}

	/** @return array{0: list<File>, 1: list<File>, 2: int} the files this Member may delete, those they may not, and how many they cannot open; none that is in the trash already */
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
			} elseif (self::deletable($file) && !$this->fileLock->heldByAnother($file, $uid)) {
				$deletable[] = $file;
			} else {
				$kept[] = $file;
			}
		}
		return [$deletable, $kept, $unseen];
	}

	/** Not a file shared with them on its own: deleting that takes it from their Files alone and leaves it where it is */
	private static function deletable(File $file): bool {
		return $file->isDeletable() && $file->getInternalPath() !== '';
	}
}
