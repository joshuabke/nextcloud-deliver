import { computed, ref, watch } from 'vue'
import { CENTRE, guideOf, nudgedOffset, offsetOf, readGuides, toggleGuides, withOffset, writeGuides } from '../lib/guides.js'

/** One choice for the whole page: the player, both sides of Compare and a Review Link show the same guides, their frames in the same place */
const guides = ref(readGuides())
watch(guides, (state) => writeGuides(state))
/** Where the chosen guide's frame stands, from 0 at one edge of the picture to 1 at the other */
const offset = computed(() => offsetOf(guides.value))

/**
 * @param {number} value - where the chosen guide's frame stands now
 */
function moveGuide(value) {
	guides.value = withOffset(guides.value, value)
}

/**
 * The guides over the picture (story 194), remembered in this browser only
 *
 * @return {object} the state, where its frame stands, whether it left the middle, and what changes them
 */
export function useGuides() {
	return {
		guides,
		offset,
		/** Whether the chosen guide's frame is off the middle, so it can be centred again */
		moved: computed(() => guides.value.ratio !== null && offset.value !== CENTRE),
		/**
		 * A guide or none; the safe margins stay as they are
		 *
		 * @param {string|null} ratio - one of GUIDES' ids, or null
		 */
		pickRatio: (ratio) => {
			guides.value = { ...guides.value, ratio, last: null }
		},
		toggleSafe: () => {
			guides.value = { ...guides.value, safe: !guides.value.safe, last: null }
		},
		/** G */
		toggle: () => {
			guides.value = toggleGuides(guides.value)
		},
		moveGuide,
		centreGuide: () => moveGuide(CENTRE),
		/**
		 * Alt and an arrow
		 *
		 * @param {string} action - guideLeft, guideRight, guideUp or guideDown
		 * @param {{width: number, height: number}} picture - the picture's size
		 * @return {boolean} whether the frame took the step: not without a guide, nor for an arrow across its free side
		 */
		nudgeGuide: (action, picture) => {
			const next = nudgedOffset(offset.value, action, picture, guideOf(guides.value.ratio)?.ratio ?? null)
			if (next === null) {
				return false
			}
			moveGuide(next)
			return true
		},
	}
}
