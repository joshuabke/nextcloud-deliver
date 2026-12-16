// A Comment has an address of its own (#394): the Review view of its Version
// with ?comment= its id, in the app for a Member and under the Review Link
// for a Reviewer, so a Reviewer can hand it on to others on the same link.

/** The query parameter that names the Comment to open */
const PARAM = 'comment'

/**
 * The address of a Comment, seen from the page it is copied on.
 * Nothing else of that page's query goes along: a Personal Link's key would
 * make whoever opens it that Reviewer, and the language is the opener's own.
 *
 * @param {string} href - the page address now
 * @param {number} versionId - the Version the Comment is on
 * @param {number} commentId - the Comment
 * @return {string} the Review view of that Version, opening at the Comment
 */
export function commentLink(href, versionId, commentId) {
	const url = new URL(href)
	// The app itself, or a Review Link's page under its token; an instance may run under a path or with index.php
	const [, app, link = ''] = url.pathname.match(/^(.*?\/apps\/deliver)(\/s\/[^/]+)?/) ?? [null, url.pathname.replace(/\/$/, '')]
	url.pathname = `${app}${link}/versions/${versionId}`
	url.search = ''
	url.hash = ''
	url.searchParams.set(PARAM, String(commentId))
	return url.toString()
}

/**
 * @param {string} href - a page address
 * @return {number|null} the Comment it asks to open, if any
 */
export function commentOf(href) {
	const id = Number(new URL(href).searchParams.get(PARAM))
	return Number.isInteger(id) && id > 0 ? id : null
}

/**
 * @param {string} href - a page address
 * @return {string} the same address without a Comment to open, so a reload or the next Version does not open it again
 */
export function withoutComment(href) {
	const url = new URL(href)
	url.searchParams.delete(PARAM)
	return url.toString()
}

/**
 * The thread a linked Comment is in: the Comment, or for a Reply the Comment it answers
 *
 * @param {Array<{id: number, parentId: number|null}>} comments - the Version's Comments and Replies
 * @param {number} id - the Comment the link names
 * @return {object|null} the top-level Comment, or null where the Version has no such Comment (deleted, or another Version's)
 */
export function threadOf(comments, id) {
	const comment = comments.find((each) => each.id === id)
	if (!comment) {
		return null
	}
	return comment.parentId === null ? comment : (comments.find((each) => each.id === comment.parentId) ?? null)
}
