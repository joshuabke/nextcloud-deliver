<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCP\Constants;
use OCP\Files\Cache\IFileAccess;
use OCP\Files\Node;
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

	public function __construct(
		private IUserManager $users,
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

	/**
	 * Everyone a group folder lets read a node in it, by a group or a team,
	 * less disabled accounts and whom its Advanced permissions keep out. Asked
	 * of the app: Files would set up the files of each of them first, which
	 * takes seconds for some hundred people.
	 * ponytail: asks for each person, about 2 ms each, where a team or a group without read access has the folder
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
		$uids = array_map('strval', array_column($folders->searchUsers($folder->id, '', -1), 'uid'));
		$uids = array_diff($uids, array_map(static fn (IUser $user) => $user->getUID(), $this->users->getDisabledUsers()));
		$allRead = array_filter($folder->groups, static fn (array $given) => $given['type'] !== 'group' || ($given['permissions'] & Constants::PERMISSION_READ) === 0) === [];
		// The Advanced permissions on the file and above it, read once for all
		$paths = [];
		for ($path = $file->getPath(); $folder->acl && $path !== '.'; $path = dirname($path)) {
			$paths[] = $path;
		}
		$rules = $paths === [] ? [] : Server::get(self::RULES)->getAllRulesForPaths($file->getStorageId(), $paths);
		$asking = $this->session->getUser();
		try {
			return array_values(array_filter($uids, function (string $uid) use ($folders, $folder, $file, $allRead, $rules): bool {
				$user = $this->users->get($uid);
				if ($user === null || (!$allRead && ($folders->getFolderPermissionsForUser($user, $folder->id) & Constants::PERMISSION_READ) === 0)) {
					return false;
				}
				if (!$folder->acl) {
					return true;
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
}
