<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCA\Deliver\Db\MemberMapper;
use OCA\Deliver\Db\Project;
use OCA\Deliver\Db\ProjectMapper;
use OCA\Deliver\Db\Version;
use OCA\Deliver\Db\VersionMapper;
use OCP\Constants;
use OCP\Files\Cache\IFileAccess;
use OCP\Files\Config\IUserMountCache;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\Node;
use OCP\Files\NotFoundException;
use OCP\IGroupManager;
use OCP\IL10N;
use OCP\IUserManager;
use OCP\Share\IManager as IShareManager;
use OCP\Share\IShare;
use Psr\Log\LoggerInterface;

/**
 * A Project's Members as a Member with Manage sees and sets them (ADR 0016):
 * everyone who can open one of its files as Files grants it, people and
 * groups, each with what a Member with Manage set for them, if anything, and
 * what they have as a result. A person or group who no longer reaches any of
 * them stays listed while a Member with Manage has set something for them
 * (`reaches` false), so the entry, which keeps applying, can be seen and reset.
 */
class ProjectMembers {
	public const NEWCOMERS = [Project::NEWCOMERS_FILES, Grant::VIEW, Grant::NONE];

	public function __construct(
		private ProjectService $projects,
		private ProjectMapper $projectMapper,
		private Access $access,
		private MemberMapper $entries,
		private VersionMapper $versions,
		private IShareManager $shares,
		private IGroupManager $groups,
		private IUserManager $users,
		private IUserMountCache $mounts,
		private FileHome $home,
		private IFileAccess $files,
		private GroupFolders $groupFolders,
		private IL10N $l,
		private LoggerInterface $logger,
	) {
	}

	/**
	 * @return list<array<string, mixed>> the owner first, then groups, then people by name
	 * @throws NotFoundException the Project is out of reach
	 * @throws AccessDeniedException they do not manage it
	 */
	public function list(string $uid, int $id): array {
		return $this->rows($this->projects->editable($uid, $id)[0]);
	}

	/**
	 * Sets what a person or a group has in the Project, never above what the
	 * Member setting it has themselves, but for the switches where nobody owns
	 * the Project: there they are with whoever manages it (ADR 0016).
	 *
	 * @return array<string, mixed> the row as it is now
	 * @throws AccessDeniedException the owner, or a switch the Member does not have themselves
	 * @throws InvalidRequestException an unknown level, a missing person or group, or Share where Files lets them reshare nothing
	 * @throws ProjectConflictException the last Member with Manage of a group folder
	 */
	public function set(string $uid, int $id, string $type, string $principal, string $level, bool $share, bool $approve): array {
		[$project] = $this->projects->editable($uid, $id);
		if (!in_array($level, Grant::LEVELS, true)) {
			throw new InvalidRequestException('A level is ' . implode(', ', Grant::LEVELS));
		}
		$grant = new Grant($level, $share, $approve);
		$row = $this->row($project, $type, $principal);
		$this->assertNotAboveOwn($uid, $project, $type, $principal, $grant);
		if ($grant->share && !$row['canShare']) {
			throw new InvalidRequestException('Files does not let them share this');
		}
		$this->store($uid, $project, $type, $principal, $grant);
		return $this->row($project, $type, $principal);
	}

	/**
	 * Who reaches the Project in Files and manages it by an entry, noted as
	 * it is archived or deleted: once its files are gone they keep an Archived
	 * Project in sight (ADR 0024) and may restore a Deleted one (ADR 0015).
	 *
	 * @return list<string> user ids
	 */
	public function keepers(Project $project): array {
		if (array_filter($this->access->entries($project), static fn (Grant $grant) => $grant->manages()) === []) {
			return [];
		}
		[$users, $groups] = $this->reachers($project);
		foreach (array_keys($groups) as $gid) {
			foreach ($this->groups->get((string)$gid)?->getUsers() ?? [] as $user) {
				$users[$user->getUID()] = true;
			}
		}
		return array_values(array_filter(
			array_map('strval', array_keys($users)),
			fn (string $uid) => $this->access->managesByEntry($uid, $project),
		));
	}

