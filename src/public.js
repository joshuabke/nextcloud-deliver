import { loadState } from '@nextcloud/initial-state'
import { createPinia } from 'pinia'
import { createApp, h } from 'vue'
import PublicReviewView from './views/PublicReviewView.vue'
import { usePublicApi } from './api.js'
import { brandVariables } from './lib/branding.js'
import { usePublicPreviews } from './lib/preview.js'

import '@nextcloud/dialogs/style.css'

// Reviewers reach Deliver through the link's token, never through OCS (ADR 0011)
const token = loadState('deliver', 'token')
usePublicApi(token)
usePublicPreviews(token)

const versionId = loadState('deliver', 'versionId', null)
const link = loadState('deliver', 'link', { title: '', description: null, reviewer: null, downloadAll: null, memberUrl: null })
/** How the Project's Review Links look (story 199) */
const branding = loadState('deliver', 'branding', { accent: null, theme: 'dark', logo: null })

// The page in its Project's light or dark, for Nextcloud's menus and dialogs over it too, in its accent colour.
// Themes beside the colour scheme a visitor chose, such as a font that reads better, stay
for (const scheme of ['default', 'light', 'dark']) {
	document.body.removeAttribute('data-theme-' + scheme)
}
document.body.setAttribute('data-theme-' + branding.theme, '')
for (const [name, value] of Object.entries(brandVariables(branding.accent, branding.theme))) {
	document.body.style.setProperty(name, value)
}

createApp({ render: () => h(PublicReviewView, { versionId, link, branding }) })
	.use(createPinia())
	.mount('#deliver-public')
