<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCA\Deliver\AppInfo\Application;
use OCA\Deliver\Db\AssetMapper;
use OCA\Deliver\Db\Comment;
use OCA\Deliver\Db\CommentMapper;
use OCA\Deliver\Db\DigestItem;
use OCA\Deliver\Db\DigestItemMapper;
use OCA\Deliver\Db\ProjectMapper;
use OCA\Deliver\Db\Reviewer;
use OCA\Deliver\Db\ReviewerMapper;
use OCA\Deliver\Db\Scope;
use OCA\Deliver\Db\Version;
use OCA\Deliver\Db\VersionMapper;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\IConfig;
use OCP\IL10N;
use OCP\IUser;
use OCP\L10N\IFactory;
use OCP\Mail\IEMailTemplate;
use OCP\Mail\IMailer;
use Psr\Log\LoggerInterface;

/**
 * Emails to Reviewers who gave an address, about what they asked for when
 * naming themselves or later: Replies to their Comments (story 65, on by
 * default), every new Comment, new Versions; at once, or hourly or daily in a
 * Digest (story 200). Never an Internal Comment (story 196).
 */
class ReviewerMail {
	/** What a Member's own message to an invited Reviewer may hold */
	private const MAX_MESSAGE = 5000;

	public function __construct(
		private IMailer $mailer,
		private IConfig $config,
		private IFactory $l10n,
		private ReviewerMapper $reviewers,
		private ReviewLinks $links,
		private LoggerInterface $logger,
		private Members $members,
		private DigestItemMapper $digestItems,
		private CommentMapper $comments,
		private VersionMapper $versions,
		private AssetMapper $assets,
		private ProjectMapper $projects,
		private ITimeFactory $time,
	) {
	}

	/**
	 * The Reviewers who may hear of a Version: those of its Project, or on No
	 * Project those of the Members who can open its file; a mail goes out only
	 * where a review link they come by shows it.
	 *
	 * @return \OCA\Deliver\Db\Reviewer[]
	 */
	private function reviewersOf(Version $version): array {
		return $this->reviewers->findInProject(Scope::of($version->getProjectId(), ...$this->members->of($version->getFileId())));
	}

	/**
	 * Whether the instance can send mail at all (story 66).
	 * ponytail: a sender address counts as configured; a wrong SMTP host only shows when sending fails
	 */
	public static function configured(IConfig $config): bool {
		return $config->getSystemValueString('mail_smtpmode', 'smtp') !== 'null'
			&& $config->getSystemValueString('mail_from_address') !== '';
	}

	/** Mails the Reply to the Reviewer who wrote the Comment it answers, if they want Replies (story 65) */
	public function replied(Comment $reply, Comment $parent, Version $version, string $author): void {
		// What only Members see never goes to a Reviewer (story 196); a Reply is internal where its Comment is
		if ($reply->getInternal()) {
			return;
		}
		$reviewer = $parent->getReviewerId() === null ? null : $this->reviewers->find((int)$parent->getReviewerId());
		if ($reviewer === null || $reply->getReviewerId() === $reviewer->getId() || !$reviewer->mailWishes()['replies']) {
			return;
		}
		if ($this->intoDigest($reviewer, $version, DigestItem::REPLY, $reply, $author)) {
			return;
		}
		$l = $this->in($reviewer);
		$this->send($reviewer, $version, 'deliver.ReviewerReply',
			$l->t('%s replied to your Comment', [$author]),
			[$l->t('Your Comment:') . ' ' . $parent->getBody(), $author . ': ' . $reply->getBody()],
			$l->t('%s replied to your Comment on %s', [$author, $version->getName()]),
			$reply,
		);
	}

