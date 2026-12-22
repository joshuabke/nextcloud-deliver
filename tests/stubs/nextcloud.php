<?php

// Classes Deliver uses from Nextcloud's server and bundled apps, which the
// OCP package does not ship. Signatures as far as Deliver relies on them;
// Psalm reads this file, nothing loads it at run time.

namespace {
	// Of PHP's pcntl, which the container Psalm runs in lacks
	const WNOHANG = 1;

	class OC {
		public static string $configDir = '';
	}
}

namespace OC\Hooks {
	interface Emitter {
	}
}

namespace OC\User {
	class NoUserException extends \Exception {
	}
}

namespace OCA\Files\Event {
	class LoadSidebar extends \OCP\EventDispatcher\Event {
	}
}

namespace OCA\Files_Sharing\Event {
	class BeforeTemplateRenderedEvent extends \OCP\EventDispatcher\Event {
		public function getShare(): \OCP\Share\IShare {
		}

		public function getScope(): ?string {
		}
	}
}

namespace OCA\Files_Trashbin\Events {
	class MoveToTrashEvent extends \OCP\EventDispatcher\Event {
		public function getNode(): \OCP\Files\Node {
		}
	}

	class NodeRestoredEvent extends \OCP\Files\Events\Node\AbstractNodesEvent {
	}
}

namespace OCA\Files_Trashbin\Trash {
	interface ITrashItem extends \OCP\Files\FileInfo {
		public function getId(): ?int;
	}

	interface ITrashManager {
		/** @return ITrashItem[] */
		public function listTrashRoot(\OCP\IUser $user): array;

		public function restoreItem(ITrashItem $item);
	}
}

namespace OCA\Files_Versions\Versions {
	interface IVersion {
		public function getSourceFile(): \OCP\Files\FileInfo;
	}
}

namespace OCA\Files_Versions\Events {
	class VersionRestoredEvent extends \OCP\EventDispatcher\Event {
		public function getVersion(): \OCA\Files_Versions\Versions\IVersion {
		}
	}
}
