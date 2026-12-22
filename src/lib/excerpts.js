/**
 * Excerpts and their Sources (ADR 0026): on a Member's Review view a
 * Version shows the Comments of its Source or Excerpts where the two overlap,
 * placed by the server in its own Frames and marked with `from`, the
 * Version they belong to. Pure, so the store and the views only use it.
 */

/**
 * A Comment of the other side within the Version shown: a Range reaching
 * past either end is cut there, as the player and the exports show it; the
 * server sends where it lies, not clipped.
 *
 * @param {{from?: ?object, inFrame: ?number, outFrame: ?number}} comment - a Comment as the API lists it
 * @param {?number} durationFrames - the Version's length in Frames, null while unknown
 * @return {object} the Comment, cut to the Version where it is from the other side
 */
export function clipped(comment, durationFrames) {
	if (!comment.from || comment.inFrame === null) {
		return comment
	}
	const last = durationFrames ? durationFrames - 1 : Infinity
	const inFrame = Math.max(0, Math.min(last, comment.inFrame))
	const outFrame = comment.outFrame === null ? null : Math.max(inFrame, Math.min(last, comment.outFrame))
	return inFrame === comment.inFrame && outFrame === comment.outFrame ? comment : { ...comment, inFrame, outFrame }
}

/** What a Comment's answer to an edit, a reaction or an attachment says of its own Version, not of the one shown */
const PLACE = ['from', 'resolvedIn']
const PLACE_ACROSS = ['inFrame', 'outFrame', 'resolved']

/**
 * The answer about a Comment, as the Version shown has it: editing, reacting
 * and attaching answer it as on its own Version, so where it shows across
 * its place, its `from` and whether it is resolved here stay as they were.
 * An answer that carries `from` is already as shown.
 *
 * @param {object} answer - the Comment as the server answered
 * @param {?object} shown - the same Comment as the list had it, if it did
 * @return {object} the Comment for the list
 */
export function asShown(answer, shown) {
	if (!shown || 'from' in answer) {
		return answer
	}
	const kept = shown.from ? [...PLACE, ...PLACE_ACROSS] : PLACE
	return { ...answer, ...Object.fromEntries(kept.filter((key) => key in shown).map((key) => [key, shown[key]])) }
}

/**
 * Whether a Comment was made before its file was overwritten, so perhaps
 * about another picture (ADR 0018): one from the other side goes by its own
 * file, not by the one shown. A Comment of the same second counts, as
 * timestamps count whole seconds.
 *
 * @param {{from?: ?{overwrittenAt: ?number}, createdAt: number}} comment - a Comment as the API lists it
 * @param {?number} overwrittenAt - when the file of the Version shown was overwritten under its Comments, or null
 * @return {?number} when its file was overwritten, null where that was before it or never
 */
export function overwrittenSince(comment, overwrittenAt) {
	const at = comment.from ? comment.from.overwrittenAt : overwrittenAt
	return at !== null && comment.createdAt <= at ? at : null
}

/**
 * @param {{from?: ?object}} comment - a Comment as the list has it
 * @param {{canComment: ?boolean, canEditOwn: boolean, canDeleteOwn: boolean, manages: boolean, me: ?object}} rights - what the person may do on the Version shown
 * @return {{reply: boolean, editOwn: boolean, deleteOwn: boolean, deleteAny: boolean}} what they may do with it: on a Comment from the other side what its own Version lets them, as the server checks there
 */
export function rightsOn(comment, rights) {
	if (comment.from) {
		return { reply: comment.from.canReply === true, editOwn: comment.from.canEditOwn === true, deleteOwn: comment.from.canEditOwn === true, deleteAny: comment.from.manages === true }
	}
	return {
		reply: rights.canComment === true && rights.me?.type !== 'unnamed',
		editOwn: rights.canEditOwn,
		deleteOwn: rights.canDeleteOwn,
		deleteAny: rights.manages,
	}
}

/**
 * @param {{source: ?object, excerpts: Array<object>}} version - the Version, as the Review view has it
 * @return {Array<object>} the Versions linked to it whose Comments cannot be placed on it, as a file carries no start
 */
export function unplaced(version) {
	return [version?.source, ...(version?.excerpts ?? [])].filter((ref) => ref && !ref.placed)
}
