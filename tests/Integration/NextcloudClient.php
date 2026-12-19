<?php

declare(strict_types=1);

namespace OCA\Deliver\Tests\Integration;

/**
 * Minimal HTTP client for a running Nextcloud: WebDAV for Files, OCS for Deliver.
 * Basic auth on every request; OCS-APIREQUEST makes the CSRF check accept it.
 * One curl handle per user keeps the connection and the session cookie, so
 * Nextcloud logs the user in once and not on every request.
 */
class NextcloudClient {
	private ?\CurlHandle $handle = null;

	public function __construct(
		private string $baseUrl,
		public readonly string $user,
		private string $password,
	) {
	}

	/** @return array{status: int, body: string, headers: array} */
	public function request(string $method, string $path, ?string $body = null, array $headers = []): array {
		$ch = $this->handle();
		$received = [];
		curl_setopt_array($ch, [
			CURLOPT_URL => $this->baseUrl . $path,
			CURLOPT_CUSTOMREQUEST => $method,
			CURLOPT_RETURNTRANSFER => true,
			CURLOPT_USERPWD => $this->user . ':' . $this->password,
			CURLOPT_HTTPHEADER => array_merge(['OCS-APIREQUEST: true'], $headers),
			CURLOPT_HEADERFUNCTION => static function ($ch, string $line) use (&$received): int {
				$parts = explode(':', $line, 2);
				if (count($parts) === 2) {
					$received[strtolower(trim($parts[0]))] = trim($parts[1]);
				}
				return strlen($line);
			},
		]);
		if ($body !== null) {
			curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
		}
		$response = curl_exec($ch);
		if ($response === false) {
			throw new \RuntimeException('curl: ' . curl_error($ch));
		}
		$status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
		return ['status' => $status, 'body' => (string)$response, 'headers' => $received];
	}

	/**
	 * Uploads one file as the form field `file` to an OCS path.
	 *
	 * @return array{status: int, data: mixed}
	 */
	public function upload(string $path, string $name, string $content, array $fields = []): array {
		$ch = $this->handle();
		curl_setopt_array($ch, [
			CURLOPT_URL => $this->baseUrl . '/ocs/v2.php/apps/deliver/api/v1' . $path . '?format=json',
			CURLOPT_RETURNTRANSFER => true,
			CURLOPT_USERPWD => $this->user . ':' . $this->password,
			CURLOPT_HTTPHEADER => ['OCS-APIREQUEST: true', 'Accept: application/json'],
			CURLOPT_POSTFIELDS => ['file' => new \CURLStringFile($content, $name)] + $fields,
		]);
		$decoded = json_decode((string)curl_exec($ch), true);
		return ['status' => (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE), 'data' => $decoded['ocs']['data'] ?? $decoded];
	}

	/** @return array{status: int, data: mixed} the OCS status and unwrapped data */
	public function ocs(string $method, string $path, array $json = []): array {
		$response = $this->request(
			$method,
			'/ocs/v2.php/apps/deliver/api/v1' . $path . (str_contains($path, '?') ? '&' : '?') . 'format=json',
			$json === [] ? null : json_encode($json, JSON_THROW_ON_ERROR),
			['Content-Type: application/json', 'Accept: application/json'],
		);
		$decoded = json_decode($response['body'], true);
		return ['status' => $response['status'], 'data' => $decoded['ocs']['data'] ?? $decoded];
	}

	/** @return array{status: int, data: mixed} any other OCS endpoint, form-encoded */
	public function ocsForm(string $method, string $path, array $fields = []): array {
		$response = $this->request(
			$method,
			$path . (str_contains($path, '?') ? '&' : '?') . 'format=json',
			$fields === [] ? null : http_build_query($fields),
			['Content-Type: application/x-www-form-urlencoded', 'Accept: application/json'],
		);
		$decoded = json_decode($response['body'], true);
		return ['status' => $response['status'], 'data' => $decoded['ocs']['data'] ?? $decoded];
	}

	/** The client's handle, reset to no options but keeping its connection and cookies */
	private function handle(): \CurlHandle {
		if ($this->handle === null) {
			$this->handle = curl_init();
		} else {
			curl_reset($this->handle);
		}
		curl_setopt($this->handle, CURLOPT_COOKIEFILE, '');
		return $this->handle;
	}

	/** Deletes a Project for good, to clean up after a test: deleted, then out of Deleted Projects (ADR 0015) */
	public function deleteProject(int $id): void {
		$this->ocs('DELETE', "/projects/$id");
		$this->ocs('DELETE', "/deleted-projects/$id");
	}

	public function withUser(string $user, string $password): self {
		return new self($this->baseUrl, $user, $password);
	}

	private function dav(string $path): string {
		return '/remote.php/dav/files/' . rawurlencode($this->user) . '/' . implode('/', array_map('rawurlencode', explode('/', trim($path, '/'))));
	}

	public function mkdir(string $path): void {
		$status = $this->request('MKCOL', $this->dav($path))['status'];
		if ($status !== 201) {
			throw new \RuntimeException("MKCOL $path failed: $status");
		}
	}

