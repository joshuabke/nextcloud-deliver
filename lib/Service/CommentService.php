<?php

declare(strict_types=1);

namespace OCA\Deliver\Service;

use OCA\Deliver\AppInfo\Application;
use OCA\Deliver\Db\Attachment;
use OCA\Deliver\Db\AttachmentMapper;
use OCA\Deliver\Db\Comment;
use OCA\Deliver\Db\CommentMapper;
use OCA\Deliver\Db\Reaction;
use OCA\Deliver\Db\ReactionMapper;
use OCA\Deliver\Db\Resolution;
use OCA\Deliver\Db\ResolutionMapper;
use OCA\Deliver\Db\Seen;
use OCA\Deliver\Db\SeenMapper;
use OCA\Deliver\Db\Version;
use OCA\Deliver\Db\VersionMapper;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\DB\Exception as DbException;
use OCP\Files\IMimeTypeDetector;
use OCP\Files\NotFoundException;
use OCP\IAppConfig;

/**
 * Comments on one Version, anchored to Frames. Who may do what is decided
 * before a request gets here: the Viewer carries what the person's folder
 * permissions or Review Link allow.
 */
class CommentService {
	/** The usual reactions, shown first; any other single emoji is welcome too (story 91) */
	public const REACTIONS = ['👍', '❤️', '😂', '🎉', '👀', '🙏'];
	/** One emoji, skin tones, flags and joined families included; no letters, digits or markup */
	private const EMOJI = '/^(?=.*\p{Extended_Pictographic}|.*\p{Regional_Indicator})[^\p{L}\p{N}\s<>&"\']{1,16}$/u';
	/** The last Frame a Comment can be on: far past the end of any file, and small enough to be multiplied by either part of a frame rate, which are below 2^31 too; by both at once is Timecode::scaled()'s */
	public const LAST_FRAME = 2 ** 31 - 1;
	/** Attachments per Comment (story 92) */
	public const MAX_ATTACHMENTS = 5;
	/** What one person may attach on one Version in all, in MB, unless the admin sets another (`attachment_mb`), so an open link cannot fill the server */
	public const ATTACHMENT_MB = 20;

	public function __construct(
		private CommentMapper $comments,
		private SeenMapper $seen,
		private ITimeFactory $time,
		private NotificationService $notifications,
		private ReviewerMail $mail,
		private Authors $authors,
		private ApprovalService $approvals,
		private ReactionMapper $reactions,
		private AttachmentMapper $attachments,
		private AttachmentStore $store,
		private IMimeTypeDetector $mimeTypes,
		private LiveUpdates $live,
		private CommentWindow $window,
		private Members $members,
		private IAppConfig $config,
		private ResolutionMapper $resolutions,
		private VersionMapper $versions,
		private Excerpts $excerpts,
	) {
	}

	/**
	 * A Version's Comments; with `across`, for a Member, also those of its
	 * Source and Excerpts that lie where both overlap (ADR 0026)
	 */
	public function list(Viewer $viewer, Version $version, bool $across = false): array {
		$now = $this->time->getTime();
		$sides = $across ? $this->excerpts->sides($viewer, $version) : null;
		return $this->payload($viewer, $version, $now, $this->visible($viewer, $this->comments->findByVersion($version->getId())), $sides, $sides === null ? null : $this->across($version, $sides));
	}

	/**
	 * The Comments written or changed since a timestamp, plus the ids of all
	 * that still exist, so the client can drop what someone else deleted. An
	 * id it does not know, or another `placing` than its list came with, tells
	 * it to list them all again: linking a Source, moving a start or
	 * overwriting the other side's file changes what shows here without
	 * touching a Comment (ADR 0026).
	 */
	public function changes(Viewer $viewer, Version $version, int $since, bool $across = false): array {
		$now = $this->time->getTime();
		$sides = $across ? $this->excerpts->sides($viewer, $version) : null;
		$shownAcross = $sides === null ? null : $this->across($version, $sides);
		$payload = $this->payload(
			$viewer,
			$version,
			$now,
			$this->visible($viewer, $this->comments->findChangedSince($version->getId(), $since)),
			$sides,
			$shownAcross === null ? null : array_values(array_filter($shownAcross, static fn (array $each) => $each['comment']->getUpdatedAt() >= $since)),
		);
		$payload['ids'] = array_map(
			static fn (Comment $comment) => $comment->getId(),
			[...$this->visible($viewer, $this->comments->findByVersion($version->getId())), ...array_column($shownAcross ?? [], 'comment')],
		);
		return $payload;
	}

