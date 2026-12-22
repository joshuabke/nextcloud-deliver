import { onBeforeUnmount, onMounted, ref } from 'vue'
import { actionFor } from '../lib/hotkeys.js'

/** Whether the Keyboard shortcuts dialog is open: one for the page, opened by ? or its button */
export const shortcutsOpen = ref(false)

/**
 * Runs a view's own keys, such as P or the brackets, as src/lib/hotkeys.js
 * names them; the players run theirs. A key whose handler gives false back
 * stays the browser's.
 *
 * @param {Record<string, (event: KeyboardEvent) => (boolean|void)>} handlers - what each action does in this view
 */
export function useHotkeys(handlers) {
	/**
	 * @param {KeyboardEvent} event - a key anywhere on the page
	 */
	function onKey(event) {
		const action = actionFor(event)
		const run = action === null ? null : handlers[action]
		if (run && run(event) !== false) {
			event.preventDefault()
		}
	}
	onMounted(() => window.addEventListener('keydown', onKey))
	onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
}
