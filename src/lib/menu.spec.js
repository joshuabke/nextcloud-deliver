import { describe, expect, it } from 'vitest'
import { fold, groupItems } from './menu.js'

describe('the groups of a menu on a phone', () => {
	it('begins a group where an entry names another', () => {
		const items = [{ label: 'Open', group: 'open' }, { label: 'Compare' }, { label: 'Due Date', group: 'review' }, { label: 'Move' }]
		expect(groupItems(items).map((group) => group.map((item) => item.label))).toEqual([['Open', 'Compare'], ['Due Date', 'Move']])
	})

	it('keeps an entry without a group with the one before', () => {
		expect(groupItems([{ label: 'A' }, { label: 'B' }]).length).toBe(1)
	})

	it('puts the dangerous entries together last', () => {
		const items = [{ label: 'Open' }, { label: 'Remove', danger: true }, { label: 'Delete', danger: true }]
		expect(groupItems(items).map((group) => group.map((item) => item.label))).toEqual([['Open'], ['Remove', 'Delete']])
	})

	it('has no group without entries', () => {
		expect(groupItems([])).toEqual([])
	})
})

describe('seldom wanted entries under one', () => {
	const entry = { label: 'Proxy and Captions', group: 'media' }

	it('puts two or more under the entry, which shows them in its place', () => {
		const [folded, ...rest] = fold(entry, [{ label: 'Upload Proxy…' }, false, { label: 'Add Captions…' }])
		expect(rest).toEqual([])
		expect(folded.label).toBe('Proxy and Captions')
		expect(folded.items.map((item) => item.label)).toEqual(['Upload Proxy…', 'Add Captions…'])
	})

	it('keeps one alone in the menu, in the group of the entry', () => {
		expect(fold(entry, [false, { label: 'Add Captions…' }])).toEqual([{ label: 'Add Captions…', group: 'media' }])
	})

	it('leaves nothing where none is offered', () => {
		expect(fold(entry, [false, false])).toEqual([])
	})
})
