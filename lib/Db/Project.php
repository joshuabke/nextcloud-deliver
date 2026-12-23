<?php

declare(strict_types=1);

namespace OCA\Deliver\Db;

use OCP\AppFramework\Db\Entity;

/**
 * @method ?int getFolderId()
 * @method void setFolderId(?int $folderId)
 * @method ?string getName()
 * @method void setName(?string $name)
 * @method string getOwnerUid()
 * @method void setOwnerUid(string $ownerUid)
 * @method ?int getTakenFrom()
 * @method void setTakenFrom(?int $takenFrom)
 * @method ?bool getTaken()
 * @method void setTaken(?bool $taken)
 * @method ?int getLastPlace()
 * @method void setLastPlace(?int $lastPlace)
 * @method ?bool getAutoIntake()
 * @method void setAutoIntake(bool $autoIntake)
 * @method ?bool getAllowOlder()
 * @method void setAllowOlder(bool $allowOlder)
 * @method ?bool getLockFiles()
 * @method void setLockFiles(bool $lockFiles)
 * @method ?bool getKeepOutdated()
 * @method void setKeepOutdated(bool $keepOutdated)
 * @method void setFpsNum(int $fpsNum)
 * @method void setFpsDen(int $fpsDen)
 * @method void setTimecodeMode(string $timecodeMode)
 * @method int getFpsNum()
 * @method int getFpsDen()
 * @method string getTimecodeMode()
 * @method int getCreatedAt()
 * @method void setCreatedAt(int $createdAt)
 * @method ?int getDeletedAt()
 * @method void setDeletedAt(?int $deletedAt)
 * @method ?string getDeletedBy()
 * @method void setDeletedBy(?string $deletedBy)
 * @method ?int getArchivedAt()
 * @method void setArchivedAt(?int $archivedAt)
 * @method ?string getArchivedBy()
 * @method void setArchivedBy(?string $archivedBy)
 * @method ?string getArchivedKeepers()
 * @method void setArchivedKeepers(?string $archivedKeepers)
 * @method ?string getNewcomers()
 * @method void setNewcomers(?string $newcomers)
 * @method ?string getBrandAccent()
 * @method void setBrandAccent(?string $brandAccent)
 * @method ?string getBrandTheme()
 * @method void setBrandTheme(?string $brandTheme)
 * @method ?int getBrandLogoAt()
 * @method void setBrandLogoAt(?int $brandLogoAt)
 * @method ?string getBrandBackground()
 * @method void setBrandBackground(?string $brandBackground)
 * @method ?int getBrandTint()
 * @method void setBrandTint(?int $brandTint)
 * @method ?int getBrandGrain()
 * @method void setBrandGrain(?int $brandGrain)
 */
class Project extends Entity {
	/** The newcomers setting that leaves them as Files has them; the column holds null for it */
	public const NEWCOMERS_FILES = 'files';

