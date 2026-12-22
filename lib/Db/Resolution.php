<?php

declare(strict_types=1);

namespace OCA\Deliver\Db;

use OCP\AppFramework\Db\Entity;

/**
 * A Comment resolved on one Asset, at the Version it was resolved on (ADR
 * 0026): resolved there, open on any other Asset that shows the Comment.
 *
 * @method int getCommentId()
 * @method void setCommentId(int $commentId)
 * @method int getVersionId()
 * @method void setVersionId(int $versionId)
 * @method ?string getUserId()
 * @method void setUserId(?string $userId)
 * @method ?int getResolvedAt()
 * @method void setResolvedAt(?int $resolvedAt)
 */
class Resolution extends Entity {
	protected ?int $commentId = null;
	protected ?int $versionId = null;
	/** Null for those resolved before the Resolutions were kept apart */
	protected ?string $userId = null;
	protected ?int $resolvedAt = null;

	public function __construct() {
		$this->addType('commentId', 'integer');
		$this->addType('versionId', 'integer');
		$this->addType('resolvedAt', 'integer');
	}
}