	/**
	 * Before something in Files is deleted, to the trash or for good: Files
	 * tells for the last time who still reaches the Deleted and Archived
	 * Projects with files in it.
	 */
	public function leaves(Node $node): void {
		$entry = $this->files->getByFileId($node->getId());
		foreach ($entry === null ? [] : $this->projectMapper->findWithin($entry->getStorageId(), $entry->getPath()) as [$project]) {
			$this->dropLostKeepers($project);
		}
	}

	/**
	 * Whoever Files took the Project from while it still told is no keeper of
	 * it any more; what is out of reach, hidden with its owner's disabled
	 * account, or a folder with somebody who may not have the Project, takes
	 * nothing from anyone.
	 */
	private function dropLostKeepers(Project $project): void {
		// Asked first: of an archive with nothing left in Files nobody has to be looked at
		if ($project->keepers() === [] || !$this->access->filesTell($project)) {
			return;
		}
		$keepers = array_filter($project->keepers(), fn (string $uid) => $this->opensAny($uid, $project));
		if (count($keepers) === count($project->keepers())) {
			return;
		}
		[$nodes, $complete] = $this->nodes($project);
		if ($complete && !$this->access->isTaken($project) && array_filter($nodes, fn (Node $node) => $this->home->isHidden($node->getId())) === []) {
			$project->setKeepers($keepers);
			$this->projectMapper->update($project);
		}
	}

	/** For the periodic scan: whoever lost access to a Project since is forgotten in it, as listing its Members does */
	public function forgetLostAll(): void {
		foreach ($this->projectMapper->findAll() as $project) {
			// One that fails waits for the next run, and holds up neither the others nor what the scan does next
			try {
				if ($project->isClosed()) {
					$this->dropLostKeepers($project);
				} else {
					$this->rows($project);
				}
			} catch (\Throwable $e) {
				$this->logger->error('Could not look at the Members of Project ' . $project->getId(), ['exception' => $e]);
			}
		}
	}

	/**
	 * Takes back what was set for them: they have what Files gives them again.
	 * That may be Approve, on a single file too, and Share by the entry of
	 * another group, so where somebody owns the Project it takes Approve of
	 * one's own, and Share where another group's entry has it (ADR 0016).
	 *
	 * @throws AccessDeniedException the owner, or a switch the Member needs for it
	 * @throws ProjectConflictException the last Member with Manage of a group folder
	 */
	public function reset(string $uid, int $id, string $type, string $principal): array {
		[$project] = $this->projects->editable($uid, $id);
		if ($this->access->ownerOf($project) !== null) {
			$mine = $this->access->grantFor($uid, $project);
			if (!$mine->approve) {
				throw new AccessDeniedException($this->l->t('You need Approve yourself to reset this, as Files may give it. Set a level and the switches instead.'));
			}
			if (!$mine->share && $this->anotherGroupShares($project, MemberMapper::key($type, $principal))) {
				throw new AccessDeniedException($this->l->t('You need Share yourself to reset this, as a group here has it. Set a level and the switches instead.'));
			}
		}
		$this->row($project, $type, $principal);
		$this->store($uid, $project, $type, $principal, null);
		return $this->row($project, $type, $principal);
	}

	/**
	 * A Project's settings in one go, the newcomers setting among them: the
	 * Members' side of it is kept here, the rest by ProjectService.
	 *
	 * @param array{accent?: ?string, theme?: ?string, background?: mixed, tint?: ?int, grain?: ?int} $look the look of its Review Links (Branding::setLook)
	 * @return array<string, mixed> the Project as it is now
	 * @throws InvalidRequestException a setting that does not apply
	 * @throws ProjectConflictException newcomers, while a storage of the Project does not answer
	 */
	public function updateSettings(
		string $uid,
		int $id,
		?string $newcomers = null,
		?bool $autoIntake = null,
		?bool $allowOlder = null,
		?int $fpsNum = null,
		?int $fpsDen = null,
		?string $timecodeMode = null,
		?string $name = null,
		?bool $lockFiles = null,
		?bool $keepOutdated = null,
		array $look = [],
	): array {
		if ($newcomers !== null && !in_array($newcomers, self::NEWCOMERS, true)) {
			throw new InvalidRequestException('Newcomers start with ' . implode(', ', self::NEWCOMERS));
		}
		if ($newcomers !== null) {
			$this->assertMembersKnown($this->projects->editable($uid, $id)[0], $newcomers);
		}
		// The rest is checked before anything is saved, so the newcomers go last: a refused setting leaves them as they were
		$settings = $this->projects->updateSettings($uid, $id, $autoIntake, $allowOlder, $fpsNum, $fpsDen, $timecodeMode, $name, $lockFiles, $keepOutdated, $look);
		if ($newcomers === null) {
			return $settings;
		}
		$this->setNewcomers($uid, $id, $newcomers);
		return ['newcomers' => $newcomers] + $settings;
	}

