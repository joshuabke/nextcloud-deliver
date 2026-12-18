import { n, t } from './l10n.js'
import { aboutWholeAsset } from './merge.js'

/**
 * The filter and the order of the Comment list (stories 35, 38, 193): which
 * Comments it shows by state, by who took part, by attachments, by Drawing,
 * by being about the whole Asset or Internal, and by the search's words, all
 * together, and how it orders them.
 */

/** The menu's first choices: All Comments, which takes every part of the filter off, then Unresolved or Resolved, at most one */
export const SHOW_LABELS = {
	all: t('deliver', 'All Comments'),
	open: t('deliver', 'Unresolved'),
	resolved: t('deliver', 'Resolved'),
}

/** The list as it opens: every Comment */
export const NO_FILTER = Object.freeze({ show: 'all', people: [], attachments: false, drawing: false, whole: false, internal: false, query: '' })

/** The orders of the list, by Frame by default */
export const COMMENT_SORTS = [
	{ id: 'frame', label: t('deliver', 'In timeline order') },
	{ id: 'newest', label: t('deliver', 'Newest first') },
	{ id: 'author', label: t('deliver', 'Author') },
]

/**
 * @param {{type: string, id: string|number}} author - a Comment's author
 * @return {string} who they are, the same for each of their Comments; a Member and a Reviewer never share one
 */
export const personKey = (author) => `${author.type}:${author.id}`

/**
 * @param {object} thread - a Comment with its Replies
 * @return {object[]} the Comment and its Replies
 */
const partsOf = (thread) => [thread, ...(thread.replies ?? [])]

/**
 * @param {object[]} threads - Comments with their Replies
 * @return {Array<{key: string, author: object}>} everyone who wrote a Comment or a Reply among them, once each, by name
 */
export function commenters(threads) {
	const byKey = new Map()
	for (const part of threads.flatMap(partsOf)) {
		const key = personKey(part.author)
		if (!byKey.has(key)) {
			byKey.set(key, { key, author: part.author })
		}
	}
	return [...byKey.values()].sort((a, b) => a.author.name.localeCompare(b.author.name) || a.key.localeCompare(b.key))
}

/**
 * @param {object} filter - the list's filter, as NO_FILTER
 * @param {object[]} threads - every Comment of the Version, with its Replies
 * @return {string[]} the people picked who wrote something here; someone picked whose last Comment went filters nothing
 */
function pickedHere(filter, threads) {
	const here = new Set(commenters(threads).map((each) => each.key))
	return filter.people.filter((key) => here.has(key))
}

/**
 * @param {object} filter - the list's filter, as NO_FILTER
 * @param {object[]} threads - every Comment of the Version, with its Replies
 * @return {boolean} whether the menu offers the people: where more than one commented, or one is picked, so a pick can always be taken back
 */
export function offersPeople(filter, threads) {
	return commenters(threads).length > 1 || pickedHere(filter, threads).length > 0
}

/**
 * Each part looks at the Comment and its Replies alike, as the search does:
 * a thread someone picked replied to is theirs too
 *
 * @param {object} thread - a Comment with its Replies
 * @param {object} filter - the list's filter, as NO_FILTER
 * @param {string[]} people - the people picked who wrote something on this Version
 * @return {object} for each part of the filter, whether the thread passes it
 */
function verdict(thread, filter, people) {
	const parts = partsOf(thread)
	const words = filter.query.trim().toLocaleLowerCase()
	return {
		show: filter.show === 'all' || thread.resolved === (filter.show === 'resolved'),
		people: people.length === 0 || parts.some((part) => people.includes(personKey(part.author))),
		attachments: !filter.attachments || parts.some((part) => part.attachments?.length > 0),
		drawing: !filter.drawing || parts.some((part) => part.annotation?.length > 0),
		// Both belong to the thread: its Replies sit where it sits and take Internal from it (stories 195, 196)
		whole: !filter.whole || aboutWholeAsset(thread),
		internal: !filter.internal || thread.internal === true,
		query: words === '' || parts.some((part) => (part.body + ' ' + part.author.name).toLocaleLowerCase().includes(words)),
	}
}

