import { loadState } from '@nextcloud/initial-state'
import { createPinia } from 'pinia'
import { createApp, h } from 'vue'
import PublicReviewView from './views/PublicReviewView.vue'
import { usePublicApi } from './api.js'
import { pageLook } from './lib/branding.js'
import { usePublicPreviews } from './lib/preview.js'

import '@nextcloud/dialogs/style.css'

// Reviewers reach Deliver through the link's token, never through OCS (ADR 0011)
const token = loadState('deliver', 'token')
usePublicApi(token)
usePublicPreviews(token)

const versionId = loadState('deliver', 'versionId', null)
const link = loadState('deliver', 'link', { title: '', description: null, reviewer: null, downloadAll: null, memberUrl: null })
/** How the Project's Review Links look (story 199) */
const branding = loadState('deliver', 'branding', { accent: null, theme: 'dark', background: [], tint: 0, grain: 0, logo: null })
const { variables } = pageLook(branding)
/** What high contrast leaves out: the background's colours and grain, and the muted text made for them */
const BACKGROUND = ['--deliver-brand-gradient', '--deliver-brand-grain', '--deliver-brand-muted', '--color-text-maxcontrast']

// The page in its Project's light or dark, for Nextcloud's menus and dialogs over it too, in its accent colour.
// Themes beside the colour scheme a visitor chose, such as a font that reads better, stay. Who chose high contrast,
// as a Member or, as a guest, by asking their system for more contrast, keeps it, in the page's light or dark
const choseHighContrast = ['light-highcontrast', 'dark-highcontrast'].some((each) => document.body.hasAttribute('data-theme-' + each))
const moreContrast = window.matchMedia('(prefers-contrast: more)')
/** Sets the body's colour scheme: the page's, in high contrast where the visitor wants it, on the page's own background then */
function applyScheme() {
	const high = choseHighContrast || moreContrast.matches
	for (const scheme of ['default', 'light', 'dark', 'light-highcontrast', 'dark-highcontrast']) {
		document.body.removeAttribute('data-theme-' + scheme)
	}
	document.body.setAttribute('data-theme-' + branding.theme + (high ? '-highcontrast' : ''), '')
	for (const [name, value] of Object.entries(variables)) {
		if (high && BACKGROUND.includes(name)) {
			document.body.style.removeProperty(name)
		} else {
			document.body.style.setProperty(name, value)
		}
	}
}
applyScheme()
moreContrast.addEventListener('change', applyScheme)

createApp({ render: () => h(PublicReviewView, { versionId, link, branding }) })
	.use(createPinia())
	.mount('#deliver-public')
