<?php

declare(strict_types=1);

namespace OCA\Deliver\Controller;

use OCA\Deliver\Db\ApprovalMapper;
use OCA\Deliver\Db\CommentMapper;
use OCA\Deliver\Db\LinkActivityMapper;
use OCA\Deliver\Db\Reviewer;
use OCA\Deliver\Db\Version;
use OCA\Deliver\Http\RangeFileResponse;
use OCA\Deliver\Http\ZipRequest;
use OCA\Deliver\Service\AccessDeniedException;
use OCA\Deliver\Service\ApprovalService;
use OCA\Deliver\Service\Branding;
use OCA\Deliver\Service\Captions;
use OCA\Deliver\Service\CommentService;
use OCA\Deliver\Service\DerivedMedia;
use OCA\Deliver\Service\FrameStill;
use OCA\Deliver\Service\InvalidRequestException;
use OCA\Deliver\Service\Posters;
use OCA\Deliver\Service\ProjectService;
use OCA\Deliver\Service\ReviewerMail;
use OCA\Deliver\Service\ReviewerService;
use OCA\Deliver\Service\ReviewLink;
use OCA\Deliver\Service\ReviewLinks;
use OCA\Deliver\Service\StackService;
use OCA\Deliver\Service\Viewer;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\AnonRateLimit;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\Attribute\PublicPage;
use OCP\AppFramework\Http\Attribute\UserRateLimit;
use OCP\AppFramework\Http\FileDisplayResponse;
use OCP\AppFramework\Http\JSONResponse;
use OCP\AppFramework\Http\Response;
use OCP\AppFramework\Http\ZipResponse;
use OCP\AppFramework\PublicShareController;
use OCP\Files\NotFoundException;
use OCP\IPreview;
use OCP\IRequest;
use OCP\ISession;
use OCP\IURLGenerator;
use OCP\IUserSession;
use OCP\Security\RateLimiting\ILimiter;
use Psr\Log\LoggerInterface;

/**
 * The API behind a Review Link. Token, password and expiry are checked by
 * the framework before an action runs (ADR 0011); what is left here is who
 * the Reviewer is and what the link's flags allow.
 */
class PublicApiController extends PublicShareController {
	use GuardsErrors;
	use ReviewLinkToken;

	public function __construct(
		string $appName,
		IRequest $request,
		ISession $session,
		private ReviewLinks $links,
		private ReviewerService $reviewers,
		private CommentService $comments,
		private DerivedMedia $media,
		private Captions $captions,
		private ProjectService $projects,
		private StackService $stacks,
		private IURLGenerator $urls,
		private IUserSession $userSession,
		private ApprovalService $approvals,
		private IPreview $previews,
		private ReviewerMail $mail,
		private ILimiter $limiter,
		private CommentMapper $commentRows,
		private ApprovalMapper $approvalRows,
		private Branding $branding,
		private FrameStill $stills,
		private Posters $posters,
		private LoggerInterface $logger,
	) {
		parent::__construct($appName, $request, $session);
	}

	/**
	 * One Version with its Version Stack, as far as the link shows it.
	 *
	 * @param bool $again - an open page asking again while derived media is made: no view of its own once this session's is recorded
	 */
	#[PublicPage]
	#[NoCSRFRequired]
	public function context(int $versionId, bool $again = false): Response {
		return $this->guard(function () use ($versionId, $again) {
			$link = $this->link();
			$version = $this->links->version($link, $versionId);
			$project = $this->projects->settingsOf($version);
			$stack = $link->assets()[$version->getAssetId()] ?? null;
			// The Version as the link holds it, so what it says next shows its Waveform queued
			foreach ($stack['versions'] ?? [] as $each) {
				if ($each->getId() === $version->getId()) {
					$this->media->opened($each);
				}
			}
			// A Member previews the Version read only, never as the Reviewer whose key this browser carries (story 59)
			$member = $this->member($version);
			// A key opens only a link its Reviewer is on already (ADR 0014)
			$reviewer = $member ? null : $this->reviewer();
			if (!$member) {
				// The server's own mark, so asking "again" hides no first view
				$viewed = implode('.', ['deliver_viewed', $link->token(), $version->getId(), $reviewer?->getId() ?? 0]);
				if (!$again || $this->session->get($viewed) === null) {
					$this->links->record($link, LinkActivityMapper::VIEWED, $reviewer, $version);
					$this->session->set($viewed, true);
				}
			}
			$flags = ($member ? ['canComment' => false] : []) + $this->links->flagsFor($link, $reviewer);
			return [
				'versionId' => $version->getId(),
				'flags' => $flags,
				'description' => $link->description(),
				'project' => [
					'name' => $link->title(),
					'fps' => ['num' => $project->getFpsNum(), 'den' => $project->getFpsDen()],
					'timecodeMode' => $project->getTimecodeMode(),
				],
				'asset' => $stack === null ? null : ['id' => $stack['asset']->getId(), 'name' => $this->stacks->nameOf($stack['asset']), 'dueDate' => $stack['asset']->getDueDate()],
				'versions' => $stack === null ? [] : array_map(
					fn (Version $each) => $this->describe($link, $each),
					$stack['versions'],
				),
				'me' => $this->me($version, $member, $reviewer),
			];
		});
	}

