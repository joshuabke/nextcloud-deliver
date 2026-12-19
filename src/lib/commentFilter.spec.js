import { describe, expect, it } from 'bun:test'
import { commenters, filterComments, filtering, filterName, loosen, NO_FILTER, offersPeople, personKey, pickShow, showTicked, sortComments } from './commentFilter.js'

const anna = { type: 'user', id: 'anna', name: 'Anna' }
const bea = { type: 'reviewer', id: 7, name: 'Bea' }
const otherBea = { type: 'reviewer', id: 9, name: 'Bea' }
const carl = { type: 'user', id: 'carl', name: 'Carl' }

/**
 * @param {object} fields - what sets the Comment apart
 * @return {object} a top-level Comment with its Replies
 */
const comment = (fields) => ({ body: '', resolved: false, attachments: [], annotation: null, replies: [], createdAt: fields.id, ...fields })

const threads = [
	comment({ id: 1, author: carl, body: 'too dark', replies: [comment({ id: 4, author: bea, body: 'agreed' })] }),
	comment({ id: 2, author: anna, body: 'cut here', resolved: true, annotation: [{ kind: 'arrow' }] }),
	comment({ id: 3, author: bea, body: 'see the still', attachments: [{ id: 1 }] }),
	comment({ id: 5, author: otherBea, body: 'logo', replies: [comment({ id: 6, author: anna, attachments: [{ id: 2 }] })] }),
]
const ids = (list) => list.map((each) => each.id)

describe('the Comment list filter', () => {
	it('shows everything as it opens', () => {
		expect(ids(filterComments(threads, NO_FILTER))).toEqual([1, 2, 3, 5])
		expect(filtering(NO_FILTER, threads)).toBe(false)
	})

	it('lists who wrote a Comment or a Reply once each, by name, two Reviewers of one name apart', () => {
		expect(commenters(threads).map((each) => each.key)).toEqual(['user:anna', 'reviewer:7', 'reviewer:9', 'user:carl'])
	})

	it('shows the Comments someone picked wrote or replied to', () => {
		expect(ids(filterComments(threads, { ...NO_FILTER, people: [personKey(bea)] }))).toEqual([1, 3])
		expect(ids(filterComments(threads, { ...NO_FILTER, people: [personKey(otherBea), personKey(anna)] }))).toEqual([2, 5])
	})

	it('shows those with attachments, or a Drawing, on the Comment or a Reply', () => {
		expect(ids(filterComments(threads, { ...NO_FILTER, attachments: true }))).toEqual([3, 5])
		expect(ids(filterComments(threads, { ...NO_FILTER, drawing: true }))).toEqual([2])
	})

	it('combines every part with the state and the search', () => {
		const filter = { ...NO_FILTER, show: 'open', people: [personKey(bea)], attachments: true }
		expect(ids(filterComments(threads, filter))).toEqual([3])
		expect(ids(filterComments(threads, { ...filter, attachments: false, query: 'AGREED' }))).toEqual([1])
		expect(ids(filterComments(threads, { ...filter, show: 'resolved' }))).toEqual([])
	})

	it('ignores someone picked who wrote nothing here, so another Version or a deleted Comment hides nothing', () => {
		const filter = { ...NO_FILTER, people: ['user:gone'] }
		expect(ids(filterComments(threads, filter))).toEqual([1, 2, 3, 5])
		expect(filtering(filter, threads)).toBe(false)
		expect(filterName(filter, threads)).toBe('All Comments')
	})

	it('offers the people where more than one commented, or one alone who is picked, so the pick can be taken back', () => {
		const alone = threads.filter((each) => each.id === 2).map((each) => ({ ...each, replies: [] }))
		expect(offersPeople(NO_FILTER, threads)).toBe(true)
		expect(offersPeople(NO_FILTER, alone)).toBe(false)
		expect(offersPeople({ ...NO_FILTER, people: ['user:carl'] }, alone)).toBe(false)
		expect(offersPeople({ ...NO_FILTER, people: ['user:anna'] }, alone)).toBe(true)
	})

	it('names the filter after its parts', () => {
		expect(filterName(NO_FILTER, threads)).toBe('All Comments')
		expect(filterName({ ...NO_FILTER, show: 'open' }, threads)).toBe('Unresolved')
		expect(filterName({ ...NO_FILTER, people: ['user:carl'], drawing: true }, threads)).toBe('Carl, With a drawing')
		expect(filterName({ ...NO_FILTER, show: 'resolved', people: ['user:carl', 'reviewer:7'], attachments: true }, threads))
			.toBe('Resolved, 2 people, With attachments')
	})

	it('shows only those about the whole Asset, or only the Internal ones, each with its Replies (#398, #402)', () => {
		const more = [
			...threads,
			comment({ id: 7, author: anna, body: 'overall fine', inFrame: null, replies: [comment({ id: 8, author: carl, inFrame: null })] }),
			comment({ id: 9, author: anna, body: 'between us', internal: true }),
			comment({ id: 10, author: carl, body: 'both', inFrame: null, internal: true }),
		]
		expect(ids(filterComments(more, { ...NO_FILTER, whole: true }))).toEqual([7, 10])
		expect(ids(filterComments(more, { ...NO_FILTER, internal: true }))).toEqual([9, 10])
		expect(ids(filterComments(more, { ...NO_FILTER, whole: true, internal: true }))).toEqual([10])
		expect(filtering({ ...NO_FILTER, whole: true }, more)).toBe(true)
		expect(filtering({ ...NO_FILTER, internal: true }, more)).toBe(true)
		expect(filterName({ ...NO_FILTER, show: 'open', whole: true, internal: true }, more)).toBe('Unresolved, Whole Asset, Internal')
		expect(loosen({ ...NO_FILTER, internal: true, whole: true }, more[0], more)).toEqual(NO_FILTER)
		expect(loosen({ ...NO_FILTER, internal: true, whole: true }, more[5], more)).toEqual({ ...NO_FILTER, internal: true })
	})

	it('ticks All Comments only while nothing narrows the list, the search aside', () => {
		const ticked = (filter) => ['all', 'open', 'resolved'].filter((id) => showTicked(filter, id, threads))
		expect(ticked(NO_FILTER)).toEqual(['all'])
		expect(ticked({ ...NO_FILTER, query: 'cut' })).toEqual(['all'])
		expect(ticked({ ...NO_FILTER, show: 'open' })).toEqual(['open'])
		expect(ticked({ ...NO_FILTER, show: 'resolved', drawing: true })).toEqual(['resolved'])
		for (const part of [{ attachments: true }, { drawing: true }, { whole: true }, { internal: true }, { people: [personKey(bea)] }]) {
			expect(ticked({ ...NO_FILTER, ...part })).toEqual([])
		}
		// Someone picked who wrote nothing here filters nothing
		expect(ticked({ ...NO_FILTER, people: ['user:gone'] })).toEqual(['all'])
	})

	it('takes every part but the search off for All Comments, and a ticked state back to any', () => {
		const filter = { ...NO_FILTER, show: 'open', people: [personKey(bea), 'user:gone'], attachments: true, drawing: true, whole: true, internal: true, query: 'cut' }
		expect(pickShow(filter, 'all')).toEqual({ ...NO_FILTER, query: 'cut' })
		expect(pickShow(filter, 'resolved')).toEqual({ ...filter, show: 'resolved' })
		expect(pickShow(filter, 'open')).toEqual({ ...filter, show: 'all' })
		expect(pickShow(NO_FILTER, 'all')).toEqual(NO_FILTER)
		expect(filter.show).toBe('open')
	})

	it('takes off only the parts that hide a Comment jumped to', () => {
		const filter = { ...NO_FILTER, show: 'resolved', people: [personKey(anna)], attachments: true, query: 'cut' }
		expect(loosen(filter, threads[1], threads)).toEqual({ ...filter, attachments: false })
		expect(loosen(filter, threads[0], threads)).toEqual(NO_FILTER)
		const shows = { ...NO_FILTER, drawing: true }
		expect(loosen(shows, threads[1], threads)).toBe(shows)
	})
})