	/**
	 * @param ?int $inFrame the Frame, or where a Range starts; null for a Comment about the whole Asset (#398)
	 * @param ?int $outFrame the out Frame of a Range, inclusive; null for a single Frame
	 * @param bool $internal only Members see it (story 196); a Reply takes it from its Comment whatever is asked
	 * @throws AccessDeniedException commenting is not allowed here, or a Reviewer asked for an Internal Comment
	 * @throws InvalidRequestException the body is empty, the anchor is backwards, a Frame lies past LAST_FRAME, a Reply would nest, or a Comment without a Frame carries a Range or a drawing
	 * @throws ProjectConflictException the Version is an older one and Comments on older Versions are off
	 * @throws NotFoundException the Comment replied to is neither this Version's nor shown here across; a Reply to one shown across goes to its own Version
	 */
	public function create(Viewer $viewer, Version $version, ?int $inFrame, ?int $outFrame, string $body, ?int $parentId, mixed $annotation = null, bool $internal = false): array {
		if (!$viewer->canComment) {
			throw new AccessDeniedException('Commenting is switched off here');
		}
		if (!$this->window->open($viewer, $version)) {
			throw new ProjectConflictException('Only the newest Version takes Comments here');
		}
		$body = trim($body);
		if ($body === '') {
			throw new InvalidRequestException('A Comment needs a body');
		}
		$drawing = Annotation::encode($annotation);
		// A Reply to a Comment shown here across goes to its own Version, into its one thread, as far as this Version takes Comments (ADR 0026)
		$across = $parentId === null ? null : $this->answeredAcross($viewer, $version, $parentId);
		$parent = $parentId === null ? null : $across['comment'] ?? $this->reach($viewer, $version, $parentId);
		$own = $across === null ? $version : $across['side']->version;
		if ($internal && $parent === null && !$viewer->seesInternal()) {
			throw new AccessDeniedException('Only Members write Internal Comments');
		}
		if ($parent !== null && $parent->getParentId() !== null) {
			throw new InvalidRequestException('A Reply cannot carry Replies');
		}
		if ($parent !== null && $drawing !== null) {
			throw new InvalidRequestException('A Reply carries no drawing; draw in a Comment of its own');
		}
		if ($parent !== null) {
			// A Reply takes its parent's anchor, whatever the client sent
			$inFrame = $parent->getInFrame();
			$outFrame = $parent->getOutFrame();
		}
		if ($inFrame === null && $outFrame !== null) {
			throw new InvalidRequestException('A Range starts at a Frame');
		}
		if ($inFrame === null && $drawing !== null) {
			throw new InvalidRequestException('A drawing needs a Frame; a Comment about the whole Asset has none');
		}
		if ($inFrame !== null && ($inFrame < 0 || ($outFrame !== null && $outFrame < $inFrame))) {
			throw new InvalidRequestException('A Range runs from its in Frame to its out Frame');
		}
		if (max($inFrame, $outFrame) > self::LAST_FRAME) {
			throw new InvalidRequestException('A Frame is at most ' . self::LAST_FRAME);
		}

		$now = $this->time->getTime();
		$comment = new Comment();
		$comment->setVersionId($own->getId());
		$comment->setParentId($parent?->getId());
		$viewer->stamp($comment);
		$comment->setInFrame($inFrame);
		$comment->setOutFrame($outFrame);
		$comment->setBody($body);
		$comment->setAnnotation($drawing);
		if ($parent !== null ? (bool)$parent->getInternal() : $internal) {
			$comment->setInternal(true);
		}
		$comment->setCreatedAt($now);
		$comment->setUpdatedAt($now);
		$comment = $this->comments->insert($comment);
		$serialized = $this->serialize($own, $comment);
		$author = $serialized['author']['name'];
		$this->notifications->commented($comment, $own, $author);
		$this->live->changed($own);
		if ($parent !== null) {
			$this->mail->replied($comment, $parent, $own, $author);
		}
		$this->mail->commented($comment, $parent, $own, $author);
		if ($across === null) {
			return $serialized;
		}
		$this->live->changed($version);
		return $this->asShownAcross($viewer, $version, ['comment' => $comment] + $across);
	}