	/** Every Asset the link shows with its newest Version, for the landing page and stepping through Assets */
	#[PublicPage]
	#[NoCSRFRequired]
	public function assets(): Response {
		return $this->guard(function () {
			$link = $this->link();
			$result = [];
			$stacks = $link->assets();
			$newestIds = array_map(fn (array $stack) => $stack['versions'][0]->getId(), $stacks);
			// A Reviewer counts no Internal Comments (story 196)
			$commentCounts = $this->commentRows->countByVersions($newestIds, false);
			$approvalCounts = $this->approvalRows->countByVersions($newestIds);
			foreach ($stacks as ['asset' => $asset, 'versions' => $versions]) {
				$newest = $versions[0];
				$download = $link->downloadable($newest);
				$original = $this->mediaUrl($newest, 'original');
				$result[] = [
					'fileId' => $newest->getFileId(),
					'newestId' => $newest->getId(),
					'assetId' => $asset->getId(),
					'name' => $this->stacks->nameOf($asset),
					// The landing page shows the Project's folders (relative to it, never the Member's own)
					'path' => $link->pathOf($newest),
					'number' => $newest->getNumber(),
					// For "Newest first"
					'createdAt' => $newest->getCreatedAt(),
					'count' => count($versions),
					'mimeType' => $link->originalFile($newest)?->getMimetype(),
					'dueDate' => $asset->getDueDate(),
					// The list on the landing page shows the runtime, the Comments and the decision of the newest Version
					'durationFrames' => $newest->getDurationFrames(),
					'fps' => ['num' => $newest->getFpsNum(), 'den' => $newest->getFpsDen()],
					'comments' => $commentCounts[$newest->getId()] ?? 0,
					'approvals' => $approvalCounts[$newest->getId()],
					// Scrubbed through on hover, and a frame of it where Nextcloud renders no still (no ffmpeg), also on links without downloads (#169)
					'scrubUrl' => $newest->getScrubState() === DerivedMedia::STATE_READY ? $this->mediaUrl($newest, 'scrub') : null,
					// The Poster Frame a Member picked, in place of Nextcloud's preview (#391)
					'posterUrl' => Posters::url($newest, $this->mediaUrl($newest, '__kind__')),
					'downloadUrl' => $download ? $original . '?download=1' : null,
				];
			}
			return $result;
		});
	}

	/**
	 * The newest Version of every Asset the link shows, or of those picked, as
	 * one ZIP, where the link lets the Reviewer download (story 124); each
	 * counts as a download.
	 *
	 * @param string $assetIds comma-separated; empty for all of them
	 */
	#[PublicPage]
	#[NoCSRFRequired]
	public function download(string $assetIds = ''): Response {
		try {
			$link = $this->link();
			$reviewer = $this->reviewer();
			$chosen = $link->assets();
			if ($assetIds !== '') {
				$chosen = array_intersect_key($chosen, array_flip(array_map('intval', explode(',', $assetIds))));
			}
			// What the Member may only view in Files stays out, as it would of a download there
			$zipped = array_filter(array_column(array_column($chosen, 'versions'), 0), $link->downloadable(...));
			if ($zipped === []) {
				return new Response(Http::STATUS_NOT_FOUND);
			}
			$zip = new ZipResponse(new ZipRequest($this->request), $link->title() !== '' ? $link->title() : 'download');
			$names = [];
			foreach ($zipped as $version) {
				// downloadable() found it
				$file = $link->originalFile($version) ?? throw new NotFoundException('Gone while zipping');
				// In the folders the landing page shows; two Assets in one folder can still carry the same file name
				$dir = $link->pathOf($version);
				$prefix = $dir === '' ? '' : $dir . '/';
				$name = $prefix . $file->getName();
				for ($n = 2; isset($names[$name]); $n++) {
					$name = $prefix . pathinfo($file->getName(), PATHINFO_FILENAME) . " ($n)." . $file->getExtension();
				}
				$names[$name] = true;
				$zip->addResource($file->fopen('rb'), $name, $file->getSize(), $file->getMTime());
				if (!$this->member($version)) {
					$this->links->record($link, LinkActivityMapper::DOWNLOADED, $reviewer, $version);
				}
			}
			return $zip;
		} catch (NotFoundException) {
			return new Response(Http::STATUS_NOT_FOUND);
		}
	}

