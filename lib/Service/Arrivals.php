<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCA\Deliver\Db\AssetMapper;
use OCA\Deliver\Db\ProjectMapper;
use OCA\Deliver\Db\Version;
use OCA\Deliver\Db\VersionMapper;
use OCP\AppFramework\Utility\ITimeFactory;

/**
 * Where Members and Reviewers hear of a new Version: once, when it can be
 * reviewed, or its Managers alone, when its derived media failed (story 201).
 * DerivedMedia::tellWhenReady() decides when; this tells.
 */
class Arrivals {
	public function __construct(
		private VersionMapper $versions,
		private ProjectMapper $projects,
		private AssetMapper $assets,
		private NotificationService $notifications,
		private ReviewerMail $reviewerMail,
		private ITimeFactory $time,
	) {
	}

	/**
	 * The Version can be reviewed: its Members are notified and its Reviewers
	 * who asked mailed, once, whichever request or job gets here first. One a
	 * newer Version of its Asset came after, of a Deleted Asset, or of a
	 * Deleted or Archived Project, is noted as told and nobody hears of it
	 * (ADR 0015, 0024, 0025).
	 */
	public function ready(Version $version): void {
		if ($version->getToldAt() !== null) {
			return;
		}
		$quiet = $this->superseded($version) || $this->closed($version);
		if (!$this->versions->claimTold($version->getId(), $this->time->getTime())) {
			return;
		}
		$this->notifications->failureGone($version);
		if ($quiet) {
			return;
		}
		$this->notifications->versionArrived($version);
		$this->reviewerMail->versionArrived($version);
	}

	/**
	 * Making its derived media failed before anyone was told of the Version:
	 * its Managers hear what failed, once per content of the file, and nobody
	 * else hears of it until a regeneration makes it.
	 *
	 * @param list<string> $kinds what failed: 'probe', 'proxy', 'thumbs', 'waveform'
	 * @param string $content the file's modification time and size, "mtime:size"
	 */
	public function failed(Version $version, array $kinds, string $content): void {
		if ($version->getToldAt() !== null || $this->superseded($version) || $this->closed($version)) {
			return;
		}
		if ($this->versions->claimFailureTold($version->getId(), $content)) {
			$this->notifications->mediaFailed($version, $kinds);
		}
	}

	/** Whether nothing is told of it: its Asset is deleted, or its Project deleted or archived */
	private function closed(Version $version): bool {
		return $this->projects->isClosed($version->getProjectId()) || $this->assets->isDeleted($version->getAssetId());
	}

	/** Whether a newer Version came onto its Asset meanwhile */
	private function superseded(Version $version): bool {
		foreach ($this->versions->findByAsset($version->getAssetId()) as $other) {
			if ($other->getId() > $version->getId()) {
				return true;
			}
		}
		return false;
	}
}
