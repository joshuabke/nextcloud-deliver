import { describe, expect, it } from 'vitest'
import { keySkipFrames, SKIP_SECONDS, skipFrames } from './skip.js'

describe('skipFrames', () => {
	it('turns seconds into Frames at the rate of the Version', () => {
		expect(skipFrames(SKIP_SECONDS, 25)).toBe(250)
		expect(skipFrames(-SKIP_SECONDS, 24)).toBe(-240)
		expect(skipFrames(SKIP_SECONDS, 30000 / 1001)).toBe(300)
		expect(skipFrames(-5, 25)).toBe(-125)
	})
})

describe('keySkipFrames', () => {
	it('jumps ten Frames on a picture with Shift and an arrow, as Frame.io does (#391)', () => {
		expect(keySkipFrames(1, false, 25)).toBe(10)
		expect(keySkipFrames(-1, false, 60)).toBe(-10)
	})

	it('keeps ten seconds on audio, whose Frames are too short to hear apart', () => {
		expect(keySkipFrames(1, true, 1000)).toBe(10000)
		expect(keySkipFrames(-1, true, 25)).toBe(-250)
	})
})