	/** Set for a Folder Project only (ADR 0009) */
	protected ?int $folderId = null;
	protected ?string $name = null;
	/** Who owns it; of a Folder Project its folder's owner as last looked, who counts once the folder is in the trash or gone, as Access::ownerOf() reads it from Files until then. '' for nobody. Null only before it is set, so that '' reaches the INSERT */
	protected ?string $ownerUid = null;
	/** Where its folder lay (FileHome::placeOf()) before it first went away, whoever moved it: back there, everyone has what they had (ADR 0016). Null while it is there */
	protected ?int $takenFrom = null;
	/** Whether, while it is away, its folder is with somebody who may not have the Project, which stays with ownerUid */
	protected ?bool $taken = null;
	/** Where, while it is away, it last was as somebody with Manage wanted it: whoever has it there gets the Project once its owner's account is deleted, and where nobody owns it, its Members run the Project again once it is back */
	protected ?int $lastPlace = null;
	/** Null and false mean the same thing; Entity setters skip values equal to the default */
	protected ?bool $autoIntake = null;
	protected ?bool $allowOlder = null;
	/** Whether files with Comments or Approvals are locked (ADR 0018); on unless false, which null stands for too, as the column defaults to on */
	protected ?bool $lockFiles = null;
	/** Whether its Managers leave its Outdated Proxies as they are, so that nobody is asked about them (ADR 0020) */
	protected ?bool $keepOutdated = null;
	protected int $fpsNum = 25;
	protected int $fpsDen = 1;
	protected string $timecodeMode = 'smpte';
	protected int $createdAt = 0;
	/** When and by whom it was deleted: a Deleted Project, until it goes for good (ADR 0015) */
	protected ?int $deletedAt = null;
	protected ?string $deletedBy = null;
	/** When and by whom it was archived (ADR 0024) */
	protected ?int $archivedAt = null;
	protected ?string $archivedBy = null;
	/** Who reached it in Files and managed it by an entry as it was archived, as JSON: they keep it in sight once its files are gone */
	protected ?string $archivedKeepers = null;
	/** What someone newly given access in Files starts with: view or none; null leaves them as Files has them (ADR 0016) */
	protected ?string $newcomers = null;
	/** The accent colour of its Review Links as #rrggbb; null keeps Nextcloud's (story 199) */
	protected ?string $brandAccent = null;
	/** light; null for dark, as the Review view always was */
	protected ?string $brandTheme = null;
	/** When its logo was handed in; null for none */
	protected ?int $brandLogoAt = null;
	/** The colours of its Review Links' background, one to three #rrggbb joined by commas; null for the page's own */
	protected ?string $brandBackground = null;
	/** How strongly they tint the page, 0 to 100; null for Branding's default */
	protected ?int $brandTint = null;
	/** How much grain lies on it, 0 to 100; null for none */
	protected ?int $brandGrain = null;

	public function __construct() {
		$this->addType('folderId', 'integer');
		$this->addType('deletedAt', 'integer');
		$this->addType('archivedAt', 'integer');
		$this->addType('brandLogoAt', 'integer');
		$this->addType('brandTint', 'integer');
		$this->addType('brandGrain', 'integer');
		$this->addType('takenFrom', 'integer');
		$this->addType('taken', 'boolean');
		$this->addType('lastPlace', 'integer');
		$this->addType('autoIntake', 'boolean');
		$this->addType('allowOlder', 'boolean');
		$this->addType('lockFiles', 'boolean');
		$this->addType('keepOutdated', 'boolean');
		$this->addType('fpsNum', 'integer');
		$this->addType('fpsDen', 'integer');
		$this->addType('createdAt', 'integer');
	}

	/** The newcomers setting as the API names it: files, view or none */
	public function newcomersSetting(): string {
		return $this->newcomers ?? self::NEWCOMERS_FILES;
	}

	public function locksFiles(): bool {
		return $this->lockFiles !== false;
	}

	/** A Deleted Project (ADR 0015): nobody opens it, nothing runs for it, and it still holds its files */
	public function isDeleted(): bool {
		return $this->deletedAt !== null;
	}

	/** An Archived Project (ADR 0024): read, never changed, and it still holds its files */
	public function isArchived(): bool {
		return $this->archivedAt !== null;
	}

	/**
	 * Who managed it by an entry as it was archived or deleted and reached it
	 * when Files could last tell: they keep it without its files (Access::keeps()).
	 *
	 * @return list<string> user ids
	 */
	public function keepers(): array {
		return $this->archivedKeepers === null ? [] : array_values(array_map('strval', json_decode($this->archivedKeepers, true, flags: JSON_THROW_ON_ERROR)));
	}

	/** @param ?array<string> $keepers user ids; null while it is in use */
	public function setKeepers(?array $keepers): void {
		$this->setArchivedKeepers($keepers === null ? null : json_encode(array_values($keepers), JSON_THROW_ON_ERROR));
	}

	/** Deleted or archived: its Review Links are closed and nothing about it is notified */
	public function isClosed(): bool {
		return $this->isDeleted() || $this->isArchived();
	}

	/** Whether Auto Intake takes in new files of its folder */
	public function takesIn(): bool {
		return $this->autoIntake === true && !$this->isClosed();
	}
}
