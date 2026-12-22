import { formatAt } from './timecode.js'

/**
 * The name of a Frame downloaded as a picture (#396): the file's name without
 * its extension and the SMPTE timecode of that Frame, from the Version's start
 * timecode whatever the player shows, with dashes for the colons and the
 * drop-frame semicolon, which file systems refuse.
 *
 * @param {string} fileName - the Version's file name
 * @param {number} frame - the Frame, zero-based
 * @param {object} clock - as for formatAt
 * @return {string} the PNG's file name
 */
export function frameFileName(fileName, frame, clock) {
	const stem = fileName.replace(/(.)\.[^.]*$/, '$1')
	const timecode = formatAt(frame, { ...clock, mode: 'smpte' }).replace(/[:;]/g, '-')
	return `${stem}_${timecode}.png`
}

/**
 * Where the picture of a Frame comes from, best first (story 192): the
 * server cuts it out of the original where it offers that (`frameUrl`, with
 * ffmpeg); else this browser reads it from the original, only the byte ranges
 * around it, where it plays the original but shows another source; and last
 * what plays. Each later one is what is left should the one before fail.
 *
 * @param {object} sources - what the Version offers
 * @param {?string} sources.frameUrl - the server's Frames of the original, `__frame__` standing for the Frame
 * @param {?string} sources.original - the original, where this browser may play it
 * @param {?string} sources.playing - what the player plays
 * @return {Array<'server'|'original'|'playing'>} the ways to try, in turn
 */
export function frameWays({ frameUrl, original, playing }) {
	return [
		frameUrl ? 'server' : null,
		original && original !== playing ? 'original' : null,
		'playing',
	].filter(Boolean)
}

/**
 * Whether the picture is no bigger than the Proxy, as only what plays is
 * left and that is not the original
 *
 * @param {object} sources - as for frameWays
 * @return {boolean} true where the menu should say so
 */
export function frameAtProxySize(sources) {
	return frameWays(sources)[0] === 'playing' && sources.playing !== sources.original
}

/**
 * @param {string} template - the server's `frameUrl`
 * @param {number} frame - the Frame, zero-based
 * @return {string} the URL of that Frame
 */
export function frameUrlOf(template, frame) {
	return template.replace('__frame__', String(frame))
}

/**
 * The Frame as the server cut it out of the original
 *
 * @param {string} template - the server's `frameUrl`
 * @param {number} frame - the Frame, zero-based
 * @return {Promise<Blob>} the PNG; rejects where the server gives none (busy, no ffmpeg after all, out of time)
 */
export async function frameFromServer(template, frame) {
	const response = await fetch(frameUrlOf(template, frame), { credentials: 'same-origin', signal: AbortSignal.timeout(30_000) })
	if (!response.ok) {
		throw new Error(`The server gave no Frame: ${response.status}`)
	}
	return response.blob()
}

/**
 * What a media element shows, at its own size, as a PNG
 *
 * @param {HTMLVideoElement} element - showing the Frame
 * @return {Promise<Blob>} the PNG
 */
export async function pictureOf(element) {
	if (!element.videoWidth) {
		throw new Error('No picture')
	}
	const canvas = document.createElement('canvas')
	canvas.width = element.videoWidth
	canvas.height = element.videoHeight
	canvas.getContext('2d').drawImage(element, 0, 0, canvas.width, canvas.height)
	const picture = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
	if (!picture) {
		throw new Error('No picture')
	}
	return picture
}

/**
 * A Frame read from a file this browser plays, in a media element of its
 * own that is never shown: it asks only for the byte ranges around that
 * place, not for the whole file
 *
 * @param {string} url - the original
 * @param {number} seconds - the middle of the Frame, as the player seeks
 * @return {Promise<Blob>} the PNG at the file's own size; rejects where this browser cannot play it in time
 */
export function frameFromFile(url, seconds) {
	const element = document.createElement('video')
	element.muted = true
	element.playsInline = true
	element.preload = 'auto'
	let timer
	const picture = new Promise((resolve, reject) => {
		timer = setTimeout(() => reject(new Error('Out of time')), 30_000)
		const draw = () => pictureOf(element).then(resolve, reject)
		element.addEventListener('error', () => reject(new Error('Not playable here')), { once: true })
		element.addEventListener('loadedmetadata', () => {
			element.addEventListener('seeked', () => element.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA ? draw() : element.addEventListener('canplay', draw, { once: true }), { once: true })
			element.currentTime = seconds
		}, { once: true })
		element.src = url
	})
	// Stops the reading either way
	return picture.finally(() => {
		clearTimeout(timer)
		element.removeAttribute('src')
		element.load()
	})
}

/** HTMLMediaElement.HAVE_NOTHING and HAVE_CURRENT_DATA: no metadata yet, and the picture at its position */
const HAVE_NOTHING = 0
const HAVE_CURRENT_DATA = 2

/**
 * Brings a paused media element to a time and waits until it shows the
 * picture there. An element without metadata (not loaded yet, or a source it
 * cannot play) never ends a seek, and one that shows the time already has
 * nothing to seek to; neither is waited for, nor is a seek that does not end
 * in time. While a seek runs the element may hold less than the picture, so
 * only the end decides.
 *
 * @param {HTMLMediaElement} element - paused
 * @param {number} seconds - where to show, the middle of a Frame
 * @param {number} timeout - milliseconds to wait for the seek at most
 * @return {Promise<boolean>} whether it shows the picture there
 */
export async function showFrame(element, seconds, timeout = 5000) {
	if (element.readyState === HAVE_NOTHING) {
		return false
	}
	if (!element.seeking && element.readyState >= HAVE_CURRENT_DATA && element.currentTime === seconds) {
		return true
	}
	let timer
	let onSeeked
	const seeked = await new Promise((resolve) => {
		onSeeked = () => resolve(true)
		element.addEventListener('seeked', onSeeked, { once: true })
		timer = setTimeout(() => resolve(false), timeout)
		element.currentTime = seconds
	})
	clearTimeout(timer)
	element.removeEventListener('seeked', onSeeked)
	return seeked && element.readyState >= HAVE_CURRENT_DATA
}

/** A Poster Frame's longest side at most, as a card is far smaller (#391) */
export const POSTER_SIDE = 960
/** And at most this large, as the server takes no more */
export const POSTER_BYTES = 1024 * 1024

/**
 * The size of a Poster Frame of a picture: its own, or smaller so that its
 * longest side is POSTER_SIDE, its sides kept in proportion and whole
 *
 * @param {number} width - the picture's width in pixels
 * @param {number} height - its height
 * @param {number} most - the longest side at most
 * @return {{width: number, height: number}} the Poster Frame's
 */
export function posterSize(width, height, most = POSTER_SIDE) {
	const scale = Math.min(1, most / Math.max(width, height))
	return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/**
 * What a media element shows, made small as a JPEG for a Poster Frame (#391),
 * its quality lowered until it fits into POSTER_BYTES
 *
 * @param {HTMLVideoElement} element - showing the Frame
 * @return {Promise<Blob>} the JPEG
 */
export async function posterOf(element) {
	if (!element.videoWidth) {
		throw new Error('No picture')
	}
	const canvas = document.createElement('canvas')
	Object.assign(canvas, posterSize(element.videoWidth, element.videoHeight))
	canvas.getContext('2d').drawImage(element, 0, 0, canvas.width, canvas.height)
	for (const quality of [0.85, 0.7, 0.5, 0.3]) {
		const picture = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
		if (picture && picture.size <= POSTER_BYTES) {
			return picture
		}
	}
	throw new Error('No picture')
}
