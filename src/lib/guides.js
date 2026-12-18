/**
 * Guides over the picture (story 194, #397): the frame of another aspect ratio with a
 * dimmed mask outside it, and the title and action safe margins. Pure geometry and the
 * choice this browser remembers; free of the DOM so Vitest can check it.
 */

/** The guides on offer, widest first; the id is what this browser remembers */
export const GUIDES = Object.freeze([
	{ id: '2.39', label: '2.39:1', ratio: 2.39 },
	{ id: '1.85', label: '1.85:1', ratio: 1.85 },
	{ id: '16:9', label: '16:9', ratio: 16 / 9 },
	{ id: '4:5', label: '4:5', ratio: 4 / 5 },
	{ id: '1:1', label: '1:1', ratio: 1 },
	{ id: '9:16', label: '9:16', ratio: 9 / 16 },
])

/** The share of the frame inside the action safe and the title safe margin, as EBU R 95 has them for HD */
export const ACTION_SAFE = 0.93
export const TITLE_SAFE = 0.9

/** Nothing over the picture, until someone picks a guide; every frame in the middle */
export const GUIDES_OFF = Object.freeze({ ratio: null, safe: false, last: null, offsets: Object.freeze({}) })

/** Where a frame stands that nobody moved: in the middle of the picture */
export const CENTRE = 0.5

/** How far Alt and an arrow move the frame: a twentieth of the way it can travel */
export const NUDGE = 0.05

/** Alt and an arrow (src/lib/hotkeys.js): the side the frame moves to */
export const NUDGES = Object.freeze({
	guideLeft: { axis: 'x', direction: -1 },
	guideRight: { axis: 'x', direction: 1 },
	guideUp: { axis: 'y', direction: -1 },
	guideDown: { axis: 'y', direction: 1 },
})

/**
 * @typedef {object} GuidesState
 * @property {string|null} ratio - the id of the guide shown, or null
 * @property {boolean} safe - whether the safe margins show
 * @property {?{ratio: string|null, safe: boolean}} last - what G brings back
 * @property {Object<string, number>} offsets - where each moved guide's frame stands, by its id; one in the middle is missing
 */

const KEY = 'deliver.guides'

/**
 * @param {number} value - a length
 * @return {string} it in an SVG path, to a tenth of a pixel
 */
const f = (value) => String(Math.round(value * 10) / 10)

/**
 * @param {string|null} id - one of GUIDES' ids
 * @return {{id: string, label: string, ratio: number}|null} that guide, or null for none or one this version does not know
 */
export function guideOf(id) {
	return GUIDES.find((each) => each.id === id) ?? null
}

/**
 * @param {number} value - a position along the way the frame can travel
 * @return {number} it between 0 and 1, the middle for anything that is no number
 */
export function clampOffset(value) {
	return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : CENTRE
}

/**
 * The largest box of the guide's ratio inside the picture: bars above and below for a wider
 * ratio, beside it for a narrower one. The offset places it along the side with room, from 0
 * at the left or top edge of the picture through the middle at 0.5 to 1 at the right or
 * bottom edge, so it never leaves the picture.
 *
 * @param {{left: number, top: number, width: number, height: number}} picture - where the picture shows
 * @param {number|null} ratio - width over height of the guide; null for the picture itself
 * @param {number} [offset] - where it stands along the way it can travel, the middle unless moved
 * @return {{left: number, top: number, width: number, height: number}} the guide's frame
 */
export function guideFrame(picture, ratio, offset = CENTRE) {
	if (!ratio || !picture.width || !picture.height) {
		return { ...picture }
	}
	const width = Math.min(picture.width, picture.height * ratio)
	const height = Math.min(picture.height, picture.width / ratio)
	const along = clampOffset(offset)
	return {
		left: picture.left + (picture.width - width) * along,
		top: picture.top + (picture.height - height) * along,
		width,
		height,
	}
}

/**
 * @param {{width: number, height: number}} picture - the picture, at any scale
 * @param {number|null} ratio - width over height of the guide
 * @return {'x'|'y'|null} the way the frame can move: sideways for a narrower ratio, up and down for a wider one, nowhere for the picture's own
 */
export function guideAxis(picture, ratio) {
	const frame = guideFrame({ left: 0, top: 0, width: picture.width, height: picture.height }, ratio)
	// Half a pixel of room is rounding, as between 16:9 and a 1920 × 1080 picture
	if (picture.width - frame.width > 0.5) {
		return 'x'
	}
	return picture.height - frame.height > 0.5 ? 'y' : null
}

/**
 * The frame dragged by a pointer: only the move along its free side counts, and it stops at the picture's edges
 *
 * @param {number} offset - where the frame stood when the pointer came down
 * @param {number} dx - how far the pointer moved sideways since, in the picture's pixels as shown
 * @param {number} dy - how far it moved down
 * @param {{left: number, top: number, width: number, height: number}} picture - where the picture shows, in the same pixels
 * @param {number|null} ratio - width over height of the guide
 * @return {number} where the frame stands now
 */
export function draggedOffset(offset, dx, dy, picture, ratio) {
	const axis = guideAxis(picture, ratio)
	if (axis === null) {
		return clampOffset(offset)
	}
	const frame = guideFrame(picture, ratio)
	const room = axis === 'x' ? picture.width - frame.width : picture.height - frame.height
	return clampOffset(offset + (axis === 'x' ? dx : dy) / room)
}