	/**
	 * Whoever reaches only what is out of reach for now, such as with the folder
	 * in a trash, taken by somebody or on a storage that does not answer, would
	 * go unnoted as the setting changes, and be a newcomer once it is back.
	 *
	 * @throws ProjectConflictException
	 */
	private function assertMembersKnown(Project $project, string $newcomers): void {
		if ($project->newcomersSetting() === $newcomers || $this->reachers($project)[2]) {
			return;
		}
		$folderId = $project->getFolderId();
		if ($this->folderTells($project) || ($folderId !== null && $this->home->outOfReach($folderId))) {
			throw new ProjectConflictException($this->l->t('Some files of this Project are on a storage Deliver cannot reach, so it cannot tell who its Members are. This setting stays as it is until Deliver reaches them or the Project no longer holds them.'));
		}
		throw new ProjectConflictException($this->l->t('The folder of this Project is out of reach for its Members now, so Deliver cannot tell what Files gives them. Try again once it is back.'));
	}

	/**
	 * What someone newly given access in Files starts with. A change reaches
	 * only people who come after it: everyone who is a Member now is noted
	 * first, under the setting they have had so far, and nobody gets an entry.
	 */
	private function setNewcomers(string $uid, int $id, string $newcomers): void {
		[$project] = $this->projects->editable($uid, $id);
		if ($project->newcomersSetting() === $newcomers) {
			return;
		}
		foreach ($this->rows($project) as $row) {
			if ($row['reaches']) {
				$this->access->see($project, $row['type'], $row['id']);
			}
		}
		$project->setNewcomers($newcomers === Project::NEWCOMERS_FILES ? null : $newcomers);
		$this->projectMapper->update($project);
	}

	/**
	 * Never above their own (ADR 0016): refuses an entry by which anyone would
	 * get Share or Approve from a Member without it. Every Member is looked at
	 * as they would be then, as a group's entry decides for its people too. A
	 * switch somebody has already stays, and where nobody owns the Project both
	 * may be given, as no owner could give them back.
	 *
	 * @throws AccessDeniedException
	 */
	private function assertNotAboveOwn(string $uid, Project $project, string $type, string $principal, Grant $grant): void {
		$mine = $this->access->grantFor($uid, $project);
		if (($mine->share && $mine->approve) || $this->access->ownerOf($project) === null) {
			return;
		}
		$had = [];
		foreach ($this->rows($project) as $row) {
			$had[MemberMapper::key($row['type'], $row['id'])] = $row;
		}
		foreach ($this->access->supposing($project, MemberMapper::key($type, $principal), $grant, fn () => $this->rows($project)) as $row) {
			$before = $had[MemberMapper::key($row['type'], $row['id'])] ?? ['share' => false, 'approve' => false];
			if (($row['share'] && !$before['share'] && !$mine->share) || ($row['approve'] && !$before['approve'] && !$mine->approve)) {
				throw new AccessDeniedException($this->l->t('You cannot give what you do not have yourself.'));
			}
		}
	}

	private function anotherGroupShares(Project $project, string $key): bool {
		return array_filter(
			$this->access->entries($project),
			static fn (Grant $grant, string $of) => $grant->share && $of !== $key && str_starts_with($of, MemberMapper::GROUP . '/'),
			ARRAY_FILTER_USE_BOTH,
		) !== [];
	}

