import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import { onBeforeUnmount, onMounted, ref } from 'vue'

/**
 * Fullscreen for a player and everything on it: Comments' circles, Drawings and the
 * Watermark. The browser's own fullscreen where it takes any element; where
 * it does not (the iPhone's Safari takes only a bare video, which would drop
 * all of that), or without a tap to allow it, the player fills the window
 * instead. A phone held sideways shows the picture across the window anyway;
 * turning it upright again leaves fullscreen.
 *
 * @param {import('vue').Ref<HTMLElement|null>} root - the element to show fullscreen
 * @return {{fullscreen: import('vue').Ref<boolean>, filling: import('vue').Ref<boolean>, toggle: () => void, exit: () => Promise<void>}}
 */
export function useFullscreen(root) {
	const fullscreen = ref(false)
	/** Fullscreen by filling the window rather than by the browser */
	const filling = ref(false)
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
	 * @return {Promise<void>} settled once the browser has left its fullscreen, so what is outside the player can take the focus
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
		document.addEventListener('fullscreenchange', onChange)
		sideways.addEventListener('change', onTurn)
		window.addEventListener('keydown', onKey)
	})
	onBeforeUnmount(() => {
		document.removeEventListener('fullscreenchange', onChange)
		sideways.removeEventListener('change', onTurn)
		window.removeEventListener('keydown', onKey)
	})

	return { fullscreen, filling, toggle, exit }
}
