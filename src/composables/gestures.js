import { ref } from 'vue'
import { clampZoom, DOUBLE_TAP_MS, HOLD_MS, PAN_SLOP, swipeStep, TAP_SLOP, tapSide, wheelScale, zoomAround, zoomStepOf } from '../lib/gestures.js'

/** What a gesture without a handler does */
function noop() {}

/**
 * Touch on the picture, as in the Frame.io app (story 104): a tap, a double
 * tap on the left or right third, a hold, a swipe sideways, two fingers to
 * zoom and, once zoomed, one to pan. A tap that closes an open menu does only
 * that. The mouse keeps its clicks; on a desktop Ctrl or ⌘ and the wheel (a
 * trackpad's pinch) zoom around the pointer, and once zoomed a drag of the
 * mouse pans, after which its click is ignored (story 207).
 *
 * @param {object} handlers - what to do; a gesture without one does nothing
 * @param {() => void} [handlers.tap] - a single tap
 * @param {(side: number) => void} [handlers.doubleTap] - a double tap, with -1, 0 or 1 for the third it hit
 * @param {() => void} [handlers.holdStart] - a finger rests
 * @param {() => void} [handlers.holdEnd] - the resting finger lifts
 * @param {(step: number) => void} [handlers.swipe] - a swipe, with 1 for the next Asset and -1 for the previous
 * @param {import('vue').Ref<boolean>} enabled - false while drawing
 * @param {object} [options] - where the picture is
 * @param {import('vue').Ref<?HTMLElement>} [options.stage] - the element the listeners go on, for the zoom keys
 * @param {import('vue').Ref<boolean>} [options.zoomable] - false where there is no picture to zoom, as on audio
 * @return {object} the zoom to apply, the pointer listeners, whether the last pointer was a finger or a pan, and ways to let go of a finger and to step the zoom
 */