	/** @throws AccessDeniedException the Comment belongs to someone else, or they may no longer comment */
	public function update(Viewer $viewer, Version $version, int $id, string $body): array {
		$comment = $this->reach($viewer, $version, $id);
		if (!$viewer->owns($comment) || !$viewer->mayEditOwn()) {
			throw new AccessDeniedException('Only the author can change a Comment, and only with Comment');
		}
		$body = trim($body);
		if ($body === '') {
			throw new InvalidRequestException('A Comment needs a body');
		}
		$comment->setBody($body);
		return $this->changed($version, $comment);
	}

	/**
	 * Deletes a Comment with its Replies. Manage deletes any; an author
	 * deletes their own as long as nobody else has replied to it.
	 *
	 * @throws AccessDeniedException not the author, or they may no longer comment, or others have replied
	 */
	public function remove(Viewer $viewer, Version $version, int $id): void {
		$comment = $this->reach($viewer, $version, $id);
		$replies = $this->comments->findByParent($comment->getId());
		if (!$viewer->manages) {
			if (!$viewer->owns($comment) || !$viewer->mayDeleteOwn()) {
				throw new AccessDeniedException('Only the author with Comment or a Member with Manage can delete this Comment');
			}
			foreach ($replies as $reply) {
				if (!$viewer->owns($reply)) {
					throw new AccessDeniedException('Others have replied to this Comment, so only a Member with Manage can delete it');
				}
			}
		}
		$goneIds = array_map(static fn (Comment $each) => $each->getId(), [...$replies, $comment]);
		$this->reactions->deleteByComments($goneIds);
		$this->resolutions->deleteByComments($goneIds);
		$this->forgetAttachments($version, $goneIds);
		foreach ([...$replies, $comment] as $gone) {
			$this->comments->delete($gone);
			$this->notifications->commentDeleted($gone->getId());
		}
		$this->live->changed($version);
	}

	/**
	 * Adds my reaction to a Comment or takes it away (story 91). The Comment
	 * counts as changed, so everyone's next poll brings it.
	 *
	 * @throws AccessDeniedException only who may comment reacts
	 * @throws InvalidRequestException an emoji that is not on offer
	 * @throws NotFoundException the Comment is neither this Version's nor shown here across, where this Version's rights count (ADR 0026)
	 */
	public function react(Viewer $viewer, Version $version, int $id, string $emoji, bool $on): array {
		$across = $this->answeredAcross($viewer, $version, $id);
		$comment = $across['comment'] ?? $this->reach($viewer, $version, $id);
		if (!$viewer->canComment || ($viewer->uid === null && $viewer->reviewerId === null)) {
			throw new AccessDeniedException('Only who may comment reacts');
		}
		if (!$this->window->open($viewer, $version)) {
			throw new ProjectConflictException('Only the newest Version takes reactions here');
		}
		if (preg_match(self::EMOJI, $emoji) !== 1) {
			throw new InvalidRequestException('A reaction is one emoji');
		}
		$mine = array_values(array_filter(
			$this->reactions->findByComments([$id])[$id] ?? [],
			static fn (Reaction $reaction) => $reaction->getEmoji() === $emoji
				&& ($viewer->reviewerId !== null ? $reaction->getReviewerId() === $viewer->reviewerId : $reaction->getUserId() === $viewer->uid),
		));
		if ($on && $mine === []) {
			$reaction = new Reaction();
			$reaction->setCommentId($id);
			$reaction->setUserId($viewer->uid);
			$reaction->setReviewerId($viewer->reviewerId);
			$reaction->setEmoji($emoji);
			try {
				$this->reactions->insert($reaction);
			} catch (DbException $e) {
				// A second click in the same moment; the first one counts
				if ($e->getReason() !== DbException::REASON_UNIQUE_CONSTRAINT_VIOLATION) {
					throw $e;
				}
			}
		} elseif (!$on) {
			foreach ($mine as $reaction) {
				$this->reactions->delete($reaction);
			}
		}
		if ($across === null) {
			return $this->changed($version, $comment);
		}
		$this->changed($across['side']->version, $comment);
		$this->live->changed($version);
		return $this->asShownAcross($viewer, $version, ['comment' => $comment] + $across);
	}

