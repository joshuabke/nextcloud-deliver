import { computed, ref } from 'vue'

/** A Range shorter than this, in seconds, does not loop: it would go round many times a second, a buzz */
export const LEAST_LOOP = 0.1

/**
 * The Range a player marks with I and O (story 107) and its loop, for the
 * Review view's player and for Compare alike.
 *
 * @param {() => number} frameNow - the Frame the player shows at this moment
 * @return {object} the Range's state and what changes it
 */
export function useRange(frameNow) {
	const inPoint = ref(null)
	const outPoint = ref(null)
	const loop = ref(false)
	const range = computed(() => inPoint.value === null ? null : { inFrame: inPoint.value, outFrame: outPoint.value })
	/** Loops the Range when one is set, else the whole Version */
	const loopsWhole = computed(() => loop.value && outPoint.value === null)

	/** I, or the Range button: the Range starts here */
	function markIn() {
		inPoint.value = frameNow()
		if (outPoint.value !== null && outPoint.value < inPoint.value) {
			outPoint.value = null
		}
	}

	/** O, or the Range button again: the Range ends here */
	function markOut() {
		const at = frameNow()
		outPoint.value = Math.max(at, inPoint.value ?? 0)
		inPoint.value ??= at
	}

	/** Escape, or the Range's ✕ */
	function clearRange() {
		inPoint.value = null
		outPoint.value = null
		loop.value = false
	}

	/**
	 * @param {number} at - the Frame playing now, Infinity once the element has played out
	 * @param {number} perSecond - Frames a second
	 * @return {number|null} where a looped Range goes back to once played past its out Frame; null to play on, as past one too short to loop
	 */
	function wrapFrom(at, perSecond) {
		const start = inPoint.value ?? 0
		const long = outPoint.value !== null && (outPoint.value - start + 1) / perSecond >= LEAST_LOOP
		return loop.value && long && at > outPoint.value ? start : null
	}

	return { inPoint, outPoint, loop, range, loopsWhole, markIn, markOut, clearRange, wrapFrom }
}
