<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCA\Deliver\Db\ProjectMapper;
use OCA\Deliver\Db\Version;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\Share\IManager as IShareManager;

/** Members of a Version: whoever Files lets open its file, the owner included (ADR 0009) */
class Members {
	public function __construct(
		private FileHome $home,
		private GroupFolders $groupFolders,
		private IShareManager $shares,
		private ProjectMapper $projects,
		private Access $access,
	) {
	}

	/**
	 * Those of them who are not kept out of the Version's Project: the ones to
	 * notify, to mention and to tell of changes (ADR 0016)
	 *
	 * @return list<string> user ids
	 */
	public function inReview(Version $version): array {
		$members = $this->of($version->getFileId());
		$projectId = $version->getProjectId();
		if ($projectId === null || $members === []) {
			return $members;
		}
		try {
			$project = $this->projects->find($projectId);
		} catch (DoesNotExistException) {
			return $members;
		}
		return array_values(array_filter($members, fn (string $uid) => $this->access->sees($uid, $project)));
	}

	/**
	 * The Members of a Version who manage its Project (the ones who can hand in
	 * a browser's Proxy, ADR 0020); none on No Project
	 *
	 * @return list<string> user ids
	 */
	public function managersOf(Version $version): array {
		$projectId = $version->getProjectId();
		if ($projectId === null) {
			return [];
		}
		try {
			$project = $this->projects->find($projectId);
		} catch (DoesNotExistException) {
			return [];
		}
		return array_values(array_filter($this->inReview($version), fn (string $uid) => $this->access->grantFor($uid, $project)->manages()));
	}

	/** @return list<string> user ids; none while the file is only in the trash */
	public function of(int $nodeId): array {
		// The trash has no shares and no access list
		$node = $this->home->node($nodeId);
		if ($node === null) {
			return [];
		}
		// The people of a group folder have it by no share
		$readers = $this->groupFolders->readersOf($node);
		$owner = $node->getOwner()?->getUID();
		if ($this->groupFolders->takesTrashOf($node) && !in_array($owner, $readers, true)) {
			// Nobody owns it: Nextcloud names whose copy was found, who may be kept out. Its shares are the same from whoever is in
			$owner = $readers[0] ?? null;
			$node = $owner === null ? null : $this->home->nodeFor($owner, $nodeId);
		}
		$access = $node === null ? [] : Access::reached(fn () => $this->shares->getAccessList($node, true, true)) ?? [];
		$members = [...array_map('strval', array_keys($access['users'] ?? [])), ...$readers];
		if ($owner !== null) {
			$members[] = $owner;
		}
		return array_values(array_unique($members));
	}
}
