/**
 * The search on the Project list (story 198): what is worth asking the
 * server, the piece of a Comment shown around what was found, and where a hit
 * leads.
 */

import { t } from './l10n.js'
import { aboutWholeAsset } from './merge.js'
import { formatRange } from './timecode.js'

/** Shorter text finds nothing, as on the server (SearchService::MIN_LENGTH) */
export const MIN_QUERY = 2

/**
 * @param {string} text - what was typed
 * @return {boolean} whether to search all Projects for it, rather than only filter the Project tiles by name
 */
export const searchable = (text) => [...text.trim()].length >= MIN_QUERY

/**
 * The piece of a Comment around the first place that holds the text, cut at
 * words where it can, with an ellipsis where it was cut, for the hit to show
 * the match highlighted. A Comment whose text holds it nowhere (a mention
 * found by the user id the reader sees as a name) shows from its start.
 *
 * @param {string} body - the Comment as people read it
 * @param {string} text - what was searched for
 * @param {number} [around] - characters at most on either side of the match
 * @return {{before: string, match: string, after: string}} the three parts in order
 */
export function snippet(body, text, around = 60) {
	const flat = body.replace(/\s+/g, ' ').trim()
	const needle = text.trim().replace(/\s+/g, ' ')
	const at = needle === '' ? -1 : flat.toLocaleLowerCase().indexOf(needle.toLocaleLowerCase())
	if (at < 0) {
		return { before: '', match: '', after: cutEnd(flat, 2 * around) }
	}
	const end = at + needle.length
	return {
		before: cutStart(flat.slice(0, at), around),
		match: flat.slice(at, end),
		after: cutEnd(flat.slice(end), around),
	}
}

/**
 * @param {string} text - what comes before the match
 * @param {number} most - characters to keep at most
 * @return {string} its end, from a word on, after an ellipsis where it was cut
 */
function cutStart(text, most) {
	if (text.length <= most) {
		return text
	}
	const tail = text.slice(text.length - most)
	const space = tail.indexOf(' ')
	return '…' + (space >= 0 && space < most / 2 ? tail.slice(space + 1) : tail)
}

/**
 * @param {string} text - what comes after the match
 * @param {number} most - characters to keep at most
 * @return {string} its start, up to a word's end, with an ellipsis where it was cut
 */
function cutEnd(text, most) {
	if (text.length <= most) {
		return text
	}
	const head = text.slice(0, most)
	const space = head.lastIndexOf(' ')
	return (space > most / 2 ? head.slice(0, space) : head) + '…'
}

/**
 * @param {{inFrame: ?number, outFrame: ?number, clock: object}} hit - a Comment found, with its Version's clock
 * @return {string|null} its Frame or Range as the Review view shows it, "Whole Asset" for one without a Frame (story 195); none on a Still, which has no time
 */
export function hitPlace(hit) {
	if (hit.clock.still) {
		return null
	}
	return aboutWholeAsset(hit) ? t('deliver', 'Whole Asset') : formatRange(hit, hit.clock)
}

/**
 * Where a hit leads: a Project to its page, an Asset to the Review view of
 * the newest Version the Member opens, a Comment to the Review view at that
 * Comment (?comment=, #394).
 *
 * @param {'projects'|'assets'|'comments'} kind - which group the hit is in
 * @param {{id: number, versionId?: number}} hit - as the server sends it
 * @return {{path: string, query?: object}} the route
 */
export function hitRoute(kind, hit) {
	if (kind === 'projects') {
		return { path: `/projects/${hit.id}` }
	}
	if (kind === 'assets') {
		return { path: `/versions/${hit.versionId}` }
	}
	return { path: `/versions/${hit.versionId}`, query: { comment: String(hit.id) } }
}
