<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCA\Deliver\Db\MemberMapper;
use OCA\Deliver\Db\Project;
use OCA\Deliver\Db\ProjectMapper;
use OCA\Deliver\Db\VersionMapper;
use OCP\Files\Cache\IFileAccess;
use OCP\Files\Node;
use OCP\Files\NotFoundException;
use OCP\IUserSession;

/**
 * A Folder Project's folder, or files of it, moved to somebody else or from
 * where nobody owns them: Files then lets whoever has them now write them, and
 * nobody can tell afterwards what they had. So it is noted as it happens: the
 * Project stays with whom it was unless who has its folder now managed it.
 * Taken by somebody with less than Manage, they and in whose files it lands
 * keep what they had as an entry of their own; moving it on or back writes no
 * more of them. Who has Manage may take or give it, and where the folder lay
 * before it first went away is noted too: back there the Project is its
 * folder's owner's as before, unless somebody without Manage put it there
 * after somebody with Manage had moved it. Only back where nobody owns it, whoever holds a file of the Project of their own
 * keeps the level they have there, as the files left in it may later tell
 * whose it becomes (ADR 0016).
 */
class FolderMoves {
	/** @var array<int, array{into: ?string, place: ?int, by: ?string, projects: list<array{project: Project, owner: ?string, folder: bool, taken: bool, home: ?int, last: ?int, had: array<string, Grant>}>}> what is on its way, by its file id */
	private array $moving = [];

	public function __construct(
		private ProjectMapper $projects,
		private MemberMapper $members,
		private VersionMapper $versions,
		private Access $access,
		private FileHome $home,
		private IFileAccess $files,
		private IUserSession $session,
	) {
	}

	/**
	 * Before a rename or a move, most of which end here: within a home, a share
	 * or a Team folder it changes nothing (with advanced permissions in there,
	 * only who writes a folder moves it), and a share or storage as a whole
	 * only gets another name.
	 */
	public function leaves(Node $node, Node $target): void {
		if ($node->getInternalPath() === '') {
			return;
		}
		try {
			$into = $target->getParent();
		} catch (NotFoundException) {
			// Nextcloud refuses it itself
			return;
		}
		if ($node->getMountPoint()->getMountPoint() !== $into->getMountPoint()->getMountPoint()) {
			$to = $this->home->ownerOf($into->getId());
			$this->note($node, [$to, $this->actor()], $to, $this->home->placeOf($into->getId()));
		}
	}

	/** Before it goes to a trash: what nobody owns goes to that of whoever deletes it or shared it on, unless a Team folder keeps its own */
	public function leavesForTrash(Node $node): void {
		if ($this->home->ownerOf($node->getId()) === null) {
			$this->note($node, [$this->actor(), $node->getOwner()?->getUID()]);
		}
	}

	/**
	 * @param list<?string> $people who may have more of it afterwards
	 * @param ?string $into in whose files it lands
	 * @param ?int $place where that is (FileHome::placeOf())
	 */
	private function note(Node $node, array $people, ?string $into = null, ?int $place = null): void {
		$entry = $this->files->getByFileId($node->getId());
		if ($entry === null) {
			return;
		}
		$here = $this->home->placeOf($node->getId());
		$projects = [];
		foreach ($this->projects->findWithin($entry->getStorageId(), $entry->getPath()) as [$project, $folder]) {
			$owner = $this->access->ownerOf($project);
			if (!$folder && $owner !== null) {
				// Only where nobody has the Project do its files tell whose it becomes (Access::heirOf())
				continue;
			}
			$taken = $this->access->isTaken($project);
			$projects[] = [
				'project' => $project,
				'owner' => $owner,
				'folder' => $folder,
				'taken' => $taken,
				// Noted the first time alone, as a stop on the way is none. Handed over to somebody who may not have the Project, it has none
				'home' => $project->getTakenFrom() ?? ($taken ? null : $here),
				'last' => $taken ? $project->getLastPlace() : $here,
				'had' => $this->had($people, $project),
			];
		}
		if ($projects !== []) {
			$this->moving[$node->getId()] = ['into' => $into, 'place' => $place, 'by' => $this->actor(), 'projects' => $projects];
		}
	}

