import fs from 'node:fs'
import path from 'node:path'
import type MarkdownIt from 'markdown-it'
import type Token from 'markdown-it/lib/token.mjs'

interface RepoLinkOptions {
	srcDir: string
	repoRoot: string
	repo: string
	offSite: string[]
}

/**
 * Links and images in the Markdown are relative to the file they are written
 * in, so that they work on GitHub. A page that includes a file from the top of
 * the repository takes that file's links along, and a link may point outside
 * docs/. This resolves each link from the file it was written in: within the
 * site it stays relative to the page, to a file a page includes it leads to that
 * page, and to anything else it leads to GitHub.
 */
export function repoLinks(md: MarkdownIt, { srcDir, repoRoot, repo, offSite }: RepoLinkOptions) {
	// Which page includes which file, and the file from the top of the repository a page includes
	const includedBy = new Map<string, string>()
	const includes = new Map<string, string>()
	for (const page of pages(srcDir)) {
		const source = fs.readFileSync(page, 'utf8')
		for (const file of includedFiles(source)) {
			const included = path.resolve(path.dirname(page), file)
			includedBy.set(included, page)
			if (!included.startsWith(srcDir + path.sep)) includes.set(page, included)
		}
	}
	const isOffSite = (file: string) => {
		const rel = path.relative(srcDir, file) + (fs.existsSync(file) && fs.statSync(file).isDirectory() ? '/' : '')
		return offSite.some((p) => rel.startsWith(p))
	}

	md.core.ruler.push('deliver_repo_links', (state) => {
		// Titles are parsed on their own, without a page
		if (!state.env?.path) return
		// A directive left in place names a file that does not exist
		const missing = state.src.match(/<!--\s*@include:\s*(\S+?)\s*-->/)
		if (missing) throw new Error('Cannot include ' + missing[1] + ' in ' + state.env.relativePath)

		const pageDir = path.dirname(path.resolve(state.env.realPath ?? state.env.path))
		const included = includes.get(path.resolve(state.env.realPath ?? state.env.path))
		const baseDir = included ? path.dirname(included) : pageDir

		const rewrite = (url: string) => {
			if (/^([a-z][a-z\d+.-]*:|#|\/)/i.test(url)) return url
			const [file, hash] = url.split(/(?=#)/)
			const target = path.resolve(baseDir, decodeURI(file))
			// GitHub would answer a link to a missing file with a 404, and the site's own check sees only pages
			if (!fs.existsSync(target) && !fs.existsSync(target + '.md')) {
				throw new Error('Link to a missing file in ' + state.env.relativePath + ': ' + url)
			}
			const page = includedBy.get(target)
			if (page) return relative(pageDir, page) + (hash ?? '')
			if (target.startsWith(srcDir + path.sep) && !isOffSite(target)) {
				return baseDir === pageDir ? url : relative(pageDir, target) + (hash ?? '')
			}
			const kind = fs.existsSync(target) && fs.statSync(target).isDirectory() ? 'tree' : 'blob'
			return repo + '/' + kind + '/main/' + path.relative(repoRoot, target).split(path.sep).join('/') + (hash ?? '')
		}

		const visit = (tokens: Token[]) => {
			for (const token of tokens) {
				if (token.type === 'link_open') token.attrSet('href', rewrite(token.attrGet('href')!))
				if (token.type === 'image') token.attrSet('src', rewrite(token.attrGet('src')!))
				if (token.children) visit(token.children)
			}
		}
		visit(state.tokens)

		// VitePress's titles of GitHub alerts are one set for every language
		if (state.env.relativePath?.startsWith('de/')) {
			for (const token of state.tokens) {
				if (token.type === 'github_alert_open' && token.meta.title === token.meta.type.toUpperCase()) {
					token.meta.title = germanAlerts[token.meta.type] ?? token.meta.title
				}
			}
		}
	})
}

/**
 * An image alone in its paragraph, with a title, is a figure and the title its
 * caption: ![alt](picture.png "Caption"). GitHub shows the title on hover.
 */
export function figures(md: MarkdownIt) {
	md.core.ruler.push('deliver_figures', (state) => {
		const tokens = state.tokens
		for (let i = 0; i + 2 < tokens.length; i++) {
			const [open, inline, close] = [tokens[i], tokens[i + 1], tokens[i + 2]]
			if (open.type !== 'paragraph_open' || inline.type !== 'inline' || close.type !== 'paragraph_close') continue
			const children = inline.children ?? []
			if (children.length !== 1 || children[0].type !== 'image') continue
			const caption = children[0].attrGet('title')
			if (!caption) continue
			children[0].attrs = children[0].attrs!.filter(([name]) => name !== 'title')
			open.tag = close.tag = 'figure'
			open.attrSet('class', 'figure')
			const html = new state.Token('html_inline', '', 0)
			html.content = '<figcaption>' + md.utils.escapeHtml(caption) + '</figcaption>'
			children.push(html)
		}
	})
}

/** The files a page includes, as written, without a region or a range of lines */
export function includedFiles(source: string): string[] {
	return [...source.matchAll(/<!--\s*@include:\s*(.*?)\s*-->/g)]
		.map(([, file]) => file.replace(/(#[\w-]+)?(\{\d*,\d*\})?$/, ''))
}

const germanAlerts: Record<string, string> = {
	note: 'Hinweis',
	tip: 'Tipp',
	important: 'Wichtig',
	warning: 'Warnung',
	caution: 'Vorsicht',
}

function relative(fromDir: string, file: string): string {
	const rel = path.relative(fromDir, file).split(path.sep).join('/')
	return rel.startsWith('.') ? rel : './' + rel
}

function * pages(dir: string): Generator<string> {
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
		const file = path.join(dir, entry.name)
		if (entry.isDirectory()) yield * pages(file)
		else if (entry.name.endsWith('.md')) yield file
	}
}
