import { ref, watch } from 'vue'
import { readGuides, toggleGuides, writeGuides } from '../lib/guides.js'

/** One choice for the whole page: the player, both sides of Compare and a Review Link show the same guides */
const guides = ref(readGuides())
watch(guides, (state) => writeGuides(state))

/**
 * The guides over the picture (story 191), remembered in this browser only
 *
 * @return {{guides: import('vue').Ref, pickRatio: (ratio: string|null) => void, toggleSafe: () => void, toggle: () => void}}
 */
export function useGuides() {
	return {
		guides,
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
	}
}