	/** Whether Files tells who reaches the Project's folder: not while that is in a trash, out of reach, with somebody who may not have the Project or hidden with its owner's account, all of which may pass */
	private function folderTells(Project $project): bool {
		$folderId = $project->getFolderId();
		return !$this->access->isTaken($project)
			&& ($folderId === null || !$this->home->exists($folderId) || ($this->home->node($folderId) !== null && !$this->home->isHidden($folderId)));
	}

	/**
	 * @param ?Grant $grant what to set for them; null takes back what was set
	 * @throws AccessDeniedException the owner, or somebody the Project would go to by it, as its folder is theirs, unless its owner does it
	 */
	private function store(string $uid, Project $project, string $type, string $principal, ?Grant $grant): void {
		$owner = $this->access->ownerOf($project);
		if ($type === MemberMapper::USER && $owner === $principal) {
			throw new AccessDeniedException('The owner of a Project keeps Manage, Share and Approve');
		}
		if ($owner !== null && $owner !== $uid && $this->access->supposing($project, MemberMapper::key($type, $principal), $grant, fn () => $this->access->ownerOf($project)) !== $owner) {
			throw new AccessDeniedException($this->l->t('The folder of this Project is theirs now, so this would give them the Project. Only its owner can do that.'));
		}
		// To put back if the change leaves a group folder without Manage
		$before = $this->entry($project, $type, $principal);
		if ($grant === null) {
			$this->entries->remove($project->getId(), $type, $principal);
		} else {
			$this->entries->set($project->getId(), $type, $principal, $grant);
		}
		$this->access->forget($project);
		// A group folder has no owner, so someone must stay who manages it
		if ($this->access->ownerOf($project) === null && !$this->managed($project)) {
			if ($before === null) {
				$this->entries->remove($project->getId(), $type, $principal);
			} else {
				$this->entries->set($project->getId(), $type, $principal, $before);
			}
			$this->access->forget($project);
			throw new ProjectConflictException('The last Member with Manage stays');
		}
	}

	private function managed(Project $project): bool {
		foreach ($this->rows($project) as $row) {
			if ($row['reaches'] && $row['type'] === MemberMapper::USER && $row['level'] === Grant::MANAGE) {
				return true;
			}
		}
		return false;
	}

	/**
	 * @return array<string, mixed>
	 * @throws InvalidRequestException no such person or group
	 */
	private function row(Project $project, string $type, string $principal): array {
		if (!in_array($type, [MemberMapper::USER, MemberMapper::GROUP], true)) {
			throw new InvalidRequestException('A Member is a user or a group');
		}
		foreach ($this->rows($project) as $row) {
			if ($row['type'] === $type && $row['id'] === $principal) {
				return $row;
			}
		}
		// Not one of them yet, such as someone Files will give access to later
		$exists = $type === MemberMapper::USER ? $this->users->userExists($principal) : $this->groups->groupExists($principal);
		if (!$exists) {
			throw new InvalidRequestException('No such ' . $type);
		}
		return ($type === MemberMapper::USER ? $this->userRow($project, $principal, []) : $this->groupRow($project, $principal, 0)) + ['reaches' => false];
	}

