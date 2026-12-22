<?php

declare(strict_types=1);

namespace OCA\Deliver\Controller;

use OCA\Deliver\AppInfo\Application;
use OCA\Deliver\Db\LinkActivityMapper;
use OCA\Deliver\Db\Project;
use OCA\Deliver\Db\Version;
use OCA\Deliver\Service\Branding;
use OCA\Deliver\Service\ReviewerService;
use OCA\Deliver\Service\ReviewLink;
use OCA\Deliver\Service\ReviewLinks;
use OCP\AppFramework\AuthPublicShareController;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\Attribute\PublicPage;
use OCP\AppFramework\Http\ContentSecurityPolicy;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\AppFramework\Services\IInitialState;
use OCP\Files\NotFoundException;
use OCP\IL10N;
use OCP\IRequest;
use OCP\ISession;
use OCP\IURLGenerator;
use OCP\IUserSession;
use OCP\Util;

/** The review page behind a Review Link (ADR 0011) */
class PublicController extends AuthPublicShareController {
	use ReviewLinkToken;

	/** Set by the page itself when a Reviewer picks German or English (src/lib/language.js) */
	private const LANGUAGE_COOKIE = 'deliver_language';

	/** Core's session key, set by its PublicShareMiddleware */
	private const PAGE_AFTER_PASSWORD = 'public_link_authenticate_redirect';

	public function __construct(
		string $appName,
		IRequest $request,
		ISession $session,
		private IURLGenerator $urls,
		private ReviewLinks $links,
		private ReviewerService $reviewers,
		private IUserSession $userSession,
		private IInitialState $initialState,
		private IL10N $l10n,
	) {
		parent::__construct($appName, $request, $session, $urls);
	}

	/**
	 * The password form of a link with a password. Core's default renders the
	 * template of a Files share, which needs an IShare and fails without one,
	 * so a Review Link brings a form of its own; core still checks the password,
	 * keeps the session and throttles guessing. The attributes do not come
	 * along with an override, so they are repeated here.
	 */
	#[PublicPage]
	#[NoCSRFRequired]
	public function showAuthenticate(): TemplateResponse {
		if (!$this->isPasswordProtected()) {
			return $this->seeOther($this->urls->linkToRoute('deliver.Public.showShare', ['token' => $this->getToken()]));
		}
		return $this->languageRedirect() ?? $this->passwordForm(false);
	}

	/**
	 * Core remembers one page per session to lead on to after the password, and
	 * keeps its route even where it belongs to another link. The password sent in,
	 * core's authenticate() asks here before it leads anywhere, so such a page is
	 * forgotten first and the link's own opens.
	 */
	public function isAuthenticated(): bool {
		// authenticate() is the one POST here; any other page leaves what a password form elsewhere still needs
		if ($this->request->getMethod() === 'POST') {
			$page = json_decode((string)$this->session->get(self::PAGE_AFTER_PASSWORD), true);
			if (($page['token'] ?? null) !== $this->getToken()) {
				$this->session->remove(self::PAGE_AFTER_PASSWORD);
			}
		}
		return parent::isAuthenticated();
	}

	protected function showAuthFailed(): TemplateResponse {
		return $this->passwordForm(true);
	}

	/** A Review Link hands out no temporary passwords, so asking for one is answered like a wrong password */
	protected function showIdentificationResult(bool $success): TemplateResponse {
		return $this->passwordForm(true);
	}

	private function passwordForm(bool $wrong): TemplateResponse {
		return new TemplateResponse(Application::APP_ID, 'authenticate', [
			'title' => $this->l10n->t('This review is protected by a password'),
			'label' => $this->l10n->t('Password'),
			'submit' => $this->l10n->t('Open'),
			'wrong' => $wrong ? $this->l10n->t('The password is not right. Please try again.') : null,
		], TemplateResponse::RENDER_AS_GUEST);
	}

	#[PublicPage]
	#[NoCSRFRequired]
	public function showShare(): TemplateResponse {
		return $this->page(null);
	}

	#[PublicPage]
	#[NoCSRFRequired]
	public function showVersion(int $versionId): TemplateResponse {
		return $this->page($versionId);
	}