	/**
	 * Derived media, or the original when it has to play without a Proxy.
	 * With downloads hidden, the original is not served once a Proxy exists
	 * or is on its way (story 50).
	 */
	#[PublicPage]
	#[NoCSRFRequired]
	public function media(int $versionId, string $kind): Response {
		try {
			$link = $this->link();
			$version = $this->links->version($link, $versionId);
			if ($kind !== 'original') {
				// Not generated (yet) is a 404 as well; the player falls back to the original
				$file = match (true) {
					str_starts_with($kind, 'captions-') => $this->captions->file($version->getId(), substr($kind, 9)),
					$kind === 'poster' => $this->posters->file($version),
					default => $this->media->file($version, $kind),
				};
				return RangeFileResponse::ofSimpleFile($file, $this->request->getHeader('Range'));
			}
			$file = $link->originalFile($version);
			$download = $link->downloadable($version);
			if ($file === null || !$this->mayPlayOriginal($version, $download)) {
				return new Response(Http::STATUS_NOT_FOUND);
			}
			if ($this->request->getParam('download') !== null && $download) {
				// The download button, not the player, which asks for ranges of the same file (story 124)
				if (!$this->member($version)) {
					$this->links->record($link, LinkActivityMapper::DOWNLOADED, $this->reviewer(), $version);
				}
				$response = RangeFileResponse::ofFile($file, null);
				$response->addHeader('Content-Disposition', AttachmentResponse::disposition('attachment', $file->getName()));
				return $response;
			}
			return RangeFileResponse::ofFile($file, $this->request->getHeader('Range'));
		} catch (NotFoundException) {
			return new Response(Http::STATUS_NOT_FOUND);
		}
	}

	/**
	 * A Frame of the original as a PNG, where the link and the Member's own
	 * access allow downloads (story 192). Rate limited, as each one runs ffmpeg.
	 */
	#[PublicPage]
	#[NoCSRFRequired]
	#[AnonRateLimit(limit: 30, period: 300)]
	#[UserRateLimit(limit: 60, period: 300)]
	public function frame(int $versionId, int $frame): Response {
		try {
			$link = $this->link();
			$version = $this->links->version($link, $versionId);
		} catch (NotFoundException) {
			return new Response(Http::STATUS_NOT_FOUND);
		}
		$file = $link->downloadable($version) ? $link->originalFile($version) : null;
		$uid = $this->userSession->getUser()?->getUID();
		// One at a time for each Member, else for each address on the link
		$who = $uid !== null ? 'user/' . $uid : 'link/' . $link->token() . '/' . $this->request->getRemoteAddress();
		return FrameResponse::of($this->stills, $this->logger, $version, $file, $frame, $who);
	}

	/**
	 * The still of a file behind the link, as Nextcloud renders it, for the
	 * grid; a Review Link has no share of Nextcloud's to ask for it. As
	 * Nextcloud's own preview, `a` keeps the whole picture, else it is cut square.
	 */
	#[PublicPage]
	#[NoCSRFRequired]
	public function preview(int $fileId, int $x = 64, int $y = 64, bool $a = false): Response {
		try {
			$link = $this->link();
			$file = $link->originalFile($this->links->versionForFile($link, $fileId));
			if ($file === null) {
				return new Response(Http::STATUS_NOT_FOUND);
			}
			$still = $this->previews->getPreview($file, min($x, 1024), min($y, 1024), !$a);
			return new FileDisplayResponse($still, Http::STATUS_OK, ['Content-Type' => $still->getMimeType()]);
		} catch (NotFoundException|\InvalidArgumentException) {
			return new Response(Http::STATUS_NOT_FOUND);
		}
	}

	/** The logo of the link's Project (story 199): through its own token only, so no other Project's */
	#[PublicPage]
	#[NoCSRFRequired]
	public function logo(): Response {
		try {
			$project = $this->link()->project() ?? throw new NotFoundException('No Project');
			return LogoResponse::of($this->branding->logo($project));
		} catch (NotFoundException) {
			return new Response(Http::STATUS_NOT_FOUND);
		}
	}