	/**
	 * Mails a new Comment or Reply to the Reviewers who want every Comment,
	 * but not to its author, nor to the one a Reply already reached.
	 */
	public function commented(Comment $comment, ?Comment $parent, Version $version, string $author): void {
		if ($comment->getInternal()) {
			return;
		}
		foreach ($this->reviewersOf($version) as $reviewer) {
			$repliedTo = $parent !== null && $parent->getReviewerId() === $reviewer->getId() && $reviewer->mailWishes()['replies'];
			if ($reviewer->getId() === $comment->getReviewerId() || $repliedTo || !$reviewer->mailWishes()['comments']
				|| $this->intoDigest($reviewer, $version, DigestItem::COMMENT, $comment, $author)) {
				continue;
			}
			$l = $this->in($reviewer);
			$this->send($reviewer, $version, 'deliver.ReviewerComment',
				$l->t('%s commented on %s', [$author, $version->getName()]),
				[$author . ': ' . $comment->getBody()],
				null,
				$comment,
			);
		}
	}

	/** Mails a new Version to the Reviewers who want to hear of them */
	public function versionArrived(Version $version): void {
		foreach ($this->reviewersOf($version) as $reviewer) {
			if ($reviewer->mailWishes()['versions'] && !$this->intoDigest($reviewer, $version, DigestItem::VERSION, null)) {
				$l = $this->in($reviewer);
				$this->send($reviewer, $version, 'deliver.ReviewerVersion',
					$l->t('Version %s of %s is ready for review', [(string)$version->getNumber(), $version->getName()]),
					[],
				);
			}
		}
	}

	/**
	 * Mails a Reviewer who just named themselves with an address their
	 * Personal Link (story 54).
	 *
	 * @param ?string $language the one the Reviewer picked on the page, if they did
	 * @return bool whether it went out
	 */
	public function welcome(Reviewer $reviewer, string $personalLink, ?string $language = null): bool {
		if (!$this->canMail($reviewer)) {
			return false;
		}
		$l = $this->l10n->get(Application::APP_ID, in_array($language, ReviewerService::LANGUAGES, true) ? $language : $reviewer->getLanguage());
		return $this->mail($l, $reviewer, $personalLink, 'deliver.ReviewerWelcome', ['reviewer' => $reviewer->getId()],
			$l->t('Your Personal Link to the review'),
			[$l->t('With this link you are "%s" again in the review, on any device. Keep it to yourself: whoever opens it comments as you.', [(string)$reviewer->getName()])],
			$l->t('You get this mail because you gave this address in the review.'),
		);
	}

	/**
	 * Mails an invited Reviewer their Personal Link, under the Member's own
	 * message when they wrote one (story 53).
	 *
	 * @return bool whether it went out
	 */
	public function invited(Reviewer $reviewer, string $personalLink, IUser $inviter, ?string $message): bool {
		if (!$this->canMail($reviewer)) {
			return false;
		}
		$l = $this->l10n->get(Application::APP_ID);
		$own = array_values(array_filter(array_map(trim(...), preg_split('/\R/', mb_substr((string)$message, 0, self::MAX_MESSAGE)) ?: []), static fn (string $line) => $line !== ''));
		return $this->mail($l, $reviewer, $personalLink, 'deliver.ReviewerInvite', ['reviewer' => $reviewer->getId()],
			$l->t('%s invites you to a review', [$inviter->getDisplayName()]),
			[...$own, $l->t('With this link you are "%s" in the review, on any device. Keep it to yourself: whoever opens it comments as you.', [(string)$reviewer->getName()])],
			$l->t('You get this mail because %s invited you to the review with this address.', [$inviter->getDisplayName()]),
			// An answer goes to the Member who wrote
			replyTo: $inviter->getEMailAddress(),
		);
	}

	/**
	 * Puts what a Reviewer asked to hear of into their Digest, when they want
	 * one (story 200); what cannot be mailed to them is dropped here already.
	 *
	 * @return bool false when it goes out at once
	 */
	private function intoDigest(Reviewer $reviewer, Version $version, string $kind, ?Comment $comment, string $author = ''): bool {
		if ($reviewer->mailWishes()['every'] === Digest::AT_ONCE) {
			return false;
		}
		if ($this->canMail($reviewer)) {
			$item = new DigestItem();
			$item->setReviewerId($reviewer->getId());
			$item->setVersionId($version->getId());
			$item->setCommentId($comment?->getId());
			$item->setKind($kind);
			$item->setAuthor($author);
			$item->setCreatedAt($this->time->getTime());
			$this->digestItems->insert($item);
		}
		return true;
	}