export function useGestures({ tap = noop, doubleTap = noop, holdStart = noop, holdEnd = noop, swipe = noop }, enabled, { stage = ref(null), zoomable = ref(true) } = {}) {
	const zoom = ref({ scale: 1, x: 0, y: 0 })
	/** Set while fingers are on the picture, or after the mouse panned, so the click that follows is ignored */
	const touched = ref(false)
	/** Set while the mouse drags the zoomed picture */
	const panning = ref(false)
	/** The mouse's press on the zoomed picture, until it lifts */
	let drag = null
	const pointers = new Map()
	let start = null
	let pinch = null
	let holdTimer = null
	let holding = false
	let tapTimer = null
	let lastTap = null

	/**
	 *
	 */
	function reset() {
		zoom.value = { scale: 1, x: 0, y: 0 }
	}

	/**
	 * + and − on a desktop, and the zoom buttons: the next of ZOOM_STEPS, around the middle
	 *
	 * @param {number} direction - 1 in, -1 out
	 */
	function step(direction) {
		const box = stage.value?.getBoundingClientRect() ?? { width: 0, height: 0 }
		zoom.value = zoomAround(zoom.value, zoomStepOf(zoom.value.scale, direction), { x: 0, y: 0 }, box.width, box.height)
	}

	/**
	 * Ctrl or ⌘ and the wheel, or a trackpad's pinch, zoom around the pointer; the wheel alone scrolls the page as ever
	 *
	 * @param {WheelEvent} event - the wheel turns over the picture
	 */
	function wheel(event) {
		if (!(event.ctrlKey || event.metaKey) || !zoomable.value) {
			return
		}
		event.preventDefault()
		const box = event.currentTarget.getBoundingClientRect()
		const point = { x: event.clientX - box.left - box.width / 2, y: event.clientY - box.top - box.height / 2 }
		zoom.value = zoomAround(zoom.value, wheelScale(zoom.value.scale, event.deltaY, event.deltaMode), point, box.width, box.height)
	}

	/**
	 * The mouse's button comes down on the zoomed picture: it may pan, past PAN_SLOP, or still click
	 *
	 * @param {PointerEvent} event - the press
	 */
	function mouseDown(event) {
		touched.value = false
		if (event.button === 0 && enabled.value && zoomable.value && zoom.value.scale > 1) {
			drag = { id: event.pointerId, x: event.clientX, y: event.clientY, zoom: { ...zoom.value } }
		}
	}

	/**
	 * @param {PointerEvent} event - the mouse moves with its button down
	 */
	function mouseMove(event) {
		const dx = event.clientX - drag.x
		const dy = event.clientY - drag.y
		if (!panning.value) {
			if (Math.hypot(dx, dy) <= PAN_SLOP) {
				return
			}
			panning.value = true
			try {
				// Only now: a click that does not move must still reach the picture beneath, as it plays or pauses
				event.currentTarget.setPointerCapture(event.pointerId)
			} catch {
				// A pointer the browser does not track, as in synthetic tests
			}
		}
		const box = event.currentTarget.getBoundingClientRect()
		zoom.value = clampZoom({ scale: drag.zoom.scale, x: drag.zoom.x + dx, y: drag.zoom.y + dy }, box.width, box.height)
	}

	/** The mouse lets go: after a pan, its click plays nothing */
	function mouseUp() {
		if (panning.value) {
			touched.value = true
		}
		panning.value = false
		drag = null
	}

	/**
	 * @param {PointerEvent} event - a finger comes down
	 */
	function down(event) {
		if (event.pointerType === 'mouse') {
			mouseDown(event)
			return
		}
		if (!enabled.value) {
			return
		}
		touched.value = true
		try {
			// Keeps the finger's moves coming when it leaves the picture
			event.currentTarget.setPointerCapture(event.pointerId)
		} catch {
			// A pointer the browser does not track, as in synthetic tests
		}
		pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
		if (pointers.size === 2) {
			clearTimeout(holdTimer)
			const [a, b] = [...pointers.values()]
			pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom: { ...zoom.value } }
			start = null
			return
		}
		// An open menu closes after this, at the touchend or the click, long before the delayed tap
		const closes = document.querySelector('.v-popper__popper--shown') !== null
		start = { x: event.clientX, y: event.clientY, t: event.timeStamp, zoom: { ...zoom.value }, moved: false, closes }
		holdTimer = setTimeout(() => {
			holding = true
			holdStart()
		}, HOLD_MS)
	}

	/**
	 * @param {PointerEvent} event - a finger moves
	 */
	function move(event) {
		if (drag?.id === event.pointerId) {
			mouseMove(event)
			return
		}
		if (!pointers.has(event.pointerId)) {
			return
		}
		pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
		const box = event.currentTarget.getBoundingClientRect()
		if (pinch && pointers.size === 2) {
			const [a, b] = [...pointers.values()]
			const scale = pinch.zoom.scale * Math.hypot(a.x - b.x, a.y - b.y) / pinch.distance
			zoom.value = clampZoom({ ...pinch.zoom, scale }, box.width, box.height)
			return
		}
		if (!start) {
			return
		}
		const dx = event.clientX - start.x
		const dy = event.clientY - start.y
		if (Math.hypot(dx, dy) > TAP_SLOP) {
			start.moved = true
			if (!holding) {
				clearTimeout(holdTimer)
			}
		}
		// Zoomed in, one finger moves the picture
		if (start.zoom.scale > 1) {
			zoom.value = clampZoom({ scale: start.zoom.scale, x: start.zoom.x + dx, y: start.zoom.y + dy }, box.width, box.height)
		}
	}

	/**
	 * @param {PointerEvent} event - a finger lifts
	 */
	function up(event) {
		if (drag?.id === event.pointerId) {
			mouseUp()
			return
		}
		if (!pointers.delete(event.pointerId)) {
			return
		}
		clearTimeout(holdTimer)
		if (pinch) {
			if (pointers.size === 0) {
				pinch = null
				// Let go close to the original size and it snaps back
				if (zoom.value.scale < 1.05) {
					reset()
				}
			}
			return
		}
		if (holding) {
			holding = false
			holdEnd()
			start = null
			return
		}
		if (!start || event.type === 'pointercancel') {
			start = null
			return
		}
		const { x, y, t, moved, closes, zoom: before } = start
		start = null
		if (moved) {
			const step = before.scale === 1 ? swipeStep(event.clientX - x, event.clientY - y, event.timeStamp - t) : 0
			if (step) {
				swipe(step)
			}
			return
		}
		if (closes) {
			return
		}
		const box = event.currentTarget.getBoundingClientRect()
		if (lastTap && event.timeStamp - lastTap < DOUBLE_TAP_MS) {
			clearTimeout(tapTimer)
			lastTap = null
			doubleTap(tapSide(event.clientX - box.left, box.width))
			return
		}
		lastTap = event.timeStamp
		tapTimer = setTimeout(() => {
			lastTap = null
			tap()
		}, DOUBLE_TAP_MS)
	}

	/**
	 * Hands a finger or pen to a layer that drags with it, the Guide's frame: no tap, hold or swipe comes of it
	 *
	 * @param {PointerEvent} event - the pointer moving off
	 * @return {boolean} false while two fingers zoom or a held finger plays fast, which keep it
	 */
	function release(event) {
		if (pinch || holding) {
			return false
		}
		if (pointers.delete(event.pointerId)) {
			clearTimeout(holdTimer)
			start = null
		}
		return true
	}

	return { zoom, touched, panning, reset, step, release, listeners: { pointerdown: down, pointermove: move, pointerup: up, pointercancel: up, wheel } }
}