	/** @return list<array<string, mixed>> */
	private function rows(Project $project): array {
		[$users, $groupPerms, $complete] = $this->reachers($project);
		$rows = [];
		$via = [];
		foreach ($groupPerms as $gid => $permissions) {
			// PHP makes an int of a group id of digits alone as an array key
			$gid = (string)$gid;
			$group = $this->groups->get($gid);
			if ($group === null) {
				continue;
			}
			$rows[] = $this->groupRow($project, $gid, $permissions);
			foreach ($group->getUsers() as $member) {
				$via[$member->getUID()][] = ['id' => $gid, 'name' => $group->getDisplayName()];
				$users[$member->getUID()] = true;
			}
		}
		$owner = $this->access->ownerOf($project);
		foreach (array_keys($users) as $uid) {
			$uid = (string)$uid;
			if ($this->users->userExists($uid)) {
				$rows[] = $this->userRow($project, $uid, $via[$uid] ?? []);
			}
		}
		// Nor while its folder is away from its place, however long: once it is back there, everyone has what they had
		if ($complete && ($project->getFolderId() === null || $project->getTakenFrom() === null)) {
			$this->access->forgetLost($project, array_map(static fn (array $row) => MemberMapper::key($row['type'], $row['id']), $rows), fn (string $uid) => $this->opensAny($uid, $project));
		}
		$rows = array_map(static fn (array $row) => $row + ['reaches' => true], $rows);
		// Entries of those who no longer reach it: still decisions about them, so still shown, and resettable
		$listed = array_flip(array_map(static fn (array $row) => MemberMapper::key($row['type'], $row['id']), $rows));
		foreach (array_keys(array_diff_key($this->access->entries($project), $listed)) as $key) {
			[$type, $id] = explode('/', (string)$key, 2);
			if ($type === MemberMapper::GROUP && $this->groups->groupExists($id)) {
				$rows[] = $this->groupRow($project, $id, 0) + ['reaches' => false];
			} elseif ($type === MemberMapper::USER && $this->users->userExists($id)) {
				$rows[] = $this->userRow($project, $id, []) + ['reaches' => false];
			}
		}
		usort($rows, static fn (array $a, array $b) => [$a['id'] === $owner ? 0 : 1, $a['type'] === MemberMapper::GROUP ? 0 : 1, mb_strtolower($a['name'])]
			<=> [$b['id'] === $owner ? 0 : 1, $b['type'] === MemberMapper::GROUP ? 0 : 1, mb_strtolower($b['name'])]);
		return $rows;
	}

	/**
	 * @param list<array{id: string, name: string}> $via the groups Files gives them access through
	 * @return array<string, mixed>
	 */
	private function userRow(Project $project, string $uid, array $via): array {
		$grant = $this->access->grantFor($uid, $project);
		return [
			'type' => MemberMapper::USER,
			'id' => $uid,
			'name' => $this->users->getDisplayName($uid) ?? $uid,
			'owner' => $this->access->ownerOf($project) === $uid,
			'via' => $via,
			'stored' => $this->entry($project, MemberMapper::USER, $uid)?->toArray(),
			'canShare' => $this->access->mayReshare($uid, $project),
		] + $grant->toArray();
	}

	/**
	 * @param int $permissions what the share of the group gives
	 * @return array<string, mixed>
	 */
	private function groupRow(Project $project, string $gid, int $permissions): array {
		$stored = $this->entry($project, MemberMapper::GROUP, $gid);
		$canShare = ($permissions & Constants::PERMISSION_SHARE) !== 0;
		$write = ($permissions & Constants::PERMISSION_UPDATE) !== 0;
		$grant = match (true) {
			$stored === null => $this->access->byDefault($project, MemberMapper::GROUP, $gid, $write),
			$stored->share && !$canShare => $stored->withoutShare(),
			default => $stored,
		};
		return [
			'type' => MemberMapper::GROUP,
			'id' => $gid,
			'name' => $this->groups->get($gid)?->getDisplayName() ?? $gid,
			'owner' => false,
			'via' => [],
			'stored' => $stored?->toArray(),
			'canShare' => $canShare,
		] + $grant->toArray();
	}

	private function entry(Project $project, string $type, string $id): ?Grant {
		return $this->access->entries($project)[MemberMapper::key($type, $id)] ?? null;
	}

