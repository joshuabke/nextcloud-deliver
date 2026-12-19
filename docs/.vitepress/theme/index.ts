import { useRoute } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import { defineComponent, h, nextTick, onMounted, onUnmounted, watch } from 'vue'
import './custom.css'

// Highlights the currently visible section in the left sidebar as the user scrolls
const Layout = defineComponent({
	name: 'DeliverLayout',
	setup() {
		const route = useRoute()
		let raf = 0

		function updateReading() {
			raf = 0
			const nav = document.getElementById('VPSidebarNav')
			if (!nav) return

			const currentPath = window.location.pathname.replace(/\/index\.html$/, '/').replace(/\.html$/, '')
			const hashLinks = [...nav.querySelectorAll<HTMLAnchorElement>('a[href*="#"]')].filter((a) => {
				const url = new URL(a.href, window.location.origin)
				const p = url.pathname.replace(/\/index\.html$/, '/').replace(/\.html$/, '')
				return p === currentPath && url.hash.length > 1
			})

			for (const el of nav.querySelectorAll('.VPSidebarItem.is-reading')) {
				el.classList.remove('is-reading')
			}
			if (!hashLinks.length) return

			const byId = new Map<string, HTMLAnchorElement>()
			for (const a of hashLinks) {
				const id = decodeURIComponent(new URL(a.href, window.location.origin).hash.slice(1))
				byId.set(id, a)
			}

			const headings = [...document.querySelectorAll<HTMLElement>('.vp-doc h2[id], .vp-doc h3[id]')]
				.filter((el) => byId.has(el.id))
			if (!headings.length) return

			const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 24
			let active: HTMLElement | null = null
			if (atBottom) {
				active = headings[headings.length - 1]
			} else {
				for (const el of headings) {
					if (el.getBoundingClientRect().top <= 120) active = el
					else break
				}
			}

			if (active) {
				const target = byId.get(active.id)?.closest('.VPSidebarItem')
				const visible = target?.closest('.VPSidebarItem.collapsed') ?? target
				visible?.classList.add('is-reading')
			}
		}

		function schedule() {
			if (!raf) raf = window.requestAnimationFrame(updateReading)
		}

		onMounted(() => {
			window.addEventListener('scroll', schedule, { passive: true })
			window.addEventListener('hashchange', schedule)
			nextTick(updateReading)
		})

		onUnmounted(() => {
			window.removeEventListener('scroll', schedule)
			window.removeEventListener('hashchange', schedule)
			if (raf) window.cancelAnimationFrame(raf)
		})

		watch(() => route.path, () => nextTick(updateReading))

		return () => h(DefaultTheme.Layout)
	},
})

export default {
	extends: DefaultTheme,
	Layout,
}
