import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type DefaultTheme } from 'vitepress'
import { figures, includedFiles, repoLinks } from './markdown.mts'

// The site is built from docs/; README.md, README_de.md, CONTEXT.md, CHANGELOG.md
// and SECURITY.md stay at the top of the repository and come in by include.
const srcDir = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '')
const repoRoot = path.dirname(srcDir)
const repo = 'https://github.com/joshuabke/nextcloud-deliver'

// Kept in the repository for whoever works on Deliver, not published: their
// links lead to GitHub. The spec and the ADRs are the record of how Deliver came
// to be, superseded parts included, and would answer searches with them.
// manual.md only points links from outside to the guide.
const offSite = ['adr/', 'mockups/', 'spec-v2.md', 'manual.md']

const version = fs.readFileSync(path.join(repoRoot, 'appinfo/info.xml'), 'utf8')
	.match(/<version>(\d+\.\d+)/)![1]

// The sidebar of Running Deliver: one page, an entry per section of it
const adminItems = [...fs.readFileSync(path.join(srcDir, 'admin.md'), 'utf8').matchAll(/^## (.+)$/gm)]
	.map(([, text]) => ({ text, link: '/admin#' + slugify(text) }))

const guide = [
	{ text: 'Getting started', link: '/guide/' },
	{ text: 'Reviewing & exporting', link: '/guide/reviewing' },
	{ text: 'Deliver and Files', link: '/guide/files' },
	{ text: 'Review Links', link: '/guide/review-links' },
	{ text: 'Reviewing audio', link: '/guide/audio' },
	{ text: 'Comparing Versions', link: '/guide/compare' },
	{ text: 'Guides', link: '/guide/guides' },
	{ text: 'Internal Comments', link: '/guide/internal-comments' },
	{ text: 'Captions', link: '/guide/captions' },
	{ text: 'On a phone', link: '/guide/phone' },
	{ text: 'Deleting and archiving', link: '/guide/deleting' },
	{ text: 'FAQ', link: '/guide/faq' },
]

const reference = [
	{ text: 'API', link: '/api' },
	{ text: 'Glossary', link: '/reference/glossary' },
	{ text: 'Changelog', link: '/reference/changelog' },
	{ text: 'Development', link: '/development' },
	{ text: 'Security', link: '/reference/security' },
]

const versionMenu = (changelog: string) => ({
	text: version,
	items: [
		{ text: changelog, link: '/reference/changelog' },
		{ text: 'GitHub Releases', link: repo + '/releases' },
		{ text: 'Nextcloud App Store', link: 'https://apps.nextcloud.com/apps/deliver' },
	],
})

const englishOnly = (text: string) => text + ' <span class="en-only">nur auf Englisch</span>'

export default defineConfig({
	title: 'Deliver',
	description: 'Frame-accurate video and audio review inside Nextcloud',
	base: '/nextcloud-deliver/',
	cleanUrls: true,
	lastUpdated: true,
	srcExclude: offSite.map((p) => (p.endsWith('/') ? p + '**' : p)),
	head: [['link', { rel: 'icon', type: 'image/svg+xml', href: '/nextcloud-deliver/logo.svg' }]],

	markdown: {
		config(md) {
			md.use(repoLinks, { srcDir, repoRoot, repo, offSite })
			md.use(figures)
		},
	},

	// A page that only includes a file from the top of the repository is edited
	// there, and was last updated when that file was
	transformPageData(pageData) {
		const source = fs.readFileSync(path.join(srcDir, pageData.filePath), 'utf8')
		const included = includedFiles(source)
			.map((file) => path.resolve(path.dirname(path.join(srcDir, pageData.filePath)), file))
			.filter((file) => !file.startsWith(srcDir + path.sep))
		if (!included.length) return
		const times = included.map((file) => Number(execFileSync('git', ['log', '-1', '--format=%ct', '--', file], { cwd: repoRoot, encoding: 'utf8' }).trim()) * 1000)
		return {
			lastUpdated: Math.max(pageData.lastUpdated ?? 0, ...times),
			frontmatter: { ...pageData.frontmatter, editSource: path.relative(repoRoot, included[0]) },
		}
	},

	themeConfig: {
		logo: '/logo.svg',
		// A page in one language mostly has no counterpart in the other: the language menu leads to its home
		i18nRouting: false,
		search: {
			provider: 'local',
			options: {
				locales: {
					de: {
						translations: {
							button: { buttonText: 'Suchen', buttonAriaLabel: 'Suchen' },
							modal: {
								displayDetails: 'Details zeigen',
								resetButtonTitle: 'Suche löschen',
								backButtonTitle: 'Suche schließen',
								noResultsText: 'Keine Ergebnisse für',
								footer: { selectText: 'auswählen', navigateText: 'wechseln', closeText: 'schließen' },
							},
						},
					},
				},
			},
		},
		socialLinks: [{ icon: 'github', link: repo }],
		editLink: {
			// Serialised into the client: no references outside the function
			pattern: ({ filePath, frontmatter }) => 'https://github.com/joshuabke/nextcloud-deliver/edit/main/' + (frontmatter.editSource ?? 'docs/' + filePath),
			text: 'Edit this page on GitHub',
		},
		outline: { level: [2, 3], label: 'On this page' },
		lastUpdated: { text: 'Last updated', formatOptions: { dateStyle: 'medium' } },
		nav: [
			{ text: 'Guide', link: '/guide/', activeMatch: '^/guide/' },
			{ text: 'Admin', link: '/admin', activeMatch: '^/admin' },
			{ text: 'API', link: '/api', activeMatch: '^/api' },
			versionMenu('Changelog'),
		],
		sidebar: {
			'/de/': [
				{ text: 'Einführung', link: '/de/' },
				{ text: 'Deliver verwenden', items: [{ text: 'Erste Schritte', link: '/de/guide/' }] },
				{ text: englishOnly('Handbuch'), items: guide.slice(1) },
				{ text: englishOnly('Deliver betreiben'), items: adminItems },
				{ text: englishOnly('Referenz'), items: reference },
			],
			'/': [
				{ text: 'Introduction', link: '/' },
				{ text: 'Using Deliver', items: guide },
				{ text: 'Running Deliver', items: adminItems },
				{ text: 'Reference', items: reference },
			],
		} satisfies DefaultTheme.Sidebar,
	},

	locales: {
		root: { label: 'English', lang: 'en' },
		de: {
			label: 'Deutsch',
			lang: 'de',
			link: '/de/',
			description: 'Frame-genaues Review von Video und Audio in Nextcloud',
			themeConfig: {
				nav: [
					{ text: 'Handbuch', link: '/de/guide/', activeMatch: '^/de/guide/' },
					{ text: 'Admin', link: '/admin' },
					{ text: 'API', link: '/api' },
					versionMenu('Changelog'),
				],
				editLink: {
					pattern: ({ filePath, frontmatter }) => 'https://github.com/joshuabke/nextcloud-deliver/edit/main/' + (frontmatter.editSource ?? 'docs/' + filePath),
					text: 'Diese Seite auf GitHub bearbeiten',
				},
				outline: { level: [2, 3], label: 'Auf dieser Seite' },
				lastUpdated: { text: 'Zuletzt aktualisiert', formatOptions: { dateStyle: 'medium' } },
				docFooter: { prev: 'Vorherige Seite', next: 'Nächste Seite' },
				darkModeSwitchLabel: 'Darstellung',
				lightModeSwitchTitle: 'Zu hell wechseln',
				darkModeSwitchTitle: 'Zu dunkel wechseln',
				sidebarMenuLabel: 'Menü',
				returnToTopLabel: 'Nach oben',
				langMenuLabel: 'Sprache',
				notFound: {
					title: 'Seite nicht gefunden',
					quote: 'Diese Seite gibt es nicht.',
					linkText: 'Zur Startseite',
					linkLabel: 'Zur Startseite',
				},
			},
		},
	},
})

// The anchors VitePress gives headings
function slugify(text: string): string {
	return text.normalize('NFKD').replace(/[̀-ͯ]/g, '')
		.replace(/[\s~\x60!@#$%^&*()\-_+=[\]{}|\\;:"'“”‘’<>,.?/]+/g, '-')
		.replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '')
		.replace(/^(\d)/, '_$1').toLowerCase()
}