	public function put(string $path, string $content): void {
		$status = $this->request('PUT', $this->dav($path), $content)['status'];
		if (!in_array($status, [201, 204], true)) {
			throw new \RuntimeException("PUT $path failed: $status");
		}
	}

	public function move(string $from, string $to): void {
		$status = $this->request('MOVE', $this->dav($from), null, ['Destination: ' . $this->baseUrl . $this->dav($to)])['status'];
		if (!in_array($status, [201, 204], true)) {
			throw new \RuntimeException("MOVE $from failed: $status");
		}
	}

	public function delete(string $path): void {
		$this->request('DELETE', $this->dav($path));
	}

	/** The status of a raw WebDAV request on a file of the user's, such as a sync client sends */
	public function davStatus(string $method, string $path, ?string $body = null, ?string $destination = null): int {
		return $this->request($method, $this->dav($path), $body, $destination === null ? [] : ['Destination: ' . $this->baseUrl . $this->dav($destination)])['status'];
	}

	/** The ETag of a file, without quotes, as an upload of it comes back with */
	public function etag(string $path): string {
		$body = $this->request('PROPFIND', $this->dav($path), '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getetag/></d:prop></d:propfind>', ['Depth: 0', 'Content-Type: application/xml'])['body'];
		return preg_match('/<d:getetag>&quot;([^&<]+)&quot;<\/d:getetag>|<d:getetag>"([^"<]+)"<\/d:getetag>/', $body, $m) === 1 ? ($m[1] ?: $m[2]) : '';
	}

	public function get(string $path): string {
		return $this->request('GET', $this->dav($path))['body'];
	}

	/**
	 * A Version's Waveform as it is served (ADR 0021)
	 *
	 * @return array{rate: int, peaks: list<int>} its peaks a second and the peaks, 0 to 255
	 */
	public function waveform(string $url): array {
		$json = json_decode($this->request('GET', $url)['body'], true);
		return ['rate' => $json['rate'], 'peaks' => array_values(unpack('C*', base64_decode($json['peaks'], true)) ?: [])];
	}

	/**
	 * The body of a Waveform's hand-in (ADR 0021)
	 *
	 * @param list<int> $peaks 0 to 255 each
	 * @param int $durationFrames its length in Frames of the Version, milliseconds before the probe
	 * @return array<string, mixed>
	 */
	public static function handIn(array $peaks, int $durationFrames, int $rate = 50): array {
		return ['peaks' => base64_encode(pack('C*', ...$peaks)), 'rate' => $rate, 'durationFrames' => $durationFrames];
	}

	/** Who holds the lock on a file, by display name; null when nobody does */
	public function lockedBy(string $path): ?string {
		$response = $this->request(
			'PROPFIND',
			$this->dav($path),
			'<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:nc="http://nextcloud.org/ns"><d:prop><nc:lock/><nc:lock-owner-displayname/></d:prop></d:propfind>',
			['Depth: 0', 'Content-Type: application/xml'],
		);
		if ($response['status'] !== 207) {
			throw new \RuntimeException("PROPFIND $path failed: {$response['status']}");
		}
		if (preg_match('#<nc:lock>1</nc:lock>#', $response['body']) !== 1) {
			return null;
		}
		return preg_match('#<nc:lock-owner-displayname>([^<]*)</nc:lock-owner-displayname>#', $response['body'], $m) === 1 ? $m[1] : '';
	}

	/** Empties the trash, which is what permanent deletion looks like from outside */
	public function emptyTrash(): void {
		$this->request('DELETE', '/remote.php/dav/trashbin/' . rawurlencode($this->user) . '/trash');
	}

	/** Puts a deleted top-level file or folder back where it was */
	public function restoreFromTrash(string $name): void {
		$user = rawurlencode($this->user);
		$trash = $this->request('PROPFIND', "/remote.php/dav/trashbin/$user/trash", null, ['Depth: 1'])['body'];
		if (preg_match('#/trash/(' . preg_quote(rawurlencode($name), '#') . '\.d\d+)/?<#', $trash, $m) !== 1) {
			throw new \RuntimeException("$name is not in the trash");
		}
		$status = $this->request('MOVE', "/remote.php/dav/trashbin/$user/trash/{$m[1]}", null, ['Destination: ' . $this->baseUrl . "/remote.php/dav/trashbin/$user/restore/{$m[1]}"])['status'];
		if ($status !== 201) {
			throw new \RuntimeException("Restoring $name failed: $status");
		}
	}

	public function fileId(string $path): int {
		$response = $this->request(
			'PROPFIND',
			$this->dav($path),
			'<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><oc:fileid/></d:prop></d:propfind>',
			['Depth: 0', 'Content-Type: application/xml'],
		);
		if ($response['status'] !== 207 || preg_match('#<oc:fileid>(\d+)</oc:fileid>#', $response['body'], $m) !== 1) {
			throw new \RuntimeException("PROPFIND $path failed: {$response['status']}");
		}
		return (int)$m[1];
	}
}
