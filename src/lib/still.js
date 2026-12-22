/**
 * The picture that stands for an Asset, the first of those offered that has
 * not failed to load: its Poster Frame (#391), else Nextcloud's preview. A
 * failure counts for its URL only, so a Poster Frame set later, under a URL
 * of its own, gets its try even where the preview failed before (no ffmpeg).
 *
 * @param {Array<?string>} urls - best first; null for one there is none of
 * @param {Set<string>} failed - the URLs that failed to load
 * @return {?string} the URL to show; null where none is left
 */
export function stillSource(urls, failed) {
	return urls.find((url) => url && !failed.has(url)) ?? null
}
