import { describe, expect, it } from 'bun:test'
import { ACTION_SAFE, CENTRE, draggedOffset, guideAxis, guideFrame, GUIDES, GUIDES_OFF, maskPath, nudgedOffset, offsetOf, readGuides, safeBox, TITLE_SAFE, toggleGuides, withOffset, writeGuides } from './guides.js'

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
		expect(toggleGuides(GUIDES_OFF)).toEqual({ ratio: '2.39', safe: false, last: null, offsets: {} })
	})
})

describe('readGuides and writeGuides', () => {
	it('are off until something is remembered', () => {
		expect(readGuides(() => memory())).toEqual(GUIDES_OFF)
	})

	it('remember the choice in this browser', () => {
		const storage = memory()
		writeGuides({ ratio: '4:5', safe: true, last: null }, () => storage)
		expect(readGuides(() => storage)).toEqual({ ratio: '4:5', safe: true, last: null, offsets: {} })
	})

	it('drop what they do not know and fall back where storage throws', () => {
		expect(readGuides(() => memory({ 'deliver.guides': '{"ratio":"3:2","safe":"yes","last":{"ratio":"1:1"}}' })))
			.toEqual({ ratio: null, safe: false, last: { ratio: '1:1', safe: false }, offsets: {} })
		expect(readGuides(() => memory({ 'deliver.guides': 'not json' }))).toEqual(GUIDES_OFF)
		expect(readGuides(() => {
			throw new Error('closed')
		})).toEqual(GUIDES_OFF)
		expect(() => writeGuides(GUIDES_OFF, () => {
			throw new Error('closed')
		})).not.toThrow()
	})
})

describe('moving the frame (#397)', () => {
	it('slides a narrower frame sideways and a wider one up and down, never out of the picture', () => {
		const tall = guideFrame(PICTURE, 9 / 16, 0)
		expect(tall.left).toBe(0)
		expect(tall.top).toBe(60)
		expect(guideFrame(PICTURE, 9 / 16, 1).left + tall.width).toBeCloseTo(1600, 6)
		const wide = guideFrame(PICTURE, 2.39, 1)
		expect(wide.left).toBe(0)
		expect(wide.top + wide.height).toBeCloseTo(960, 6)
		// Beyond the edges it stops at them
		expect(guideFrame(PICTURE, 9 / 16, -3)).toEqual(tall)
		expect(guideFrame(PICTURE, 9 / 16, 7).left).toBeCloseTo(1600 - tall.width, 6)
		expect(guideFrame(PICTURE, 9 / 16, Number.NaN)).toEqual(guideFrame(PICTURE, 9 / 16))
	})

	it('knows which way a frame can move', () => {
		expect(guideAxis(PICTURE, 9 / 16)).toBe('x')
		expect(guideAxis(PICTURE, 4 / 5)).toBe('x')
		expect(guideAxis(PICTURE, 2.39)).toBe('y')
		// The picture's own ratio has no room, rounding aside
		expect(guideAxis({ width: 1920, height: 1080 }, 16 / 9)).toBeNull()
		expect(guideAxis({ width: 1998, height: 1080 }, 1.85)).toBeNull()
		expect(guideAxis(PICTURE, null)).toBeNull()
		// A portrait picture turns it round
		expect(guideAxis({ width: 1080, height: 1920 }, 1)).toBe('y')
	})

	it('follows only the part of a drag along the free side, as a share of the way', () => {
		const room = 1600 - 900 * 9 / 16
		expect(draggedOffset(CENTRE, room / 4, 500, PICTURE, 9 / 16)).toBeCloseTo(0.75, 6)
		expect(draggedOffset(CENTRE, -room, 0, PICTURE, 9 / 16)).toBe(0)
		const across = 900 - 1600 / 2.39
		expect(draggedOffset(0.2, 999, across / 10, PICTURE, 2.39)).toBeCloseTo(0.3, 6)
		// The same drag moves the same share at any size of the player
		const half = { left: 0, top: 30, width: 800, height: 450 }
		expect(draggedOffset(CENTRE, room / 8, 0, half, 9 / 16)).toBeCloseTo(0.75, 6)
		expect(draggedOffset(0.3, 50, 50, PICTURE, 16 / 9)).toBe(0.3)
	})

	it('steps with Alt and an arrow along the free side only', () => {
		expect(nudgedOffset(CENTRE, 'guideRight', PICTURE, 9 / 16)).toBe(0.55)
		expect(nudgedOffset(CENTRE, 'guideLeft', PICTURE, 9 / 16)).toBe(0.45)
		expect(nudgedOffset(0.98, 'guideRight', PICTURE, 9 / 16)).toBe(1)
		expect(nudgedOffset(CENTRE, 'guideDown', PICTURE, 2.39)).toBe(0.55)
		// Across the free side, or where there is none, the arrow is not the guide's
		expect(nudgedOffset(CENTRE, 'guideUp', PICTURE, 9 / 16)).toBeNull()
		expect(nudgedOffset(CENTRE, 'guideLeft', PICTURE, 2.39)).toBeNull()
		expect(nudgedOffset(CENTRE, 'guideLeft', PICTURE, 16 / 9)).toBeNull()
		// Twenty steps there and back end where they began
		let offset = CENTRE
		for (let i = 0; i < 10; i++) {
			offset = nudgedOffset(offset, 'guideRight', PICTURE, 9 / 16)
		}
		expect(offset).toBe(1)
		for (let i = 0; i < 10; i++) {
			offset = nudgedOffset(offset, 'guideLeft', PICTURE, 9 / 16)
		}
		expect(offset).toBe(CENTRE)
	})

	it('keeps a place for each ratio, through G and in this browser, and forgets one back in the middle', () => {
		const storage = memory()
		let state = withOffset({ ...GUIDES_OFF, ratio: '9:16' }, 0.2)
		state = withOffset({ ...state, ratio: '2.39' }, 0.9)
		expect(offsetOf(state)).toBe(0.9)
		expect(offsetOf({ ...state, ratio: '9:16' })).toBe(0.2)
		expect(offsetOf({ ...state, ratio: '1:1' })).toBe(CENTRE)
		expect(offsetOf(toggleGuides(toggleGuides(state)))).toBe(0.9)
		writeGuides(state, () => storage)
		expect(readGuides(() => storage).offsets).toEqual({ '9:16': 0.2, 2.39: 0.9 })
		expect(withOffset(state, CENTRE).offsets).toEqual({ '9:16': 0.2 })
		// Nothing to place without a guide
		expect(withOffset(GUIDES_OFF, 0.3)).toBe(GUIDES_OFF)
	})

	it('read only places of known guides, between the edges', () => {
		const raw = '{"ratio":"9:16","offsets":{"9:16":1.7,"1:1":"left","3:2":0.1,"4:5":0.5,"2.39":-1}}'
		expect(readGuides(() => memory({ 'deliver.guides': raw })).offsets).toEqual({ '9:16': 1, 2.39: 0 })
	})
})