	/**
	 * A Reviewer names themselves once; the answer carries their Personal
	 * Link, mailed to the address they give (story 54). Rate limited, so
	 * that a visitor cannot make the instance mail strangers in bulk.
	 */
	#[PublicPage]
	#[NoCSRFRequired]
	#[AnonRateLimit(limit: 10, period: 3600)]
	#[UserRateLimit(limit: 10, period: 3600)]
	public function claim(string $name, ?string $email = null, ?bool $mailReplies = null, ?bool $mailComments = null, ?bool $mailVersions = null, ?string $language = null): Response {
		return $this->guard(function () use ($name, $email, $mailReplies, $mailComments, $mailVersions, $language) {
			$link = $this->link();
			// Who is a Member of everything the link shows reviews it in Deliver itself
			if ($this->member(...array_column(array_column($link->assets(), 'versions'), 0))) {
				throw new AccessDeniedException('Members review in Deliver itself');
			}
			// An address the Project knows leads back to that Reviewer, but only through their mailbox:
			// an address is no secret, and the key is their identity (ADR 0014)
			$returning = $this->links->returning($link, $email);
			if ($returning !== null) {
				// The Personal Link through this link goes to their mailbox only; they are on it once it went out
				$key = $this->reviewers->keyOn($returning, $link->token()) ?? $this->reviewers->newKey();
				if (!$this->mail->welcome($returning, $link->personalLink($key), $language)) {
					throw $this->links->addressTaken((string)$email);
				}
				$this->reviewers->putOn($returning, $link->token(), $key);
				return new JSONResponse(['returning' => true, 'mailed' => true, 'email' => $returning->getEmail()], Http::STATUS_ACCEPTED);
			}
			$this->links->assertNameFree($link, $name, reviewersToo: false);
			$wishes = ['replies' => $mailReplies, 'comments' => $mailComments, 'versions' => $mailVersions];
			$reviewer = $this->reviewers->claim($link, $name, $email, $wishes, $language);
			$key = $this->reviewers->putOn($reviewer, $link->token());
			$mailed = $this->mail->welcome($reviewer, $link->personalLink($key), $language);
			// A JSONResponse, because a DataResponse loses its cookies on the way out
			$response = new JSONResponse(
				$this->reviewers->serialize($reviewer) + ['key' => $key, 'link' => $link->personalLink($key), 'mailed' => $mailed],
				Http::STATUS_CREATED,
			);
			$this->rememberReviewer($response, $key);
			return $response;
		});
	}

	/**
	 * A Reviewer changes their name, address or what they want mailed and how
	 * often (now, hour or day, story 200); null keeps the name. A new address
	 * gets the Personal Link, as on naming oneself.
	 */
	#[PublicPage]
	#[NoCSRFRequired]
	public function settings(?string $name = null, ?string $email = null, ?bool $mailReplies = null, ?bool $mailComments = null, ?bool $mailVersions = null, ?string $language = null, ?string $mailEvery = null): Response {
		return $this->guard(function () use ($name, $email, $mailReplies, $mailComments, $mailVersions, $language, $mailEvery) {
			$reviewer = $this->reviewer() ?? throw new AccessDeniedException('Give a name first');
			$renamed = $name !== null && trim($name) !== $reviewer->getName();
			$readdressed = $email !== null && mb_strtolower(trim($email)) !== mb_strtolower((string)$reviewer->getEmail());
			// Mails carry the Personal Links of every link a Reviewer is on: on more than one, only the Member who
			// invited them changes who they are and where those go (ADR 0014)
			if (($renamed || $readdressed) && $this->reviewers->linkCount($reviewer) > 1) {
				throw $this->links->identityLocked();
			}
			if ($name !== null) {
				$this->links->assertRenameFree($reviewer, $name, reviewersToo: false);
			}
			$before = mb_strtolower((string)$reviewer->getEmail());
			$changed = $email !== null && mb_strtolower(trim($email)) !== $before;
			if ($changed) {
				// A new address is mailed, so it has a limit of its own, as naming oneself does,
				// counted before the address is checked, so that trying addresses costs as much as mailing them
				$this->limiter->registerAnonRequest('deliver-reviewer-address', 10, 3600, $this->request->getRemoteAddress());
			}
			$this->links->assertAddressFree($reviewer, $email);
			$wishes = ['replies' => $mailReplies, 'comments' => $mailComments, 'versions' => $mailVersions, 'every' => $mailEvery];
			$reviewer = $this->reviewers->updateSettings($reviewer, $email, $wishes, $name, $language);
			$key = $this->reviewers->keyOn($reviewer, $this->getToken()) ?? throw new AccessDeniedException('Give a name first');
			$mailed = $changed && $this->mail->welcome($reviewer, $this->link()->personalLink($key), $language);
			return $this->reviewers->serialize($reviewer) + ['mailed' => $mailed];
		});
	}

