import { onBeforeUnmount, ref } from 'vue'
import { fadeCurve } from '../lib/compare.js'

/** The crossfade of a switch, linear, in seconds */
const FADE = 0.008
/** The longest a start waits for a side that will not play, in milliseconds */
const PATIENCE = 500

/**
 * Compare's two sides into one AudioContext (A7): both media elements play
 * unmuted, each through a gain of 0 or 1, so both run on the one output
 * clock and a switch is a linear crossfade of a few milliseconds, with nothing
 * sought or restarted. The gains are only ever 0 or 1 on the way between:
 * no level is applied to either side (A1).
 *
 * Browsers start audio only from a gesture, so the context is made on the
 * first one; until it runs, or where there is no Web Audio, the sides fall
 * back to muting the one not heard.
 *
 * @return {{mixing: import('vue').Ref<boolean>, start: (elements: HTMLMediaElement[], heard: () => number) => ?Promise<void>, hear: (elements: HTMLMediaElement[], heard: number) => void, together: (elements: HTMLMediaElement[], play: () => Promise<unknown>) => Promise<unknown>, level: (value: number) => void, late: {refused: boolean}}} whether the gains decide, what starts and switches them, has them start as one and sets how loud both are, and whether this page starts the sides within the gesture
 */
/** Whether this page's browser refused a play() once the context ran, outside the gesture: from then on, for the page, the sides start within it */
const late = { refused: false }

/**
 *
 */
export function useSoundMix() {
	const mixing = ref(false)
	let context = null
	/** Both gains meet here, the one way out */
	let out = null
	/** The start the way out is cut for; a later one takes it over */
	let starting = null
	/** Each element's gain; an element joins a context once and for good */
	const gains = new WeakMap()
	/** The level of the way out, M and the arrows' (#391): both sides alike, so no level is applied to one of them (A1) */
	let master = 1

	/**
	 * @param {HTMLMediaElement[]} elements - the sides, A first
	 * @param {number} heard - the index of the side heard
	 */
	function connect(elements, heard) {
		elements.forEach((element, index) => {
			if (element && !gains.has(element)) {
				const gain = context.createGain()
				gain.gain.value = index === heard ? 1 : 0
				context.createMediaElementSource(element).connect(gain).connect(out)
				gains.set(element, gain)
				// What is heard, readable from outside (browser tests)
				element.deliverGain = gain
				element.deliverOut = out
			}
		})
		mixing.value = true
	}

	/**
	 * From a gesture: makes the context or wakes it, and once it runs routes the sides through it
	 *
	 * @param {HTMLMediaElement[]} elements - the sides, A first
	 * @param {() => number} heard - gives the index of the side heard when they join, which a switch while waiting may have changed
	 * @return {?Promise<void>} settled once the context runs with both sides in it, or will not run; null without Web Audio
	 */
	function start(elements, heard) {
		const Context = window.AudioContext ?? window.webkitAudioContext
		if (!Context || elements.some((element) => !element)) {
			return null
		}
		try {
			if (!context) {
				context = new Context()
				out = context.createGain()
				out.gain.value = master
				out.connect(context.destination)
			}
		} catch {
			return null
		}
		// Called within the gesture; until it runs, muting stands in
		return context.resume().then(() => {
			if (context?.state === 'running') {
				connect(elements, heard())
			}
		}).catch(() => {})
	}

	/**
	 * @param {HTMLMediaElement[]} elements - the sides, A first
	 * @param {number} heard - the index of the side heard now
	 */
	function hear(elements, heard) {
		if (!mixing.value) {
			return
		}
		// A side that came since (a still that became a video) joins first
		connect(elements, heard)
		elements.forEach((element, index) => {
			const gain = gains.get(element)?.gain
			if (gain) {
				fade(gain, index === heard ? 1 : 0)
			}
		})
	}

	/**
	 * Starts both sides on one render quantum. The output takes sound a buffer
	 * at a time (10 ms measured); a buffer taken between the two starts would
	 * leave one side that much behind for good. So the way out is cut until
	 * both play: an element in the graph runs only as sound is taken from it.
	 * Only from a stand: a seek or a loop's next pass while a side plays would
	 * open a hole in what is heard.
	 *
	 * @param {HTMLMediaElement[]} elements - the sides, A first
	 * @param {() => Promise<unknown>} play - seeks and plays both sides
	 * @return {Promise<unknown>} what play gave
	 */
	function together(elements, play) {
		if (!mixing.value || elements.some((element) => element && (!element.paused || element.ended))) {
			return play()
		}
		const mine = starting = {}
		out.disconnect()
		const join = () => {
			if (starting === mine) {
				starting = null
				out.connect(out.context.destination)
			}
		}
		setTimeout(join, PATIENCE)
		return play().finally(join)
	}

	/**
	 * @param {AudioParam} gain - a side's gain
	 * @param {number} to - 0 or 1
	 */
	function fade(gain, to) {
		if (starting) {
			// Nothing sounds that would have to be faded
			gain.cancelScheduledValues(0)
			gain.value = to
			return
		}
		const now = context.currentTime
		const from = gain.value
		try {
			if (gain.cancelAndHoldAtTime) {
				gain.cancelAndHoldAtTime(now)
			} else {
				gain.cancelScheduledValues(now)
			}
			gain.setValueCurveAtTime(fadeCurve(from, to), now, FADE)
		} catch {
			// A fade still under way where the browser cannot hold it: the switch is then a cut
			gain.cancelScheduledValues(0)
			gain.setValueAtTime(to, now)
		}
	}

	/**
	 * @param {number} value - how loud both sides are heard, 0 to 1
	 */
	function level(value) {
		master = value
		if (out) {
			out.gain.value = value
		}
	}

	onBeforeUnmount(() => {
		context?.close().catch(() => {})
		context = null
	})

	return { mixing, start, hear, together, level, late }
}
