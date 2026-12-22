import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

/** How the player on the page leaves its fullscreen; null while there is no player */
let exitPlayer = null

/**
 * Leaves fullscreen, for what opens outside the player, which fullscreen covers: a Comment's field, the search, a dialog
 *
 * @return {Promise<void>} settled once what is outside the player shows and can take the focus, at once without fullscreen
 */
export async function leaveFullscreen() {
	await exitPlayer?.()
}

/**
 * Fullscreen for a player and everything on it: Comments' circles, Drawings and the
 * Watermark. The browser's own fullscreen where it takes any element; where
 * it does not (the iPhone's Safari takes only a bare video, which would drop
 * all of that), or without a tap to allow it, the player fills the window
 * instead. A phone held sideways shows the picture across the window anyway;
 * turning it upright again leaves fullscreen.
 *
 * @param {import('vue').Ref<HTMLElement|null>} root - the element to show fullscreen
 * @return {{fullscreen: import('vue').Ref<boolean>, filling: import('vue').Ref<boolean>, menuHost: import('vue').ComputedRef<HTMLElement|string>, toggle: () => void}} its state, and the `container` for every menu in the player
 */
export function useFullscreen(root) {
	const fullscreen = ref(false)
	/** Fullscreen by filling the window rather than by the browser */
	const filling = ref(false)
	/** In the browser's own fullscreen only what is inside the player shows */
	const menuHost = computed(() => fullscreen.value && !filling.value ? root.value : 'body')
	const isMobile = useIsMobile()
	const sideways = window.matchMedia('(orientation: landscape)')

	/**
	 *
	 */
	function fill() {
		filling.value = true
		fullscreen.value = true
	}

	/**
	 *
	 */
	function enter() {
		if (!document.fullscreenEnabled || !root.value?.requestFullscreen) {
			fill()
			return
		}
		root.value.requestFullscreen().catch(fill)
	}

	/**
	 * @return {Promise<void>} settled once the browser has left its fullscreen
	 */
	function exit() {
		if (filling.value) {
			filling.value = false
			fullscreen.value = false
		} else if (document.fullscreenElement) {
			return document.exitFullscreen().catch(() => {})
		}
		return Promise.resolve()
	}

	/**
	 *
	 */
	function toggle() {
		if (fullscreen.value) {
			exit()
		} else {
			enter()
		}
	}

	/** Follows the browser's own fullscreen, which Escape and the system also leave */
	function onChange() {
		if (!filling.value) {
			fullscreen.value = document.fullscreenElement === root.value
		}
	}

	/** Upright again: back to the view, where the picture has its room */
	function onTurn() {
		if (isMobile.value && !sideways.matches) {
			exit()
		}
	}

	/**
	 * @param {KeyboardEvent} event - a key anywhere
	 */
	function onKey(event) {
		if (filling.value && event.key === 'Escape') {
			exit()
		}
	}

	onMounted(() => {
		exitPlayer = exit
		document.addEventListener('fullscreenchange', onChange)
		sideways.addEventListener('change', onTurn)
		window.addEventListener('keydown', onKey)
	})
	onBeforeUnmount(() => {
		if (exitPlayer === exit) {
			exitPlayer = null
		}
		document.removeEventListener('fullscreenchange', onChange)
		sideways.removeEventListener('change', onTurn)
		window.removeEventListener('keydown', onKey)
	})

	return { fullscreen, filling, menuHost, toggle }
}