describe('the Comment list order', () => {
	it('keeps the Frame order by default', () => {
		expect(ids(sortComments(threads, 'frame'))).toEqual([1, 2, 3, 5])
	})

	it('puts the newest first', () => {
		expect(ids(sortComments(threads, 'newest'))).toEqual([5, 3, 2, 1])
	})

	it('goes by author, each one\'s in Frame order, two of one name apart', () => {
		const more = [...threads, comment({ id: 8, author: bea, body: 'later' })]
		expect(ids(sortComments(more, 'author'))).toEqual([2, 3, 8, 5, 1])
		expect(ids(more)).toEqual([1, 2, 3, 5, 8])
	})

	it('sorts an Internal Comment as any other in every order (#402)', () => {
		// As on the preview: eight Comments on one Frame, the Internal one written last there, one on Frame 0 after it
		const same = (fields) => comment({ inFrame: 887, author: bea, ...fields })
		const all = [
			comment({ id: 46, inFrame: 0, author: bea, createdAt: 50 }),
			same({ id: 37, author: anna, createdAt: 10 }),
			same({ id: 38, createdAt: 11 }),
			same({ id: 45, author: anna, internal: true, createdAt: 40 }),
			same({ id: 39, createdAt: 12 }),
		]
		expect(ids(sortComments(all, 'frame'))).toEqual([46, 37, 38, 45, 39])
		expect(ids(sortComments(all, 'newest'))).toEqual([46, 45, 39, 38, 37])
		expect(ids(sortComments(all, 'author'))).toEqual([37, 45, 46, 38, 39])
	})

	it('keeps the Comments about the whole Asset at the top in every order (#398)', () => {
		const whole = [comment({ id: 9, author: anna, inFrame: null, createdAt: 1 }), comment({ id: 10, author: carl, inFrame: null, createdAt: 2 })]
		const all = [...whole, ...threads]
		expect(ids(sortComments(all, 'frame'))).toEqual([9, 10, 1, 2, 3, 5])
		expect(ids(sortComments(all, 'newest'))).toEqual([10, 9, 5, 3, 2, 1])
		expect(ids(sortComments(all, 'author'))).toEqual([9, 10, 2, 3, 5, 1])
	})
})
