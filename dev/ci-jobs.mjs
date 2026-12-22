#!/usr/bin/env node
// Which CI jobs a change needs. `node dev/ci-jobs.mjs <base> [head]` prints
// frontend=, php=, integration=, browser= and upgrade= lines for $GITHUB_OUTPUT.
// frontend and php take a minute and read across the tree (Vitest checks the
// strings in lib/, Unit tests read src/), so any change beyond text runs both;
// the rules choose only the instance jobs. Without a base (a push on main)
// everything runs, and so does a change to a file no rule knows, until it gets one.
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
const ALL = ['frontend', 'php', 'integration', 'browser', 'upgrade']
const INSTANCE = ['integration', 'browser']
const jobs = new Set()

// The text the store shows, which no test reads; php checks it against the App Store schema
const storeText = /<(description|summary|screenshot)\b[^>]*>[\s\S]*?<\/\1>/g
const infoXml = () => {
	const [before, after] = [show(base, 'appinfo/info.xml'), show(head, 'appinfo/info.xml')]
	const textOnly = before !== null && after !== null
		&& before.replace(storeText, '') === after.replace(storeText, '')
	return textOnly ? [] : INSTANCE
}

// The server translates with the .json files, but only the strings lib/ and templates/ ask for
const translations = (path) => {
	let before, after
	try {
		const read = (rev) => JSON.parse(show(rev, path) ?? '{"translations":{}}');
		[before, after] = [read(base), read(head)]
	} catch {
		return INSTANCE
	}
	if (before.pluralForm !== after.pluralForm) {
		return INSTANCE
	}
	[before, after] = [before.translations ?? {}, after.translations ?? {}]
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
	return onServer ? INSTANCE : ['browser']
}

// The first rule that matches a path decides which instance jobs it needs;
// null marks text, which needs no job at all, and a path no rule matches runs everything
const rules = [
	[/^(.*\.md|docs\/.*|LICENSE|\.gitignore|cliff\.toml|\.github\/ISSUE_TEMPLATE\/.*|\.github\/workflows\/(pr-title|release|docs)\.yml|dev\/(release\.sh|screenshots\.mjs|e2e\.sh))$/, null],
	[/^(\.github\/workflows\/ci\.yml|dev\/ci-jobs\.mjs)$|^lib\/Migration\//, [...INSTANCE, 'upgrade']],
	[/^dev\/upgrade-test\.(sh|php)$/, ['upgrade']],
	[/^appinfo\/info\.xml$/, infoXml],
	[/^l10n\/[^/]+\.json$/, translations],
	// The server loads the app icons (Notifier, AdminSection)
	[/^(lib|templates|appinfo|img)\//, INSTANCE],
	[/^(src|l10n|tests\/e2e)\//, ['browser']],
	[/^(package(-lock)?\.json|vite\.config\.js|playwright\.config\.js)$/, ['browser']],
	[/^(eslint\.config\.js|vitest\.config\.js|dev\/l10n\.mjs|psalm\.xml|\.php-cs-fixer\.dist\.php|dev\/(validate-info\.php|info\.xsd))$|^tests\/(Unit|stubs)\//, []],
	[/^(composer\.(json|lock)|phpunit\.xml|dev\/shard\.php)$|^tests\/Integration\//, ['integration']],
	[/^(docker-compose\.yml|\.github\/compose\.ci\.yml|Makefile|deploy\/.*|dev\/opcache\.ini)$/, INSTANCE],
]

if (!base) {
	ALL.forEach((job) => jobs.add(job))
} else {
	const paths = git('diff', '--name-only', '--no-renames', base, head).split('\n').filter(Boolean)
	for (const path of paths) {
		const rule = rules.find(([pattern]) => pattern.test(path))
		if (rule?.[1] === null) {
			continue
		}
		const needs = rule === undefined ? ALL : typeof rule[1] === 'function' ? rule[1](path) : rule[1]
		;['frontend', 'php', ...needs].forEach((job) => jobs.add(job))
	}
}
for (const job of ALL) {
	console.log(`${job}=${jobs.has(job)}`)
}
