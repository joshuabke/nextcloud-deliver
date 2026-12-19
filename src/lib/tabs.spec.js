import { describe, expect, it } from 'vitest'
import { tabAfterKey } from './tabs.js'

describe('tabAfterKey', () => {
	it('steps to the neighbour with the arrows and wraps around', () => {
		expect(tabAfterKey('ArrowRight', 0, 3)).toBe(1)
		expect(tabAfterKey('ArrowRight', 2, 3)).toBe(0)
		expect(tabAfterKey('ArrowLeft', 1, 3)).toBe(0)
		expect(tabAfterKey('ArrowLeft', 0, 3)).toBe(2)
	})

	it('goes to the ends with Home and End', () => {
		expect(tabAfterKey('Home', 2, 3)).toBe(0)
		expect(tabAfterKey('End', 0, 3)).toBe(2)
	})

	it('turns the arrows round from right to left', () => {
		expect(tabAfterKey('ArrowLeft', 0, 3, true)).toBe(1)
		expect(tabAfterKey('ArrowRight', 0, 3, true)).toBe(2)
	})

	it('leaves every other key alone', () => {
		expect(tabAfterKey('ArrowDown', 0, 3)).toBeNull()
		expect(tabAfterKey('Enter', 0, 3)).toBeNull()
		expect(tabAfterKey('ArrowRight', 0, 0)).toBeNull()
	})
})
