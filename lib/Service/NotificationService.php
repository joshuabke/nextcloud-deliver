<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCA\Deliver\AppInfo\Application;
use OCA\Deliver\Db\AssetMapper;
use OCA\Deliver\Db\Comment;
use OCA\Deliver\Db\MuteMapper;
use OCA\Deliver\Db\ProjectMapper;
use OCA\Deliver\Db\Version;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\IUserSession;
use OCP\Notification\IManager as INotificationManager;

/**
 * Nextcloud notifications for Members (spec: Notifications): new Comments
 * and Replies, new Versions, automatic stacks, Missing files, approvals.
 * Members are whoever can open the Version's file (ADR 0009), minus the
 * person who caused the event and anyone who muted its Project, or No Project.
 */
class NotificationService {
	public const COMMENT = 'comment';
	public const REPLY = 'reply';
	public const VERSION = 'version';
	public const AUTO_STACK = 'autostack';
	public const MISSING = 'missing';
	public const APPROVED = 'approved';
	public const CHANGES = 'changes';
	public const MENTION = 'mention';
	public const OVERWRITTEN = 'overwritten';
	public const DUE_TOMORROW = 'due_tomorrow';
	public const DUE_TODAY = 'due_today';
	public const BROWSER_PASS = 'browserpass';
	public const MEDIA_FAILED = 'mediafailed';

	public function __construct(
		private INotificationManager $notifications,
		private Members $members,
		private AssetMapper $assets,
		private MuteMapper $mutes,
		private ProjectMapper $projects,
		private IUserSession $userSession,
		private ITimeFactory $time,
	) {
	}

	/**
	 * A new Comment or Reply (story 62). Members it @mentions hear of it as a
	 * mention, even from a Project they muted (story 90), and not twice.
	 */
	public function commented(Comment $comment, Version $version, string $author): void {
		$parameters = ['author' => $author, 'body' => mb_substr($comment->getBody(), 0, 200)];
		$mentioned = $this->mentioned($comment, $version);
		$this->notify($version, $comment->getParentId() === null ? self::COMMENT : self::REPLY, 'comment', (string)$comment->getId(), $parameters, $comment->getUserId(), $mentioned);
		$this->send($version, self::MENTION, 'comment', (string)$comment->getId(), $parameters, $mentioned);
	}

	/** @return list<string> the Members a Comment mentions, not its author */
	private function mentioned(Comment $comment, Version $version): array {
		return array_values(array_diff(
			array_intersect(Mentions::parse($comment->getBody()), $this->members->inReview($version)),
			[$comment->getUserId()],
		));
	}

	/** A Comment is gone, and so are the notifications about it */
	public function commentDeleted(int $commentId): void {
		$this->dismiss('comment', (string)$commentId);
	}

	/**
	 * The notifications about a Version and its Comments go, the one asking for
	 * its Proxy from a browser too: the Version went for good, its Asset was
	 * deleted, or its Project deleted or archived, and they do not come back
	 * with it (ADR 0015, 0024, 0025).
	 *
	 * @param list<int> $commentIds the Version's Comments
	 */
	public function versionGone(Version $version, array $commentIds): void {
		$this->dismiss('version', (string)$version->getId());
		$this->failureGone($version);
		$this->browserPassDone($version);
		foreach ($commentIds as $commentId) {
			$this->dismiss('comment', (string)$commentId);
		}
	}

	/** The reminders of an Asset's Due Date go with the Asset, or with its Project deleted */
	public function assetGone(int $assetId): void {
		$this->dismiss('asset', (string)$assetId);
	}

	private function dismiss(string $objectType, string $objectId): void {
		$notification = $this->notifications->createNotification();
		$notification->setApp(Application::APP_ID)->setObject($objectType, $objectId);
		$this->notifications->markProcessed($notification);
	}

	/**
	 * A new Version, or one the filename convention stacked on its own (story
	 * 63), once it can be reviewed (story 201): whoever delivered it does not
	 * hear of it, also where a background job tells
	 */
	public function versionArrived(Version $version): void {
		$this->notify(
			$version,
			$version->getAutoStacked() ? self::AUTO_STACK : self::VERSION,
			'version',
			(string)$version->getId(),
			['file' => $version->getName()],
			$version->getDeliveredBy(),
		);
	}

