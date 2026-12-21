import { describe, expect, it } from 'vitest'
import { asShown, clipped, replyAsShown, rightsOn, unplaced } from './excerpts.js'

const from = { versionId: 7, assetId: 3, assetName: 'Concert', number: 2, canReply: true, canEditOwn: true, manages: false }

describe('clipped', () => {
	it('cuts a Range of the other side to the Version\'s ends', () => {
		expect(clipped({ from, inFrame: -500, outFrame: 500 }, 3000)).toMatchObject({ inFrame: 0, outFrame: 500 })
		expect(clipped({ from, inFrame: 2500, outFrame: 4000 }, 3000)).toMatchObject({ inFrame: 2500, outFrame: 2999 })
		expect(clipped({ from, inFrame: -20, outFrame: 4000 }, null)).toMatchObject({ inFrame: 0, outFrame: 4000 })
	})

	it('leaves the Version\'s own Comments and those within it as they are', () => {
		const own = { from: null, inFrame: -1, outFrame: null }
		expect(clipped(own, 10)).toBe(own)
		const inside = { from, inFrame: 5, outFrame: null }
		expect(clipped(inside, 10)).toBe(inside)
	})
})

describe('asShown', () => {
	const shown = { id: 1, from, inFrame: 500, outFrame: null, resolved: true, resolvedIn: [], body: 'old' }

	it('keeps where a Comment of the other side stands here when its own Version answers an edit', () => {
		const answer = { id: 1, inFrame: 3500, outFrame: null, resolved: false, body: 'new' }
		expect(asShown(answer, shown)).toEqual({ ...shown, body: 'new' })
	})

	it('takes an answer that is already as shown', () => {
		const answer = { ...shown, from, resolved: false }
		expect(asShown(answer, shown)).toBe(answer)
	})

	it('keeps the hints on the Version\'s own Comments', () => {
		const own = { id: 2, from: null, inFrame: 4, resolved: false, resolvedIn: [{ versionId: 9 }] }
		expect(asShown({ id: 2, inFrame: 4, resolved: true }, own)).toEqual({ id: 2, from: null, inFrame: 4, resolved: true, resolvedIn: [{ versionId: 9 }] })
		expect(asShown({ id: 3 }, null)).toEqual({ id: 3 })
	})
})

it('puts a Reply written across where its Comment stands', () => {
	expect(replyAsShown({ id: 5, inFrame: 3500, outFrame: null }, { from, inFrame: 500, outFrame: null })).toMatchObject({ inFrame: 500, from })
	const reply = { id: 6, inFrame: 4 }
	expect(replyAsShown(reply, { from: null, inFrame: 4 })).toBe(reply)
})

it('reads what may be done with a Comment of the other side from its own Version', () => {
	const rights = { canComment: true, canEditOwn: true, canDeleteOwn: true, manages: true, me: { type: 'user', id: 'jo' } }
	expect(rightsOn({ from: { ...from, canReply: false } }, rights)).toEqual({ reply: false, editOwn: true, deleteOwn: true, deleteAny: false })
	expect(rightsOn({ from: null }, rights)).toEqual({ reply: true, editOwn: true, deleteOwn: true, deleteAny: true })
	expect(rightsOn({}, { ...rights, me: { type: 'unnamed' } }).reply).toBe(false)
})

it('names the linked Versions without a place', () => {
	expect(unplaced({ source: { versionId: 1, placed: false }, excerpts: [{ versionId: 2, placed: true }] })).toEqual([{ versionId: 1, placed: false }])
	expect(unplaced({ source: null, excerpts: [] })).toEqual([])
	expect(unplaced(null)).toEqual([])
})
