import { describe, expect, it } from 'bun:test'
import { commentGroups, groupOf, readFolded, writeFolded } from './commentGroups.js'

const whole = (id) => ({ id, inFrame: null })
const timed = (id) => ({ id, inFrame: id * 10 })
const ids = (group) => group.threads.map((each) => each.id)

/**
 * @return {object} a Storage that keeps what it is given
 */
function memory() {
	const values = new Map()
	return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)) }
}

describe('the Comment list groups (#398)', () => {
	it('shows no heading and folds nothing where no Comment is about the whole Asset', () => {
		const groups = commentGroups([timed(1), timed(2)], { timeline: true })
		expect(groups).toEqual([{ id: 'timeline', heading: null, count: 2, foldable: false, folded: false, threads: [timed(1), timed(2)] }])
	})

	it('heads those about the whole Asset, and folds nothing where they are alone', () => {
		const groups = commentGroups([whole(1), whole(2)], { whole: true })
		expect(groups.map((group) => [group.id, group.heading, group.foldable, ids(group)])).toEqual([['whole', 'About the whole Asset', false, [1, 2]]])
	})

	it('folds either group away where both are there, keeping its heading and count', () => {
		const threads = [whole(1), timed(2), timed(3)]
		expect(commentGroups(threads).map((group) => [group.id, group.heading, group.foldable, group.folded, ids(group)]))
			.toEqual([['whole', 'About the whole Asset', true, false, [1]], ['timeline', 'On the timeline', true, false, [2, 3]]])
		expect(commentGroups(threads, { timeline: true }).map((group) => [group.folded, group.count, ids(group)])).toEqual([[false, 1, [1]], [true, 2, []]])
		expect(commentGroups(threads, { whole: true, timeline: true }).map((group) => ids(group))).toEqual([[], []])
	})

	it('tells which group a Comment stands in', () => {
		expect(groupOf(whole(1))).toBe('whole')
		expect(groupOf(timed(1))).toBe('timeline')
	})

	it('remembers which groups are folded, and folds none where storage holds nothing or fails', () => {
		const storage = memory()
		expect(readFolded(() => storage)).toEqual({ whole: false, timeline: false })
		writeFolded({ whole: false, timeline: true }, () => storage)
		expect(readFolded(() => storage)).toEqual({ whole: false, timeline: true })
		storage.setItem('deliver.commentGroups', 'not json')
		expect(readFolded(() => storage)).toEqual({ whole: false, timeline: false })
		const closed = () => {
			throw new Error('closed')
		}
		expect(readFolded(closed)).toEqual({ whole: false, timeline: false })
		expect(() => writeFolded({ whole: true, timeline: false }, closed)).not.toThrow()
	})
})
