// Keeps the shipped translations complete. The English source strings are
// read from every t()/n() call in src/ and lib/; each l10n/<lang>.json must
// translate all of them. `node dev/l10n.mjs` checks and fails on gaps, on
// a JSON out of key order and on a l10n/<lang>.js that differs from its JSON;
// `node dev/l10n.mjs write` sorts the JSON by key and regenerates the .js
// from it. The JSON is the file to edit. Sorted, the keys of parallel branches
// land in different places, so their translations rarely conflict.
/* eslint-disable no-console -- a command line tool reports on the console */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'

const LANGUAGES = ['de', 'de_DE']
const root = join(import.meta.dirname, '..')

/**
 * @param {string} dir - where to look
 * @param {string[]} endings - file name endings to take
 * @return {string[]} every file below the folder with one of the endings, specs left out
 */
function files(dir, endings) {
	return readdirSync(dir, { recursive: true })
		.filter((name) => endings.some((ending) => name.endsWith(ending)) && !name.includes('.spec.'))
		.map((name) => join(dir, name))
}

/** A quoted string literal, single or double, with its escapes undone */
const LITERAL = String.raw`('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")`
const unquote = (literal) => literal.slice(1, -1).replace(/\\(.)/g, '$1')

/** @return {Set<string>} the source strings, plurals as Nextcloud keys them */
function sourceStrings() {
	const found = new Set()
	for (const path of files(join(root, 'src'), ['.js', '.vue'])) {
		const code = readFileSync(path, 'utf8')
		for (const match of code.matchAll(new RegExp(String.raw`\bt\(\s*'deliver',\s*` + LITERAL, 'g'))) {
			found.add(unquote(match[1]))
		}
		for (const match of code.matchAll(new RegExp(String.raw`\bn\(\s*'deliver',\s*` + LITERAL + String.raw`,\s*` + LITERAL, 'g'))) {
			found.add(`_${unquote(match[1])}_::_${unquote(match[2])}_`)
		}
	}
	for (const path of files(join(root, 'lib'), ['.php'])) {
		const code = readFileSync(path, 'utf8')
		for (const match of code.matchAll(new RegExp(String.raw`->t\(\s*` + LITERAL, 'g'))) {
			found.add(unquote(match[1]))
		}
		for (const match of code.matchAll(new RegExp(String.raw`->n\(\s*` + LITERAL + String.raw`,\s*` + LITERAL, 'g'))) {
			found.add(`_${unquote(match[1])}_::_${unquote(match[2])}_`)
		}
	}
	return found
}

/**
 * @param {object} translations - source string to translation
 * @return {object} the same, keys in code unit order, which no locale changes
 */
const sorted = (translations) => Object.fromEntries(Object.keys(translations).sort().map((key) => [key, translations[key]]))

/**
 * @param {object} file - the parsed l10n/<lang>.json
 * @return {string} the l10n/<lang>.js Nextcloud loads
 */
const script = (file) => `OC.L10N.register(\n\t"deliver",\n\t${JSON.stringify(file.translations, null, '\t').replace(/\n/g, '\n\t')},\n\t${JSON.stringify(file.pluralForm)}\n);\n`

const sources = sourceStrings()
let failed = false
for (const language of LANGUAGES) {
	const file = JSON.parse(readFileSync(join(root, 'l10n', language + '.json'), 'utf8'))
	const translations = file.translations
	const missing = [...sources].filter((key) => !(key in translations))
	const stale = Object.keys(translations).filter((key) => !sources.has(key))
	for (const key of missing) {
		console.error(`${language}: missing "${key}"`)
	}
	for (const key of stale) {
		console.error(`${language}: no longer in the source "${key}"`)
	}
	failed ||= missing.length > 0 || stale.length > 0
	if (process.argv[2] === 'write') {
		const tidy = { ...file, translations: sorted(translations) }
		writeFileSync(join(root, 'l10n', language + '.json'), JSON.stringify(tidy, null, '\t') + '\n')
		writeFileSync(join(root, 'l10n', language + '.js'), script(tidy))
	} else {
		const keys = Object.keys(translations)
		const unsorted = keys.findIndex((key, i) => i > 0 && keys[i - 1] > key)
		if (unsorted > 0) {
			console.error(`${language}: l10n/${language}.json is not sorted by key ("${keys[unsorted]}" comes after "${keys[unsorted - 1]}"), run \`npm run l10n\``)
			failed = true
		} else if (readFileSync(join(root, 'l10n', language + '.js'), 'utf8') !== script(file)) {
			console.error(`${language}: l10n/${language}.js is not written from l10n/${language}.json, run \`npm run l10n\``)
			failed = true
		}
	}
}
console.log(`${sources.size} source strings, ${LANGUAGES.join(' and ')} ${failed ? 'incomplete' : 'complete'}`)
process.exit(failed ? 1 : 0)
