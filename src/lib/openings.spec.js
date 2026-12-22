import { expect, it } from 'vitest'
import { openings } from './openings.js'

it('tells an answer for the one open from one for an earlier opening, also of the same', () => {
	const opening = openings()
	const first = opening.begin()
	const reloaded = opening.still()
	expect([first(), reloaded()]).toEqual([true, true])
	opening.begin()
	const again = opening.begin()
	expect([first(), reloaded(), again()]).toEqual([false, false, true])
	// Asking more about the one open opens nothing
	expect([opening.still()(), again()]).toEqual([true, true])
})
