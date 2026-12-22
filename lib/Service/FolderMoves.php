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
 * Project stays with whom it was unless who has its folder now managed it, or
 * it is back where it was. Moved by somebody with less than Manage, they and
 * in whose files it lands keep what they had as an entry of their own. Who has
 * Manage may give access, and once the folder is away moving it on or back
 * writes no entries. Only back where nobody owns it, whoever holds a file of
 * the Project of their own keeps the level they have there, as the files left
 * in it may later tell whose it becomes (ADR 0016).
 */
class FolderMoves {
	/** @var array<int, array{into: ?string, place: ?int, by: ?string, projects: list<array{project: Project, owner: ?string, folder: bool, away: bool, from: int, had: array<string, Grant>}>}> what is on its way, by its file id */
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
		$projects = [];
		foreach ($this->projects->findWithin($entry->getStorageId(), $entry->getPath()) as [$project, $folder]) {
			$owner = $this->access->ownerOf($project);
			if (!$folder && $owner !== null) {
				// Only where nobody has the Project do its files tell whose it becomes (Access::heirOf())
				continue;
			}
			$had = $this->had($people, $project);
			$away = $this->access->isTaken($project);
			$from = ($away ? $project->getTakenFrom() : null) ?? $this->home->placeOf($node->getId()) ?? 0;
			$projects[] = ['project' => $project, 'owner' => $owner, 'folder' => $folder, 'away' => $away, 'from' => $from, 'had' => $had];
		}
		if ($projects !== []) {
			$this->moving[$node->getId()] = ['into' => $into, 'place' => $place, 'by' => $this->actor(), 'projects' => $projects];
		}
	}

	/** After the move */
	public function arrived(int $fileId): void {
		['into' => $into, 'place' => $place, 'by' => $by, 'projects' => $projects] = $this->taken($fileId);
		foreach ($projects as ['project' => $project, 'owner' => $owner, 'folder' => $folder, 'away' => $away, 'from' => $from, 'had' => $had]) {
			if (!$away && $by !== null && !$had[$by]->manages()) {
				$this->keep($project, $owner, $had);
			}
			if ($folder) {
				// Where nobody owns it, whoever moved it decides that its Members there run the Project; of one that was nobody's, those where it was do anyway
				$whose = $into ?? $by;
				$rightly = $whose === null || $whose === $owner || $had[$whose]->manages() || ($owner === null && $into === null && $place === $from);
				$project->setOwnerUid(($rightly ? $into : $owner) ?? '');
				$project->setTakenFrom($rightly ? null : $from);
				$project->setGivenTo(!$rightly && $owner !== null && $by !== null && $had[$by]->manages() ? $into : null);
				$this->projects->update($project);
				$this->access->forget($project);
				if ($away && $rightly && $into === null) {
					$holders = array_map($this->home->homeOf(...), $this->versions->fileIdsOf($project->getId()));
					$this->keep($project, null, $this->had($holders, $project));
				}
			}
		}
	}

	/** After it went to a trash, which notes nothing on the Project: once it is back from their own, it is among their files, whoever deleted it */
	public function arrivedInTrash(int $fileId): void {
		foreach ($this->taken($fileId)['projects'] as ['project' => $project, 'owner' => $owner, 'away' => $away, 'had' => $had]) {
			if (!$away) {
				$this->keep($project, $owner, array_filter($had, fn (int|string $uid) => $this->home->isInHomeOf((string)$uid, $fileId), ARRAY_FILTER_USE_KEY));
			}
		}
	}

	/** @return array{into: ?string, place: ?int, by: ?string, projects: list<array{project: Project, owner: ?string, folder: bool, away: bool, from: int, had: array<string, Grant>}>} */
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
