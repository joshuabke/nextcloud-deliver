import { describe, expect, it } from 'vitest'
import { afterReset, approveLocked, clampSwitches, givable, resetLocked, shareLocked } from './access.js'

const row = (over) => ({ owner: false, canShare: true, level: 'comment', share: false, approve: false, ...over })
const all = { share: true, approve: true }
const nothing = { share: false, approve: false }

describe('clampSwitches', () => {
	it('turns Share and Approve off on None', () => {
		expect(clampSwitches({ level: 'none', share: true, approve: true })).toEqual({ level: 'none', share: false, approve: false })
	})

	it('turns Approve off on View, keeps Share', () => {
		expect(clampSwitches({ level: 'view', share: true, approve: true })).toEqual({ level: 'view', share: true, approve: false })
	})

	it('keeps both on Comment and Manage', () => {
		for (const level of ['comment', 'manage']) {
			expect(clampSwitches({ level, share: true, approve: true })).toEqual({ level, share: true, approve: true })
		}
	})

	it('does not touch its argument', () => {
		const next = { level: 'none', share: true, approve: true }
		clampSwitches(next)
		expect(next.share).toBe(true)
	})
})

describe('givable', () => {
	const manager = { level: 'manage', share: false, approve: true }

	it('is what I have myself where somebody owns the Project', () => {
		expect(givable({ owned: true, access: manager })).toEqual(manager)
		expect(givable({ owned: true, access: { ...manager, share: true } }).share).toBe(true)
	})

	it('is both switches where nobody owns it', () => {
		expect(givable({ owned: false, access: { ...manager, approve: false } })).toEqual({ ...manager, ...all })
	})
})

describe('shareLocked', () => {
	it('is free for a Member who may share, on a level that sees the Project', () => {
		expect(shareLocked(row(), all)).toBeNull()
	})

	it('locks the owner, a row Files does not let share, and None', () => {
		expect(shareLocked(row({ owner: true }), all)).not.toBeNull()
		expect(shareLocked(row({ canShare: false }), all)).not.toBeNull()
		expect(shareLocked(row({ level: 'none' }), all)).not.toBeNull()
	})

	it('locks giving what I lack, but lets me take it away', () => {
		expect(shareLocked(row(), nothing)).not.toBeNull()
		expect(shareLocked(row({ share: true }), nothing)).toBeNull()
	})
})

describe('approveLocked', () => {
	it('is free on Comment and Manage', () => {
		expect(approveLocked(row(), all)).toBeNull()
		expect(approveLocked(row({ level: 'manage' }), all)).toBeNull()
	})

	it('locks the owner, None and View', () => {
		expect(approveLocked(row({ owner: true }), all)).not.toBeNull()
		expect(approveLocked(row({ level: 'none' }), all)).not.toBeNull()
		expect(approveLocked(row({ level: 'view' }), all)).not.toBeNull()
	})

	it('locks giving what I lack, but lets me take it away', () => {
		expect(approveLocked(row(), nothing)).not.toBeNull()
		expect(approveLocked(row({ approve: true }), nothing)).toBeNull()
	})
})

describe('resetLocked', () => {
	const person = { type: 'user', id: 'a', stored: { share: false } }
	const group = { type: 'group', id: 'a', stored: { share: true } }
	const members = [person, group, { type: 'group', id: 'b', stored: null }]

	it('takes Approve of my own', () => {
		expect(resetLocked(person, { share: true, approve: false }, [person])).not.toBeNull()
		expect(resetLocked(person, { share: false, approve: true }, [person])).toBeNull()
	})

	it('takes Share of my own where another group has it', () => {
		expect(resetLocked(person, { share: false, approve: true }, members)).not.toBeNull()
		expect(resetLocked(person, all, members)).toBeNull()
		expect(resetLocked(group, { share: false, approve: true }, members)).toBeNull()
	})

	it('takes Manage alone where nobody owns the Project', () => {
		expect(resetLocked(person, givable({ owned: false, access: { level: 'manage', ...nothing } }), members)).toBeNull()
	})
})

describe('afterReset', () => {
	const rows = [{ type: 'group', id: 'a', reaches: true }, { type: 'user', id: 'a', reaches: false }]

	it('replaces a row that still reaches the Project', () => {
		const saved = { type: 'group', id: 'a', reaches: true, stored: null }
		expect(afterReset(rows, saved)).toEqual([saved, rows[1]])
	})

	it('drops a row that no longer reaches it, and only that one', () => {
		expect(afterReset(rows, { type: 'user', id: 'a', reaches: false })).toEqual([rows[0]])
	})
})