	/**
	 * The derived media of a new Version failed before anyone heard of it
	 * (story 201): its Managers hear what failed, as they can have it made
	 * again. One for new content takes the place of the last.
	 *
	 * @param list<string> $kinds 'probe', 'proxy', 'thumbs', 'waveform'
	 */
	public function mediaFailed(Version $version, array $kinds): void {
		$this->failureGone($version);
		$this->send($version, self::MEDIA_FAILED, 'mediafailed', (string)$version->getId(), ['what' => implode(',', $kinds)],
			array_values(array_diff($this->members->managersOf($version), $this->mutes->mutedBy($version->getProjectId() ?? 0))));
	}

	/** The Version was told of after all, or is gone: the notice that its derived media failed goes */
	public function failureGone(Version $version): void {
		$this->dismiss('mediafailed', (string)$version->getId());
	}

	/** An Asset is due tomorrow or today (story 93); nobody caused it, so every Member hears */
	public function due(Version $newest, bool $today): void {
		$this->notify($newest, $today ? self::DUE_TODAY : self::DUE_TOMORROW, 'asset', (string)$newest->getAssetId(), [], null);
	}

	/** Someone approved a Version or requested changes (story 88) */
	public function decided(Version $version, string $status, ?string $actor, string $author): void {
		$subject = $status === ApprovalService::APPROVED ? self::APPROVED : self::CHANGES;
		$this->notify($version, $subject, 'version', (string)$version->getId(), ['author' => $author], $actor);
	}

	/**
	 * A Version without ffmpeg on the server needs its Proxy made in a browser
	 * (ADR 0019): its Managers hear of it, whatever their Reviewers' settings.
	 *
	 * @return list<string> the Managers told
	 */
	public function browserPassNeeded(Version $version): array {
		$told = array_values(array_diff($this->members->managersOf($version), $this->mutes->mutedBy($version->getProjectId() ?? 0)));
		// One for new content takes the place of the last
		$this->dismiss('browserpass', (string)$version->getId());
		$this->send($version, self::BROWSER_PASS, 'browserpass', (string)$version->getId(), [], $told);
		return $told;
	}

	/** The Proxy is there (handed in), so the notice about it goes */
	public function browserPassDone(Version $version): void {
		$this->dismiss('browserpass', (string)$version->getId());
	}

	/** The file of a Version went to the trash (stories 18 and 63) */
	public function versionMissing(Version $version): void {
		$this->notify($version, self::MISSING, 'version', (string)$version->getId(), ['file' => $version->getName()], $this->userSession->getUser()?->getUID());
	}

	/** The file of a Version with Comments was overwritten without the lock, so its Comments may be on another picture now (ADR 0018) */
	public function overwritten(Version $version): void {
		$this->notify($version, self::OVERWRITTEN, 'version', (string)$version->getId(), [], $this->userSession->getUser()?->getUID());
	}

	/**
	 * ponytail: one notification per Member and event, sent in the request; batch or defer to a job if Projects get large
	 *
	 * @param array<string, string> $parameters shown by the Notifier
	 * @param list<string> $exclude who hears of it otherwise
	 */
	private function notify(Version $version, string $subject, string $objectType, string $objectId, array $parameters, ?string $actor, array $exclude = []): void {
		// Whoever can open the file hears, unless they muted its Project or No Project (ADR 0009) or have no access to the Project (ADR 0016)
		$recipients = array_diff($this->members->inReview($version), $this->mutes->mutedBy($version->getProjectId() ?? 0), [$actor], $exclude);
		$this->send($version, $subject, $objectType, $objectId, $parameters, array_values($recipients));
	}

	/**
	 * @param array<string, string> $parameters shown by the Notifier
	 * @param list<string> $recipients user ids
	 */
	private function send(Version $version, string $subject, string $objectType, string $objectId, array $parameters, array $recipients): void {
		// Nothing about a Deleted or Archived Project, nor a Deleted Asset, is notified (ADR 0015, 0024, 0025)
		if ($recipients === [] || $this->projects->isClosed($version->getProjectId())) {
			return;
		}
		$asset = $this->assets->find($version->getAssetId());
		if ($asset !== null && $asset->isDeleted()) {
			return;
		}
		$notification = $this->notifications->createNotification();
		$notification->setApp(Application::APP_ID)
			->setDateTime(new \DateTime('@' . $this->time->getTime()))
			->setObject($objectType, $objectId)
			->setSubject($subject, $parameters + [
				'versionId' => (string)$version->getId(),
				'projectId' => (string)($version->getProjectId() ?? 0),
				'number' => (string)$version->getNumber(),
				'asset' => $asset === null ? $version->getName() : ($asset->getNameOverride() ?? VersionNaming::assetName($version->getName())),
			]);
		foreach ($recipients as $uid) {
			$notification->setUser($uid);
			$this->notifications->notify($notification);
		}
	}
}
