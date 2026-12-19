import assetIcon from '@mdi/svg/svg/filmstrip.svg?raw'
import audioIcon from '@mdi/svg/svg/waveform.svg?raw'
import { t } from './l10n.js'
import { isStill } from './media.js'
import { runtime } from './timecode.js'

/**
 * What a phone's sheet shows above the menu of an Asset: its newest Version's
 * still, file name, number and who delivered it, from the Project's or the
 * Review view's payload alike
 *
 * @param {object} newest - the Asset's newest Version
 * @return {object} the sheet's head
 */
export function versionHead(newest) {
	const audio = newest.mimeType?.startsWith('audio/')
	return {
		name: newest.name,
		icon: audio ? audioIcon : assetIcon,
		fileId: !audio && newest.state === 'ready' ? newest.fileId : null,
		scrubUrl: newest.scrubUrl ?? newest.derived?.scrub?.url ?? null,
		comments: newest.comments,
		runtime: isStill(newest) ? null : runtime(newest.durationFrames, newest.fps),
		line: [t('deliver', 'V{number}', { number: newest.number }), newest.deliveredBy?.name].filter(Boolean).join(' · '),
		timestamp: newest.createdAt,
	}
}

/**
 * The entries of a menu in the groups a phone's sheet shows them in: an
 * entry with a group of its own begins a new group, one without stays with
 * the one before, and whatever is dangerous comes last together, as the
 * menus list it.
 *
 * @param {Array<{group?: string, danger?: boolean}>} items - the menu's entries, in their order
 * @return {Array<Array<object>>} the same entries, in groups
 */
export function groupItems(items) {
	const groups = []
	let last
	for (const item of items) {
		const key = item.danger ? 'danger' : (item.group ?? last)
		if (groups.length === 0 || key !== last) {
			groups.push([])
		}
		groups.at(-1).push(item)
		last = key
	}
	return groups
}

/**
 * Entries seldom wanted, under one entry of the menu that shows them in its
 * place (#310); one alone stays in the menu as it is, where folding it would
 * only cost a step
 *
 * @param {{label: string, icon?: string, group?: string, key?: string}} entry - the entry they go under, with the group it stands in
 * @param {Array<object|false>} children - the entries, false where one is not offered
 * @return {object[]} that entry with them, the one entry in its group, or none
 */
export function fold(entry, children) {
	const kept = children.filter(Boolean)
	if (kept.length > 1) {
		return [{ ...entry, items: kept }]
	}
	return kept.map((item) => ({ ...item, group: entry.group }))
}
