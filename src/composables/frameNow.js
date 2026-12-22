import { watch } from 'vue'
import { fpsValue, timeToFrame } from '../lib/timecode.js'

/**
 * How far, in seconds, the clock may be from the last picture told of for that one still to count. A picture shows
 * well under this after its time; further off, newer ones came that a busy page or one in the background was not told of
 */
const STALE = 0.1

/**
 * The Frame a player shows at this moment, for the Review view's player and
 * for Compare alike. The Frame a player keeps follows timeupdate, which comes
 * only a few times a second, so while it plays the picture on screen says
 * where it is, and the element's clock where no picture does: on audio, right
 * after a seek and in a browser without requestVideoFrameCallback.
 *
 * @param {import('vue').Ref<HTMLVideoElement|null>} video - the media element
 * @param {object} player - what the player knows
 * @param {import('vue').Ref<number>} player.frame - the Frame it keeps
 * @param {() => {num: number, den: number}} player.fps - the frame rate
 * @param {import('vue').Ref<number>} player.durationFrames - the length in Frames, 0 while unknown
 * @return {{running: () => boolean, frameNow: () => number, clockFrame: () => number}} what reads it
 */
export function useFrameNow(video, { frame, fps, durationFrames }) {
	/** When the picture on screen belongs, in seconds of the media; null until one shows after a seek or a load */
	let shown = null
	const forget = () => {
		shown = null
	}

	/**
	 * @param {HTMLVideoElement} element - tells of each picture it shows, for as long as it is the player's
	 */
	function follow(element) {
		element.requestVideoFrameCallback?.((now, { mediaTime }) => {
			if (video.value === element) {
				shown = element.seeking ? null : mediaTime
				follow(element)
			}
		})
	}

	watch(video, (element, before) => {
		forget()
		for (const event of ['seeking', 'emptied']) {
			before?.removeEventListener(event, forget)
			element?.addEventListener(event, forget)
		}
		if (element) {
			follow(element)
		}
	})

	/**
	 * @param {number} at - a Frame
	 * @return {number} the same, or the last Frame where that lies past it, as the element's clock does at the very end
	 */
	const within = (at) => durationFrames.value ? Math.min(at, durationFrames.value - 1) : at

	/**
	 * @return {boolean} whether the element plays; one that stands, has played out or is loading has not moved since the player last knew its Frame
	 */
	function running() {
		const element = video.value
		return Boolean(element) && !element.paused && !element.ended && element.readyState > 0
	}

	/**
	 * @return {number} the Frame the element's clock is in
	 */
	const clockFrame = () => within(timeToFrame(video.value.currentTime, fps()))

	/**
	 * @return {number} the Frame on screen
	 */
	function frameNow() {
		if (!running()) {
			return frame.value
		}
		const { currentTime, seeking } = video.value
		return shown === null || seeking || Math.abs(currentTime - shown) > STALE
			? clockFrame()
			: within(Math.round(shown * fpsValue(fps())))
	}

	return { running, frameNow, clockFrame }
}
