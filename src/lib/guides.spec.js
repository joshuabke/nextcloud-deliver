import { describe, expect, it } from 'vitest'
import { ACTION_SAFE, guideFrame, GUIDES, GUIDES_OFF, maskPath, readGuides, safeBox, TITLE_SAFE, toggleGuides, writeGuides } from './guides.js'

/** A 16:9 picture letterboxed in a stage, as containedBox places it */
const PICTURE = { left: 0, top: 60, width: 1600, height: 900 }

/**
 * @param {Record<string, string>} [items] - what it holds already
 * @return {Storage} an in-memory storage
 */
function memory(items = {}) {
	return {
		getItem: (key) => items[key] ?? null,
		setItem: (key, value) => {
			items[key] = String(value)
		},
	}
}

describe('guideFrame', () => {
	it('offers the ratios of the issue, widest first', () => {
		expect(GUIDES.map((each) => each.label)).toEqual(['2.39:1', '1.85:1', '16:9', '4:5', '1:1', '9:16'])
	})

	it('puts bars above and below for a wider ratio, keeping the width', () => {
		const frame = guideFrame(PICTURE, 2.39)
		expect(frame.width).toBe(1600)
		expect(frame.height).toBeCloseTo(1600 / 2.39, 6)
		expect(frame.left).toBe(0)
		// In the middle of the picture, not of the stage around it
		expect(frame.top + frame.height / 2).toBeCloseTo(60 + 450, 6)
	})

	it('puts bars beside a narrower ratio, keeping the height', () => {
		const frame = guideFrame(PICTURE, 9 / 16)
		expect(frame.height).toBe(900)
		expect(frame.width).toBeCloseTo(900 * 9 / 16, 6)
		expect(frame.top).toBe(60)
		expect(frame.left + frame.width / 2).toBeCloseTo(800, 6)
	})

	it('is the picture itself for its own ratio, for none and before the picture has a size', () => {
		expect(guideFrame(PICTURE, 16 / 9)).toEqual(PICTURE)
		expect(guideFrame(PICTURE, null)).toEqual(PICTURE)
		expect(guideFrame({ left: 0, top: 0, width: 0, height: 0 }, 2.39)).toEqual({ left: 0, top: 0, width: 0, height: 0 })
	})

	it('keeps a 4:5 frame inside a portrait picture too', () => {
		const portrait = { left: 100, top: 0, width: 540, height: 960 }
		const frame = guideFrame(portrait, 4 / 5)
		expect(frame.width).toBe(540)
		expect(frame.height).toBeCloseTo(675, 6)
		expect(frame.top).toBeCloseTo((960 - 675) / 2, 6)
	})
})

describe('safeBox', () => {
	it('keeps the share of the frame inside, in its middle', () => {
		const frame = guideFrame(PICTURE, 1)
		const action = safeBox(frame, ACTION_SAFE)
		const title = safeBox(frame, TITLE_SAFE)
		expect(action.width).toBeCloseTo(900 * 0.93, 6)
		expect(title.height).toBeCloseTo(900 * 0.9, 6)
		expect(title.left - frame.left).toBeCloseTo(900 * 0.05, 6)
		expect(action.top - frame.top).toBeCloseTo(900 * 0.035, 6)
	})
})

describe('maskPath', () => {
	it('is the picture with the frame cut out', () => {
		expect(maskPath(PICTURE, { left: 0, top: 125, width: 1600, height: 770 })).toBe('M0 60h1600v900h-1600zM0 125h1600v770h-1600z')
	})

	it('is empty where the frame covers the picture', () => {
		expect(maskPath(PICTURE, guideFrame(PICTURE, 16 / 9))).toBe('')
		expect(maskPath(PICTURE, guideFrame(PICTURE, null))).toBe('')
	})
})

describe('toggleGuides', () => {
	it('hides what shows and brings it back', () => {
		const shown = { ratio: '9:16', safe: true, last: null }
		const hidden = toggleGuides(shown)
		expect(hidden).toEqual({ ratio: null, safe: false, last: { ratio: '9:16', safe: true } })
		expect(toggleGuides(hidden)).toEqual(shown)
	})

	it('hides the safe margins alone too', () => {
		expect(toggleGuides({ ratio: null, safe: true, last: null })).toEqual({ ratio: null, safe: false, last: { ratio: null, safe: true } })
	})

	it('shows the first guide where nothing was ever shown', () => {
		expect(toggleGuides(GUIDES_OFF)).toEqual({ ratio: '2.39', safe: false, last: null })
	})
})

describe('readGuides and writeGuides', () => {
	it('are off until something is remembered', () => {
		expect(readGuides(() => memory())).toEqual(GUIDES_OFF)
	})

	it('remember the choice in this browser', () => {
		const storage = memory()
		writeGuides({ ratio: '4:5', safe: true, last: null }, () => storage)
		expect(readGuides(() => storage)).toEqual({ ratio: '4:5', safe: true, last: null })
	})

	it('drop what they do not know and fall back where storage throws', () => {
		expect(readGuides(() => memory({ 'deliver.guides': '{"ratio":"3:2","safe":"yes","last":{"ratio":"1:1"}}' })))
			.toEqual({ ratio: null, safe: false, last: { ratio: '1:1', safe: false } })
		expect(readGuides(() => memory({ 'deliver.guides': 'not json' }))).toEqual(GUIDES_OFF)
		expect(readGuides(() => {
			throw new Error('closed')
		})).toEqual(GUIDES_OFF)
		expect(() => writeGuides(GUIDES_OFF, () => {
			throw new Error('closed')
		})).not.toThrow()
	})
})
