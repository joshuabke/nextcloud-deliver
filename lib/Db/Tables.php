<?php

declare(strict_types=1);

namespace OCA\Deliver\Db;

/** Every table Deliver's migrations leave in the database, for `occ deliver:purge` */
final class Tables {
	/** A migration that creates or drops a table changes this list too (tests/Unit/TablesTest.php) */
	public const ALL = [
		'deliver_approvals',
		'deliver_assets',
		'deliver_attachments',
		'deliver_comments',
		'deliver_digest_items',
		'deliver_jobs',
		'deliver_link_activity',
		'deliver_members',
		'deliver_members_seen',
		'deliver_mutes',
		'deliver_projects',
		'deliver_reactions',
		'deliver_removed',
		'deliver_resolutions',
		'deliver_review_links',
		'deliver_reviewer_links',
		'deliver_reviewers',
		'deliver_seen',
		'deliver_versions',
	];
}
