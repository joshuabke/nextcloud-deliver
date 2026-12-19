import { describe, expect, it } from 'vitest'
import { clampZoom, DOUBLE_TAP_MS, swipeStep, tapSide, waveTap, wheelScale, ZOOM_STEPS, zoomAround, zoomPercent, zoomStepOf } from './gestures.js'

describe('gestures', () => {
	it('reads a quick sideways stroke as a step to another Asset', () => {
		expect(swipeStep(-120, 10, 200)).toBe(1)
		expect(swipeStep(120, -10, 200)).toBe(-1)
		expect(swipeStep(-40, 0, 200)).toBe(0)
		expect(swipeStep(-120, 90, 200)).toBe(0)
		expect(swipeStep(-120, 0, 900)).toBe(0)
	})

	it('splits the picture into thirds for double taps', () => {
		expect([tapSide(10, 300), tapSide(150, 300), tapSide(290, 300)]).toEqual([-1, 0, 1])
	})

	it('keeps a zoomed picture covering its frame', () => {
		expect(clampZoom({ scale: 0.5, x: 30, y: 0 }, 400, 200)).toEqual({ scale: 1, x: 0, y: 0 })
		expect(clampZoom({ scale: 2, x: 500, y: -500 }, 400, 200)).toEqual({ scale: 2, x: 200, y: -100 })
		expect(clampZoom({ scale: 9, x: 0, y: 0 }, 400, 200).scale).toBe(4)
	})
})

describe('waveTap', () => {
	const tap = { circle: false, card: false, since: null, x: 290, width: 300 }
	it('never seeks on a first tap, and skips to the side of a second one', () => {
		expect(waveTap(tap)).toEqual({ action: 'first', side: 0 })
		expect(waveTap({ ...tap, since: DOUBLE_TAP_MS - 1 })).toEqual({ action: 'skip', side: 1 })
		expect(waveTap({ ...tap, since: 10, x: 10 })).toEqual({ action: 'skip', side: -1 })
		expect(waveTap({ ...tap, since: 10, x: 150 }).side).toBe(0)
		expect(waveTap({ ...tap, since: DOUBLE_TAP_MS })).toEqual({ action: 'first', side: 0 })
	})
	it('opens a circle or closes a card instead of skipping', () => {
		expect(waveTap({ ...tap, since: 10, circle: true }).action).toBe('open')
		expect(waveTap({ ...tap, since: 10, card: true }).action).toBe('close')
		expect(waveTap({ ...tap, since: 10, field: true }).action).toBe('close')
	})
	it('seeks by mouse in the strip, twice for two quick clicks, an open card or not, but not on a circle', () => {
		const click = { ...tap, seeks: true }
		expect(waveTap(click).action).toBe('seek')
		expect(waveTap({ ...click, since: 10 }).action).toBe('seek')
		expect(waveTap({ ...click, field: true }).action).toBe('seek')
		expect(waveTap({ ...click, circle: true }).action).toBe('open')
		expect(waveTap({ ...click, card: true }).action).toBe('seek')
	})
})

describe('zoom on a desktop', () => {
	it('steps through the zoom steps, from between two as well, and stops at either end', () => {
		expect(ZOOM_STEPS).toEqual([1, 1.5, 2, 3, 4])
		expect([1, 1.5, 2, 3].map((scale) => zoomStepOf(scale, 1))).toEqual([1.5, 2, 3, 4])
		expect([4, 3, 2, 1.5].map((scale) => zoomStepOf(scale, -1))).toEqual([3, 2, 1.5, 1])
		expect(zoomStepOf(4, 1)).toBe(4)
		expect(zoomStepOf(1, -1)).toBe(1)
		expect(zoomStepOf(1.7, 1)).toBe(2)
		expect(zoomStepOf(1.7, -1)).toBe(1.5)
		expect(zoomStepOf(2.005, 1)).toBe(3)
		expect(zoomStepOf(2.005, -1)).toBe(1.5)
	})

	it('keeps the point under the pointer where it is', () => {
		const fit = { scale: 1, x: 0, y: 0 }
		// The middle stays the middle
		expect(zoomAround(fit, 2, { x: 0, y: 0 }, 400, 200)).toEqual({ scale: 2, x: 0, y: 0 })
		// A point 100 px right of the middle: the picture moves left as far as the point moved right
		const zoomed = zoomAround(fit, 2, { x: 100, y: -50 }, 400, 200)
		expect(zoomed).toEqual({ scale: 2, x: -100, y: 50 })
		// On the screen the point stays: offset + scale × its place on the picture
		const place = (zoom, point) => (point - zoom.x) / zoom.scale
		expect(zoomed.x + zoomed.scale * place(fit, 100)).toBe(100)
		// Further in at the same point it stays too
		const further = zoomAround(zoomed, 3, { x: 100, y: -50 }, 400, 200)
		expect(further.x + further.scale * place(zoomed, 100)).toBeCloseTo(100)
	})

	it('clamps at every edge, and back at Fit the picture is in the middle again', () => {
		// A corner: the picture cannot leave the frame, so the point slides
		expect(zoomAround({ scale: 1, x: 0, y: 0 }, 4, { x: 200, y: 100 }, 400, 200)).toEqual({ scale: 4, x: -600, y: -300 })
		expect(zoomAround({ scale: 1, x: 0, y: 0 }, 4, { x: -200, y: -100 }, 400, 200)).toEqual({ scale: 4, x: 600, y: 300 })
		expect(zoomAround({ scale: 2, x: 200, y: -100 }, 9, { x: 0, y: 0 }, 400, 200).scale).toBe(4)
		expect(zoomAround({ scale: 3, x: 400, y: 200 }, 1.5, { x: 0, y: 0 }, 400, 200)).toEqual({ scale: 1.5, x: 100, y: 50 })
		expect(zoomAround({ scale: 3, x: 400, y: 200 }, 0.5, { x: 120, y: 30 }, 400, 200)).toEqual({ scale: 1, x: 0, y: 0 })
	})

	it('pans within the frame', () => {
		const zoom = { scale: 2, x: 0, y: 0 }
		expect(clampZoom({ ...zoom, x: zoom.x + 50, y: zoom.y - 30 }, 400, 200)).toEqual({ scale: 2, x: 50, y: -30 })
		expect(clampZoom({ ...zoom, x: 900, y: 900 }, 400, 200)).toEqual({ scale: 2, x: 200, y: 100 })
		expect(clampZoom({ ...zoom, x: -900, y: -900 }, 400, 200)).toEqual({ scale: 2, x: -200, y: -100 })
		// At Fit nothing moves
		expect(clampZoom({ scale: 1, x: -40, y: 25 }, 400, 200)).toEqual({ scale: 1, x: 0, y: 0 })
	})

	it('zooms in with the wheel turned up, out with it down, a mouse\'s notch by about a fifth, lines and pages as pixels', () => {
		expect(wheelScale(1, -100, 0)).toBeCloseTo(Math.exp(0.2))
		expect(wheelScale(2, 100, 0)).toBeCloseTo(2 * Math.exp(-0.2))
		expect(wheelScale(1, -3, 1)).toBeCloseTo(wheelScale(1, -48, 0))
		// A page or a wild turn is no more than a notch
		expect(wheelScale(1, 1, 2)).toBeCloseTo(wheelScale(1, 100, 0))
		// A trackpad's pinch hands on small turns: small steps
		expect(wheelScale(1, -2, 0)).toBeCloseTo(1.004, 3)
	})

	it('shows whole percent', () => {
		expect([1, 1.5, 2.004, 3.333].map(zoomPercent)).toEqual([100, 150, 200, 333])
	})
})
