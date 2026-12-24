<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCP\Constants;
use OCP\Files\Cache\IFileAccess;
use OCP\Files\Node;
use OCP\IGroupManager;
use OCP\IUser;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Server;

/**
 * What the Group folders app (Team folders) says about a node. Its classes are
 * named, not imported: the app need not be there.
 */
class GroupFolders {
	private const MOUNT = 'OCA\\GroupFolders\\Mount\\GroupMountPoint';
	private const STORAGE = 'OCA\\GroupFolders\\Mount\\GroupFolderStorage';
	private const MANAGER = 'OCA\\GroupFolders\\Folder\\FolderManager';
	private const RULES = 'OCA\\GroupFolders\\ACL\\RuleManager';
	private const MAPPINGS = 'OCA\\GroupFolders\\ACL\\UserMapping\\IUserMappingManager';
	private const PERMISSIONS = 'OCA\\GroupFolders\\ACL\\ACLManagerFactory';

	/** @var array<int, list<string>> whom each group folder lets read by its groups and teams, by its id, for this request */
	private array $readers = [];

	public function __construct(
		private IUserManager $users,
		private IGroupManager $groups,
		private IUserSession $session,
		private IFileAccess $files,
	) {
	}

	/** Whether the node lies in a group folder, which belongs to nobody */
	public function holds(Node $node): bool {
		return is_a($node->getMountPoint(), self::MOUNT);
	}

	/** Whether the node goes to the trash of a group folder when deleted; one shared out of it does as well */
	public function takesTrashOf(Node $node): bool {
		return $node->getStorage()->instanceOfStorage(self::STORAGE);
	}

	/**
	 * The groups a group folder is given to, with the permissions it gives each.
	 *
	 * @return array<string, int> group id => permissions; empty outside a group folder
	 */
	public function groupsOf(Node $node): array {
		if (!$this->holds($node)) {
			return [];
		}
		/** @psalm-suppress UndefinedInterfaceMethod, MixedMethodCall The app's classes are not known here */
		$folder = Server::get(self::MANAGER)->getFolder($node->getMountPoint()->getFolderId());
		// Older versions of the app answer an array, newer ones an object; either keeps "groups"
		$applicable = is_array($folder) ? ($folder['groups'] ?? []) : ($folder->groups ?? []);
		$groups = [];
		foreach ($applicable as $gid => $each) {
			// A circle is not a group of Nextcloud
			if (is_array($each) && ($each['type'] ?? 'group') !== 'group') {
				continue;
			}
			$groups[(string)$gid] = (int)(is_array($each) ? $each['permissions'] : $each);
		}
		return $groups;
	}

	/** Forget who reads them: whoever runs one job after another may do so for minutes, while people come and go */
	public function forget(): void {
		$this->readers = [];
	}

	/**
	 * Everyone a group folder lets read a node in it, by a group or a team,
	 * less disabled accounts and whom its Advanced permissions keep out. Asked
	 * of the app: Files would set up the files of each of them first, which
	 * takes seconds for some hundred people.
	 *
	 * @return list<string> user ids; empty outside a group folder
	 * @psalm-suppress UndefinedInterfaceMethod, MixedMethodCall The app's classes are not known here
	 */
	public function readersOf(Node $node): array {
		$folders = $this->takesTrashOf($node) ? Server::get(self::MANAGER) : null;
		$folder = $folders?->getFolder($node->getStorage()->getFolderId());
		$file = $folder === null ? null : $this->files->getByFileId($node->getId());
		if ($folder === null || $file === null) {
			return [];
		}
		$uids = $this->readers[$folder->id] ?? $this->readersOfFolder($folder);
		// Cron and the worker run on while people come and go
		if (PHP_SAPI !== 'cli') {
			$this->readers[$folder->id] = $uids;
		}
		if (!$folder->acl) {
			return $uids;
		}
		// The Advanced permissions on the file and above it, read once for all
		$paths = [];
		for ($path = $file->getPath(); $path !== '.'; $path = dirname($path)) {
			$paths[] = $path;
		}
		$rules = Server::get(self::RULES)->getAllRulesForPaths($file->getStorageId(), $paths);
		$asking = $this->session->getUser();
		try {
			return array_values(array_filter($uids, function (string $uid) use ($folder, $file, $rules): bool {
				$user = $this->users->get($uid);
				if ($user === null) {
					return false;
				}
				$theirs = array_map(static fn (array $here) => array_filter($here, static fn (object $rule) => Server::get(self::MAPPINGS)->userInMappings($user, [$rule->getUserMapping()])), $rules);
				// The app gives whoever manages the rules read access, and takes the session's user for the one it is asked about
				$this->session->setVolatileActiveUser($user);
				return (Server::get(self::PERMISSIONS)->getACLManager($user)->getPermissionsForPathFromRules($folder->id, $file->getPath(), $theirs) & Constants::PERMISSION_READ) !== 0;
			}));
		} finally {
			$this->session->setVolatileActiveUser($asking);
		}
	}

	/**
	 * Everyone a group folder lets read by a group or a team, less disabled
	 * accounts, its Advanced permissions aside.
	 * ponytail: asks for each person who comes by a team alone, about 2 ms each, as a team's list also names whom the app does not let in
	 *
	 * @param object $folder as the app's FolderManager answers it
	 * @return list<string> user ids
	 * @psalm-suppress MixedMethodCall The app's classes are not known here
	 */
	private function readersOfFolder(object $folder): array {
		$reading = array_filter($folder->groups, static fn (array $given) => ($given['permissions'] & Constants::PERMISSION_READ) !== 0);
		$uids = [];
		foreach (array_filter($reading, static fn (array $given) => $given['type'] === 'group') as $gid => $_) {
			array_push($uids, ...array_map('strval', array_keys($this->groups->displayNamesInGroup((string)$gid))));
		}
		if (array_filter($reading, static fn (array $given) => $given['type'] !== 'group') !== []) {
			$folders = Server::get(self::MANAGER);
			$others = array_diff(array_map('strval', array_column($folders->searchUsers($folder->id, '', -1), 'uid')), $uids);
			array_push($uids, ...array_filter($others, function (string $uid) use ($folders, $folder): bool {
				$user = $this->users->get($uid);
				return $user !== null && ($folders->getFolderPermissionsForUser($user, $folder->id) & Constants::PERMISSION_READ) !== 0;
			}));
		}
		return array_values(array_diff(array_unique($uids), array_map(static fn (IUser $user) => $user->getUID(), $this->users->getDisabledUsers())));
	}
}
