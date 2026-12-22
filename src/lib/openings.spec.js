import { expect, it } from 'vitest'
import { openings } from './openings.js'

it('tells an answer about what is open from one about something left, also where nothing or the same was opened since', () => {
	const opening = openings()
	const first = opening.still()
	const reloaded = opening.still()
	expect([first(), reloaded()]).toEqual([true, true])
	opening.end()
	expect([first(), reloaded()]).toEqual([false, false])
	const again = opening.still()
	expect([first(), again()]).toEqual([false, true])
	// Asking more about what is open leaves nothing
	expect([opening.still()(), again()]).toEqual([true, true])
})
