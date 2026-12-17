<?php

declare(strict_types=1);

namespace OCA\Deliver\Db;

use OCP\AppFramework\Db\Entity;

/**
 * One thing a Reviewer asked to hear of, waiting for their Digest (story 200):
 * a Reply to their Comment, a Comment, or a new Version. What it says is read
 * again when the Digest goes out, so an edited Comment shows as it is then and
 * a deleted one not at all.
 *
 * @method int getReviewerId()
 * @method void setReviewerId(int $reviewerId)
 * @method int getVersionId()
 * @method void setVersionId(int $versionId)
 * @method ?int getCommentId()
 * @method void setCommentId(?int $commentId)
 * @method string getKind()
 * @method void setKind(string $kind)
 * @method string getAuthor()
 * @method void setAuthor(string $author)
 * @method int getCreatedAt()
 * @method void setCreatedAt(int $createdAt)
 */
class DigestItem extends Entity {
	public const REPLY = 'reply';
	public const COMMENT = 'comment';
	public const VERSION = 'version';

	protected ?int $reviewerId = null;
	protected ?int $versionId = null;
	protected ?int $commentId = null;
	/** reply, comment or version */
	protected ?string $kind = null;
	/** The author's name as the Comment showed it when it was written */
	protected ?string $author = null;
	protected ?int $createdAt = null;

	public function __construct() {
		$this->addType('reviewerId', 'integer');
		$this->addType('versionId', 'integer');
		$this->addType('commentId', 'integer');
		$this->addType('createdAt', 'integer');
	}
}
