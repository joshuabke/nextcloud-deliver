<?php

declare(strict_types=1);

namespace OCA\Deliver\Db;

use OCP\AppFramework\Db\Entity;

/**
 * @method ?int getProjectId()
 * @method void setProjectId(?int $projectId)
 * @method ?string getEnabledBy()
 * @method void setEnabledBy(?string $enabledBy)
 * @method int getParentId()
 * @method void setParentId(int $parentId)
 * @method ?string getNameOverride()
 * @method ?string getDueDate()
 * @method void setDueDate(?string $dueDate)
 * @method ?string getDueReminded()
 * @method void setDueReminded(?string $dueReminded)
 * @method ?int getDeletedAt()
 * @method void setDeletedAt(?int $deletedAt)
 * @method ?string getDeletedBy()
 * @method void setDeletedBy(?string $deletedBy)
 */
class Asset extends Entity {
	/** Null: No Project, where it waits for whoever enabled it (ADR 0009) */
	protected ?int $projectId = null;
	protected ?string $enabledBy = null;
	protected int $parentId = 0;
	protected ?string $nameOverride = null;
	/** A calendar day, YYYY-MM-DD (story 93) */
	protected ?string $dueDate = null;
	/** The reminder sent last, as day:stage, so each goes out once */
	protected ?string $dueReminded = null;
	/** When and by whom it was deleted: a Deleted Asset, until it goes for good (ADR 0025) */
	protected ?int $deletedAt = null;
	protected ?string $deletedBy = null;

	public function __construct() {
		$this->addType('projectId', 'integer');
		$this->addType('parentId', 'integer');
		$this->addType('deletedAt', 'integer');
	}

	/** A Deleted Asset (ADR 0025): nobody opens it, nothing runs or is told of it, and it still holds its files */
	public function isDeleted(): bool {
		return $this->deletedAt !== null;
	}
}
