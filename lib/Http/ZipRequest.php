<?php

declare(strict_types=1);

namespace OCA\Deliver\Http;

use OCP\IRequest;

/**
 * The request, as Nextcloud's ZipResponse is to see it: from a browser that
 * gets a ZIP. ZipResponse sends a Mac a TAR (it reads the user agent alone),
 * which a Reviewer on a Mac does not expect from "Download all"; Files asks
 * for a ZIP there too. Everything else is the request itself.
 */
final class ZipRequest implements IRequest {
	public function __construct(
		private IRequest $request,
	) {
	}

	#[\Override]
	public function isUserAgent(array $agent): bool {
		return false;
	}

	#[\Override]
	public function getHeader(string $name): string {
		return $this->request->getHeader($name);
	}

	#[\Override]
	public function getParam(string $key, $default = null) {
		return $this->request->getParam($key, $default);
	}

	#[\Override]
	public function getParams(): array {
		return $this->request->getParams();
	}

	#[\Override]
	public function getMethod(): string {
		return $this->request->getMethod();
	}

	#[\Override]
	public function getUploadedFile(string $key) {
		return $this->request->getUploadedFile($key);
	}

	#[\Override]
	public function getEnv(string $key) {
		return $this->request->getEnv($key);
	}

	#[\Override]
	public function getCookie(string $key) {
		return $this->request->getCookie($key);
	}

	#[\Override]
	public function passesCSRFCheck(): bool {
		return $this->request->passesCSRFCheck();
	}

	#[\Override]
	public function passesStrictCookieCheck(): bool {
		return $this->request->passesStrictCookieCheck();
	}

	#[\Override]
	public function passesLaxCookieCheck(): bool {
		return $this->request->passesLaxCookieCheck();
	}

	#[\Override]
	public function getId(): string {
		return $this->request->getId();
	}

	#[\Override]
	public function getRemoteAddress(): string {
		return $this->request->getRemoteAddress();
	}

	#[\Override]
	public function getServerProtocol(): string {
		return $this->request->getServerProtocol();
	}

	#[\Override]
	public function getHttpProtocol(): string {
		return $this->request->getHttpProtocol();
	}

	#[\Override]
	public function getRequestUri(): string {
		return $this->request->getRequestUri();
	}

	#[\Override]
	public function getRawPathInfo(): string {
		return $this->request->getRawPathInfo();
	}

	#[\Override]
	public function getPathInfo() {
		return $this->request->getPathInfo();
	}

	#[\Override]
	public function getScriptName(): string {
		return $this->request->getScriptName();
	}

	#[\Override]
	public function getInsecureServerHost(): string {
		return $this->request->getInsecureServerHost();
	}

	#[\Override]
	public function getServerHost(): string {
		return $this->request->getServerHost();
	}

	#[\Override]
	public function throwDecodingExceptionIfAny(): void {
		$this->request->throwDecodingExceptionIfAny();
	}

	#[\Override]
	public function getFormat(): ?string {
		return $this->request->getFormat();
	}
}