	/**
	 * Everyone who can open one of the Project's files, as Files grants it:
	 * the people, and the groups with what their shares give.
	 * ponytail: asks Files per file outside a Folder Project's folder; fine for hundreds, batch it for thousands
	 *
	 * @return array{0: array<string, true>, 1: array<string, int>, 2: bool} user ids; group ids with the permissions of their shares; whether Files tells of the folder and every storage answers, so that nobody is left out
	 */
	private function reachers(Project $project): array {
		[$nodes, $complete] = $this->nodes($project);
		// From here on: what was asked before says nothing of the shares of these
		Access::missed();
		$users = [];
		$groups = [];
		$folderNode = null;
		foreach ($nodes as $node) {
			if ($project->getFolderId() === $node->getId() && $node instanceof Folder) {
				$folderNode = $node;
			}
			foreach (array_keys((Access::reached(fn () => $this->shares->getAccessList($node, true, true)) ?? [])['users'] ?? []) as $uid) {
				$users[(string)$uid] = true;
			}
			foreach ($this->mounts->getMountsForFileId($node->getId()) as $mount) {
				$users[$mount->getUser()->getUID()] = true;
			}
			if ($node->getOwner() !== null) {
				$users[$node->getOwner()->getUID()] = true;
			}
			// The groups of a group folder give access to everything in it
			foreach ($this->groupFolders->groupsOf($node) as $gid => $permissions) {
				$groups[$gid] = ($groups[$gid] ?? 0) | $permissions;
			}
			// A share on the node or on a folder above it
			for ($above = $node; $above instanceof Node && preg_match('#^/[^/]+/files/#', $above->getPath()) === 1; $above = $this->parent($above)) {
				$this->addGroups($groups, Access::reached(fn () => $this->shares->getSharesBy('', IShare::TYPE_GROUP, $above, true, -1)) ?? []);
			}
		}
		// Shares on what lies below the folder
		$owner = $folderNode?->getOwner()?->getUID();
		if ($folderNode !== null && $owner !== null) {
			$this->sharesBelow($owner, $folderNode, $users, $groups);
		}
		return [$users, $groups, !Access::missed() && $complete && $this->folderTells($project)];
	}

	/** Whether this person opens the Project's folder or one of its files; a storage that does not answer them says no more than that they may */
	private function opensAny(string $uid, Project $project): bool {
		if (!$this->users->userExists($uid)) {
			return false;
		}
		Access::missed();
		$fileIds = array_map(static fn (Version $version) => $version->getFileId(), $this->versions->findByProject($project->getId()));
		foreach ($project->getFolderId() === null ? $fileIds : [$project->getFolderId(), ...$fileIds] as $fileId) {
			if ($this->home->nodeFor($uid, $fileId) !== null) {
				return true;
			}
		}
		return Access::missed();
	}

	/**
	 * ponytail: one lookup per folder of the tree, as Files offers no deeper one; batch it if Project folders get huge
	 *
	 * @param array<string, true> $users
	 * @param array<string, int> $groups
	 */
	private function sharesBelow(string $owner, Folder $folder, array &$users, array &$groups): void {
		foreach (Access::reached(fn () => $this->shares->getSharesInFolder($owner, $folder, true)) ?? [] as $shares) {
			foreach ($shares as $share) {
				if ($share->getShareType() === IShare::TYPE_USER) {
					$users[$share->getSharedWith()] = true;
				}
			}
			$this->addGroups($groups, array_filter($shares, static fn (IShare $share) => $share->getShareType() === IShare::TYPE_GROUP));
		}
		foreach (Access::listingOf($folder) as $child) {
			if ($child instanceof Folder) {
				$this->sharesBelow($owner, $child, $users, $groups);
			}
		}
	}

	/**
	 * @param array<string, int> $groups
	 * @param iterable<IShare> $shares
	 */
	private function addGroups(array &$groups, iterable $shares): void {
		foreach ($shares as $share) {
			$groups[$share->getSharedWith()] = ($groups[$share->getSharedWith()] ?? 0) | $share->getPermissions();
		}
	}

	private function parent(Node $node): ?Node {
		return Access::reached(static fn () => $node->getParent());
	}

	/**
	 * The owner's copy of the Project's folder and of each of its files outside it
	 *
	 * @return array{0: list<Node>, 1: bool} them, and whether none is out of reach
	 */
	private function nodes(Project $project): array {
		$folderId = $project->getFolderId();
		$folder = $folderId === null ? null : $this->home->node($folderId);
		$nodes = $folder === null ? [] : [$folder];
		$complete = $folderId === null || $folder !== null || !$this->home->outOfReach($folderId);
		foreach ($this->versions->findByProject($project->getId()) as $version) {
			$file = $this->home->node($version->getFileId());
			$complete = $complete && ($file !== null || !$this->home->outOfReach($version->getFileId()));
			if ($file instanceof File && ($folder === null || !str_starts_with($file->getPath(), $folder->getPath() . '/'))) {
				$nodes[] = $file;
			}
		}
		return [$nodes, $complete];
	}
}
