import { chromium, expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { CONCERT, PIECE } from './fixtures.js'

// Excerpts (ADR 0026, stories 209 to 212): a piece cut from a concert shows the concert's Comments
// where it lies in it, and the concert the piece's, to Members; a Review Link shows each its own.
// Self-contained, with the test user as review.spec.js makes it

const URL = process.env.DELIVER_TEST_URL ?? 'http://localhost:8080'
const ADMIN = process.env.DELIVER_TEST_USER ?? 'admin'
const ADMIN_PASSWORD = process.env.DELIVER_TEST_PASSWORD ?? 'adminadmin123'
const USER = 'deliver-e2e'
/** The same per run as in review.spec.js, drawn in globalSetup (#337) */
const PASSWORD = 'deliver-e2e-' + (process.env.DELIVER_E2E_PASSWORD ?? randomBytes(12).toString('hex'))
const CDP = process.env.DELIVER_CDP ?? 'http://127.0.0.1:9222'
const BROWSER_URL = process.env.DELIVER_BROWSER_URL ?? URL
const auth = { username: USER, password: PASSWORD, send: 'always' }
const ocsHeaders = { 'OCS-APIREQUEST': 'true', Accept: 'application/json' }
const ocs = '/ocs/v2.php/apps/deliver/api/v1'

const shown = (on) => on.locator('.deliver-comments__list > .deliver-comment').evaluateAll((all) => all.map((each) => each.querySelector('.deliver-comment__body')?.innerText.trim()))
const comment = (on, text) => on.locator('.deliver-comments__list > .deliver-comment').filter({ has: on.locator('.deliver-comment__body', { hasText: text }) })

test.describe('Excerpts', () => {
	test.describe.configure({ mode: 'default' })

	test('a Member links a piece to its concert, each shows the other\'s Comments at their place, resolved on one stays open on the other, and a Review Link shows its own alone (ADR 0026)', async ({ playwright }) => {
		test.setTimeout(180000)
		await testUser(playwright)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const name = 'deliver-e2e-excerpt-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${name}`
		await api.fetch(dav, { method: 'MKCOL' })
		for (const [file, path] of [['concert.wav', CONCERT], ['piece.wav', PIECE]]) {
			expect((await api.fetch(`${dav}/${file}`, { method: 'PUT', data: readFileSync(path) })).status()).toBe(201)
		}
		const { id } = (await (await api.post(`${ocs}/projects?format=json`, { data: { folderId: await fileId(api, dav) } })).json()).ocs.data
		execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', 'deliver:worker', '--once'], { stdio: 'inherit' })
		const browser = await chromium.connectOverCDP(CDP)
		const contexts = []
		try {
			const assets = (await (await api.get(`${ocs}/projects/${id}?format=json`)).json()).ocs.data.assets
			const versionOf = (asset) => assets.find((each) => each.name === asset).versions[0].id
			const [concert, piece] = [versionOf('concert'), versionOf('piece')]
			const post = async (version, data) => (await (await api.post(`${ocs}/versions/${version}/comments?format=json`, { data })).json()).ocs.data
			// 103.5 s of the session: the piece's Frame 500, as audio counts in milliseconds
			await post(concert, { inFrame: 3500, body: 'the second note is late' })
			await post(concert, { inFrame: 1000, body: 'nice applause' })
			await post(piece, { inFrame: 1000, body: 'the hall hum is back' })

			const member = await browser.newContext({ baseURL: BROWSER_URL })
			contexts.push(member)
			const page = await member.newPage()
			await login(page)
			await page.goto(`/apps/deliver/versions/${piece}`)
			await expect.poll(() => shown(page)).toEqual(['the hall hum is back'])

			// The menu beside the Version picker makes it an Excerpt of the concert's newest Version
			await page.getByRole('button', { name: 'Source and Excerpts' }).click()
			await page.getByRole('menuitem', { name: 'Excerpt of another Asset…' }).click()
			const dialog = page.getByRole('dialog', { name: 'Excerpt of another Asset' })
			await dialog.locator('.v-select').nth(1).click()
			await page.getByRole('option', { name: 'concert' }).click()
			await dialog.getByRole('button', { name: 'Take as Source' }).click()
			await expect(dialog).toHaveCount(0)
			await expect.poll(() => shown(page)).toEqual(['the second note is late', 'the hall hum is back'])
			const late = comment(page, 'the second note is late')
			await expect(late.locator('.deliver-comment__from')).toHaveText('From concert v1')
			// The piece starts at 103 s of the session
			await expect(late.locator('.deliver-comment__anchor')).toContainText('1:43.500')
			await expect(late.locator('.deliver-comment__number')).toHaveCount(0)
			await page.getByRole('button', { name: 'Source and Excerpts' }).click()
			await expect(page.getByRole('menuitem', { name: 'Excerpt of concert v1' })).toBeVisible()
			await page.keyboard.press('Escape')

			// Resolved on the piece, a green check here
			await late.getByRole('button', { name: 'Mark as resolved' }).click()
			await expect(late.getByRole('button', { name: 'Mark as unresolved' })).toBeVisible()
			// A Reply goes into the concert's thread
			await late.getByRole('button', { name: 'Reply' }).click()
			await late.locator('textarea').fill('cut at the breath')
			await late.locator('.deliver-comment__reply-form').getByRole('button', { name: 'Reply' }).click()
			await expect(late.locator('.deliver-comment--reply')).toContainText('cut at the breath')

			// The concert shows the piece's Comment at 104 s, and its own still open, resolved in the piece
			await page.goto(`/apps/deliver/versions/${concert}`)
			await expect.poll(() => shown(page)).toEqual(['nice applause', 'the second note is late', 'the hall hum is back'])
			const onConcert = comment(page, 'the second note is late')
			await expect(onConcert.getByRole('button', { name: 'Mark as resolved' })).toBeVisible()
			await expect(onConcert.locator('.deliver-comment__resolved-in')).toHaveText('Resolved in piece v1')
			// Its check in the green of a resolved Comment's, not the tint behind a success note
			await expect(onConcert.locator('.deliver-comment__resolved-in .icon-vue')).toHaveCSS('color', 'rgb(95, 208, 104)')
			await expect(onConcert.locator('.deliver-comment--reply')).toContainText('cut at the breath')
			const hum = comment(page, 'the hall hum is back')
			await expect(hum.locator('.deliver-comment__anchor')).toContainText('1:44.000')
			// Its hint opens it at its own Version
			await hum.locator('.deliver-comment__from').click()
			await expect(page).toHaveURL(new RegExp(`/versions/${piece}`))
			await expect(page.locator('.deliver-comment--selected')).toContainText('the hall hum is back')

			// On a phone the menu lists the Source and the way to remove it, held upright; sideways the bar keeps its room, however many Excerpts there are
			const phone = await browser.newContext({ baseURL: BROWSER_URL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
			contexts.push(phone)
			const small = await phone.newPage()
			await login(small)
			await small.goto(`/apps/deliver/versions/${piece}`)
			await small.getByRole('button', { name: 'More', exact: true }).tap()
			for (const entry of ['Excerpt of concert v1', 'Change the Source…', 'Remove the Source']) {
				await expect(small.getByRole('menuitem', { name: entry })).toBeVisible()
			}
			await small.keyboard.press('Escape')
			await small.setViewportSize({ width: 844, height: 390 })
			const bar = small.locator('.deliver-layout--sideways .deliver-layout__bar')
			await expect(bar.getByRole('button', { name: 'Next Asset' })).toBeVisible()
			await expect(bar.getByRole('button', { name: /Excerpt|Source/ })).toHaveCount(0)

			// A Review Link on the piece shows its own Comment alone
			const link = (await (await api.post(`${ocs}/projects/${id}/links?format=json`)).json()).ocs.data
			const visitor = await browser.newContext({ baseURL: BROWSER_URL })
			contexts.push(visitor)
			const reviewer = await visitor.newPage()
			await reviewer.goto(`/apps/deliver/s/${link.token}/versions/${piece}`)
			await reviewer.locator('#deliver-reviewer-name').fill('Rita')
			await reviewer.getByRole('button', { name: 'Start reviewing' }).click()
			await expect.poll(() => shown(reviewer)).toEqual(['the hall hum is back'])

			// Removing the Source takes the concert's Comments off the piece again
			await page.getByRole('button', { name: 'Source and Excerpts' }).click()
			await page.getByRole('menuitem', { name: 'Remove the Source' }).click()
			await expect.poll(() => shown(page)).toEqual(['the hall hum is back'])
		} finally {
			await Promise.all(contexts.map((each) => each.close()))
			await browser.close()
			await api.delete(`${ocs}/projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})

	test('Comments of a Source linked, or moved by a new start, while the Review view is open come in by themselves, and Unseen badges stay (ADR 0026)', async ({ playwright }) => {
		test.setTimeout(180000)
		await testUser(playwright)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const name = 'deliver-e2e-excerpt-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${name}`
		await api.fetch(dav, { method: 'MKCOL' })
		for (const [file, path] of [['concert.wav', CONCERT], ['piece.wav', PIECE]]) {
			expect((await api.fetch(`${dav}/${file}`, { method: 'PUT', data: readFileSync(path) })).status()).toBe(201)
		}
		const { id } = (await (await api.post(`${ocs}/projects?format=json`, { data: { folderId: await fileId(api, dav) } })).json()).ocs.data
		const worker = () => execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', 'deliver:worker', '--once'], { stdio: 'inherit' })
		worker()
		const browser = await chromium.connectOverCDP(CDP)
		try {
			const { assets } = (await (await api.get(`${ocs}/projects/${id}?format=json`)).json()).ocs.data
			const versionOf = (asset) => assets.find((each) => each.name === asset).versions[0].id
			const [concert, piece] = [versionOf('concert'), versionOf('piece')]
			await api.post(`${ocs}/versions/${concert}/comments?format=json`, { data: { inFrame: 3500, body: 'the second note is late' } })
			// By someone else, so the Member has it Unseen
			const link = (await (await api.post(`${ocs}/projects/${id}/links?format=json`)).json()).ocs.data
			const reviewer = await playwright.request.newContext({ baseURL: URL, extraHTTPHeaders: { Accept: 'application/json' } })
			expect((await reviewer.post(`/apps/deliver/s/${link.token}/api/reviewer`, { data: { name: 'Rita' } })).ok()).toBe(true)
			expect((await reviewer.post(`/apps/deliver/s/${link.token}/api/versions/${piece}/comments`, { data: { inFrame: 1000, body: 'the hall hum is back' } })).ok()).toBe(true)
			await reviewer.dispose()

			const member = await browser.newContext({ baseURL: BROWSER_URL })
			const page = await member.newPage()
			await login(page)
			await page.goto(`/apps/deliver/versions/${piece}`)
			await expect.poll(() => shown(page)).toEqual(['the hall hum is back'])
			const [late, hum] = [comment(page, 'the second note is late'), comment(page, 'the hall hum is back')]
			await expect(hum.locator('.deliver-comment__new')).toBeVisible()
			await expect(hum.locator('.deliver-comment__anchor')).toContainText('1:44.000')

			// Linked elsewhere, as a delivering tool does it: the next poll brings what shows here now, and the menu names the Source
			expect((await api.put(`${ocs}/versions/${piece}/source?format=json`, { data: { versionId: concert } })).ok()).toBe(true)
			await expect(late.locator('.deliver-comment__from')).toHaveText('From concert v1', { timeout: 15000 })
			await expect(late.locator('.deliver-comment__anchor')).toContainText('1:43.500')
			await expect(hum.locator('.deliver-comment__new')).toBeVisible()
			await page.getByRole('button', { name: 'Source and Excerpts' }).click()
			await expect(page.getByRole('menuitem', { name: 'Excerpt of concert v1' })).toBeVisible()
			await page.keyboard.press('Escape')

			// Delivered again in place, cut from a second earlier (102 s): the piece's own Comment stays on its Frame, the concert's at its place in the session
			const again = readFileSync(PIECE)
			// The low half of bext's TimeReference, in samples
			again.writeUInt32LE(816000, again.indexOf('bext') + 8 + 338)
			expect((await api.fetch(`${dav}/.deliver-replace-1`, { method: 'PUT', data: again })).status()).toBe(201)
			const replaced = await api.post(`${ocs}/versions/${piece}/replace?format=json`, { data: { fileId: await fileId(api, `${dav}/.deliver-replace-1`), confirm: true } })
			expect(replaced.ok()).toBe(true)
			worker()
			await expect(hum.locator('.deliver-comment__anchor')).toContainText('1:43.000', { timeout: 15000 })
			await expect(late.locator('.deliver-comment__anchor')).toContainText('1:43.500')
			await expect(hum.locator('.deliver-comment__new')).toBeVisible()
			await member.close()
		} finally {
			await browser.close()
			await api.delete(`${ocs}/projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})

	test('each Comment is marked by the overwrite of its own file, and one\'s attachments count on the Version they are on (ADR 0018, 0026)', async ({ playwright }) => {
		test.setTimeout(180000)
		await testUser(playwright)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const name = 'deliver-e2e-excerpt-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${name}`
		await api.fetch(dav, { method: 'MKCOL' })
		for (const [file, path] of [['concert.wav', CONCERT], ['piece.wav', PIECE]]) {
			expect((await api.fetch(`${dav}/${file}`, { method: 'PUT', data: readFileSync(path) })).status()).toBe(201)
		}
		const { id } = (await (await api.post(`${ocs}/projects?format=json`, { data: { folderId: await fileId(api, dav) } })).json()).ocs.data
		const worker = () => execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', 'deliver:worker', '--once'], { stdio: 'inherit' })
		worker()
		const browser = await chromium.connectOverCDP(CDP)
		try {
			const { assets } = (await (await api.get(`${ocs}/projects/${id}?format=json`)).json()).ocs.data
			const versionOf = (asset) => assets.find((each) => each.name === asset).versions[0].id
			const [concert, piece] = [versionOf('concert'), versionOf('piece')]
			const post = async (version, data) => (await (await api.post(`${ocs}/versions/${version}/comments?format=json`, { data })).json()).ocs.data
			const note = await post(concert, { inFrame: 3500, body: 'the second note is late' })
			await post(piece, { inFrame: 1000, body: 'the hall hum is back' })
			expect((await api.put(`${ocs}/versions/${piece}/source?format=json`, { data: { versionId: concert } })).ok()).toBe(true)
			// 15 of the 20 MB one person may attach on a Version, on the concert
			const megabytes = (count) => ({ name: `${count}mb.bin`, mimeType: 'application/octet-stream', buffer: Buffer.alloc(count * 1024 * 1024) })
			expect((await api.post(`${ocs}/comments/${note.id}/attachments?format=json`, { multipart: { file: megabytes(15) } })).status()).toBe(201)

			const member = await browser.newContext({ baseURL: BROWSER_URL })
			const page = await member.newPage()
			await login(page)
			const [late, hum] = [comment(page, 'the second note is late'), comment(page, 'the hall hum is back')]
			await page.goto(`/apps/deliver/versions/${concert}`)
			await expect(hum).toBeVisible()
			await expect(page.locator('.deliver-comment__overwritten')).toHaveCount(0)
			// The piece replaced in place with the start it had, the concert's file as it was: the concert, open meanwhile, marks the piece's Comment
			expect((await api.fetch(`${dav}/.deliver-replace-1`, { method: 'PUT', data: readFileSync(PIECE) })).status()).toBe(201)
			const replaced = await api.post(`${ocs}/versions/${piece}/replace?format=json`, { data: { fileId: await fileId(api, `${dav}/.deliver-replace-1`), confirm: true } })
			expect(replaced.ok()).toBe(true)
			worker()
			await expect(hum.locator('.deliver-comment__overwritten')).toContainText('before the overwrite on', { timeout: 15000 })
			for (const version of [piece, concert]) {
				await page.goto(`/apps/deliver/versions/${version}`)
				await expect(hum.locator('.deliver-comment__overwritten')).toContainText('before the overwrite on')
				await expect(late).toBeVisible()
				await expect(late.locator('.deliver-comment__overwritten')).toHaveCount(0)

				await page.goto(`/apps/deliver/versions/${version}/record`)
				const marked = page.locator('.deliver-record__comment').filter({ has: page.locator('.deliver-record__overwritten') })
				await expect(marked).toHaveCount(1)
				await expect(marked).toContainText('the hall hum is back')
			}

			// Nothing of theirs on the piece yet, so 8 MB fit there, and not on the concert
			const pick = async (version) => {
				await page.goto(`/apps/deliver/versions/${version}`)
				await expect(late).toBeVisible()
				await page.locator('.deliver-comments__form input[type="file"]').setInputFiles(megabytes(8))
			}
			await pick(concert)
			await expect(page.locator('.deliver-comments__composer')).toContainText('Attachments add up to at most 20 MB per person on a Version: 8mb.bin')
			await pick(piece)
			await expect(page.locator('.deliver-comments__form')).toContainText('8mb.bin')
			await expect(page.locator('.deliver-comments__composer')).not.toContainText('Attachments add up to at most')
			await member.close()
		} finally {
			await browser.close()
			await api.delete(`${ocs}/projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})

	test('whoever may comment on a piece replies and reacts to its concert\'s Comments, also on an older Version of the concert (ADR 0026)', async ({ playwright }) => {
		test.setTimeout(180000)
		await testUser(playwright)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const name = 'deliver-e2e-excerpt-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${name}`
		await api.fetch(dav, { method: 'MKCOL' })
		for (const [file, path] of [['concert.wav', CONCERT], ['piece.wav', PIECE]]) {
			expect((await api.fetch(`${dav}/${file}`, { method: 'PUT', data: readFileSync(path) })).status()).toBe(201)
		}
		const { id } = (await (await api.post(`${ocs}/projects?format=json`, { data: { folderId: await fileId(api, dav) } })).json()).ocs.data
		const worker = () => execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', 'deliver:worker', '--once'], { stdio: 'inherit' })
		worker()
		const browser = await chromium.connectOverCDP(CDP)
		try {
			const assets = async () => (await (await api.get(`${ocs}/projects/${id}?format=json`)).json()).ocs.data.assets
			const first = await assets()
			const concertAsset = first.find((each) => each.name === 'concert')
			const [concert, piece] = [concertAsset.versions[0].id, first.find((each) => each.name === 'piece').versions[0].id]
			const note = (await (await api.post(`${ocs}/versions/${concert}/comments?format=json`, { data: { inFrame: 3500, body: 'the second note is late' } })).json()).ocs.data
			expect((await api.put(`${ocs}/versions/${piece}/source?format=json`, { data: { versionId: concert } })).ok()).toBe(true)
			// A newer Version of the concert closes the first for Comments: the Project keeps Comments on older Versions off
			expect((await api.fetch(`${dav}/encore.wav`, { method: 'PUT', data: readFileSync(CONCERT) })).status()).toBe(201)
			worker()
			const encore = (await assets()).find((each) => each.name === 'encore')
			if (encore) {
				expect((await api.post(`${ocs}/versions/${encore.versions[0].id}/stack?format=json`, { data: { assetId: concertAsset.id } })).ok()).toBe(true)
			}
			const own = await api.post(`${ocs}/versions/${concert}/comments?format=json`, { data: { inFrame: null, body: 'too late', parentId: note.id } })
			expect(own.status(), 'on the concert\'s own older Version, Replies are closed').toBe(409)

			const member = await browser.newContext({ baseURL: BROWSER_URL })
			const page = await member.newPage()
			await login(page)
			await page.goto(`/apps/deliver/versions/${piece}`)
			const late = comment(page, 'the second note is late')
			// The Stack goes by its newest Version's name
			await expect(late.locator('.deliver-comment__from')).toHaveText('From encore v1')
			await late.getByRole('button', { name: 'Reply' }).click()
			await late.locator('textarea').fill('cut at the breath')
			await late.locator('.deliver-comment__reply-form').getByRole('button', { name: 'Reply' }).click()
			await expect(late.locator('.deliver-comment--reply')).toContainText('cut at the breath')
			await late.hover()
			await late.getByRole('button', { name: 'React' }).first().click()
			await page.locator('.emoji-mart input').fill('tooth')
			await page.locator('.emoji-mart .emoji-mart-scroll .emoji-mart-emoji').first().click()
			await expect(late.locator('.deliver-comment__reaction--mine')).toHaveText('🦷 1')

			// Both went into the concert's own thread
			const onConcert = (await (await api.get(`${ocs}/versions/${concert}/comments?format=json`)).json()).ocs.data.comments
			expect(onConcert.map((each) => each.body)).toEqual(['the second note is late', 'cut at the breath'])
			expect(onConcert[0].reactions.map((each) => each.emoji)).toEqual(['🦷'])
			await member.close()
		} finally {
			await browser.close()
			await api.delete(`${ocs}/projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})
})

/**
 * Creates the test user, or sets its password again, and keeps it in English
 *
 * @param {import('@playwright/test').PlaywrightWorkerArgs['playwright']} playwright - to talk to the API as admin
 */
async function testUser(playwright) {
	const admin = await playwright.request.newContext({
		baseURL: URL,
		httpCredentials: { username: ADMIN, password: ADMIN_PASSWORD, send: 'always' },
		extraHTTPHeaders: ocsHeaders,
	})
	const users = '/ocs/v2.php/cloud/users'
	const created = await admin.post(`${users}?format=json`, { form: { userid: USER, password: PASSWORD } })
	if (!created.ok()) {
		expect((await admin.put(`${users}/${USER}?format=json`, { form: { key: 'password', value: PASSWORD } })).ok()).toBe(true)
	}
	expect((await admin.put(`${users}/${USER}?format=json`, { form: { key: 'language', value: 'en' } })).ok()).toBe(true)
	await admin.dispose()
}

/**
 * @param {import('@playwright/test').APIRequestContext} api - request context
 * @param {string} dav - WebDAV path of the folder
 * @return {Promise<number>} the Nextcloud file id
 */
async function fileId(api, dav) {
	const response = await api.fetch(dav, {
		method: 'PROPFIND',
		headers: { Depth: '0', 'Content-Type': 'application/xml' },
		data: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><oc:fileid/></d:prop></d:propfind>',
	})
	return Number(/<oc:fileid>(\d+)<\/oc:fileid>/.exec(await response.text())[1])
}

/**
 * @param {import('@playwright/test').Page} page - the page to log in
 */
async function login(page) {
	await page.goto('/index.php/login')
	await page.locator('#user').fill(USER)
	await page.locator('#password').fill(PASSWORD)
	await page.getByRole('button', { name: 'Log in', exact: true }).click()
	await page.waitForURL(/apps|dashboard/)
}