	/**
	 * The Reviewer ends their session: this browser forgets every Reviewer it
	 * knows through any link, so the next person names themselves anew. Their
	 * Personal Links still work.
	 */
	#[PublicPage]
	#[NoCSRFRequired]
	public function forget(): Response {
		$response = new JSONResponse([]);
		/** @psalm-suppress NoInterfaceProperties Nextcloud's request hands out its cookies */
		foreach (array_keys((array)$this->request->cookies) as $name) {
			if (str_starts_with((string)$name, self::cookieName(''))) {
				$response->invalidateCookie((string)$name);
			}
		}
		return $response;
	}

	#[PublicPage]
	#[NoCSRFRequired]
	public function index(int $versionId): Response {
		return $this->onVersion($versionId, fn ($viewer, $version) => $this->comments->list($viewer, $version));
	}

	#[PublicPage]
	#[NoCSRFRequired]
	public function changes(int $versionId, int $since = 0): Response {
		return $this->onVersion($versionId, fn ($viewer, $version) => $this->comments->changes($viewer, $version, $since));
	}

	#[PublicPage]
	#[NoCSRFRequired]
	public function create(int $versionId, ?int $inFrame, ?int $outFrame = null, string $body = '', ?int $parentId = null, mixed $annotation = null): Response {
		return $this->onVersion(
			$versionId,
			function ($viewer, $version) use ($inFrame, $outFrame, $body, $parentId, $annotation) {
				// Null is a Comment about the whole Asset (#398), so it has to be said, not left out
				if (!array_key_exists('inFrame', $this->request->getParams())) {
					throw new InvalidRequestException('A Comment needs inFrame: its Frame, or null for the whole Asset');
				}
				return $this->comments->create($viewer, $version, $inFrame, $outFrame, $body, $parentId, $annotation);
			},
			Http::STATUS_CREATED,
		);
	}

	#[PublicPage]
	#[NoCSRFRequired]
	public function approve(int $versionId, ?string $status = null): Response {
		return $this->onVersion($versionId, fn ($viewer, $version) => $this->approvals->decide($viewer, $version, $status));
	}

	#[PublicPage]
	#[NoCSRFRequired]
	public function seen(int $versionId, ?int $at = null): Response {
		return $this->onVersion($versionId, fn ($viewer, $version) => $this->comments->markSeen($viewer, $version, $at));
	}

	#[PublicPage]
	#[NoCSRFRequired]
	public function update(int $id, string $body): Response {
		return $this->onComment($id, fn ($viewer, $version) => $this->comments->update($viewer, $version, $id, $body));
	}

	#[PublicPage]
	#[NoCSRFRequired]
	public function react(int $id, string $emoji, bool $on = true): Response {
		return $this->onComment($id, fn ($viewer, $version) => $this->comments->react($viewer, $version, $id, $emoji, $on));
	}

	#[PublicPage]
	#[NoCSRFRequired]
	public function attach(int $id): Response {
		return $this->onComment($id, fn ($viewer, $version) => $this->comments->attach($viewer, $version, $id, $this->request->getUploadedFile('file')), Http::STATUS_CREATED);
	}

	/** An attached file, shown in the browser where it can be */
	#[PublicPage]
	#[NoCSRFRequired]
	public function attachment(int $id): Response {
		try {
			$link = $this->link();
			$version = $this->links->version($link, $this->comments->versionIdOfAttachment($id));
			// Not one of an Internal Comment (story 196)
			[$file, $attachment] = $this->comments->attachment($this->viewer($link, $version), $version, $id);
			return AttachmentResponse::of($file, $attachment, $this->request->getHeader('Range'));
		} catch (NotFoundException) {
			return new Response(Http::STATUS_NOT_FOUND);
		}
	}

	#[PublicPage]
	#[NoCSRFRequired]
	public function destroy(int $id): Response {
		return $this->onComment($id, function (Viewer $viewer, Version $version) use ($id) {
			$this->comments->remove($viewer, $version, $id);
			return [];
		});
	}