	/** After the move */
	public function arrived(int $fileId): void {
		['into' => $into, 'place' => $place, 'by' => $by, 'projects' => $projects] = $this->taken($fileId);
		foreach ($projects as ['project' => $project, 'owner' => $owner, 'folder' => $folder, 'taken' => $taken, 'home' => $home, 'last' => $last, 'had' => $had]) {
			$manages = $by !== null && $had[$by]->manages();
			if (!$manages && $by !== null && !$taken) {
				$this->keep($project, $owner, $had);
			}
			if ($folder) {
				// Where nobody owns it, whoever moved it decides that its Members there run the Project; of one that was nobody's, those where it was do anyway
				$whose = $into ?? $by;
				$rightly = $whose === null || $whose === $owner || $had[$whose]->manages() || ($owner === null && $into === null && $place === $last)
					// Whose place it first was has it again from who manages it by now, but not from anybody else
					|| ($manages && $place === $home);
				$back = $rightly && $place !== null && $place === $home;
				$project->setOwnerUid(($rightly ? $into : $owner) ?? '');
				$project->setTaken(!$rightly);
				$project->setTakenFrom($back ? null : $home);
				$project->setLastPlace(match (true) {
					$back => null,
					$rightly, $manages && $owner !== null => $place,
					default => $last,
				});
				$this->projects->update($project);
				if ($back && $manages && $into !== null && ($this->access->entries($project)[MemberMapper::key(MemberMapper::USER, $into)] ?? null)?->manages() === false) {
					// Given back, it is theirs though less was set for them meanwhile. Manage stays, as they may need it where nobody owns the folder
					$this->members->remove($project->getId(), MemberMapper::USER, $into);
				}
				$this->access->forget($project);
				if ($taken && $rightly && $into === null) {
					$holders = array_map($this->home->homeOf(...), $this->versions->fileIdsOf($project->getId()));
					$this->keep($project, null, $this->had($holders, $project));
				}
			}
		}
	}

	/** After it went to a trash, which leaves the Project whose it is: once restored among their own files it is with them, whoever deleted it, so where it was is noted now */
	public function arrivedInTrash(int $fileId): void {
		$projects = $this->taken($fileId)['projects'];
		if ($projects === [] || $this->home->homeOf($fileId) === null) {
			return;
		}
		foreach ($projects as ['project' => $project, 'owner' => $owner, 'folder' => $folder, 'taken' => $taken, 'home' => $home, 'last' => $last, 'had' => $had]) {
			if (!$taken) {
				$this->keep($project, $owner, array_filter($had, fn (int|string $uid) => $this->home->isInHomeOf((string)$uid, $fileId), ARRAY_FILTER_USE_KEY));
			}
			if ($folder) {
				$project->setTakenFrom($home);
				$project->setLastPlace($last);
				$this->projects->update($project);
			}
		}
	}

	/** After it was restored from a trash */
	public function restored(Node $node): void {
		$entry = $this->files->getByFileId($node->getId());
		foreach ($entry === null ? [] : $this->projects->findWithin($entry->getStorageId(), $entry->getPath()) as [$project, $folder]) {
			if ($folder) {
				$this->settle($project);
			}
		}
	}

	/** Looks where the folder of a Project is that went away, as not everything that brings it back tells of a move. Not to be asked while it is in a trash */
	public function settle(Project $project): void {
		$folderId = $project->getFolderId();
		if ($folderId === null || ($project->getTakenFrom() === null && $project->getTaken() !== true)) {
			return;
		}
		$taken = $this->access->isTaken($project);
		$project->setOwnerUid($this->access->ownerOf($project) ?? '');
		$project->setTaken($taken);
		if (!$taken && $this->home->placeOf($folderId) === $project->getTakenFrom()) {
			$project->setTakenFrom(null);
			$project->setLastPlace(null);
		}
		$this->projects->update($project);
		$this->access->forget($project);
	}

	/** @return array{into: ?string, place: ?int, by: ?string, projects: list<array{project: Project, owner: ?string, folder: bool, taken: bool, home: ?int, last: ?int, had: array<string, Grant>}>} */
	private function taken(int $fileId): array {
		$moved = $this->moving[$fileId] ?? ['into' => null, 'place' => null, 'by' => null, 'projects' => []];
		unset($this->moving[$fileId]);
		return $moved;
	}

	/**
	 * @param array<?string> $people
	 * @return array<string, Grant> what each of them has now
	 */
	private function had(array $people, Project $project): array {
		$had = [];
		foreach (array_unique(array_filter($people, is_string(...))) as $uid) {
			$had[$uid] = $this->access->holds($uid, $project);
		}
		return $had;
	}

	/** @param array<string, Grant> $had */
	private function keep(Project $project, ?string $owner, array $had): void {
		foreach ($had as $uid => $grant) {
			$uid = (string)$uid;
			if ($uid !== $owner && !$grant->manages() && !isset($this->access->entries($project)[MemberMapper::key(MemberMapper::USER, $uid)])) {
				$this->members->set($project->getId(), MemberMapper::USER, $uid, $grant);
			}
		}
		$this->access->forget($project);
	}

	private function actor(): ?string {
		return $this->session->getUser()?->getUID();
	}
}
