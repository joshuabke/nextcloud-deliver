import { onScopeDispose, ref, watch } from 'vue'
import { errorMessage, searchAll } from '../api.js'
import { searchable } from '../lib/search.js'

/** How long typing rests before the server is asked */
const PAUSE = 250

/**
 * The search across all Projects for what is typed (story 198): asked once
 * typing rests, and only the answer to the latest text counts.
 *
 * @param {import('vue').Ref<string>} query - the search field
 * @return {{results: import('vue').Ref<object|null>, searching: import('vue').Ref<boolean>, error: import('vue').Ref<string|null>}} the hits by kind for the text, whether an answer is awaited, and why the last one failed
 */
export function useSearch(query) {
	const results = ref(null)
	const searching = ref(false)
	const error = ref(null)
	let asked = 0
	let timer = null
	watch(query, (typed) => {
		const mine = ++asked
		clearTimeout(timer)
		error.value = null
		if (!searchable(typed)) {
			results.value = null
			searching.value = false
			return
		}
		searching.value = true
		timer = setTimeout(async () => {
			try {
				const found = await searchAll(typed.trim())
				if (mine === asked) {
					results.value = found
				}
			} catch (e) {
				if (mine === asked) {
					results.value = null
					error.value = errorMessage(e)
				}
			} finally {
				if (mine === asked) {
					searching.value = false
				}
			}
		}, PAUSE)
	}, { immediate: true })
	onScopeDispose(() => clearTimeout(timer))
	return { results, searching, error }
}