	/** A Version as the Review view shows it, with the original only where the link and the Member's access allow */
	private function describe(ReviewLink $link, Version $version): array {
		$download = $link->downloadable($version);
		$media = $this->mediaUrl($version, '__kind__');
		$original = $this->mediaUrl($version, 'original');
		$url = $this->mayPlayOriginal($version, $download) ? $original : null;
		return $this->projects->describeVersion($version, $this->projects->settingsOf($version), $url, $media)
			// Asked for as a download, so the link's activity notes it (story 124)
			+ ['downloadUrl' => $download ? $original . '?download=1' : null]
			// A still shows as a picture, not in the player (story 95)
			+ ['mimeType' => $link->originalFile($version)?->getMimetype()]
			// Where the server cuts a Frame out of the original itself, `__frame__` standing for it (story 192)
			+ ['frameUrl' => $download && $this->stills->offered($version, $link->originalFile($version))
				? $this->urls->linkToRoute('deliver.PublicApi.frame', ['token' => $this->getToken(), 'versionId' => $version->getId(), 'frame' => '__frame__'])
				: null];
	}

	private function mediaUrl(Version $version, string $kind): string {
		return $this->urls->linkToRoute('deliver.PublicApi.media', ['token' => $this->getToken(), 'versionId' => $version->getId(), 'kind' => $kind]);
	}

	/** Without downloads, the original plays only while no Proxy is made for it */
	private function mayPlayOriginal(Version $version, bool $download): bool {
		return $download || in_array($version->getProxyState(), [DerivedMedia::STATE_NONE, DerivedMedia::STATE_FAILED], true);
	}

	/** Who is writing: a Member previewing the Version, the Reviewer this browser carries, or someone without a name yet */
	private function me(Version $version, bool $member, ?Reviewer $reviewer): array {
		if ($member) {
			return [
				'type' => 'member',
				'name' => $this->userSession->getUser()?->getDisplayName() ?? '',
				'url' => $this->urls->linkToRoute('deliver.page.indexversion', ['id' => $version->getId()]),
			];
		}
		return $reviewer === null
			// A logged-in visitor gets their display name offered (story 58)
			? ['type' => 'unnamed', 'name' => $this->userSession->getUser()?->getDisplayName() ?? '']
			// On several links, only the Member who invited them changes name and address (ADR 0014)
			: ['type' => 'reviewer'] + $this->reviewers->serialize($reviewer) + ['severalLinks' => $this->reviewers->linkCount($reviewer) > 1, 'link' => $this->personalLink($reviewer)];
	}

	/** The Reviewer's Personal Link through this link, for their menu: the browser holds its key already (story 128) */
	private function personalLink(Reviewer $reviewer): string {
		return $this->link()->personalLink((string)$this->reviewers->keyOn($reviewer, $this->getToken()));
	}

	private function reviewer(): ?Reviewer {
		$key = $this->request->getCookie(self::cookieName($this->getToken())) ?? $this->request->getParam('r');
		return $this->reviewers->byKey(is_string($key) ? $key : null, $this->link());
	}

	/** The logged-in user can open the file of each of these Versions, and previews them rather than reviewing (story 59) */
	private function member(Version ...$versions): bool {
		return $this->links->isMember($this->userSession->getUser()?->getUID(), $this->link(), ...$versions);
	}

	/** A Reviewer comments while the link or their own rights allow it, and never resolves; a Member's preview only reads */
	private function viewer(ReviewLink $link, Version $version): Viewer {
		if ($this->member($version)) {
			return Viewer::unnamed(false, $link->flags()['allowOlder']);
		}
		$reviewer = $this->reviewer();
		$flags = $this->links->flagsFor($link, $reviewer);
		return $reviewer === null
			? Viewer::unnamed($flags['canComment'], $flags['allowOlder'])
			: Viewer::reviewer($reviewer->getId(), $flags['canComment'], $flags['allowOlder']);
	}

	private function onVersion(int $versionId, callable $action, int $status = Http::STATUS_OK): Response {
		return $this->guard(function () use ($versionId, $action) {
			$link = $this->link();
			$version = $this->links->version($link, $versionId);
			return $action($this->viewer($link, $version), $version);
		}, $status);
	}

	private function onComment(int $id, callable $action, int $status = Http::STATUS_OK): Response {
		return $this->guard(function () use ($id, $action) {
			$link = $this->link();
			$version = $this->links->version($link, $this->comments->versionIdOf($id));
			return $action($this->viewer($link, $version), $version);
		}, $status);
	}
}
