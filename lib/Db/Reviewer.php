<?php

declare(strict_types=1);

namespace OCA\Deliver\Db;

use OCA\Deliver\Service\Digest;
use OCP\AppFramework\Db\Entity;

/**
 * Someone who reaches a Version through a Review Link instead of Files
 * permissions. Each link they are on has a key of its own, which their
 * Personal Link through it carries, so the same person is the same author
 * on any device, forever (ADR 0014).
 *
 * @method ?string getOwnerUid()
 * @method void setOwnerUid(?string $ownerUid)
 * @method ?int getProjectId()
 * @method void setProjectId(?int $projectId)
 * @method string getName()
 * @method void setName(string $name)
 * @method ?string getEmail()
 * @method void setEmail(?string $email)
 * @method ?int getRemovedAt()
 * @method void setRemovedAt(?int $removedAt)
 * @method ?bool getMailReplies()
 * @method void setMailReplies(?bool $mailReplies)
 * @method ?bool getMailComments()
 * @method void setMailComments(?bool $mailComments)
 * @method ?bool getMailVersions()
 * @method void setMailVersions(?bool $mailVersions)
 * @method ?string getMailEvery()
 * @method void setMailEvery(?string $mailEvery)
 * @method ?string getLanguage()
 * @method void setLanguage(?string $language)
 * @method int getCreatedAt()
 * @method void setCreatedAt(int $createdAt)
 */
class Reviewer extends Entity {
	/** On No Project the Member they belong to; on a Project only who invited them, or whose Review Link they named themselves on, null once that account is gone (ADR 0017) */
	protected ?string $ownerUid = null;
	/** The Project whose links they come by (ADR 0013); null for the Member's links on No Project */
	protected ?int $projectId = null;
	protected ?string $name = null;
	protected ?string $email = null;
	/** When a Member removed them; their Comments keep their name, their Personal Links stop working */
	protected ?int $removedAt = null;
	protected ?int $createdAt = null;
	/** What they want mailed; null is the default: Replies yes, the rest no */
	protected ?bool $mailReplies = null;
	protected ?bool $mailComments = null;
	protected ?bool $mailVersions = null;
	/** How often: hour or day bundles them into a Digest (story 200); null is at once */
	protected ?string $mailEvery = null;
	/** de or en, for the mails to them; null leaves it to the request that sends one */
	protected ?string $language = null;

	public function __construct() {
		$this->addType('projectId', 'integer');
		$this->addType('createdAt', 'integer');
		$this->addType('removedAt', 'integer');
		$this->addType('mailReplies', 'boolean');
		$this->addType('mailComments', 'boolean');
		$this->addType('mailVersions', 'boolean');
	}

	/** @return array{replies: bool, comments: bool, versions: bool, every: string} what to mail and how often, the defaults filled in */
	public function mailWishes(): array {
		return [
			'replies' => $this->getMailReplies() ?? true,
			'comments' => $this->getMailComments() ?? false,
			'versions' => $this->getMailVersions() ?? false,
			'every' => $this->getMailEvery() ?? Digest::AT_ONCE,
		];
	}
}