	/**
	 * Mails a Reviewer their Digest: one mail with what waited for it, by
	 * Project and Asset, each linked as its own mail would be (story 200).
	 * Each is read as it is now: what was deleted, made internal, no longer
	 * wished for, or no longer shown to them through a link is left out.
	 *
	 * @param DigestItem[] $items
	 * @return bool whether they are done with: mailed, or nothing of them left to mail; false keeps them for the next try
	 */
	public function digest(Reviewer $reviewer, array $items): bool {
		if (!$this->canMail($reviewer) || $reviewer->getRemovedAt() !== null) {
			return true;
		}
		$l = $this->in($reviewer);
		$wishes = $reviewer->mailWishes();
		$groups = [];
		$count = 0;
		foreach ($items as $item) {
			$version = $this->versions->find($item->getVersionId());
			$comment = $item->getCommentId() === null ? null : $this->comments->find($item->getCommentId());
			$wanted = match ($item->getKind()) {
				DigestItem::REPLY => $wishes['replies'],
				DigestItem::COMMENT => $wishes['comments'],
				default => $wishes['versions'],
			};
			// An Internal Comment never reaches a Reviewer (story 196), whatever waited
			if ($version === null || !$wanted || ($item->getCommentId() !== null && ($comment === null || $comment->getInternal()))) {
				continue;
			}
			$link = $this->linkFor($reviewer, $version, $comment);
			if ($link === null) {
				continue;
			}
			$number = (string)$version->getNumber();
			[$meta, $text] = match ($item->getKind()) {
				DigestItem::REPLY => [$l->t('%s replied to your Comment on Version %s', [(string)$item->getAuthor(), $number]), (string)$comment?->getBody()],
				DigestItem::COMMENT => [$l->t('%s commented on Version %s', [(string)$item->getAuthor(), $number]), (string)$comment?->getBody()],
				default => ['', $l->t('Version %s is ready for review', [$number])],
			};
			$groups[$this->placeOf($l, $version)][] = [$meta, $text, $link];
			$count++;
		}
		if ($count === 0) {
			return true;
		}

		$subject = $l->n('One update from the review', '%n updates from the review', $count);
		$template = $this->mailer->createEMailTemplate('deliver.ReviewerDigest', ['reviewer' => $reviewer->getId()]);
		$template->setSubject($subject);
		$template->addHeader();
		$template->addHeading($subject);
		// Plain text: a blank line between one list and what follows it
		$after = '';
		foreach ($groups as $place => $entries) {
			$template->addBodyText('<strong>' . htmlspecialchars($place) . '</strong>', $after . $place);
			$after = PHP_EOL;
			foreach ($entries as [$meta, $text, $link]) {
				$template->addBodyListItem(
					'<a href="' . htmlspecialchars($link) . '">' . nl2br(htmlspecialchars($text)) . '</a>',
					htmlspecialchars($meta),
					'',
					implode("\n    ", array_filter([$meta, str_replace("\n", "\n    ", $text), $link], static fn (string $line) => $line !== '')),
					false,
				);
			}
		}
		$why = match ($wishes['every']) {
			Digest::DAILY => $l->t('You get this mail once a day, when there is something new, because you asked for it in the review. The menu under your name there changes that.'),
			Digest::HOURLY => $l->t('You get this mail at most once an hour, when there is something new, because you asked for it in the review. The menu under your name there changes that.'),
			default => $l->t('You get these mails because you asked for them in the review. The menu under your name there changes that.'),
		};
		$template->addBodyText(htmlspecialchars($why), PHP_EOL . $why);
		$template->addFooter('', $l->getLanguageCode());
		return $this->deliver($reviewer, $template);
	}

