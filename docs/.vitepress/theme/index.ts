import { getScrollOffset, useRoute } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import { defineComponent, h, nextTick, onMounted, onUnmounted, watch } from 'vue'
import FeatureGallery from './FeatureGallery.vue'
import SupportedFormats from './SupportedFormats.vue'
import './custom.css'

// Highlights a single active section in the left sidebar (matching clicked anchors and scroll position)
const Layout = defineComponent({
	name: 'DeliverLayout',
	setup() {
		const route = useRoute()
		let raf = 0
		let lockedId: string | null = null
		let lockedAt = 0

		function samePageHashLinks(nav: HTMLElement): Map<string, HTMLAnchorElement> {
			const currentPath = window.location.pathname.replace(/\/index\.html$/, '/').replace(/\.html$/, '')
			const byId = new Map<string, HTMLAnchorElement>()
			for (const a of nav.querySelectorAll<HTMLAnchorElement>('a[href*="#"]')) {
				const url = new URL(a.href, window.location.origin)
				const p = url.pathname.replace(/\/index\.html$/, '/').replace(/\.html$/, '')
				if (p === currentPath && url.hash.length > 1) {
					byId.set(decodeURIComponent(url.hash.slice(1)), a)
				}
			}
			return byId
		}

		function setReading(nav: HTMLElement, link: HTMLAnchorElement | undefined) {
			for (const el of nav.querySelectorAll('.VPSidebarItem.is-reading')) {
				el.classList.remove('is-reading')
			}
			if (!link) return
			const target = link.closest('.VPSidebarItem')
			const visible = target?.closest('.VPSidebarItem.collapsed') ?? target
			visible?.classList.add('is-reading')
		}

		function updateReading() {
			raf = 0
			const nav = document.getElementById('VPSidebarNav')
			if (!nav) return

			const byId = samePageHashLinks(nav)
			if (!byId.size) {
				setReading(nav, undefined)
				return
			}

			// Keep a clicked sub-chapter selected until the user scrolls manually
			if (lockedId && byId.has(lockedId)) {
				setReading(nav, byId.get(lockedId))
				return
			}

			const headings = [...document.querySelectorAll<HTMLElement>('.vp-doc h2[id], .vp-doc h3[id]')]
				.filter((el) => byId.has(el.id))
			if (!headings.length) {
				setReading(nav, undefined)
				return
			}

			if (window.scrollY < 10) {
				setReading(nav, undefined)
				return
			}

			const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 24
			let active: HTMLElement | null = null
			if (atBottom) {
				active = headings[headings.length - 1]
			} else {
				const threshold = getScrollOffset() + 24
				for (const el of headings) {
					if (el.getBoundingClientRect().top <= threshold) active = el
					else break
				}
			}

			setReading(nav, active ? byId.get(active.id) : undefined)
		}

		function onScroll() {
			if (lockedId !== null && performance.now() - lockedAt > 800) {
				lockedId = null
			}
			schedule()
		}

		function schedule() {
			if (!raf) raf = window.requestAnimationFrame(updateReading)
		}

		function unlockOnUserScroll() {
			if (lockedId !== null) {
				lockedId = null
				schedule()
			}
		}

		function onKeyScroll(e: KeyboardEvent) {
			if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key)) {
				unlockOnUserScroll()
			}
		}

		function onSidebarClick(e: MouseEvent) {
			const link = (e.target as HTMLElement | null)?.closest<HTMLAnchorElement>('#VPSidebarNav a[href]')
			if (!link) return
			const url = new URL(link.href, window.location.origin)
			if (url.hash.length > 1) {
				lockedId = decodeURIComponent(url.hash.slice(1))
				lockedAt = performance.now()
				nextTick(updateReading)
			} else {
				lockedId = null
				nextTick(updateReading)
			}
		}

		function onHashChange() {
			if (window.location.hash.length > 1) {
				lockedId = decodeURIComponent(window.location.hash.slice(1))
				lockedAt = performance.now()
			} else {
				lockedId = null
			}
			schedule()
		}

		onMounted(() => {
			if (window.location.hash.length > 1) {
				lockedId = decodeURIComponent(window.location.hash.slice(1))
				lockedAt = performance.now()
			}
			window.addEventListener('scroll', onScroll, { passive: true })
			window.addEventListener('wheel', unlockOnUserScroll, { passive: true })
			window.addEventListener('touchmove', unlockOnUserScroll, { passive: true })
			window.addEventListener('keydown', onKeyScroll)
			window.addEventListener('hashchange', onHashChange)
			document.addEventListener('click', onSidebarClick, true)
			nextTick(updateReading)
		})

		onUnmounted(() => {
			window.removeEventListener('scroll', onScroll)
			window.removeEventListener('wheel', unlockOnUserScroll)
			window.removeEventListener('touchmove', unlockOnUserScroll)
			window.removeEventListener('keydown', onKeyScroll)
			window.removeEventListener('hashchange', onHashChange)
			document.removeEventListener('click', onSidebarClick, true)
			if (raf) window.cancelAnimationFrame(raf)
		})

		watch(() => route.path, () => {
			lockedId = window.location.hash.length > 1 ? decodeURIComponent(window.location.hash.slice(1)) : null
			lockedAt = lockedId ? performance.now() : 0
			nextTick(updateReading)
		})

		return () => h(DefaultTheme.Layout)
	},
})

export default {
	extends: DefaultTheme,
	Layout,
	enhanceApp({ app }: { app: { component: (name: string, comp: unknown) => void } }) {
		app.component('FeatureGallery', FeatureGallery)
		app.component('SupportedFormats', SupportedFormats)
	},
}
