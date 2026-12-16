<?php

declare(strict_types=1);

namespace OCA\Deliver\Controller;

use OCA\Deliver\Service\SearchService;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Response;
use OCP\AppFramework\OCSController;
use OCP\IRequest;

/** The search on the Project list, across every Project the Member sees (story 198) */
class SearchApiController extends OCSController {
	use GuardsErrors;

	public function __construct(
		string $appName,
		IRequest $request,
		private SearchService $search,
		private ?string $userId,
	) {
		parent::__construct($appName, $request);
	}

	/**
	 * @param string $q the text to find, at least SearchService::MIN_LENGTH characters
	 * @param int $limit hits per kind at most
	 */
	#[NoAdminRequired]
	public function index(string $q = '', int $limit = 10): Response {
		return $this->guard(fn () => $this->search->search((string)$this->userId, $q, $limit));
	}
}
