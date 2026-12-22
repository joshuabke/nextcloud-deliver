import { t } from './l10n.js'
import { aboutWholeAsset } from './merge.js'

/**
 * The Comment list's two groups (#398): those about the whole Asset under a
 * heading of their own at the top, the rest "On the timeline" after them.
 * Where both are there, each heading folds its group away and back; the
 * browser remembers which are folded, for every Version alike.
 */

const KEY = 'deliver.commentGroups'

/**
 * @param {{inFrame: ?number}} thread - a Comment
 * @return {'whole'|'timeline'} the group it stands in
 */
export const groupOf = (thread) => aboutWholeAsset(thread) ? 'whole' : 'timeline'

/**
 * @param {object[]} threads - the Comments the list shows, in its order, those about the whole Asset first
 * @param {{whole?: boolean, timeline?: boolean}} folded - which groups are folded away
 * @return {Array<{id: string, heading: ?string, count: number, foldable: boolean, folded: boolean, threads: object[]}>} the groups in order, each with the Comments it shows: none while folded; folding only where both groups are there, a heading only where those about the whole Asset are
 */
export function commentGroups(threads, folded = {}) {
	const whole = threads.filter(aboutWholeAsset)
	const timeline = threads.filter((thread) => !aboutWholeAsset(thread))
	if (whole.length === 0) {
		return [{ id: 'timeline', heading: null, count: timeline.length, foldable: false, folded: false, threads: timeline }]
	}
	const groups = [
		{ id: 'whole', heading: t('deliver', 'About the whole Asset'), all: whole },
		{ id: 'timeline', heading: t('deliver', 'On the timeline'), all: timeline },
	].filter((group) => group.all.length > 0)
	const foldable = groups.length > 1
	return groups.map(({ all, ...group }) => {
		const away = foldable && folded[group.id] === true
		return { ...group, count: all.length, foldable, folded: away, threads: away ? [] : all }
	})
}

/**
 * @param {() => Storage} [storage] - gives localStorage, unless a test brings its own; asked inside the try, as the accessor itself may throw
 * @return {{whole: boolean, timeline: boolean}} which groups this browser keeps folded; neither where storage is closed, throws or holds something else
 */
export function readFolded(storage = () => globalThis.localStorage) {
	try {
		const raw = JSON.parse(storage().getItem(KEY))
		return { whole: raw?.whole === true, timeline: raw?.timeline === true }
	} catch {
		return { whole: false, timeline: false }
	}
}

/**
 * @param {{whole: boolean, timeline: boolean}} folded - which groups are folded
 * @param {() => Storage} [storage] - gives localStorage, unless a test brings its own
 */
export function writeFolded(folded, storage = () => globalThis.localStorage) {
	try {
		storage().setItem(KEY, JSON.stringify({ whole: folded.whole === true, timeline: folded.timeline === true }))
	} catch {
		// Then they stay as they are until the page is left
	}
}
