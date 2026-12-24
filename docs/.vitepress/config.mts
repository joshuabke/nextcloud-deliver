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

// Read a Markdown file, expanding <!--@include: path{start,end}--> directives accurately
function readMarkdown(relToSrc: string): string {
	const full = path.join(srcDir, relToSrc)
	const raw = fs.readFileSync(full, 'utf8')
	return raw.replace(/<!--\s*@include:\s*([^\s{#]+)(?:\{(\d*),(\d*)\})?\s*-->/g, (_, file, start, end) => {
		const target = path.resolve(path.dirname(full), file)
		const lines = fs.readFileSync(target, 'utf8').split(/\r?\n/)
		const from = start ? Math.max(0, Number(start) - 1) : 0
		const to = end ? Number(end) : lines.length
		return lines.slice(from, to).join('\n')
	})
}

// Extract ## headings from a page as sidebar sub-chapters
function sectionsOf(relToSrc: string, pageLink: string, level: 2 | 3 = 2): DefaultTheme.SidebarItem[] {
	const re = level === 2 ? /^## (.+)$/gm : /^### (.+)$/gm
	return [...readMarkdown(relToSrc).matchAll(re)]
		.map(([, text]) => ({ text, link: pageLink + '#' + slugify(text) }))
}

// Build a collapsible sidebar page item with its ## headings as sub-chapters
function pageItem(text: string, link: string, relToSrc: string): DefaultTheme.SidebarItem {
	const items = sectionsOf(relToSrc, link)
	return items.length ? { text, link, collapsed: true, items } : { text, link }
}

// The sidebar of Running Deliver: one page, with each ## section and collapsible ### sub-chapters where present
function adminSidebar(): DefaultTheme.SidebarItem[] {
	const lines = readMarkdown('admin.md').split(/\r?\n/)
	const items: DefaultTheme.SidebarItem[] = []
	for (const line of lines) {
		const h2 = line.match(/^## (.+)$/)
		if (h2) {
			items.push({ text: h2[1], link: '/admin#' + slugify(h2[1]) })
			continue
		}
		const h3 = line.match(/^### (.+)$/)
		if (h3 && items.length) {
			const parent = items[items.length - 1]
			parent.collapsed = true
			parent.items ??= []
			parent.items.push({ text: h3[1], link: '/admin#' + slugify(h3[1]) })
		}
	}
	return items
}

// Glossary has ## Language (containing ### groups) and ## German: expose the meaningful sections directly
function glossaryItem(): DefaultTheme.SidebarItem {
	const text = readMarkdown('reference/glossary.md')
	const items = [...text.matchAll(/^(?:### (.+)|## (German))$/gm)]
		.map((m) => {
			const heading = m[1] ?? m[2]
			return { text: heading, link: '/reference/glossary#' + slugify(heading) }
		})
	return { text: 'Glossary', link: '/reference/glossary', collapsed: true, items }
}

const adminItems = adminSidebar()

// The guide in four groups, as help.frame.io does it; each page keeps its URL
const page = (text: string, slug: string) => pageItem(text, '/guide/' + slug, 'guide/' + (slug || 'index') + '.md')
const guidePages = {
	start: [page('Getting started', ''), page('FAQ', 'faq')],
	review: [
		page('Reviewing & exporting', 'reviewing'),
		page('Reviewing audio', 'audio'),
		page('Versions', 'versions'),
		page('Comparing Versions', 'compare'),
		page('Aspect ratio Guides', 'guides'),
		page('Captions', 'captions'),
		page('Notifications & Unseen', 'notifications'),
		page('On a phone', 'phone'),
	],
	sharing: [
		page('Review Links', 'review-links'),
		page('For Reviewers', 'for-reviewers'),
		page('Internal Comments', 'internal-comments'),
		page('Permissions & team access', 'permissions'),
	],
	files: [page('Deliver and Files', 'files'), page('Deleting and archiving', 'deleting')],
}

const reference: DefaultTheme.SidebarItem[] = [
	{ text: 'API', link: '/api' },
	glossaryItem(),
	{ text: 'Changelog', link: '/reference/changelog' },
	pageItem('Development', '/development', 'development.md'),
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
		// Chapters live as collapsible sub-items in the left sidebar instead of a second right-hand outline
		aside: false,
		outline: false,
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
		lastUpdated: { text: 'Last updated', formatOptions: { dateStyle: 'medium' } },
		nav: [
			{ text: 'Guide', link: '/guide/', activeMatch: '^/guide/' },
			{ text: 'Admin', link: '/admin', activeMatch: '^/admin' },
			{ text: 'API', link: '/api', activeMatch: '^/api' },
			versionMenu('Changelog'),
		],
		sidebar: {
			'/de/': [
				pageItem('Einführung', '/de/', 'de/index.md'),
				{
					text: 'Einstieg',
					items: [
						pageItem('Erste Schritte', '/de/guide/', 'de/guide/index.md'),
						pageItem('Für Reviewer', '/de/guide/for-reviewers', 'de/guide/for-reviewers.md'),
						{ ...guidePages.start[1], text: englishOnly('FAQ') },
					],
				},
				{ text: englishOnly('Review'), items: guidePages.review },
				{ text: englishOnly('Teilen & Team'), items: guidePages.sharing.filter((item) => item.link !== '/guide/for-reviewers') },
				{ text: englishOnly('Dateien & Projekte'), items: guidePages.files },
				{ text: englishOnly('Deliver betreiben'), items: adminItems },
				{ text: englishOnly('Referenz'), items: reference },
			],
			'/': [
				pageItem('Introduction', '/', 'index.md'),
				{ text: 'Start', items: guidePages.start },
				{ text: 'Review', items: guidePages.review },
				{ text: 'Sharing & team', items: guidePages.sharing },
				{ text: 'Files & projects', items: guidePages.files },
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
	return text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
		.replace(/[\s~\x60!@#$%^&*()\-_+=[\]{}|\\;:"'“”‘’<>,.?/]+/g, '-')
		.replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '')
		.replace(/^(\d)/, '_$1').toLowerCase()
}