/**
 * Alt and an arrow: a step along the free side; an arrow across it moves nothing
 *
 * @param {number} offset - where the frame stands
 * @param {string} action - one of NUDGES' keys
 * @param {{width: number, height: number}} picture - the picture, at any scale
 * @param {number|null} ratio - width over height of the guide
 * @return {number|null} where the frame stands after the step, or null where the arrow points across the free side or there is none
 */
export function nudgedOffset(offset, action, picture, ratio) {
	const nudge = NUDGES[action]
	if (!nudge || guideAxis(picture, ratio) !== nudge.axis) {
		return null
	}
	// Rounded, so twenty steps lead from the middle to an edge and back without a remainder
	return clampOffset(Math.round((clampOffset(offset) + nudge.direction * NUDGE) * 1000) / 1000)
}

/**
 * @param {GuidesState} state - the guides chosen
 * @return {number} where the chosen guide's frame stands; each ratio keeps its own place
 */
export function offsetOf(state) {
	return state.offsets?.[state.ratio] ?? CENTRE
}

/**
 * @param {GuidesState} state - the guides chosen
 * @param {number} offset - where the chosen guide's frame stands now
 * @return {GuidesState} the state with it; a frame in the middle is not remembered
 */
export function withOffset(state, offset) {
	if (state.ratio === null) {
		return state
	}
	const others = Object.fromEntries(Object.entries(state.offsets ?? {}).filter(([id]) => id !== state.ratio))
	const along = Math.round(clampOffset(offset) * 10000) / 10000
	return { ...state, offsets: along === CENTRE ? others : { ...others, [state.ratio]: along } }
}

/**
 * @param {{left: number, top: number, width: number, height: number}} frame - the frame the margin lies in
 * @param {number} share - ACTION_SAFE or TITLE_SAFE: how much of its width and height stays inside
 * @return {{left: number, top: number, width: number, height: number}} the box inside the margin, in the middle of the frame
 */
export function safeBox(frame, share) {
	const width = frame.width * share
	const height = frame.height * share
	return { left: frame.left + (frame.width - width) / 2, top: frame.top + (frame.height - height) / 2, width, height }
}

/**
 * The mask: the picture with the frame cut out, for an SVG path filled even-odd
 *
 * @param {{left: number, top: number, width: number, height: number}} picture - where the picture shows
 * @param {{left: number, top: number, width: number, height: number}} frame - the guide's frame inside it
 * @return {string} the path, empty where the frame covers the picture
 */
export function maskPath(picture, frame) {
	const rect = ({ left, top, width, height }) => `M${f(left)} ${f(top)}h${f(width)}v${f(height)}h${f(-width)}z`
	return frame.width >= picture.width - 0.5 && frame.height >= picture.height - 0.5 ? '' : rect(picture) + rect(frame)
}

/**
 * @param {{ratio: string|null, safe: boolean}} state - the guides chosen
 * @return {boolean} whether anything shows over the picture
 */
export function guidesShown(state) {
	return state.ratio !== null || state.safe
}

/**
 * G: hides what shows and keeps it, or brings back what was hidden; the first guide where nothing was
 *
 * @param {GuidesState} state - the guides chosen
 * @return {GuidesState} the guides after G
 */
export function toggleGuides(state) {
	// Where the frames stand stays as it is
	if (guidesShown(state)) {
		return { ...state, ratio: null, safe: false, last: { ratio: state.ratio, safe: state.safe } }
	}
	return { ...state, ...(state.last ?? { ratio: GUIDES[0].id, safe: false }), last: null }
}

/**
 * @param {unknown} raw - parsed JSON or a caller's state
 * @return {GuidesState} the state, each field checked
 */
function normalise(raw) {
	if (!raw || typeof raw !== 'object') {
		return { ...GUIDES_OFF }
	}
	const ratio = guideOf(raw.ratio)?.id ?? null
	const safe = raw.safe === true
	const last = raw.last && typeof raw.last === 'object' ? { ratio: guideOf(raw.last.ratio)?.id ?? null, safe: raw.last.safe === true } : null
	// Only the places of guides this version knows, each a number between the edges and not the middle
	const offsets = Object.fromEntries(GUIDES
		.map(({ id }) => [id, raw.offsets && typeof raw.offsets === 'object' ? raw.offsets[id] : undefined])
		.filter(([, value]) => Number.isFinite(value) && clampOffset(value) !== CENTRE)
		.map(([id, value]) => [id, clampOffset(value)]))
	return { ratio, safe, last: last && guidesShown(last) ? last : null, offsets }
}

/**
 * The guides this browser remembers, for every Version, Compare and Review Link alike; off where nothing
 * is remembered, where storage is closed or throws.
 *
 * @param {() => Storage} [storage] - gives localStorage, unless a test brings its own; asked inside the try, as the accessor itself may throw
 * @return {GuidesState}
 */
export function readGuides(storage = () => globalThis.localStorage) {
	try {
		const raw = storage().getItem(KEY)
		return raw ? normalise(JSON.parse(raw)) : { ...GUIDES_OFF }
	} catch {
		return { ...GUIDES_OFF }
	}
}

/**
 * @param {GuidesState} state - the guides chosen
 * @param {() => Storage} [storage] - gives localStorage, unless a test brings its own; asked inside the try, as the accessor itself may throw
 */
export function writeGuides(state, storage = () => globalThis.localStorage) {
	try {
		storage().setItem(KEY, JSON.stringify(normalise(state)))
	} catch {
		// The choice then lasts until the page is left
	}
}
