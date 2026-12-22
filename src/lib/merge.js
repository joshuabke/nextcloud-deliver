/**
 * @param {{inFrame: ?number}} comment - a Comment
 * @return {boolean} whether it is about the whole Asset, without a Frame (#398)
 */
export const aboutWholeAsset = (comment) => comment.inFrame === null

/**
 * The list's order: those about the whole Asset first, then by Frame, each in the order written
 *
 * @param {{id: number, inFrame: ?number}} a - a Comment
 * @param {{id: number, inFrame: ?number}} b - another
 * @return {number} as Array.prototype.sort wants it
 */
export const inFrameOrder = (a, b) => Number(!aboutWholeAsset(a)) - Number(!aboutWholeAsset(b)) || (a.inFrame ?? 0) - (b.inFrame ?? 0) || a.id - b.id

/**
 * @param {Array<{id: number}>} comments - the Comments on screen, a poll's answer merged in
 * @param {Array<number>} ids - every Comment id the Version shows
 * @return {boolean} whether one of them is missing on screen: it shows here without having changed since, as a Source was linked, or was written while the poll before was being answered
 */
export function lacksAny(comments, ids) {
	const here = new Set(comments.map((comment) => comment.id))
	return ids.some((id) => !here.has(id))
}

/**
 * Folds one `changes?since=` answer into the list on screen: a changed
 * Comment replaces its old copy, a new one is added, and one missing from
 * `ids` was deleted by someone else.
 *
 * @param {Array<object>} current - the Comments on screen
 * @param {Array<object>} changed - Comments new or changed since the last poll
 * @param {Array<number>|null} ids - every Comment id that still exists
 * @return {Array<object>} the merged list, Frame order with those about the whole Asset first; `current` itself where nothing changed, so a poll redraws nothing
 */
export function mergeComments(current, changed, ids) {
	const alive = ids === null ? null : new Set(ids)
	if (changed.length === 0 && (alive === null || (alive.size === current.length && current.every((comment) => alive.has(comment.id))))) {
		return current
	}
	const byId = new Map(current.map((comment) => [comment.id, comment]))
	for (const comment of changed) {
		byId.set(comment.id, comment)
	}
	return [...byId.values()]
		.filter((comment) => alive === null || alive.has(comment.id))
		.sort(inFrameOrder)
}