/**
 * @param {object[]} threads - every Comment of the Version, with its Replies, in Frame order
 * @param {object} filter - the list's filter, as NO_FILTER
 * @return {object[]} those that pass every part of it
 */
export function filterComments(threads, filter) {
	const people = pickedHere(filter, threads)
	return threads.filter((thread) => Object.values(verdict(thread, filter, people)).every(Boolean))
}

/**
 * The filter with only the parts that hide this Comment taken off, so a jump
 * to it shows it and changes nothing else (#273)
 *
 * @param {object} filter - the list's filter, as NO_FILTER
 * @param {object} thread - the Comment to show, with its Replies
 * @param {object[]} threads - every Comment of the Version, with its Replies
 * @return {object} the filter itself where it shows the Comment already
 */
export function loosen(filter, thread, threads) {
	const passed = verdict(thread, filter, pickedHere(filter, threads))
	if (Object.values(passed).every(Boolean)) {
		return filter
	}
	return Object.fromEntries(Object.entries(filter).map(([part, value]) => [part, passed[part] ? value : NO_FILTER[part]]))
}

/**
 * @param {object} filter - the list's filter, as NO_FILTER
 * @param {object[]} threads - every Comment of the Version, with its Replies
 * @return {boolean} whether any part of it, the search aside, narrows the list
 */
export function filtering(filter, threads) {
	return filter.show !== 'all' || filter.attachments || filter.drawing || filter.whole || filter.internal || pickedHere(filter, threads).length > 0
}

/**
 * @param {object} filter - the list's filter, as NO_FILTER
 * @param {string} id - one of SHOW_LABELS
 * @param {object[]} threads - every Comment of the Version, with its Replies
 * @return {boolean} whether the menu ticks it: All Comments only while no part of the filter, the search aside, narrows the list
 */
export function showTicked(filter, id, threads) {
	return id === 'all' ? !filtering(filter, threads) : filter.show === id
}

/**
 * @param {object} filter - the list's filter, as NO_FILTER
 * @param {string} id - one of SHOW_LABELS, picked in the menu
 * @return {object} the filter after it: All Comments takes off every part but the search, its own field; the state ticked already goes back to any
 */
export function pickShow(filter, id) {
	if (id === 'all') {
		return { ...NO_FILTER, query: filter.query }
	}
	return { ...filter, show: filter.show === id ? 'all' : id }
}

/**
 * @param {object} filter - the list's filter, as NO_FILTER
 * @param {object[]} threads - every Comment of the Version, with its Replies
 * @return {string} what the filter's button says: the state, then who, then what the Comments carry
 */
export function filterName(filter, threads) {
	const picked = pickedHere(filter, threads)
	const names = commenters(threads).filter((each) => picked.includes(each.key)).map((each) => each.author.name)
	const parts = [
		filter.show === 'all' ? null : SHOW_LABELS[filter.show],
		names.length === 1 ? names[0] : names.length > 1 ? n('deliver', '%n person', '%n people', names.length) : null,
		filter.attachments ? t('deliver', 'With attachments') : null,
		filter.drawing ? t('deliver', 'With a drawing') : null,
		filter.whole ? t('deliver', 'Whole Asset') : null,
		filter.internal ? t('deliver', 'Internal') : null,
	].filter(Boolean)
	return parts.length ? parts.join(', ') : SHOW_LABELS.all
}

/**
 * @param {object[]} threads - Comments in Frame order, those about the whole Asset first
 * @param {string} sort - one of COMMENT_SORTS
 * @return {object[]} a sorted copy: newest first, or by their authors' names and each one's in Frame order; in every order those about the whole Asset stay at the top (#398)
 */
export function sortComments(threads, sort) {
	const sorted = sort === 'newest'
		? [...threads].sort((a, b) => b.createdAt - a.createdAt || b.id - a.id)
		: sort === 'author'
			? [...threads].sort((a, b) => a.author.name.localeCompare(b.author.name) || personKey(a.author).localeCompare(personKey(b.author)))
			: threads
	return [...sorted.filter(aboutWholeAsset), ...sorted.filter((thread) => !aboutWholeAsset(thread))]
}
