#!/usr/bin/env node
// Which CI jobs a change needs. `node dev/ci-jobs.mjs <base> [head]` prints
// frontend=, php=, integration= and browser= lines for $GITHUB_OUTPUT.
// Without a base (a push on main) everything runs, and so does a change to a
// file no rule below knows, until it gets one.
import { execFileSync } from 'node:child_process'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 << 20 })
const show = (rev, path) => {
	try {
		return git('show', `${rev}:${path}`)
	} catch {
		return null
	}
}

const [base, head = 'HEAD'] = process.argv.slice(2)
const ALL = ['frontend', 'php', 'integration', 'browser']
const jobs = new Set()

// The text the store shows, which no test reads; php checks info.xml against the App Store schema
const storeText = /<(description|summary|screenshot)\b[^>]*>[\s\S]*?<\/\1>/g
const infoXml = () => {
	const [before, after] = [show(base, 'appinfo/info.xml'), show(head, 'appinfo/info.xml')]
	const textOnly = before !== null && after !== null
		&& before.replace(storeText, '') === after.replace(storeText, '')
	return textOnly ? ['php'] : ['php', 'integration', 'browser']
}

// The server translates with the .json files, but only the strings lib/ and templates/ ask for
const translations = (path) => {
	const read = (rev) => JSON.parse(show(rev, path) ?? '{"translations":{}}').translations
	const [before, after] = [read(base), read(head)]
	const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])]
		.filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
	// Asked for as a quoted literal, a plural ("_%n file_::_%n files_") by its singular
	const asked = changed.map((key) => key.match(/^_(.*)_::_.*_$/s)?.[1] ?? key)
		.flatMap((s) => [`'${s.replaceAll("'", "\\'")}'`, `"${s.replaceAll('"', '\\"')}"`])
	let onServer = false
	if (asked.length > 0) {
		try {
			git('grep', '-q', '-F', ...asked.flatMap((s) => ['-e', s]), head, '--', 'lib', 'templates')
			onServer = true
		} catch {
			// git grep exits 1 when nothing matches
		}
	}
	return onServer ? ['frontend', 'integration', 'browser'] : ['frontend', 'browser']
}

// The first rule that matches a path decides; a path no rule matches runs everything
const rules = [
	[/^(.*\.md|docs\/.*|LICENSE|\.gitignore|cliff\.toml|\.github\/ISSUE_TEMPLATE\/.*|\.github\/workflows\/(pr-title|release)\.yml|dev\/(release\.sh|screenshots\.mjs|e2e\.sh))$/, []],
	[/^(\.github\/workflows\/ci\.yml|dev\/ci-jobs\.mjs)$/, ALL],
	[/^appinfo\/info\.xml$/, infoXml],
	[/^l10n\/[^/]+\.json$/, translations],
	[/^(src|l10n|img|tests\/e2e)\//, ['frontend', 'browser']],
	[/^(package(-lock)?\.json|vite\.config\.js|eslint\.config\.js)$/, ['frontend', 'browser']],
	[/^(vitest\.config\.js|dev\/l10n\.mjs)$/, ['frontend']],
	[/^playwright\.config\.js$/, ['browser']],
	[/^(lib|templates|appinfo)\//, ['php', 'integration', 'browser']],
	[/^(composer\.(json|lock)|phpunit\.xml)$/, ['php', 'integration']],
	[/^(psalm\.xml|\.php-cs-fixer\.dist\.php|dev\/(validate-info\.php|info\.xsd))$|^tests\/(Unit|stubs)\//, ['php']],
	[/^(tests\/Integration\/|dev\/shard\.php$)/, ['integration']],
	[/^(docker-compose\.yml|\.github\/compose\.ci\.yml|Makefile|deploy\/.*|dev\/opcache\.ini)$/, ['integration', 'browser']],
]

if (!base) {
	ALL.forEach((job) => jobs.add(job))
} else {
	const paths = git('diff', '--name-only', '--no-renames', base, head).split('\n').filter(Boolean)
	for (const path of paths) {
		const rule = rules.find(([pattern]) => pattern.test(path))
		const needs = rule === undefined ? ALL : typeof rule[1] === 'function' ? rule[1](path) : rule[1]
		needs.forEach((job) => jobs.add(job))
	}
}
for (const job of ALL) {
	console.log(`${job}=${jobs.has(job)}`)
}
