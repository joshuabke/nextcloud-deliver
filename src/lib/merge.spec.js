import { describe, expect, it } from 'vitest'
import { lacksAny, mergeComments } from './merge.js'

const comment = (id, inFrame, body = 'x') => ({ id, inFrame, body, parentId: null })

describe('polling merge', () => {
	it('tells when a Comment shows here that the poll brought no change of, as after linking a Source (ADR 0026)', () => {
		expect(lacksAny(mergeComments([comment(1, 10)], [], [1, 2]), [1, 2])).toBe(true)
		expect(lacksAny(mergeComments([comment(1, 10)], [comment(2, 20)], [2]), [2])).toBe(false)
	})

	it('adds what is new and keeps Frame order', () => {
		const merged = mergeComments([comment(1, 100)], [comment(2, 50)], null)
		expect(merged.map((c) => c.id)).toEqual([2, 1])
	})

	it('puts the Comments about the whole Asset first, before Frame 0 (#398)', () => {
		const merged = mergeComments([comment(1, 0), comment(2, 30)], [comment(4, null), comment(3, null)], null)
		expect(merged.map((c) => c.id)).toEqual([3, 4, 1, 2])
	})

	it('replaces a Comment that changed', () => {
		const merged = mergeComments([comment(1, 100, 'old')], [comment(1, 100, 'new')], null)
		expect(merged).toHaveLength(1)
		expect(merged[0].body).toBe('new')
	})

	it('drops what someone else deleted', () => {
		const merged = mergeComments([comment(1, 10), comment(2, 20)], [], [2])
		expect(merged.map((c) => c.id)).toEqual([2])
	})

	it('gives the same list back when a poll brings no change, so nothing that watches it draws again', () => {
		const current = [comment(1, 10), comment(2, 20)]
		expect(mergeComments(current, [], [2, 1])).toBe(current)
	})

	it('keeps everything when no id list came with the answer', () => {
		const merged = mergeComments([comment(1, 10), comment(2, 20)], [], null)
		expect(merged).toHaveLength(2)
	})
})
