/** How far a finger may wander and still tap, in px */
export const TAP_SLOP = 10
/** How long a finger rests before a hold starts, in ms */
export const HOLD_MS = 450
/** How soon a second tap makes a double tap, in ms */
export const DOUBLE_TAP_MS = 280

/**
 * A quick, mostly horizontal stroke across the picture (story 104).
 *
 * @param {number} dx - horizontal travel, in px
 * @param {number} dy - vertical travel, in px
 * @param {number} ms - how long the stroke took
 * @return {number} 1 for the next Asset (a stroke to the left), -1 for the previous one, 0 for no swipe
 */
export function swipeStep(dx, dy, ms) {
	if (Math.abs(dx) < 60 || Math.abs(dx) < 2 * Math.abs(dy) || ms > 600) {
		return 0
	}
	return dx < 0 ? 1 : -1
}

/**
 * @param {number} x - where the tap was, from the picture's left edge
 * @param {number} width - the picture's width
 * @return {number} -1 on the left third, 1 on the right third, 0 in the middle
 */
export function tapSide(x, width) {
	if (x < width / 3) {
		return -1
	}
	return x > (width * 2) / 3 ? 1 : 0
}

/**
 * What a tap or a mouse click on the scrolling Waveform does. A circle opens; where it seeks (a mouse in the strip
 * under the wave), it seeks every time, an open card closing too. Elsewhere it never seeks: an open card,
 * a menu or an empty Comment field it just closed is all it closes, one that follows a plain one within DOUBLE_TAP_MS skips to
 * the side it hit (0 in the middle), and a plain one that no second one follows plays or pauses.
 *
 * @param {{circle: boolean, card: boolean, seeks?: boolean, field?: boolean, since: number|null, x: number, width: number}} tap - what it hit, an open card, whether it seeks there, ms since the last plain tap (null if none), where
 * @return {{action: 'open'|'close'|'seek'|'skip'|'first', side: number}} 'first' waits for a second tap, and plays or pauses without one
 */
export function waveTap({ circle, card, seeks = false, field = false, since, x, width }) {
	if (circle) {
		return { action: 'open', side: 0 }
	}
	if (seeks) {
		return { action: 'seek', side: 0 }
	}
	if (card || field) {
		return { action: 'close', side: 0 }
	}
	if (since !== null && since < DOUBLE_TAP_MS) {
		return { action: 'skip', side: tapSide(x, width) }
	}
	return { action: 'first', side: 0 }
}

/** The keyboard's and the zoom buttons' steps over the picture, from Fit to the most clampZoom allows */
export const ZOOM_STEPS = [1, 1.5, 2, 3, 4]
/** How far a mouse moves with its button down before it pans instead of clicking, in px */
export const PAN_SLOP = 4

/**
 * Keeps a zoomed picture covering its frame: never smaller than itself,
 * never pulled so far that an edge shows inside.
 *
 * @param {{scale: number, x: number, y: number}} zoom - the wanted zoom and offset, in px
 * @param {number} width - the frame's width
 * @param {number} height - the frame's height
 * @return {{scale: number, x: number, y: number}} the zoom as it may be
 */
export function clampZoom({ scale, x, y }, width, height) {
	const s = Math.min(ZOOM_STEPS[ZOOM_STEPS.length - 1], Math.max(1, scale))
	const maxX = (width * (s - 1)) / 2
	const maxY = (height * (s - 1)) / 2
	// Math.max with -0 would give -0, which a test of equality and a transform read as another number
	return { scale: s, x: Math.min(maxX, Math.max(-maxX, x)) || 0, y: Math.min(maxY, Math.max(-maxY, y)) || 0 }
}

/**
 * The next of ZOOM_STEPS from a scale a pinch or the wheel may have left between two
 *
 * @param {number} scale - the scale now
 * @param {number} direction - 1 in, -1 out
 * @return {number} the next step that way; the last or the first where there is none
 */
export function zoomStepOf(scale, direction) {
	if (direction > 0) {
		return ZOOM_STEPS.find((step) => step > scale + 0.01) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1]
	}
	return [...ZOOM_STEPS].reverse().find((step) => step < scale - 0.01) ?? 1
}

/**
 * Zooms to another scale around a point of the frame, which stays where it is on the screen, as far as clampZoom lets it
 *
 * @param {{scale: number, x: number, y: number}} zoom - the zoom now
 * @param {number} scale - the scale wanted
 * @param {{x: number, y: number}} point - the point to keep, in px from the frame's middle
 * @param {number} width - the frame's width
 * @param {number} height - the frame's height
 * @return {{scale: number, x: number, y: number}} the new zoom
 */
export function zoomAround(zoom, scale, point, width, height) {
	const to = clampZoom({ scale, x: 0, y: 0 }, width, height).scale
	const by = to / zoom.scale
	return clampZoom({ scale: to, x: point.x - (point.x - zoom.x) * by, y: point.y - (point.y - zoom.y) * by }, width, height)
}

/**
 * Ctrl or ⌘ and the wheel, or a trackpad's pinch, which the browser hands on as such: smooth, a notch of a mouse's wheel about a fifth
 *
 * @param {number} scale - the scale now
 * @param {number} deltaY - the wheel's turn, as WheelEvent has it; down (positive) zooms out
 * @param {number} deltaMode - 0 for pixels, 1 for lines (Firefox's wheel), 2 for pages
 * @return {number} the scale wanted, not yet clamped
 */
export function wheelScale(scale, deltaY, deltaMode) {
	const pixels = deltaY * ([1, 16, 800][deltaMode] ?? 1)
	return scale * Math.exp(-Math.max(-100, Math.min(100, pixels)) * 0.002)
}

/**
 * @param {number} scale - the zoom's scale
 * @return {number} it in whole percent, as the zoom shows it
 */
export const zoomPercent = (scale) => Math.round(scale * 100)
