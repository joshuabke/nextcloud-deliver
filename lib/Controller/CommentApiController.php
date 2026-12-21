<?php

declare(strict_types=1);

namespace OCA\Deliver\Controller;

use OCA\Deliver\Service\ApprovalService;
use OCA\Deliver\Service\CommentService;
use OCA\Deliver\Service\InvalidRequestException;
use OCA\Deliver\Service\ProjectService;
use OCA\Deliver\Service\Viewer;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Response;
use OCP\AppFramework\OCSController;
use OCP\IRequest;

/** Comments for Members; the permissions on the Version's file decide what is allowed (ADR 0009) */
class CommentApiController extends OCSController {
	use GuardsErrors;

	public function __construct(
		string $appName,
		IRequest $request,
		private CommentService $service,
		private ProjectService $projects,
		private ApprovalService $approvals,
		private ?string $userId,
	) {
		parent::__construct($appName, $request);
	}

	/** With `across`, also the Comments of its Source and Excerpts that show there (ADR 0026) */
	#[NoAdminRequired]
	public function index(int $versionId, bool $across = false): Response {
		return $this->onVersion($versionId, fn ($viewer, $version) => $this->service->list($viewer, $version, $across));
	}

	#[NoAdminRequired]
	public function changes(int $versionId, int $since = 0, bool $across = false): Response {
		return $this->onVersion($versionId, fn ($viewer, $version) => $this->service->changes($viewer, $version, $since, $across));
	}

	#[NoAdminRequired]
	public function create(int $versionId, ?int $inFrame, ?int $outFrame = null, string $body = '', ?int $parentId = null, mixed $annotation = null, bool $internal = false): Response {
		return $this->onVersion(
			$versionId,
			function ($viewer, $version) use ($inFrame, $outFrame, $body, $parentId, $annotation, $internal) {
				// Null is a Comment about the whole Asset (#398), so it has to be said, not left out
				if (!array_key_exists('inFrame', $this->request->getParams())) {
					throw new InvalidRequestException('A Comment needs inFrame: its Frame, or null for the whole Asset');
				}
				return $this->service->create($viewer, $version, $inFrame, $outFrame, $body, $parentId, $annotation, $internal);
			},
			Http::STATUS_CREATED,
		);
	}

	#[NoAdminRequired]
	public function seen(int $versionId, ?int $at = null): Response {
		return $this->onVersion($versionId, fn ($viewer, $version) => $this->service->markSeen($viewer, $version, $at));
	}

	/** Approves the Version, requests changes, or takes the decision back with no status (story 88) */
	#[NoAdminRequired]
	public function approve(int $versionId, ?string $status = null): Response {
		return $this->onVersion($versionId, fn ($viewer, $version) => $this->approvals->decide($viewer, $version, $status));
	}

	#[NoAdminRequired]
	public function update(int $id, string $body): Response {
		return $this->onComment($id, fn ($viewer, $version) => $this->service->update($viewer, $version, $id, $body));
	}

	#[NoAdminRequired]
	public function destroy(int $id): Response {
		return $this->onComment($id, function (Viewer $viewer, $version) use ($id) {
			$this->service->remove($viewer, $version, $id);
			return [];
		});
	}

	/** My reaction on a Comment, on or off (story 91), on the Version it is shown on: its own unless `versionId` names one that shows it across (ADR 0026) */
	#[NoAdminRequired]
	public function react(int $id, string $emoji, bool $on = true, ?int $versionId = null): Response {
		$action = fn ($viewer, $version) => $this->service->react($viewer, $version, $id, $emoji, $on);
		return $versionId === null ? $this->onComment($id, $action) : $this->onVersion($versionId, $action);
	}

	/** Attaches the uploaded `file` to my Comment (story 92) */
	#[NoAdminRequired]
	public function attach(int $id): Response {
		return $this->onComment($id, fn ($viewer, $version) => $this->service->attach($viewer, $version, $id, $this->request->getUploadedFile('file')), Http::STATUS_CREATED);
	}

	/** On the Asset of the Version it is shown on, its own unless `versionId` names one that shows it across (ADR 0026) */
	#[NoAdminRequired]
	public function resolve(int $id, bool $resolved, ?int $versionId = null): Response {
		$action = fn ($viewer, $version) => $this->service->setResolved($viewer, $version, $id, $resolved);
		return $versionId === null ? $this->onComment($id, $action) : $this->onVersion($versionId, $action);
	}

	private function onVersion(int $versionId, callable $action, int $status = Http::STATUS_OK): Response {
		return $this->guard(function () use ($versionId, $action) {
			[$viewer, $version] = $this->projects->viewerForVersion((string)$this->userId, $versionId);
			return $action($viewer, $version);
		}, $status);
	}

	private function onComment(int $id, callable $action, int $status = Http::STATUS_OK): Response {
		return $this->guard(function () use ($id, $action) {
			[$viewer, $version] = $this->projects->viewerForVersion(
				(string)$this->userId,
				$this->service->versionIdOf($id),
			);
			return $action($viewer, $version);
		}, $status);
	}
}
