/**
 * Guides over the picture (story 191, #397): the frame of another aspect ratio with a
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

/** Nothing over the picture, until someone picks a guide */
export const GUIDES_OFF = Object.freeze({ ratio: null, safe: false, last: null })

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
 * The largest box of the guide's ratio inside the picture, in its middle: bars above and
 * below for a wider ratio, beside it for a narrower one.
 *
 * @param {{left: number, top: number, width: number, height: number}} picture - where the picture shows
 * @param {number|null} ratio - width over height of the guide; null for the picture itself
 * @return {{left: number, top: number, width: number, height: number}} the guide's frame
 */
export function guideFrame(picture, ratio) {
	if (!ratio || !picture.width || !picture.height) {
		return { ...picture }
	}
	const width = Math.min(picture.width, picture.height * ratio)
	const height = Math.min(picture.height, picture.width / ratio)
	return {
		left: picture.left + (picture.width - width) / 2,
		top: picture.top + (picture.height - height) / 2,
		width,
		height,
	}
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
 * @param {{ratio: string|null, safe: boolean, last: ?{ratio: string|null, safe: boolean}}} state - the guides chosen
 * @return {{ratio: string|null, safe: boolean, last: ?{ratio: string|null, safe: boolean}}} the guides after G
 */
export function toggleGuides(state) {
	if (guidesShown(state)) {
		return { ratio: null, safe: false, last: { ratio: state.ratio, safe: state.safe } }
	}
	return { ...(state.last ?? { ratio: GUIDES[0].id, safe: false }), last: null }
}

/**
 * @param {unknown} raw - parsed JSON or a caller's state
 * @return {{ratio: string|null, safe: boolean, last: ?{ratio: string|null, safe: boolean}}} the state, each field checked
 */
function normalise(raw) {
	if (!raw || typeof raw !== 'object') {
		return { ...GUIDES_OFF }
	}
	const ratio = guideOf(raw.ratio)?.id ?? null
	const safe = raw.safe === true
	const last = raw.last && typeof raw.last === 'object' ? { ratio: guideOf(raw.last.ratio)?.id ?? null, safe: raw.last.safe === true } : null
	return { ratio, safe, last: last && guidesShown(last) ? last : null }
}

/**
 * The guides this browser remembers, for every Version, Compare and Review Link alike; off where nothing
 * is remembered, where storage is closed or throws.
 *
 * @param {() => Storage} [storage] - gives localStorage, unless a test brings its own; asked inside the try, as the accessor itself may throw
 * @return {{ratio: string|null, safe: boolean, last: ?{ratio: string|null, safe: boolean}}}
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
 * @param {{ratio: string|null, safe: boolean, last: ?{ratio: string|null, safe: boolean}}} state - the guides chosen
 * @param {() => Storage} [storage] - gives localStorage, unless a test brings its own; asked inside the try, as the accessor itself may throw
 */
export function writeGuides(state, storage = () => globalThis.localStorage) {
	try {
		storage().setItem(KEY, JSON.stringify(normalise(state)))
	} catch {
		// The choice then lasts until the page is left
	}
}