	/** Where a Version lies, as a Digest groups by it: its Project and its Asset */
	private function placeOf(IL10N $l, Version $version): string {
		$asset = $this->assets->find($version->getAssetId());
		$assetName = $asset?->getNameOverride() ?? VersionNaming::assetName($version->getName());
		$projectId = $version->getProjectId();
		try {
			$project = $projectId === null ? $l->t('No Project') : $this->projects->find($projectId)->getName();
		} catch (\Throwable) {
			$project = $l->t('No Project');
		}
		return $project . ' · ' . $assetName;
	}

	/** Deliver's texts in the Reviewer's language, or that of the request when they have none */
	private function in(Reviewer $reviewer): IL10N {
		return $this->l10n->get(Application::APP_ID, $reviewer->getLanguage());
	}

	private function canMail(Reviewer $reviewer): bool {
		return $reviewer->getEmail() !== null && self::configured($this->config);
	}

	/**
	 * One mail to one Reviewer about a Version, with a button straight into
	 * the Review view. Only where they gave an address, the instance mails,
	 * and a review link still shows the Version.
	 * ponytail: sent in the request, one by one; move to a job if Projects get many Reviewers
	 *
	 * @param list<string> $paragraphs
	 * @param ?string $heading over the text, when it says more than the subject
	 * @param ?Comment $comment the Comment the mail is about, which the button opens at (#394)
	 */
	private function send(Reviewer $reviewer, Version $version, string $kind, string $subject, array $paragraphs, ?string $heading = null, ?Comment $comment = null): void {
		if (!$this->canMail($reviewer)) {
			return;
		}
		$link = $this->linkFor($reviewer, $version, $comment);
		if ($link === null) {
			return;
		}
		$l = $this->in($reviewer);
		$this->mail($l, $reviewer, $link, $kind, ['version' => $version->getId()], $subject, $paragraphs,
			$l->t('You get these mails because you asked for them in the review. The menu under your name there changes that.'), $heading);
	}

	/**
	 * The Review view of the Version through a link that shows it to the
	 * Reviewer, at the Comment when the mail is about one (#394); null when
	 * no link does any more
	 */
	private function linkFor(Reviewer $reviewer, Version $version, ?Comment $comment): ?string {
		$link = $this->links->reviewLinkFor($version, $reviewer);
		if ($link !== null && $comment !== null) {
			$link .= (str_contains($link, '?') ? '&' : '?') . 'comment=' . $comment->getId();
		}
		return $link;
	}

	/**
	 * The mail itself, with a button to the link. A failure is logged, never thrown.
	 *
	 * @param array<string, mixed> $data
	 * @param list<string> $paragraphs
	 * @return bool whether it went out
	 */
	private function mail(IL10N $l, Reviewer $reviewer, string $link, string $kind, array $data, string $subject, array $paragraphs, string $why, ?string $heading = null, ?string $replyTo = null): bool {
		$template = $this->mailer->createEMailTemplate($kind, $data);
		$template->setSubject($subject);
		$template->addHeader();
		$template->addHeading($heading ?? $subject);
		foreach ($paragraphs as $paragraph) {
			$template->addBodyText($paragraph);
		}
		$template->addBodyButton($l->t('Open the review'), $link);
		$template->addBodyText($why);
		$template->addFooter('', $l->getLanguageCode());
		return $this->deliver($reviewer, $template, $replyTo);
	}

	/** Sends a mail to the Reviewer. A failure is logged, never thrown; it says whether it went out */
	private function deliver(Reviewer $reviewer, IEMailTemplate $template, ?string $replyTo = null): bool {
		try {
			$message = $this->mailer->createMessage();
			$message->setTo([(string)$reviewer->getEmail() => $reviewer->getName()]);
			if ($replyTo !== null && $replyTo !== '') {
				$message->setReplyTo([$replyTo]);
			}
			$message->useTemplate($template);
			return $this->mailer->send($message) === [];
		} catch (\Throwable $e) {
			$this->logger->warning('Deliver could not mail a Reviewer', ['exception' => $e]);
			return false;
		}
	}
}