	/**
	 * Attaches an uploaded file to my Comment (story 92).
	 *
	 * @param array{name?: mixed, tmp_name?: mixed, size?: mixed, error?: mixed}|null $upload as PHP hands it over
	 * @throws AccessDeniedException only the author attaches, where they may comment
	 * @throws InvalidRequestException no file, too large, or too many
	 */
	public function attach(Viewer $viewer, Version $version, int $id, ?array $upload): array {
		$comment = $this->reach($viewer, $version, $id);
		if (!$viewer->canComment || !$viewer->owns($comment)) {
			throw new AccessDeniedException('Only the author attaches files to a Comment');
		}
		if ($upload === null || ($upload['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK || !is_string($upload['tmp_name'] ?? null)) {
			throw new InvalidRequestException('No file arrived');
		}
		// Leading dots would hide the file; very long names break file systems
		$name = mb_substr(trim(str_replace(['/', '\\', "\0"], '_', (string)($upload['name'] ?? '')), " \t\n\r."), -200) ?: 'attachment';
		$attachment = new Attachment();
		$attachment->setCommentId($id);
		$attachment->setName($name);
		$attachment->setMimeType($this->mimeTypes->detectPath($name));
		$attachment->setSize((int)($upload['size'] ?? 0));
		$attachment = $this->attachments->insert($attachment);
		// Counted with this one in, so that uploads of the same moment cannot pass the limits together; the loser leaves no row
		$limit = $this->attachmentLimit();
		$refusal = match (true) {
			count($this->attachments->findByComments([$id])[$id] ?? []) > self::MAX_ATTACHMENTS => 'A Comment carries at most ' . self::MAX_ATTACHMENTS . ' attachments',
			$this->attachments->bytesBy($version->getId(), $viewer->uid, $viewer->reviewerId) > $limit => 'Attachments of one person on a Version add up to at most ' . intdiv($limit, 1024 * 1024) . ' MB',
			default => null,
		};
		if ($refusal !== null) {
			$this->attachments->delete($attachment);
			throw new InvalidRequestException($refusal);
		}
		try {
			$content = fopen($upload['tmp_name'], 'rb') ?: throw new InvalidRequestException('The upload could not be read');
			// Nextcloud closes the stream once it has written it
			$this->store->store($id, $attachment->getId(), $name, $content);
		} catch (\Throwable $e) {
			$this->attachments->delete($attachment);
			throw $e;
		}
		return $this->changed($version, $comment);
	}

	/**
	 * @return array{0: \OCP\Files\SimpleFS\ISimpleFile, 1: Attachment} the file of an attachment on a Comment of this Version
	 * @throws NotFoundException no such attachment here, for this person, or its file is gone
	 */
	public function attachment(Viewer $viewer, Version $version, int $attachmentId): array {
		$attachment = $this->attachments->find($attachmentId) ?? throw new NotFoundException('Attachment not found');
		$this->reach($viewer, $version, $attachment->getCommentId());
		return [$this->store->file($attachment->getCommentId(), $attachment->getId(), $attachment->getName()), $attachment];
	}

	/** In bytes, what one person may attach on one Version in all, one file included */
	public function attachmentLimit(): int {
		return max(1, $this->config->getValueInt(Application::APP_ID, 'attachment_mb', self::ATTACHMENT_MB)) * 1024 * 1024;
	}

	/** @throws NotFoundException no such attachment */
	public function versionIdOfAttachment(int $attachmentId): int {
		$attachment = $this->attachments->find($attachmentId) ?? throw new NotFoundException('Attachment not found');
		return $this->versionIdOf($attachment->getCommentId());
	}

	/** Deletes Comments' attachments, files and rows */
	public function forgetAttachments(Version $version, array $commentIds): void {
		foreach ($this->attachments->findByComments($commentIds) as $commentId => $attachments) {
			foreach ($attachments as $attachment) {
				$this->attachments->delete($attachment);
			}
			$this->store->forget($commentId);
		}
	}

	/**
	 * Resolves a Comment on the Asset of the Version shown, or reopens it
	 * there, at that Version (ADR 0026): another Asset that shows it keeps its
	 * own. The Comment counts as changed, so either side's next poll brings it.
	 *
	 * @param Version $version the Version it is shown on: its own, or one that shows it across
	 * @throws NotFoundException it does not show there for this person
	 * @throws AccessDeniedException only Manage on the Version shown resolves
	 */
	public function setResolved(Viewer $viewer, Version $version, int $id, bool $resolved): array {
		$shown = $this->shownAcross($viewer, $version, $id);
		$comment = $shown['comment'] ?? $this->reach($viewer, $version, $id);
		if (!$viewer->manages) {
			throw new AccessDeniedException('Manage is required to resolve a Comment');
		}
		if ($comment->getParentId() !== null) {
			throw new InvalidRequestException('Replies are not resolved on their own');
		}
		$resolution = null;
		if ($resolved) {
			$resolution = new Resolution();
			$resolution->setCommentId($id);
			$resolution->setVersionId($version->getId());
			$resolution->setUserId($viewer->uid);
			$resolution->setResolvedAt($this->time->getTime());
		}
		$stack = array_map(static fn (Version $each) => $each->getId(), $this->versions->findByAsset($version->getAssetId()));
		$this->resolutions->settle($id, $stack, $resolution);
		$comment->setUpdatedAt($this->time->getTime());
		$comment = $this->comments->update($comment);
		$this->live->changed($version);
		if ($shown === null) {
			return $this->serialize($version, $comment);
		}
		return $this->asShownAcross($viewer, $version, ['comment' => $comment] + $shown);
	}

	/** Moves the person's Unseen mark forward, never back */
	public function markSeen(Viewer $viewer, Version $version, ?int $at): array {
		if ($viewer->uid === null && $viewer->reviewerId === null) {
			// Nobody to remember it for until the Reviewer gives a name
			return ['seenUntil' => 0];
		}
		$at ??= $this->time->getTime();
		$seen = $this->seenFor($viewer, $version->getId());
		if ($seen === null) {
			$seen = new Seen();
			$seen->setVersionId($version->getId());
			$seen->setUserId($viewer->uid);
			$seen->setReviewerId($viewer->reviewerId);
			$seen->setSeenUntil($at);
			try {
				return ['seenUntil' => $this->seen->insert($seen)->getSeenUntil()];
			} catch (DbException $e) {
				if ($e->getReason() !== DbException::REASON_UNIQUE_CONSTRAINT_VIOLATION) {
					throw $e;
				}
				// Another tab was first; move its mark instead
				$seen = $this->seenFor($viewer, $version->getId()) ?? throw $e;
			}
		}
		if ($at > $seen->getSeenUntil()) {
			$seen->setSeenUntil($at);
			$seen = $this->seen->update($seen);
		}
		return ['seenUntil' => $seen->getSeenUntil()];
	}

	/** @throws NotFoundException no such Comment */
	public function versionIdOf(int $commentId): int {
		$comment = $this->comments->find($commentId) ?? throw new NotFoundException('Comment not found');
		return $comment->getVersionId();
	}

	/** Saves a changed Comment and tells everyone's next poll to bring it */
	private function changed(Version $version, Comment $comment): array {
		$comment->setUpdatedAt($this->time->getTime());
		$serialized = $this->serialize($version, $this->comments->update($comment));
		$this->live->changed($version);
		return $serialized;
	}

	/** @throws NotFoundException the Comment is not on this Version, or is internal and they are no Member (story 196) */
	private function reach(Viewer $viewer, Version $version, int $id): Comment {
		$comment = $this->comments->find($id);
		if ($comment === null || $comment->getVersionId() !== $version->getId() || $this->visible($viewer, [$comment]) === []) {
			throw new NotFoundException('Comment not found');
		}
		return $comment;
	}

	/**
	 * The Comments this person may see: all of them for a Member, none of the
	 * Internal ones for anyone else (story 196). Every Comment that leaves
	 * this service passes here.
	 *
	 * @param Comment[] $comments
	 * @return list<Comment>
	 */
	private function visible(Viewer $viewer, array $comments): array {
		return array_values(array_filter($comments, static fn (Comment $comment) => $viewer->seesInternal() || !$comment->getInternal()));
	}

	private function seenFor(Viewer $viewer, int $versionId): ?Seen {
		return $viewer->reviewerId === null
			? $this->seen->findForUser($versionId, (string)$viewer->uid)
			: $this->seen->findForReviewer($versionId, $viewer->reviewerId);
	}

	/**
	 * @param int $now the server's time before the Comments were read: what is written after that is in the next `since`
	 * @param Comment[] $comments its own
	 * @param ?list<OtherSide> $sides its Source and Excerpts, when asked for
	 * @param ?list<array{comment: Comment, side: OtherSide, inFrame: int, outFrame: ?int}> $across the other side's shown there, when asked for
	 * @return array<string, mixed>
	 */
	private function payload(Viewer $viewer, Version $version, int $now, array $comments, ?array $sides, ?array $across): array {
		$seen = $this->seenFor($viewer, $version->getId());
		return ($sides === null ? [] : ['placing' => self::placing($version, $sides)]) + [
			'versionId' => $version->getId(),
			'state' => $version->getState(),
			// Comments made before it are marked (ADR 0018)
			'overwrittenAt' => $version->getOverwrittenAt(),
			'manages' => $viewer->manages,
			'canComment' => ($viewer->canComment || $viewer->canCommentOnceNamed) && $this->window->open($viewer, $version),
			'canApprove' => $viewer->canApprove && $this->window->open($viewer, $version),
			// Edit and delete what they wrote, also where the Version takes no new Comments
			'canEditOwn' => $viewer->mayEditOwn(),
			'canDeleteOwn' => $viewer->mayDeleteOwn(),
			// So that the Comment field refuses a file that would not fit before uploading it
			'attachmentLimit' => $this->attachmentLimit(),
			'seenUntil' => $seen?->getSeenUntil() ?? 0,
			// In the same shape as a Comment's author, so the client can spot its own
			'me' => $viewer->identity(),
			'now' => $now,
			'comments' => $this->serializeAll($version, $comments, $across, $viewer),
			// Few and small, so every answer carries them all
			'approvals' => $this->approvals->list($version),
		];
	}

	/**
	 * What places and marks the other side's Comments on the Version shown, as
	 * one value that is another once any of it is: a file read again with
	 * another start moves them, one overwritten marks them, and none of them
	 * changes (ADR 0026, 0018)
	 *
	 * @param list<OtherSide> $sides
	 */
	private static function placing(Version $shown, array $sides): string {
		$at = static fn (Version $version) => [$version->getId(), $version->getStartFrame(), $version->getFpsNum(), $version->getFpsDen()];
		return $sides === [] ? '' : md5(json_encode([$at($shown), ...array_map(static fn (OtherSide $side) => [...$at($side->version), $side->version->getOverwrittenAt()], $sides)], JSON_THROW_ON_ERROR));
	}

	/**
	 * The other side's Comments that lie on the Version shown, at their
	 * Frames there, not clipped: those anchored on its timeline where either
	 * placed Version overlaps the one shown, each with its Replies (ADR 0026).
	 * Their Comments come in one query, whichever and however many sides.
	 *
	 * @param list<OtherSide> $sides
	 * @return list<array{comment: Comment, side: OtherSide, inFrame: int, outFrame: ?int}>
	 */
	private function across(Version $shown, array $sides): array {
		$placed = [];
		foreach ($sides as $side) {
			if ($side->placed) {
				$placed[$side->version->getId()] = $side;
			}
		}
		$comments = $this->comments->findByVersions(array_keys($placed));
		$shownAt = [];
		foreach ($comments as $comment) {
			$side = $placed[$comment->getVersionId()];
			if ($comment->getParentId() !== null || $comment->getInFrame() === null) {
				continue;
			}
			$in = Excerpts::place($comment->getInFrame(), $side->version, $shown);
			$out = $comment->getOutFrame() === null ? null : Excerpts::place($comment->getOutFrame(), $side->version, $shown);
			if (Excerpts::within($in, $out, $shown)) {
				$shownAt[$comment->getId()] = ['comment' => $comment, 'side' => $side, 'inFrame' => $in, 'outFrame' => $out];
			}
		}
		$found = [];
		foreach ($comments as $comment) {
			$parent = $shownAt[$comment->getParentId() ?? $comment->getId()] ?? null;
			if ($parent !== null) {
				// A Reply stands where its Comment does
				$found[] = ['comment' => $comment] + $parent;
			}
		}
		return $found;
	}

	/**
	 * A Comment of the other side as the Version shown has it, null where it is the Version's own
	 *
	 * @return ?array{comment: Comment, side: OtherSide, inFrame: int, outFrame: ?int}
	 * @throws NotFoundException it is neither the Version's own nor shown there for this person
	 */
	private function shownAcross(Viewer $viewer, Version $version, int $id): ?array {
		$comment = $this->comments->find($id);
		if ($comment === null || $comment->getVersionId() === $version->getId()) {
			return null;
		}
		foreach ($this->across($version, $this->excerpts->sides($viewer, $version)) as $each) {
			if ($each['comment']->getId() === $id) {
				return $each;
			}
		}
		throw new NotFoundException('Comment not found');
	}

	/**
	 * A Comment of the other side that is to be answered or reacted to here,
	 * which repliesOpen() allows; null where it is the Version's own
	 *
	 * @return ?array{comment: Comment, side: OtherSide, inFrame: int, outFrame: ?int}
	 * @throws NotFoundException it does not show here for this person
	 * @throws AccessDeniedException its Project is archived
	 */
	private function answeredAcross(Viewer $viewer, Version $version, int $id): ?array {
		$shown = $this->shownAcross($viewer, $version, $id);
		if ($shown !== null && $shown['side']->archived) {
			throw new AccessDeniedException('The Comment belongs to an archived Project, which can only be read');
		}
		return $shown;
	}

	/**
	 * Whether the Member may reply and react to the other side's Comments
	 * shown on this Version: wherever they may comment here, however old the
	 * Version they belong to (Q12, ADR 0026), unless that one's Project is
	 * archived. create() and react() check the same.
	 */
	private function repliesOpen(Viewer $viewer, Version $shown, OtherSide $side): bool {
		return $viewer->canComment && !$side->archived && $this->window->open($viewer, $shown);
	}

	/**
	 * @param array{comment: Comment, side: OtherSide, inFrame: int, outFrame: ?int} $shown
	 * @return array<string, mixed> the Comment as the list of the Version shown has it
	 */
	private function asShownAcross(Viewer $viewer, Version $version, array $shown): array {
		return $this->serializeAll($version, [], [$shown], $viewer)[0];
	}

	/** @var array<int, list<string>> Members per Version, for this request */
	private array $membersByVersion = [];

	/**
	 * Only Members can be mentioned, and only their names are shown: a
	 * Reviewer typing @someone learns nothing about other accounts.
	 *
	 * @return list<string>
	 */
	private function membersOf(Version $version): array {
		return $this->membersByVersion[$version->getId()] ??= $this->members->inReview($version);
	}

	/**
	 * @param Comment[] $comments of the Version shown
	 * @param ?list<array{comment: Comment, side: OtherSide, inFrame: int, outFrame: ?int}> $across the other side's shown there; null where not asked for
	 * @param ?Viewer $viewer who reads them, to name only the other Assets they open
	 * @return list<array<string, mixed>>
	 */
	private function serializeAll(Version $version, array $comments, ?array $across = null, ?Viewer $viewer = null): array {
		$all = [...$comments, ...array_column($across ?? [], 'comment')];
		$ids = array_map(static fn (Comment $comment) => $comment->getId(), $all);
		$reactions = $this->reactions->findByComments($ids);
		$attachments = $this->attachments->findByComments($ids);
		$places = $this->resolutions->placesOf(array_map(
			static fn (Comment $comment) => $comment->getId(),
			array_filter($all, static fn (Comment $comment) => $comment->getParentId() === null),
		));
		$elsewhere = $across === null || $viewer?->uid === null ? [] : $this->resolvedElsewhere($viewer->uid, $version, $places);
		$one = function (Version $own, Comment $comment) use ($version, $reactions, $attachments, $places, $elsewhere, $across): array {
			$id = $comment->getId();
			$serialized = $this->serialize($own, $comment, $reactions[$id] ?? [], $attachments[$id] ?? [], self::resolvedOn($version, $places[$id] ?? []));
			return $across === null ? $serialized : $serialized + ['from' => null, 'resolvedIn' => $elsewhere[$id] ?? []];
		};
		$serialized = array_map(static fn (Comment $comment) => $one($version, $comment), $comments);
		/** @var array<int, bool> by Version id */
		$replies = [];
		foreach ($across ?? [] as $each) {
			$side = $each['side'];
			$replies[$side->version->getId()] ??= $viewer !== null && $this->repliesOpen($viewer, $version, $side);
			$serialized[] = array_merge($one($side->version, $each['comment']), [
				'inFrame' => $each['inFrame'],
				'outFrame' => $each['outFrame'],
				'from' => $side->ref + [
					// Its own file's, which marks the Comments made before it (ADR 0018)
					'overwrittenAt' => $side->version->getOverwrittenAt(),
					'canReply' => $replies[$side->version->getId()],
					'canEditOwn' => $side->viewer->mayEditOwn(),
					'manages' => $side->viewer->manages,
				],
			]);
		}
		return $serialized;
	}

	/**
	 * @param list<array{versionId: int, assetId: int}> $places where a Comment is resolved
	 */
	private static function resolvedOn(Version $version, array $places): bool {
		return in_array($version->getAssetId(), array_column($places, 'assetId'), true);
	}

	/**
	 * Where else Comments are resolved, one entry per other Asset, each
	 * naming the Version it was resolved at, and only those the Member opens
	 *
	 * @param array<int, list<array{versionId: int, assetId: int}>> $places by Comment id
	 * @return array<int, list<array{versionId: int, assetId: int, assetName: string, number: int}>> by Comment id
	 */
	private function resolvedElsewhere(string $uid, Version $shown, array $places): array {
		$versionIds = [];
		foreach ($places as $each) {
			foreach ($each as $place) {
				if ($place['assetId'] !== $shown->getAssetId()) {
					$versionIds[$place['versionId']] = true;
				}
			}
		}
		$versions = [];
		foreach ($this->versions->findByIds(array_keys($versionIds)) as $version) {
			if ($this->excerpts->opens($uid, $version->getId()) !== null) {
				$versions[$version->getId()] = $version;
			}
		}
		$found = [];
		foreach ($places as $commentId => $each) {
			$byAsset = [];
			foreach ($each as $place) {
				$version = $versions[$place['versionId']] ?? null;
				if ($version !== null) {
					$byAsset[$place['assetId']] ??= $this->excerpts->ref($version);
				}
			}
			if ($byAsset !== []) {
				$found[$commentId] = array_values($byAsset);
			}
		}
		return $found;
	}

	/**
	 * @param Version $version the Comment's own: whom it may mention
	 * @param ?list<Reaction> $reactions the Comment's, when already loaded
	 * @param ?list<Attachment> $attachments the Comment's, when already loaded
	 * @param ?bool $resolved whether it is resolved on the Asset it is shown on, when already known; its own otherwise
	 */
	private function serialize(Version $version, Comment $comment, ?array $reactions = null, ?array $attachments = null, ?bool $resolved = null): array {
		$reactions ??= $this->reactions->findByComments([$comment->getId()])[$comment->getId()] ?? [];
		$attachments ??= $this->attachments->findByComments([$comment->getId()])[$comment->getId()] ?? [];
		$resolved ??= $comment->getParentId() === null && self::resolvedOn($version, $this->resolutions->placesOf([$comment->getId()])[$comment->getId()] ?? []);
		$byEmoji = [];
		foreach ($reactions as $reaction) {
			$byEmoji[$reaction->getEmoji()][] = $this->authors->of($reaction->getUserId(), $reaction->getReviewerId());
		}
		return [
			'id' => $comment->getId(),
			'versionId' => $comment->getVersionId(),
			'parentId' => $comment->getParentId(),
			'author' => $this->authors->of($comment->getUserId(), $comment->getReviewerId()),
			'inFrame' => $comment->getInFrame(),
			'outFrame' => $comment->getOutFrame(),
			'body' => $comment->getBody(),
			// On the Asset it is shown on (ADR 0026)
			'resolved' => $resolved,
			// True only for Members: no one else is sent an Internal Comment (story 196)
			'internal' => (bool)$comment->getInternal(),
			'annotation' => Annotation::decode($comment->getAnnotation()),
			// Display names of the users it @mentions (story 90); JSON object even when empty
			'mentions' => (object)$this->authors->names(array_values(array_intersect(
				Mentions::parse((string)$comment->getBody()),
				$this->membersOf($version),
			))),
			'attachments' => array_map(static fn (Attachment $attachment) => [
				'id' => $attachment->getId(),
				'name' => $attachment->getName(),
				'mimeType' => $attachment->getMimeType(),
				'size' => $attachment->getSize(),
			], $attachments),
			// The usual ones in their order, then the rest as they were first given
			'reactions' => array_map(
				static fn (string $emoji) => ['emoji' => $emoji, 'authors' => $byEmoji[$emoji]],
				array_values(array_unique([...array_intersect(self::REACTIONS, array_keys($byEmoji)), ...array_keys($byEmoji)])),
			),
			'createdAt' => $comment->getCreatedAt(),
			'updatedAt' => $comment->getUpdatedAt(),
		];
	}
}