	/** On to the same page with the language a Reviewer chose on this browser in its address; null where none is missing there */
	private function languageRedirect(): ?TemplateResponse {
		$language = $this->request->getCookie(self::LANGUAGE_COOKIE);
		if (!in_array($language, ReviewerService::LANGUAGES, true) || $this->request->getParam('forceLanguage') !== null) {
			return null;
		}
		$uri = $this->request->getRequestUri();
		return $this->seeOther($uri . (str_contains($uri, '?') ? '&' : '?') . 'forceLanguage=' . $language);
	}

	/** A redirect as the TemplateResponse core wants from these pages */
	private function seeOther(string $address): TemplateResponse {
		$response = new TemplateResponse(Application::APP_ID, 'public', [], TemplateResponse::RENDER_AS_BLANK);
		$response->setStatus(Http::STATUS_SEE_OTHER);
		$response->addHeader('Location', $address);
		return $response;
	}

	private function page(?int $versionId): TemplateResponse {
		// Before anything is recorded
		$redirect = $this->languageRedirect();
		if ($redirect !== null) {
			return $redirect;
		}
		$link = $this->link();
		try {
			$version = $versionId === null ? $this->onlyVersion($link) : $this->links->version($link, $versionId);
		} catch (NotFoundException) {
			$version = null;
		}

		$response = new TemplateResponse(Application::APP_ID, 'public', [], TemplateResponse::RENDER_AS_PUBLIC);
		// Captions play from a blob the browser converted (#54)
		$response->setContentSecurityPolicy((new ContentSecurityPolicy())->addAllowedMediaDomain('blob:'));
		// A Member of what the page shows previews it, and is no Reviewer opening it, whichever key comes along (story 59)
		$shown = $version === null ? array_column(array_column($link->assets(), 'versions'), 0) : [$version];
		$member = $this->links->isMember($this->userSession->getUser()?->getUID(), $link, ...$shown);

		$reviewer = null;
		if (!$member) {
			$key = $this->request->getParam('r');
			$reviewer = $this->reviewers->byKey(is_string($key) ? $key : null, $link);
			if ($reviewer !== null) {
				$this->rememberReviewer($response, (string)$key);
			} else {
				// A key that opens nothing here leaves the Reviewer this browser knows as they are
				$cookie = $this->request->getCookie(self::cookieName($this->getToken()));
				$reviewer = $this->reviewers->byKey(is_string($cookie) ? $cookie : null, $link);
			}
			$this->links->record($link, LinkActivityMapper::OPENED, $reviewer);
		}

		$this->initialState->provideInitialState('token', $this->getToken());
		// Nextcloud logs a warning for null, so a landing page gives none
		if ($version !== null) {
			$this->initialState->provideInitialState('versionId', $version->getId());
		}
		// For the landing page of a link with several Assets (stories 123, 125)
		$this->initialState->provideInitialState('link', [
			'title' => $link->title(),
			'description' => $link->description(),
			// What the Reviewer's menu shows, their Personal Link too: this browser holds its key already (story 128)
			'reviewer' => $reviewer === null ? null : $this->reviewers->serialize($reviewer) + ['link' => $link->personalLink((string)$this->reviewers->keyOn($reviewer, $link->token()))],
			// Only where something on it downloads: a share without downloads stays out of the ZIP
			'downloadAll' => array_filter(array_column(array_column($link->assets(), 'versions'), 0), $link->downloadable(...)) !== []
				? $this->urls->linkToRoute('deliver.PublicApi.download', ['token' => $this->getToken()])
				: null,
			// The landing of a Member's preview leads into the app; in the player, the context of each Version does (story 59)
			'memberUrl' => $member && $version === null ? $this->urls->linkToRoute('deliver.page.index') : null,
		]);
		// The look the link's Project gave its Review Links; one on No Project keeps Deliver's own (story 199)
		$this->initialState->provideInitialState('branding', Branding::serialize(
			$link->project() ?? new Project(),
			$this->urls->linkToRoute('deliver.PublicApi.logo', ['token' => $this->getToken()]),
		));
		Util::addScript(Application::APP_ID, 'deliver-public');
		return $response;
	}

	/**
	 * A link with one Asset opens it in the player; with more, the page shows them as a grid first (story 125).
	 *
	 * @throws NotFoundException not exactly one Asset behind the link
	 */
	private function onlyVersion(ReviewLink $link): Version {
		$assets = $link->assets();
		if (count($assets) !== 1) {
			throw new NotFoundException('More than one Asset, or none');
		}
		return array_values($assets)[0]['versions'][0];
	}

	protected function verifyPassword(string $password): bool {
		return $this->link()->checkPassword($password);
	}
}
