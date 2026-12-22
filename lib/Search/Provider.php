<?php

declare(strict_types=1);

namespace OCA\Deliver\Search;

use OCA\Deliver\AppInfo\Application;
use OCA\Deliver\Service\SearchService;
use OCP\IL10N;
use OCP\IURLGenerator;
use OCP\IUser;
use OCP\Search\IProvider;
use OCP\Search\ISearchQuery;
use OCP\Search\SearchResult;
use OCP\Search\SearchResultEntry;

/**
 * Nextcloud's unified search with the hits of the search on the Project list
 * (story 198): the same Projects, Assets and Comments, by the same access.
 */
class Provider implements IProvider {
	public function __construct(
		private SearchService $search,
		private IURLGenerator $urls,
		private IL10N $l,
	) {
	}

	public function getId(): string {
		return Application::APP_ID;
	}

	public function getName(): string {
		return 'Deliver';
	}

	public function getOrder(string $route, array $routeParameters): ?int {
		// First inside Deliver, after Files and the like elsewhere
		return str_starts_with($route, Application::APP_ID . '.') ? -1 : 35;
	}

	public function search(IUser $user, ISearchQuery $query): SearchResult {
		$text = trim($query->getTerm());
		$found = $this->search->search($user->getUID(), $text, min(SearchService::MAX_LIMIT, max(1, $query->getLimit())));
		$icon = $this->urls->imagePath(Application::APP_ID, 'app-dark.svg');
		$project = fn (array $ref): string => $ref['none'] ? $this->l->t('No Project') : $ref['name'];
		$entries = [];
		foreach ($found['projects'] as $hit) {
			$entries[] = new SearchResultEntry('', $hit['name'], $hit['archived'] ? $this->l->t('Archived Project') : $this->l->t('Project'), $this->urls->linkToRoute('deliver.page.indexproject', ['id' => $hit['id']]), $icon);
		}
		foreach ($found['assets'] as $hit) {
			$entries[] = new SearchResultEntry(
				$this->urls->linkToRoute('core.Preview.getPreviewByFileId', ['fileId' => $hit['fileId'], 'x' => 64, 'y' => 64]),
				$hit['name'],
				$this->l->t('%1$s · V%2$s', [$project($hit['project']), $hit['number']]),
				$this->urls->linkToRoute('deliver.page.indexversion', ['id' => $hit['versionId']]),
				$icon,
			);
		}
		foreach ($found['comments'] as $hit) {
			$entries[] = new SearchResultEntry(
				'',
				self::excerpt($hit['body'], $text),
				// An Internal Comment or its Reply marked as the Comment list marks it (story 196)
				$hit['internal']
					? $this->l->t('Internal · %1$s on %2$s · V%3$s · %4$s', [$hit['author']['name'], $hit['asset']['name'], $hit['number'], $project($hit['project'])])
					: $this->l->t('%1$s on %2$s · V%3$s · %4$s', [$hit['author']['name'], $hit['asset']['name'], $hit['number'], $project($hit['project'])]),
				// The Review view at the Comment (#394)
				$this->urls->linkToRoute('deliver.page.indexversion', ['id' => $hit['versionId']]) . '?comment=' . $hit['id'],
				$icon,
			);
		}
		return SearchResult::complete($this->getName(), $entries);
	}

	/** The piece of a Comment around where it holds the text, on one line */
	private static function excerpt(string $body, string $text, int $around = 50): string {
		$flat = trim((string)preg_replace('/\s+/u', ' ', $body));
		$at = mb_stripos($flat, $text);
		$start = $at === false ? 0 : max(0, $at - $around);
		$piece = mb_substr($flat, $start, 2 * $around + mb_strlen($text));
		return ($start > 0 ? '…' : '') . $piece . ($start + mb_strlen($piece) < mb_strlen($flat) ? '…' : '');
	}
}
