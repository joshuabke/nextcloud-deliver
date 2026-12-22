import { chromium, expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import http from 'node:http'
import { basename } from 'node:path'
import { DOUBLE_TAP_MS } from '../../src/lib/gestures.js'
import { CLIP, CLIP_SCRUB, CUT_A, CUT_B, DNXHR, FRAME_MASTER, HAND_PROXY, LONG, LONG_MIX, MIX, MIX_A, MIX_B, NUMBERED, TAKE } from './fixtures.js'

const URL = process.env.DELIVER_TEST_URL ?? 'http://localhost:8080'
const ADMIN = process.env.DELIVER_TEST_USER ?? 'admin'
const ADMIN_PASSWORD = process.env.DELIVER_TEST_PASSWORD ?? 'adminadmin123'
/** A user of its own, in English: the tests find buttons by their names, whatever language the admin speaks */
const USER = 'deliver-e2e'
/** Drawn once per run in globalSetup, so a worker that sets it again leaves the others logged in (#337) */
const PASSWORD = 'deliver-e2e-' + (process.env.DELIVER_E2E_PASSWORD ?? randomBytes(12).toString('hex'))
/** A second Member, someone to mention */
const MATE = 'deliver-e2e-mate'
const MATE_PASSWORD = 'mate-' + (process.env.DELIVER_E2E_MATE_PASSWORD ?? randomBytes(12).toString('hex'))
const CDP = process.env.DELIVER_CDP ?? 'http://127.0.0.1:9222'
/** The browser may sit in its own container, where localhost is not Nextcloud */
const BROWSER_URL = process.env.DELIVER_BROWSER_URL ?? URL

const auth = { username: USER, password: PASSWORD, send: 'always' }
/** An iPhone as Nextcloud accepts it: a current Safari, touch, and its size */
const PHONE = {
	viewport: { width: 390, height: 844 },
	deviceScaleFactor: 3,
	isMobile: true,
	hasTouch: true,
	userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',
}
/** A phone whose zoom Nextcloud leaves free */
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Mobile Safari/537.36'
const ocsHeaders = { 'OCS-APIREQUEST': 'true', Accept: 'application/json' }

// Each describe block below runs in order in one worker, with the instance state its beforeAll sets up, but the blocks
// do not depend on each other: in parallel mode, CI's shards (npx playwright test --shard) can take them one by one,
// where the whole file would otherwise fall into one shard. Playwright runs one worker at a time (playwright.config.js)
test.describe.configure({ mode: 'parallel' })

test.describe('Review view', () => {
	test.describe.configure({ mode: 'default' })
	let browser
	let context
	let page
	let folder
	let versionId
	let projectId

	test.beforeAll(async ({ playwright }) => {
		await testUser(playwright)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		folder = 'deliver-e2e-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${folder}`
		expect((await api.fetch(dav, { method: 'MKCOL' })).status()).toBe(201)
		expect((await api.fetch(`${dav}/clip.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		const shared = await api.post('/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json', {
			form: { path: `/${folder}`, shareType: 0, shareWith: MATE, permissions: 17 },
		})
		expect(shared.ok()).toBe(true)

		const created = await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', {
			data: { folderId: await fileId(api, dav), autoIntake: true },
		})
		projectId = (await created.json()).ocs.data.id
		const project = await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)
		versionId = (await project.json()).ocs.data.assets[0].versions[0].id
		await api.dispose()

		browser = await chromium.connectOverCDP(CDP)
		context = await browser.newContext({ baseURL: BROWSER_URL })
		page = await context.newPage()
		await login(page)
	})

	test.afterAll(async ({ playwright }) => {
		await context?.close()
		await browser?.close()
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)
		await api.fetch(`/remote.php/dav/files/${USER}/${folder}`, { method: 'DELETE' })
		await api.dispose()
	})

	/**
	 * The Versions of an Asset that has two. The Compare test leaves one, but not for a worker that a failure started again: that one stacks its own
	 *
	 * @param {import('@playwright/test').PlaywrightWorkerArgs['playwright']} playwright - to talk to the API
	 * @return {Promise<object[]>} them, the newest first
	 */
	async function stackOfTwo(playwright) {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const find = async () => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json())
			.ocs.data.assets.find((each) => each.versions.length >= 2)?.versions
		try {
			if (!await find()) {
				expect((await api.fetch(`/remote.php/dav/files/${USER}/${folder}/clip_v2.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
				await expect.poll(find).toBeTruthy()
			}
			return await find()
		} finally {
			await api.dispose()
		}
	}

	test('the Project list leads into a Review and back', async () => {
		await page.goto('/apps/deliver/')
		const tile = page.locator('.deliver-project-card', { hasText: folder })
		await expect(tile).toContainText('1 Asset')
		await tile.click()
		await expect(page).toHaveURL(new RegExp(`/projects/${projectId}$`))
		// A click ticks the card, a double click opens it (story 141)
		const link = page.locator('.deliver-card__link').first()
		await link.click()
		await expect(page.locator('.deliver-card').first()).toHaveClass(/deliver-card--selected/)
		await expect(page).toHaveURL(new RegExp(`/projects/${projectId}$`))
		await link.dblclick()
		await expect(page).toHaveURL(new RegExp(`/versions/${versionId}$`))
		await page.getByRole('link', { name: folder, exact: true }).click()
		await expect(page).toHaveURL(new RegExp(`/projects/${projectId}$`))

		// The Project list finds a Project by name (story 198), and a right click on its tile opens it too
		await page.goto('/apps/deliver/')
		const search = page.getByRole('searchbox', { name: 'Search all Projects' })
		await search.fill(folder)
		const projects = page.locator('.deliver-search__group[data-kind=projects]')
		await expect(projects.getByRole('link')).toHaveText([folder])
		await projects.getByRole('link').click()
		await expect(page).toHaveURL(new RegExp(`/projects/${projectId}$`))
		await page.goto('/apps/deliver/')
		await tile.click({ button: 'right' })
		await page.getByRole('menuitem', { name: 'Open', exact: true }).click()
		await expect(page).toHaveURL(new RegExp(`/projects/${projectId}$`))
	})

	test('the search on the Project list finds a Comment and opens the Review view at it', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const word = 'pelican' + randomBytes(3).toString('hex')
		const made = await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${versionId}/comments?format=json`, { data: { inFrame: 25, body: `The ${word} flies in too early, cut a second` } })
		const commentId = (await made.json()).ocs.data.id
		await api.dispose()
		try {
			await page.goto('/apps/deliver/')
			await page.getByRole('searchbox', { name: 'Search all Projects' }).fill(word.toUpperCase())
			const comments = page.locator('.deliver-search__group[data-kind=comments]')
			const hit = comments.getByRole('link')
			await expect(hit).toHaveCount(1)
			// Author, timecode at 25 fps, the text with the match marked, and where it is
			await expect(hit).toContainText(USER)
			await expect(hit).toContainText('00:00:01:00')
			await expect(hit.locator('mark')).toHaveText(word)
			await expect(hit).toContainText(`· V1 · ${folder}`)
			await expect(page.locator('.deliver-project-card')).toHaveCount(0)
			await hit.click()
			// The Review view at the Comment (#394): paused at its Frame, the Comment selected, the parameter dropped
			await expect(page).toHaveURL(new RegExp(`/versions/${versionId}$`))
			const video = page.locator('video.deliver-player__video')
			await expect(video).toHaveJSProperty('readyState', 4)
			await expect.poll(() => video.evaluate((element) => element.currentTime)).toBeCloseTo(1, 1)
			expect(await video.evaluate((element) => element.paused)).toBe(true)
			await expect(page.locator('.deliver-comment--selected > .deliver-comment__content > .deliver-comment__body')).toHaveText(`The ${word} flies in too early, cut a second`)
			// Back on the list, the search is as it was left
			await page.goBack()
			await expect(page.locator('.deliver-search__group[data-kind=comments]').getByRole('link')).toHaveCount(1)
		} finally {
			const cleanup = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
			await cleanup.delete(`/ocs/v2.php/apps/deliver/api/v1/comments/${commentId}?format=json`)
			await cleanup.dispose()
		}
	})

	test('deleting a Project sends its files to the trash where the Member switches that on', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const name = 'deliver-e2e-done-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${name}`
		await api.fetch(dav, { method: 'MKCOL' })
		for (const file of ['clip_v1.webm', 'clip_v2.webm', 'notes.txt']) {
			expect((await api.fetch(`${dav}/${file}`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		}
		const created = await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav), autoIntake: true } })
		const { id } = (await created.json()).ocs.data
		try {
			await page.goto('/apps/deliver/')
			const tile = page.locator('.deliver-project-card', { hasText: name })
			const ask = page.getByRole('dialog', { name: 'Delete Project?' })
			const open = async () => {
				await tile.click({ button: 'right' })
				await page.getByRole('menuitem', { name: 'Delete Project' }).click()
			}
			await open()
			const trash = ask.getByRole('switch', { name: /Move its 2 files to the trash \(.+B\)/ })
			await expect(trash).not.toBeChecked()
			await expect(ask).toContainText('The files stay untouched.')
			await ask.getByRole('button', { name: 'Cancel' }).click()
			await expect(ask).toHaveCount(0)
			await expect(tile).toBeVisible()

			await open()
			await ask.locator('.checkbox-radio-switch__content').click()
			await expect(trash).toBeChecked()
			await expect(ask).toContainText('Only the files of its Versions')
			await ask.getByRole('button', { name: 'Delete Project' }).click()
			await expect(tile).toHaveCount(0)
			const left = await Promise.all(['clip_v1.webm', 'clip_v2.webm', 'notes.txt'].map(async (file) => (await api.fetch(`${dav}/${file}`, { method: 'PROPFIND' })).status()))
			expect(left).toEqual([404, 404, 207])
		} finally {
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/deleted-projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})

	test('a deleted Asset waits under Deleted Assets at the end of its Project and in its menu, and comes back with its files and Comments (#382)', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const name = 'deliver-e2e-undo-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${name}`
		const ocs = '/ocs/v2.php/apps/deliver/api/v1'
		await api.fetch(dav, { method: 'MKCOL' })
		for (const file of ['cut.webm', 'other.webm']) {
			expect((await api.fetch(`${dav}/${file}`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		}
		const created = await api.post(`${ocs}/projects?format=json`, { data: { folderId: await fileId(api, dav), autoIntake: true } })
		const { id } = (await created.json()).ocs.data
		const assets = async () => (await (await api.get(`${ocs}/projects/${id}?format=json`)).json()).ocs.data.assets
		const cut = (await assets()).find((asset) => asset.name === 'cut')
		await api.post(`${ocs}/versions/${cut.versions[0].id}/comments?format=json`, { data: { inFrame: 1, body: 'keep this' } })
		try {
			await page.goto(`/apps/deliver/projects/${id}`)
			await page.locator('.deliver-card', { hasText: 'cut' }).click({ button: 'right' })
			await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
			const ask = page.getByRole('dialog', { name: 'Delete this Asset?' })
			await expect(ask).toContainText('It goes to Deleted Assets at the end of this page')
			await ask.getByRole('button', { name: 'Delete' }).click()
			await expect(page.locator('.deliver-card')).toHaveCount(1)
			expect((await api.fetch(`${dav}/cut.webm`, { method: 'PROPFIND' })).status()).toBe(404)

			// Also under the Project's menu in the Project list
			await page.goto('/apps/deliver/')
			await page.locator('.deliver-project-card', { hasText: name }).click({ button: 'right' })
			await expect(page.getByRole('menuitem', { name: 'Deleted Assets (1)' })).toBeVisible()

			// Found where the Member deleted it, at the end of the Project's Assets
			await page.goto(`/apps/deliver/projects/${id}`)
			const entry = page.getByRole('button', { name: 'Deleted Assets (1)' })
			await entry.click()
			const deleted = page.getByRole('dialog', { name: 'Deleted Assets' })
			const row = deleted.locator('li', { hasText: 'cut' })
			await expect(row).toContainText('1 Version · 1 Comment')
			await expect(row).toContainText(/Deleted on .+ by /)
			await row.getByRole('button', { name: 'Restore' }).click()
			await expect(deleted).toContainText('No deleted Assets')
			await deleted.getByRole('button', { name: 'Close' }).click()
			await expect(page.locator('.deliver-card')).toHaveCount(2)
			await expect(entry).toHaveCount(0)
			expect((await api.fetch(`${dav}/cut.webm`, { method: 'PROPFIND' })).status()).toBe(207)
			const back = (await assets()).find((asset) => asset.name === 'cut')
			expect([back?.id, back?.versions[0].state, back?.versions[0].comments]).toEqual([cut.id, 'ready', 1])
		} finally {
			await api.delete(`${ocs}/projects/${id}?format=json`)
			await api.delete(`${ocs}/deleted-projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})

	test('an Archived Project is read without its files: the strip\'s picture at each Comment, and nothing to change (#87)', async ({ playwright }) => {
		test.setTimeout(120000)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const name = 'deliver-e2e-archive-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${name}`
		const ocs = '/ocs/v2.php/apps/deliver/api/v1'
		await api.fetch(dav, { method: 'MKCOL' })
		expect((await api.fetch(`${dav}/clip.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		const created = await api.post(`${ocs}/projects?format=json`, { data: { folderId: await fileId(api, dav), autoIntake: true } })
		const { id } = (await created.json()).ocs.data
		const newest = async () => (await (await api.get(`${ocs}/projects/${id}?format=json`)).json()).ocs.data.assets[0].versions[0]
		const version = (await newest()).id
		const derived = async () => (await (await api.get(`${ocs}/versions/${version}?format=json`)).json()).ocs.data.versions[0].derived
		try {
			execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', 'deliver:worker', '--once'], { stdio: 'inherit' })
			expect((await derived()).thumbs.state).toBe('ready')
			await api.post(`${ocs}/versions/${version}/comments?format=json`, { data: { inFrame: 30, body: 'look here' } })

			await page.goto('/apps/deliver/')
			await page.locator('.deliver-project-card', { hasText: name }).click({ button: 'right' })
			await page.getByRole('menuitem', { name: 'Archive Project' }).click()
			const ask = page.getByRole('dialog', { name: 'Archive Project?' })
			await ask.locator('.checkbox-radio-switch__content').click()
			await expect(ask).toContainText('Comments, Approvals, preview pictures and Waveforms stay.')
			await ask.getByRole('button', { name: 'Archive Project' }).click()
			await expect(page.locator('.deliver-project-card', { hasText: name })).toHaveCount(0)
			expect((await api.fetch(`${dav}/clip.webm`, { method: 'PROPFIND' })).status()).toBe(404)

			await page.getByRole('button', { name: /^Archived Projects \(\d+\)$/ }).click()
			await page.getByRole('link', { name }).click()
			await expect(page.getByText(/^Archived on .+ by /)).toBeVisible()
			await expect(page.getByRole('button', { name: 'Upload' })).toHaveCount(0)
			// The Proxy stays for 30 days; here it never was, as the clip plays as it is
			await page.locator('.deliver-card__link').first().click()
			await expect(page).toHaveURL(new RegExp(`/versions/${version}$`))
			await expect(page.locator('.deliver-player__still image')).toHaveCount(1)
			await expect(page.locator('.deliver-player__notice')).toHaveCount(0)
			const comment = page.locator('.deliver-comment', { hasText: 'look here' })
			// Its timecode, not the ⋯ before it, which every Comment has for Copy link (#394)
			await comment.locator('.deliver-comment__anchor').click()
			await expect(page.locator('.deliver-player__timecode')).not.toContainText('00:00:00:00')
			await expect(page.getByRole('textbox', { name: /omment/ })).toHaveCount(0)

			await page.goto(`/apps/deliver/projects/${id}`)
			await page.getByRole('button', { name: 'Unarchive' }).click()
			const back = page.getByRole('dialog', { name: 'Unarchive Project?' })
			await expect(back).toContainText('Its Review Links stay paused')
			await back.getByRole('button', { name: 'Unarchive' }).click()
			await expect(page.getByText(/^Archived on .+ by /)).toHaveCount(0)
			await expect(page.getByRole('button', { name: 'Upload', exact: true })).toBeVisible()
		} finally {
			await api.delete(`${ocs}/projects/${id}?format=json`)
			await api.delete(`${ocs}/deleted-projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})

	test('prints a Version\'s Review Record: a picture of each Comment\'s Frame with its Drawing, its Replies and the Approval, from the strip once the file is gone (story 197)', async ({ playwright }) => {
		test.setTimeout(120000)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const mate = await playwright.request.newContext({ baseURL: URL, httpCredentials: { username: MATE, password: MATE_PASSWORD, send: 'always' }, extraHTTPHeaders: ocsHeaders })
		const name = 'deliver-e2e-record-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${name}`
		const ocs = '/ocs/v2.php/apps/deliver/api/v1'
		await api.fetch(dav, { method: 'MKCOL' })
		expect((await api.fetch(`${dav}/clip.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		expect((await api.post('/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json', { form: { path: `/${name}`, shareType: 0, shareWith: MATE, permissions: 17 } })).ok()).toBe(true)
		const { id } = (await (await api.post(`${ocs}/projects?format=json`, { data: { folderId: await fileId(api, dav), autoIntake: true } })).json()).ocs.data
		try {
			const version = (await (await api.get(`${ocs}/projects/${id}?format=json`)).json()).ocs.data.assets[0].versions[0].id
			const post = async (as, data) => (await (await as.post(`${ocs}/versions/${version}/comments?format=json`, { data })).json()).ocs.data
			// Written first, but later on the timeline: numbered 1, listed second
			const later = await post(api, { inFrame: 50, body: 'later place' })
			const drawn = await post(mate, { inFrame: 10, outFrame: 20, body: 'first place\nsecond line', annotation: [{ tool: 'box', color: '#ff0000', points: [[0.1, 0.1], [0.5, 0.5]] }] })
			await post(api, { inFrame: 10, body: 'on it', parentId: drawn.id })
			// Only Members see it, and only Members open the record: in it, marked (story 196)
			await post(api, { inFrame: 70, body: 'between us', internal: true })
			expect((await api.put(`${ocs}/comments/${later.id}/resolved?format=json`, { data: { resolved: true } })).ok()).toBe(true)
			expect((await api.put(`${ocs}/versions/${version}/approval?format=json`, { data: { status: 'approved' } })).ok()).toBe(true)

			// From the Review view, and from the Asset's menu
			await page.goto(`/apps/deliver/versions/${version}`)
			await page.getByRole('link', { name: 'Print Review Record' }).click()
			await expect(page).toHaveURL(new RegExp(`/versions/${version}/record$`))
			await page.goto(`/apps/deliver/projects/${id}`)
			await card(page, 'clip').click({ button: 'right' })
			await page.getByRole('menuitem', { name: 'Print Review Record' }).click()
			await expect(page).toHaveURL(new RegExp(`/versions/${version}/record$`))

			const record = page.locator('.deliver-record__sheet')
			const print = page.getByRole('button', { name: 'Print or save as PDF' })
			await expect(print).toBeEnabled()
			await expect(record.locator('.deliver-record__over')).toHaveText(`Review Record · ${name}`)
			await expect(record.locator('.deliver-record__facts')).toContainText('Version 1 · clip.webm')
			await expect(record.locator('.deliver-record__facts')).toContainText(/Approved: deliver-e2e, /)
			await expect(record.locator('.deliver-record__facts')).toContainText('3 Comments · 1 resolved')
			const comments = record.locator('.deliver-record__comment')
			await expect(comments).toHaveCount(3)
			const texts = await comments.evaluateAll((all) => all.map((each) => [
				each.querySelector('.deliver-record__number')?.textContent ?? null,
				each.querySelector('.deliver-record__place').textContent,
				each.querySelector('.deliver-record__by').textContent.trim(),
				each.querySelector('.deliver-record__body').textContent,
				[...each.querySelectorAll('.deliver-record__reply .deliver-record__body')].map((reply) => reply.textContent),
				Boolean(each.querySelector('.deliver-record__resolved')),
				each.querySelector('.deliver-record__internal')?.textContent.trim() ?? null,
			]))
			expect(texts).toEqual([
				['#2', '00:00:00:10 – 00:00:00:20', expect.stringMatching(/^Mara Mate · /), 'first place\nsecond line', ['on it'], false, null],
				['#1', '00:00:02:00', expect.stringMatching(/^deliver-e2e · /), 'later place', [], true, null],
				// Numbered as everyone's are, without it (#409)
				[null, '00:00:02:20', expect.stringMatching(/^deliver-e2e · /), 'between us', [], false, 'Internal'],
			])
			// Each picture is the Frame as it plays, the Drawing over the first
			const pictures = await comments.locator('.deliver-record__picture img').evaluateAll((all) => all.map((image) => [image.complete, image.naturalWidth, image.naturalHeight]))
			expect(pictures).toEqual([[true, 320, 180], [true, 320, 180], [true, 320, 180]])
			await expect(comments.nth(0).locator('.deliver-record__drawing path')).toHaveAttribute('stroke', '#ff0000')
			await expect(comments.nth(1).locator('.deliver-record__drawing')).toHaveCount(0)

			// Printed, the record is all there is on the page
			await page.emulateMedia({ media: 'print' })
			await expect(page.locator('#header')).toBeHidden()
			await expect(page.locator('.deliver-record__toolbar')).toBeHidden()
			await expect(comments.nth(1)).toBeVisible()
			// Nextcloud's fixed body would cut it at the window's height: the page grows with it, so it flows on over pages
			const size = page.viewportSize()
			await page.setViewportSize({ width: size.width, height: 300 })
			expect(await page.evaluate(() => document.documentElement.scrollHeight >= document.querySelector('.deliver-record').scrollHeight)).toBe(true)
			await page.setViewportSize(size)
			const pdf = await page.pdf({ format: 'A4' })
			expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
			await page.emulateMedia({ media: 'screen' })

			// Another page still prints its own content: the record's print rules hold only while it is open
			await page.goto(`/apps/deliver/projects/${id}`)
			await page.emulateMedia({ media: 'print' })
			await expect(card(page, 'clip')).toBeVisible()
			await page.emulateMedia({ media: 'screen' })

			// Comments made before the file was overwritten say so, as their pictures come from the new file (ADR 0018)
			expect((await api.put(`${ocs}/projects/${id}?format=json`, { data: { lockFiles: false } })).ok()).toBe(true)
			await expect.poll(async () => (await api.fetch(`${dav}/clip.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(204)
			await page.goto(`/apps/deliver/versions/${version}/record`)
			await expect(print).toBeEnabled()
			await expect(record.locator('.deliver-record__overwritten')).toHaveCount(3)
			await expect(record.locator('.deliver-record__overwritten').first()).toContainText('The file was overwritten after this Comment was made')

			// Archived with its files sent to the trash, the pictures come from the Thumbnail Strip (ADR 0024)
			execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', 'deliver:worker', '--once'], { stdio: 'inherit' })
			expect((await api.post(`${ocs}/projects/${id}/archive?format=json`, { data: { trashFiles: true } })).ok()).toBe(true)
			expect((await api.fetch(`${dav}/clip.webm`, { method: 'PROPFIND' })).status()).toBe(404)
			await page.reload()
			await expect(print).toBeEnabled()
			await expect(record).toContainText('the pictures are the nearest of its Thumbnail Strip')
			await expect.poll(() => comments.locator('.deliver-record__picture img').evaluateAll((all) => all.map((image) => image.naturalWidth > 0))).toEqual([true, true, true])
			await expect(comments.nth(0).locator('.deliver-record__drawing path')).toHaveCount(1)
		} finally {
			await api.delete(`${ocs}/projects/${id}?format=json`)
			await api.delete(`${ocs}/deleted-projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
			await mate.dispose()
		}
	})

	test('a Project opens as a list, a card keeps its actions as a row, and the cards are remembered for the Project', async () => {
		await page.goto(`/apps/deliver/projects/${projectId}`)
		const layout = page.getByRole('button', { name: 'Show the Assets as a list' })
		// Rows until someone picks the cards
		await expect(page.locator('.deliver-card').first()).toHaveClass(/deliver-card--row/)
		await expect(layout).toHaveAttribute('aria-pressed', 'true')
		await expect(page.locator('.deliver-card__facts').first()).toContainText('V1')
		// The menu is still there, as a row
		await page.getByRole('button', { name: /^Actions for / }).first().click()
		await expect(page.getByRole('menuitem', { name: 'Rename…' })).toBeVisible()
		await page.keyboard.press('Escape')
		await layout.click()
		await expect(page.locator('.deliver-card')).not.toHaveClass(/deliver-card--row/)
		await page.reload()
		await expect(page.locator('.deliver-card')).not.toHaveClass(/deliver-card--row/)
		await expect(layout).toHaveAttribute('aria-pressed', 'false')
		// Picked again, the list is remembered as well
		await layout.click()
		await page.reload()
		await expect(page.locator('.deliver-card').first()).toHaveClass(/deliver-card--row/)
	})

	test('uploads into the Project, then filters and finds its Assets', async () => {
		// Cards, for the badges only a card shows
		await page.evaluate((key) => localStorage.setItem(key, 'grid'), `deliver.layout.project-${projectId}`)
		await page.goto(`/apps/deliver/projects/${projectId}`)
		// The upload button opens the Uploads dialog (story 133)
		await page.getByRole('button', { name: 'Upload', exact: true }).click()
		const uploads = page.getByRole('dialog', { name: 'Uploads' })
		await uploads.locator('input[type=file][multiple]').setInputFiles({ name: 'second.webm', mimeType: 'video/webm', buffer: readFileSync(CLIP) })
		// Auto Intake would take the file anyway; the upload itself must not fail
		await expect(uploads.getByText('Open', { exact: true })).toBeVisible()
		await expect(uploads.locator('.deliver-uploads__status--error')).toHaveCount(0)
		await page.keyboard.press('Escape')
		const second = card(page, 'second')
		await expect(second).toBeVisible()

		await page.getByRole('button', { name: /^Changes requested/ }).click()
		await expect(page).toHaveURL(/filter=changes/)
		await expect(second).toHaveCount(0)
		await page.getByRole('button', { name: 'All', exact: true }).click()

		// Whoever uploads delivers: the card names them, and the filter finds what they delivered
		await expect(second.locator('.deliver-card__meta')).toContainText(/^deliver-e2e · /)
		await page.getByRole('button', { name: /^Delivered by me/ }).click()
		await expect(page).toHaveURL(/filter=mine/)
		await expect(second).toBeVisible()
		await page.getByRole('button', { name: 'All', exact: true }).click()

		// The latest activity comes first, until the order is by name
		await expect(page.locator('.deliver-card__name').first()).toHaveText('second')
		await page.getByRole('button', { name: 'Latest activity' }).click()
		await page.getByRole('menuitemradio', { name: 'Name' }).click()
		await expect(page).toHaveURL(/sort=name/)
		await expect(page.locator('.deliver-card__name').first()).toHaveText('clip')

		await page.getByRole('searchbox', { name: 'Find an Asset' }).fill('SECOND')
		await expect(page.locator('.deliver-card')).toHaveCount(1)

		// Dropped files go the same way; anything but media stays out
		await page.getByRole('searchbox', { name: 'Find an Asset' }).fill('')
		await page.evaluate((bytes) => {
			const files = new DataTransfer()
			files.items.add(new File([new Uint8Array(bytes)], 'third.webm', { type: 'video/webm' }))
			files.items.add(new File(['notes'], 'notes.txt', { type: 'text/plain' }))
			const view = document.querySelector('.deliver-project')
			for (const type of ['dragenter', 'dragover', 'drop']) {
				view.dispatchEvent(new DragEvent(type, { dataTransfer: files, bubbles: true, cancelable: true }))
			}
		}, [...readFileSync(CLIP)])
		await expect(card(page, 'third')).toBeVisible()
		await expect(page.locator('.deliver-card', { hasText: 'notes' })).toHaveCount(0)
		// They go with the card in the corner, which opens the dialog again (story 134)
		await page.locator('.deliver-uploads-card__open').click()
		await expect(uploads).toContainText('Only video, audio and image files')
		await page.keyboard.press('Escape')

		// A Version Stack is managed from its card, not in the Review view
		await second.click({ button: 'right' })
		await page.getByRole('menuitem', { name: 'Manage Versions' }).click()
		await expect(page.getByRole('dialog', { name: 'Versions of second' })).toContainText('Version 1')
		await page.keyboard.press('Escape')

		// So is its Due Date, through a visible field: Safari opens no picker for a hidden one
		await second.click({ button: 'right' })
		await page.getByRole('menuitem', { name: 'Set a Due Date' }).click()
		const due = page.getByRole('dialog', { name: 'Due Date' })
		await due.getByLabel('Due Date').fill('2030-01-15')
		await due.getByRole('button', { name: 'Save' }).click()
		await expect(second.locator('.deliver-card__due')).toContainText('15')
		await second.click({ button: 'right' })
		await expect(page.getByRole('menuitem', { name: 'Change the Due Date' })).toBeVisible()
		await page.keyboard.press('Escape')

		// Ticked, two cards share one menu with what applies to both (story 141)
		const third = card(page, 'third')
		await second.getByRole('checkbox', { name: 'Select second' }).check()
		await third.getByRole('checkbox', { name: 'Select third' }).check()
		await third.click({ button: 'right' })
		await expect(page.getByRole('menu', { name: '2 Assets selected' })).toBeVisible()
		await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeVisible()
		await expect(page.getByRole('menuitem', { name: 'Open' })).toHaveCount(0)
		await page.getByRole('menuitem', { name: 'Clear the selection' }).click()
		await expect(second.getByRole('checkbox', { name: 'Select second' })).not.toBeChecked()
		// A shift-click ticks every card from the one clicked last
		const cards = page.locator('.deliver-card__select')
		await cards.first().check()
		await cards.last().click({ modifiers: ['Shift'] })
		await expect(page.locator('.deliver-card__select:checked')).toHaveCount(await cards.count())
		await page.getByRole('checkbox', { name: 'Clear the selection' }).uncheck()

		// The checkbox at the start of the filter row ticks every card, and clears them again
		await page.getByRole('checkbox', { name: 'Select all' }).check()
		await expect(third.getByRole('checkbox', { name: 'Select third' })).toBeChecked()
		await page.getByRole('checkbox', { name: 'Clear the selection' }).uncheck()
		await expect(third.getByRole('checkbox', { name: 'Select third' })).not.toBeChecked()
	})

	test('Escape closes the rename dialog from the name field without renaming', async () => {
		await page.goto(`/apps/deliver/projects/${projectId}`)
		const second = card(page, 'second')
		await second.getByRole('button', { name: 'Actions for second' }).click()
		await page.getByRole('menuitem', { name: 'Rename…' }).click()
		const rename = page.getByRole('dialog', { name: 'Rename file' })
		const field = rename.getByLabel('Name')
		await expect(field).toBeFocused()
		await field.fill('cancelled.webm')
		await page.keyboard.press('Escape')
		await expect(rename).toBeHidden()
		await expect(second).toBeVisible()
		await expect(card(page, 'cancelled')).toHaveCount(0)
	})

	test('renames, removes and stacks from the menus of the cards', async () => {
		// Cards, for the badges only a card shows
		await page.evaluate((key) => localStorage.setItem(key, 'grid'), `deliver.layout.project-${projectId}`)
		await page.goto(`/apps/deliver/projects/${projectId}`)
		// The menu has a button on every screen, beside the name
		const second = card(page, 'second')
		await second.getByRole('button', { name: 'Actions for second' }).click()
		await expect(page.getByRole('menuitem', { name: 'Download' })).toHaveAttribute('href', /\/second\.webm$/)
		await page.getByRole('menuitem', { name: 'Rename…' }).click()
		const rename = page.getByRole('dialog', { name: 'Rename file' })
		await expect(rename).toContainText('actively being worked on')
		// Nextcloud reads the type from the extension, so it stays
		await rename.getByLabel('Name').fill('renamed.mov')
		await expect(rename.getByRole('button', { name: 'Rename' })).toBeDisabled()
		// A name with & and ' shows as it is, in labels too (#93)
		await rename.getByLabel('Name').fill('Smith & O\'Neil.webm')
		await rename.getByRole('button', { name: 'Rename' }).click()
		const renamed = card(page, 'Smith & O\'Neil')
		await expect(renamed.getByRole('button', { name: 'Actions for Smith & O\'Neil', exact: true })).toBeVisible()

		// Removed from a Folder Project with Auto Intake, a file waits as not up for review (#45)
		await card(page, 'third').click({ button: 'right' })
		await page.getByRole('menuitem', { name: 'Remove from Project' }).click()
		await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click()
		const third = page.locator('.deliver-not-up', { hasText: 'third.webm' })
		await expect(third).toBeVisible()
		await page.reload()
		await expect(third).toBeVisible()

		// and joins an Asset from its own menu
		await third.getByRole('button', { name: 'Actions for third.webm' }).click()
		await page.getByRole('menuitem', { name: 'Add as a new Version of…' }).click()
		const stacking = page.getByRole('dialog', { name: 'Add third.webm as a new Version' })
		await stacking.locator('.v-select').click()
		await page.getByRole('option', { name: 'Smith & O\'Neil' }).click()
		await stacking.getByRole('button', { name: 'Add', exact: true }).click()
		// The Asset is named after its newest Version's file
		await expect(card(page, 'third').locator('.deliver-card__version')).toHaveText('V2')
		await expect(renamed).toHaveCount(0)
		await expect(third).toHaveCount(0)
	})

	test('comments on a Frame and on a Range, resolves and replies', async () => {
		await page.goto(`/apps/deliver/versions/${versionId}`)
		await expect(page.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)

		// Frame stepping is exact: five steps at 25 fps land on 00:00:00:05; C brings hidden Comments back
		await page.getByRole('button', { name: 'Hide Comments' }).click()
		await expect(page.locator('.deliver-player__circle')).toHaveCount(0)
		// With the list hidden, the controls offer what C does
		const commentButton = page.getByRole('button', { name: 'Comment (C)' })
		await expect(commentButton).toBeVisible()
		const height = (await page.locator('.deliver-player__stage').boundingBox()).height
		// Focus the page without touching the player
		await page.locator('.deliver-review__title').click()
		for (let i = 0; i < 5; i++) {
			await page.keyboard.press('ArrowRight')
		}
		await expect(page.locator('.deliver-player__timecode')).toContainText('00:00:00:05')

		await page.keyboard.press('c')
		await expect(page.locator('#deliver-comment-body')).toBeFocused()
		await expect(page.locator('.deliver-comments__anchor')).toHaveText(/00:00:00:05/)
		await expect(commentButton).toHaveCount(0)
		await page.locator('#deliver-comment-body').fill('sound starts too early')
		await page.locator('.deliver-comments__form button[title="Send (Enter)"]').click()

		const first = page.locator('.deliver-comment').first()
		await expect(first).toContainText('sound starts too early')
		// No row of its own: the Comment takes nothing from the picture
		await expect(page.locator('.deliver-player__circle')).toBeVisible()
		expect((await page.locator('.deliver-player__stage').boundingBox()).height).toBe(height)
		await expect(first.locator('.deliver-comment__time')).not.toBeEmpty()
		await expect(page.locator('.deliver-comment__anchor').first()).toHaveText('00:00:00:05')
		// Its author's initials, on the bar, which lies between the picture and the buttons with nothing beside it
		await expect(page.locator('.deliver-player__circle')).toHaveText('D')
		const [circle, under, above, buttons] = await Promise.all(['circle', 'timeline', 'stage', 'controls'].map((each) => page.locator(`.deliver-player__${each}`).boundingBox()))
		expect(circle.y + circle.height / 2).toBeCloseTo(under.y + under.height / 2, 0)
		expect(circle.x + circle.width / 2).toBeCloseTo(under.x + under.width * 5 / 100, 0)
		expect(under.y).toBeCloseTo(above.y + above.height, 0)
		expect(buttons.y).toBeCloseTo(under.y + under.height, 0)
		expect(circle.y).toBeGreaterThanOrEqual(above.y + above.height - 2)
		expect(circle.y + circle.height).toBeLessThanOrEqual((await page.getByRole('button', { name: 'Play (Space)' }).boundingBox()).y)

		// A Range, set with I and O
		// Focus the page without touching the player
		await page.locator('.deliver-review__title').click()
		await page.keyboard.press('i')
		for (let i = 0; i < 20; i++) {
			await page.keyboard.press('ArrowRight')
		}
		await page.keyboard.press('o')
		await page.keyboard.press('c')
		await expect(page.locator('.deliver-comments__anchor')).toHaveText(/–/)
		await page.locator('#deliver-comment-body').fill('shorten this passage')
		await page.locator('.deliver-comments__form button[title="Send (Enter)"]').click()
		// Both start on the same Frame: one circle with their count
		await expect(page.locator('.deliver-player__circle')).toHaveText('2')

		// Resolving hides it from the unresolved filter, a Reply stays with its parent
		await page.locator('.deliver-comment').first().getByRole('button', { name: 'Mark as resolved' }).click()
		await expect(page.locator('.deliver-comment').first()).toHaveClass(/deliver-comment--resolved/)
		await page.locator('.deliver-comments__show button').click()
		await page.getByRole('menuitemradio', { name: 'Unresolved' }).click()
		await expect(page.locator('.deliver-comments__list > .deliver-comment')).toHaveCount(1)
		await page.locator('.deliver-comments__show button').click()
		await page.getByRole('menuitemradio', { name: 'All Comments' }).click()
		await expect(page.locator('.deliver-comments__list > .deliver-comment')).toHaveCount(2)

		const target = page.locator('.deliver-comment').filter({ hasText: 'sound starts too early' }).first()
		await target.getByRole('button', { name: 'Reply', exact: true }).click()
		await target.locator('textarea').fill('agreed, from frame 5')
		await target.locator('.deliver-comment__reply-form').getByRole('button', { name: 'Reply' }).click()
		await expect(page.locator('.deliver-comment--reply')).toContainText('agreed, from frame 5')

		// The export carries both Comments as markers, the Reply folded into its parent's note.
		// The browser may run in another container where its downloads are out of reach,
		// so the test fetches the link the menu offers with the page's own session.
		await page.getByRole('button', { name: 'Export' }).click()
		const link = page.getByRole('menuitem', { name: 'EDL for DaVinci Resolve' })
		const response = await page.request.get(await link.getAttribute('href'))
		expect(response.headers()['content-disposition']).toMatch(/\.edl"/)
		const edl = await response.text()
		expect(edl.match(/\|M:/g)).toHaveLength(2)
		expect(edl).toContain(`sound starts too early / ${USER}: agreed, from frame 5`)

		// Typing fixes the Frame: moving the player afterwards does not move the Comment
		await page.keyboard.press('Escape')
		await page.locator('.deliver-comments__list').getByRole('button', { name: '00:00:00:05', exact: true }).click()
		await page.locator('#deliver-comment-body').fill('t')
		await expect(page.locator('.deliver-comments__anchor')).toHaveText(/00:00:00:05/)
		const timeline = page.locator('.deliver-player__timeline')
		const box = await timeline.boundingBox()
		await timeline.click({ position: { x: box.width * 0.8, y: box.height / 2 } })
		await expect(page.locator('.deliver-player__timecode')).not.toContainText('00:00:00:05')
		await expect(page.locator('.deliver-comments__anchor')).toHaveText(/00:00:00:05/)
		await page.locator('#deliver-comment-body').fill('typed while the player moved on')
		await page.locator('.deliver-comments__form button[title="Send (Enter)"]').click()
		await expect(page.locator('.deliver-comment').filter({ hasText: 'typed while the player moved on' }).locator('.deliver-comment__anchor')).toHaveText('00:00:00:05')

		// A reaction shows as a pill with its count, mine highlighted (story 91)
		const reacted = page.locator('.deliver-comment').filter({ hasText: 'shorten this passage' }).first()
		// React waits for the pointer, as on Frame.io
		await page.mouse.move(0, 0)
		await expect(reacted.locator('.deliver-comment__react-at').first()).toBeHidden()
		await reacted.hover()
		await reacted.getByRole('button', { name: 'React' }).first().click()
		await page.locator('.emoji-mart input').fill('tooth')
		await page.locator('.emoji-mart .emoji-mart-scroll .emoji-mart-emoji').first().click()
		await expect(reacted.locator('.deliver-comment__reaction--mine')).toHaveText('🦷 1')

		// Typing @ offers the Members; the Comment shows the name (story 90)
		await page.locator('#deliver-comment-body').fill('')
		await page.locator('#deliver-comment-body').pressSequentially('look @Ma')
		await page.getByRole('option', { name: 'Mara Mate' }).click()
		await expect(page.locator('#deliver-comment-body')).toHaveValue(`look @${MATE} `)
		await page.locator('#deliver-comment-body').pressSequentially('here')
		await page.locator('.deliver-comments__form button[title="Send (Enter)"]').click()
		await expect(page.locator('.deliver-comment__mention').first()).toHaveText('@Mara Mate')

		// An attached picture shows under its Comment (story 92)
		const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
		await page.locator('.deliver-comments__form input[type=file]').setInputFiles({ name: 'reference.png', mimeType: 'image/png', buffer: pixel })
		await expect(page.locator('.deliver-comments__files li')).toHaveText('reference.png')
		await page.locator('#deliver-comment-body').fill('like this')
		await page.locator('.deliver-comments__form button[title="Send (Enter)"]').click()
		const picture = page.locator('.deliver-comment').filter({ hasText: 'like this' }).locator('.deliver-comment__attachments img')
		await expect(picture).toHaveJSProperty('naturalWidth', 1)

		// A drawing goes with the Comment and shows while the player stands on it (story 89)
		await page.getByRole('button', { name: 'Draw on the picture' }).click()
		const stage = await page.locator('.deliver-player__stage').boundingBox()
		await page.mouse.move(stage.x + stage.width * 0.3, stage.y + stage.height * 0.3)
		await page.mouse.down()
		await page.mouse.move(stage.x + stage.width * 0.6, stage.y + stage.height * 0.5, { steps: 8 })
		await page.mouse.up()
		await expect(page.locator('.deliver-comments__drawn')).toHaveText('1 shape drawn')
		await page.locator('#deliver-comment-body').fill('this corner')
		await page.locator('.deliver-comments__form button[title="Send (Enter)"]').click()
		await expect(page.locator('.deliver-comment').filter({ hasText: 'this corner' })).toBeVisible()
		await expect(page.locator('.deliver-drawing path')).toHaveCount(1)

		// A Due Date set in the header shows there (story 93)
		await page.locator('.deliver-due__button').click()
		const due = page.getByRole('dialog', { name: 'Due Date' })
		await due.getByLabel('Due Date').fill('2030-01-31')
		await due.getByRole('button', { name: 'Save' }).click()
		// The pill shows the date alone; its name says what the date is
		await expect(page.locator('.deliver-due__label')).toHaveText('Jan 31')
		await expect(page.getByRole('button', { name: 'Due Jan 31' })).toBeVisible()
		// No × beside it: the dialog clears it
		await expect(page.locator('.deliver-due__clear')).toHaveCount(0)
		// It lights up under the pointer, as other buttons do
		await page.locator('.deliver-due__button').hover()
		await expect(page.locator('.deliver-due__button')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')

		// Approving shows the decision next to the menu (story 88)
		await page.locator('.deliver-approval__menu button').click()
		await page.getByRole('menuitemradio', { name: 'Approve this Version' }).click()
		await expect(page.locator('.deliver-approval__people li')).toHaveCount(1)
		await expect(page.locator('.deliver-approval__menu button')).toContainText('Approved')
	})

	for (const [where, options] of [
		['a phone upright', PHONE],
		['a phone sideways', { ...PHONE, viewport: { width: 844, height: 390 } }],
		['a narrow window', { viewport: { width: 1000, height: 800 } }],
	]) {
		test(`typing @ shows the Members to pick from beside the field, on ${where}`, async () => {
			const small = await browser.newContext({ baseURL: BROWSER_URL, ...options })
			try {
				const member = await small.newPage()
				await login(member)
				await member.goto(`/apps/deliver/versions/${versionId}`)
				await expect(member.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
				// Beside the picture the list opens first, the field with it
				const list = member.getByRole('button', { name: 'Show Comments' })
				if (await list.count()) {
					await list.click()
				}
				const field = member.locator('#deliver-comment-body')
				await field.click()
				await field.pressSequentially('look @Ma')
				const option = member.getByRole('option', { name: 'Mara Mate' })
				await expect(option).toBeVisible()
				// Nothing covers or cuts off the suggestion or the field
				for (const each of [option, field]) {
					expect(await each.evaluate((element) => {
						const box = element.getBoundingClientRect()
						return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
					})).toBe(true)
				}
				// They go with the field left, where the panel would cut them off under the list, and come back typing on
				await field.blur()
				await expect(option).toHaveCount(0)
				await field.pressSequentially('r')
				await option.click()
				await expect(field).toHaveValue(`look @${MATE} `)
			} finally {
				await small.close()
			}
		})
	}

	test('plays an attached video and sound in a tab of their own, for a Member and on a Review Link', async ({ playwright }) => {
		test.setTimeout(120000)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const ocs = '/ocs/v2.php/apps/deliver/api/v1'
		const comment = (await (await api.post(`${ocs}/versions/${versionId}/comments?format=json`, { data: { inFrame: 0, body: 'move it like this' } })).json()).ocs.data
		const link = (await (await api.post(`${ocs}/projects/${projectId}/links?format=json`)).json()).ocs.data
		const visitor = await browser.newContext({ baseURL: BROWSER_URL })
		try {
			for (const [name, mimeType, path] of [['moves.webm', 'video/webm', LONG], ['sounds.wav', 'audio/wav', MIX]]) {
				expect((await api.post(`${ocs}/comments/${comment.id}/attachments?format=json`, { multipart: { file: { name, mimeType, buffer: readFileSync(path) } } })).status()).toBe(201)
			}
			await page.goto(`/apps/deliver/versions/${versionId}`)
			const reviewer = await visitor.newPage()
			await reviewer.goto(`/apps/deliver/s/${link.token}/versions/${versionId}`)
			await reviewer.locator('#deliver-reviewer-name').fill('Mara')
			await reviewer.getByRole('button', { name: 'Start reviewing' }).click()
			for (const on of [page, reviewer]) {
				for (const [name, seconds] of [['moves.webm', 20], ['sounds.wav', 0.5]]) {
					const [tab] = await Promise.all([
						on.context().waitForEvent('page'),
						on.locator('.deliver-comment__attachments a').filter({ hasText: name }).click(),
					])
					const player = tab.locator('video, audio')
					await expect.poll(() => player.evaluate((media) => media.readyState)).toBe(4)
					await player.evaluate((media, to) => {
						media.pause()
						media.currentTime = to
					}, seconds)
					await expect.poll(() => player.evaluate((media) => media.seeking ? null : media.currentTime)).toBe(seconds)
					await tab.close()
				}
			}
		} finally {
			await visitor.close()
			await api.delete(`${ocs}/comments/${comment.id}?format=json`)
			await api.delete(`${ocs}/links/${link.id}?format=json`)
			await api.dispose()
		}
	})

	test('filters the Comment list by who wrote, attachments and Drawing, sorts it by author, and so on a phone and a Review Link (#395)', async ({ playwright }) => {
		test.setTimeout(120000)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const mate = await playwright.request.newContext({ baseURL: URL, httpCredentials: { username: MATE, password: MATE_PASSWORD, send: 'always' }, extraHTTPHeaders: ocsHeaders })
		const name = 'deliver-e2e-filter-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${name}`
		await api.fetch(dav, { method: 'MKCOL' })
		expect((await api.fetch(`${dav}/clip.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		expect((await api.post('/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json', { form: { path: `/${name}`, shareType: 0, shareWith: MATE, permissions: 17 } })).ok()).toBe(true)
		const { id } = (await (await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav), autoIntake: true } })).json()).ocs.data
		const contexts = []
		try {
			const version = (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)).json()).ocs.data.assets[0].versions[0].id
			const post = async (as, data) => (await (await as.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${version}/comments?format=json`, { data })).json()).ocs.data
			// The mate's Comment comes first on the timeline, with a file; the Member's two after it, one with a Drawing and one the mate replied to
			const withFile = await post(mate, { inFrame: 0, body: 'mate with file' })
			expect((await mate.post(`/ocs/v2.php/apps/deliver/api/v1/comments/${withFile.id}/attachments?format=json`, { multipart: { file: { name: 'still.png', mimeType: 'image/png', buffer: Buffer.from('not really a picture') } } })).ok()).toBe(true)
			const plain = await post(api, { inFrame: 1, body: 'mine plain' })
			await post(api, { inFrame: 2, body: 'mine drawn', annotation: [{ tool: 'box', color: '#ff0000', points: [[0.1, 0.1], [0.5, 0.5]] }] })
			await post(mate, { inFrame: 1, body: 'mate replies', parentId: plain.id })

			const shown = (on) => on.locator('.deliver-comments__list > .deliver-comment').evaluateAll((all) => all.map((each) => each.querySelector('.deliver-comment__body')?.innerText.trim()))
			const filter = (on) => on.locator('button.deliver-comments__show, .deliver-comments__show button')
			const count = (on) => on.locator('.deliver-comments__count')

			await page.goto(`/apps/deliver/versions/${version}`)
			await expect.poll(() => shown(page)).toEqual(['mate with file', 'mine plain', 'mine drawn'])
			await expect(count(page)).toHaveCount(0)
			await filter(page).click()
			await expect(page.getByText('Written by', { exact: true })).toBeVisible()
			const desktop = await page.locator('[role^=menuitem]').evaluateAll((all) => all.filter((each) => each.checkVisibility())
				.map((each) => [each.getAttribute('role'), each.innerText.replace(/\s+/g, ' ').trim(), each.getAttribute('aria-checked')]))
			// Mark all as seen follows while the mate's Comments are Unseen
			expect(desktop.slice(0, 9).map(([role, text]) => [role, text])).toEqual([
				['menuitemradio', 'All Comments'],
				['menuitemradio', 'Unresolved'],
				['menuitemradio', 'Resolved'],
				['menuitemcheckbox', 'With attachments'],
				['menuitemcheckbox', 'With a drawing'],
				['menuitemcheckbox', 'Whole Asset'],
				['menuitemcheckbox', 'Internal'],
				['menuitemcheckbox', expect.stringMatching(/deliver-e2e$/)],
				['menuitemcheckbox', expect.stringMatching(/Mara Mate$/)],
			])
			// The on/offs leave the menu open and combine; the count says how many of all show, and All Comments is no longer ticked
			await page.getByRole('menuitemcheckbox', { name: 'With attachments' }).click()
			await expect.poll(() => shown(page)).toEqual(['mate with file'])
			await expect(page.getByRole('menuitemradio', { name: 'All Comments' })).toHaveAttribute('aria-checked', 'false')
			await expect(count(page)).toHaveText('1 of 3')
			await page.getByRole('menuitemcheckbox', { name: 'With a drawing' }).click()
			await expect(page.locator('.deliver-comments__empty')).toHaveText('No Comment matches.')
			await expect(count(page)).toHaveText('0 of 3')
			await page.getByRole('menuitemcheckbox', { name: 'With attachments' }).click()
			await expect.poll(() => shown(page)).toEqual(['mine drawn'])
			await expect(filter(page)).toHaveText('With a drawing')
			await page.getByRole('menuitemcheckbox', { name: 'With a drawing' }).click()
			// A person shows what they wrote and what they replied to
			await page.getByRole('menuitemcheckbox', { name: /Mara Mate$/ }).click()
			await expect.poll(() => shown(page)).toEqual(['mate with file', 'mine plain'])
			await expect(filter(page)).toHaveText('Mara Mate')
			await expect(count(page)).toHaveText('2 of 3')
			await page.keyboard.press('Escape')
			// By author, each one's in timeline order
			await page.getByRole('button', { name: 'Sort by: In timeline order' }).click()
			await page.getByRole('menuitemradio', { name: 'Author' }).click()
			await expect.poll(() => shown(page)).toEqual(['mine plain', 'mate with file'])
			// Unresolved joins the person; picked again it goes back to any state
			await filter(page).click()
			await page.getByRole('menuitemradio', { name: 'Unresolved' }).click()
			await expect(filter(page)).toHaveText('Unresolved, Mara Mate')
			await filter(page).click()
			await expect(page.getByRole('menuitemradio', { name: 'Unresolved' })).toHaveAttribute('aria-checked', 'true')
			await page.getByRole('menuitemradio', { name: 'Unresolved' }).click()
			await expect(filter(page)).toHaveText('Mara Mate')
			// All Comments takes every part off
			await filter(page).click()
			await page.getByRole('menuitemradio', { name: 'All Comments' }).click()
			await expect.poll(() => shown(page)).toEqual(['mine plain', 'mine drawn', 'mate with file'])
			await expect(filter(page)).toHaveText('All Comments')
			await expect(count(page)).toHaveCount(0)

			// On a phone the same entries in a sheet, whose on/offs leave it open
			const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
			contexts.push(phone)
			const small = await phone.newPage()
			await login(small)
			await small.goto(`/apps/deliver/versions/${version}`)
			const grabber = small.locator('.deliver-layout__grabber')
			await grabber.tap()
			await grabber.tap()
			await expect(small.locator('.deliver-layout--up')).toHaveCount(1)
			await filter(small).tap()
			const sheet = small.locator('.deliver-sheet').getByRole('dialog', { name: 'Filter' })
			await expect(sheet).toBeVisible()
			await expect(sheet.getByText('Written by', { exact: true })).toBeVisible()
			const onPhone = await small.locator('[role^=menuitem]').evaluateAll((all) => all.filter((each) => each.checkVisibility())
				.map((each) => [each.getAttribute('role'), each.innerText.replace(/\s+/g, ' ').trim(), each.getAttribute('aria-checked')]))
			expect(onPhone.slice(0, 9)).toEqual(desktop.slice(0, 9))
			await small.getByRole('menuitemcheckbox', { name: 'With attachments' }).tap()
			await expect(small.getByRole('menuitemcheckbox', { name: 'With attachments' })).toHaveAttribute('aria-checked', 'true')
			await expect(small.getByRole('menuitemradio', { name: 'All Comments' })).toHaveAttribute('aria-checked', 'false')
			await expect(sheet).toBeVisible()
			await small.keyboard.press('Escape')
			await expect(sheet).toHaveCount(0)
			await expect.poll(() => shown(small)).toEqual(['mate with file'])
			await expect(filter(small)).toHaveText('With attachments')
			await filter(small).tap()
			await small.getByRole('menuitemradio', { name: 'All Comments' }).tap()
			await expect(sheet).toHaveCount(0)
			await expect.poll(() => shown(small)).toEqual(['mate with file', 'mine plain', 'mine drawn'])
			await expect(filter(small)).toHaveText('All Comments')

			// A Reviewer on a Review Link filters by the Members, and they by the Reviewer
			const link = (await (await api.post(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}/links?format=json`)).json()).ocs.data
			const visitor = await browser.newContext({ baseURL: BROWSER_URL })
			contexts.push(visitor)
			const reviewer = await visitor.newPage()
			await reviewer.goto(`/apps/deliver/s/${link.token}/versions/${version}`)
			await reviewer.locator('#deliver-reviewer-name').fill('Rita')
			await reviewer.getByRole('button', { name: 'Start reviewing' }).click()
			await reviewer.locator('#deliver-comment-body').fill('from the client')
			await reviewer.locator('.deliver-comments__form button[title="Send (Enter)"]').click()
			await expect.poll(() => shown(reviewer)).toEqual(['mate with file', 'from the client', 'mine plain', 'mine drawn'])
			await filter(reviewer).click()
			await reviewer.getByRole('menuitemcheckbox', { name: /Rita$/ }).click()
			await reviewer.getByRole('menuitemcheckbox', { name: /deliver-e2e$/ }).click()
			await expect.poll(() => shown(reviewer)).toEqual(['from the client', 'mine plain', 'mine drawn'])
			await expect(filter(reviewer)).toHaveText('2 people')
			await expect(reviewer.getByRole('menuitemradio', { name: 'All Comments' })).toHaveAttribute('aria-checked', 'false')
			await reviewer.getByRole('menuitemradio', { name: 'All Comments' }).click()
			await expect.poll(() => shown(reviewer)).toEqual(['mate with file', 'from the client', 'mine plain', 'mine drawn'])
			await expect(filter(reviewer)).toHaveText('All Comments')
			await page.reload()
			await filter(page).click()
			await page.getByRole('menuitemcheckbox', { name: /Rita$/ }).click()
			await expect.poll(() => shown(page)).toEqual(['from the client'])
		} finally {
			await Promise.all(contexts.map((each) => each.close()))
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
			await mate.dispose()
		}
	})

	test('shows every Drawing on the Frame at once, the selected Comment\'s on top, as the list\'s filter shows them, on a video and a still (#391)', async ({ playwright }) => {
		test.setTimeout(120000)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const ocs = '/ocs/v2.php/apps/deliver/api/v1'
		const name = 'deliver-e2e-drawings-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${name}`
		const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
		await api.fetch(dav, { method: 'MKCOL' })
		expect((await api.fetch(`${dav}/clip.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		expect((await api.fetch(`${dav}/board.png`, { method: 'PUT', data: pixel })).status()).toBe(201)
		const { id } = (await (await api.post(`${ocs}/projects?format=json`, { data: { folderId: await fileId(api, dav), autoIntake: true } })).json()).ocs.data
		try {
			const assets = (await (await api.get(`${ocs}/projects/${id}?format=json`)).json()).ocs.data.assets
			const [video, still] = ['clip', 'board'].map((each) => assets.find((asset) => asset.name === each).versions[0].id)
			const post = async (version, data) => (await (await api.post(`${ocs}/versions/${version}/comments?format=json`, { data })).json()).ocs.data
			const shape = (tool, color) => [{ tool, color, points: [[0.2, 0.2], [0.6, 0.6]] }]
			// Two on Frame 10, a Range around it, and a resolved one there too
			await post(video, { inFrame: 10, body: 'red box', annotation: shape('box', '#ff0000') })
			await post(video, { inFrame: 10, body: 'blue arrow', annotation: shape('arrow', '#0000ff') })
			await post(video, { inFrame: 5, outFrame: 20, body: 'green range', annotation: shape('box', '#00ff00') })
			const done = await post(video, { inFrame: 10, body: 'yellow done', annotation: shape('box', '#ffff00') })
			expect((await api.put(`${ocs}/comments/${done.id}/resolved?format=json`, { data: { resolved: true } })).ok()).toBe(true)

			const drawings = page.locator('.deliver-drawing__shapes')
			const strokes = () => drawings.evaluateAll((all) => all.map((each) => [each.querySelector('path').getAttribute('stroke'), each.classList.contains('deliver-drawing__shapes--faded')]))
			await page.goto(`/apps/deliver/versions/${video}`)
			// Going to the blue one's Frame selects it: every Drawing there shows, in timeline order but the resolved one's, the blue one on top and the others stepped back
			await page.locator('.deliver-comment').filter({ hasText: 'blue arrow' }).locator('.deliver-comment__anchor').click()
			await expect.poll(strokes).toEqual([['#00ff00', true], ['#ff0000', true], ['#0000ff', false]])
			await expect(drawings.first()).toHaveCSS('opacity', '0.45')
			await expect(drawings.last()).toHaveCSS('opacity', '1')
			// The list shows the resolved ones alone: so does the picture, but for the selected one
			await page.locator('button.deliver-comments__show, .deliver-comments__show button').click()
			await page.getByRole('menuitemradio', { name: 'Resolved', exact: true }).click()
			await expect.poll(strokes).toEqual([['#ffff00', true], ['#0000ff', false]])
			await page.locator('button.deliver-comments__show, .deliver-comments__show button').click()
			await page.getByRole('menuitemradio', { name: 'All Comments' }).click()
			await expect.poll(strokes).toEqual([['#00ff00', true], ['#ff0000', true], ['#0000ff', false]])
			// Drawing a new one, the picture is the person's own
			await page.getByRole('button', { name: 'Draw on the picture' }).click()
			await expect(drawings).toHaveCount(0)

			// A still has every Comment on its one Frame: those the list shows draw at once, and Show the drawing puts one on top
			await post(still, { inFrame: 0, body: 'still red', annotation: shape('box', '#ff0000') })
			await post(still, { inFrame: 0, body: 'still blue', annotation: shape('arrow', '#0000ff') })
			const old = await post(still, { inFrame: 0, body: 'still done', annotation: shape('box', '#ffff00') })
			expect((await api.put(`${ocs}/comments/${old.id}/resolved?format=json`, { data: { resolved: true } })).ok()).toBe(true)
			await page.goto(`/apps/deliver/versions/${still}`)
			await expect(page.locator('.deliver-still')).toBeVisible()
			await expect.poll(strokes).toEqual([['#ff0000', false], ['#0000ff', false]])
			await page.locator('.deliver-comment').filter({ hasText: 'still red' }).getByRole('button', { name: 'Show the drawing' }).click()
			await expect.poll(strokes).toEqual([['#0000ff', true], ['#ff0000', false]])
			// Resolving the selected one lets go of it: its Drawing leaves, and the open one is no longer stepped back
			await page.locator('.deliver-comment').filter({ hasText: 'still red' }).getByRole('button', { name: 'Mark as resolved' }).click()
			await expect.poll(strokes).toEqual([['#0000ff', false]])
			// Resolving another leaves the selection where it was: the button's click is not a click on the Comment
			await page.locator('.deliver-comment').filter({ hasText: 'still red' }).getByRole('button', { name: 'Show the drawing' }).click()
			await page.locator('.deliver-comment').filter({ hasText: 'still blue' }).getByRole('button', { name: 'Mark as resolved' }).click()
			await expect(page.locator('.deliver-comment').filter({ hasText: 'still blue' })).toHaveClass(/deliver-comment--resolved/)
			await expect.poll(strokes).toEqual([['#ff0000', false]])
			await expect(page.locator('.deliver-comment').filter({ hasText: 'still red' })).toHaveClass(/deliver-comment--selected/)
		} finally {
			await api.delete(`${ocs}/projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})

	test('zooms a video and a still with + and −, 0 and T, Ctrl and the wheel at the pointer and the buttons over the picture, drags it once zoomed without playing, draws on it zoomed, and fits again on the next Asset and on a Review Link (story 207)', async ({ playwright }) => {
		test.setTimeout(120000)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const ocs = '/ocs/v2.php/apps/deliver/api/v1'
		const name = 'deliver-e2e-zoom-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${name}`
		const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
		await api.fetch(dav, { method: 'MKCOL' })
		expect((await api.fetch(`${dav}/a-clip.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		expect((await api.fetch(`${dav}/b-clip.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		expect((await api.fetch(`${dav}/c-board.png`, { method: 'PUT', data: pixel })).status()).toBe(201)
		const { id } = (await (await api.post(`${ocs}/projects?format=json`, { data: { folderId: await fileId(api, dav), autoIntake: true } })).json()).ocs.data
		const contexts = []
		try {
			const assets = (await (await api.get(`${ocs}/projects/${id}?format=json`)).json()).ocs.data.assets
			const [first, still] = ['a-clip', 'c-board'].map((each) => assets.find((asset) => asset.name === each).versions[0].id)
			await page.goto(`/apps/deliver/versions/${first}`)
			const video = page.locator('video.deliver-player__video')
			await expect(video).toHaveJSProperty('readyState', 4)
			await page.locator('.deliver-review__title').click()
			const zoom = page.locator('.deliver-player__zoom')
			const pill = page.getByRole('group', { name: 'Zoom' })
			const scale = async () => (await zoomOf(zoom)).scale

			// + and − step through the zoom, the flash and the buttons over the picture say how far; 0 and T fit it again
			await page.keyboard.press('+')
			await expect(page.locator('.deliver-player__flash')).toHaveText('Zoom 150 %')
			await expect(pill.locator('.deliver-zoom__fit')).toHaveText('150 %')
			for (const expected of [2, 3, 4, 4]) {
				await page.keyboard.press('+')
				await expect.poll(scale).toBeCloseTo(expected)
			}
			await expect(pill.getByRole('button', { name: 'Zoom in (+)' })).toBeDisabled()
			await page.keyboard.press('-')
			await expect.poll(scale).toBeCloseTo(3)
			await page.keyboard.press('0')
			await expect.poll(scale).toBe(1)
			await expect(page.locator('.deliver-player__flash')).toHaveText('Zoom 100 %')
			await expect(pill).toHaveCount(0)
			await page.keyboard.press('+')
			await page.keyboard.press('+')
			await expect.poll(scale).toBeCloseTo(2)
			await page.keyboard.press('t')
			await expect.poll(scale).toBe(1)
			await expect(video).toHaveJSProperty('paused', true)

			// The buttons over the picture zoom too and play nothing
			await page.keyboard.press('+')
			await pill.getByRole('button', { name: 'Zoom in (+)' }).click()
			await expect.poll(scale).toBeCloseTo(2)
			await pill.getByRole('button', { name: 'Zoom out (−)' }).click()
			await expect.poll(scale).toBeCloseTo(1.5)
			await expect(pill.getByRole('button', { name: '150 %, fit (0)' })).toHaveAttribute('title', 'Fit (0)')
			await pill.getByRole('button', { name: '150 %, fit (0)' }).click()
			await expect.poll(scale).toBe(1)
			await expect(pill).toHaveCount(0)
			await expect(video).toHaveJSProperty('paused', true)

			// Ctrl and the wheel zoom around the pointer: the point under it stays; the wheel alone zooms nothing
			const stage = await page.locator('.deliver-player__stage').boundingBox()
			const at = { x: stage.x + stage.width * 0.75, y: stage.y + stage.height * 0.25 }
			await page.mouse.move(at.x, at.y)
			await page.mouse.wheel(0, -100)
			await page.waitForTimeout(200)
			expect(await scale()).toBe(1)
			await page.keyboard.down('Control')
			await page.mouse.wheel(0, -100)
			await page.keyboard.up('Control')
			await expect.poll(scale).toBeGreaterThan(1.1)
			const wheeled = await zoomOf(zoom)
			const point = { x: stage.width * 0.25, y: -stage.height * 0.25 }
			expect(wheeled.x).toBeCloseTo(point.x - point.x * wheeled.scale, 0)
			expect(wheeled.y).toBeCloseTo(point.y - point.y * wheeled.scale, 0)
			await page.keyboard.down('Control')
			for (let turn = 0; turn < 12; turn++) {
				await page.mouse.wheel(0, 100)
			}
			await page.keyboard.up('Control')
			await expect.poll(() => zoomOf(zoom)).toEqual({ scale: 1, x: 0, y: 0 })

			// Zoomed, the mouse grabs the picture and drags it within its frame; letting go plays nothing, a click without moving still does
			await page.keyboard.press('+')
			await page.keyboard.press('+')
			await expect(video).toHaveCSS('cursor', 'grab')
			const middle = { x: stage.x + stage.width / 2, y: stage.y + stage.height / 2 }
			await page.mouse.move(middle.x, middle.y)
			await page.mouse.down()
			await page.mouse.move(middle.x - 30, middle.y - 15, { steps: 3 })
			await page.mouse.move(middle.x - 60, middle.y - 30, { steps: 3 })
			await expect(video).toHaveCSS('cursor', 'grabbing')
			await page.mouse.up()
			expect(await zoomOf(zoom)).toEqual({ scale: 2, x: -60, y: -30 })
			await page.waitForTimeout(DOUBLE_TAP_MS)
			await expect(video).toHaveJSProperty('paused', true)
			// Dragged all across, the picture stops at its edge
			await page.mouse.move(stage.x + stage.width - 2, middle.y)
			await page.mouse.down()
			await page.mouse.move(stage.x + 2, middle.y, { steps: 6 })
			await page.mouse.up()
			expect((await zoomOf(zoom)).x).toBeCloseTo(-stage.width / 2, 0)
			await expect(video).toHaveJSProperty('paused', true)
			await page.mouse.click(middle.x, middle.y)
			await expect(video).toHaveJSProperty('paused', false)
			await page.keyboard.press('k')
			await expect(video).toHaveJSProperty('paused', true)

			// A press at the picture's foot let go 3 px further on the controls, short of a pan, ends there: the mouse moving over the picture after it moves nothing
			const before = await zoomOf(zoom)
			await page.mouse.move(middle.x, stage.y + stage.height - 1)
			await page.mouse.down()
			await page.mouse.move(middle.x, stage.y + stage.height + 2)
			await page.mouse.up()
			await page.mouse.move(middle.x + 80, middle.y - 40, { steps: 5 })
			await page.mouse.move(middle.x - 80, middle.y + 40, { steps: 5 })
			expect(await zoomOf(zoom)).toEqual(before)
			await page.mouse.click(middle.x, middle.y)
			await expect(video).toHaveJSProperty('paused', false)
			await page.keyboard.press('k')
			await expect(video).toHaveJSProperty('paused', true)

			// A smaller stage keeps the zoomed picture within it
			await page.setViewportSize({ width: 1100, height: 680 })
			await expect.poll(async () => (await page.locator('.deliver-player__stage').boundingBox()).width).toBeLessThan(stage.width)
			const smaller = await page.locator('.deliver-player__stage').boundingBox()
			await expect.poll(async () => (await zoomOf(zoom)).x).toBeCloseTo(-smaller.width / 2, 0)
			await page.setViewportSize({ width: 1280, height: 720 })
			await expect.poll(async () => (await page.locator('.deliver-player__stage').boundingBox()).width).toBeCloseTo(stage.width, 0)

			// The next Asset opens fitted
			await page.locator('.deliver-review__title').click()
			await page.keyboard.press(']')
			await expect(page).toHaveURL(new RegExp(`/versions/(?!${first}\\b)\\d+`))
			await expect(video).toHaveJSProperty('readyState', 4)
			await expect.poll(scale).toBe(1)
			await expect(pill).toHaveCount(0)

			// Drawing on the zoomed picture puts the stroke where the pen is, and pans nothing
			await page.keyboard.press('+')
			await page.keyboard.press('+')
			await page.keyboard.press('p')
			await expect(pill).toHaveCount(0)
			await expect(page.locator('.deliver-drawing--editing')).toHaveCSS('cursor', 'crosshair')
			await page.mouse.move(middle.x - 20, middle.y + 10)
			await page.mouse.down()
			await page.mouse.move(middle.x + 20, middle.y + 10, { steps: 8 })
			await page.mouse.up()
			const stroke = await page.locator('.deliver-drawing path').boundingBox()
			// Its box takes in the line's width, 4 px zoomed to 8
			expect(Math.abs(stroke.x + stroke.width / 2 - middle.x)).toBeLessThan(1)
			expect(Math.abs(stroke.y + stroke.height / 2 - (middle.y + 10))).toBeLessThan(1)
			expect(Math.abs(stroke.width - 48)).toBeLessThan(2)
			expect(await zoomOf(zoom)).toEqual({ scale: 2, x: 0, y: 0 })
			await page.keyboard.press('Control+z')
			await page.keyboard.press('Escape')

			// A still zooms the same way, on a Review Link too
			const link = (await (await api.post(`${ocs}/projects/${id}/links?format=json`)).json()).ocs.data
			const visitor = await browser.newContext({ baseURL: BROWSER_URL })
			contexts.push(visitor)
			const reviewer = await visitor.newPage()
			await reviewer.goto(`/apps/deliver/s/${link.token}/versions/${still}`)
			const picture = reviewer.locator('.deliver-still__zoom')
			const shown = await reviewer.locator('.deliver-still__stage').boundingBox()
			const centre = { x: shown.x + shown.width / 2, y: shown.y + shown.height / 2 }
			await reviewer.mouse.click(centre.x, centre.y)
			await reviewer.keyboard.press('+')
			await expect.poll(async () => (await zoomOf(picture)).scale).toBeCloseTo(1.5)
			await expect(reviewer.getByRole('group', { name: 'Zoom' }).locator('.deliver-zoom__fit')).toHaveText('150 %')
			await reviewer.keyboard.press('+')
			await expect(picture).toHaveCSS('cursor', 'grab')
			await reviewer.mouse.move(centre.x, centre.y)
			await reviewer.mouse.down()
			await reviewer.mouse.move(centre.x + 40, centre.y + 20, { steps: 4 })
			await reviewer.mouse.up()
			expect(await zoomOf(picture)).toEqual({ scale: 2, x: 40, y: 20 })
			await reviewer.keyboard.press('0')
			await expect.poll(() => zoomOf(picture)).toEqual({ scale: 1, x: 0, y: 0 })
			await reviewer.mouse.move(shown.x + shown.width * 0.25, centre.y)
			await reviewer.keyboard.down('Control')
			await reviewer.mouse.wheel(0, -100)
			await reviewer.keyboard.up('Control')
			await expect.poll(async () => (await zoomOf(picture)).scale).toBeGreaterThan(1.1)
			expect((await zoomOf(picture)).x).toBeGreaterThan(0)
			await reviewer.keyboard.press('t')
			await expect.poll(() => zoomOf(picture)).toEqual({ scale: 1, x: 0, y: 0 })
			await expect(reviewer.getByRole('group', { name: 'Zoom' })).toHaveCount(0)
		} finally {
			await Promise.all(contexts.map((each) => each.close()))
			await api.delete(`${ocs}/projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})

	test('a Comment about the whole Asset stands at the top of the list without a circle, from a desktop and from a Reviewer on a phone (#398)', async ({ playwright }) => {
		test.setTimeout(120000)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const name = 'deliver-e2e-whole-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${name}`
		await api.fetch(dav, { method: 'MKCOL' })
		expect((await api.fetch(`${dav}/clip.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		const { id } = (await (await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav), autoIntake: true } })).json()).ocs.data
		const contexts = []
		try {
			const version = (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)).json()).ocs.data.assets[0].versions[0].id
			await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${version}/comments?format=json`, { data: { inFrame: 0, body: 'on the first frame' } })
			const listed = async () => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/versions/${version}/comments?format=json`)).json()).ocs.data.comments
				.map((comment) => [comment.inFrame, comment.body, comment.author.name])
			const shown = (on) => on.locator('.deliver-comments__list > .deliver-comment').evaluateAll((all) => all.map((each) => each.querySelector('.deliver-comment__body')?.innerText.trim()))
			const headings = (on) => on.locator('.deliver-comments__group').allInnerTexts()

			// The switch beside the Range button: the chip says so, and no Drawing or Range is offered meanwhile
			await page.goto(`/apps/deliver/versions/${version}`)
			await expect.poll(() => shown(page)).toEqual(['on the first frame'])
			await expect(headings(page)).resolves.toEqual([])
			// The switch in the Comment field, not the list's heading of the same name, which folds its group away
			const whole = page.locator('.deliver-comments__form').getByRole('button', { name: 'About the whole Asset' })
			await whole.click()
			await expect(page.locator('.deliver-comments__anchor')).toHaveText('Whole Asset')
			await expect(page.getByRole('button', { name: 'Start a Range here' })).toHaveCount(0)
			await expect(page.getByRole('button', { name: 'Draw on the picture' })).toHaveCount(0)
			await page.locator('#deliver-comment-body').fill('fine overall, sound too low')
			await page.locator('.deliver-comments__form button[title="Send (Enter)"]').click()
			await expect.poll(() => shown(page)).toEqual(['fine overall, sound too low', 'on the first frame'])
			expect(await headings(page)).toEqual(['About the whole Asset', 'On the timeline'])
			await expect(page.locator('.deliver-comment').filter({ hasText: 'sound too low' }).locator('.deliver-comment__anchor')).toHaveText('Whole Asset')
			// One circle, the Frame's; the switch is off again for the next Comment
			await expect(page.locator('.deliver-player__circle')).toHaveCount(1)
			await expect(page.locator('.deliver-comments__anchor')).not.toHaveText('Whole Asset')
			expect(await listed()).toEqual([[null, 'fine overall, sound too low', USER], [0, 'on the first frame', USER]])
			// A Range marked with I and O is about its passage: the switch goes off
			await whole.click()
			await expect(page.locator('.deliver-comments__anchor')).toHaveText('Whole Asset')
			await page.locator('.deliver-review__title').click()
			await page.keyboard.press('i')
			await expect(whole).toHaveAttribute('aria-pressed', 'false')
			await expect(page.locator('.deliver-comments__anchor')).not.toHaveText('Whole Asset')
			await page.keyboard.press('o')
			await page.locator('.deliver-comments__actions').getByRole('button', { name: 'Clear the Range', exact: true }).click()
			await expect(whole).toHaveAttribute('aria-pressed', 'false')
			// A Drawing begun with P belongs to its Frame too: the switch goes off, and the Comment keeps both, at the
			// Frame on screen now, not where the player stood when the text was typed
			await page.keyboard.press('Home')
			await whole.click()
			await page.locator('#deliver-comment-body').fill('this corner')
			await expect(page.locator('.deliver-comments__anchor')).toHaveText('Whole Asset')
			await page.locator('.deliver-review__title').click()
			for (let i = 0; i < 20; i++) {
				await page.keyboard.press('ArrowRight')
			}
			await expect(page.locator('.deliver-player__timecode')).toContainText('00:00:00:20')
			await page.keyboard.press('p')
			await expect(page.locator('.deliver-comments__anchor')).toHaveText('00:00:00:20')
			const stage = await page.locator('.deliver-player__stage').boundingBox()
			await page.mouse.move(stage.x + stage.width * 0.4, stage.y + stage.height * 0.4)
			await page.mouse.down()
			await page.mouse.move(stage.x + stage.width * 0.6, stage.y + stage.height * 0.5, { steps: 8 })
			await page.mouse.up()
			await expect(page.locator('.deliver-comments__drawn')).toHaveText('1 shape drawn')
			await page.locator('.deliver-comments__form button[title="Send (Enter)"]').click()
			const drawn = page.locator('.deliver-comment').filter({ hasText: 'this corner' })
			await expect(drawn).toBeVisible()
			const kept = (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/versions/${version}/comments?format=json`)).json()).ocs.data.comments.find((comment) => comment.body === 'this corner')
			expect(kept.inFrame).toBe(20)
			expect(kept.annotation).not.toBeNull()
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/comments/${kept.id}?format=json`)
			await page.goto(`/apps/deliver/versions/${version}`)
			await expect.poll(() => shown(page)).toEqual(['fine overall, sound too low', 'on the first frame'])
			// It stays at the top in another order
			await page.getByRole('button', { name: 'Sort by: In timeline order' }).click()
			await page.getByRole('menuitemradio', { name: 'Newest first' }).click()
			await expect.poll(() => shown(page)).toEqual(['fine overall, sound too low', 'on the first frame'])

			// A Reviewer on a phone switches it on in the composer's menu
			const link = (await (await api.post(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}/links?format=json`)).json()).ocs.data
			const guest = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
			contexts.push(guest)
			const reviewer = await guest.newPage()
			await reviewer.goto(`/apps/deliver/s/${link.token}/versions/${version}`)
			await reviewer.locator('#deliver-reviewer-name').fill('Pia')
			await reviewer.getByRole('button', { name: 'Start reviewing' }).tap()
			await expect(reviewer.locator('.deliver-comments__gate')).toHaveCount(0)
			await reviewer.getByRole('button', { name: 'Comment options' }).tap()
			await reviewer.getByRole('menuitemcheckbox', { name: 'About the whole Asset' }).tap()
			await expect(reviewer.locator('.deliver-comments__anchor')).toHaveText('Whole Asset')
			await reviewer.locator('#deliver-comment-body').fill('love it')
			await reviewer.getByRole('button', { name: 'Send (Enter)' }).tap()
			await expect(reviewer.locator('.deliver-comment').filter({ hasText: 'love it' })).toContainText('Pia')
			await expect.poll(listed).toEqual([[null, 'fine overall, sound too low', USER], [null, 'love it', 'Pia'], [0, 'on the first frame', USER]])
			await expect(reviewer.locator('.deliver-player__circle')).toHaveCount(1)
		} finally {
			await Promise.all(contexts.map((each) => each.close()))
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})

	test('compares two Versions in step', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		expect((await api.fetch(`/remote.php/dav/files/${USER}/${folder}/clip_v2.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		const project = await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json()
		await api.dispose()
		const stack = project.ocs.data.assets[0].versions
		expect(stack).toHaveLength(2)

		await page.goto(`/apps/deliver/compare/${stack[1].id}/${stack[0].id}`)
		const videos = page.locator('.deliver-compare video')
		await expect(videos).toHaveCount(2)
		await expect(videos.first()).toHaveJSProperty('readyState', 4)
		await page.locator('.deliver-layout__bar h2').click()
		await page.keyboard.press('ArrowRight')
		await page.keyboard.press('ArrowRight')
		await expect(page.locator('.deliver-compare__timecode')).toContainText('00:00:00:02')
		// B follows A to the same Frame
		const times = await videos.evaluateAll((all) => all.map((video) => video.currentTime))
		expect(times[1]).toBeCloseTo(times[0], 3)

		await page.getByRole('radio', { name: 'Wipe' }).click()
		await expect(page.locator('.deliver-compare__handle')).toBeVisible()

		// On a phone half the height of the sheet leaves Compare's controls, taller than the player's one row, their room
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
		const touchPage = await phone.newPage()
		await login(touchPage)
		await touchPage.goto(`/apps/deliver/compare/${stack[1].id}/${stack[0].id}`)
		await touchPage.locator('.deliver-layout__grabber').tap()
		await expect(touchPage.locator('.deliver-layout--middle')).toHaveCount(1)
		expect((await touchPage.locator('.deliver-layout__main').boundingBox()).height).toBeCloseTo(390 * 9 / 16 + 136.5, 0)
		await phone.close()
	})

	test('on a phone at half height the layout keeps its height through a step to the next Asset, loading or still', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const dav = `/remote.php/dav/files/${USER}/${folder}`
		const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
		expect((await api.fetch(`${dav}/clip2.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		expect((await api.fetch(`${dav}/clip3.png`, { method: 'PUT', data: pixel })).status()).toBe(201)
		const project = await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json()
		await api.dispose()
		const first = project.ocs.data.assets.find((asset) => asset.name === 'clip').versions[0].id

		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
		const touchPage = await phone.newPage()
		await login(touchPage)
		// Each Asset's own load is held back, so that the stage stands empty for a while
		await touchPage.route(/\/versions\/\d+(\?|$)/, async (route) => {
			if (route.request().method() === 'GET' && route.request().resourceType() !== 'document') {
				await new Promise((resolve) => setTimeout(resolve, 1500))
			}
			await route.fallback()
		})
		await touchPage.goto(`/apps/deliver/versions/${first}`)
		await touchPage.locator('.deliver-layout__grabber').tap()
		await expect(touchPage.locator('.deliver-layout--middle')).toHaveCount(1)
		await expect(touchPage.locator('.deliver-player, .deliver-still')).toHaveCount(1)
		const main = touchPage.locator('.deliver-layout__main')
		const height = (await main.boundingBox()).height
		// Sampled in the page, every frame, while the next Assets load and show
		await touchPage.evaluate(() => {
			window.deliverHeights = new Set()
			const watch = () => {
				window.deliverHeights.add(Math.round(document.querySelector('.deliver-layout__main').getBoundingClientRect().height * 10))
				requestAnimationFrame(watch)
			}
			watch()
		})
		const next = async () => {
			await touchPage.getByRole('button', { name: 'More' }).tap()
			await touchPage.getByRole('menuitem', { name: 'Next Asset' }).tap()
		}
		await next()
		await expect(touchPage.locator('.deliver-player, .deliver-still')).toHaveCount(0)
		await expect(touchPage.locator('.deliver-player, .deliver-still')).toHaveCount(1)
		await next()
		await expect(touchPage.locator('.deliver-player, .deliver-still')).toHaveCount(0)
		await expect(touchPage.locator('.deliver-still')).toHaveCount(1)
		const heights = await touchPage.evaluate(() => [...window.deliverHeights])
		expect(heights).toEqual([Math.round(height * 10)])
		await phone.close()

		const cleanup = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const left = await (await cleanup.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json()
		for (const name of ['clip2', 'clip3']) {
			const { id } = left.ocs.data.assets.find((asset) => asset.name === name)
			expect((await cleanup.delete(`/ocs/v2.php/apps/deliver/api/v1/assets/${id}/files?format=json`)).ok()).toBe(true)
		}
		await cleanup.dispose()
	})

	test('on a phone: stacked, by touch, and a Reviewer comments on a Range', async ({ playwright }) => {
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
		const page = await phone.newPage()
		await login(page)
		await page.goto(`/apps/deliver/projects/${projectId}`)
		// A card's menu has a button of its own on a phone, with the Due Date in its head (#342)
		const clip = page.locator('.deliver-card', { hasText: 'clip' })
		await clip.locator('.deliver-card__more').tap()
		await page.getByRole('button', { name: /^Set a Due Date$|^Due |^Was due/ }).tap()
		await page.locator('.deliver-sheet').getByLabel('Due Date', { exact: true }).fill('2030-02-20')
		await expect(clip.locator('.deliver-due')).toContainText('20')
		await page.keyboard.press('Escape')

		// The Version Stack is managed from the same menu, upright and sideways (#299)
		for (const viewport of [PHONE.viewport, { width: PHONE.viewport.height, height: PHONE.viewport.width }]) {
			await page.setViewportSize(viewport)
			await clip.locator('.deliver-card__more').tap()
			await page.getByRole('menuitem', { name: 'Manage Versions' }).tap()
			const stack = page.getByRole('dialog', { name: 'Versions of clip' })
			await expect(stack).toContainText('Version 1')
			// Nothing is dropped on a phone, so the dialog does not offer it
			await expect(stack).not.toContainText('Drop a file')
			await page.keyboard.press('Escape')
			await expect(stack).toBeHidden()
		}
		await page.setViewportSize(PHONE.viewport)

		await page.locator('.deliver-card__more').first().tap()
		await page.getByRole('menuitem', { name: 'Open', exact: true }).tap()
		await expect(page).toHaveURL(/\/versions\/\d+$/)
		const video = page.locator('video.deliver-player__video')
		await expect(video).toHaveJSProperty('readyState', 4)

		// Upright, only the field sits under the picture, without Nextcloud's header; the list pulls up in its place
		await expect(page.locator('#header')).toBeHidden()
		const stage = await page.locator('.deliver-player__stage').boundingBox()
		const panel = await page.locator('.deliver-layout__panel').boundingBox()
		expect(panel.y).toBeGreaterThanOrEqual(stage.y + stage.height)
		await expect(page.locator('.deliver-comments__head')).toBeHidden()
		// Halfway a 16:9 picture fits above the list, then the list takes its place
		const grabber = page.locator('.deliver-layout__grabber')
		await grabber.tap()
		await expect(page.locator('.deliver-layout--middle')).toHaveCount(1)
		await expect(page.locator('.deliver-comments__head')).toBeVisible()
		for (const width of [360, 393, 430, 440, 460, 390]) {
			await page.setViewportSize({ width, height: PHONE.viewport.height })
			await expect.poll(async () => (await page.locator('.deliver-player__stage').boundingBox()).height).toBeCloseTo(width * 9 / 16, 1)
		}
		await grabber.tap()
		await expect(page.locator('.deliver-layout--up')).toHaveCount(1)
		// A stroke down goes back a level at a time
		for (const level of ['middle', 'down']) {
			const box = await grabber.boundingBox()
			await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
			await page.mouse.down()
			await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 80)
			await page.mouse.up()
			await expect(page.locator(`.deliver-layout--${level}`)).toHaveCount(1)
		}

		// The controls are one row: Play and the time with the length on the left, the rest on the right
		const row = await page.locator('.deliver-player__controls').boundingBox()
		for (const control of [page.getByRole('button', { name: 'Play', exact: true }), page.locator('.deliver-player__time'), page.getByRole('button', { name: 'Fullscreen', exact: true })]) {
			const box = await control.boundingBox()
			expect(box.y + box.height).toBeLessThanOrEqual(row.y + row.height)
		}
		expect(row.height).toBeLessThan(50)
		await expect(page.locator('.deliver-player__time')).toHaveText('00:00:00:00 / 00:00:04:00')

		// A tap on the timeline seeks and leaves no thumbnail behind
		await page.locator('.deliver-player__timeline').tap()
		await page.waitForTimeout(300)
		await expect(page.locator('.deliver-player__hover')).toBeHidden()

		// A double tap on the right jumps ahead, a tap goes fullscreen
		const right = { x: stage.x + stage.width * 0.85, y: stage.y + stage.height / 2 }
		await page.touchscreen.tap(right.x, right.y)
		await page.touchscreen.tap(right.x, right.y)
		await expect(page.locator('.deliver-player__flash')).toContainText('+10')
		await page.waitForTimeout(700)
		// A tap beside the open menu only closes it, and the first of two makes no double tap
		const settings = page.getByRole('button', { name: 'Playback settings' })
		const tapBesideMenu = async (fullscreen) => {
			await settings.tap()
			await expect(page.getByRole('menuitem', { name: 'One Frame back' })).toBeVisible()
			await page.touchscreen.tap(10, right.y)
			await expect(page.getByRole('menuitem', { name: 'One Frame back' })).toBeHidden()
			await page.waitForTimeout(700)
			await expect(page.locator('.deliver-player--fullscreen')).toHaveCount(fullscreen)
		}
		await tapBesideMenu(0)
		await settings.tap()
		await expect(page.getByRole('menuitem', { name: 'One Frame back' })).toBeVisible()
		const standing = await page.locator('.deliver-player__time').textContent()
		await page.touchscreen.tap(10, right.y)
		await page.touchscreen.tap(10, right.y)
		// The second is a tap of its own
		await expect(page.locator('.deliver-player--fullscreen')).toHaveCount(1)
		await expect(page.locator('.deliver-player__time')).toHaveText(standing)
		// The menu shows in the browser's own fullscreen too
		expect(await page.evaluate(() => document.fullscreenElement !== null)).toBe(true)
		await tapBesideMenu(1)
		await settings.tap()
		const before = await page.locator('.deliver-player__time').textContent()
		await page.getByRole('menuitem', { name: 'One Frame back' }).tap()
		await expect(page.locator('.deliver-player__time')).not.toHaveText(before)
		await settings.tap()
		await expect(page.getByRole('menuitem', { name: 'One Frame back' })).toBeHidden()
		await page.waitForTimeout(700)
		await page.touchscreen.tap(stage.x + stage.width / 2, right.y)
		await expect(page.locator('.deliver-player--fullscreen')).toHaveCount(0)
		// Nor does it leave fullscreen where the player fills the window
		await page.evaluate(() => Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: false }))
		await page.getByRole('button', { name: 'Fullscreen', exact: true }).tap()
		await expect(page.locator('.deliver-player--filling')).toHaveCount(1)
		await tapBesideMenu(1)
		await page.getByRole('button', { name: 'Leave fullscreen' }).tap()
		await expect(page.locator('.deliver-player--fullscreen')).toHaveCount(0)

		// Sideways, the picture fills the window under a slim bar and the list opens beside it
		await page.setViewportSize({ width: PHONE.viewport.height, height: PHONE.viewport.width })
		await expect(page.locator('.deliver-layout__bar')).toBeVisible()
		await expect(page.locator('.deliver-layout__panel')).toBeHidden()
		await page.getByRole('button', { name: 'Show Comments' }).tap()
		await expect(page.locator('.deliver-comments__head')).toBeVisible()
		await phone.close()

		// A Reviewer on a phone: name first, then a Range by its button
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const link = (await (await api.post(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}/links?format=json`)).json()).ocs.data
		// Only the newest Version takes Comments on this link
		const project = await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json()
		const newest = project.ocs.data.assets.find((asset) => asset.versions.some((version) => version.id === versionId)).versions[0].id
		await api.dispose()
		const guest = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
		const reviewer = await guest.newPage()
		await reviewer.goto(`/apps/deliver/s/${link.token}/versions/${newest}`)
		await reviewer.locator('#deliver-reviewer-name').fill('Pia')
		await reviewer.getByRole('button', { name: 'Start reviewing' }).tap()
		await expect(reviewer.locator('.deliver-comments__gate')).toHaveCount(0)
		// The composer's tools sit in its menu
		const options = reviewer.getByRole('button', { name: 'Comment options' })
		await options.tap()
		await reviewer.getByRole('menuitem', { name: 'Start a Range here' }).tap()
		// Frame steps and skipping are in the player's menu, which stays open
		await reviewer.getByRole('button', { name: 'Playback settings' }).tap()
		await expect(reviewer.getByRole('menuitem', { name: 'Forward 10 seconds' })).toBeVisible()
		for (let i = 0; i < 3; i++) {
			await reviewer.getByRole('menuitem', { name: 'One Frame forward' }).tap()
		}
		await reviewer.keyboard.press('Escape')
		await options.tap()
		await reviewer.getByRole('menuitem', { name: 'End the Range here' }).tap()
		await expect(reviewer.locator('.deliver-comments__anchor')).toContainText('–')
		await reviewer.locator('#deliver-comment-body').fill('on the phone')
		await reviewer.getByRole('button', { name: 'Send (Enter)' }).tap()
		await expect(reviewer.locator('.deliver-comment').filter({ hasText: 'on the phone' })).toContainText('Pia')
		// Its circle is on the bar, alone or in a count with others of its place
		await expect(reviewer.locator('.deliver-player__circle').first()).toHaveText(/^(P|\d+)$/)
		await guest.close()
	})

	test('a Reviewer names themselves and comments through a Review Link', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const link = (await (await api.post(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}/links?format=json`)).json()).ocs.data
		// Only the newest Version takes Comments on this link
		const project = await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json()
		const newest = project.ocs.data.assets[0].versions[0].id
		await api.dispose()

		// A browser that has never been here
		const visitor = await browser.newContext({ baseURL: BROWSER_URL })
		const reviewer = await visitor.newPage()
		await reviewer.goto(`/apps/deliver/s/${link.token}/versions/${newest}`)
		// The name comes first, over the Comments; with an address come the mail wishes
		await expect(reviewer.locator('.deliver-comments__gate')).toBeVisible()
		await reviewer.locator('#deliver-reviewer-name').fill('Mara')
		await reviewer.locator('.deliver-comments__claim input[type=email]').fill('mara@example.test')
		await reviewer.getByText('New Versions').click()
		await reviewer.getByRole('button', { name: 'Start reviewing' }).click()
		await expect(reviewer.locator('.deliver-comments__gate')).toHaveCount(0)
		await reviewer.getByRole('button', { name: 'Reviewing as Mara' }).click()
		await expect(reviewer.getByRole('checkbox', { name: 'New Versions' })).toBeChecked()
		// One mail each at once, unless they choose a Digest (story 200)
		await expect(reviewer.getByRole('radio', { name: 'At once' })).toBeChecked()
		await reviewer.getByText('Daily', { exact: true }).click()
		await expect(reviewer.getByRole('radio', { name: 'Daily' })).toBeChecked()
		await expect(reviewer.getByRole('radio', { name: 'At once' })).not.toBeChecked()
		// Their Personal Link, to be Mara on another device (story 128)
		await reviewer.getByRole('button', { name: 'Copy Personal Link' }).click()
		await expect(reviewer.getByText('Personal Link copied', { exact: true })).toBeVisible()
		await reviewer.keyboard.press('Escape')
		await reviewer.locator('#deliver-comment-body').fill('from the client')
		await reviewer.locator('.deliver-comments__form button[title="Send (Enter)"]').click()
		await expect(reviewer.locator('.deliver-comment').filter({ hasText: 'from the client' })).toContainText('Mara')
		await visitor.close()
	})

	test('a resolved Comment keeps its full colour and shows a green tick, for a Member and on a Review Link', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const project = await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json()
		const newest = project.ocs.data.assets[0].versions[0].id
		const made = await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${newest}/comments?format=json`, { data: { inFrame: 3, body: 'done and green' } })
		const id = (await made.json()).ocs.data.id
		expect((await api.put(`/ocs/v2.php/apps/deliver/api/v1/comments/${id}/resolved?format=json`, { data: { resolved: true } })).ok()).toBe(true)
		const link = (await (await api.post(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}/links?format=json`)).json()).ocs.data
		// Whether the tick has the success colour of where it stands, light or dark. Nextcloud and its other apps bring
		// their own copies of the library's button styles, which may come after Deliver's (as on CI's server), so
		// Deliver's go first; the button eases into its new colour, hence the poll
		const green = async (locator) => {
			await locator.evaluate(() => document.head.prepend([...document.querySelectorAll('style')].find((each) => each.textContent.includes('deliver-comment__resolve--done'))))
			await expect.poll(() => locator.evaluate((element) => {
				const probe = document.createElement('span')
				probe.style.color = 'var(--color-success-text)'
				element.parentElement.append(probe)
				const success = getComputedStyle(probe).color
				probe.remove()
				const tick = getComputedStyle(element.querySelector('svg')).color
				return tick === success || `${tick}, not ${success}`
			})).toBe(true)
		}
		let visitor
		try {
			await page.goto(`/apps/deliver/versions/${newest}`)
			const item = page.locator('.deliver-comments__list > .deliver-comment').filter({ hasText: 'done and green' })
			await expect(item).toHaveClass(/deliver-comment--resolved/)
			await expect(item).toHaveCSS('opacity', '1')
			await green(item.getByRole('button', { name: 'Mark as unresolved' }))

			visitor = await browser.newContext({ baseURL: BROWSER_URL })
			const reviewer = await visitor.newPage()
			await reviewer.goto(`/apps/deliver/s/${link.token}/versions/${newest}`)
			await reviewer.locator('#deliver-reviewer-name').fill('Rita')
			await reviewer.getByRole('button', { name: 'Start reviewing' }).click()
			const seen = reviewer.locator('.deliver-comments__list > .deliver-comment').filter({ hasText: 'done and green' })
			await expect(seen).toHaveCSS('opacity', '1')
			await green(seen.locator('.deliver-comment__resolve--done'))
		} finally {
			await visitor?.close()
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/comments/${id}?format=json`)
			await api.dispose()
		}
	})

	test('a Member writes an Internal Comment that a Reviewer on the link never sees (#402)', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const name = 'deliver-e2e-internal-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${name}`
		await api.fetch(dav, { method: 'MKCOL' })
		expect((await api.fetch(`${dav}/clip.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		const { id } = (await (await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav) } })).json()).ocs.data
		let visitor
		try {
			const version = (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)).json()).ocs.data.assets[0].versions[0].id
			const link = (await (await api.post(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}/links?format=json`)).json()).ocs.data

			await page.goto(`/apps/deliver/versions/${version}`)
			await expect(page.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
			// Off at first; switched on, the field says so
			const field = page.locator('#deliver-comment-body')
			await field.fill('our cut is better')
			const internal = page.locator('.deliver-comments__internal-switch input')
			await expect(internal).not.toBeChecked()
			await page.locator('.deliver-comments__internal-switch').click()
			await expect(internal).toBeChecked()
			await expect(page.locator('.deliver-comments__box .deliver-comments__internal')).toHaveText('Internal')
			await page.locator('.deliver-comments__form button[title="Send (Enter)"]').click()
			const posted = page.locator('.deliver-comment').filter({ hasText: 'our cut is better' })
			await expect(posted.locator('.deliver-comment__internal')).toHaveText('Internal')
			// Each Comment decides for itself: the next one starts open
			await expect(internal).not.toBeChecked()
			await expect(page.locator('.deliver-comments__box .deliver-comments__internal')).toHaveCount(0)
			// Its Replies are internal too
			await posted.getByRole('button', { name: 'Reply' }).click()
			await expect(posted.getByPlaceholder('Write an internal Reply')).toBeVisible()
			await posted.getByRole('button', { name: 'Cancel' }).click()
			await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${version}/comments?format=json`, { data: { inFrame: 40, body: 'for the client' } })

			// An export carries it, unless the Export menu leaves Internal Comments out (#425)
			await page.getByRole('button', { name: 'Export' }).click()
			const csv = page.getByRole('menuitem', { name: 'CSV', exact: true })
			const exported = async () => (await page.request.get(await csv.getAttribute('href'))).text()
			expect(await exported()).toContain('our cut is better')
			await page.getByRole('menuitemcheckbox', { name: 'Without Internal Comments' }).click()
			await expect(csv).toHaveAttribute('href', /excludeInternal=1/)
			const without = await exported()
			expect(without).not.toContain('our cut is better')
			expect(without).toContain('for the client')
			await page.keyboard.press('Escape')

			visitor = await browser.newContext({ baseURL: BROWSER_URL })
			const reviewer = await visitor.newPage()
			await reviewer.goto(`/apps/deliver/s/${link.token}/versions/${version}`)
			await reviewer.locator('#deliver-reviewer-name').fill('Mara')
			await reviewer.getByRole('button', { name: 'Start reviewing' }).click()
			await expect(reviewer.locator('.deliver-comment').filter({ hasText: 'for the client' })).toBeVisible()
			await expect(reviewer.locator('.deliver-comment')).toHaveCount(1)
			await expect(reviewer.getByText('our cut is better')).toHaveCount(0)
			// One circle on the bar, and no switch to write one
			await expect(reviewer.locator('.deliver-player__circle')).toHaveCount(1)
			await expect(reviewer.locator('.deliver-comments__internal-switch')).toHaveCount(0)
		} finally {
			await visitor?.close()
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})

	test('the navigation lists a colleague\'s link and says who made it', async ({ playwright }) => {
		const mate = await playwright.request.newContext({ baseURL: URL, httpCredentials: { username: MATE, password: MATE_PASSWORD, send: 'always' }, extraHTTPHeaders: ocsHeaders })
		// Reading and resharing in Files is not Share in Deliver: the owner switches it on
		const owner = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const members = `/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}/members?format=json`
		expect((await mate.post(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}/links?format=json`)).status()).toBe(403)
		expect((await owner.put(members, { data: { type: 'user', principal: MATE, level: 'comment', share: true, approve: false } })).status()).toBe(200)
		const made = await mate.post(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}/links?format=json`, { data: { label: 'Colleague link' } })
		expect(made.status()).toBe(201)
		const link = (await made.json()).ocs.data
		await mate.put(`/ocs/v2.php/apps/deliver/api/v1/links/${link.id}?format=json`, { data: { label: 'Mara\'s link' } })
		try {
			await page.goto(`/apps/deliver/projects/${projectId}`)
			const theirs = page.locator('.app-navigation li').filter({ hasText: 'Mara\'s link' }).first()
			await expect(theirs).toContainText('Made by Mara Mate')
			// Their link, though, is not marked as made by someone else
			await page.locator('.app-navigation').getByRole('button', { name: 'Create Review Link' }).click()
			await expect(page.getByRole('dialog')).toBeVisible()
			await page.keyboard.press('Escape')
			await expect(page.locator('.app-navigation').getByText('Made by deliver-e2e', { exact: true })).toHaveCount(0)
		} finally {
			await mate.delete(`/ocs/v2.php/apps/deliver/api/v1/links/${link.id}?format=json`)
			await owner.delete(members + `&type=user&principal=${MATE}`)
			await mate.dispose()
			await owner.dispose()
		}
	})

	test('the Project settings list the Members and set what each may do', async ({ playwright }) => {
		const owner = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const api = `/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}`
		const listed = async () => (await (await owner.get(`${api}/members?format=json`)).json()).ocs.data.find((each) => each.id === MATE)
		try {
			await page.goto(`/apps/deliver/projects/${projectId}`)
			await page.getByRole('button', { name: 'Project settings' }).click()
			const dialog = page.getByRole('dialog')
			await dialog.getByRole('tab', { name: 'Members' }).click()
			const mate = dialog.locator('.deliver-members__row', { hasText: 'Mara Mate' })
			const level = mate.getByLabel('Access level of Mara Mate')
			// Read access in Files gives Comment, and no Approve
			await expect(level).toHaveValue('comment')
			await expect(mate.getByRole('switch', { name: 'Approve' })).not.toBeChecked()

			await mate.getByText('Approve', { exact: true }).click()
			await expect.poll(async () => (await listed()).stored).toEqual({ level: 'comment', share: false, approve: true })
			await level.selectOption('view')
			// A View cannot approve, so the switch goes off and is fixed
			await expect.poll(async () => (await listed()).stored).toEqual({ level: 'view', share: false, approve: false })
			await expect(mate.getByRole('switch', { name: 'Approve' })).toBeDisabled()

			// The owner is marked and cannot be lowered
			const me = dialog.locator('.deliver-members__row', { hasText: USER })
			await expect(me).toContainText('Owner')
			await expect(me.getByLabel(`Access level of ${USER}`)).toBeDisabled()

			// Back to what Files gives
			await mate.getByRole('button', { name: 'Reset' }).click()
			await expect(level).toHaveValue('comment')
			expect((await listed()).stored).toBeNull()

			// What someone newly given access in Files starts with
			await dialog.getByLabel('Someone newly given access in Files starts with').selectOption('view')
			await expect.poll(async () => (await (await owner.get(`${api}?format=json`)).json()).ocs.data.newcomers).toBe('view')
			// Everyone who was a Member keeps what Files gives, with no entry made for them
			expect(await listed()).toMatchObject({ level: 'comment', stored: null })
		} finally {
			await owner.put(`${api}?format=json`, { data: { newcomers: 'files' } })
			await owner.delete(`${api}/members?format=json&type=user&principal=${MATE}`)
			await owner.dispose()
			await page.keyboard.press('Escape').catch(() => {})
		}
	})

	test('the Project settings keep General, Members and Branding on tabs, reached by the keyboard too', async () => {
		await page.goto(`/apps/deliver/projects/${projectId}`)
		await page.getByRole('button', { name: 'Project settings' }).click()
		const dialog = page.getByRole('dialog', { name: /^Settings of/ })
		const tabs = dialog.getByRole('tablist', { name: 'Project settings' }).getByRole('tab')
		const [general, members, branding] = [dialog.getByRole('tab', { name: 'General' }), dialog.getByRole('tab', { name: /^Members/ }), dialog.getByRole('tab', { name: 'Branding' })]
		try {
			// General first, with the Project's actions at its foot; the other panels hidden
			await expect(tabs).toHaveCount(3)
			await expect(general).toHaveAttribute('aria-selected', 'true')
			await expect(dialog.getByRole('tabpanel')).toHaveCount(1)
			await expect(dialog.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', await general.getAttribute('id'))
			await expect(dialog.getByText('Mute notifications')).toBeVisible()
			await expect(dialog.getByRole('button', { name: 'Delete Project' })).toBeVisible()
			// The Members tab counts them once they have come
			await expect(members).toHaveText(/^Members\s*\d+$/)
			const rows = dialog.locator('.deliver-members__row')
			expect(Number((await members.textContent()).match(/\d+/)[0])).toBe(await rows.count())
			await expect(rows.first()).toBeHidden()

			// Only the chosen tab takes Tab; the arrows move between them and choose
			await expect(general).toHaveAttribute('tabindex', '0')
			await expect(members).toHaveAttribute('tabindex', '-1')
			await general.focus()
			await page.keyboard.press('ArrowRight')
			await expect(members).toBeFocused()
			await expect(members).toHaveAttribute('aria-selected', 'true')
			await expect(general).toHaveAttribute('aria-selected', 'false')
			const panel = dialog.getByRole('tabpanel')
			await expect(panel).toHaveAttribute('id', await members.getAttribute('aria-controls'))
			// The Members at once, nothing to scroll past
			await expect(panel.getByLabel('Someone newly given access in Files starts with')).toBeInViewport()
			await expect(panel.locator('.deliver-members__row').first()).toBeInViewport()
			await expect(dialog.getByRole('button', { name: 'Delete Project' })).toHaveCount(0)
			await expect(dialog.getByText('Mute notifications')).toBeHidden()

			await page.keyboard.press('End')
			await expect(branding).toBeFocused()
			await expect(dialog.getByRole('tabpanel').getByRole('button', { name: 'Edit the look…' })).toBeVisible()
			// Round from the end to the start, and back
			await page.keyboard.press('ArrowRight')
			await expect(general).toBeFocused()
			await expect(general).toHaveAttribute('aria-selected', 'true')
			await page.keyboard.press('ArrowLeft')
			await expect(branding).toHaveAttribute('aria-selected', 'true')
			await page.keyboard.press('Home')
			await expect(general).toBeFocused()
			// Tab leaves the row for the chosen panel
			await page.keyboard.press('Tab')
			await expect(dialog.getByRole('tabpanel')).toBeFocused()

			// A click chooses too, and the dialog stays on that tab
			await branding.click()
			await expect(branding).toHaveAttribute('aria-selected', 'true')
			await expect(dialog.locator('[data-test=branding-summary]')).toBeVisible()
		} finally {
			await page.keyboard.press('Escape').catch(() => {})
		}
	})

	test('a Manager edits the look of the Project\'s Review Links beside the page, and the Review Link wears it (story 199)', async ({ playwright }) => {
		const owner = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const api = `/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}`
		const branding = async () => (await (await owner.get(`${api}?format=json`)).json()).ocs.data.branding
		/** A PNG of one red pixel */
		const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64')
		const visitor = await browser.newContext({ baseURL: BROWSER_URL })
		/** How a page's background is drawn, the grain over the colours */
		const look = (locator) => locator.evaluate((element) => {
			const style = getComputedStyle(element)
			return { image: style.backgroundImage, color: style.backgroundColor }
		})
		try {
			await page.goto(`/apps/deliver/projects/${projectId}`)
			await page.getByRole('button', { name: 'Project settings' }).click()
			await page.getByRole('tab', { name: 'Branding' }).click()
			await page.getByRole('button', { name: 'Edit the look…' }).click()
			const editor = page.getByRole('dialog', { name: 'Look of the Review Links' })
			const preview = editor.locator('[data-test=branding-preview] .deliver-landing')
			// The page itself, with the Project's Asset on it, dark as it is now
			await expect(preview.locator('.deliver-landing__name', { hasText: 'clip' })).toBeAttached()
			expect(await look(preview)).toEqual({ image: 'none, none', color: 'rgb(20, 20, 22)' })

			await editor.getByRole('radio', { name: 'Light' }).click()
			await expect(preview).toHaveClass(/deliver-landing--light/)
			expect(await look(preview)).toEqual({ image: 'none, none', color: 'rgb(255, 255, 255)' })
			// A click on the wheel puts a colour there, which tints the page at once
			const wheel = editor.locator('[data-test=color-wheel]')
			const box = await wheel.boundingBox()
			await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.25)
			await expect(wheel.getByRole('button', { name: /^Background colour 1: #[0-9a-f]{6}$/ })).toBeVisible()
			await expect.poll(async () => (await look(preview)).color).not.toBe('rgb(255, 255, 255)')
			// A second colour makes a slope of the two, grain lies over it
			await editor.getByRole('button', { name: 'Add colour' }).click()
			await editor.getByLabel('Background colour 2', { exact: true }).fill('#1f4f6e')
			await editor.getByLabel('Grain').fill('50')
			await expect.poll(async () => (await look(preview)).image).toMatch(/^url\("data:image\/svg\+xml,.+"\), linear-gradient\(135deg, rgb/)
			// Delete takes a colour off and leaves the keyboard on the wheel
			await editor.getByRole('button', { name: 'Add colour' }).click()
			await wheel.getByRole('button', { name: /^Background colour 3: / }).press('Delete')
			await expect(wheel.getByRole('button')).toHaveCount(2)
			await expect(wheel.getByRole('button', { name: /^Background colour 2: #1f4f6e$/ })).toBeFocused()
			await editor.getByLabel('Accent colour').fill('#c2185b')
			// A logo the server would refuse is refused at once, so Save cannot keep half of it
			await editor.locator('input[type=file]').setInputFiles({ name: 'logo.gif', mimeType: 'image/gif', buffer: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64') })
			await expect(editor.getByText('A logo is a PNG, JPEG or WebP picture.')).toBeVisible()
			await expect(preview.locator('.deliver-landing__logo')).toHaveCount(0)
			await editor.locator('input[type=file]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: png })
			await expect(preview.locator('.deliver-landing__logo')).toBeVisible()
			// Dark wears the same background, the muted text and the accent made for it
			await editor.getByRole('radio', { name: 'Dark' }).click()
			await expect(preview).not.toHaveClass(/deliver-landing--light/)
			const previewedDark = await look(preview)
			expect(previewedDark.image).toMatch(/linear-gradient\(135deg, rgb/)
			await editor.getByRole('radio', { name: 'Light' }).click()
			await expect(preview).toHaveClass(/deliver-landing--light/)
			const previewed = await look(preview)
			const previewAccent = await preview.evaluate((element) => getComputedStyle(element).getPropertyValue('--color-primary-element').trim())
			// Nothing is kept before Save
			expect(await branding()).toMatchObject({ theme: 'dark', accent: null, background: [], logo: null })

			await editor.getByRole('button', { name: 'Save' }).click()
			await expect(editor).toBeHidden()
			await expect.poll(branding).toMatchObject({ theme: 'light', accent: '#c2185b', tint: 60, grain: 50 })
			const saved = await branding()
			expect(saved.background).toHaveLength(2)
			expect(saved.background[1]).toBe('#1f4f6e')
			expect(saved.logo).not.toBeNull()
			await page.keyboard.press('Escape')

			// The Review Link wears what the preview showed, for Reviewers who come by it
			const link = (await (await owner.post(`${api}/links?format=json`)).json()).ocs.data
			const reviewer = await visitor.newPage()
			await reviewer.goto(`/apps/deliver/s/${link.token}/versions/${versionId}`)
			await expect(reviewer.locator('.deliver-layout--light')).toBeVisible()
			await expect.poll(() => reviewer.locator('.deliver-public__logo').evaluate((logo) => logo.complete && logo.naturalWidth)).toBe(1)
			expect(await reviewer.evaluate(() => [
				document.body.hasAttribute('data-theme-light'),
				document.body.hasAttribute('data-theme-dark'),
				getComputedStyle(document.body).getPropertyValue('--color-primary-element').trim(),
			])).toEqual([true, false, previewAccent])
			expect((await look(reviewer.locator('.deliver-layout'))).image).toBe(previewed.image)
			// The player stays dark
			expect((await look(reviewer.locator('.deliver-layout__main'))).color).toBe('rgb(20, 20, 22)')

			// A guest whose system asks for more contrast gets the page's light in high contrast, now and when they change it, without the background
			const strict = await visitor.newPage()
			await strict.emulateMedia({ contrast: 'more' })
			await strict.goto(`/apps/deliver/s/${link.token}/versions/${versionId}`)
			await expect(strict.locator('.deliver-layout--light')).toBeVisible()
			const schemes = () => strict.evaluate(() => ['light', 'light-highcontrast', 'dark', 'dark-highcontrast'].filter((scheme) => document.body.hasAttribute('data-theme-' + scheme)))
			expect(await schemes()).toEqual(['light-highcontrast'])
			expect(await strict.evaluate(() => getComputedStyle(document.body).getPropertyValue('--color-main-text').trim())).toBe('#000000')
			expect((await look(strict.locator('.deliver-layout'))).image).toBe('none, none')
			await strict.emulateMedia({ contrast: 'no-preference' })
			await expect.poll(schemes).toEqual(['light'])
			await expect.poll(async () => (await look(strict.locator('.deliver-layout'))).image).toBe(previewed.image)

			// Dark, as Review Links are unless chosen otherwise, around the player as well
			await owner.put(`${api}?format=json`, { data: { theme: 'dark' } })
			await reviewer.reload()
			await expect(reviewer.locator('.deliver-layout')).toBeVisible()
			await expect(reviewer.locator('.deliver-layout--light')).toHaveCount(0)
			expect((await look(reviewer.locator('.deliver-layout'))).image).toBe(previewedDark.image)
			expect((await look(reviewer.locator('.deliver-layout__main'))).color).toBe('rgb(20, 20, 22)')
		} finally {
			await owner.put(`${api}?format=json`, { data: { theme: 'dark', accent: '', background: [], tint: 60, grain: 0 } })
			await owner.delete(`${api}/logo?format=json`)
			await owner.dispose()
			await visitor.close()
		}
	})

	test('a Member invites someone from their contacts on a link of their own', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		// The test user keeps their address book between runs: a name of this run's own
		const run = randomBytes(3).toString('hex')
		const zoeName = `Zoe Quill ${run}`
		const uid = `deliver-e2e-${run}`
		const card = `/remote.php/dav/addressbooks/users/${USER}/contacts/${uid}.vcf`
		const vcard = `BEGIN:VCARD\r\nVERSION:3.0\r\nUID:${uid}\r\nFN:${zoeName}\r\n`
			+ 'EMAIL;TYPE=WORK:zoe@studio.test\r\nEMAIL;TYPE=HOME:zoe@home.test\r\nEND:VCARD\r\n'
		expect((await api.fetch(card, { method: 'PUT', data: vcard, headers: { 'Content-Type': 'text/vcard' } })).status()).toBe(201)
		// A link of the Project to put Zoe on later
		await api.post(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}/links?format=json`)

		try {
			await page.goto(`/apps/deliver/projects/${projectId}`)
			await page.locator('.app-navigation').getByRole('button', { name: 'Invite a Reviewer' }).click()
			const dialog = page.getByRole('dialog', { name: 'Invite a Reviewer' })
			const name = dialog.getByRole('combobox', { name: 'Name' })
			await name.pressSequentially(run)
			// One row per address; the arrow keys move, Enter picks
			await expect(page.getByRole('option')).toHaveCount(2)
			await name.press('ArrowDown')
			await name.press('Enter')
			await expect(page.getByRole('listbox')).toHaveCount(0)
			await expect(name).toHaveValue(zoeName)
			await expect(dialog.getByLabel('Email (optional)')).toHaveValue('zoe@home.test')
			await dialog.getByText('Reviewers may download the original').click()
			await dialog.getByRole('button', { name: 'Invite', exact: true }).click()
			await expect(dialog).toHaveCount(0)

			// A link of their own, titled by what it shows, with them under it
			const listed = await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}/links?format=json`)).json()
			const zoeId = listed.ocs.data.reviewers.find((each) => each.name === zoeName).id
			const theirs = listed.ocs.data.links.find((link) => link.reviewerIds.includes(zoeId))
			expect([theirs.reviewerIds, theirs.assetIds, theirs.canDownload]).toEqual([[zoeId], null, false])

			// Already a contact: nothing to save
			const zoe = page.locator('.app-navigation li').filter({ hasText: zoeName }).last()
			await zoe.hover()
			await zoe.getByRole('button', { name: 'Actions' }).click()
			await expect(page.getByRole('menuitem', { name: 'In your contacts' })).toBeDisabled()
			await page.keyboard.press('Escape')

			// Rights of their own on that link, from the gear at it in their dialog (ADR 0014)
			await zoe.getByText(zoeName).click()
			const person = page.getByRole('dialog', { name: zoeName })
			await person.getByRole('button', { name: `Rights of ${zoeName} on this link` }).click()
			const rights = page.getByRole('dialog', { name: `${zoeName} on “Whole Project”` })
			await rights.getByRole('radiogroup', { name: 'Comment', exact: true }).getByText('No', { exact: true }).click()
			await expect.poll(async () => {
				const now = await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}/links?format=json`)).json()
				return now.ocs.data.reviewers.find((each) => each.id === zoeId).links.find((each) => each.token === theirs.token).rights.canComment
			}).toBe(false)
			// One dialog at a time, by its own close button
			await rights.getByRole('button', { name: 'Close' }).click()
			await expect(rights).toHaveCount(0)
			await person.getByRole('button', { name: 'Close' }).click()
			await expect(person).toHaveCount(0)

			// Under the link, a click opens their rights on that very link
			await page.locator('.app-navigation').getByText(zoeName).first().click()
			const nested = page.getByRole('dialog', { name: `${zoeName} on “Whole Project”` })
			await expect(nested).toBeVisible()
			await nested.getByRole('button', { name: 'Close' }).click()
			await expect(nested).toHaveCount(0)

			// Put on another link of the Project from their dialog, with a Personal Link of its own (story 55)
			const zoeLinks = async () => {
				const now = await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}/links?format=json`)).json()
				return now.ocs.data.reviewers.find((each) => each.id === zoeId).links.map((each) => each.token)
			}
			await zoe.getByText(zoeName).click()
			const again = page.getByRole('dialog', { name: zoeName })
			await expect(again.getByLabel('Name', { exact: true })).toBeFocused()
			await again.getByRole('combobox', { name: 'Put on another Review Link' }).click()
			await page.getByRole('option').first().click()
			await expect.poll(async () => (await zoeLinks()).length).toBe(2)
			await again.getByRole('button', { name: 'Close' }).click()
			await expect(again).toHaveCount(0)

			// And taken off that one in its settings; the link of their own stays
			const other = (await zoeLinks()).find((token) => token !== theirs.token)
			const linkItem = page.locator('.app-navigation li').filter({ has: page.locator('ul li', { hasText: zoeName }) }).first()
			await linkItem.locator('.app-navigation-entry__name').first().click()
			const settings = page.getByRole('dialog').first()
			await settings.getByRole('tab', { name: /^Reviewers/ }).click()
			await settings.locator('.deliver-link__reviewer').filter({ hasText: zoeName }).getByRole('button', { name: `Take ${zoeName} off this link` }).click()
			await page.getByRole('button', { name: 'Take off' }).click()
			await expect.poll(zoeLinks).toEqual([theirs.token])
			expect(other).not.toBe(theirs.token)
		} finally {
			const cleanup = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth })
			await cleanup.fetch(card, { method: 'DELETE' })
			await cleanup.dispose()
			await api.dispose()
			await page.keyboard.press('Escape').catch(() => {})
		}
	})

	test('a file with Comments is locked, and an overwrite without the lock marks them', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const lock = (lockFiles) => api.put(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`, { data: { lockFiles } })
		const clip = `/remote.php/dav/files/${USER}/${folder}/overwrite.webm`
		try {
			// A file of its own, as the Versions of the tests before are no longer the newest
			expect((await api.fetch(clip, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
			const project = await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)
			const mine = (await project.json()).ocs.data.assets.find((asset) => asset.versions[0].name === 'overwrite.webm').versions[0].id

			// A Comment locks the file against a sync client
			const commented = await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${mine}/comments?format=json`, { data: { inFrame: 1, body: 'lock me' } })
			expect(commented.status(), await commented.text()).toBe(201)
			expect((await api.fetch(clip, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(423)

			// The switch is in the Project settings, and off frees the file
			await page.goto(`/apps/deliver/projects/${projectId}`)
			await page.getByRole('button', { name: 'Project settings' }).click()
			const settings = page.getByRole('dialog', { name: /^Settings of/ })
			await settings.getByText('Protect files with Comments against deleting and renaming').click()
			await expect.poll(async () => (await api.fetch(clip, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(204)
			await page.keyboard.press('Escape')

			await page.goto(`/apps/deliver/versions/${mine}`)
			await expect(page.locator('.deliver-comment__overwritten').first()).toContainText('before the overwrite on')
		} finally {
			await lock(true)
			await api.dispose()
		}
	})

	test('Captions are added on the Asset card and turned on under the CC button', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		expect((await api.fetch(`/remote.php/dav/files/${USER}/${folder}/captioned.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		await api.dispose()

		await page.goto(`/apps/deliver/projects/${projectId}`)
		await card(page, 'captioned').click({ button: 'right' })
		await page.getByRole('menuitem', { name: 'Add Captions…' }).click()
		const dialog = page.getByRole('dialog', { name: 'Captions' })
		// The language comes from the file name
		await dialog.locator('input[type=file]').setInputFiles({ name: 'captioned.de.srt', mimeType: 'application/x-subrip', buffer: Buffer.from('1\n00:00:00,000 --> 00:00:03,000\nHallo\n') })
		await expect(dialog.locator('.vs__selected')).toHaveText('German')
		// Focus stays in the file field, as where a click does not focus the button (Safari); Escape in a field leaves a dialog open
		await dialog.locator('input[type=file]').focus()
		await dialog.getByRole('button', { name: 'Add Captions' }).dispatchEvent('click')
		await expect(dialog.locator('.deliver-captions__list')).toHaveText('German')
		await page.keyboard.press('Escape')
		await expect(dialog).toBeHidden()

		await card(page, 'captioned').locator('.deliver-card__link').dblclick()
		const shown = () => page.evaluate(() => [...document.querySelector('.deliver-player__video').textTracks].filter((track) => track.mode === 'showing').map((track) => track.language))
		// Off until someone turns them on
		await expect(page.getByRole('button', { name: 'Captions' })).toBeVisible()
		expect(await shown()).toEqual([])
		await page.getByRole('button', { name: 'Captions' }).click()
		await page.getByRole('menuitemradio', { name: 'German' }).click()
		await expect.poll(shown).toEqual(['de'])
		await page.getByRole('button', { name: 'Captions' }).click()
		await page.getByRole('menuitemradio', { name: 'Off' }).click()
		await expect.poll(shown).toEqual([])
	})

	test('Guides frame the picture in another aspect ratio under a mask, with safe margins, remembered in this browser, in Compare, on a Review Link and on a phone (#397)', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const dav = `/remote.php/dav/files/${USER}/${folder}`
		const files = ['guides.webm', 'guides_v2.webm']
		const assetOf = async () => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json())
			.ocs.data.assets.find((each) => each.name.startsWith('guides'))
		const versionCall = /\/api\/v1\/(versions|projects)\/\d+(\?|$)/
		let phone
		try {
			for (const name of files) {
				expect((await api.fetch(`${dav}/${name}`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
			}
			await expect.poll(async () => (await assetOf())?.versions.length).toBe(2)
			const stack = (await assetOf()).versions
			const token = (await (await api.post(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}/links?format=json`)).json()).ocs.data.token
			/** Where a video's picture shows inside its element, and where the guide's frame stands */
			const pictureOf = (video) => video.evaluate((element) => {
				const box = element.getBoundingClientRect()
				const scale = Math.min(box.width / element.videoWidth, box.height / element.videoHeight)
				const [width, height] = [element.videoWidth * scale, element.videoHeight * scale]
				return { x: box.left + (box.width - width) / 2, y: box.top + (box.height - height) / 2, width, height }
			})
			const expectFramed = async (video, frame, ratio) => {
				const picture = await pictureOf(video)
				const box = await frame.boundingBox()
				expect(box.width / box.height).toBeCloseTo(ratio, 1)
				// As wide or as high as the picture, in its middle
				expect(Math.max(box.width / picture.width, box.height / picture.height)).toBeCloseTo(1, 1)
				expect(box.x + box.width / 2).toBeCloseTo(picture.x + picture.width / 2, 0)
				expect(box.y + box.height / 2).toBeCloseTo(picture.y + picture.height / 2, 0)
			}

			await page.goto(`/apps/deliver/versions/${stack[0].id}`)
			const video = page.locator('video.deliver-player__video')
			await expect(video).toHaveJSProperty('readyState', 4)
			const guides = page.locator('.deliver-player .deliver-guides')
			// Nothing over the picture until someone picks a guide
			await expect(guides.locator('svg')).toHaveCount(0)
			await page.getByRole('button', { name: 'Guides' }).click()
			await page.getByRole('menuitemradio', { name: '2.39:1' }).click()
			await expectFramed(video, guides.locator('.deliver-guides__frame'), 2.39)
			await expect(guides.locator('.deliver-guides__mask')).toHaveCount(1)
			await page.getByRole('button', { name: 'Guides' }).click()
			await page.getByRole('menuitemradio', { name: '9:16' }).click()
			await expectFramed(video, guides.locator('.deliver-guides__frame'), 9 / 16)
			await page.getByRole('button', { name: 'Guides' }).click()
			await page.getByRole('menuitemcheckbox', { name: 'Safe margins' }).click()
			await expect(guides.locator('.deliver-guides__safe')).toHaveCount(2)
			await page.keyboard.press('Escape')

			// Remembered in this browser; G hides them and brings them back
			await page.reload()
			await expect(video).toHaveJSProperty('readyState', 4)
			await expectFramed(video, guides.locator('.deliver-guides__frame'), 9 / 16)
			await expect(guides.locator('.deliver-guides__safe')).toHaveCount(2)
			await page.keyboard.press('g')
			await expect(guides.locator('svg')).toHaveCount(0)
			await page.keyboard.press('g')
			await expect(guides.locator('.deliver-guides__safe')).toHaveCount(2)
			// A narrow player gives a Range the room of the button, with the quality menu, the CC button and the Frame download
			// button too, and it comes back wherever there is room; the menus are forced, as the test clip takes neither a Proxy
			// nor Captions
			const timecodeEnd = async () => {
				const box = await page.locator('.deliver-player__timecode').boundingBox()
				return box.x + box.width
			}
			for (const extra of [{}, { captions: true }, { quality: true }, { captions: true, quality: true }]) {
				await page.unroute(versionCall)
				await page.route(versionCall, async (route) => {
					const response = await route.fetch()
					const body = await response.json()
					const walk = (node) => {
						if (node && typeof node === 'object') {
							if (node.id === stack[0].id && 'derived' in node) {
								if (extra.quality) {
									node.derived = { ...node.derived, proxy: { ...node.derived?.proxy, state: 'ready', url: node.url, resolution: 180 } }
								}
								if (extra.captions) {
									node.captions = [{ language: 'de', url: node.url }]
								}
							}
							Object.values(node).forEach(walk)
						}
					}
					walk(body)
					await route.fulfill({ response, json: body })
				})
				await page.setViewportSize({ width: 1024, height: 640 })
				await page.reload()
				await expect(video).toHaveJSProperty('readyState', 4)
				await expect(page.locator('.deliver-player__quality')).toHaveCount(extra.quality ? 1 : 0)
				await expect(page.locator('.deliver-player__captions')).toHaveCount(extra.captions ? 1 : 0)
				await page.keyboard.press('i')
				const chip = page.locator('.deliver-player__chip')
				for (let width = 1024; width <= 1424; width += 20) {
					await page.setViewportSize({ width, height: 640 })
					await expect.poll(async () => (await page.locator('.deliver-player').boundingBox()).width).toBeLessThan(width)
					if (await page.getByRole('button', { name: 'Guides' }).isVisible()) {
						expect((await chip.boundingBox()).x, `${JSON.stringify(extra)} at ${width} px`).toBeGreaterThanOrEqual(await timecodeEnd() - 0.5)
					}
				}
				await expect(page.getByRole('button', { name: 'Guides' })).toBeVisible()
				await page.setViewportSize({ width: 1024, height: 640 })
				await expect(page.getByRole('button', { name: 'Guides' })).toBeHidden()
				await page.keyboard.press('Escape')
				// Beside the quality menu a 584 px player has no room for it without a Range either (#415)
				await expect(page.getByRole('button', { name: 'Guides' })).toBeVisible({ visible: !extra.quality })
			}
			await page.unroute(versionCall)
			await page.setViewportSize({ width: 1280, height: 720 })

			// Compare frames both pictures alike
			await page.goto(`/apps/deliver/compare/${stack[0].id}/${stack[1].id}`)
			const sides = page.locator('.deliver-compare__side')
			await expect(sides.locator('video').first()).toHaveJSProperty('readyState', 4)
			for (const index of [0, 1]) {
				await expectFramed(sides.nth(index).locator('video'), sides.nth(index).locator('.deliver-guides__frame'), 9 / 16)
			}
			await page.getByRole('button', { name: 'Guides' }).click()
			await page.getByRole('menuitemradio', { name: '1:1' }).click()
			await expectFramed(sides.nth(1).locator('video'), sides.nth(1).locator('.deliver-guides__frame'), 1)
			// Beside a Range in a narrow window it steps aside there too, so nothing in the row reaches into the next, and comes back
			await page.keyboard.press('i')
			await expect(page.getByRole('button', { name: 'Clear the Range (Esc)' })).toBeVisible()
			const clear = () => page.locator('.deliver-compare__controls').evaluate((row) => {
				const player = row.closest('.deliver-compare').getBoundingClientRect()
				const parts = [...row.querySelectorAll('button, input, .deliver-compare__timecode')].map((each) => each.getBoundingClientRect()).filter((box) => box.width > 0)
				return parts.every((box, i) => box.left >= (parts[i - 1]?.right ?? player.left) - 0.5 && box.right <= player.right + 0.5)
			})
			for (let width = 1024; width <= 1264; width += 20) {
				await page.setViewportSize({ width, height: 720 })
				await expect.poll(clear, `Compare at ${width} px`).toBe(true)
			}
			await expect(page.getByRole('button', { name: 'Guides' })).toBeVisible()
			await page.setViewportSize({ width: 1024, height: 720 })
			await expect(page.getByRole('button', { name: 'Guides' })).toBeHidden()
			await page.keyboard.press('Escape')
			await expect(page.getByRole('button', { name: 'Guides' })).toBeVisible()
			await page.setViewportSize({ width: 1280, height: 720 })
			await page.evaluate(() => localStorage.removeItem('deliver.guides'))

			// A Reviewer on a phone, through a Review Link, picks one from the player's menu
			phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
			const reviewer = await phone.newPage()
			await reviewer.goto(`/apps/deliver/s/${token}/versions/${stack[0].id}`)
			const phoneVideo = reviewer.locator('video.deliver-player__video')
			await expect(phoneVideo).toHaveJSProperty('readyState', 4)
			await reviewer.getByRole('button', { name: 'Playback settings' }).tap()
			await reviewer.getByRole('menuitemradio', { name: 'Guide: 4:5' }).tap()
			await expectFramed(phoneVideo, reviewer.locator('.deliver-player .deliver-guides__frame'), 4 / 5)
		} finally {
			// Nothing of it is left for the tests after it: no route, no Guides choice, no phone, and no stack in the Project's grid
			await phone?.close()
			await page.unroute(versionCall)
			await page.setViewportSize({ width: 1280, height: 720 })
			await page.evaluate(() => localStorage.removeItem('deliver.guides')).catch(() => {})
			const asset = await assetOf()
			if (asset) {
				await api.delete(`/ocs/v2.php/apps/deliver/api/v1/assets/${asset.id}/files?format=json`)
			}
			for (const name of files) {
				await api.fetch(`${dav}/${name}`, { method: 'DELETE' })
			}
			await api.dispose()
		}
	})

	test('The Guide\'s frame slides along the free side of the picture, by drag and with Alt and the arrows, without seeking, in its own place per ratio, in Compare on both sides, and centers again (#397)', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const dav = `/remote.php/dav/files/${USER}/${folder}`
		const files = ['sliding.webm', 'sliding_v2.webm']
		const assetOf = async () => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json())
			.ocs.data.assets.find((each) => each.name.startsWith('sliding'))
		let phone
		try {
			for (const name of files) {
				expect((await api.fetch(`${dav}/${name}`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
			}
			await expect.poll(async () => (await assetOf())?.versions.length).toBe(2)
			// Read by the server before the view opens: until then a note stands above the picture, and the reload below would move the picture up
			execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', 'deliver:worker', '--once'], { stdio: 'inherit' })
			const stack = (await assetOf()).versions
			const read = async () => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/versions/${stack[0].id}?format=json`)).json())
				.ocs.data.versions.map((each) => [each.playable, each.derived.thumbs.state])
			await expect.poll(read).toEqual([[true, 'ready'], [true, 'ready']])
			/** Where a video's picture shows inside its element */
			const pictureOf = (video) => video.evaluate((element) => {
				const box = element.getBoundingClientRect()
				const scale = Math.min(box.width / element.videoWidth, box.height / element.videoHeight)
				const [width, height] = [element.videoWidth * scale, element.videoHeight * scale]
				return { x: box.left + (box.width - width) / 2, y: box.top + (box.height - height) / 2, width, height }
			})
			/** Drags with the mouse from the middle of a box by so much */
			const drag = async (box, dx, dy) => {
				await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
				await page.mouse.down()
				await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 8 })
				await page.mouse.up()
			}

			await page.goto(`/apps/deliver/versions/${stack[0].id}`)
			const video = page.locator('video.deliver-player__video')
			await expect(video).toHaveJSProperty('readyState', 4)
			const guides = page.locator('.deliver-player .deliver-guides')
			const frame = guides.locator('.deliver-guides__frame')
			const mask = guides.locator('.deliver-guides__mask')
			await page.getByRole('button', { name: 'Guides' }).click()
			await page.getByRole('menuitemradio', { name: '9:16' }).click()
			const picture = await pictureOf(video)
			const centred = await frame.boundingBox()
			expect(centred.x + centred.width / 2).toBeCloseTo(picture.x + picture.width / 2, 0)
			const room = picture.width - centred.width
			const maskBefore = await mask.getAttribute('d')
			const at = await video.evaluate((element) => element.currentTime)

			// A quarter of the way to the right; the move down does nothing, the mask follows, and the playhead stays
			await drag(centred, room / 4, 60)
			await expect.poll(async () => (await frame.boundingBox()).x - centred.x).toBeCloseTo(room / 4, 0)
			expect((await frame.boundingBox()).y).toBeCloseTo(centred.y, 0)
			expect(await mask.getAttribute('d')).not.toBe(maskBefore)
			expect(await video.evaluate((element) => [element.paused, element.currentTime])).toEqual([true, at])
			// Past the edge it stops at the picture's edge
			await drag(await frame.boundingBox(), room * 2, 0)
			await expect.poll(async () => {
				const box = await frame.boundingBox()
				// To the pixel, the frame's line aside
				return Math.abs(box.x + box.width - picture.x - picture.width)
			}).toBeLessThan(1)
			expect(await video.evaluate((element) => [element.paused, element.currentTime])).toEqual([true, at])
			// A click on the frame still plays and pauses
			const moved = await frame.boundingBox()
			await page.mouse.click(moved.x + moved.width / 2, moved.y + moved.height / 2)
			await expect(video).toHaveJSProperty('paused', false)
			await page.mouse.click(moved.x + moved.width / 2, moved.y + moved.height / 2)
			await expect(video).toHaveJSProperty('paused', true)

			// Alt and the arrows step along the free side; across it they move nothing
			await page.keyboard.press('Alt+ArrowLeft')
			await expect.poll(async () => moved.x - (await frame.boundingBox()).x).toBeCloseTo(room * 0.05, 0)
			await page.keyboard.press('Alt+ArrowUp')
			expect((await frame.boundingBox()).y).toBeCloseTo(centred.y, 0)
			expect(page.url()).toContain(`/versions/${stack[0].id}`)

			// Each ratio has its own place, a wider one moves up and down, and the places are remembered
			await page.getByRole('button', { name: 'Guides' }).click()
			await page.getByRole('menuitemradio', { name: '2.39:1' }).click()
			const wide = await frame.boundingBox()
			expect(wide.y + wide.height / 2).toBeCloseTo(picture.y + picture.height / 2, 0)
			await drag(wide, 200, -(picture.height - wide.height))
			await expect.poll(async () => Math.abs((await frame.boundingBox()).y - picture.y)).toBeLessThan(1)
			expect((await frame.boundingBox()).x).toBeCloseTo(wide.x, 0)
			await page.reload()
			await expect(video).toHaveJSProperty('readyState', 4)
			await expect.poll(async () => Math.abs((await frame.boundingBox())?.y - picture.y)).toBeLessThan(1)
			await page.getByRole('button', { name: 'Guides' }).click()
			await page.getByRole('menuitemradio', { name: '9:16' }).click()
			await expect.poll(async () => moved.x - (await frame.boundingBox()).x).toBeCloseTo(room * 0.05, 0)

			// Compare shows the frame in the same place on both sides, and a drag on either moves both
			await page.goto(`/apps/deliver/compare/${stack[0].id}/${stack[1].id}`)
			const sides = page.locator('.deliver-compare__side')
			await expect(sides.locator('video').nth(1)).toHaveJSProperty('readyState', 4)
			const placeOn = async (index) => {
				const shown = await pictureOf(sides.nth(index).locator('video'))
				const box = await sides.nth(index).locator('.deliver-guides__frame').boundingBox()
				return (box.x - shown.x) / (shown.width - box.width)
			}
			await expect.poll(() => placeOn(0)).toBeCloseTo(0.95, 2)
			await expect.poll(() => placeOn(1)).toBeCloseTo(0.95, 2)
			const sideB = await pictureOf(sides.nth(1).locator('video'))
			const frameB = await sides.nth(1).locator('.deliver-guides__frame').boundingBox()
			await drag(frameB, -(sideB.width - frameB.width) * 0.45, 0)
			await expect.poll(() => placeOn(1)).toBeCloseTo(0.5, 1)
			await expect.poll(() => placeOn(0)).toBeCloseTo(await placeOn(1), 2)

			// Centered again from the menu, which offers it only for a moved frame
			await page.getByRole('button', { name: 'Guides' }).click()
			await page.getByRole('menuitem', { name: 'Center the guide' }).click()
			await expect.poll(() => placeOn(0)).toBeCloseTo(0.5, 2)
			await page.getByRole('button', { name: 'Guides' }).click()
			await expect(page.getByRole('menuitem', { name: 'Center the guide' })).toHaveCount(0)
			await page.keyboard.press('Escape')

			// A finger on a phone drags it too, through a Review Link: no swipe to another Asset, no tap
			const token = (await (await api.post(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}/links?format=json`)).json()).ocs.data.token
			phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
			const reviewer = await phone.newPage()
			await reviewer.goto(`/apps/deliver/s/${token}/versions/${stack[0].id}`)
			const phoneVideo = reviewer.locator('video.deliver-player__video')
			await expect(phoneVideo).toHaveJSProperty('readyState', 4)
			await reviewer.getByRole('button', { name: 'Playback settings' }).tap()
			await reviewer.getByRole('menuitemradio', { name: 'Guide: 9:16' }).tap()
			const phoneFrame = reviewer.locator('.deliver-player .deliver-guides__frame')
			const phonePicture = await pictureOf(phoneVideo)
			const before = await phoneFrame.boundingBox()
			const touch = await phone.newCDPSession(reviewer)
			const finger = (type, x) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: before.y + before.height / 2 }] })
			const from = before.x + before.width / 2
			await finger('touchStart', from)
			for (let step = 1; step <= 8; step++) {
				await finger('touchMove', from - step * 20)
			}
			await finger('touchEnd')
			// Further than the way to the left edge, where it stops
			expect(before.x - phonePicture.x).toBeLessThan(150)
			await expect.poll(async () => Math.abs((await phoneFrame.boundingBox()).x - phonePicture.x)).toBeLessThan(1)
			await reviewer.waitForTimeout(DOUBLE_TAP_MS + 100)
			expect(reviewer.url()).toContain(`/versions/${stack[0].id}`)
			await expect(reviewer.locator('.deliver-player--fullscreen')).toHaveCount(0)
			expect(await phoneVideo.evaluate((element) => [element.paused, element.playbackRate])).toEqual([true, 1])
		} finally {
			await phone?.close()
			await page.evaluate(() => localStorage.removeItem('deliver.guides')).catch(() => {})
			const asset = await assetOf()
			if (asset) {
				await api.delete(`/ocs/v2.php/apps/deliver/api/v1/assets/${asset.id}/files?format=json`)
			}
			for (const name of files) {
				await api.fetch(`${dav}/${name}`, { method: 'DELETE' })
			}
			await api.dispose()
		}
	})

	test('With a Range set, nothing in the player\'s controls runs into the next at any width, with the quality menu and the CC button too (#415)', async () => {
		test.setTimeout(240000)
		const versionCall = /\/api\/v1\/(versions|projects)\/\d+(\?|$)/
		const video = page.locator('video.deliver-player__video')
		/** The first part of the row that reaches into the one before it or out of the row, or null */
		const overlap = () => page.locator('.deliver-player__controls').evaluate((row) => {
			const bounds = row.getBoundingClientRect()
			const parts = [...row.querySelectorAll('button, .deliver-player__timecode > span, .deliver-player__chip > span')]
				.map((each) => ({ name: each.getAttribute('aria-label') ?? each.textContent.trim(), box: each.getBoundingClientRect() }))
				.filter(({ box }) => box.width > 0)
			const at = parts.findIndex(({ box }, i) => box.left < (parts[i - 1]?.box.right ?? bounds.left) - 0.5 || box.right > bounds.right + 0.5
				|| box.top < bounds.top - 0.5 || box.bottom > bounds.bottom + 0.5)
			return at === -1 ? null : `${parts[at].name} at ${Math.round(parts[at].box.left)}–${Math.round(parts[at].box.right)}, ${Math.round(parts[at].box.top)}–${Math.round(parts[at].box.bottom)} after ${parts[at - 1]?.name ?? 'the edge'} at ${Math.round(parts[at - 1]?.box.right ?? bounds.left)}, in a row at ${Math.round(bounds.top)}–${Math.round(bounds.bottom)}`
		})
		try {
			// The menus are forced, as the test clip takes neither a Proxy nor Captions
			for (const extra of [{}, { captions: true }, { quality: true }, { captions: true, quality: true }]) {
				await page.unroute(versionCall)
				await page.route(versionCall, async (route) => {
					const response = await route.fetch()
					const body = await response.json()
					const walk = (node) => {
						if (node && typeof node === 'object') {
							if (node.id === versionId && 'derived' in node) {
								if (extra.quality) {
									node.derived = { ...node.derived, proxy: { ...node.derived?.proxy, state: 'ready', url: node.url, resolution: 180 } }
								}
								if (extra.captions) {
									node.captions = [{ language: 'de', url: node.url }]
								}
							}
							Object.values(node).forEach(walk)
						}
					}
					walk(body)
					await route.fulfill({ response, json: body })
				})
				await page.setViewportSize({ width: 1024, height: 640 })
				await page.goto(`/apps/deliver/versions/${versionId}`)
				await expect(video).toHaveJSProperty('readyState', 4)
				await expect(page.locator('.deliver-player__quality')).toHaveCount(extra.quality ? 1 : 0)
				await expect(page.locator('.deliver-player__captions')).toHaveCount(extra.captions ? 1 : 0)
				await expect(page.locator('.deliver-player__frame-download')).toHaveCount(1)
				// Without a Range too, and with a whole one, in and out, as wide as the chip gets
				for (const ranged of [false, true]) {
					if (ranged) {
						await page.keyboard.press('i')
						for (let i = 0; i < 5; i++) {
							await page.keyboard.press('ArrowRight')
						}
						await page.keyboard.press('o')
						await expect(page.locator('.deliver-player__chip')).toContainText(/\d – \d/)
					}
					for (let width = 1024; width <= 1440; width += 16) {
						await page.setViewportSize({ width, height: 640 })
						await expect.poll(async () => (await page.locator('.deliver-player').boundingBox()).width).toBeLessThan(width)
						await expect.poll(overlap, `${JSON.stringify(extra)} ${ranged ? 'with' : 'without'} a Range in a ${width} px window`).toBeNull()
					}
					// All of it where there is room, the Range's times on one line
					await expect(page.getByRole('button', { name: 'Guides' })).toBeVisible()
					if (ranged) {
						expect((await page.locator('.deliver-player__chip > span').boundingBox()).height).toBeLessThan(20)
					}
				}
			}
			// The narrowest with both menus: what stepped aside still works by its keys, and the Range's times are in the ✕'s tooltip
			await page.setViewportSize({ width: 1024, height: 640 })
			const clear = page.getByRole('button', { name: 'Clear the Range (Esc)' })
			await expect(clear).toBeVisible()
			await expect(page.locator('.deliver-player__chip > span')).toBeHidden()
			await expect(clear).toHaveAttribute('title', 'Clear the Range 00:00:00:00 – 00:00:00:05 (Esc)')
			await expect(page.getByRole('button', { name: 'Download the Frame as PNG (Shift+S)' })).toBeHidden()
			await expect(page.getByRole('button', { name: 'Forward 10 seconds (Shift+→)' })).toBeHidden()
			const download = page.waitForEvent('download')
			await page.keyboard.press('Shift+S')
			expect((await download).suggestedFilename()).toMatch(/\.png$/)
			const time = page.locator('.deliver-player__timecode > span')
			await expect(time).toHaveText('00:00:00:05')
			await page.keyboard.press('Shift+ArrowRight')
			await expect(time).not.toHaveText('00:00:00:05')
			await page.keyboard.press('Escape')
			await expect(page.locator('.deliver-player__chip')).toHaveCount(0)
		} finally {
			await page.unroute(versionCall)
			await page.setViewportSize({ width: 1280, height: 720 })
		}
	})

	test('the timeline hover scrubs through what plays where this browser cannot play the Scrub Proxy', async () => {
		// ffmpeg makes the clip's Scrub Proxy, an H.264 MP4, which open-source Chromium does not decode
		execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', 'deliver:worker', '--once'], { stdio: 'inherit' })
		await page.goto(`/apps/deliver/versions/${versionId}`)
		const h264 = await page.evaluate(() => document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"') !== '')
		await expect(page.locator('.deliver-player__scrub-video')).toHaveAttribute('src', h264 ? /\/media\/scrub$/ : /clip\.webm$/)
		const bar = await page.locator('.deliver-player__timeline').boundingBox()
		await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2)
		await expect(page.locator('.deliver-player__hover canvas')).toBeVisible()
	})

	test('a click on the timeline keeps playing if it played, and stays paused if it did not', async () => {
		await page.goto(`/apps/deliver/versions/${versionId}`)
		const video = page.locator('video.deliver-player__video')
		await expect(video).toHaveJSProperty('readyState', 4)
		const bar = await page.locator('.deliver-player__timeline').boundingBox()
		const clickAt = (share) => page.mouse.click(bar.x + bar.width * share, bar.y + bar.height / 2)

		await clickAt(0.1)
		await page.waitForTimeout(300)
		expect(await video.evaluate((element) => element.paused)).toBe(true)

		await page.getByRole('button', { name: /^Play \(/ }).click()
		await expect.poll(() => video.evaluate((element) => element.currentTime)).toBeGreaterThan(0.1)
		await clickAt(0.5)
		await page.waitForTimeout(300)
		expect(await video.evaluate((element) => element.paused)).toBe(false)
		expect(await video.evaluate((element) => element.currentTime)).toBeGreaterThan(1.9)
		await expect(page.getByRole('button', { name: /^Pause \(/ })).toBeVisible()
	})

	test('dragging the playhead with the mouse seeks before release, holds playback and goes on if it played', async () => {
		await page.goto(`/apps/deliver/versions/${versionId}`)
		const video = page.locator('video.deliver-player__video')
		await expect(video).toHaveJSProperty('readyState', 4)
		const bar = await page.locator('.deliver-player__timeline').boundingBox()
		const y = bar.y + bar.height / 2
		const time = () => video.evaluate((element) => element.currentTime)
		const paused = () => video.evaluate((element) => element.paused)

		await page.getByRole('button', { name: /^Play \(/ }).click()
		await expect.poll(paused).toBe(false)
		await page.mouse.move(bar.x + bar.width * 0.2, y)
		await page.mouse.down()
		await page.mouse.move(bar.x + bar.width * 0.5, y, { steps: 5 })
		// Still pressed: the picture is already there and playback is held
		await expect.poll(time).toBeGreaterThan(1.8)
		expect(await time()).toBeLessThan(2.3)
		expect(await paused()).toBe(true)
		await page.mouse.move(bar.x + bar.width * 0.75, y, { steps: 5 })
		await expect.poll(time).toBeGreaterThan(2.8)
		await page.mouse.up()
		await expect.poll(paused).toBe(false)

		// Paused stays paused
		await page.getByRole('button', { name: /^Pause \(/ }).click()
		await page.mouse.move(bar.x + bar.width * 0.8, y)
		await page.mouse.down()
		await page.mouse.move(bar.x + bar.width * 0.1, y, { steps: 5 })
		await expect.poll(time).toBeLessThan(0.7)
		await page.mouse.up()
		await page.waitForTimeout(300)
		expect(await paused()).toBe(true)
	})

	test('a click on the bar keeps a backwards shuttle going, from where it was clicked', async () => {
		await page.goto(`/apps/deliver/versions/${versionId}`)
		const video = page.locator('video.deliver-player__video')
		await expect(video).toHaveJSProperty('readyState', 4)
		await page.locator('.deliver-layout__bar h2').click()
		const bar = await page.locator('.deliver-player__timeline').boundingBox()
		const y = bar.y + bar.height / 2
		await page.mouse.click(bar.x + bar.width * 0.9, y)
		await page.keyboard.press('j')
		await expect(page.getByRole('button', { name: /^Pause \(/ })).toBeVisible()
		// A click is only a seek: the shuttle goes on backwards from there (holding playback would drop it,
		// and letting go would play forwards from 2.0 s)
		await page.mouse.click(bar.x + bar.width * 0.5, y)
		await page.waitForTimeout(300)
		expect(await video.evaluate((element) => element.currentTime)).toBeLessThan(2)
		await expect(page.getByRole('button', { name: /^Pause \(/ })).toBeVisible()
		await page.keyboard.press('k')
	})

	test('a click on a Comment in the list pauses on its Frame', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		// The Compare test stacked a newer Version on the Asset; only the newest takes Comments
		const project = await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json()
		const newest = Math.max(...project.ocs.data.assets[0].versions.map((each) => each.id))
		const commented = await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${newest}/comments?format=json`, { data: { inFrame: 50, body: 'stop here' } })
		expect(commented.ok()).toBe(true)
		await page.goto(`/apps/deliver/versions/${newest}`)
		const video = page.locator('video.deliver-player__video')
		await expect(video).toHaveJSProperty('readyState', 4)
		await page.getByRole('button', { name: /^Play \(/ }).click()
		await expect.poll(() => video.evaluate((element) => element.paused)).toBe(false)
		await page.locator('.deliver-comment').filter({ hasText: 'stop here' }).locator('.deliver-comment__anchor').click()
		await expect.poll(() => video.evaluate((element) => element.paused)).toBe(true)
		expect(await video.evaluate((element) => element.currentTime)).toBeCloseTo(2, 1)
		const id = (await commented.json()).ocs.data.id
		expect((await api.delete(`/ocs/v2.php/apps/deliver/api/v1/comments/${id}?format=json`)).ok()).toBe(true)
		await api.dispose()
	})

	test('a Comment\'s link opens the Review view paused at its Frame or Range with the Comment selected, for a Member and through a Review Link without the Personal Link\'s key (#394)', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const project = await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json()
		const newest = Math.max(...project.ocs.data.assets[0].versions.map((each) => each.id))
		const post = async (data) => (await (await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${newest}/comments?format=json`, { data })).json()).ocs.data
		const early = await post({ inFrame: 5, body: 'linked early' })
		const range = await post({ inFrame: 50, outFrame: 75, body: 'linked range' })
		const reply = await post({ inFrame: 50, body: 'linked reply', parentId: range.id })
		const link = (await (await api.post(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}/links?format=json`)).json()).ocs.data
		const invited = (await (await api.post(`/ocs/v2.php/apps/deliver/api/v1/links/${link.id}/reviewers?format=json`, { data: { name: 'Linda ' + randomBytes(3).toString('hex') } })).json()).ocs.data
		const key = new globalThis.URL(invited.link).searchParams.get('r')
		expect(key).toBeTruthy()

		/** Copies a Comment's link from its menu and hands back what went to the clipboard */
		const copied = async (target, body) => {
			await target.evaluate(() => {
				const select = HTMLTextAreaElement.prototype.select
				HTMLTextAreaElement.prototype.select = function() {
					window.deliverCopied = this.value
					return select.call(this)
				}
			})
			await target.locator('.deliver-comment', { hasText: body }).locator('.deliver-comment__head').first().getByRole('button', { name: 'Actions' }).click()
			await target.getByRole('menuitem', { name: 'Copy link' }).click()
			await expect(target.getByText('Link copied', { exact: true })).toBeVisible()
			return target.evaluate(() => window.deliverCopied)
		}
		/** The player stands paused at that many seconds and the list has the Comment selected */
		const standsAt = async (target, seconds, body) => {
			const video = target.locator('video.deliver-player__video')
			await expect(video).toHaveJSProperty('readyState', 4)
			await expect.poll(() => video.evaluate((element) => element.currentTime)).toBeCloseTo(seconds, 1)
			expect(await video.evaluate((element) => element.paused)).toBe(true)
			await expect(target.locator('.deliver-comment--selected')).toHaveCount(1)
			await expect(target.locator('.deliver-comment--selected > .deliver-comment__content > .deliver-comment__body')).toHaveText(body)
			// Opened once: a reload or the next Version shows the Version alone
			expect(new globalThis.URL(target.url()).searchParams.has('comment')).toBe(false)
		}

		// A Member copies the Review view's address of the Comment
		await page.goto(`/apps/deliver/versions/${newest}`)
		const origin = new globalThis.URL(page.url()).origin
		expect(await copied(page, 'linked range')).toBe(`${origin}/apps/deliver/versions/${newest}?comment=${range.id}`)
		await page.goto(`/apps/deliver/versions/${newest}?comment=${range.id}`)
		await standsAt(page, 2, 'linked range')
		// A Reply's link opens its thread
		await page.goto(`/apps/deliver/versions/${newest}?comment=${reply.id}`)
		await standsAt(page, 2, 'linked range')

		// A Reviewer on their Personal Link copies the Review Link's address, without their key
		const guest = await browser.newContext({ baseURL: BROWSER_URL })
		const reviewer = await guest.newPage()
		await reviewer.goto(`/apps/deliver/s/${link.token}/versions/${newest}?r=${encodeURIComponent(key)}`)
		const shared = await copied(reviewer, 'linked early')
		expect(shared).toBe(`${origin}/apps/deliver/s/${link.token}/versions/${newest}?comment=${early.id}`)
		await guest.close()

		// Someone else on the same link opens it there
		const other = await browser.newContext({ baseURL: BROWSER_URL })
		const opener = await other.newPage()
		await opener.goto(shared.replace(origin, ''))
		await standsAt(opener, 0.2, 'linked early')
		await other.close()

		for (const each of [early, range]) {
			expect((await api.delete(`/ocs/v2.php/apps/deliver/api/v1/comments/${each.id}?format=json`)).ok()).toBe(true)
		}
		await api.delete(`/ocs/v2.php/apps/deliver/api/v1/links/${link.id}?format=json`)
		await api.dispose()
	})

	test('the Frame under the playhead downloads as PNG named after the file and its timecode, where the person may download (#396)', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const name = 'deliver-e2e-frame-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${name}`
		await api.fetch(dav, { method: 'MKCOL' })
		expect((await api.fetch(`${dav}/clip.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		const created = await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav), autoIntake: true } })
		const { id } = (await created.json()).ocs.data
		const project = await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)).json()
		const version = project.ocs.data.assets[0].versions[0].id
		const link = (await (await api.post(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}/links?format=json`)).json()).ocs.data
		// The Frames ffmpeg decodes from the same file, to tell which one the browser took
		const decoded = (frame) => decodedFrame(CLIP, frame)
		const keep = keepPictures
		const compare = comparePicture
		try {
			// A Member who may download: the button and Shift+S, stopped on Frame 12
			await page.goto(`/apps/deliver/versions/${version}`)
			const video = page.locator('video.deliver-player__video')
			await expect(video).toHaveJSProperty('readyState', 4)
			await keep(page)
			const button = page.getByRole('button', { name: 'Download the Frame as PNG (Shift+S)' })
			await expect(button).toBeVisible()
			await page.locator('.deliver-review__title').click()
			for (let i = 0; i < 12; i++) {
				await page.keyboard.press('ArrowRight')
			}
			await expect(page.locator('.deliver-player__timecode')).toContainText('00:00:00:12')
			let download = page.waitForEvent('download')
			await page.keyboard.press('Shift+S')
			expect((await download).suggestedFilename()).toBe('clip_00-00-00-12.png')
			const taken = await compare(page, [11, 12, 13].map(decoded))
			expect([taken.type, taken.size]).toEqual(['image/png', [320, 180]])
			expect(taken.apart[1], 'the Frame on screen, not one beside it').toBeLessThan(Math.min(taken.apart[0], taken.apart[2]))

			// While it plays, the button stops it and takes the Frame where it stopped, named by the time shown then
			await page.keyboard.press('Space')
			await expect.poll(() => video.evaluate((element) => element.paused)).toBe(false)
			await page.waitForTimeout(600)
			download = page.waitForEvent('download')
			await button.click()
			const named = (await download).suggestedFilename()
			await expect.poll(() => video.evaluate((element) => element.paused)).toBe(true)
			const shown = (await page.locator('.deliver-player__timecode').textContent()).match(/\d\d:\d\d:\d\d:\d\d/)[0]
			expect(named).toBe(`clip_${shown.replaceAll(':', '-')}.png`)
			expect(named).not.toBe('clip_00-00-00-12.png')

			// Stopped with Space, the playhead stands anywhere within a Frame: the picture is still the Frame in the name
			for (const ms of [130, 210, 290, 370, 450]) {
				await page.keyboard.press('Space')
				await expect.poll(() => video.evaluate((element) => element.paused)).toBe(false)
				await page.waitForTimeout(ms)
				await page.keyboard.press('Space')
				await expect.poll(() => video.evaluate((element) => element.paused)).toBe(true)
				download = page.waitForEvent('download')
				await page.keyboard.press('Shift+S')
				const [, seconds, frames] = (await download).suggestedFilename().match(/^clip_00-00-(\d\d)-(\d\d)\.png$/)
				const at = Number(seconds) * 25 + Number(frames)
				const stopped = await compare(page, [at - 1, at, at + 1].map(decoded))
				expect(stopped.apart[1], `Frame ${at} after ${ms} ms`).toBeLessThan(Math.min(stopped.apart[0], stopped.apart[2]))
			}

			// On a phone it is an entry of the player's menu
			const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
			const touch = await phone.newPage()
			await login(touch)
			await touch.goto(`/apps/deliver/versions/${version}`)
			await expect(touch.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
			await touch.getByRole('button', { name: 'Playback settings' }).tap()
			download = touch.waitForEvent('download')
			await touch.getByRole('menuitem', { name: 'Download the Frame as PNG' }).tap()
			expect((await download).suggestedFilename()).toBe('clip_00-00-00-00.png')
			await phone.close()

			// A Review Link without downloads offers neither, and Shift+S takes nothing
			expect((await api.put(`/ocs/v2.php/apps/deliver/api/v1/links/${link.id}?format=json`, { data: { canDownload: false } })).ok()).toBe(true)
			const visitor = await browser.newContext({ baseURL: BROWSER_URL })
			const reviewer = await visitor.newPage()
			await reviewer.goto(`/apps/deliver/s/${link.token}/versions/${version}`)
			await expect(reviewer.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
			await keep(reviewer)
			await expect(reviewer.getByRole('button', { name: 'Fullscreen' })).toBeVisible()
			await expect(reviewer.getByRole('button', { name: 'Download the Frame as PNG (Shift+S)' })).toHaveCount(0)
			await reviewer.locator('.deliver-layout__title').click()
			await reviewer.keyboard.press('Shift+S')
			await reviewer.waitForTimeout(500)
			expect(await reviewer.evaluate(() => window.deliverPictures.length)).toBe(0)

			// With downloads, the Reviewer gets it too
			expect((await api.put(`/ocs/v2.php/apps/deliver/api/v1/links/${link.id}?format=json`, { data: { canDownload: true } })).ok()).toBe(true)
			await reviewer.reload()
			await expect(reviewer.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
			download = reviewer.waitForEvent('download')
			await reviewer.getByRole('button', { name: 'Download the Frame as PNG (Shift+S)' }).click()
			expect((await download).suggestedFilename()).toBe('clip_00-00-00-00.png')
			await visitor.close()
		} finally {
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/deleted-projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})

	test('a Manager makes the Frame under the playhead the Poster Frame, which the Asset card shows until it is reset (#391)', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const name = 'deliver-e2e-poster-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${name}`
		await api.fetch(dav, { method: 'MKCOL' })
		expect((await api.fetch(`${dav}/clip.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		const created = await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav), autoIntake: true } })
		const { id } = (await created.json()).ocs.data
		const project = await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)).json()
		const version = project.ocs.data.assets[0].versions[0].id
		const poster = async () => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/versions/${version}?format=json`)).json()).ocs.data.versions[0].poster
		try {
			await page.goto(`/apps/deliver/versions/${version}`)
			await expect(page.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
			// Nothing to reset yet: one button beside the Frame download, no menu
			await expect(page.getByRole('button', { name: 'Poster Frame', exact: true })).toHaveCount(0)
			await page.locator('.deliver-review__title').click()
			for (let i = 0; i < 12; i++) {
				await page.keyboard.press('ArrowRight')
			}
			await expect(page.locator('.deliver-player__timecode')).toContainText('00:00:00:12')
			await page.getByRole('button', { name: 'Make the Frame the Poster Frame' }).click()
			await expect(page.getByText('The Frame is the Poster Frame now', { exact: true })).toBeVisible()
			await expect.poll(async () => (await poster())?.frame).toBe(12)
			const taken = await api.get((await poster()).url)
			expect([taken.status(), taken.headers()['content-type']]).toEqual([200, 'image/jpeg'])

			// The card shows it in place of Nextcloud's preview, the picture at the clip's own size, as it is below 960 pixels
			await page.goto(`/apps/deliver/projects/${id}`)
			const still = page.locator('.deliver-card__still img')
			await expect(still).toHaveAttribute('src', /\/media\/poster\?v=\d+$/)
			await expect.poll(() => still.evaluate((element) => element.complete && element.naturalWidth)).toBe(320)

			// Reset, Nextcloud's preview stands for the Version again
			await page.goto(`/apps/deliver/versions/${version}`)
			await expect(page.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
			await page.getByRole('button', { name: 'Poster Frame', exact: true }).click()
			await expect(page.getByRole('menuitem', { name: 'Make the Frame the Poster Frame' })).toBeVisible()
			await page.getByRole('menuitem', { name: 'Reset the Poster Frame' }).click()
			await expect(page.getByText('The Poster Frame is reset', { exact: true })).toBeVisible()
			expect(await poster()).toBeNull()
			await page.goto(`/apps/deliver/projects/${id}`)
			await expect(page.locator('.deliver-card')).toHaveCount(1)
			await expect(page.locator('.deliver-card__still img[src*="/media/poster"]')).toHaveCount(0)
		} finally {
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/deleted-projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})

	test('the Frame downloads at the original\'s size while the Proxy plays: cut by the server, else read from the original by this browser, else from the Proxy (story 192)', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const admin = await playwright.request.newContext({ baseURL: URL, httpCredentials: { username: ADMIN, password: ADMIN_PASSWORD, send: 'always' }, extraHTTPHeaders: ocsHeaders })
		const name = 'deliver-e2e-still-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${name}`
		await api.fetch(dav, { method: 'MKCOL' })
		await api.fetch(`${dav}-proxy`, { method: 'MKCOL' })
		expect((await api.fetch(`${dav}/master.webm`, { method: 'PUT', data: readFileSync(FRAME_MASTER) })).status()).toBe(201)
		// A smaller rendition of the same picture stands in for its Proxy, which this browser would not decode as H.264
		expect((await api.fetch(`${dav}-proxy/clip.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		const created = await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav), autoIntake: true } })
		const { id } = (await created.json()).ocs.data
		const project = await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)).json()
		const version = project.ocs.data.assets[0].versions[0].id
		const decoded = (frame) => decodedFrame(FRAME_MASTER, frame)
		const frameCalls = []
		page.on('request', (request) => request.url().includes('/frame/') && frameCalls.push(request.url()))
		/** The Version with the stand-in as its Proxy; without the original where no browser plays it */
		const withProxy = async (playable) => {
			await page.unroute(/\/api\/v1\/versions\/\d+(\?|$)/)
			await page.route(/\/api\/v1\/versions\/\d+(\?|$)/, async (route) => {
				const response = await route.fetch()
				const body = await response.json()
				for (const each of body.ocs.data.versions) {
					each.derived.proxy = { ...each.derived.proxy, state: 'ready', url: `${dav}-proxy/clip.webm`, resolution: 180 }
					each.playable = playable
				}
				await route.fulfill({ response, json: body })
			})
			await page.goto(`/apps/deliver/versions/${version}`)
			const video = page.locator('video.deliver-player__video')
			await expect(video).toHaveJSProperty('readyState', 4)
			if (playable) {
				await page.locator('.deliver-player__quality').click()
				await page.getByRole('menuitemradio', { name: 'Proxy · 180p' }).click()
			}
			await expect.poll(() => video.evaluate((element) => [element.readyState, element.videoWidth])).toEqual([4, 320])
			await keepPictures(page)
			await page.locator('.deliver-review__title').click()
			for (let i = 0; i < 12; i++) {
				await page.keyboard.press('ArrowRight')
			}
			await expect(page.locator('.deliver-player__timecode')).toContainText('00:00:00:12')
		}
		const take = async () => {
			const download = page.waitForEvent('download')
			await page.keyboard.press('Shift+S')
			expect((await download).suggestedFilename()).toBe('master_00-00-00-12.png')
			return comparePicture(page, [11, 12, 13].map(decoded))
		}
		const button = page.getByRole('button', { name: 'Download the Frame as PNG (Shift+S)' })
		try {
			// Read by ffmpeg, so it knows the frame rate
			await expect.poll(async () => {
				execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', 'deliver:worker', '--once'], { stdio: 'inherit' })
				return (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/versions/${version}?format=json`)).json()).ocs.data.versions[0].frameUrl
			}, { timeout: 30_000 }).toMatch(/\/frame\/__frame__$/)

			// With ffmpeg the server cuts it out of the original
			await withProxy(true)
			await expect(button).toHaveAttribute('title', 'Download the Frame as PNG (Shift+S)')
			let taken = await take()
			expect([taken.type, taken.size]).toEqual(['image/png', [640, 360]])
			expect(taken.apart[1], 'Frame 12 itself').toBeLessThan(Math.min(taken.apart[0], taken.apart[2]))
			expect(frameCalls).toEqual([expect.stringMatching(new RegExp(`/versions/${version}/frame/12$`))])

			// Without, this browser reads it from the original it plays
			expect((await admin.put('/ocs/v2.php/apps/deliver/api/v1/admin/settings?format=json', { data: { ffmpegPath: '/nonexistent/ffmpeg', ffprobePath: '/nonexistent/ffprobe' } })).ok()).toBe(true)
			await withProxy(true)
			taken = await take()
			expect([taken.type, taken.size]).toEqual(['image/png', [640, 360]])
			expect(taken.apart[1], 'Frame 12 itself').toBeLessThan(Math.min(taken.apart[0], taken.apart[2]))
			expect(frameCalls).toHaveLength(1)

			// Where no browser plays the original, only the Proxy is left, and the button says so
			await withProxy(false)
			await expect(button).toHaveAttribute('title', 'Download the Frame as PNG, at the size of the Proxy (Shift+S)')
			taken = await take()
			expect(taken.size).toEqual([320, 180])
		} finally {
			await admin.put('/ocs/v2.php/apps/deliver/api/v1/admin/settings?format=json', { data: { ffmpegPath: '', ffprobePath: '' } })
			await page.unroute(/\/api\/v1\/versions\/\d+(\?|$)/)
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/deleted-projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.fetch(`${dav}-proxy`, { method: 'DELETE' })
			await admin.dispose()
			await api.dispose()
		}
	})

	test('close Comments share a circle with their count, reached by Tab, and the bar grows under a mouse and takes a finger up to its edges', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const project = await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json()
		const newest = Math.max(...project.ocs.data.assets[0].versions.map((each) => each.id))
		const ids = []
		for (const inFrame of [60, 85, 86, 87]) {
			const made = await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${newest}/comments?format=json`, { data: { inFrame, body: `at ${inFrame}` } })
			ids.push((await made.json()).ocs.data.id)
		}
		await page.goto(`/apps/deliver/versions/${newest}`)
		await expect(page.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
		const count = page.locator('.deliver-player__circle').filter({ hasText: '3' })
		await expect(count).toHaveCount(1)
		// Selected in the list, its circle is ringed
		await page.locator('.deliver-comment').filter({ hasText: 'at 60' }).locator('.deliver-comment__anchor').click()
		await expect(page.locator('.deliver-player__circle--ringed')).toHaveCount(1)
		await expect(count).not.toHaveClass(/--ringed/)
		// Tab reaches each circle by its name; Enter opens its card, the count's with previous and next; Escape hands the focus back
		const single = page.getByRole('button', { name: 'Comment by deliver-e2e at 00:00:02:10' })
		await single.focus()
		await page.keyboard.press('Tab')
		await expect(page.getByRole('button', { name: '3 Comments at 00:00:03:10' })).toBeFocused()
		await page.keyboard.press('Shift+Tab')
		await expect(single).toBeFocused()
		await page.keyboard.press('Enter')
		const card = page.getByRole('dialog', { name: /^Comment #/ })
		await expect(card).toContainText('at 60')
		await expect(card).toBeFocused()
		await page.keyboard.press('Escape')
		await expect(card).toHaveCount(0)
		await expect(single).toBeFocused()
		await page.keyboard.press('Tab')
		await page.keyboard.press('Enter')
		await expect(card).toContainText('at 85')
		await expect(card).toContainText('1 of 3')
		await card.getByRole('button', { name: 'Next Comment' }).click()
		await expect(card).toContainText('at 86')
		await expect(card).toContainText('2 of 3')
		await page.keyboard.press('Escape')
		await expect(page.getByRole('button', { name: '3 Comments at 00:00:03:10' })).toBeFocused()
		expect(await page.locator('video.deliver-player__video').evaluate((element) => Math.floor(element.currentTime * 25 + 0.001))).toBe(60)
		// The bar grows under a mouse, on a narrow window too, not under a finger
		await page.setViewportSize({ width: 900, height: 800 })
		await page.locator('.deliver-player__timeline').hover()
		await expect(page.locator('.deliver-player__track')).toHaveCSS('height', '12px')
		const [knob, track] = await Promise.all(['.deliver-player__timeline', '.deliver-player__track'].map((each) => page.locator(each).boundingBox()))
		expect(track.y + track.height / 2).toBeCloseTo(knob.y + knob.height / 2, 0)
		await page.setViewportSize({ width: 1280, height: 720 })

		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
		const touchPage = await phone.newPage()
		await login(touchPage)
		const video = touchPage.locator('video.deliver-player__video')
		const frame = () => video.evaluate((element) => Math.floor(element.currentTime * 25 + 0.001))
		for (const edge of ['top', 'bottom']) {
			await touchPage.goto(`/apps/deliver/versions/${newest}`)
			await expect(video).toHaveJSProperty('readyState', 4)
			const bar = await touchPage.locator('.deliver-player__timeline').boundingBox()
			await touchPage.touchscreen.tap(bar.x + bar.width * 0.855, bar.y + (edge === 'top' ? 2 : bar.height - 2))
			await expect.poll(frame).toBe(85)
			await touchPage.waitForTimeout(300)
			await expect(touchPage.locator('.deliver-player__track')).toHaveCSS('height', '6px')
		}
		// Its lower edge is the bar's over every control of the one row under it: it seeks, and none of them answers
		const bottom = await touchPage.locator('.deliver-player__timeline').boundingBox()
		const menu = touchPage.getByRole('button', { name: 'Playback settings' })
		for (const control of [touchPage.getByRole('button', { name: 'Play', exact: true }), touchPage.locator('.deliver-player__time'), menu]) {
			const box = await control.boundingBox()
			const x = box.x + box.width / 2
			await touchPage.touchscreen.tap(x, bottom.y + bottom.height - 1)
			await expect.poll(frame).toBe(Math.floor((x - bottom.x) / bottom.width * 100))
			await touchPage.waitForTimeout(300)
			expect(await video.evaluate((element) => element.paused)).toBe(true)
			await expect(menu).toHaveAttribute('aria-expanded', 'false')
		}
		// The half of a circle beyond either end is the bar's too
		const ends = await touchPage.locator('.deliver-player__timeline').boundingBox()
		for (const [x, at] of [[ends.x + ends.width + 8, 99], [ends.x - 8, 0]]) {
			await touchPage.touchscreen.tap(x, ends.y + ends.height / 2)
			await expect.poll(frame).toBe(at)
		}
		// Above it the picture keeps its own
		const bar = await touchPage.locator('.deliver-player__timeline').boundingBox()
		await touchPage.touchscreen.tap(bar.x + bar.width * 0.3, bar.y - 4)
		await expect(touchPage.locator('.deliver-player--fullscreen, .deliver-player--filling')).toHaveCount(1)
		await phone.close()
		for (const id of ids) {
			expect((await api.delete(`/ocs/v2.php/apps/deliver/api/v1/comments/${id}?format=json`)).ok()).toBe(true)
		}
		await api.dispose()
	})

	test('a tap on a Comment\'s circle on the bar opens its small card and seeks nowhere, a press beside it or one that moves seeks as anywhere, by mouse, finger and pen', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const project = await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json()
		const newest = Math.max(...project.ocs.data.assets[0].versions.map((each) => each.id))
		const made = await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${newest}/comments?format=json`, { data: { inFrame: 30, body: 'look at me' } })
		const id = (await made.json()).ocs.data.id
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
		const touchPage = await phone.newPage()
		await login(touchPage)
		const touch = await phone.newCDPSession(touchPage)
		const cdp = await context.newCDPSession(page)
		const finger = (x, y) => ({
			down: () => touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }),
			move: (dx) => touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx, y }] }),
			up: () => touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
		})
		const mouse = (x, y) => ({
			down: async () => {
				await page.mouse.move(x, y)
				await page.mouse.down()
			},
			move: (dx) => page.mouse.move(x + dx, y),
			up: () => page.mouse.up(),
		})
		const pen = (x, y) => {
			const send = (type, at, buttons) => cdp.send('Input.dispatchMouseEvent', { type, x: at, y, button: 'left', buttons, clickCount: 1, pointerType: 'pen' })
			let at = x
			return {
				down: () => send('mousePressed', x, 1),
				move: (dx) => {
					at = x + dx
					return send('mouseMoved', at, 1)
				},
				up: () => send('mouseReleased', at, 0),
			}
		}

		for (const [target, pointer] of [[page, mouse], [touchPage, finger], [page, pen]]) {
			await target.goto(`/apps/deliver/versions/${newest}`)
			const video = target.locator('video.deliver-player__video')
			await expect(video).toHaveJSProperty('readyState', 4)
			const frame = () => video.evaluate((element) => Math.floor(element.currentTime * 25 + 0.001))
			const paused = () => video.evaluate((element) => element.paused)
			const bar = await target.locator('.deliver-player__timeline').boundingBox()
			const circle = target.locator('.deliver-player__circle').filter({ hasText: 'D' })
			const box = await circle.boundingBox()
			expect(box.x + box.width / 2).toBeCloseTo(bar.x + bar.width * 0.3, 0)
			// Off its middle, a Frame of its own
			const x = box.x + box.width / 2 - 6
			const { down, move, up } = pointer(x, box.y + box.height / 2)
			const at = (px) => Math.floor((px - bar.x) / bar.width * 100)
			const card = target.getByRole('dialog', { name: /^Comment #/ })

			// Tapped it opens its card over it, inside the window, and the player stays where it was
			await down()
			await up()
			await expect(card).toContainText('look at me')
			await expect(circle).toHaveClass(/--ringed/)
			expect(await frame()).toBe(0)
			expect(await paused()).toBe(true)
			const over = await card.boundingBox()
			expect(over.y + over.height).toBeLessThanOrEqual(box.y)
			expect(over.x).toBeGreaterThanOrEqual(0)
			expect(over.x + over.width).toBeLessThanOrEqual(target.viewportSize().width)
			expect(over.x).toBeLessThan(box.x + box.width / 2)
			expect(over.x + over.width).toBeGreaterThan(box.x + box.width / 2)
			// A press beside it, past its edge, closes the card and is there at once, under the pointer; the playback state stays
			const beside = pointer(box.x - 4, box.y + box.height / 2)
			await beside.down()
			await expect(card).toHaveCount(0)
			await expect.poll(frame).toBe(at(box.x - 4))
			await beside.up()
			await target.waitForTimeout(400)
			expect(await frame()).toBe(at(box.x - 4))
			expect(await paused()).toBe(true)
			await expect(card).toHaveCount(0)
			// Twice in a row on the circle opens it again, no seek
			await down()
			await up()
			await down()
			await up()
			await target.waitForTimeout(400)
			expect(await frame()).toBe(at(box.x - 4))
			await expect(card).toBeVisible()
			await target.keyboard.press('Escape')
			await expect(card).toHaveCount(0)

			// Playing, a press on the circle that moves past the slop is a drag: it holds playback, shows the Frame over the pointer and opens nothing
			await target.getByRole('button', { name: /^Play/ }).first().click()
			await expect.poll(paused).toBe(false)
			await down()
			await move(40)
			await move(120)
			await expect.poll(frame).toBe(at(x + 120))
			expect(await paused()).toBe(true)
			await expect(target.locator('.deliver-player__hover')).toBeVisible()
			await move(0)
			await expect.poll(frame).toBe(at(x))
			await up()
			await expect.poll(paused).toBe(false)
			await expect(card).toHaveCount(0)
			// A tap on it while playing opens it and goes on playing
			await down()
			await up()
			await expect(card).toBeVisible()
			await target.waitForTimeout(200)
			expect(await paused()).toBe(false)
			await target.getByRole('button', { name: /^Pause/ }).first().click()
		}
		// A finger held on the circle is a hold, not a tap: the zoomed section opens around the circle's place, and letting go seeks there and opens no card
		await touchPage.goto(`/apps/deliver/versions/${newest}`)
		const video = touchPage.locator('video.deliver-player__video')
		await expect(video).toHaveJSProperty('readyState', 4)
		const held = await touchPage.locator('.deliver-player__circle').filter({ hasText: 'D' }).boundingBox()
		const bar = await touchPage.locator('.deliver-player__timeline').boundingBox()
		const x = held.x + held.width / 2 - 6
		const there = Math.floor((x - bar.x) / bar.width * 100)
		const hold = finger(x, held.y + held.height / 2)
		const frame = () => video.evaluate((element) => Math.floor(element.currentTime * 25 + 0.001))
		await hold.down()
		await expect(touchPage.locator('.deliver-player__loupe')).toBeVisible()
		await expect.poll(frame).toBe(there)
		await expect(touchPage.locator('.deliver-player__loupe-ends span').first()).not.toHaveText('00:00:00:00')
		await hold.up()
		await expect(touchPage.locator('.deliver-player__loupe')).toHaveCount(0)
		await expect.poll(frame).toBe(there)
		await touchPage.waitForTimeout(300)
		await expect(touchPage.getByRole('dialog', { name: /^Comment #/ })).toHaveCount(0)
		// The mouse shows the Frame's time over a circle as beside it
		const box = await page.locator('.deliver-player__circle').filter({ hasText: 'D' }).boundingBox()
		await page.mouse.move(0, 0)
		await expect(page.locator('.deliver-player__hover')).toBeHidden()
		await page.mouse.move(box.x + box.width / 2 + 0.5, box.y + box.height / 2)
		await expect(page.locator('.deliver-player__hover-time')).toHaveText('00:00:01:05')
		await phone.close()
		expect((await api.delete(`/ocs/v2.php/apps/deliver/api/v1/comments/${id}?format=json`)).ok()).toBe(true)
		await api.dispose()
	})

	test('a finger on the timeline holds playback and resumes on lifting only if it played', async () => {
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
		const touchPage = await phone.newPage()
		await login(touchPage)
		await touchPage.goto(`/apps/deliver/versions/${versionId}`)
		const video = touchPage.locator('video.deliver-player__video')
		await expect(video).toHaveJSProperty('readyState', 4)
		const cdp = await phone.newCDPSession(touchPage)
		const bar = await touchPage.locator('.deliver-player__timeline').boundingBox()
		const y = bar.y + bar.height / 2
		const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
		const paused = () => video.evaluate((element) => element.paused)

		// Playing: held while the finger is down, going on from where it lifted
		await touchPage.getByRole('button', { name: 'Play', exact: true }).tap()
		await expect.poll(paused).toBe(false)
		await touch('touchStart', bar.x + bar.width * 0.2)
		await touch('touchMove', bar.x + bar.width * 0.6)
		await expect.poll(paused).toBe(true)
		// The picture followed the finger before it lifted
		await expect.poll(() => video.evaluate((element) => element.currentTime)).toBeGreaterThan(2)
		await touch('touchEnd')
		await expect.poll(paused).toBe(false)
		expect(await video.evaluate((element) => element.currentTime)).toBeGreaterThan(2)

		// A second finger lands during the drag: both lift, and it still goes on
		await touch('touchStart', bar.x + bar.width * 0.2)
		await touch('touchMove', bar.x + bar.width * 0.4)
		await expect.poll(paused).toBe(true)
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bar.x + bar.width * 0.4, y, id: 0 }, { x: bar.x + bar.width * 0.7, y, id: 1 }] })
		await touch('touchEnd')
		await expect.poll(paused).toBe(false)

		// Paused: stays paused
		await touchPage.getByRole('button', { name: 'Pause', exact: true }).tap()
		await touch('touchStart', bar.x + bar.width * 0.2)
		await touch('touchMove', bar.x + bar.width * 0.3)
		await touch('touchEnd')
		await touchPage.waitForTimeout(400)
		expect(await paused()).toBe(true)
		await phone.close()
	})

	test('a click on the Compare timeline starts a side that had run out again', async ({ playwright }) => {
		const stack = await stackOfTwo(playwright)
		await page.goto(`/apps/deliver/compare/${stack[1].id}/${stack[0].id}`)
		const videos = page.locator('.deliver-compare video')
		await expect(videos.first()).toHaveJSProperty('readyState', 4)
		// B runs 50 Frames (2 s) ahead of A, so it is out of picture before A is
		await page.locator('.deliver-compare__offset').fill('50')
		await page.getByRole('button', { name: /^Play \(/ }).click()
		await expect.poll(() => videos.nth(1).evaluate((element) => element.ended), { timeout: 10_000 }).toBe(true)
		const bar = await page.locator('.deliver-compare__timeline').boundingBox()
		await page.mouse.click(bar.x + bar.width * 0.1, bar.y + bar.height / 2)
		await page.waitForTimeout(300)
		expect(await videos.first().evaluate((element) => element.paused)).toBe(false)
		expect(await videos.nth(1).evaluate((element) => element.paused)).toBe(false)
	})

	test('dragging the Compare bar seeks both sides live, B offset from A, holds playback and goes on after', async ({ playwright }) => {
		const stack = await stackOfTwo(playwright)
		await page.goto(`/apps/deliver/compare/${stack[1].id}/${stack[0].id}`)
		const videos = page.locator('.deliver-compare video')
		await expect(videos.first()).toHaveJSProperty('readyState', 4)
		// B stands 25 Frames (1 s) ahead of A
		await page.locator('.deliver-compare__offset').fill('25')
		const times = () => videos.evaluateAll((all) => all.map((video) => video.currentTime))
		const paused = () => videos.evaluateAll((all) => all.map((video) => video.paused))
		const bar = await page.locator('.deliver-compare__timeline').boundingBox()
		const y = bar.y + bar.height / 2
		await page.getByRole('button', { name: /^Play \(/ }).click()
		await expect.poll(paused).toEqual([false, false])
		await page.mouse.move(bar.x + bar.width * 0.1, y)
		await page.mouse.down()
		// A steady drag: A is sought one seek at a time, the latest Frame next, and not once for every move
		// (a drag holds playback once; pausing seeks again, which would abort the seek on its way)
		await videos.first().evaluate((element) => {
			const { get, set } = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')
			window.assigned = 0
			window.settled = 0
			element.addEventListener('seeked', () => window.settled++)
			Object.defineProperty(element, 'currentTime', {
				get: () => get.call(element),
				set: (value) => {
					window.assigned++
					set.call(element, value)
				},
			})
		})
		for (let step = 1; step <= 60; step++) {
			await page.mouse.move(bar.x + bar.width * (0.1 + step * 0.0075), y)
		}
		const drag = await page.evaluate(() => ({ assigned: window.assigned, settled: window.settled }))
		expect(drag.assigned).toBeLessThanOrEqual(drag.settled + 4)
		// Still pressed: both sides are there already, B a second on from A, and neither plays
		await expect.poll(async () => (await times())[0]).toBeGreaterThan(1.8)
		await expect.poll(async () => (await times())[1] - (await times())[0]).toBeCloseTo(1, 1)
		expect(await paused()).toEqual([true, true])
		await page.mouse.up()
		await expect.poll(paused).toEqual([false, false])
		await page.keyboard.press('k')
		await page.locator('.deliver-compare__offset').fill('0')
	})

	test('Shift+arrows jump ten Frames in Compare, both sides together (#391)', async ({ playwright }) => {
		const stack = await stackOfTwo(playwright)
		await page.goto(`/apps/deliver/compare/${stack[1].id}/${stack[0].id}`)
		const videos = page.locator('.deliver-compare video')
		await expect(videos.first()).toHaveJSProperty('readyState', 4)
		await page.locator('.deliver-compare__offset').fill('0')
		const bar = await page.locator('.deliver-compare__timeline').boundingBox()
		await page.mouse.click(bar.x + bar.width * 0.5, bar.y + bar.height / 2)
		await page.locator('.deliver-layout__bar h2').click()
		// Ten Frames on video, as Frame.io does, from the middle of the 4 s clip
		await expect(page.locator('.deliver-compare__timecode')).toContainText('00:00:02:00')
		await page.keyboard.press('Shift+ArrowRight')
		await expect(page.locator('.deliver-compare__timecode')).toContainText('00:00:02:10')
		await page.keyboard.press('Shift+ArrowLeft')
		await page.keyboard.press('Shift+ArrowLeft')
		await expect(page.locator('.deliver-compare__timecode')).toContainText('00:00:01:15')
		const times = await videos.evaluateAll((all) => all.map((video) => video.currentTime))
		expect(times[1]).toBeCloseTo(times[0], 3)
	})

	test('J and L shuttle in Compare, Home and End, M and the arrows set the sound, R, A, W and X (#391)', async ({ playwright }) => {
		const stack = await stackOfTwo(playwright)
		await page.goto(`/apps/deliver/compare/${stack[1].id}/${stack[0].id}`)
		const videos = page.locator('.deliver-compare video')
		await expect(videos.first()).toHaveJSProperty('readyState', 4)
		await page.locator('.deliver-compare__offset').fill('0')
		await page.locator('.deliver-layout__bar h2').click()
		const paused = () => videos.evaluateAll((all) => all.map((video) => video.paused))
		const rates = () => videos.evaluateAll((all) => all.map((video) => video.playbackRate))
		const timecode = page.locator('.deliver-compare__timecode')

		// L plays both sides, again at twice the speed; K stops them
		await page.keyboard.press('l')
		await expect.poll(paused).toEqual([false, false])
		await page.keyboard.press('l')
		await expect.poll(rates).toEqual([2, 2])
		await page.keyboard.press('k')
		await expect.poll(paused).toEqual([true, true])
		// J walks backwards from the end, both sides together, also when its seek onto the last Frame lands on the very end
		// and the browser calls the videos ended, as Chrome does now and then
		await page.keyboard.press('End')
		await expect(timecode).toContainText('00:00:03:24')
		await page.keyboard.press('j')
		await videos.evaluateAll((all) => all.forEach((video) => video.dispatchEvent(new Event('ended'))))
		await expect(timecode).not.toContainText('00:00:03:')
		await page.keyboard.press('k')
		await expect.poll(paused).toEqual([true, true])
		const times = await videos.evaluateAll((all) => all.map((video) => video.currentTime))
		expect(times[1]).toBeCloseTo(times[0], 2)
		await page.keyboard.press('Home')
		await expect(timecode).toContainText('00:00:00:00')
		// End while J runs ends the backwards walk: both stand on the last Frame
		await page.keyboard.press('End')
		await page.keyboard.press('j')
		await expect(timecode).not.toContainText('00:00:03:24')
		await page.keyboard.press('End')
		await page.waitForTimeout(600)
		await expect(timecode).toContainText('00:00:03:24')
		await expect.poll(paused).toEqual([true, true])
		await page.keyboard.press('Home')

		// M mutes both sides at once and brings them back; the arrows turn both down and up
		const level = () => videos.first().evaluate((video) => video.deliverOut ? video.deliverOut.gain.value : (video.muted ? 0 : video.volume))
		await page.keyboard.press('m')
		await expect.poll(level).toBe(0)
		await expect(page.locator('.deliver-compare__flash')).toHaveText('Muted')
		await page.keyboard.press('m')
		await expect.poll(level).toBe(1)
		await page.keyboard.press('ArrowDown')
		await expect.poll(level).toBeCloseTo(0.9, 5)
		await page.keyboard.press('ArrowUp')
		await expect.poll(level).toBe(1)

		// R loops, A alternates, which loops too
		const loop = page.getByRole('button', { name: 'Loop', exact: true })
		await page.keyboard.press('r')
		await expect(loop).toHaveAttribute('aria-pressed', 'true')
		await page.keyboard.press('r')
		await expect(loop).toHaveAttribute('aria-pressed', 'false')
		const alternate = page.getByRole('button', { name: 'Alternate A/B', exact: true })
		if (await alternate.count()) {
			await page.keyboard.press('a')
			await expect(alternate).toHaveAttribute('aria-pressed', 'true')
			await expect(loop).toHaveAttribute('aria-pressed', 'true')
			await page.keyboard.press('a')
			await expect(alternate).toHaveAttribute('aria-pressed', 'false')
			await page.keyboard.press('r')
		}

		// W wipes and goes back side by side, X swaps the sides
		await page.keyboard.press('w')
		await expect(page.locator('.deliver-compare__stage--wipe')).toBeVisible()
		await page.keyboard.press('w')
		await expect(page.locator('.deliver-compare__stage--side')).toBeVisible()
		await page.keyboard.press('x')
		await expect(page).toHaveURL(new RegExp(`/compare/${stack[0].id}/${stack[1].id}$`))

		// X while J runs: the swapped pair stands still where it was
		await expect(videos.first()).toHaveJSProperty('readyState', 4)
		await page.keyboard.press('End')
		await page.keyboard.press('j')
		await expect(timecode).not.toContainText('00:00:03:24')
		await page.keyboard.press('x')
		await expect(page).toHaveURL(new RegExp(`/compare/${stack[1].id}/${stack[0].id}$`))
		await page.waitForTimeout(300)
		const stood = await timecode.textContent()
		await page.waitForTimeout(500)
		await expect(timecode).toHaveText(stood)
	})

	test('a Review Link opens as a list and remembers the cards for itself', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		// The landing page opens only where a link shows several Assets
		const dav = `/remote.php/dav/files/${USER}/${folder}`
		const count = async () => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json()).ocs.data.assets.length
		const before = await count()
		expect((await api.fetch(`${dav}/linklist.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		await expect.poll(count).toBe(before + 1)
		const make = async () => (await (await api.post(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}/links?format=json`)).json()).ocs.data.token
		const [one, other] = [await make(), await make()]
		await api.dispose()

		const visitor = await browser.newContext({ baseURL: BROWSER_URL })
		const reviewer = await visitor.newPage()
		await reviewer.goto(`/apps/deliver/s/${one}`)
		await expect(reviewer.locator('.deliver-landing__card').first()).toBeVisible()
		await expect(reviewer.locator('.deliver-landing__grid--list')).toHaveCount(1)
		await expect(reviewer.locator('.deliver-landing__facts').first()).toContainText('V1')
		// An Asset is picked for the ZIP in rows and in cards
		const pick = reviewer.locator('.deliver-landing__pick:not(:disabled)').first()
		await pick.check()
		await expect(reviewer.getByRole('link', { name: 'Download selection' })).toBeVisible()
		await pick.uncheck()
		await expect(reviewer.getByRole('link', { name: 'Download selection' })).toHaveCount(0)
		await reviewer.getByRole('button', { name: 'Show the Assets as a list' }).click()
		await pick.check()
		await expect(reviewer.getByRole('link', { name: 'Download selection' })).toBeVisible()
		await pick.uncheck()
		await expect(reviewer.locator('.deliver-landing__grid--list')).toHaveCount(0)
		await reviewer.reload()
		await expect(reviewer.locator('.deliver-landing__card').first()).toBeVisible()
		await expect(reviewer.locator('.deliver-landing__grid--list')).toHaveCount(0)
		// Another link of the same Project is still a list
		await reviewer.goto(`/apps/deliver/s/${other}`)
		await expect(reviewer.locator('.deliver-landing__card').first()).toBeVisible()
		await expect(reviewer.locator('.deliver-landing__grid--list')).toHaveCount(1)
		await visitor.close()
		const cleanup = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth })
		await cleanup.fetch(`${dav}/linklist.webm`, { method: 'DELETE' })
		await cleanup.dispose()
	})

	test('a long name takes two smaller lines on its card, breaks where it has no spaces, and shows whole in its title', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const dav = `/remote.php/dav/files/${USER}/${folder}`
		const name = 'interview_with_the_director_rough_cut_colour_graded_final_final_v12_for_the_client_to_approve_before_friday'
		const count = async () => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json()).ocs.data.assets.length
		const before = await count()
		expect((await api.fetch(`${dav}/${name}.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		await expect.poll(count).toBe(before + 1)
		await api.dispose()

		await page.goto(`/apps/deliver/projects/${projectId}`)
		await page.evaluate((key) => localStorage.setItem(key, 'grid'), `deliver.layout.project-${projectId}`)
		await page.reload()
		const long = card(page, name)
		const label = long.locator('.deliver-card__name')
		await expect(label).toHaveAttribute('title', `${name}.webm`)
		const shown = await label.evaluate((element) => {
			const style = getComputedStyle(element)
			return {
				lines: Math.round(element.clientHeight / parseFloat(style.lineHeight)),
				// Past its two lines, or on the second one before its end
				cut: element.scrollHeight > element.clientHeight || [...element.querySelectorAll('.deliver-name__head')].some((head) => head.checkVisibility({ visibilityProperty: true }) && head.scrollWidth > head.clientWidth),
				sideways: element.scrollWidth > element.clientWidth,
				size: parseFloat(style.fontSize),
				body: parseFloat(getComputedStyle(document.body).fontSize),
			}
		})
		expect(shown).toMatchObject({ lines: 2, cut: true, sideways: false })
		expect(shown.size).toBeLessThan(shown.body)
		// What reads it out gets the whole name
		await expect(long.locator('.deliver-card__link')).toHaveAccessibleName(new RegExp(name))
		// The cards beside it in its row are as tall as it
		const row = await page.locator('.deliver-card__link').evaluateAll((links, picked) => {
			const boxes = links.map((link) => link.getBoundingClientRect())
			const own = boxes[links.findIndex((link) => link.textContent.includes(picked))]
			return boxes.filter((box) => Math.abs(box.top - own.top) < 1).map((box) => Math.round(box.height))
		}, name)
		expect(row.length).toBeGreaterThan(1)
		expect(new Set(row).size).toBe(1)

		const cleanup = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth })
		await cleanup.fetch(`${dav}/${name}.webm`, { method: 'DELETE' })
		await cleanup.dispose()
	})

	test('a long name is cut shortly before its end, which stays in view, on its card, its row and the bar', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const dav = `/remote.php/dav/files/${USER}/${folder}`
		const name = 'Franz Liszt - S.141, Grande Étude de Paganini No.2 in E-flat major, Andantino capriccioso, recorded live at the Wiener Konzerthaus on the twelfth of March in the second season of the cycle, first take, rough mix3'
		const count = async () => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json()).ocs.data.assets.length
		const before = await count()
		expect((await api.fetch(`${dav}/${name}.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		await expect.poll(count).toBe(before + 1)
		await api.dispose()

		/** The end of the name as shown, whether it lies in its box, and whether the rest is cut */
		const shownEnd = (label) => label.evaluate((element) => {
			const box = element.getBoundingClientRect()
			const shown = (part) => part.checkVisibility({ visibilityProperty: true })
			const tail = [...element.querySelectorAll('.deliver-name__tail')].find(shown)
			const head = [...element.querySelectorAll('.deliver-name__head')].find(shown)
			if (!tail || !head) {
				return { end: null }
			}
			const own = tail.getBoundingClientRect()
			return {
				end: tail.dataset.text,
				inside: own.width > 0 && own.left >= box.left - 0.5 && own.right <= box.right + 0.5 && own.top >= box.top - 0.5 && own.bottom <= box.bottom + 0.5,
				cut: element.scrollHeight > element.clientHeight || head.scrollWidth > head.clientWidth,
			}
		})
		const shown = { end: 'h mix3', inside: true, cut: true }
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
		try {
			const small = await phone.newPage()
			await login(small)
			for (const at of [page, small]) {
				for (const look of ['grid', 'list']) {
					await at.goto(`/apps/deliver/projects/${projectId}`)
					await at.evaluate(([key, value]) => localStorage.setItem(key, value), [`deliver.layout.project-${projectId}`, look])
					await at.reload()
					const label = card(at, name).locator('.deliver-card__name')
					await expect(label).toHaveAttribute('title', `${name}.webm`)
					expect(await shownEnd(label), `${look} at ${at.viewportSize().width} px`).toEqual(shown)
				}
				await at.goto(await card(at, name).locator('.deliver-card__link').getAttribute('href'))
				const title = at.locator('.deliver-layout__bar h2')
				await expect(title).toHaveAccessibleName(name)
				expect(await shownEnd(title.locator('.deliver-name')), `the bar at ${at.viewportSize().width} px`).toEqual(shown)
			}
		} finally {
			await phone.close()
			const cleanup = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth })
			await cleanup.fetch(`${dav}/${name}.webm`, { method: 'DELETE' })
			await cleanup.dispose()
		}
	})

	test('a Review Link named after a long folder without spaces keeps its heading within a phone\'s width', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const dav = `/remote.php/dav/files/${USER}/${folder}_festival_submission_directors_cut_colour_graded_final`
		expect((await api.fetch(dav, { method: 'MKCOL' })).status()).toBe(201)
		for (const file of ['one', 'two']) {
			expect((await api.fetch(`${dav}/${file}.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		}
		const id = (await (await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav), autoIntake: true } })).json()).ocs.data.id
		const token = (await (await api.post(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}/links?format=json`)).json()).ocs.data.token

		const guest = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: { width: 375, height: 667 } })
		try {
			const reviewer = await guest.newPage()
			await reviewer.goto(`/apps/deliver/s/${token}`)
			const heading = reviewer.locator('.deliver-landing__intro h2')
			await expect(heading).toContainText('festival_submission')
			expect(await heading.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0)
			expect(await reviewer.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
		} finally {
			await guest.close()
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})

	test('a video with sound draws its Waveform in a taller dark bar with a primary played part; one without sound stays as before (#320)', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const dav = `/remote.php/dav/files/${USER}/${folder}`
		expect((await api.fetch(`${dav}/sound.webm`, { method: 'PUT', data: readFileSync(CUT_A) })).status()).toBe(201)
		const assets = async () => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json()).ocs.data.assets
		let soundId
		await expect.poll(async () => {
			soundId = (await assets()).find((asset) => asset.name === 'sound')?.versions[0]?.id
			return Boolean(soundId)
		}).toBe(true)
		await expect.poll(async () => {
			execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', 'deliver:worker', '--once'], { stdio: 'inherit' })
			const body = await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/versions/${soundId}?format=json`)).json()
			return body.ocs.data.versions.find((each) => each.id === soundId)?.derived?.waveform?.state
		}, { timeout: 60_000 }).toBe('ready')

		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
		try {
			const touchPage = await phone.newPage()
			await login(touchPage)

			// Video with sound: 24 px track on desktop, 36 px on phone, containing the positive-half Waveform
			await page.goto(`/apps/deliver/versions/${soundId}`)
			await expect(page.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
			const desktopTrack = page.locator('.deliver-player__track')
			const desktopWave = desktopTrack.locator('.deliver-player__waveform polygon')
			await expect(desktopWave).toBeVisible()
			await expect(desktopTrack).toHaveCSS('height', '24px')
			await expect(page.locator('.deliver-player__timeline')).toHaveCSS('height', '32px')
			// Hovering a mouse keeps the Waveform track's height rather than shrinking it to 12 px
			await page.locator('.deliver-player__timeline').hover()
			await expect(desktopTrack).toHaveCSS('height', '24px')
			// Seeking moves the played part in the primary colour and splits the Waveform's gradient there
			const box = await page.locator('.deliver-player__timeline').boundingBox()
			await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
			const progress = desktopTrack.locator('.deliver-player__progress')
			await expect.poll(async () => (await progress.boundingBox()).width).toBeGreaterThan(box.width * 0.4)
			const primary = await page.evaluate(() => {
				const probe = document.createElement('div')
				probe.style.background = 'var(--color-primary-element)'
				document.querySelector('.deliver-player').append(probe)
				const color = getComputedStyle(probe).backgroundColor
				probe.remove()
				return color
			})
			await expect(progress).toHaveCSS('background-color', primary)
			const stops = await desktopTrack.locator('.deliver-player__waveform linearGradient stop').evaluateAll((elements) => elements.map((each) => ({
				offset: each.getAttribute('offset'),
				color: each.getAttribute('stop-color'),
				opacity: each.getAttribute('stop-opacity'),
			})))
			expect(stops).toHaveLength(2)
			expect(stops[0].offset).toBe(stops[1].offset)
			expect(parseFloat(stops[0].offset)).toBeGreaterThan(40)
			expect(stops[0]).toMatchObject({ color: '#000', opacity: '0.45' })
			expect(stops[1]).toMatchObject({ color: '#fff', opacity: '0.5' })

			await touchPage.goto(`/apps/deliver/versions/${soundId}`)
			await expect(touchPage.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
			await expect(touchPage.locator('.deliver-player__track .deliver-player__waveform polygon')).toBeVisible()
			await expect(touchPage.locator('.deliver-player__track')).toHaveCSS('height', '36px')
			await expect(touchPage.locator('.deliver-player__timeline')).toHaveCSS('height', '48px')
			// Holding a finger on the bar opens the zoomed section with the same 36 px Waveform track inside
			const cdp = await phone.newCDPSession(touchPage)
			const touchBar = await touchPage.locator('.deliver-player__timeline').boundingBox()
			await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: touchBar.x + touchBar.width / 2, y: touchBar.y + touchBar.height / 2 }] })
			const loupe = touchPage.locator('.deliver-player__loupe')
			await expect(loupe).toBeVisible()
			const barWave = touchPage.locator('.deliver-player__track .deliver-player__waveform polygon')
			const loupeWave = loupe.locator('.deliver-player__loupe-track .deliver-player__waveform')
			const loupePolygon = loupeWave.locator('polygon')
			await expect(loupePolygon).toBeVisible()
			await expect(loupeWave.locator('linearGradient')).toHaveCount(0)
			const [x, y, width, height] = (await loupeWave.getAttribute('viewBox')).split(' ').map(Number)
			expect(x).toBeGreaterThan(0)
			expect(y).toBe(0)
			expect(width).toBeGreaterThan(0)
			expect(width).toBeLessThan(100)
			expect(height).toBe(100)
			expect(await loupePolygon.getAttribute('points')).toBe(await barWave.getAttribute('points'))
			expect(await loupePolygon.getAttribute('fill')).toBe(await barWave.getAttribute('fill'))
			await expect(loupe.locator('.deliver-player__loupe-track')).toHaveCSS('height', '36px')
			await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
			await expect(loupe).toHaveCount(0)
			// Upright with the list halfway, the 16:9 stage still fills the width despite the 16 px taller bar
			await touchPage.locator('.deliver-layout__grabber').tap()
			await expect(touchPage.locator('.deliver-layout--middle')).toHaveCount(1)
			for (const width of [360, 393, 390]) {
				await touchPage.setViewportSize({ width, height: PHONE.viewport.height })
				await expect.poll(async () => {
					const stage = await touchPage.locator('.deliver-player__stage').boundingBox()
					return Math.abs(stage.width - width) <= 1 && Math.abs(stage.height - width * 9 / 16) <= 1
				}).toBe(true)
			}

			// Video without sound: thin bar as before, no Waveform, grows to 12 px on mouse hover
			await page.mouse.move(0, 0)
			await page.goto(`/apps/deliver/versions/${versionId}`)
			await expect(page.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
			await expect(page.locator('.deliver-player__waveform')).toHaveCount(0)
			await expect(page.locator('.deliver-player__track')).toHaveCSS('height', '4px')
			await page.locator('.deliver-player__timeline').hover()
			await expect(page.locator('.deliver-player__track')).toHaveCSS('height', '12px')

			await touchPage.goto(`/apps/deliver/versions/${versionId}`)
			await expect(touchPage.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
			await expect(touchPage.locator('.deliver-player__waveform')).toHaveCount(0)
			await expect(touchPage.locator('.deliver-player__track')).toHaveCSS('height', '6px')
		} finally {
			await phone.close()
			await api.fetch(`${dav}/sound.webm`, { method: 'DELETE' })
			await api.dispose()
		}
	})
})

test.describe('The bar on a phone', () => {
	test.describe.configure({ mode: 'default' })
	let browser
	let folder
	let projectId
	/** The Asset's Versions, newest first */
	let versions
	let token
	/** Too long for a phone's bar beside its buttons */
	const NAME = 'final-mix-of-the-trailer-for-the-festival-with-the-long-title'

	test.beforeAll(async ({ playwright }) => {
		await testUser(playwright)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		folder = 'deliver-e2e-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${folder}`
		expect((await api.fetch(dav, { method: 'MKCOL' })).status()).toBe(201)
		const created = await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav), autoIntake: true } })
		projectId = (await created.json()).ocs.data.id
		// One after the other, so the second stacks on the first as its V2
		for (const name of [`${NAME}.webm`, `${NAME}_v2.webm`]) {
			expect((await api.fetch(`${dav}/${name}`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		}
		const assets = async () => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json()).ocs.data.assets
		const asset = async () => (await assets()).find((each) => each.name === NAME)
		await expect.poll(async () => (await asset())?.versions.length).toBe(2)
		// A second Asset, so that Previous and Next Asset are in the bar or its menu, for a Reviewer too
		expect((await api.fetch(`${dav}/teaser.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		await expect.poll(async () => (await assets()).length).toBe(2)
		versions = (await asset()).versions
		// A Due Date adds its line to the name's block in the bar
		expect((await api.put(`/ocs/v2.php/apps/deliver/api/v1/assets/${(await asset()).id}?format=json`, { data: { dueDate: '2030-02-20' } })).ok()).toBe(true)
		token = (await (await api.post(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}/links?format=json`)).json()).ocs.data.token
		await api.dispose()
		browser = await chromium.connectOverCDP(CDP)
	})

	test.afterAll(async ({ playwright }) => {
		await browser?.close()
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)
		await api.fetch(`/remote.php/dav/files/${USER}/${folder}`, { method: 'DELETE' })
		await api.dispose()
	})

	/**
	 * Whether a finger on the middle of it reaches it, not whatever covers it
	 *
	 * @param {import('@playwright/test').Locator} locator - a button
	 * @return {Promise<boolean>}
	 */
	const reachable = (locator) => locator.evaluate((element) => {
		const box = element.getBoundingClientRect()
		const x = box.left + box.width / 2
		const y = box.top + box.height / 2
		return box.width > 0 && x > 0 && x < window.innerWidth && y > 0 && y < window.innerHeight && element.contains(document.elementFromPoint(x, y))
	})

	/**
	 * @param {import('@playwright/test').Page} page - a Review view or Compare
	 * @param {import('@playwright/test').Locator[]} buttons - what the bar has to offer
	 * @param {number} height - the bar's most, one row
	 */
	async function oneRow(page, buttons, height) {
		const bar = page.locator('.deliver-layout__bar')
		await expect(bar).toBeVisible()
		const box = await bar.boundingBox()
		expect(box.height).toBeLessThanOrEqual(height)
		// Nothing runs past the window's edge, in the bar or the page
		expect(await bar.evaluate((element) => element.scrollWidth <= element.clientWidth && document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
		for (const button of buttons) {
			const each = await button.boundingBox()
			expect(each.y).toBeGreaterThanOrEqual(box.y)
			expect(each.y + each.height).toBeLessThanOrEqual(box.y + box.height)
			expect(await reachable(button)).toBe(true)
		}
		// What plays starts under the bar
		const below = await page.locator('.deliver-layout__body').boundingBox()
		expect(below.y).toBeGreaterThanOrEqual(box.y + box.height - 0.5)
	}

	/**
	 * Nothing of the layout lies over the picture's top end corner, where the Comments button floated sideways
	 *
	 * @param {import('@playwright/test').Locator} stage - the picture, or Compare's pictures
	 * @return {Promise<boolean>}
	 */
	const clearCorner = (stage) => stage.evaluate((element) => {
		const box = element.getBoundingClientRect()
		return element.contains(document.elementFromPoint(box.right - 20, box.top + 20))
	})

	test('back, name, Version and Approval stand in one row upright, with Share sideways, fullscreen or writing sideways hide it, and the Comment button shows without the list (#285)', async () => {
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: { width: 393, height: 852 } })
		const page = await phone.newPage()
		await login(page)
		await page.goto(`/apps/deliver/versions/${versions[0].id}`)
		await expect(page.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
		const share = page.getByRole('button', { name: 'Share', exact: true })
		await expect(page.locator('.deliver-layout__bar .deliver-due')).toBeVisible()
		const more = page.getByRole('button', { name: 'More', exact: true })
		const commentButton = page.locator('.deliver-player__controls').getByRole('button', { name: 'Comment', exact: true })
		const buttons = [
			page.getByRole('link', { name: /^Back to/ }),
			page.getByRole('button', { name: 'Approve', exact: true }),
			page.locator('.deliver-layout__bar .deliver-version-picker button'),
		]
		// Sideways what the menu holds upright stands in the bar as icons (#296); upright Share goes into the menu too, so the names keep their room
		const menu = ['Previous Asset', 'Next Asset', 'New Version'].map((name) => page.getByRole('button', { name, exact: true }))
		for (const [width, height] of [[393, 852], [375, 667], [852, 393], [932, 430], [640, 360]]) {
			await page.setViewportSize({ width, height })
			const sideways = width > height
			await expect(page.locator(sideways ? '.deliver-layout--sideways' : '.deliver-layout--upright')).toHaveCount(1)
			// Sideways the list beside the picture opens from the bar, not from a button over the picture
			await oneRow(page, sideways ? [...buttons, share, ...menu, page.getByRole('button', { name: 'Show Comments' })] : [...buttons, more], sideways ? 44 : 56)
			await expect(more).toHaveCount(sideways ? 0 : 1)
			await expect(share).toHaveCount(sideways ? 1 : 0)
			// Without the list in sight the controls offer to comment, as C does on a keyboard
			await expect(commentButton).toHaveCount(sideways ? 1 : 0)
			if (!sideways) {
				// Upright the Project's name over the Asset's keeps room beside the Due Date, where it had a letter left
				expect((await page.locator('.deliver-review__project').boundingBox()).width).toBeGreaterThanOrEqual(96)
			}
			expect(await clearCorner(page.locator('.deliver-player__stage'))).toBe(true)
		}
		// Even on the narrowest sideways the name gives way, not a button; New Version still picks a file
		expect(await page.locator('.deliver-review__title .deliver-name__head').evaluate((head) => head.scrollWidth > head.clientWidth)).toBe(true)
		const chooser = page.waitForEvent('filechooser')
		await menu[2].tap()
		await chooser
		// Upright on the smallest, the long name gives way to the buttons
		await page.setViewportSize({ width: 375, height: 667 })
		await expect(page.locator('.deliver-layout--upright')).toHaveCount(1)
		expect(await page.locator('.deliver-review__title .deliver-name__head').evaluate((head) => head.scrollWidth > head.clientWidth)).toBe(true)
		await more.tap()
		await page.getByRole('menuitem', { name: 'Share' }).tap()
		// A sheet from below (#343)
		const links = page.locator('.deliver-sheet').getByRole('dialog', { name: /^Review Links on/ })
		await expect(links).toBeVisible()
		await page.keyboard.press('Escape')
		await expect(links).toBeHidden()

		// Sideways, Share opens the links as well
		await page.setViewportSize({ width: 852, height: 393 })
		await expect(page.locator('.deliver-layout--sideways')).toHaveCount(1)
		await share.tap()
		await expect(links).toBeVisible()
		await page.keyboard.press('Escape')
		await expect(links).toBeHidden()
		// Writing, the keyboard takes the room: the bar steps aside with the list, and comes back after
		await page.getByRole('button', { name: 'Show Comments' }).tap()
		await page.locator('#deliver-comment-body').tap()
		await expect(page.locator('.deliver-layout__bar')).toBeHidden()
		await page.locator('#deliver-comment-body').blur()
		await expect(page.locator('.deliver-layout__bar')).toBeVisible()
		// Fullscreen covers it
		await page.getByRole('button', { name: 'Hide Comments' }).tap()
		await page.getByRole('button', { name: 'Fullscreen', exact: true }).tap()
		await expect(page.locator('.deliver-player--fullscreen')).toHaveCount(1)
		await expect.poll(() => reachable(share)).toBe(false)
		await page.getByRole('button', { name: 'Leave fullscreen' }).tap()
		await expect(page.locator('.deliver-player--fullscreen')).toHaveCount(0)
		await expect.poll(() => reachable(share)).toBe(true)
		// Upright on the smallest, in fullscreen the Comment button joins the controls: the length gives way, the time stays clear of the buttons
		await page.setViewportSize({ width: 375, height: 667 })
		await page.getByRole('button', { name: 'Fullscreen', exact: true }).tap()
		await expect(commentButton).toBeVisible()
		const time = await page.locator('.deliver-player__time').boundingBox()
		const end = await page.locator('.deliver-player__controls .deliver-player__group--end').boundingBox()
		expect(time.x + time.width).toBeLessThanOrEqual(end.x)
		await page.getByRole('button', { name: 'Leave fullscreen' }).tap()
		await page.setViewportSize({ width: 852, height: 393 })
		// In fullscreen too, the controls' Comment button leaves it and brings the list out beside the picture, with the field to write in
		await page.getByRole('button', { name: 'Fullscreen', exact: true }).tap()
		await expect(page.locator('.deliver-player--fullscreen')).toHaveCount(1)
		await commentButton.tap()
		await expect(page.locator('.deliver-player--fullscreen')).toHaveCount(0)
		await expect(page.locator('.deliver-layout__panel')).toBeVisible()
		await expect(page.locator('#deliver-comment-body')).toBeFocused()
		await phone.close()
	})

	test('on a phone the Approval, the Version picker, the Comment filter, a Comment\'s ⋯ and a Version\'s ⋯ in the Version Stack open as sheets with the entries of the desktop\'s menus (#343)', async ({ playwright }) => {
		test.setTimeout(120000)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const comment = (await (await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${versions[0].id}/comments?format=json`, { data: { inFrame: 1, body: 'menus' } })).json()).ocs.data
		/**
		 * @param {import('@playwright/test').Page} page - a page with one menu or sheet open
		 * @return {Promise<Array>} its entries in their order: role, text, checked and disabled
		 */
		const entries = (page) => page.locator('[role^=menuitem]').evaluateAll((all) => all.filter((each) => each.checkVisibility())
			.map((each) => [each.getAttribute('role'), each.innerText.replace(/\s+/g, ' ').trim(), each.getAttribute('aria-checked'), each.disabled || each.getAttribute('aria-disabled') === 'true']))
		const approval = (page) => page.locator('.deliver-approval').getByRole('button')
		const picker = (page) => page.locator('.deliver-layout__bar .deliver-version-picker').getByRole('button')
		const filter = (page) => page.locator('button.deliver-comments__show, .deliver-comments__show button')
		const commentMenu = (page) => page.locator('.deliver-comment', { hasText: 'menus' }).locator('.deliver-comment__head').getByRole('button', { name: /^(Actions|More)$/ })
		/**
		 * @param {import('@playwright/test').Page} page - logged in
		 * @return {Promise<import('@playwright/test').Locator>} the ⋯ of Version 1 in the Asset's Version Stack, its dialog or sheet open
		 */
		async function stackMenu(page) {
			await page.goto(`/apps/deliver/projects/${projectId}`)
			await card(page, NAME).locator('.deliver-card__more').click()
			await page.getByRole('menuitem', { name: 'Manage Versions' }).click()
			return page.getByRole('dialog', { name: `Versions of ${NAME}` }).locator('.deliver-stack__item', { hasText: 'Version 1' }).getByRole('button', { name: /^(Actions|More)$/ })
		}

		// What the desktop's menus offer, before and after deciding
		const desktop = await browser.newContext({ baseURL: BROWSER_URL, viewport: { width: 1280, height: 800 } })
		const desk = await desktop.newPage()
		await login(desk)
		await desk.goto(`/apps/deliver/versions/${versions[0].id}`)
		const onDesktop = {}
		for (const [name, opener] of [['undecided', approval], ['picker', picker], ['filter', filter], ['comment', commentMenu]]) {
			await opener(desk).click()
			await expect(desk.locator('[role^=menuitem]').first()).toBeVisible()
			onDesktop[name] = await entries(desk)
			await desk.keyboard.press('Escape')
			await expect(desk.locator('[role^=menuitem]:visible')).toHaveCount(0)
		}
		await approval(desk).click()
		await desk.getByRole('menuitemradio', { name: 'Approve this Version' }).click()
		await expect(approval(desk)).toContainText('Approved')
		await approval(desk).click()
		onDesktop.approved = await entries(desk)
		await desk.getByRole('menuitem', { name: 'Take my decision back' }).click()
		await expect(approval(desk)).not.toContainText('Approved')
		await (await stackMenu(desk)).click()
		// With the Version Number's field, the desktop's popover is a dialog of buttons
		const popover = desk.getByRole('dialog', { name: 'Actions' })
		await expect(popover.getByRole('spinbutton', { name: 'Version Number' })).toHaveValue('1')
		onDesktop.stack = (await popover.getByRole('button').evaluateAll((all) => all.map((each) => [each.innerText.trim(), each.disabled]))).filter(([text]) => text) // the field's submit is an icon
		// The desktop's are menus, no sheets
		await expect(desk.locator('.deliver-sheet')).toHaveCount(0)
		await desktop.close()
		expect(onDesktop.undecided.map(([role, , checked]) => [role, checked])).toEqual([['menuitemradio', 'false'], ['menuitemradio', 'false']])
		expect(onDesktop.picker).toHaveLength(2)
		expect(onDesktop.comment.map(([, text]) => text)).toEqual(['Copy link', 'Edit', 'Delete'])
		expect(onDesktop.stack.map(([text]) => text)).toContain('Unstack into its own Asset')

		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: { width: 393, height: 852 } })
		const page = await phone.newPage()
		await login(page)
		await page.goto(`/apps/deliver/versions/${versions[0].id}`)
		/**
		 * @param {string} name - the sheet's name
		 * @return {import('@playwright/test').Locator} the sheet from below of that name
		 */
		const sheet = (name) => page.locator('.deliver-sheet').getByRole('dialog', { name })

		// The Approval: a sheet with its choices marked; a choice closes it and the focus goes back to the button
		await approval(page).tap()
		await expect(sheet('Approval')).toBeVisible()
		expect(await entries(page)).toEqual(onDesktop.undecided)
		await page.getByRole('menuitemradio', { name: 'Approve this Version' }).tap()
		await expect(sheet('Approval')).toHaveCount(0)
		await expect(approval(page)).toHaveAccessibleName('Approved')
		await expect(approval(page)).toBeFocused()
		await approval(page).tap()
		expect(await entries(page)).toEqual(onDesktop.approved)
		await expect(sheet('Approval').locator('[aria-checked=true] .icon-vue')).toHaveCount(2)
		await page.getByRole('menuitem', { name: 'Take my decision back' }).tap()
		await expect(approval(page)).toHaveAccessibleName('Approve')

		// The Version picker: each Version with who delivered it, the shown one marked; another opens it
		await picker(page).tap()
		await expect(sheet('Version')).toBeVisible()
		expect(await entries(page)).toEqual(onDesktop.picker)
		await page.getByRole('menuitemradio', { name: /^Version 1/ }).tap()
		await expect(page).toHaveURL(new RegExp(`/versions/${versions[1].id}$`))
		await page.goto(`/apps/deliver/versions/${versions[0].id}`)

		// The Comment filter and a Comment's ⋯, from the list pulled up
		const grabber = page.locator('.deliver-layout__grabber')
		await grabber.tap()
		await grabber.tap()
		await expect(page.locator('.deliver-layout--up')).toHaveCount(1)
		await filter(page).tap()
		await expect(sheet('Filter')).toBeVisible()
		expect(await entries(page)).toEqual(onDesktop.filter)
		await page.getByRole('menuitemradio', { name: 'Resolved', exact: true }).tap()
		await expect(sheet('Filter')).toHaveCount(0)
		await expect(filter(page)).toHaveText('Resolved')
		await expect(page.locator('.deliver-comment', { hasText: 'menus' })).toHaveCount(0)
		await filter(page).tap()
		await page.getByRole('menuitemradio', { name: 'All Comments' }).tap()
		await commentMenu(page).tap()
		await expect(sheet(/^Comment #/)).toBeVisible()
		expect(await entries(page)).toEqual(onDesktop.comment)
		await page.getByRole('menuitem', { name: 'Edit' }).tap()
		await expect(sheet(/^Comment #/)).toHaveCount(0)
		await expect(page.locator('.deliver-comment', { has: page.locator('textarea') })).toHaveCount(1)

		// A Version's ⋯ in the Version Stack's sheet: a sheet on top of it, Escape and Tab stay in the upper one
		const more = await stackMenu(page)
		const stack = sheet(`Versions of ${NAME}`)
		await more.tap()
		const version = sheet('Version 1')
		await expect(version).toBeVisible()
		await expect(version).toHaveCSS('transform', 'none')
		expect((await entries(page)).map(([, text, , disabled]) => [text, disabled])).toEqual(onDesktop.stack)
		const box = await version.boundingBox()
		expect(await version.evaluate((element, [x, y]) => element.contains(document.elementFromPoint(x, y)), [box.x + box.width / 2, box.y + box.height / 2])).toBe(true)
		for (let i = 0; i < 5; i++) {
			await page.keyboard.press('Tab')
			expect(await version.evaluate((element) => element.contains(document.activeElement))).toBe(true)
		}
		await page.keyboard.press('Escape')
		await expect(version).toHaveCount(0)
		await expect(stack).toBeVisible()
		await expect(more).toBeFocused()
		// The Version Number from its field: refused below 1, the Stack's sheet says why
		await more.tap()
		const number = version.getByRole('spinbutton', { name: 'Version Number' })
		await expect(number).toHaveValue('1')
		await number.fill('0')
		await number.press('Enter')
		await expect(version).toHaveCount(0)
		await expect(stack).toContainText('A Version Number is a whole number from 1 up.')
		await page.keyboard.press('Escape')
		await expect(stack).toHaveCount(0)
		await phone.close()
		await api.delete(`/ocs/v2.php/apps/deliver/api/v1/comments/${comment.id}?format=json`)
		await api.dispose()
	})

	test('on a desktop the arrows to the other Assets stay clear of the decision and the other buttons, in German too, and the name keeps room', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const decide = (status) => api.put(`/ocs/v2.php/apps/deliver/api/v1/versions/${versions[0].id}/approval?format=json`, { data: { status } })
		expect((await decide('changes')).ok()).toBe(true)
		const desktop = await browser.newContext({ baseURL: BROWSER_URL, viewport: { width: 1440, height: 900 } })
		try {
			const page = await desktop.newPage()
			await login(page)
			for (const [language, label] of [['en', 'Changes requested'], ['de', 'Änderungen gewünscht']]) {
				await page.setViewportSize({ width: 1440, height: 900 })
				await page.goto(`/apps/deliver/versions/${versions[0].id}?forceLanguage=${language}`)
				await expect(page.locator('.deliver-approval__menu')).toContainText(label)
				for (const width of [1024, 1100, 1280, 1366, 1440]) {
					await page.setViewportSize({ width, height: 800 })
					const at = await page.evaluate(() => {
						const box = (selector) => document.querySelector(`.deliver-layout__bar ${selector}`).getBoundingClientRect()
						return { due: box('.deliver-due').right, name: box('.deliver-review__title').width, stepper: box('.deliver-stepper'), approval: box('.deliver-approval').left, last: box('.deliver-layout__end > :last-child').right }
					})
					const where = `${language} at ${width} px: ${JSON.stringify(at)}`
					expect(at.due, where).toBeLessThanOrEqual(at.stepper.left)
					expect(at.stepper.right, where).toBeLessThanOrEqual(at.approval)
					expect(at.last, where).toBeLessThanOrEqual(width)
					expect(at.name, where).toBeGreaterThanOrEqual(80)
				}
			}
		} finally {
			await desktop.close()
			await decide(null)
			await api.dispose()
		}
	})

	test('a Reviewer\'s link and Compare keep their bar sideways, with the Comments button in it (#285)', async () => {
		const guest = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: { width: 852, height: 393 } })
		const reviewer = await guest.newPage()
		await reviewer.goto(`/apps/deliver/s/${token}/versions/${versions[0].id}`)
		await expect(reviewer.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
		await expect(reviewer.locator('.deliver-layout__bar .deliver-due')).toBeVisible()
		// Only to read: no pointer over it
		await expect(reviewer.locator('.deliver-layout__bar span.deliver-due__button')).toHaveCSS('cursor', 'default')
		// Previous, Next Asset and Download stand in the bar, no menu left (#296)
		const reviewerButtons = [
			reviewer.getByRole('button', { name: 'All Assets' }),
			reviewer.locator('.deliver-layout__bar .deliver-version-picker').first(),
			...['Previous Asset', 'Next Asset'].map((name) => reviewer.getByRole('button', { name, exact: true })),
			reviewer.getByRole('link', { name: 'Download the original' }),
			reviewer.getByRole('button', { name: 'Show Comments' }),
		]
		for (const [width, height] of [[852, 393], [932, 430], [640, 360]]) {
			await reviewer.setViewportSize({ width, height })
			await expect(reviewer.locator('.deliver-layout--sideways')).toHaveCount(1)
			await oneRow(reviewer, reviewerButtons, 44)
			await expect(reviewer.getByRole('button', { name: 'More', exact: true })).toHaveCount(0)
			// The long name ends short of the buttons, not under them
			const title = await reviewer.locator('.deliver-layout__bar .deliver-layout__title').boundingBox()
			expect(title.x + title.width).toBeLessThanOrEqual((await reviewerButtons[1].boundingBox()).x)
			expect(await clearCorner(reviewer.locator('.deliver-player__stage'))).toBe(true)
		}
		await guest.close()

		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: { width: 852, height: 393 } })
		const page = await phone.newPage()
		await login(page)
		await page.goto(`/apps/deliver/compare/${versions[1].id}/${versions[0].id}`)
		await expect(page.locator('.deliver-compare video').first()).toHaveJSProperty('readyState', 4)
		for (const [width, height] of [[852, 393], [932, 430], [640, 360]]) {
			await page.setViewportSize({ width, height })
			await expect(page.locator('.deliver-layout--sideways')).toHaveCount(1)
			await oneRow(page, [page.getByRole('link', { name: 'Back to the Review' }), page.getByRole('radio').first(), page.getByRole('button', { name: 'Show Comments' })], 44)
			expect(await clearCorner(page.locator('.deliver-compare__stage'))).toBe(true)
		}
		await page.getByRole('link', { name: 'Back to the Review' }).tap()
		await expect(page).toHaveURL(new RegExp(`/versions/${versions[0].id}$`))
		await phone.close()
	})
})

test.describe('Menus on a phone', () => {
	test.describe.configure({ mode: 'default' })
	let browser
	let folder
	let projectId
	/** Longer than any row or card shows whole */
	const NAME = 'the-final-mix-of-the-trailer-for-the-festival-in-autumn-with-its-very-long-title.webm'
	const UPRIGHT = { width: 393, height: 852 }
	/** What the pages of a test threw; any of it fails the test */
	let errors = []

	/**
	 * @param {import('@playwright/test').Page} page - a page of this test
	 * @return {import('@playwright/test').Page} the same, its errors collected
	 */
	const watched = (page) => page.on('pageerror', (error) => errors.push(error.message))

	test.beforeEach(() => {
		errors = []
	})

	test.afterEach(() => {
		expect(errors).toEqual([])
	})
	const SIDEWAYS = { width: 852, height: 393 }
	/** The Version of the other Asset, which the tests of the sheet's head rename and date */
	let otherVersion

	test.beforeAll(async ({ playwright }) => {
		await testUser(playwright)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		folder = 'deliver-e2e-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${folder}`
		expect((await api.fetch(dav, { method: 'MKCOL' })).status()).toBe(201)
		for (const name of [NAME, 'other.webm']) {
			expect((await api.fetch(`${dav}/${name}`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		}
		const created = await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav), autoIntake: true } })
		projectId = (await created.json()).ocs.data.id
		const assets = async () => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json()).ocs.data.assets
		// Ready, so that the menus offer what they offer for a ready video: read and made, which no page load here starts
		execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', 'deliver:worker', '--once'], { stdio: 'inherit' })
		await expect.poll(async () => (await assets()).filter((asset) => asset.versions[0].state === 'ready' && !asset.versions[0].processing).length, { timeout: 30000 }).toBe(2)
		const long = (await assets()).find((asset) => asset.versions[0].name === NAME)
		otherVersion = (await assets()).find((asset) => asset.versions[0].name === 'other.webm').versions[0].id
		expect((await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${long.versions[0].id}/comments?format=json`, { data: { inFrame: 1, body: 'one' } })).ok()).toBe(true)
		await api.dispose()
		browser = await chromium.connectOverCDP(CDP)
	})

	test.afterAll(async ({ playwright }) => {
		await browser?.close()
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)
		await api.fetch(`/remote.php/dav/files/${USER}/${folder}`, { method: 'DELETE' })
		await api.dispose()
	})

	/**
	 * @param {import('@playwright/test').Locator} menu - a menu or a sheet
	 * @return {Promise<string[]>} the labels of its entries, in their order
	 */
	const labels = (menu) => menu.getByRole('menuitem').evaluateAll((items) => items.map((item) => {
		// Without the line under a label, which describes the entry (#310)
		const copy = item.cloneNode(true)
		copy.querySelectorAll('[class$=__description]').forEach((line) => line.remove())
		return copy.textContent.trim()
	}))

	/**
	 * @param {string[]} entries - labels of an Asset's menu
	 * @return {string[]} the same without the entry that is there only once the Project has a Review Link, which other tests here make
	 */
	const withoutLinks = (entries) => entries.filter((label) => label !== 'Add to a Review Link…')

	/**
	 * @param {import('@playwright/test').Page} page - any page
	 * @return {import('@playwright/test').Locator} the sheet the long name's menu opens in
	 */
	const sheetOf = (page) => page.getByRole('dialog', { name: NAME })

	/**
	 * Waits until a BottomSheet's 0.2 s slide-in animation (`deliver-sheet-in`)
	 * has finished so `boundingBox()`, `elementFromPoint()` and strip taps see
	 * the resting sheet instead of a panel still moving up across the screen (#315).
	 *
	 * @param {import('@playwright/test').Locator} sheet - the sheet's dialog panel
	 */
	async function sheetReady(sheet) {
		await expect(sheet).toBeVisible()
		await expect(sheet).toHaveCSS('transform', 'none')
	}

	/** The entries of the long name's menu on a desktop, read once */
	let onDesktop = null

	/**
	 * @return {Promise<string[]>} what a desktop's menu of the long name offers
	 */
	async function desktopLabels() {
		if (!onDesktop) {
			const desktop = await browser.newContext({ baseURL: BROWSER_URL, viewport: { width: 1280, height: 800 } })
			const page = watched(await desktop.newPage())
			await login(page)
			await page.goto(`/apps/deliver/projects/${projectId}`)
			await page.getByRole('button', { name: /^Actions for the-final-mix/ }).click()
			onDesktop = await labels(page.getByRole('menu'))
			await desktop.close()
		}
		return onDesktop
	}

	/**
	 * A finger strokes down (up, by a negative distance) from the middle of an element, as Playwright has no swipe
	 *
	 * @param {import('@playwright/test').Page} page - the page
	 * @param {import('@playwright/test').Locator} from - where the finger comes down
	 * @param {number} by - how far, in pixels
	 */
	async function strokeDown(page, from, by) {
		const box = await from.boundingBox()
		const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
		const touch = await page.context().newCDPSession(page)
		await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
		for (let step = 1; step <= 5; step++) {
			await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + by * step / 5 }] })
		}
		await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
		await touch.detach()
	}

	test('on a phone the dialogs open as sheets with their actions at the foot, and what opens from one lies on top (#343)', async ({ playwright }) => {
		test.setTimeout(120000)
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: UPRIGHT })
		const page = watched(await phone.newPage())
		await login(page)
		await page.goto(`/apps/deliver/projects/${projectId}`)
		const sheet = (name) => page.locator('.deliver-sheet').getByRole('dialog', { name })
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })

		// From the Asset's menu: its name on top, no ✕, the action at the foot below what scrolls
		const other = card(page, 'other')
		for (const [item, name, action] of [['Manage Versions', 'Versions of other', null], ['Move to Project…', 'Move other to another Project', 'Move']]) {
			await other.locator('.deliver-card__more').tap()
			await page.getByRole('menuitem', { name: item }).tap()
			const dialog = sheet(name)
			await sheetReady(dialog)
			await expect(dialog.locator('.deliver-sheet__header')).toHaveText(name)
			await expect(dialog.getByRole('button', { name: 'Close' })).toHaveCount(0)
			await expect(dialog.locator('.deliver-sheet__footer').getByRole('button')).toHaveText(action ? [action] : [])
			if (action) {
				// An Escape a field inside took already leaves the sheet open, as a dialog does
				await dialog.locator('.v-select input').focus()
				await dialog.locator('.deliver-sheet__body').evaluate((element) => element.addEventListener('keydown', (event) => event.preventDefault(), { once: true }))
				await page.keyboard.press('Escape')
				await expect(dialog).toBeVisible()
			}
			await page.keyboard.press('Escape')
			await expect(dialog).toHaveCount(0)
		}

		// A confirmation from the settings' sheet lies on top of it, and the sheet is still there after it
		await page.getByRole('button', { name: 'Project settings' }).tap()
		const settings = sheet(`Settings of ${folder}`)
		await sheetReady(settings)
		// Rows as in the Asset's sheet: in a group, the text first and the switch at the end
		const mute = settings.locator('.deliver-sheet__group > .checkbox-radio-switch', { hasText: 'Mute notifications' })
		const [text, knob] = [await mute.locator('.checkbox-radio-switch__text').boundingBox(), await mute.locator('.checkbox-radio-switch__icon').boundingBox()]
		expect(text.x + text.width).toBeLessThanOrEqual(knob.x)
		// Every on/off setting a switch, the Members' Share and Approve too
		// The phone's own pickers, side by side, and a pick saves
		const [rate, shown] = [settings.getByLabel('Default frame rate'), settings.getByLabel('Show time as')]
		expect(await rate.evaluate((element) => element.tagName)).toBe('SELECT')
		expect((await rate.boundingBox()).y).toBe((await shown.boundingBox()).y)
		const fps = async () => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json()).ocs.data.fps
		const before = await fps()
		await rate.selectOption('50/1')
		await expect.poll(async () => (await fps()).num).toBe(50)
		await rate.selectOption(`${before.num}/${before.den}`)
		await expect.poll(async () => (await fps()).num).toBe(before.num)
		// A pick the server refuses goes back to what is stored: the save's end renders the select again, and Vue sets its value from the Project
		const projectUrl = (url) => url.pathname.endsWith(`/api/v1/projects/${projectId}`)
		await page.route(projectUrl, (route) => route.request().method() === 'GET' ? route.continue() : route.fulfill({ status: 500 }))
		await rate.selectOption('50/1')
		await expect(settings.locator('.notecard--error')).toBeVisible()
		await expect(rate).toHaveValue(`${before.num}/${before.den}`)
		await page.unroute(projectUrl)
		await expect(settings.getByRole('checkbox')).toHaveCount(0)
		// The Members on a tab of their own, Share and Approve switches too; the Project's actions stay with General
		await settings.getByRole('tab', { name: /^Members/ }).tap()
		await expect(settings.getByRole('checkbox')).toHaveCount(0)
		await expect(settings.locator('.deliver-members__row').first().getByRole('switch', { name: 'Share' })).toBeVisible()
		await expect(settings.locator('.deliver-sheet__footer')).toHaveCount(0)
		await settings.getByRole('tab', { name: 'General' }).tap()
		await settings.locator('.deliver-sheet__footer').getByRole('button', { name: 'Delete Project' }).tap()
		const confirm = page.getByRole('dialog', { name: 'Delete Project?' })
		// Taken in: the focus goes back from where the confirmation took it
		await expect(confirm.getByRole('switch', { name: /to the trash/ })).toBeFocused()
		await confirm.getByRole('button', { name: 'Cancel' }).tap()
		await expect(confirm).toHaveCount(0)
		await expect(settings.getByRole('button', { name: 'Delete Project' })).toBeFocused()
		await expect(settings).toBeVisible()
		await page.keyboard.press('Escape')
		await expect(settings).toHaveCount(0)

		// A sheet from the open navigation takes the focus from it: Escape closes the sheet alone, and the focus goes back to its button
		await page.getByRole('button', { name: 'Open navigation' }).tap()
		const navigation = page.locator('.app-navigation')
		const create = navigation.getByRole('button', { name: 'Create Review Link' })
		await create.tap()
		const link = page.locator('.deliver-sheet').getByRole('dialog').first()
		await sheetReady(link)
		await expect(link).toBeFocused()
		await page.keyboard.press('Escape')
		await expect(link).toHaveCount(0)
		await expect(navigation).not.toHaveClass(/app-navigation--closed/)
		await expect(create).toBeFocused()

		// A Review Link's settings, its Reviewers and its Activity on tabs of one sheet
		await navigation.locator('.app-navigation-entry').filter({ hasText: 'Whole Project' }).first().tap()
		await sheetReady(link)
		await expect(link.getByRole('tab')).toHaveText(['Settings', /^Reviewers/, 'Activity'])
		// Named once, on top; on its Settings copying first and deleting last as rows; on/off as switches, what it shows as radios
		const rows = link.getByRole('tabpanel').locator('.deliver-sheet__item')
		await expect(rows.first()).toHaveText('Copy link')
		await expect(rows.last()).toHaveText('Delete link')
		await expect(link.getByRole('checkbox')).toHaveCount(0)
		await expect(link.getByRole('radio')).toHaveCount(2)
		await expect(link.locator('.deliver-sheet__footer')).toHaveCount(0)
		// Inviting at the foot of the Reviewers; the Activity in the sheet itself, no sheet on top
		await link.getByRole('tab', { name: /^Reviewers/ }).tap()
		await expect(link.locator('.deliver-sheet__footer').getByRole('button')).toHaveText(['Invite a Reviewer'])
		await link.getByRole('tab', { name: 'Activity' }).tap()
		await expect(link.getByRole('tabpanel')).toContainText('Nobody has opened the link yet.')
		await expect(page.locator('.deliver-sheet')).toHaveCount(1)
		await page.keyboard.press('Escape')
		await expect(page.locator('.deliver-sheet')).toHaveCount(0)
		await expect(navigation).not.toHaveClass(/app-navigation--closed/)

		// Share in the Review view: the links on the Asset as a sheet, and a link's own sheet on top of it, which Escape closes alone
		await page.goto(`/apps/deliver/versions/${otherVersion}`)
		await page.getByRole('button', { name: 'More', exact: true }).tap()
		await page.getByRole('menuitem', { name: 'Share' }).tap()
		const links = sheet(/^Review Links on/)
		await sheetReady(links)
		const whole = links.getByRole('button', { name: /^Whole Project/ }).first()
		await whole.tap()
		const onTop = page.locator('.deliver-sheet').getByRole('dialog').last()
		await sheetReady(onTop)
		await expect(page.locator('.deliver-sheet')).toHaveCount(2)
		await expect(onTop.getByRole('tab', { name: 'Settings' })).toHaveAttribute('aria-selected', 'true')
		await page.keyboard.press('Escape')
		await expect(page.locator('.deliver-sheet')).toHaveCount(1)
		await expect(links).toBeVisible()
		await expect(whole).toBeFocused()
		await page.keyboard.press('Escape')
		await expect(page.locator('.deliver-sheet')).toHaveCount(0)
		await page.goto(`/apps/deliver/projects/${projectId}`)
		await page.getByRole('button', { name: 'Open navigation' }).tap()

		// A form: the sheet stands on a phone's keyboard, the field one writes in and Invite above it, and Invite saves
		await page.locator('.app-navigation').getByRole('button', { name: 'Invite a Reviewer' }).tap()
		const invite = sheet('Invite a Reviewer')
		await sheetReady(invite)
		const name = invite.getByRole('combobox', { name: 'Name' })
		await expect(invite.getByRole('checkbox')).toHaveCount(0)
		// One field below the other on a phone
		const [nameBox, emailBox] = [await name.boundingBox(), await invite.getByLabel('Email (optional)').boundingBox()]
		expect(emailBox.y).toBeGreaterThanOrEqual(nameBox.y + nameBox.height)
		await name.tap()
		const body = invite.locator('.deliver-sheet__body')
		const submit = invite.locator('.deliver-sheet__footer').getByRole('button', { name: 'Invite', exact: true })
		/** An iPhone's keyboard with its suggestions, in CSS pixels */
		const KEYBOARD = 336
		/**
		 * The visual viewport as a keyboard leaves it; the layout viewport stays (iOS, Chrome's default)
		 *
		 * @param {number} height - what is left of the window above the keyboard
		 * @param {number} offsetTop - how far the browser scrolled the page up under it
		 */
		const keyboard = (height, offsetTop = 0) => page.evaluate(([height, offsetTop]) => {
			Object.defineProperty(window.visualViewport, 'height', { configurable: true, get: () => height })
			Object.defineProperty(window.visualViewport, 'offsetTop', { configurable: true, get: () => offsetTop })
			window.visualViewport.dispatchEvent(new Event('resize'))
		}, [height, offsetTop])
		const sheetEdges = async () => {
			const [box, button] = [await invite.boundingBox(), await submit.boundingBox()]
			return [Math.round(box.y), Math.round(box.y + box.height), Math.round(button.y + button.height)]
		}
		const room = UPRIGHT.height - KEYBOARD
		await keyboard(room)
		await expect.poll(async () => (await sheetEdges())[1]).toBe(room)
		expect((await sheetEdges())[2]).toBeLessThanOrEqual(room)
		// Safari scrolled the page by 120 px under the keyboard: the sheet follows to the keyboard's edge, below the top of what is seen
		await keyboard(room, 120)
		await expect.poll(async () => (await sheetEdges())[1]).toBe(120 + room)
		expect((await sheetEdges())[0]).toBeGreaterThanOrEqual(120)
		// Chrome told to resize the page (interactive-widget=resizes-content): the window itself shrinks, and the sheet is not lifted twice
		await page.setViewportSize({ width: UPRIGHT.width, height: room })
		await keyboard(room)
		await expect.poll(async () => (await sheetEdges())[1]).toBe(room)
		await page.setViewportSize(UPRIGHT)
		await keyboard(room)
		await expect.poll(async () => (await sheetEdges())[1]).toBe(room)
		// Out of sight in the body, the field comes back as the keyboard moves
		await body.evaluate((element) => {
			element.scrollTop = element.scrollHeight
		})
		expect(await body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
		await keyboard(room - 20)
		await expect.poll(async () => {
			const [room, field] = [await body.boundingBox(), await name.boundingBox()]
			return field.y >= room.y && field.y + field.height <= room.y + room.height
		}).toBe(true)
		await expect(name).toBeFocused()
		// Its suggestions stay above the keyboard too
		const run = randomBytes(3).toString('hex')
		const cards = [0, 1, 2, 3, 4].map((index) => `/remote.php/dav/addressbooks/users/${USER}/contacts/deliver-e2e-${run}-${index}.vcf`)
		for (const [index, card] of cards.entries()) {
			const vcard = `BEGIN:VCARD\r\nVERSION:3.0\r\nUID:deliver-e2e-${run}-${index}\r\nFN:Quill ${run} ${index}\r\nEMAIL:q${index}@studio.test\r\nEND:VCARD\r\n`
			expect((await api.fetch(card, { method: 'PUT', data: vcard, headers: { 'Content-Type': 'text/vcard' } })).status()).toBe(201)
		}
		await keyboard(300)
		await name.pressSequentially(run)
		await expect(page.getByRole('option')).toHaveCount(5)
		const suggestions = await page.getByRole('listbox').boundingBox()
		expect(suggestions.y + suggestions.height).toBeLessThanOrEqual(300)
		// Safari moves what is seen without resizing it: the sheet and the suggestions under the field follow
		const scrolled = (offsetTop) => page.evaluate((offsetTop) => {
			Object.defineProperty(window.visualViewport, 'offsetTop', { configurable: true, get: () => offsetTop })
			window.visualViewport.dispatchEvent(new Event('scroll'))
		}, offsetTop)
		for (const offsetTop of [120, 0]) {
			await scrolled(offsetTop)
			await expect.poll(async () => {
				const [list, field] = [await page.getByRole('listbox').boundingBox(), await name.boundingBox()]
				return list.y >= field.y + field.height && list.y + list.height <= offsetTop + 300
			}).toBe(true)
		}
		await name.press('Escape')
		await expect(page.getByRole('listbox')).toHaveCount(0)
		await expect(invite).toBeVisible()
		for (const card of cards) {
			await api.fetch(card, { method: 'DELETE' })
		}
		await keyboard(room)
		const who = 'Rhea ' + randomBytes(3).toString('hex')
		await name.fill(who)
		await submit.tap()
		await expect(invite).toHaveCount(0)
		const listed = await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}/links?format=json`)).json()
		expect(listed.ocs.data.reviewers.map((each) => each.name)).toContain(who)
		await api.dispose()
		await phone.close()
	})

	test('on a desktop the dialogs stay dialogs (#343)', async () => {
		const desktop = await browser.newContext({ baseURL: BROWSER_URL, viewport: { width: 1280, height: 800 } })
		const page = watched(await desktop.newPage())
		await login(page)
		await page.goto(`/apps/deliver/projects/${projectId}`)
		await page.getByRole('button', { name: 'Project settings' }).click()
		const settings = page.getByRole('dialog', { name: `Settings of ${folder}` })
		await expect(settings.getByRole('button', { name: 'Delete Project' })).toBeVisible()
		await expect(page.locator('.deliver-sheet')).toHaveCount(0)
		await settings.getByRole('button', { name: 'Close' }).click()
		await expect(settings).toHaveCount(0)
		await desktop.close()
	})

	test('on a desktop the menu stays a menu, and the click outside that closes it only closes it', async () => {
		const desktop = await browser.newContext({ baseURL: BROWSER_URL, viewport: { width: 1280, height: 800 } })
		const page = watched(await desktop.newPage())
		await login(page)
		await page.goto(`/apps/deliver/projects/${projectId}`)
		const more = page.getByRole('button', { name: /^Actions for the-final-mix/ })
		await more.click()
		const menu = page.getByRole('menu')
		await expect(menu).toHaveClass(/deliver-context-menu/)
		await expect(page.getByRole('dialog')).toHaveCount(0)
		// In groups: open, review and share, Versions and media, the file, then what removes it (#310)
		expect(withoutLinks(await labels(menu))).toEqual(['Open', 'New Review Link', 'Set a Due Date', 'Print Review Record', 'Upload a new Version', 'Manage Versions', 'Add Captions…', 'Download', 'Rename…', 'Show in Files', 'Move to Project…', 'Select', 'Remove from Project', 'Delete'])
		await expect(menu.getByRole('separator')).toHaveCount(4)
		// A click on the other row closes the menu and neither ticks nor opens the row (#298)
		await card(page, 'other').locator('.deliver-card__name').click()
		await expect(menu).toHaveCount(0)
		await expect(page.locator('.deliver-card--selected')).toHaveCount(0)
		// A second click on ⋯ closes the menu rather than opening it again
		await more.click()
		await expect(menu).toBeVisible()
		await more.click()
		await expect(menu).toHaveCount(0)
		await page.waitForTimeout(300)
		await expect(menu).toHaveCount(0)
		await desktop.close()
	})

	// Sideways, where the rows' ends lie beside the sheet as beside a small menu, so the taps land where they would without one
	test('on a phone a tap on another row or on ⋯ while the menu is open only closes it (#298)', async () => {
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: SIDEWAYS })
		const page = watched(await phone.newPage())
		await login(page)
		await page.goto(`/apps/deliver/projects/${projectId}`)
		const url = page.url()
		const more = page.getByRole('button', { name: /^Actions for the-final-mix/ })
		const menu = page.getByRole('menu')
		await more.tap()
		await sheetReady(sheetOf(page))
		await expect(menu).toBeVisible()
		// On the other row's still, at the left end
		const other = await card(page, 'other').boundingBox()
		await page.touchscreen.tap(other.x + 40, other.y + other.height / 2)
		await expect(menu).toHaveCount(0)
		await page.waitForTimeout(300)
		expect(page.url()).toBe(url)
		await more.tap()
		await sheetReady(sheetOf(page))
		await expect(menu).toBeVisible()
		await more.tap({ force: true })
		await page.waitForTimeout(300)
		await expect(menu).toHaveCount(0)
		await phone.close()
	})

	for (const viewport of [UPRIGHT, SIDEWAYS]) {
		test(`on a phone ${viewport === UPRIGHT ? 'upright' : 'sideways'} the ⋯ menu of a row opens as a sheet, and a tap on the strip or on ⋯ only closes it`, async () => {
			const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport })
			const page = watched(await phone.newPage())
			await login(page)
			await page.goto(`/apps/deliver/projects/${projectId}`)
			const url = page.url()
			const more = page.getByRole('button', { name: /^Actions for the-final-mix/ })
			await more.tap()
			const sheet = sheetOf(page)
			await sheetReady(sheet)
			// The whole name, the Comment on the still, and the Version
			const name = sheet.locator('.deliver-menu-sheet__name')
			await expect(name).toHaveText(NAME)
			expect(await name.evaluate((element) => element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight)).toBe(true)
			await expect(sheet.locator('.deliver-menu-sheet__still')).toContainText('1')
			await expect(sheet.locator('.deliver-menu-sheet__line')).toContainText('V1')
			// The same entries as on a desktop, in groups, Delete last in red; Rename and the Due Date are in the head (#342)
			expect(withoutLinks(await labels(sheet))).toEqual(withoutLinks(await desktopLabels()).filter((label) => !['Rename…', 'Set a Due Date'].includes(label)))
			expect(await sheet.getByRole('group').count()).toBeGreaterThan(2)
			const remove = sheet.getByRole('menuitem', { name: 'Delete', exact: true })
			expect(await remove.evaluate((element) => getComputedStyle(element).color)).toBe(await page.evaluate(() => {
				const probe = document.createElement('span')
				probe.style.color = 'var(--color-error-text)'
				document.body.append(probe)
				const color = getComputedStyle(probe).color
				probe.remove()
				return color
			}))
			// A strip of the page stays above it; on a phone held sideways the sheet scrolls to its last entry
			const panel = await sheet.boundingBox()
			expect(panel.y).toBeGreaterThanOrEqual(40)
			expect(panel.y + panel.height).toBeCloseTo(viewport.height, 0)
			// A finger scrolls the entries, not the page under them
			const body = sheet.locator('.deliver-sheet__body')
			if (await body.evaluate((element) => element.scrollHeight > element.clientHeight)) {
				await strokeDown(page, sheet.getByRole('menuitem', { name: 'Open', exact: true }), -150)
				await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
				await expect(sheet).toBeVisible()
			}
			await remove.scrollIntoViewIfNeeded()
			await expect(remove).toBeInViewport()

			// A tap on the strip closes the sheet and opens nothing under it (#298): sideways beside the sheet on the other row, upright above it
			const other = await card(page, 'other').boundingBox()
			const strip = viewport === SIDEWAYS ? { x: other.x + 40, y: other.y + other.height / 2 } : { x: viewport.width / 2, y: panel.y / 2 }
			expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).classList.contains('deliver-sheet'), strip)).toBe(true)
			await page.touchscreen.tap(strip.x, strip.y)
			await expect(sheet).toHaveCount(0)
			await page.waitForTimeout(300)
			expect(page.url()).toBe(url)

			// A second tap on ⋯ closes it and does not open it again (#298), where the sheet leaves the button in sight
			await more.tap()
			await sheetReady(sheet)
			const button = await more.boundingBox()
			const [x, y] = [button.x + button.width / 2, button.y + button.height / 2]
			// On the strip, or under the sheet itself where it is high enough to cover the button
			const onStrip = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).classList.contains('deliver-sheet'), { x, y })
			expect(onStrip || await page.evaluate(({ x, y }) => document.querySelector('.deliver-sheet__panel').contains(document.elementFromPoint(x, y)), { x, y })).toBe(true)
			if (viewport === SIDEWAYS) {
				expect(onStrip).toBe(true)
			}
			if (onStrip) {
				await page.touchscreen.tap(x, y)
				await expect(sheet).toHaveCount(0)
				await page.waitForTimeout(300)
				await expect(sheet).toHaveCount(0)
			}
			expect(page.url()).toBe(url)
			await phone.close()
		})
	}

	test('on a phone the sheet closes by Escape and a stroke down, keeps the focus inside, and its entries work', async () => {
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: UPRIGHT })
		const page = watched(await phone.newPage())
		await login(page)
		await page.goto(`/apps/deliver/projects/${projectId}`)
		const url = page.url()
		const more = page.getByRole('button', { name: /^Actions for the-final-mix/ })
		const sheet = sheetOf(page)

		await more.tap()
		await expect(sheet).toBeFocused()
		// The head's pencil and calendar come first (#342), then arrow keys walk the entries, as in the menu on a desktop
		await page.keyboard.press('Tab')
		await expect(sheet.getByRole('button', { name: 'Rename', exact: true })).toBeFocused()
		await page.keyboard.press('Tab')
		await expect(sheet.getByRole('button', { name: /Due Date$/ })).toBeFocused()
		await page.keyboard.press('Tab')
		await expect(sheet.getByRole('menuitem').first()).toBeFocused()
		await page.keyboard.press('ArrowDown')
		await expect(sheet.getByRole('menuitem').nth(1)).toBeFocused()
		await page.keyboard.press('ArrowUp')
		await expect(sheet.getByRole('menuitem').first()).toBeFocused()
		// Tab walks the entries and stays in the sheet
		const count = await sheet.getByRole('menuitem').count()
		for (let step = 0; step <= count; step++) {
			await page.keyboard.press('Tab')
		}
		expect(await sheet.evaluate((element) => element.contains(document.activeElement))).toBe(true)
		await page.keyboard.press('Escape')
		await expect(sheet).toHaveCount(0)
		await expect(more).toBeFocused()

		// A short stroke lets it spring back, a long one closes it
		await more.tap()
		await sheetReady(sheet)
		await strokeDown(page, sheet.locator('.deliver-menu-sheet__name'), 20)
		await expect(sheet).toBeVisible()
		await strokeDown(page, sheet.locator('.deliver-menu-sheet__name'), 200)
		await expect(sheet).toHaveCount(0)
		expect(page.url()).toBe(url)

		// An entry does what it does on a desktop
		await more.tap()
		await sheet.getByRole('menuitem', { name: 'Manage Versions' }).tap()
		await expect(sheet).toHaveCount(0)
		await expect(page.getByRole('dialog', { name: /^Versions of the-final-mix/ })).toBeVisible()
		await page.goto(`/apps/deliver/projects/${projectId}`)

		// Cards open the same sheet
		await page.getByRole('button', { name: 'Display options' }).tap()
		const display = page.getByRole('dialog', { name: 'Display options' })
		await display.getByText('Grid', { exact: true }).tap()
		await page.keyboard.press('Escape')
		await expect(page.locator('.deliver-card--row')).toHaveCount(0)
		await more.tap()
		await expect(sheet).toBeVisible()
		await expect(sheet.locator('.deliver-menu-sheet__name')).toHaveText(NAME)
		await page.keyboard.press('Escape')
		await page.getByRole('button', { name: 'Display options' }).tap()
		await display.getByText('List', { exact: true }).tap()
		await page.keyboard.press('Escape')
		await phone.close()
	})

	test('on a phone the pencil in the sheet\'s head renames the Asset, and the head stays above the keyboard (#342)', async () => {
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: UPRIGHT })
		const page = watched(await phone.newPage())
		await login(page)
		await page.goto(`/apps/deliver/projects/${projectId}`)
		await page.getByRole('button', { name: /^Actions for other/ }).tap()
		const sheet = page.getByRole('dialog', { name: /^other/ })
		await sheetReady(sheet)
		await expect(sheet.getByRole('menuitem', { name: 'Rename…' })).toHaveCount(0)
		const name = sheet.locator('.deliver-menu-sheet__name')
		const field = sheet.getByRole('textbox', { name: 'Name' })
		// The name becomes the field, the part before its extension selected; Escape leaves it, and the sheet open
		await sheet.getByRole('button', { name: 'Rename', exact: true }).tap()
		await expect(field).toBeFocused()
		expect(await field.evaluate((input) => [input.selectionStart, input.selectionEnd])).toEqual([0, 5])
		await expect(sheet).toContainText('actively being worked on')
		await page.keyboard.press('Escape')
		await expect(field).toHaveCount(0)
		await expect(name).toHaveText('other.webm')
		// The focus goes back to the pencil, so a second Escape closes the sheet as ever
		await expect(sheet.getByRole('button', { name: 'Rename', exact: true })).toBeFocused()
		// A new extension is refused in place
		await sheet.getByRole('button', { name: 'Rename', exact: true }).tap()
		await field.fill('other.mov')
		await field.press('Enter')
		await expect(sheet).toContainText('Keep the extension .webm.')
		await expect(field).toBeVisible()
		// Enter saves: the head, the card and the entries follow the new name
		await field.fill('other cut.webm')
		await field.press('Enter')
		await expect(name).toHaveText('other cut.webm')
		await expect(card(page, 'other cut')).toBeVisible()
		await expect(sheet.getByRole('menuitem', { name: 'Download', exact: true })).toHaveAttribute('download', 'other cut.webm')

		// A keyboard leaves a short window: with the entries scrolled to their end, the still and the field stay in sight
		await page.setViewportSize({ width: UPRIGHT.width, height: 420 })
		await sheet.getByRole('button', { name: 'Rename', exact: true }).tap()
		await expect(field).toBeFocused()
		await sheet.locator('.deliver-sheet__body').evaluate((body) => {
			body.scrollTop = body.scrollHeight
		})
		await expect(sheet.getByRole('menuitem', { name: 'Delete', exact: true })).toBeInViewport()
		await expect(sheet.locator('.deliver-menu-sheet__still')).toBeInViewport({ ratio: 1 })
		await expect(field).toBeInViewport({ ratio: 1 })
		// A tap on something else in the sheet saves too
		await field.fill('other.webm')
		await sheet.locator('.deliver-menu-sheet__still').tap()
		await expect(field).toHaveCount(0)
		await expect(name).toHaveText('other.webm')
		await expect(card(page, 'other')).toBeVisible()
		await page.setViewportSize(UPRIGHT)

		// A taken name is told under the field, which stays
		await sheet.getByRole('button', { name: 'Rename', exact: true }).tap()
		await field.fill(NAME)
		await field.press('Enter')
		await expect(sheet).toContainText('A file with this name is already in the folder.')
		await expect(field).toBeVisible()
		// Focus going nowhere, as a phone's keyboard put away, saves nothing and leaves the field
		await field.fill('other kept.webm')
		await field.blur()
		await expect(field).toBeVisible()
		// The check saves it
		await sheet.getByRole('button', { name: 'Rename', exact: true }).tap()
		await expect(name).toHaveText('other kept.webm')
		await expect(card(page, 'other kept')).toBeVisible()

		// Closing the sheet renames nothing, as it does nothing else: by a tap on the strip, and by a stroke down (story 185)
		await sheet.getByRole('button', { name: 'Rename', exact: true }).tap()
		await field.fill('other gone.webm')
		const panel = await sheet.boundingBox()
		await page.touchscreen.tap(UPRIGHT.width / 2, panel.y / 2)
		await expect(sheet).toHaveCount(0)
		// As after any tap on the strip, a moment before the next one (#298)
		await page.waitForTimeout(300)
		const more = page.getByRole('button', { name: /^Actions for other/ })
		await more.tap()
		await sheetReady(sheet)
		await expect(name).toHaveText('other kept.webm')
		await sheet.getByRole('button', { name: 'Rename', exact: true }).tap()
		await field.fill('other gone.webm')
		await strokeDown(page, sheet.locator('.deliver-sheet__grabber'), 200)
		await expect(sheet).toHaveCount(0)
		// Read again from the server: nothing was renamed
		await page.waitForTimeout(500)
		await page.reload()
		await expect(card(page, 'other kept')).toBeVisible()
		await expect(card(page, 'other gone')).toHaveCount(0)

		// A name the server refuses keeps the field, its text and the error; the entry tapped waits for the save and does nothing
		await more.tap()
		await sheetReady(sheet)
		await sheet.getByRole('button', { name: 'Rename', exact: true }).tap()
		await field.fill(NAME)
		await sheet.getByRole('menuitem', { name: 'Select', exact: true }).tap()
		await expect(sheet).toContainText('A file with this name is already in the folder.')
		await expect(field).toHaveValue(NAME)
		await expect(card(page, 'other kept').getByRole('checkbox', { name: 'Select other kept' })).not.toBeChecked()
		// A new extension is refused on a tap elsewhere in the sheet too, the field kept
		await field.fill('other kept.mov')
		await sheet.locator('.deliver-menu-sheet__still').tap()
		await expect(sheet).toContainText('Keep the extension .webm.')
		await expect(field).toHaveValue('other kept.mov')
		// An entry tapped while renaming saves the name and stays open for a fresh tap, which a file picker or a download
		// needs the browser's leave for: Download then fetches the file under its new name
		await field.fill('other dl.webm')
		const downloadEntry = sheet.getByRole('menuitem', { name: 'Download', exact: true })
		await downloadEntry.tap()
		await expect(field).toHaveCount(0)
		await expect(name).toHaveText('other dl.webm')
		await expect(card(page, 'other dl')).toBeVisible()
		await expect(sheet).toBeVisible()
		const download = page.waitForEvent('download')
		await downloadEntry.tap()
		expect((await download).url()).toMatch(/other%20dl\.webm$/)
		await expect(sheet).toHaveCount(0)

		// So does Select, which the second tap then does
		await more.tap()
		await sheetReady(sheet)
		await sheet.getByRole('button', { name: 'Rename', exact: true }).tap()
		await field.fill('other.webm')
		await sheet.getByRole('menuitem', { name: 'Select', exact: true }).tap()
		await expect(field).toHaveCount(0)
		await expect(name).toHaveText('other.webm')
		await sheet.getByRole('menuitem', { name: 'Select', exact: true }).tap()
		await expect(sheet).toHaveCount(0)
		const box = card(page, 'other').getByRole('checkbox', { name: 'Select other' })
		await expect(box).toBeChecked()
		await box.tap()
		await expect(box).not.toBeChecked()

		// Renamed, but the Project not read again: the sheet closes and says why, so no entry is left with the old name
		await more.tap()
		await sheetReady(sheet)
		await sheet.getByRole('button', { name: 'Rename', exact: true }).tap()
		await field.fill('other late.webm')
		const project = new RegExp(`/api/v1/projects/${projectId}(\\?|$)`)
		await page.route(project, (route) => route.request().method() === 'GET'
			? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ocs: { meta: { message: 'The Project could not be read' } } }) })
			: route.fallback())
		await field.press('Enter')
		await expect(sheet).toHaveCount(0)
		await expect(page.getByText('The Project could not be read')).toBeVisible()
		await page.unroute(project)
		await page.reload()
		await expect(card(page, 'other late')).toBeVisible()
		// Back to its name for the tests after this one
		await more.tap()
		await sheetReady(sheet)
		await sheet.getByRole('button', { name: 'Rename', exact: true }).tap()
		await field.fill('other.webm')
		await field.press('Enter')
		await expect(name).toHaveText('other.webm')
		await phone.close()
	})

	test('on a phone the calendar in the sheet\'s head sets, changes and clears the Due Date (#342)', async () => {
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: UPRIGHT })
		const page = watched(await phone.newPage())
		await login(page)
		await page.goto(`/apps/deliver/projects/${projectId}`)
		await page.getByRole('button', { name: /^Actions for other/ }).tap()
		const sheet = page.getByRole('dialog', { name: /^other/ })
		await sheetReady(sheet)
		await expect(sheet.getByRole('menuitem', { name: /Due Date/ })).toHaveCount(0)
		const day = sheet.getByLabel('Due Date', { exact: true })
		await sheet.getByRole('button', { name: 'Set a Due Date' }).tap()
		await day.fill('2030-03-15')
		// Picking a day saves it and closes the field; the head and the card show it
		await expect(day).toHaveCount(0)
		await expect(sheet.locator('.deliver-due')).toContainText('15')
		await expect(card(page, 'other').locator('.deliver-due')).toContainText('15')
		await sheet.getByRole('button', { name: /^Due / }).tap()
		await expect(day).toHaveValue('2030-03-15')
		await day.fill('2030-03-16')
		await expect(card(page, 'other').locator('.deliver-due')).toContainText('16')
		// The Due Date stands in the line under the name, the calendar alone where none is set
		await expect(sheet.locator('.deliver-menu-sheet__line .deliver-due')).toContainText('16')
		// The date field's own clear empties it, which clears the Due Date
		await sheet.getByRole('button', { name: /^Due / }).tap()
		await day.fill('')
		await expect(card(page, 'other').locator('.deliver-due')).toHaveCount(0)
		await sheet.getByRole('button', { name: 'Set a Due Date' }).tap()
		await day.fill('2030-03-16')
		await sheet.getByRole('button', { name: /^Due / }).tap()
		await sheet.getByRole('button', { name: 'Clear the Due Date' }).tap()
		await expect(sheet.locator('.deliver-due')).toHaveCount(0)
		await expect(card(page, 'other').locator('.deliver-due')).toHaveCount(0)
		await expect(sheet.getByRole('button', { name: 'Set a Due Date' })).toBeVisible()
		await phone.close()
	})

	test('on a phone the Review view\'s ⋯ opens the same sheet, with the pencil and the calendar in its head (#342)', async () => {
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: UPRIGHT })
		const page = watched(await phone.newPage())
		await login(page)
		await page.goto(`/apps/deliver/versions/${otherVersion}`)
		await page.getByRole('button', { name: 'More', exact: true }).tap()
		const sheet = page.getByRole('dialog', { name: /^other/ })
		await sheetReady(sheet)
		await expect(sheet.locator('.deliver-menu-sheet__line')).toContainText('V1')
		// The pencil sits in the middle of its circle, not at its top
		const [circle, glyph] = await sheet.locator('.deliver-menu-sheet__pencil').evaluate((button) => [button, button.querySelector('svg')].map((each) => each.getBoundingClientRect()).map((box) => box.y + box.height / 2))
		expect(Math.abs(circle - glyph)).toBeLessThanOrEqual(1)
		// Upright Share is in the menu too, ahead of the steps; linking a Source comes last, as the menu beside the Version picker does on a desktop (ADR 0026)
		expect(await labels(sheet)).toEqual(['Share', 'Print Review Record', 'Previous Asset', 'Next Asset', 'New Version', 'Excerpt of another Asset…'])
		// Turned sideways the sheet goes, and turned upright again it stays closed until ⋯ is tapped
		await page.setViewportSize({ width: UPRIGHT.height, height: UPRIGHT.width })
		await expect(sheet).toHaveCount(0)
		await page.setViewportSize(UPRIGHT)
		await expect(page.getByRole('button', { name: 'More', exact: true })).toBeVisible()
		await page.waitForTimeout(500)
		await expect(sheet).toHaveCount(0)
		await page.getByRole('button', { name: 'More', exact: true }).tap()
		await sheetReady(sheet)
		// Renamed there, the bar takes the new name. New Version tapped while renaming saves it and waits for a
		// fresh tap, which the file picker needs: after the wait for the server the tap's leave is spent
		await sheet.getByRole('button', { name: 'Rename', exact: true }).tap()
		const field = sheet.getByRole('textbox', { name: 'Name' })
		await field.fill('other cut.webm')
		const newVersion = sheet.getByRole('menuitem', { name: 'New Version' })
		await newVersion.tap()
		await expect(field).toHaveCount(0)
		await expect(sheet.locator('.deliver-menu-sheet__name')).toHaveText('other cut.webm')
		await expect(page.locator('.deliver-review__title')).toContainText('other cut')
		await expect(sheet).toBeVisible()
		const chooser = page.waitForEvent('filechooser')
		await newVersion.tap()
		await chooser
		await expect(sheet).toHaveCount(0)
		await page.getByRole('button', { name: 'More', exact: true }).tap()
		await sheetReady(sheet)
		await sheet.getByRole('button', { name: 'Rename', exact: true }).tap()
		await field.fill('other.webm')
		await field.press('Enter')
		await expect(page.locator('.deliver-review__title')).not.toContainText('cut')
		// The Due Date set there shows in the bar, and goes again
		await sheet.getByRole('button', { name: 'Set a Due Date' }).tap()
		await sheet.getByLabel('Due Date', { exact: true }).fill('2030-04-20')
		await expect(page.locator('.deliver-layout__bar .deliver-due')).toContainText('20')
		await sheet.getByRole('button', { name: /^Due / }).tap()
		await sheet.getByRole('button', { name: 'Clear the Due Date' }).tap()
		await expect(page.locator('.deliver-layout__bar .deliver-due')).toHaveCount(0)
		// An entry does its own: the next Asset opens, the one after "other" by name
		await sheet.getByRole('menuitem', { name: 'Next Asset' }).tap()
		await expect(sheet).toHaveCount(0)
		await expect(page).not.toHaveURL(new RegExp(`/versions/${otherVersion}$`))
		await phone.close()
	})

	test('on a phone the Review view\'s sheet closes and says so when the view cannot be read again after a rename from its head (#343)', async ({ playwright }) => {
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: UPRIGHT })
		const page = watched(await phone.newPage())
		await login(page)
		await page.goto(`/apps/deliver/versions/${otherVersion}`)
		await page.getByRole('button', { name: 'More', exact: true }).tap()
		const sheet = page.getByRole('dialog', { name: /^other/ })
		await sheetReady(sheet)
		await sheet.getByRole('button', { name: 'Rename', exact: true }).tap()
		await sheet.getByRole('textbox', { name: 'Name' }).fill('other unread.webm')
		// Renamed, but the Version cannot be read again
		await page.route(/\/api\/v1\/versions\/\d+(\?|$)/, (route) => route.request().method() === 'GET' ? route.fulfill({ status: 500, json: { ocs: { meta: { status: 'failure', message: 'Read in vain' }, data: [] } } }) : route.continue())
		await page.keyboard.press('Enter')
		await expect(sheet).toHaveCount(0)
		await expect(page.locator('.deliver-layout__notice').first()).toBeVisible()
		await phone.close()
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth })
		const dav = `/remote.php/dav/files/${USER}/${folder}`
		expect((await api.fetch(`${dav}/other%20unread.webm`, { method: 'MOVE', headers: { Destination: `${URL}${dav}/other.webm` } })).status()).toBe(201)
		await api.dispose()
	})

	test('on a phone a Project\'s menu opens as a sheet with its icon and its Assets', async () => {
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: UPRIGHT })
		const page = watched(await phone.newPage())
		await login(page)
		await page.goto('/apps/deliver/')
		await page.getByRole('button', { name: `Actions for ${folder}` }).tap()
		const sheet = page.getByRole('dialog', { name: folder })
		await sheetReady(sheet)
		await expect(sheet.locator('.deliver-menu-sheet__still svg')).toBeVisible()
		await expect(sheet.locator('.deliver-menu-sheet__line')).toContainText('2 Assets')
		await expect(sheet.getByRole('menuitem', { name: 'Open', exact: true })).toBeVisible()
		const box = await sheet.boundingBox()
		await page.touchscreen.tap(UPRIGHT.width / 2, box.y / 2)
		await expect(sheet).toHaveCount(0)
		await expect(page).toHaveURL(/\/apps\/deliver\/?$/)
		await phone.close()
	})

	test('the Project list takes the display options, kept for it alone, on a desktop and a phone (#345)', async ({ playwright }) => {
		// A Project with badges: 12 Unseen Comments and 3 Assets with changes requested, by a Reviewer
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const busy = 'deliver-e2e-busy-' + randomBytes(3).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${busy}`
		expect((await api.fetch(dav, { method: 'MKCOL' })).status()).toBe(201)
		for (const name of ['alpha.webm', 'bravo.webm', 'charlie.webm']) {
			expect((await api.fetch(`${dav}/${name}`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		}
		const busyId = (await (await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav), autoIntake: true } })).json()).ocs.data.id
		const versions = (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${busyId}?format=json`)).json()).ocs.data.assets.map((asset) => asset.versions[0].id)
		const { token } = (await (await api.post(`/ocs/v2.php/apps/deliver/api/v1/projects/${busyId}/links?format=json`)).json()).ocs.data
		const reviewer = await playwright.request.newContext({ baseURL: URL })
		expect((await reviewer.post(`/apps/deliver/s/${token}/api/reviewer`, { data: { name: 'Mara' } })).ok()).toBe(true)
		for (const version of versions) {
			expect((await reviewer.put(`/apps/deliver/s/${token}/api/versions/${version}/approval`, { data: { status: 'changes' } })).ok()).toBe(true)
			for (let frame = 0; frame < 4; frame++) {
				expect((await reviewer.post(`/apps/deliver/s/${token}/api/versions/${version}/comments`, { data: { inFrame: frame, body: 'here' } })).ok()).toBe(true)
			}
		}
		await reviewer.dispose()
		/**
		 * @param {import('@playwright/test').Page} page - the Project list
		 * @return {Promise<object[]>} the busy Project's badges: their text, and whether each lies whole inside the still, or the row on a list
		 */
		const badges = (page) => page.locator('.deliver-project-card', { hasText: busy }).locator('.deliver-project-card__badge').evaluateAll((all) => all.map((badge) => {
			const own = badge.getBoundingClientRect()
			const box = (badge.closest('.deliver-card__still') ?? badge.closest('.deliver-card__link')).getBoundingClientRect()
			const inside = own.width > 0 && own.height <= 24 && own.left >= box.left - 0.5 && own.right <= box.right + 0.5 && own.top >= box.top - 0.5 && own.bottom <= box.bottom + 0.5
			return { text: badge.textContent.trim(), inside }
		}))
		const whole = [{ text: '12', inside: true }, { text: '3', inside: true }]

		// A still for every tile, which this instance does not render from a WebM
		const still = (context) => context.route(/\/core\/preview/, (route) => route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') }))

		const desktop = await browser.newContext({ baseURL: BROWSER_URL, viewport: { width: 1280, height: 800 } })
		await still(desktop)
		const page = watched(await desktop.newPage())
		await login(page)
		await page.goto('/apps/deliver/')
		const tile = page.locator('.deliver-project-card', { hasText: folder })
		const grid = page.locator('.deliver-projects__grid')
		const columns = () => grid.evaluate((element) => getComputedStyle(element).gridTemplateColumns.trim().split(/\s+/).length)
		// Cards until someone picks the rows
		const listToggle = page.getByRole('button', { name: 'Show the Projects as a list' })
		await expect(listToggle).toHaveAttribute('aria-pressed', 'false')
		await expect(tile).not.toHaveClass(/deliver-card--row/)
		await expect(tile.locator('.deliver-card__meta')).toContainText('2 Assets')
		// The list's own defaults keep its look from before: the still fills its tile, 260 px wide at least
		await expect(tile.locator('.deliver-card__still img')).toHaveCSS('object-fit', 'cover')
		expect((await tile.boundingBox()).width).toBeGreaterThanOrEqual(260)

		await page.getByRole('button', { name: 'Display options' }).click()
		const popover = page.getByRole('dialog', { name: 'Display options' })
		await expect(popover.getByLabel('Show card info')).toBeVisible()
		// A Project list has no folders to collapse
		await expect(popover.getByLabel('Collapse folders')).toHaveCount(0)
		await expect.poll(() => badges(page)).toEqual(whole)
		const medium = await columns()
		await popover.getByRole('group', { name: 'Card size' }).getByText('L', { exact: true }).click()
		await expect.poll(columns).toBeLessThan(medium)
		await popover.getByRole('group', { name: 'Card size' }).getByText('S', { exact: true }).click()
		await expect.poll(columns).toBeGreaterThan(medium)
		await expect.poll(() => badges(page)).toEqual(whole)
		await popover.getByRole('group', { name: 'Aspect ratio' }).getByText('Square', { exact: true }).click()
		await expect.poll(() => tile.locator('.deliver-card__still').evaluate((element) => {
			const box = element.getBoundingClientRect()
			return Math.round(box.width - box.height)
		})).toBe(0)
		await popover.getByRole('group', { name: 'Title lines' }).getByText('1', { exact: true }).click()
		await expect(tile.locator('.deliver-card__name')).toHaveClass(/deliver-name--one/)
		await popover.getByText('Show card info').click()
		await expect(tile.locator('.deliver-card__meta')).toHaveCount(0)
		await page.keyboard.press('Escape')

		// Rows: the facts beside the name, the menu kept, and the two tiles that make a Project are rows too
		await listToggle.click()
		await expect(tile).toHaveClass(/deliver-card--row/)
		await expect(tile.locator('.deliver-card__facts')).toContainText('2 Assets')
		await expect(page.getByRole('button', { name: `Actions for ${folder}` })).toBeVisible()
		// The badges go into the row's line, as the small still has no room for them
		await expect.poll(() => badges(page)).toEqual(whole)
		for (const height of await page.locator('.deliver-projects__new').evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().height))) {
			expect(height).toBeLessThan(80)
		}
		// Kept in this browser for the Project list alone, not for its Projects
		await page.reload()
		await expect(tile).toHaveClass(/deliver-card--row/)
		expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => /^deliver\.(layout|grid)\./.test(key)).sort()))
			.toEqual(['deliver.grid.projects', 'deliver.layout.projects'])
		await desktop.close()

		// A phone, untouched: one column at M with filled stills, as the list always had, and the same options in a sheet
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: UPRIGHT })
		await still(phone)
		const phonePage = watched(await phone.newPage())
		await login(phonePage)
		await phonePage.goto('/apps/deliver/')
		const phoneGrid = phonePage.locator('.deliver-projects__grid')
		const phoneColumns = () => phoneGrid.evaluate((element) => getComputedStyle(element).gridTemplateColumns.trim().split(/\s+/).length)
		await expect.poll(phoneColumns).toBe(1)
		await expect(phonePage.locator('.deliver-project-card', { hasText: folder }).locator('.deliver-card__still img')).toHaveCSS('object-fit', 'cover')
		await expect.poll(() => badges(phonePage)).toEqual(whole)
		await phonePage.getByRole('button', { name: 'Display options' }).tap()
		const display = phonePage.getByRole('dialog', { name: 'Display options' })
		await expect(display.getByLabel('Show card info')).toBeVisible()
		await expect(display.getByLabel('Collapse folders')).toHaveCount(0)
		// Three columns at S, where the badges stack on the small still
		await display.getByText('S', { exact: true }).tap()
		await expect.poll(phoneColumns).toBe(3)
		await expect.poll(() => badges(phonePage)).toEqual(whole)
		await display.getByText('List', { exact: true }).tap()
		await phonePage.keyboard.press('Escape')
		await expect(phonePage.locator('.deliver-project-card', { hasText: folder })).toHaveClass(/deliver-card--row/)
		await expect.poll(() => badges(phonePage)).toEqual(whole)
		expect(await phonePage.locator('.deliver-projects').evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0)
		await phone.close()
		await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${busyId}?format=json`)
		await api.fetch(dav, { method: 'DELETE' })
		await api.dispose()
	})

	test('on a phone cards stand in two columns by default, and display, sort and filter open as sheets; desktop keeps its toolbar (#302)', async () => {
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: UPRIGHT })
		const page = watched(await phone.newPage())
		await login(page)
		await page.goto(`/apps/deliver/projects/${projectId}`)

		const grid = page.locator('.deliver-project__grid').first()
		const columns = () => grid.evaluate((element) => getComputedStyle(element).gridTemplateColumns.trim().split(/\s+/).length)

		// Open the display sheet, switch to cards (two columns at default M on 393 px), then switch S / M / L
		await page.getByRole('button', { name: 'Display options' }).tap()
		const display = page.getByRole('dialog', { name: 'Display options' })
		await expect(display).toBeVisible()
		await display.getByText('Grid', { exact: true }).tap()
		await expect(page.locator('.deliver-card--row')).toHaveCount(0)
		await expect.poll(columns).toBe(2)

		await display.getByText('S', { exact: true }).tap()
		await expect.poll(columns).toBe(3)
		await display.getByText('M', { exact: true }).tap()
		await expect.poll(columns).toBe(2)
		await display.getByText('L', { exact: true }).tap()
		await expect.poll(columns).toBe(1)
		await page.keyboard.press('Escape')
		await expect(display).toHaveCount(0)

		// The chosen layout and card size stay after a reload
		await page.reload()
		await expect(page.locator('.deliver-card').first()).toBeVisible()
		await expect(page.locator('.deliver-card--row')).toHaveCount(0)
		await expect.poll(columns).toBe(1)

		// Sort opens as a sheet and applies
		await page.getByRole('button', { name: 'Sort by' }).tap()
		const sortSheet = page.getByRole('dialog', { name: 'Sort by' })
		await expect(sortSheet).toBeVisible()
		await sortSheet.getByRole('button', { name: 'Name' }).tap()
		await expect(sortSheet).toHaveCount(0)
		await expect(page).toHaveURL(/sort=name/)
		await expect(page.locator('.deliver-card__name').first()).toHaveText('other')

		// Filter opens as a sheet and applies; the button stays icon-only and names the active filter
		await page.getByRole('button', { name: 'Filter' }).tap()
		const filterSheet = page.getByRole('dialog', { name: 'Filter' })
		await expect(filterSheet).toBeVisible()
		await filterSheet.getByRole('button', { name: /^Changes requested/ }).tap()
		await expect(filterSheet).toHaveCount(0)
		await expect(page).toHaveURL(/filter=changes/)
		await expect(page.locator('.deliver-card')).toHaveCount(0)
		const activeFilterButton = page.getByRole('button', { name: 'Filter: Changes requested' })
		await expect(activeFilterButton).toHaveAttribute('aria-pressed', 'true')
		await activeFilterButton.tap()
		await filterSheet.getByRole('button', { name: 'All', exact: true }).tap()
		await expect(page.locator('.deliver-card')).toHaveCount(2)
		await phone.close()

		// Desktop keeps its toolbar (inline filters, sort menu, list toggle) with the grid options in a popover beside it
		const desktop = await browser.newContext({ baseURL: BROWSER_URL, viewport: { width: 1280, height: 800 } })
		const desktopPage = watched(await desktop.newPage())
		await login(desktopPage)
		await desktopPage.goto(`/apps/deliver/projects/${projectId}`)
		await expect(desktopPage.getByRole('group', { name: 'Show' })).toBeVisible()
		await expect(desktopPage.getByRole('button', { name: 'Latest activity' })).toBeVisible()
		const listToggle = desktopPage.getByRole('button', { name: 'Show the Assets as a list' })
		await expect(listToggle).toBeVisible()
		await listToggle.click()
		await expect(desktopPage.locator('.deliver-card--row')).toHaveCount(0)
		const longName = card(desktopPage, NAME.replace(/\.webm$/, '')).locator('.deliver-card__name')
		const twoLineHeight = (await longName.boundingBox()).height
		await desktopPage.getByRole('button', { name: 'Display options' }).click()
		const popover = desktopPage.getByRole('dialog', { name: 'Display options' })
		await expect(popover).toBeVisible()
		await expect(popover.getByRole('group', { name: 'Card size' })).toBeVisible()
		await expect(popover.getByRole('group', { name: 'Aspect ratio' })).toBeVisible()
		await popover.getByText('Show card info').click()
		await expect(desktopPage.locator('.deliver-card__meta')).toHaveCount(0)
		await expect(desktopPage.locator('.deliver-card__version').first()).toBeVisible()

		// Title lines reach NameText on a long name: 1 line is one line high with the tail visible
		await popover.getByRole('group', { name: 'Title lines' }).getByText('1', { exact: true }).click()
		await expect(longName).toHaveClass(/deliver-name--one/)
		const oneLine = await longName.evaluate((element) => {
			const box = element.getBoundingClientRect()
			const style = getComputedStyle(element)
			const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5
			const tail = element.querySelector('.deliver-name__tail')
			const head = element.querySelector('.deliver-name__head')
			const own = tail.getBoundingClientRect()
			return {
				height: box.height,
				lineHeight,
				end: tail.dataset.text,
				inside: own.width > 0 && own.left >= box.left - 0.5 && own.right <= box.right + 0.5 && own.top >= box.top - 0.5 && own.bottom <= box.bottom + 0.5,
				cut: head.scrollWidth > head.clientWidth,
			}
		})
		expect(oneLine.height).toBeLessThan(twoLineHeight)
		expect(oneLine.height).toBeLessThanOrEqual(oneLine.lineHeight * 1.5)
		expect(oneLine.end).toBe('-title')
		expect(oneLine.inside).toBe(true)
		expect(oneLine.cut).toBe(true)
		await desktop.close()
	})

	test('on a desktop the display options popover is compact rows that stay inside a short window (#323)', async () => {
		const desktop = await browser.newContext({ baseURL: BROWSER_URL, viewport: { width: 1680, height: 720 } })
		const page = watched(await desktop.newPage())
		await login(page)
		await page.goto(`/apps/deliver/projects/${projectId}`)
		await page.getByRole('button', { name: 'Display options' }).click()
		const popover = page.getByRole('dialog', { name: 'Display options' })
		await expect(popover).toBeVisible()
		await popover.getByText('Grid', { exact: true }).click()
		await expect(page.locator('.deliver-card--row')).toHaveCount(0)

		// The whole popover, its shadowed box included, ends above the window's bottom edge with a margin
		const box = await popover.evaluate((element) => element.closest('.v-popper__inner').getBoundingClientRect().toJSON())
		expect(box.y + box.height).toBeLessThanOrEqual(712)
		// All six settings show at once: nothing to scroll, every control inside the popover
		expect(await popover.evaluate((element) => element.scrollHeight <= element.clientHeight)).toBe(true)
		const settings = [
			popover.getByRole('group', { name: 'Card size' }),
			popover.getByRole('group', { name: 'Aspect ratio' }),
			popover.getByRole('group', { name: 'Thumbnail' }),
			popover.getByRole('group', { name: 'Title lines' }),
			popover.getByLabel('Show card info'),
			popover.getByLabel('Collapse folders'),
		]
		for (const setting of settings) {
			await expect(setting).toBeInViewport({ ratio: 1 })
			const own = await setting.boundingBox()
			expect(own.y + own.height).toBeLessThanOrEqual(box.y + box.height)
		}
		// Aspect ratio names its choices in words beside their icons
		for (const name of ['Landscape', 'Square', 'Portrait']) {
			await expect(popover.getByRole('group', { name: 'Aspect ratio' }).getByText(name, { exact: true })).toBeVisible()
		}

		// One Tab stop per segment group, and the arrow keys choose within it
		const groups = ['Layout', 'Card size', 'Aspect ratio', 'Thumbnail', 'Title lines']
		await popover.getByRole('group', { name: 'Layout' }).getByRole('radio', { checked: true }).focus()
		for (const name of groups.slice(1)) {
			await page.keyboard.press('Tab')
			await expect(popover.getByRole('group', { name }).getByRole('radio', { checked: true })).toBeFocused()
		}
		const cardSize = popover.getByRole('group', { name: 'Card size' })
		const before = await cardSize.getByRole('radio', { checked: true }).getAttribute('value')
		await cardSize.getByRole('radio', { checked: true }).focus()
		await page.keyboard.press('ArrowRight')
		await expect(cardSize.getByRole('radio', { checked: true })).not.toHaveAttribute('value', before)
		await page.keyboard.press('ArrowLeft')
		await expect(cardSize.getByRole('radio', { checked: true })).toHaveAttribute('value', before)
		await desktop.close()
	})

	test('on a phone "Select" in the ⋯ sheet starts the selection so bulk actions are reachable (#313)', async () => {
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: UPRIGHT })
		const page = watched(await phone.newPage())
		await login(page)
		await page.goto(`/apps/deliver/projects/${projectId}`)
		await expect(page.locator('.deliver-card--row')).toHaveCount(2)
		const firstBox = page.getByRole('checkbox', { name: /^Select the-final-mix/ })
		const otherBox = card(page, 'other').getByRole('checkbox', { name: 'Select other' })
		await expect(firstBox).not.toBeChecked()

		const more = page.getByRole('button', { name: /^Actions for the-final-mix/ })
		await more.tap()
		const sheet = sheetOf(page)
		await expect(sheet).toBeVisible()
		await sheet.getByRole('menuitem', { name: 'Select', exact: true }).tap()
		await expect(sheet).toHaveCount(0)
		await expect(firstBox).toBeChecked()

		// Adding a second Asset makes the selection's bulk actions reachable from its ⋯ sheet
		await otherBox.tap()
		await expect(otherBox).toBeChecked()
		await more.tap()
		const selection = page.getByRole('dialog', { name: '2 Assets selected' })
		await expect(selection).toBeVisible()
		await expect(selection.getByRole('menuitem', { name: 'Set a Due Date', exact: true })).toBeVisible()
		await expect(selection.getByRole('menuitem', { name: 'Move to Project…', exact: true })).toBeVisible()
		await expect(selection.getByRole('menuitem', { name: 'Delete', exact: true })).toBeVisible()
		await selection.getByRole('menuitem', { name: 'Clear the selection', exact: true }).tap()
		await expect(selection).toHaveCount(0)
		await expect(firstBox).not.toBeChecked()
		await expect(otherBox).not.toBeChecked()
		await phone.close()
	})

	test('on a phone sheet rows are touch-sized with larger text, while desktop keeps its size (#309)', async () => {
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: UPRIGHT })
		const phonePage = watched(await phone.newPage())
		await login(phonePage)
		await phonePage.goto(`/apps/deliver/projects/${projectId}`)

		const measureRow = (row) => row.evaluate((element) => {
			const label = element.querySelector('.deliver-sheet__label') ?? element
			return {
				height: element.getBoundingClientRect().height,
				fontSize: parseFloat(getComputedStyle(label).fontSize),
			}
		})

		await phonePage.getByRole('button', { name: /^Actions for the-final-mix/ }).tap()
		const sheet = sheetOf(phonePage)
		await expect(sheet).toBeVisible()
		const menuRow = await measureRow(sheet.getByRole('menuitem', { name: 'Open', exact: true }))
		expect(menuRow.height).toBeGreaterThanOrEqual(52)
		expect(menuRow.fontSize).toBeGreaterThanOrEqual(16)
		await phonePage.keyboard.press('Escape')
		await expect(sheet).toHaveCount(0)

		await phonePage.getByRole('button', { name: 'Sort by' }).tap()
		const sortSheet = phonePage.getByRole('dialog', { name: 'Sort by' })
		await expect(sortSheet).toBeVisible()
		const sortRow = await measureRow(sortSheet.getByRole('button', { name: 'Name' }))
		expect(sortRow.height).toBeGreaterThanOrEqual(52)
		expect(sortRow.fontSize).toBeGreaterThanOrEqual(16)
		await phonePage.keyboard.press('Escape')
		await expect(sortSheet).toHaveCount(0)

		await phonePage.getByRole('button', { name: 'Display options' }).tap()
		const display = phonePage.getByRole('dialog', { name: 'Display options' })
		await sheetReady(display)
		await display.getByText('Grid', { exact: true }).tap()
		await expect(display.locator('.deliver-sheet__label', { hasText: /^Card size$/ })).toBeVisible()
		// Grid and List stand at the top of the display sheet as two full-width segments (#302, #309)
		const gridSegment = display.locator('.deliver-display-sheet__layout-option', { hasText: /^Grid$/ })
		const listSegment = display.locator('.deliver-display-sheet__layout-option', { hasText: /^List$/ })
		const sheetBox = await display.boundingBox()
		const gridBox = await gridSegment.boundingBox()
		const listBox = await listSegment.boundingBox()
		const firstRowBox = await display.locator('.deliver-sheet__row').first().boundingBox()
		expect(gridBox.height).toBeGreaterThanOrEqual(56)
		expect(listBox.height).toBeGreaterThanOrEqual(56)
		expect(Math.abs(gridBox.y - listBox.y)).toBeLessThanOrEqual(2)
		expect(gridBox.y + gridBox.height).toBeLessThanOrEqual(firstRowBox.y)
		expect(gridBox.width + listBox.width).toBeGreaterThanOrEqual(sheetBox.width * 0.9)
		// Aspect ratio shows visible labels, and every segment button is touch-sized on a single line
		for (const name of ['Landscape', 'Square', 'Portrait']) {
			await expect(display.locator('.deliver-display-sheet__segment', { hasText: new RegExp(`^${name}$`) })).toBeVisible()
		}
		const segments = await display.locator('.deliver-display-sheet__segment').evaluateAll((buttons) => buttons.map((button) => {
			const text = button.querySelector(':scope > div:last-of-type') ?? button
			const style = getComputedStyle(text)
			const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.3
			return {
				height: button.getBoundingClientRect().height,
				lines: text.getBoundingClientRect().height / lineHeight,
			}
		}))
		expect(segments.length).toBeGreaterThanOrEqual(12)
		for (const segment of segments) {
			expect(segment.height).toBeGreaterThanOrEqual(44)
			expect(segment.lines).toBeLessThanOrEqual(1.6)
		}
		const displayRows = await display.locator('.deliver-sheet__row, .deliver-sheet__item').evaluateAll((rows) => rows.map((row) => {
			const label = row.querySelector('.deliver-sheet__label') ?? row
			return {
				height: row.getBoundingClientRect().height,
				fontSize: parseFloat(getComputedStyle(label).fontSize),
			}
		}))
		expect(displayRows.length).toBeGreaterThan(1)
		expect(displayRows[1].height).toBeGreaterThanOrEqual(52)
		expect(displayRows[1].fontSize).toBeGreaterThanOrEqual(16)
		for (const row of displayRows) {
			expect(row.height).toBeGreaterThanOrEqual(52)
			expect(row.height).toBeLessThanOrEqual(80)
		}
		// Radio groups support native arrow-key navigation
		const cardSize = display.getByRole('group', { name: 'Card size' })
		const mediumSize = cardSize.getByRole('radio', { name: 'M', exact: true })
		const largeSize = cardSize.getByRole('radio', { name: 'L', exact: true })
		await expect(mediumSize).toBeChecked()
		await mediumSize.focus()
		await phonePage.keyboard.press('ArrowRight')
		await expect(largeSize).toBeChecked()
		await phone.close()

		const desktop = await browser.newContext({ baseURL: BROWSER_URL, viewport: { width: 1280, height: 800 } })
		const desktopPage = watched(await desktop.newPage())
		await login(desktopPage)
		await desktopPage.goto(`/apps/deliver/projects/${projectId}`)
		await desktopPage.getByRole('button', { name: /^Actions for the-final-mix/ }).click()
		const menu = desktopPage.getByRole('menu')
		await expect(menu).toBeVisible()
		// Today's desktop menu row keeps min-height: var(--default-clickable-area) (34 px) and body font size
		const desktopRow = await menu.getByRole('menuitem', { name: 'Open', exact: true }).evaluate((element) => {
			const probe = document.createElement('div')
			probe.style.height = 'var(--default-clickable-area)'
			document.body.append(probe)
			const clickable = probe.getBoundingClientRect().height
			probe.remove()
			return {
				height: element.getBoundingClientRect().height,
				clickable,
				fontSize: parseFloat(getComputedStyle(element).fontSize),
				bodyFontSize: parseFloat(getComputedStyle(document.body).fontSize),
			}
		})
		expect(desktopRow.height).toBeCloseTo(desktopRow.clickable, 0)
		expect(desktopRow.height).toBeLessThan(48)
		expect(desktopRow.fontSize).toBe(desktopRow.bodyFontSize)
		await desktop.close()
	})

	test('a menu taller than the window scrolls, its last entries in reach, beside the ⋯ that opened it (#310)', async () => {
		const desktop = await browser.newContext({ baseURL: BROWSER_URL, viewport: { width: 1280, height: 420 } })
		const page = watched(await desktop.newPage())
		try {
			await login(page)
			await page.goto(`/apps/deliver/projects/${projectId}`)
			await page.getByRole('button', { name: /^Actions for other/ }).click()
			const menu = page.getByRole('menu')
			await expect(menu).toBeInViewport({ ratio: 1 })
			expect(await menu.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)
			const remove = menu.getByRole('menuitem', { name: 'Delete', exact: true })
			await remove.scrollIntoViewIfNeeded()
			await expect(remove).toBeInViewport({ ratio: 1 })
			await page.keyboard.press('Escape')
			await expect(menu).toHaveCount(0)
		} finally {
			await desktop.close()
		}
	})

	test('Review Links read while an Asset\'s menu is open show in it without opening it again (#310)', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const ocs = '/ocs/v2.php/apps/deliver/api/v1'
		const link = (await (await api.post(`${ocs}/projects/${projectId}/links?format=json`, { data: { assetIds: null } })).json()).ocs.data
		const desktop = await browser.newContext({ baseURL: BROWSER_URL, viewport: { width: 1280, height: 800 } })
		const page = watched(await desktop.newPage())
		try {
			await login(page)
			// The links come late, after the menu is open
			let release
			const held = new Promise((resolve) => {
				release = resolve
			})
			await page.route(/\/projects\/\d+\/links/, async (route) => {
				await held
				await route.continue()
			})
			await page.goto(`/apps/deliver/projects/${projectId}`)
			await page.getByRole('button', { name: /^Actions for other/ }).click()
			const menu = page.getByRole('menu')
			await expect(menu.getByRole('menuitem', { name: 'New Review Link' })).toBeVisible()
			await expect(menu.getByRole('menuitem', { name: 'Add to a Review Link…' })).toHaveCount(0)
			release()
			await expect(menu.getByRole('menuitem', { name: 'Add to a Review Link…' })).toBeVisible()
		} finally {
			await desktop.close()
			await api.delete(`${ocs}/links/${link.id}?format=json`)
			await api.dispose()
		}
	})

	test('an Archived Project asks for no Review Links, and out of the archive its links are there again without a reload (#310)', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const ocs = '/ocs/v2.php/apps/deliver/api/v1'
		const name = 'deliver-e2e-unarchive-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${name}`
		expect((await api.fetch(dav, { method: 'MKCOL' })).status()).toBe(201)
		expect((await api.fetch(`${dav}/clip.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		const { id } = (await (await api.post(`${ocs}/projects?format=json`, { data: { folderId: await fileId(api, dav), autoIntake: true } })).json()).ocs.data
		const desktop = await browser.newContext({ baseURL: BROWSER_URL, viewport: { width: 1280, height: 800 } })
		const page = watched(await desktop.newPage())
		try {
			const made = (await (await api.post(`${ocs}/projects/${id}/links?format=json`, { data: { assetIds: null } })).json()).ocs.data
			expect((await api.put(`${ocs}/links/${made.id}?format=json`, { data: { label: 'For the client' } })).ok()).toBe(true)
			expect((await api.post(`${ocs}/projects/${id}/archive?format=json`, { data: { trashFiles: false } })).ok()).toBe(true)
			await login(page)
			const refused = []
			page.on('response', (response) => {
				if (/\/projects\/\d+\/links/.test(response.url()) && !response.ok()) {
					refused.push(response.status())
				}
			})
			await page.goto(`/apps/deliver/projects/${id}`)
			await expect(page.getByRole('button', { name: 'Unarchive' })).toBeVisible()
			await expect(card(page, 'clip')).toBeVisible()
			expect(refused).toEqual([])
			await page.getByRole('button', { name: 'Unarchive' }).click()
			await page.getByRole('dialog', { name: 'Unarchive Project?' }).getByRole('button', { name: 'Unarchive' }).click()
			await expect(page.getByRole('button', { name: 'Unarchive' })).toHaveCount(0)
			await expect(page.locator('.app-navigation').getByText('For the client')).toBeVisible()
			await page.getByRole('button', { name: /^Actions for clip/ }).click()
			await expect(page.getByRole('menu').getByRole('menuitem', { name: 'Add to a Review Link…' })).toBeVisible()
			expect(refused).toEqual([])
		} finally {
			await desktop.close()
			await api.delete(`${ocs}/projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})

	test('an Asset\'s menu makes a Review Link for it alone and adds it to another, and says what Remove and Delete do to the files (#310)', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const ocs = '/ocs/v2.php/apps/deliver/api/v1'
		const assets = (await (await api.get(`${ocs}/projects/${projectId}?format=json`)).json()).ocs.data.assets
		const [other, long] = ['other.webm', NAME].map((name) => assets.find((asset) => asset.versions[0].name === name).id)
		const links = async () => (await (await api.get(`${ocs}/projects/${projectId}/links?format=json`)).json()).ocs.data.links
		const before = (await links()).map((link) => link.id)
		const desktop = await browser.newContext({ baseURL: BROWSER_URL, viewport: { width: 1280, height: 800 } })
		const page = watched(await desktop.newPage())
		try {
			await login(page)
			await page.goto(`/apps/deliver/projects/${projectId}`)
			const menu = page.getByRole('menu')
			const open = async (name) => {
				await page.getByRole('button', { name: new RegExp(`^Actions for ${name}`) }).click()
				await expect(menu).toBeVisible()
			}

			// Remove and Delete say what becomes of the files, apart from the rest by a line
			await open('other')
			await expect(menu.getByRole('menuitem', { name: 'Remove from Project' })).toHaveAccessibleDescription('Deletes the Comments, keeps the files')
			await expect(menu.getByRole('menuitem', { name: 'Delete', exact: true })).toHaveAccessibleDescription('Moves the files to the trash; restore from Deleted Assets')

			// A new link shows this Asset alone, its settings open at once
			await menu.getByRole('menuitem', { name: 'New Review Link' }).click()
			const settings = page.getByRole('dialog', { name: /^other/ })
			await expect(settings).toBeVisible()
			await expect(settings.getByText('What the link shows')).toBeVisible()
			const made = (await links()).find((link) => !before.includes(link.id))
			expect(made.assetIds).toEqual([other])
			await settings.getByRole('button', { name: 'Close' }).click()
			await expect(settings).toHaveCount(0)
			// The navigation lists it
			await expect(page.locator('.app-navigation').getByText(/^other/).first()).toBeVisible()

			// Added to another Asset from that one's menu: the links it is not on come first, and the way back leads out again
			await open('the-final-mix')
			await menu.getByRole('menuitem', { name: 'Add to a Review Link…' }).click()
			await expect(menu).toHaveAccessibleName('Add to a Review Link')
			await expect(menu.getByRole('menuitem').nth(1)).toHaveText(/^other/)
			await menu.getByRole('menuitem', { name: 'Back' }).click()
			await expect(menu.getByRole('menuitem', { name: 'New Review Link' })).toBeVisible()
			await menu.getByRole('menuitem', { name: 'Add to a Review Link…' }).click()
			await menu.getByRole('menuitem', { name: /^other/ }).click()
			await expect(menu).toHaveCount(0)
			await expect(page.getByText(/^Added to "other/)).toBeVisible()
			await expect.poll(async () => (await links()).find((link) => link.id === made.id).assetIds.toSorted()).toEqual([other, long].toSorted())

			// A link that shows the Asset already, picked or as the whole Project, cannot take it and says why
			await open('other')
			await menu.getByRole('menuitem', { name: 'Add to a Review Link…' }).click()
			const onIt = menu.getByRole('menuitem', { name: '2 Assets' })
			await expect(onIt).toHaveAttribute('aria-disabled', 'true')
			await expect(onIt).toHaveAccessibleDescription('Shows this Asset already')
			for (const whole of await menu.getByRole('menuitem', { name: 'Whole Project' }).all()) {
				await expect(whole).toHaveAccessibleDescription('Shows the whole Project')
			}
			// Escape leads back first, then closes
			await page.keyboard.press('Escape')
			await expect(menu.getByRole('menuitem', { name: 'New Review Link' })).toBeVisible()
			await page.keyboard.press('Escape')
			await expect(menu).toHaveCount(0)
		} finally {
			await desktop.close()
		}

		// On a phone the sheet shows the links in its place, with the way back on top
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: UPRIGHT })
		const small = watched(await phone.newPage())
		try {
			await login(small)
			await small.goto(`/apps/deliver/projects/${projectId}`)
			await small.getByRole('button', { name: /^Actions for other/ }).tap()
			const sheet = small.getByRole('dialog', { name: /^other/ })
			await sheetReady(sheet)
			await sheet.getByRole('menuitem', { name: 'Add to a Review Link…' }).tap()
			await expect(sheet.locator('.deliver-menu-sheet__title')).toHaveText('Add to a Review Link')
			await expect(sheet.getByRole('menuitem', { name: '2 Assets' })).toHaveAttribute('aria-disabled', 'true')
			await sheet.getByRole('menuitem', { name: 'Back' }).tap()
			await expect(sheet.getByRole('menuitem', { name: 'New Review Link' })).toBeVisible()
		} finally {
			await phone.close()
			for (const link of (await links()).filter((each) => !before.includes(each.id))) {
				await api.delete(`${ocs}/links/${link.id}?format=json`)
			}
			await api.dispose()
		}
	})
	test('Ticking Assets in a link\'s settings keeps every tick, however slow the server, and never leaves the selection empty', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const ocs = '/ocs/v2.php/apps/deliver/api/v1'
		const assets = (await (await api.get(`${ocs}/projects/${projectId}?format=json`)).json()).ocs.data.assets
		const [one, two] = assets
		const link = (await (await api.post(`${ocs}/projects/${projectId}/links?format=json`, { data: { assetIds: [one.id] } })).json()).ocs.data
		const label = `Picked ${randomBytes(3).toString('hex')}`
		expect((await api.put(`${ocs}/links/${link.id}?format=json`, { data: { label } })).ok()).toBe(true)
		const shown = async () => (await (await api.get(`${ocs}/projects/${projectId}/links?format=json`)).json()).ocs.data.links.find((each) => each.id === link.id).assetIds?.toSorted()
		const desktop = await browser.newContext({ baseURL: BROWSER_URL, viewport: { width: 1280, height: 800 } })
		const page = watched(await desktop.newPage())
		try {
			await login(page)
			await page.goto(`/apps/deliver/projects/${projectId}`)
			await page.locator('.app-navigation').getByText(label).click()
			const dialog = page.getByRole('dialog', { name: label })
			const box = (asset) => dialog.getByRole('checkbox', { name: asset.name, exact: true })
			const click = (asset) => dialog.locator('.deliver-asset-picker .checkbox-radio-switch').filter({ has: page.getByRole('checkbox', { name: asset.name, exact: true }) }).locator('.checkbox-content').click()
			const sent = []
			let refuse = false
			await page.route(new RegExp(`/links/${link.id}(\\?|$)`), async (route) => {
				sent.push(route.request().postDataJSON().assetIds)
				await new Promise((resolve) => setTimeout(resolve, 500))
				return refuse ? route.fulfill({ status: 400, json: { ocs: { data: { message: 'Not now' } } } }) : route.continue()
			})

			// The only Asset it shows stays ticked, and the link as it is
			await expect(box(one)).toBeChecked()
			await click(one)
			await expect(box(one)).toBeChecked()

			// The next click before the server has answered the first builds on it: one Asset swapped for the other, and back
			await click(two)
			await click(one)
			await expect.poll(shown).toEqual([two.id])
			await click(one)
			await click(two)
			await expect.poll(shown).toEqual([one.id])
			await expect(box(one)).toBeChecked()
			await expect(box(two)).not.toBeChecked()
			await expect(dialog.getByRole('radio', { name: 'Only the Assets picked here' })).toBeChecked()
			expect(sent.every((assetIds) => assetIds?.length > 0)).toBe(true)

			// What the server refuses is said, and the ticks show what the link shows
			refuse = true
			await click(two)
			await expect(dialog.getByText('Not now')).toBeVisible()
			await expect(box(two)).not.toBeChecked()
			await expect(box(one)).toBeChecked()

			// Closed before the first save is answered and opened again, the dialog has the last ticks, not those it was opened with
			refuse = false
			const reopened = async () => {
				await page.keyboard.press('Escape')
				await expect(dialog).toHaveCount(0)
				await page.locator('.app-navigation').getByText(label).click()
				await expect(dialog).toBeVisible()
			}
			await click(two)
			await click(one)
			await reopened()
			await expect(box(two)).toBeChecked()
			await expect(box(one)).not.toBeChecked()
			await expect.poll(shown).toEqual([two.id])
			await expect(box(two)).toBeChecked()
			await expect(box(one)).not.toBeChecked()

			// Refused after closing, it is said all the same
			refuse = true
			await click(one)
			await page.keyboard.press('Escape')
			await expect(dialog).toHaveCount(0)
			await expect(page.getByText(`What "${label}" shows was not saved: Not now`)).toBeVisible()
		} finally {
			await desktop.close()
			await api.delete(`${ocs}/links/${link.id}?format=json`)
			await api.dispose()
		}
	})
	test('Share in the Review view lists the Asset\'s Review Links in short, adds it to another, and opens each with its Settings, Reviewers and Activity on tabs (#391)', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const ocs = '/ocs/v2.php/apps/deliver/api/v1'
		const links = async () => (await (await api.get(`${ocs}/projects/${projectId}/links?format=json`)).json()).ocs.data.links
		const before = (await links()).map((link) => link.id)
		const assets = (await (await api.get(`${ocs}/projects/${projectId}?format=json`)).json()).ocs.data.assets
		const [other, long] = ['other.webm', NAME].map((name) => assets.find((asset) => asset.versions[0].name === name).id)
		const run = randomBytes(3).toString('hex')
		const make = async (assetIds, label) => {
			const made = (await (await api.post(`${ocs}/projects/${projectId}/links?format=json`, { data: { assetIds } })).json()).ocs.data
			expect((await api.put(`${ocs}/links/${made.id}?format=json`, { data: { label } })).ok()).toBe(true)
			return made
		}
		await make([other], `Here ${run}`)
		const elsewhere = await make([long], `Elsewhere ${run}`)
		const desktop = await browser.newContext({ baseURL: BROWSER_URL, viewport: { width: 1280, height: 800 } })
		const page = watched(await desktop.newPage())
		try {
			await login(page)
			await page.goto(`/apps/deliver/versions/${otherVersion}`)
			await page.getByRole('button', { name: 'Share', exact: true }).click()
			const list = page.getByRole('dialog', { name: /^Review Links on other/ })
			// One row a link: its title, whether it is live, what it shows, and copying it beside
			const here = list.getByRole('button', { name: new RegExp(`^Here ${run}`) })
			await expect(here).toContainText('Live · Only this Asset')
			await expect(list.locator('.deliver-links__row').filter({ hasText: `Here ${run}` }).getByRole('button', { name: 'Copy link' })).toBeVisible()
			// A link of the Project that shows other Assets picked takes this one with a click
			const there = list.getByRole('button', { name: new RegExp(`^Elsewhere ${run}`) })
			await expect(there).toHaveCount(0)
			await list.getByRole('button', { name: `Add to "Elsewhere ${run}"` }).click()
			await expect(page.getByText(`Added to "Elsewhere ${run}"`)).toBeVisible()
			await expect(there).toContainText('Live · 2 Assets')
			await expect.poll(async () => (await links()).find((link) => link.id === elsewhere.id).assetIds.toSorted()).toEqual([other, long].toSorted())

			// A click opens the link in the dialog of the Project's navigation: Settings, Reviewers and Activity on tabs
			await here.click()
			const dialog = page.getByRole('dialog', { name: `Here ${run}` })
			const [settings, reviewers, activity] = ['Settings', /^Reviewers/, 'Activity'].map((name) => dialog.getByRole('tab', { name }))
			await expect(dialog.getByRole('tablist', { name: 'Review Link' }).getByRole('tab')).toHaveCount(3)
			await expect(settings).toHaveAttribute('aria-selected', 'true')
			await expect(dialog.getByRole('switch', { name: 'Link is live' })).toBeChecked()
			// What it shows, with the Project's Assets to pick from, as in the navigation
			await expect(dialog.getByText('What the link shows')).toBeVisible()
			await expect(dialog.getByRole('radio', { name: 'Only the Assets picked here' })).toBeChecked()
			await expect(dialog.getByRole('button', { name: 'Copy link' })).toBeVisible()
			await expect(dialog.getByRole('button', { name: 'Delete link' })).toBeVisible()
			// The arrows move between the tabs, and the Reviewers tab counts them once they have come
			// The dialog takes the focus onto its first tab; the arrows there leave the video under it where it is
			await expect(settings).toBeFocused()
			const time = await page.locator('.deliver-player__timecode').textContent()
			await page.keyboard.press('ArrowRight')
			await expect(reviewers).toBeFocused()
			await expect(page.locator('.deliver-player__timecode')).toHaveText(time)
			await expect(reviewers).toHaveAttribute('aria-selected', 'true')
			await expect(reviewers).toHaveText(/^Reviewers\s*0$/)
			await expect(dialog.getByRole('tabpanel')).toContainText('No Reviewers yet.')
			await expect(dialog.getByRole('button', { name: 'Delete link' })).toHaveCount(0)
			// Invited from the foot of the tab, and counted
			await dialog.getByRole('button', { name: 'Invite a Reviewer' }).click()
			await dialog.getByRole('combobox', { name: 'Name' }).fill(`Ada ${run}`)
			await dialog.getByRole('button', { name: 'Invite', exact: true }).click()
			await expect(dialog.locator('.deliver-link__reviewer')).toHaveCount(1)
			await expect(dialog.locator('.deliver-link__reviewer')).toContainText(`Ada ${run}`)
			await expect(reviewers).toHaveText(/^Reviewers\s*1$/)
			await reviewers.focus()
			await page.keyboard.press('End')
			await expect(activity).toBeFocused()
			await expect(dialog.getByRole('tabpanel')).toContainText('Nobody has opened the link yet.')
			await page.keyboard.press('Home')
			await expect(settings).toBeFocused()
			// Escape closes the link alone; the list counts its Reviewer now
			await page.keyboard.press('Escape')
			await expect(dialog).toHaveCount(0)
			await expect(list).toBeVisible()
			await expect(here).toContainText('Live · Only this Asset · 1 Reviewer')

			// A new link shows the Asset alone, its dialog open at once
			await list.getByRole('button', { name: 'Create Review Link' }).click()
			const made = page.getByRole('dialog', { name: /^other/ })
			await expect(made.getByRole('tab', { name: 'Settings' })).toHaveAttribute('aria-selected', 'true')
			await expect.poll(async () => (await links()).filter((link) => !before.includes(link.id)).map((link) => link.assetIds)).toContainEqual([other])
			await made.getByRole('button', { name: 'Close' }).click()
			await expect(made).toHaveCount(0)

			// Deleted from its dialog, a link leaves the list
			await here.click()
			await dialog.getByRole('button', { name: 'Delete link' }).click()
			await page.getByRole('dialog', { name: 'Delete this link?' }).getByRole('button', { name: 'Delete link' }).click()
			await expect(dialog).toHaveCount(0)
			await expect(here).toHaveCount(0)
			await expect(list).toBeVisible()
		} finally {
			await desktop.close()
			for (const link of (await links()).filter((each) => !before.includes(each.id))) {
				await api.delete(`${ocs}/links/${link.id}?format=json`)
			}
			await api.dispose()
		}
	})

	test('An Asset added to a Review Link joins what it shows by then, also what someone else or the click before just added', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const ocs = '/ocs/v2.php/apps/deliver/api/v1'
		const name = 'deliver-e2e-add-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${name}`
		expect((await api.fetch(dav, { method: 'MKCOL' })).status()).toBe(201)
		const NAMES = ['one', 'two', 'three', 'four', 'five']
		for (const clip of NAMES) {
			expect((await api.fetch(`${dav}/${clip}.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		}
		const { id } = (await (await api.post(`${ocs}/projects?format=json`, { data: { folderId: await fileId(api, dav), autoIntake: true } })).json()).ocs.data
		const desktop = await browser.newContext({ baseURL: BROWSER_URL, viewport: { width: 1280, height: 800 } })
		const page = watched(await desktop.newPage())
		try {
			const assets = (await (await api.get(`${ocs}/projects/${id}?format=json`)).json()).ocs.data.assets
			const [one, two, three, four, five] = NAMES.map((clip) => assets.find((asset) => asset.versions[0].name === `${clip}.webm`))
			const make = async (label) => {
				const made = (await (await api.post(`${ocs}/projects/${id}/links?format=json`, { data: { assetIds: [one.id] } })).json()).ocs.data
				expect((await api.put(`${ocs}/links/${made.id}?format=json`, { data: { label } })).ok()).toBe(true)
				return made
			}
			const elsewhere = async (link, ids) => expect((await api.put(`${ocs}/links/${link.id}?format=json`, { data: { assetIds: ids } })).ok()).toBe(true)
			const shown = async (link) => (await (await api.get(`${ocs}/projects/${id}/links?format=json`)).json()).ocs.data.links.find((each) => each.id === link.id).assetIds.toSorted()
			const sorted = (...picked) => picked.map((asset) => asset.id).toSorted()
			const [client, agency] = [await make('Client'), await make('Agency')]
			await login(page)
			await page.goto(`/apps/deliver/projects/${id}`)
			await expect(page.locator('.app-navigation').getByText('Client')).toBeVisible()
			const add = async (clip) => {
				await page.getByRole('button', { name: new RegExp(`^Actions for ${clip}`) }).click()
				await page.getByRole('menu').getByRole('menuitem', { name: 'Add to a Review Link…' }).click()
				await page.getByRole('menu').getByRole('menuitem', { name: 'Client' }).click()
				await expect(page.getByRole('menu')).toHaveCount(0)
			}

			// From an Asset's menu, after another Member added one of their own
			await elsewhere(client, [one.id, two.id])
			await add('three')
			await expect(page.getByText('Added to "Client"')).toBeVisible()
			expect(await shown(client)).toEqual(sorted(one, two, three))

			// Two in a row, the server slow to save the first
			await page.route(new RegExp(`/links/${client.id}(\\?|$)`), async (route) => {
				await new Promise((resolve) => setTimeout(resolve, 2000))
				return route.continue()
			})
			await add('four')
			await add('five')
			await expect.poll(() => shown(client)).toEqual(sorted(one, two, three, four, five))

			// The same from Share in the Review view
			await page.goto(`/apps/deliver/versions/${three.versions[0].id}`)
			await page.getByRole('button', { name: 'Share', exact: true }).click()
			const button = page.getByRole('button', { name: 'Add to "Agency"' })
			await expect(button).toBeVisible()
			await elsewhere(agency, [one.id, two.id])
			await button.click()
			await expect(page.getByRole('button', { name: /^Agency/ })).toContainText('3 Assets')
			expect(await shown(agency)).toEqual(sorted(one, two, three))
		} finally {
			await desktop.close()
			await api.delete(`${ocs}/projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})
	test('the Files sidebar lists a file\'s Review Links and opens each in the link\'s dialog (#391)', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const ocs = '/ocs/v2.php/apps/deliver/api/v1'
		const assets = (await (await api.get(`${ocs}/projects/${projectId}?format=json`)).json()).ocs.data.assets
		const other = assets.find((asset) => asset.versions[0].name === 'other.webm').id
		const label = 'Sidebar ' + randomBytes(3).toString('hex')
		const link = (await (await api.post(`${ocs}/projects/${projectId}/links?format=json`, { data: { assetIds: [other] } })).json()).ocs.data
		expect((await api.put(`${ocs}/links/${link.id}?format=json`, { data: { label } })).ok()).toBe(true)
		const file = await fileId(api, `/remote.php/dav/files/${USER}/${folder}/other.webm`)
		const desktop = await browser.newContext({ baseURL: BROWSER_URL, viewport: { width: 1280, height: 800 } })
		const page = watched(await desktop.newPage())
		try {
			await login(page)
			await page.goto(`/apps/files/files/${file}?dir=/${folder}&opendetails=true`)
			const sidebar = page.locator('#app-sidebar-vue')
			await sidebar.getByRole('tab', { name: 'Deliver' }).click()
			const row = sidebar.getByRole('button', { name: new RegExp(`^${label}`) })
			await expect(row).toContainText('Live · Only this Asset')
			await row.click()
			const dialog = page.getByRole('dialog', { name: label })
			await expect(dialog.getByRole('tab')).toHaveCount(3)
			// The focus goes into the dialog, out of the sidebar
			await expect.poll(() => dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true)
			// What it shows, with the Project's Assets read there
			await expect(dialog.getByRole('radio', { name: 'Only the Assets picked here' })).toBeChecked()
			await expect(dialog.getByRole('checkbox', { name: /^other/ })).toBeChecked()
			await dialog.getByRole('tab', { name: 'Activity' }).click()
			await expect(dialog.getByRole('tabpanel')).toContainText('Nobody has opened the link yet.')
			await page.keyboard.press('Escape')
			await expect(dialog).toHaveCount(0)
			await expect(row).toBeVisible()
		} finally {
			await desktop.close()
			await api.delete(`${ocs}/links/${link.id}?format=json`)
			await api.dispose()
		}
	})
})

test.describe('Audio review', () => {
	test.describe.configure({ mode: 'default' })
	let browser
	let context
	let page
	let folder
	let versionId
	let clipVersionId
	let projectId

	test.beforeAll(async ({ playwright }) => {
		await testUser(playwright)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		folder = 'deliver-e2e-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${folder}`
		expect((await api.fetch(dav, { method: 'MKCOL' })).status()).toBe(201)
		expect((await api.fetch(`${dav}/long-mix.webm`, { method: 'PUT', data: readFileSync(LONG_MIX) })).status()).toBe(201)
		// A video beside it, to step to from the Review view
		expect((await api.fetch(`${dav}/clip.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		const created = await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', {
			data: { folderId: await fileId(api, dav), autoIntake: true },
		})
		projectId = (await created.json()).ocs.data.id
		const project = await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)
		const assets = (await project.json()).ocs.data.assets
		versionId = assets.find((asset) => asset.name === 'long-mix').versions[0].id
		clipVersionId = assets.find((asset) => asset.name === 'clip').versions[0].id
		await api.dispose()
		// ffmpeg reads the mix and makes its Waveform
		execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', 'deliver:worker', '--once'], { stdio: 'inherit' })

		browser = await chromium.connectOverCDP(CDP)
		context = await browser.newContext({ baseURL: BROWSER_URL })
		page = await context.newPage()
		await login(page)
	})

	test.afterAll(async ({ playwright }) => {
		await context?.close()
		await browser?.close()
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)
		await api.fetch(`/remote.php/dav/files/${USER}/${folder}`, { method: 'DELETE' })
		await api.dispose()
	})

	test('a long audio Version opens zoomed, scrolls under its centred playhead and seeks without stopping', async () => {
		await page.goto(`/apps/deliver/versions/${versionId}`)
		const canvas = page.locator('.deliver-wave canvas')
		await expect(canvas).toBeVisible()
		const audio = page.locator('video.deliver-player__video')
		await expect(audio).toHaveJSProperty('readyState', 4)
		const time = () => audio.evaluate((element) => element.currentTime)
		// The playhead is the white line down the middle of the stage
		const centre = () => canvas.evaluate((element) => {
			const pixel = element.getContext('2d').getImageData(Math.round(element.width / 2) - 1, element.height - Math.round(44 * element.width / element.clientWidth), 1, 1).data
			return pixel[0] + pixel[1] + pixel[2]
		})

		// The bar under it carries the Waveform's positive half, as under a video with sound (#320)
		await expect(page.locator('.deliver-player__track .deliver-player__waveform polygon')).toBeVisible()
		await expect(page.locator('.deliver-player__track')).toHaveCSS('height', '24px')
		// The bracket of the part on the stage stands over the part played, which fills the track
		await expect(page.locator('.deliver-player__track ~ .deliver-player__window')).toBeVisible()
		// One minute of the six on the stage; on the bar under it the half after the start
		await expect(page.getByRole('button', { name: '1 min' })).toHaveAttribute('aria-pressed', 'true')
		await expect(page.getByRole('button', { name: '5 min' })).toBeVisible()
		const shown = page.locator('.deliver-player__window')
		const width = async () => parseFloat(await shown.evaluate((element) => element.style.width.match(/[\d.]+%/)[0]))
		expect(await width()).toBeCloseTo(30 / 360 * 100, 0)
		expect(await centre()).toBe(765)

		// Playing, the wave moves under the playhead, which stays in the middle
		const still = await canvas.evaluate((element) => element.toDataURL())
		await page.getByRole('button', { name: 'Play (Space)' }).click()
		await expect.poll(time).toBeGreaterThan(1)
		expect(await canvas.evaluate((element) => element.toDataURL())).not.toBe(still)
		expect(await centre()).toBe(765)
		await expect.poll(width).toBeGreaterThan(30 / 360 * 100 + 0.1)

		// A click in the strip, a quarter of the stage to the right, goes 15 seconds on and keeps playing
		const box = await canvas.boundingBox()
		const before = await time()
		await canvas.click({ position: { x: box.width * 0.75, y: box.height - 20 } })
		expect(await time() - before).toBeGreaterThan(14)
		expect(await time() - before).toBeLessThan(17)
		expect(await audio.evaluate((element) => element.paused)).toBe(false)

		// A zoom step narrows the window, and the whole shows all of it
		await page.getByRole('button', { name: '15 s' }).click()
		await expect(page.getByRole('button', { name: '15 s' })).toHaveAttribute('aria-pressed', 'true')
		expect(await width()).toBeCloseTo(15 / 360 * 100, 0)
		await page.getByRole('button', { name: 'Whole', exact: true }).click()
		expect(await width()).toBe(100)
		// The canvas follows with the next frame: until then it shows the last 15 s, their playhead in the middle
		await expect.poll(centre).not.toBe(765)
		// Over the whole piece the wave after the playhead is not drawn as played
		const playedAfter = await canvas.evaluate((element) => {
			const probe = document.createElement('span')
			probe.style.color = 'var(--color-primary-element)'
			element.parentElement.append(probe)
			const primary = getComputedStyle(probe).color.match(/\d+/g).map(Number)
			probe.remove()
			const ratio = element.width / element.clientWidth
			const row = element.getContext('2d').getImageData(Math.round(element.width / 2), Math.round((40 + (element.clientHeight - 80) / 2) * ratio), Math.round(element.width / 2), 1).data
			let count = 0
			for (let at = 0; at < row.length; at += 4) {
				count += Math.max(...[0, 1, 2].map((channel) => Math.abs(row[at + channel] - primary[channel]))) < 8 ? 1 : 0
			}
			return count
		})
		expect(playedAfter).toBe(0)
		await page.getByRole('button', { name: 'Pause (Space)' }).click()
	})

	test('the bars keep their heights and move by whole pixels from one moment to another, on a stage of an odd width too', async () => {
		// An odd number of pixels across, where a playhead and window rounded apart trembled
		await page.setViewportSize({ width: 1281, height: 800 })
		await page.goto(`/apps/deliver/versions/${versionId}`)
		const canvas = page.locator('.deliver-wave canvas')
		await expect(canvas).toBeVisible()
		const audio = page.locator('video.deliver-player__video')
		await expect(audio).toHaveJSProperty('readyState', 4)
		await page.getByRole('button', { name: '1 min' }).click()
		// The coverage of each device-pixel column right of the playhead, where every bar is drawn alike
		const columns = async (seconds) => {
			// Once the audio stands there, and the stage has glided there and stands still
			await audio.evaluate((element, at) => new Promise((resolve) => {
				element.addEventListener('seeked', resolve, { once: true })
				element.currentTime = at
			}), seconds)
			await canvas.evaluate((element) => new Promise((resolve) => {
				let before = ''
				const frame = () => {
					const now = element.toDataURL()
					if (now === before) {
						resolve()
					} else {
						before = now
						setTimeout(() => requestAnimationFrame(frame), 50)
					}
				}
				requestAnimationFrame(frame)
			}))
			return canvas.evaluate((element) => {
				const ratio = element.width / element.clientWidth
				const top = Math.round(40 * ratio)
				const bottom = element.height - Math.round(40 * ratio)
				const data = element.getContext('2d').getImageData(0, top, element.width, bottom - top).data
				return Array.from({ length: element.width }, (_, x) => {
					let sum = 0
					for (let y = 0; y < bottom - top; y++) {
						sum += data[(y * element.width + x) * 4 + 3]
					}
					return sum
				})
			})
		}
		const before = await columns(100)
		const after = await columns(103.3)
		const width = before.length
		// 3.3 s at a minute across is 5.5 % of the stage; the best whole shift explains every column exactly
		let best = { shift: 0, difference: Infinity }
		for (let shift = 0; shift <= width / 10; shift++) {
			let difference = 0
			for (let x = Math.round(width * 0.6) + shift; x < width - 2; x++) {
				difference += Math.abs(before[x] - after[x - shift])
			}
			if (difference < best.difference) {
				best = { shift, difference }
			}
		}
		expect(best.difference).toBe(0)
		expect(Math.abs(best.shift - width * 3.3 / 60)).toBeLessThanOrEqual(1)
		await page.setViewportSize({ width: 1280, height: 720 })
	})

	test('after a click in the strip the wave glides to the new place within half a second, and jumps under reduced motion', async () => {
		await page.goto(`/apps/deliver/versions/${versionId}`)
		const canvas = page.locator('.deliver-wave canvas')
		await expect(canvas).toBeVisible()
		const audio = page.locator('video.deliver-player__video')
		await expect(audio).toHaveJSProperty('readyState', 4)
		await page.getByRole('button', { name: '1 min' }).click()
		await audio.evaluate((element) => {
			element.currentTime = 100
		})
		await expect.poll(() => canvas.evaluate((element) => element.drawnAt)).toBeCloseTo(100.0005, 2)
		const box = await canvas.boundingBox()
		// The seconds drawn, on every frame for 0.7 s: cheap to record, analysed afterwards
		const record = () => canvas.evaluate((element) => new Promise((resolve) => {
			const samples = []
			const start = performance.now()
			const frame = () => {
				samples.push({ at: performance.now() - start, drawn: element.drawnAt })
				if (performance.now() - start < 700) {
					requestAnimationFrame(frame)
				} else {
					resolve(samples)
				}
			}
			requestAnimationFrame(frame)
		}))
		const quarterOn = { position: { x: box.width * 0.75, y: box.height - 20 } }

		let recording = record()
		await canvas.click(quarterOn)
		let samples = await recording
		const target = await audio.evaluate((element) => element.currentTime)
		expect(target).toBeCloseTo(115, 0)
		expect(samples.at(-1).drawn).toBeCloseTo(target, 2)
		// On the way, somewhere strictly between, and there within half a second of setting off
		expect(samples.some((each) => each.drawn > 100.5 && each.drawn < target - 0.5)).toBe(true)
		const moved = samples.find((each) => each.drawn > 100.01)
		const arrived = samples.find((each) => Math.abs(each.drawn - target) < 0.01)
		expect(arrived.at - moved.at).toBeLessThan(500)

		// With reduced motion it is there at once
		await page.emulateMedia({ reducedMotion: 'reduce' })
		recording = record()
		await canvas.click(quarterOn)
		samples = await recording
		expect(samples.every((each) => Math.abs(each.drawn - target) < 0.01 || Math.abs(each.drawn - (target + 15)) < 0.01)).toBe(true)
		await page.emulateMedia({ reducedMotion: null })
	})

	test('the wave follows a swipe at once, never falls a glide behind a held key, and a click during a glide lands where the pointer is', async () => {
		await page.goto(`/apps/deliver/versions/${versionId}`)
		const canvas = page.locator('.deliver-wave canvas')
		await expect(canvas).toBeVisible()
		const audio = page.locator('video.deliver-player__video')
		await expect(audio).toHaveJSProperty('readyState', 4)
		await page.getByRole('button', { name: '1 min' }).click()
		const goTo = async (seconds) => {
			await audio.evaluate((element, at) => {
				element.currentTime = at
			}, seconds)
			await expect.poll(() => canvas.evaluate((element) => element.drawnAt)).toBeCloseTo(seconds + 0.0005, 2)
		}

		// A trackpad's sideways swipe sends a wheel event on every frame: the wave stays with the sound
		await goTo(100)
		const swipe = await canvas.evaluate((element) => new Promise((resolve) => {
			const audio = document.querySelector('video.deliver-player__video')
			const gaps = []
			let count = 0
			const frame = () => {
				gaps.push(Math.abs(element.drawnAt - audio.currentTime))
				if (count++ < 50) {
					element.dispatchEvent(new WheelEvent('wheel', { deltaX: 6, bubbles: true, cancelable: true }))
					requestAnimationFrame(frame)
				} else {
					resolve({ gaps, end: audio.currentTime })
				}
			}
			requestAnimationFrame(frame)
		}))
		expect(swipe.end).toBeGreaterThan(110)
		// One wheel event is 6 px of 840: less than half a second
		expect(Math.max(...swipe.gaps)).toBeLessThan(1)

		// Shift+→ held: the wave is never behind where the sound was a glide (and a frame) earlier
		await goTo(100)
		const watching = canvas.evaluate((element) => new Promise((resolve) => {
			const audio = document.querySelector('video.deliver-player__video')
			const samples = []
			const start = performance.now()
			const frame = () => {
				samples.push({ at: performance.now() - start, drawn: element.drawnAt, sound: audio.currentTime })
				if (performance.now() - start < 1200) {
					requestAnimationFrame(frame)
				} else {
					resolve(samples)
				}
			}
			requestAnimationFrame(frame)
		}))
		await page.locator('.deliver-review__title').click()
		await page.keyboard.down('Shift')
		for (let repeat = 0; repeat < 15; repeat++) {
			await page.keyboard.press('ArrowRight')
			await page.waitForTimeout(33)
		}
		await page.keyboard.up('Shift')
		const held = await watching
		const soundAt = (time) => [...held].reverse().find((each) => each.at <= time)?.sound ?? 100
		for (const each of held) {
			expect(each.drawn).toBeGreaterThanOrEqual(soundAt(each.at - 250) - 0.01)
		}
		expect(held.at(-1).drawn).toBeCloseTo(held.at(-1).sound, 2)

		// A click in the strip 40 px right of the playhead while a glide runs goes to what is drawn under it, not beside it
		await goTo(100)
		const box = await canvas.boundingBox()
		// Two clicks in the page itself, two frames apart, so the second surely comes while the first one's glide runs
		const { drawn, landed } = await canvas.evaluate((element) => new Promise((resolve) => {
			const audio = document.querySelector('video.deliver-player__video')
			const box = element.getBoundingClientRect()
			const click = (x) => {
				const at = { clientX: box.left + x, clientY: box.bottom - 20, pointerId: 7, pointerType: 'mouse', button: 0, bubbles: true }
				element.dispatchEvent(new PointerEvent('pointerdown', at))
				element.dispatchEvent(new PointerEvent('pointerup', at))
			}
			click(box.width * 0.75)
			requestAnimationFrame(() => requestAnimationFrame(() => {
				const drawn = element.drawnAt
				click(box.width / 2 + 40)
				resolve({ drawn, landed: audio.currentTime })
			}))
		}))
		expect(drawn).toBeLessThan(114.5)
		expect(Math.abs(landed - (drawn + 40 / box.width * 60))).toBeLessThan(0.4)
	})

	test('dragging the bar under the stage moves the wave live and leaves it where the playhead is, with reduced motion too', async () => {
		await page.emulateMedia({ reducedMotion: 'reduce' })
		await page.goto(`/apps/deliver/versions/${versionId}`)
		const canvas = page.locator('.deliver-wave canvas')
		await expect(canvas).toBeVisible()
		const audio = page.locator('video.deliver-player__video')
		await expect(audio).toHaveJSProperty('readyState', 4)
		await page.getByRole('button', { name: '1 min' }).click()
		const wave = () => canvas.evaluate((element) => element.toDataURL())
		const bar = await page.locator('.deliver-player__timeline').boundingBox()
		const y = bar.y + bar.height / 2
		await page.mouse.move(bar.x + bar.width * 0.1, y)
		const start = await wave()
		await page.mouse.down()
		await page.mouse.move(bar.x + bar.width * 0.5, y, { steps: 8 })
		await expect.poll(() => audio.evaluate((element) => element.currentTime)).toBeGreaterThan(170)
		// The wave moved with the pointer before release
		await expect.poll(wave).not.toBe(start)
		await page.mouse.move(bar.x + bar.width * 0.9, y, { steps: 12 })
		await page.mouse.up()
		await page.waitForTimeout(500)
		// Drawn from the time the element is at: a fresh draw changes nothing
		const settled = await wave()
		await page.getByRole('button', { name: '15 s' }).click()
		await page.getByRole('button', { name: '1 min' }).click()
		await page.waitForTimeout(300)
		expect(await wave()).toBe(settled)
		// A seek that changes no prop of the stage (the last of a drag lands so, while the drag holds timeupdate
		// back) still draws the wave again: here timeupdate is stopped on its way to the player. Once it has
		// settled, whatever else redraws is let go of, and the wave must draw within two animation frames
		const drawn = await audio.evaluate((element) => new Promise((resolve) => {
			window.addEventListener('timeupdate', (event) => event.stopPropagation(), true)
			const clear = CanvasRenderingContext2D.prototype.clearRect
			let draws = 0
			CanvasRenderingContext2D.prototype.clearRect = function(...args) {
				draws++
				return clear.apply(this, args)
			}
			element.addEventListener('seeked', () => {
				draws = 0
				requestAnimationFrame(() => requestAnimationFrame(() => resolve(draws)))
			}, { once: true })
			element.currentTime -= 20
		}))
		expect(drawn).toBeGreaterThan(0)
		await page.emulateMedia({ reducedMotion: 'no-preference' })
	})

	test('a drag on the wave holds playback and lets it go on, but not past the end; Ctrl and the wheel zoom within the steps, remembered', async () => {
		await page.goto(`/apps/deliver/versions/${versionId}`)
		const canvas = page.locator('.deliver-wave canvas')
		await expect(canvas).toBeVisible()
		const audio = page.locator('video.deliver-player__video')
		await expect(audio).toHaveJSProperty('readyState', 4)
		const state = () => audio.evaluate((element) => ({ time: element.currentTime, paused: element.paused }))
		const shown = page.locator('.deliver-player__window')
		const width = async () => parseFloat(await shown.evaluate((element) => element.style.width.match(/[\d.]+%/)[0]))
		await page.getByRole('button', { name: '1 min' }).click()

		// A quarter of the stage dragged to the left is 15 seconds on; playback holds meanwhile and goes on
		const box = await canvas.boundingBox()
		const y = box.y + box.height / 2
		await page.getByRole('button', { name: 'Play (Space)' }).click()
		await expect.poll(async () => (await state()).time).toBeGreaterThan(1)
		const before = (await state()).time
		await page.mouse.move(box.x + box.width * 0.75, y)
		await page.mouse.down()
		for (let step = 1; step <= 10; step++) {
			await page.mouse.move(box.x + box.width * (0.75 - step * 0.025), y)
		}
		expect((await state()).paused).toBe(true)
		await page.mouse.up()
		const after = await state()
		expect(after.paused).toBe(false)
		expect(after.time - before).toBeGreaterThan(14)
		expect(after.time - before).toBeLessThan(17)

		// Dragged past the end it stays there, paused, as at the natural end, and does not start over
		await page.getByRole('button', { name: 'Whole', exact: true }).click()
		await page.mouse.move(box.x + box.width / 2, y)
		await page.mouse.down()
		await page.mouse.move(box.x + box.width * 0.8, y)
		await page.mouse.move(box.x + box.width + 50, y)
		await page.mouse.up()
		await page.waitForTimeout(500)
		const end = await state()
		expect(end.paused).toBe(true)
		expect(end.time).toBeGreaterThan(359)

		// Ctrl and the wheel zoom in down to 15 seconds and out up to the whole, and a reload keeps it
		await page.getByRole('button', { name: '1 min' }).click()
		await audio.evaluate((element) => {
			element.currentTime = 180
		})
		await page.mouse.move(box.x + box.width / 2, y)
		await page.keyboard.down('Control')
		for (let notch = 0; notch < 5; notch++) {
			await page.mouse.wheel(0, -100)
		}
		await expect(page.getByRole('button', { name: '15 s' })).toHaveAttribute('aria-pressed', 'true')
		expect(await width()).toBeCloseTo(15 / 360 * 100, 0)
		for (let notch = 0; notch < 12; notch++) {
			await page.mouse.wheel(0, 100)
		}
		await page.keyboard.up('Control')
		await expect(page.getByRole('button', { name: 'Whole', exact: true })).toHaveAttribute('aria-pressed', 'true')
		await page.reload()
		await expect(page.getByRole('button', { name: 'Whole', exact: true })).toHaveAttribute('aria-pressed', 'true')
		await page.getByRole('button', { name: '1 min' }).click()
	})

	test('C comments on the wave, an empty field lets go of the place, and a circle opens a small card whose Reply answers in the list', async () => {
		await page.goto(`/apps/deliver/versions/${versionId}`)
		const canvas = page.locator('.deliver-wave canvas')
		await expect(canvas).toBeVisible()
		const audio = page.locator('video.deliver-player__video')
		await expect(audio).toHaveJSProperty('readyState', 4)
		await page.getByRole('button', { name: '1 min' }).click()
		const box = await canvas.boundingBox()
		const field = page.locator('#deliver-comment-body')
		const anchor = page.locator('.deliver-comments__anchor')
		// A seek, and the wave glided there: clicks land on what is drawn
		const goTo = async (seconds) => {
			await audio.evaluate((element, at) => {
				element.currentTime = at
			}, seconds)
			await expect.poll(() => canvas.evaluate((element) => element.drawnAt)).toBeCloseTo(seconds + 0.0005, 2)
		}
		const send = () => page.locator('.deliver-comments__form button[title="Send (Enter)"]').click()
		const quarterOn = { position: { x: box.width * 0.75, y: box.height - 20 } }

		// A click in the strip a quarter of the stage on seeks 15 seconds on, and C comments there
		await commentOnQuarter(page, canvas, quarterOn)
		await expect(field).toBeFocused()
		await expect(anchor).toHaveText('0:15.000')
		// Escape in the empty field lets go of it: the next Comment follows the player again
		await field.press('Escape')
		await goTo(40)
		await expect(anchor).toHaveText('0:40.000')
		// With a word in the field the place stays, until the field is emptied
		await commentOnQuarter(page, canvas, quarterOn)
		await expect(anchor).toHaveText('0:55.000')
		await field.fill('kept')
		await field.press('Escape')
		await goTo(100)
		await expect(anchor).toHaveText('0:55.000')
		await field.fill('')
		await expect(anchor).toHaveText('1:40.000')
		// A click in the strip, which seeks, lets go too
		await commentOnQuarter(page, canvas, quarterOn)
		await expect(anchor).toHaveText('1:55.000')
		// Once the wave has glided there: a click lands on what is drawn under it
		await expect.poll(() => canvas.evaluate((element) => Math.abs(element.drawnAt - document.querySelector('video.deliver-player__video').currentTime))).toBeLessThan(0.01)
		await canvas.click({ position: { x: box.width * 0.25, y: box.height - 20 } })
		await expect(anchor).toHaveText('1:40.000')
		await expect.poll(() => canvas.evaluate((element) => Math.abs(element.drawnAt - document.querySelector('video.deliver-player__video').currentTime))).toBeLessThan(0.01)

		await commentOnQuarter(page, canvas, quarterOn)
		await expect(anchor).toHaveText('1:55.000')
		await field.fill('clicked here')
		await send()
		await expect(page.locator('.deliver-comment').filter({ hasText: 'clicked here' })).toBeVisible()

		// C on audio stops it, as on video, the Comment where it was at the key press
		await page.getByRole('button', { name: 'Play (Space)' }).click()
		await expect.poll(() => audio.evaluate((element) => element.currentTime)).toBeGreaterThan(117)
		await page.locator('.deliver-review__title').click()
		await page.keyboard.press('c')
		await expect(field).toBeFocused()
		await page.waitForTimeout(500)
		expect(await audio.evaluate((element) => element.paused)).toBe(true)
		// The Frame of the key press: where the element stopped, to the millisecond
		const stopped = await audio.evaluate((element) => Math.round(element.currentTime * 1000))
		const clockOf = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms % 60000 / 1000)).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`
		// The Frame's own time may differ from the element's by the last millisecond
		await expect(anchor).toHaveText(new RegExp(`^(${clockOf(stopped - 1)}|${clockOf(stopped)}|${clockOf(stopped + 1)})$`))
		await field.fill('while it played')
		await send()
		await expect(page.locator('.deliver-comment').filter({ hasText: 'while it played' })).toBeVisible()

		// Standing on the first Comment, its circle is under the playhead; a click on it opens its card and does not seek
		await page.getByRole('button', { name: '15 s' }).click()
		const first = page.locator('.deliver-comments__list > .deliver-comment').filter({ hasText: 'clicked here' })
		const second = page.locator('.deliver-comments__list > .deliver-comment').filter({ hasText: 'while it played' })
		const openFirst = async () => {
			await first.locator('.deliver-comment__anchor').click()
			// Once the wave has glided there, from the start of the piece after a click on the bar: a click lands on what is drawn
			await expect.poll(() => canvas.evaluate((element) => Math.abs(element.drawnAt - document.querySelector('video.deliver-player__video').currentTime))).toBeLessThan(0.01)
			const at = await audio.evaluate((element) => element.currentTime)
			await canvas.click({ position: { x: box.width / 2, y: box.height - 20 } })
			expect(await audio.evaluate((element) => element.currentTime)).toBe(at)
		}
		await openFirst()
		const card = page.getByRole('dialog', { name: /^Comment #/ })
		await expect(card).toContainText('clicked here')
		await expect(first).toHaveClass(/deliver-comment--selected/)
		// Small: who, where, the text, and Reply; no thread and no field. It covers neither its circle nor the playhead over it
		await expect(card).toContainText('1:55.000')
		await expect(card.locator('textarea, .deliver-comment')).toHaveCount(0)
		const [over, stage] = await Promise.all([card.boundingBox(), canvas.boundingBox()])
		expect(over.width).toBeLessThanOrEqual(264)
		expect(over.height).toBeLessThan(120)
		expect(over.y + over.height).toBeLessThanOrEqual(stage.y + stage.height - 32)
		expect(over.x >= stage.x + stage.width / 2 + 1 || over.x + over.width <= stage.x + stage.width / 2 - 1).toBe(true)
		// A click anywhere else closes it, in the list too
		await second.locator('.deliver-comment__body').click()
		await expect(card).toHaveCount(0)
		await openFirst()
		await page.locator('.deliver-player__timeline').click({ position: { x: 4, y: 8 } })
		await expect(card).toHaveCount(0)
		// A Reply half written in the list waits for the next Reply on the card, which opens the list's field at that Comment
		await first.locator('.deliver-comment__link', { hasText: 'Reply' }).click()
		await first.getByPlaceholder('Write a Reply').fill('half')
		await first.getByRole('button', { name: 'Cancel' }).click()
		await openFirst()
		await card.getByRole('button', { name: 'Reply', exact: true }).click()
		await expect(card).toHaveCount(0)
		await expect(first.getByPlaceholder('Write a Reply')).toBeFocused()
		await expect(first.getByPlaceholder('Write a Reply')).toHaveValue('half')
		await first.getByPlaceholder('Write a Reply').fill('answered from the wave')
		await first.getByRole('button', { name: 'Reply', exact: true }).click()
		await expect(first.locator('.deliver-comment--reply')).toContainText('answered from the wave')
		// Its Replies are counted on the card; Escape closes it wherever the focus is
		await openFirst()
		await expect(card).toContainText('1 reply')
		await page.locator('.deliver-review__title').click()
		await page.keyboard.press('Escape')
		await expect(card).toHaveCount(0)
		// A double click on the wave whose first click closed the card skips nothing
		await openFirst()
		await expect(card).toBeVisible()
		const closing = await audio.evaluate((element) => element.currentTime)
		await canvas.dblclick({ position: { x: box.width * 0.95, y: box.height / 4 } })
		await expect(card).toHaveCount(0)
		// Its second click is a click of its own: it plays, from where it stood
		await expect.poll(() => audio.evaluate((element) => element.paused)).toBe(false)
		const after = await audio.evaluate((element) => element.currentTime)
		expect(after).toBeGreaterThanOrEqual(closing)
		expect(after).toBeLessThan(closing + 5)
		await audio.evaluate((element) => element.pause())
	})

	test('with the Comment list hidden, a Comment on audio is written at the Waveform and the list stays hidden', async () => {
		await page.goto(`/apps/deliver/versions/${versionId}`)
		const canvas = page.locator('.deliver-wave canvas')
		await expect(canvas).toBeVisible()
		const audio = page.locator('video.deliver-player__video')
		await expect(audio).toHaveJSProperty('readyState', 4)
		await page.getByRole('button', { name: '1 min' }).click()
		await audio.evaluate((element) => {
			element.currentTime = 200
		})
		await page.getByRole('button', { name: 'Hide Comments' }).click()
		const list = page.locator('.deliver-layout__panel')
		await expect(list).toBeHidden()
		const box = await canvas.boundingBox()
		const quarterOn = { position: { x: box.width * 0.75, y: box.height - 20 } }
		const popup = page.getByRole('dialog', { name: 'New Comment' })
		const field = popup.locator('#deliver-comment-body-inline')

		// A double click opens no field
		await canvas.dblclick({ position: { x: box.width * 0.75, y: box.height / 2 } })
		await expect(popup).toHaveCount(0)
		await canvas.dblclick(quarterOn)
		await expect(popup).toHaveCount(0)
		await audio.evaluate((element) => {
			element.currentTime = 200
		})
		await expect.poll(() => canvas.evaluate((element) => Math.abs(element.drawnAt - 200))).toBeLessThan(0.01)
		// C opens the field at the wave, at that Frame, instead of the list
		await commentOnQuarter(page, canvas, quarterOn)
		await expect(popup).toBeVisible()
		await expect(field).toBeFocused()
		await expect(popup.locator('.deliver-comments__anchor')).toHaveText('3:35.000')
		await field.fill('written at the wave')
		await field.press('Enter')
		await expect(popup).toHaveCount(0)
		await expect(list).toBeHidden()
		// Its circle stands under the playhead, which stands on its Frame
		await expect.poll(() => canvas.evaluate((element) => {
			const ratio = element.width / element.clientWidth
			const pixel = element.getContext('2d').getImageData(Math.round(element.width / 2) + Math.round(8 * ratio), element.height - Math.round(20 * ratio), 1, 1).data
			return pixel[3]
		})).toBeGreaterThan(0)

		// Escape on the empty field closes it and lets go of the place
		await commentOnQuarter(page, canvas, quarterOn)
		await expect(field).toBeFocused()
		await field.press('Escape')
		await expect(popup).toHaveCount(0)
		await audio.evaluate((element) => {
			element.currentTime = 250
		})

		// The draft is the list's: opening the list mid-sentence takes it there and closes the field at the wave
		await commentOnQuarter(page, canvas, quarterOn)
		await field.fill('half a thought')
		await page.getByRole('button', { name: 'Show Comments' }).click()
		await expect(popup).toHaveCount(0)
		await expect(page.locator('#deliver-comment-body')).toHaveValue('half a thought')
		await expect(page.locator('.deliver-comments__list')).toContainText('written at the wave')
		await expect(page.locator('.deliver-comments__anchor')).toHaveText('4:25.000')
		// Emptied, the field follows the player again
		await page.locator('#deliver-comment-body').fill('')
		await audio.evaluate((element) => {
			element.currentTime = 300
		})
		await expect(page.locator('.deliver-comments__anchor')).toHaveText('5:00.000')
	})

	test('the field at the Waveform keeps its place while empty, takes its own buttons, keeps text on an outside click, and never shows with a Comment card', async () => {
		await page.goto(`/apps/deliver/versions/${versionId}`)
		const canvas = page.locator('.deliver-wave canvas')
		await expect(canvas).toBeVisible()
		const audio = page.locator('video.deliver-player__video')
		await expect(audio).toHaveJSProperty('readyState', 4)
		await page.getByRole('button', { name: '1 min' }).click()
		// Standing on the Comment written at the wave before, 3:35
		await audio.evaluate((element) => {
			element.currentTime = 215
		})
		await expect.poll(() => canvas.evaluate((element) => Math.abs(element.drawnAt - document.querySelector('video.deliver-player__video').currentTime))).toBeLessThan(0.01)
		if (await page.getByRole('button', { name: 'Hide Comments' }).isVisible()) {
			await page.getByRole('button', { name: 'Hide Comments' }).click()
		}
		const box = await canvas.boundingBox()
		const quarterOn = { position: { x: box.width * 0.75, y: box.height - 20 } }
		const popup = page.getByRole('dialog', { name: 'New Comment' })
		const field = popup.locator('#deliver-comment-body-inline')
		const anchor = popup.locator('.deliver-comments__anchor')

		// Emptied again, it stays with its place, and keys go on into the field, not to the player
		await commentOnQuarter(page, canvas, quarterOn)
		await expect(anchor).toHaveText('3:50.000')
		await field.pressSequentially('ab')
		await field.press('Backspace')
		await field.press('Backspace')
		await expect(popup).toBeVisible()
		await expect(field).toBeFocused()
		await field.press('k')
		await expect(field).toHaveValue('k')
		expect(await audio.evaluate((element) => element.paused)).toBe(true)
		await field.fill('')

		// Its own buttons do not let go of an empty field: the paperclip opens the file dialog, the Range starts
		const chooser = page.waitForEvent('filechooser')
		await popup.getByRole('button', { name: 'Attach files' }).click()
		await (await chooser).setFiles([])
		await expect(popup).toBeVisible()
		await popup.getByRole('button', { name: 'Start a Range here' }).click()
		await expect(popup).toBeVisible()
		await expect(popup.getByRole('button', { name: 'End the Range here' })).toBeVisible()
		// Ending and clearing the Range keep the card and a place, with and without text
		await popup.getByRole('button', { name: 'End the Range here' }).click()
		await popup.getByRole('button', { name: 'Clear the Range' }).click()
		await expect(popup).toBeVisible()
		await expect(field).toBeFocused()
		await field.fill('about this stretch')
		await popup.getByRole('button', { name: 'Start a Range here' }).click()
		await popup.getByRole('button', { name: 'End the Range here' }).click()
		await popup.getByRole('button', { name: 'Clear the Range' }).click()
		await expect(popup).toBeVisible()
		await expect(field).toHaveValue('about this stretch')
		await field.fill('')
		// A file's ✕ goes away when clicked: the card stays, the focus goes back into the field
		const picking = page.waitForEvent('filechooser')
		await popup.getByRole('button', { name: 'Attach files' }).click()
		await (await picking).setFiles({ name: 'wrong.txt', mimeType: 'text/plain', buffer: Buffer.from('x') })
		await popup.getByRole('button', { name: 'Remove wrong.txt' }).click()
		await expect(popup).toBeVisible()
		await expect(field).toBeFocused()
		// As in Safari, where a clicked button takes no focus: the field is left for the page, and still the card stays
		await popup.getByRole('button', { name: 'Start a Range here' }).evaluate((button) => button.addEventListener('mousedown', (event) => {
			event.preventDefault()
			document.activeElement.blur()
		}))
		await popup.getByRole('button', { name: 'Start a Range here' }).click()
		await expect(popup).toBeVisible()
		await page.keyboard.press('Escape')
		await expect(popup).toHaveCount(0)

		// With text, a click outside leaves it open; emptied, the next one closes it
		await commentOnQuarter(page, canvas, quarterOn)
		await field.fill('kept')
		await page.locator('.deliver-review__title').click()
		await expect(popup).toBeVisible()
		await expect(field).toHaveValue('kept')
		await field.fill('')
		await page.locator('.deliver-review__title').click()
		await expect(popup).toHaveCount(0)

		// A Comment's card and the field never show at once
		await audio.evaluate((element) => {
			element.currentTime = 215
		})
		await expect.poll(() => canvas.evaluate((element) => Math.abs(element.drawnAt - document.querySelector('video.deliver-player__video').currentTime))).toBeLessThan(0.01)
		await commentOnQuarter(page, canvas, quarterOn)
		await expect(popup).toBeVisible()
		// 3:35 is a quarter of the stage left of the playhead now standing at 3:50, once the wave has glided there
		await expect.poll(() => canvas.evaluate((element) => Math.abs(element.drawnAt - document.querySelector('video.deliver-player__video').currentTime))).toBeLessThan(0.01)
		await canvas.click({ position: { x: box.width * 0.25, y: box.height - 20 } })
		const card = page.getByRole('dialog', { name: /^Comment #/ })
		await expect(card).toContainText('written at the wave')
		await expect(popup).toHaveCount(0)
		await commentOnQuarter(page, canvas, quarterOn)
		await expect(popup).toBeVisible()
		await expect(card).toHaveCount(0)
		await page.keyboard.press('Escape')
		await page.getByRole('button', { name: 'Show Comments' }).click()
	})

	test('under the list an empty pinned field lets go on a click elsewhere and on another Comment\'s Reply, but not on its own buttons', async () => {
		await page.goto(`/apps/deliver/versions/${versionId}`)
		const canvas = page.locator('.deliver-wave canvas')
		await expect(canvas).toBeVisible()
		const audio = page.locator('video.deliver-player__video')
		await expect(audio).toHaveJSProperty('readyState', 4)
		await page.getByRole('button', { name: '1 min' }).click()
		if (await page.getByRole('button', { name: 'Show Comments' }).isVisible()) {
			await page.getByRole('button', { name: 'Show Comments' }).click()
		}
		const anchor = page.locator('.deliver-comments__anchor')
		const goTo = async (seconds) => {
			await audio.evaluate((element, at) => {
				element.currentTime = at
			}, seconds)
			await expect(anchor).toHaveText(new RegExp(`^${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`))
		}
		await goTo(20)
		await page.keyboard.press('c')
		await expect(page.locator('#deliver-comment-body')).toBeFocused()
		// Its own paperclip keeps the place
		const picking = page.waitForEvent('filechooser')
		await page.locator('.deliver-comments__form').getByRole('button', { name: 'Attach files' }).click()
		await (await picking).setFiles([])
		await audio.evaluate((element) => {
			element.currentTime = 30
		})
		await expect(anchor).toHaveText(/^0:20/)
		// A click elsewhere lets go
		await page.locator('.deliver-review__title').click()
		await goTo(40)
		// So does a click into another Comment's Reply
		await page.keyboard.press('c')
		await expect(anchor).toHaveText(/^0:40/)
		await page.locator('.deliver-comments__list > .deliver-comment').first().getByRole('button', { name: 'Reply', exact: true }).click()
		await goTo(50)
	})

	test('a Comment half written stays with its Version: on the next Asset the field is empty and entering it stops the video', async () => {
		await page.goto(`/apps/deliver/versions/${versionId}`)
		await expect(page.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
		await page.locator('#deliver-comment-body').fill('left behind')
		const next = page.getByRole('button', { name: 'Next Asset' })
		await (await next.isEnabled() ? next : page.getByRole('button', { name: 'Previous Asset' })).click()
		await expect(page).toHaveURL(new RegExp(`/versions/${clipVersionId}$`))
		const video = page.locator('video.deliver-player__video')
		await expect(video).toHaveJSProperty('readyState', 4)
		const field = page.locator('#deliver-comment-body')
		await expect(field).toHaveValue('')
		await page.getByRole('button', { name: 'Play (Space)' }).click()
		await expect.poll(() => video.evaluate((element) => element.currentTime)).toBeGreaterThan(0.3)
		await field.pressSequentially('x')
		await expect.poll(() => video.evaluate((element) => element.paused)).toBe(true)
		await field.fill('')
	})

	test('entering the Comment field stops audio and video at the Frame of that moment, by mouse, on a phone without a key and as a Reviewer, and typing or drawing keeps that Frame', async ({ playwright }) => {
		await page.goto(`/apps/deliver/versions/${versionId}`)
		const audio = page.locator('video.deliver-player__video')
		await expect(audio).toHaveJSProperty('readyState', 4)
		const field = page.locator('#deliver-comment-body')
		const anchor = page.locator('.deliver-comments__anchor')
		const time = () => audio.evaluate((element) => element.currentTime)
		const paused = () => audio.evaluate((element) => element.paused)
		await page.getByRole('button', { name: 'Play (Space)' }).click()
		await expect.poll(time).toBeGreaterThan(1)
		await field.click()
		await expect.poll(paused).toBe(true)
		// The Frame where the element stopped, to the millisecond, give or take the last one
		const stopped = Math.round(await time() * 1000)
		const clockOf = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms % 60000 / 1000)).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`
		await expect(anchor).toHaveText(new RegExp(`^(${clockOf(stopped - 1)}|${clockOf(stopped)}|${clockOf(stopped + 1)})$`))
		const at = await anchor.textContent()
		// Played on with the field open, typing stops it again, and the Comment stays where the field was entered
		await audio.evaluate((element) => element.play())
		await expect.poll(time).toBeGreaterThan(stopped / 1000 + 0.3)
		await field.pressSequentially('here')
		await expect.poll(paused).toBe(true)
		await expect(anchor).toHaveText(at)
		await field.fill('')
		await page.locator('.deliver-review__title').click()

		// A Drawing keeps the Frame where the field was entered, its first stroke and a seek after it too
		await page.goto(`/apps/deliver/versions/${clipVersionId}`)
		const video = page.locator('video.deliver-player__video')
		await expect(video).toHaveJSProperty('readyState', 4)
		await video.evaluate((element) => {
			element.currentTime = 1
		})
		await expect(page.locator('.deliver-player__timecode')).toContainText('00:00:01:00')
		await field.click()
		await expect(anchor).toHaveText(/00:00:01:00/)
		await page.getByRole('button', { name: 'Draw on the picture' }).click()
		const stage = await page.locator('.deliver-player__stage').boundingBox()
		await page.mouse.move(stage.x + stage.width * 0.3, stage.y + stage.height * 0.3)
		await page.mouse.down()
		await page.mouse.move(stage.x + stage.width * 0.6, stage.y + stage.height * 0.5, { steps: 8 })
		await page.mouse.up()
		await expect(page.locator('.deliver-comments__drawn')).toHaveText('1 shape drawn')
		const timeline = page.locator('.deliver-player__timeline')
		const bar = await timeline.boundingBox()
		await timeline.click({ position: { x: bar.width * 0.8, y: bar.height / 2 } })
		await expect(page.locator('.deliver-player__timecode')).not.toContainText('00:00:01:00')
		await expect(anchor).toHaveText(/00:00:01:00/)

		// On a phone a tap into the field stops audio and video alike, with no key pressed
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
		const member = await phone.newPage()
		await login(member)
		const tapStops = async (where, path) => {
			await where.goto(path)
			const media = where.locator('video.deliver-player__video')
			await expect(media).toHaveJSProperty('readyState', 4)
			await where.getByRole('button', { name: 'Play', exact: true }).tap()
			await expect.poll(() => media.evaluate((element) => element.currentTime)).toBeGreaterThan(0.5)
			await where.locator('#deliver-comment-body').tap()
			await expect(where.locator('#deliver-comment-body')).toBeFocused()
			await expect.poll(() => media.evaluate((element) => element.paused)).toBe(true)
			// Played on while the field keeps the focus, as a tap on the Waveform does, a tap into it stops it again
			await media.evaluate((element) => element.play())
			await expect.poll(() => media.evaluate((element) => element.paused)).toBe(false)
			await where.locator('#deliver-comment-body').tap()
			await expect.poll(() => media.evaluate((element) => element.paused)).toBe(true)
		}
		await tapStops(member, `/apps/deliver/versions/${versionId}`)
		await tapStops(member, `/apps/deliver/versions/${clipVersionId}`)
		await phone.close()

		// A Reviewer's field does the same
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const link = (await (await api.post(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}/links?format=json`)).json()).ocs.data
		await api.dispose()
		const guest = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
		const reviewer = await guest.newPage()
		await reviewer.goto(`/apps/deliver/s/${link.token}/versions/${clipVersionId}`)
		await reviewer.locator('#deliver-reviewer-name').fill('Pia')
		await reviewer.getByRole('button', { name: 'Start reviewing' }).tap()
		await expect(reviewer.locator('.deliver-comments__gate')).toHaveCount(0)
		await tapStops(reviewer, `/apps/deliver/s/${link.token}/versions/${clipVersionId}`)
		await guest.close()
	})

	test('by mouse a click on the wave does not seek and a double click skips ten seconds; the strip under it seeks and shows a dashed line first', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		expect((await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${versionId}/comments?format=json`, { data: { inFrame: 330000, body: 'in the strip' } })).ok()).toBe(true)
		await api.dispose()
		// Without the glide a click lands on the wave where it will rest
		await page.emulateMedia({ reducedMotion: 'reduce' })
		await page.goto(`/apps/deliver/versions/${versionId}`)
		const canvas = page.locator('.deliver-wave canvas')
		await expect(canvas).toBeVisible()
		const audio = page.locator('video.deliver-player__video')
		await expect(audio).toHaveJSProperty('readyState', 4)
		const box = await canvas.boundingBox()
		const strip = box.height - 20
		const time = () => audio.evaluate((element) => element.currentTime)
		const goTo = async (seconds) => {
			await audio.evaluate((element, at) => {
				element.currentTime = at
			}, seconds)
			await expect.poll(() => canvas.evaluate((element) => element.drawnAt)).toBeCloseTo(seconds + 0.0005, 2)
		}
		// Of the 16 px above the loudest bar at this place, how many are drawn on: 8 of a dashed line
		const line = (x) => canvas.evaluate((element, at) => {
			const ratio = element.width / element.clientWidth
			const data = element.getContext('2d').getImageData(Math.round(at * ratio), Math.round(36 * ratio), 1, Math.round(16 * ratio)).data
			return data.filter((value, index) => index % 4 === 3 && value > 0).length / ratio
		}, x)
		const cursor = () => page.locator('.deliver-wave').evaluate((element) => getComputedStyle(element).cursor)
		const hover = (x, y) => page.mouse.move(box.x + x, box.y + y)
		const card = page.getByRole('dialog', { name: /^Comment #/ })

		for (const zoom of ['1 min', 'Whole']) {
			const whole = zoom === 'Whole'
			await page.getByRole('button', { name: zoom, exact: true }).click()
			await goTo(20)
			const start = await time()
			// On the wave a click goes nowhere but plays or pauses; a double click skips ten seconds on the thirds, nothing in the middle, and neither plays
			const paused = () => audio.evaluate((element) => element.paused)
			await canvas.click({ position: { x: box.width * 0.85, y: box.height / 2 } })
			await expect.poll(paused).toBe(false)
			expect(await time()).toBeLessThan(start + 5)
			await canvas.click({ position: { x: box.width * 0.85, y: box.height / 2 } })
			await expect.poll(paused).toBe(true)
			// What else happens within the wait wins: C comments with the sound stopped, Space plays, a click into the field leaves it standing
			const field = page.locator('#deliver-comment-body')
			// The click and what follows it in one go in the page, so that a slow machine does not stretch the moment between them past the wait
			const clickThen = (then) => canvas.evaluate((element, key) => {
				const stage = element.getBoundingClientRect()
				const at = { clientX: stage.left + stage.width * 0.85, clientY: stage.top + stage.height / 2, pointerId: 7, pointerType: 'mouse', button: 0, bubbles: true }
				element.dispatchEvent(new PointerEvent('pointerdown', at))
				element.dispatchEvent(new PointerEvent('pointerup', at))
				if (key === null) {
					const into = document.getElementById('deliver-comment-body')
					into.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 8, pointerType: 'mouse', button: 0, bubbles: true }))
					into.focus()
				} else {
					document.body.dispatchEvent(new KeyboardEvent('keydown', { key, code: key === ' ' ? 'Space' : 'KeyC', bubbles: true, cancelable: true }))
				}
			}, then)
			await clickThen('c')
			await expect(field).toBeFocused()
			await page.waitForTimeout(500)
			expect(await paused()).toBe(true)
			await field.press('Escape')
			await page.locator('.deliver-review__title').click()
			await clickThen(' ')
			await page.waitForTimeout(500)
			expect(await paused()).toBe(false)
			await page.keyboard.press(' ')
			await expect.poll(paused).toBe(true)
			await clickThen(null)
			await expect(field).toBeFocused()
			await page.waitForTimeout(500)
			expect(await paused()).toBe(true)
			await page.locator('.deliver-review__title').click()
			await goTo(20)
			await canvas.dblclick({ position: { x: box.width * 0.45, y: box.height / 2 } })
			await page.waitForTimeout(400)
			expect(await time()).toBe(start)
			expect(await paused()).toBe(true)
			await canvas.dblclick({ position: { x: box.width * 0.85, y: box.height / 2 } })
			await expect.poll(time).toBeCloseTo(start + 10, 1)
			await expect(page.locator('.deliver-player__flash')).toContainText('+10')
			await canvas.dblclick({ position: { x: box.width * 0.1, y: box.height / 2 } })
			await expect.poll(time).toBeCloseTo(start, 1)

			// Hovering the strip shows where a click goes; off it there is no line
			const x = Math.round(box.width * 0.75)
			await hover(x, box.height / 2)
			expect(await line(x)).toBe(0)
			await hover(x, strip)
			await expect.poll(() => line(x)).toBe(8)
			expect(await cursor()).toBe('pointer')
			await hover(x + 30, strip)
			await expect.poll(() => line(x + 30)).toBe(8)
			expect(await line(x)).toBe(0)
			await hover(x, box.height / 2)
			await expect.poll(() => line(x + 30)).toBe(0)
			expect(await cursor()).toBe('grab')
			await hover(x, strip)
			await expect.poll(() => line(x)).toBe(8)
			await hover(x, box.height + 60)
			await expect.poll(() => line(x)).toBe(0)

			// A click there seeks, and two quick ones seek twice
			await canvas.dblclick({ position: { x, y: strip } })
			await expect.poll(time).toBeCloseTo(whole ? 270 : start + 30, 0)
			await goTo(20)

			// A drag that begins there drags, without the line
			await hover(x, strip)
			await page.mouse.down()
			await page.mouse.move(box.x + x - 40, box.y + strip)
			await page.mouse.move(box.x + box.width / 2, box.y + strip)
			await page.waitForTimeout(100)
			for (const at of [x, x - 40, Math.round(box.width / 2) + 5]) {
				expect(await line(at)).toBe(0)
			}
			expect(await time()).toBeCloseTo(whole ? 180 : 35, 0)
			await page.mouse.up()

			// Over a circle there is no line, but a click opens it
			await goTo(330)
			const circle = whole ? Math.round(box.width * 330 / 360) : Math.round(box.width / 2)
			await hover(circle + 8, strip)
			await page.waitForTimeout(100)
			expect(await line(circle + 8)).toBe(0)
			expect(await cursor()).toBe('pointer')
			await hover(circle + 40, strip)
			await expect.poll(() => line(circle + 40)).toBe(8)
			await page.mouse.click(box.x + circle + 4, box.y + strip)
			await expect(card).toContainText('in the strip')
			expect(await time()).toBeCloseTo(330, 1)
			await page.keyboard.press('Escape')
			await expect(card).toHaveCount(0)
		}

		// With the card open a click in the strip beside the circles goes where the line says, and closes it; on the wave it only closes
		await page.getByRole('button', { name: '1 min' }).click()
		for (const inStrip of [true, false]) {
			await goTo(330)
			await page.mouse.click(box.x + box.width / 2 + 4, box.y + strip)
			await expect(card).toContainText('in the strip')
			const x = Math.round(box.width * 0.6)
			await hover(x, inStrip ? strip : 60)
			await expect.poll(() => line(x)).toBe(inStrip ? 8 : 0)
			await page.mouse.click(box.x + x, box.y + (inStrip ? strip : 60))
			await expect(card).toHaveCount(0)
			await expect.poll(time).toBeCloseTo(inStrip ? 336 : 330, 0)
		}
		// Pressed on the wave and lifted in the strip the mouse goes nowhere, so there is no line
		await goTo(20)
		await hover(600, 100)
		await page.mouse.down()
		await hover(600, strip)
		await page.waitForTimeout(100)
		expect(await line(600)).toBe(0)
		await page.mouse.up()
		expect(await time()).toBeCloseTo(20, 1)
		await expect.poll(() => line(600)).toBe(8)
		// A stage resized under the resting mouse, now on the wave, keeps no line
		await page.setViewportSize({ width: 1280, height: 900 })
		await page.waitForTimeout(300)
		expect(await line(600)).toBe(0)
		await page.setViewportSize({ width: 1280, height: 720 })
		await expect.poll(async () => (await canvas.boundingBox()).height).toBe(box.height)

		// Before the start of the piece a click goes to the start, and the line shows it there
		await page.getByRole('button', { name: '1 min' }).click()
		await goTo(20)
		const first = Math.round(box.width / 2 - 20 * box.width / 60)
		await hover(first - 40, strip)
		await expect.poll(() => line(first)).toBe(8)
		expect(await line(first - 40)).toBe(0)
		// While it plays on under it, the line stays at the mouse
		await page.getByRole('button', { name: 'Play (Space)' }).click()
		await hover(200, strip)
		await expect.poll(time).toBeGreaterThan(22)
		expect(await line(200)).toBe(8)
		await page.getByRole('button', { name: 'Pause (Space)' }).click()
		// Standing, the mouse over the wave or still in the strip draws nothing again
		await page.waitForTimeout(300)
		const draws = await canvas.evaluate(async (element) => {
			const clear = CanvasRenderingContext2D.prototype.clearRect
			let count = 0
			CanvasRenderingContext2D.prototype.clearRect = function(...args) {
				count++
				return clear.apply(this, args)
			}
			const frames = (n) => new Promise((resolve) => {
				const next = (left) => left ? requestAnimationFrame(() => next(left - 1)) : resolve()
				next(n)
			})
			// A slow machine may still be drawing what the pause and the mouse leaving for the button asked for: counted from once that is done
			let before = -1
			while (count !== before) {
				before = count
				await frames(10)
			}
			count = 0
			const box = element.getBoundingClientRect()
			const counts = []
			for (const [x, y] of [[100, 100], [120, 100], [200, box.height - 20], [200, box.height - 10], [200, 100]]) {
				element.dispatchEvent(new PointerEvent('pointermove', { clientX: box.left + x, clientY: box.top + y, pointerId: 7, pointerType: 'mouse', bubbles: true }))
				await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
				counts.push(count)
			}
			CanvasRenderingContext2D.prototype.clearRect = clear
			return counts
		})
		// No line, no line, a line, the same line, no line
		expect(draws).toEqual([0, 0, 1, 1, 2])
		await page.emulateMedia({ reducedMotion: null })
	})

	test('on a phone held sideways with the list closed, the field opens as a sheet and sends from there', async () => {
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: { width: 844, height: 390 } })
		const member = await phone.newPage()
		await login(member)
		await member.goto(`/apps/deliver/versions/${versionId}`)
		const canvas = member.locator('.deliver-wave canvas')
		await expect(canvas).toBeVisible()
		await expect(member.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
		await expect(member.locator('.deliver-layout__panel')).toBeHidden()
		const box = await canvas.boundingBox()
		const touch = await phone.newCDPSession(member)
		await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width * 0.75, y: box.y + box.height / 2 }] })
		await member.waitForTimeout(700)
		await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
		const sheet = member.getByRole('dialog', { name: 'New Comment' })
		await expect(sheet).toBeVisible()
		// From below, across the width
		const at = await sheet.boundingBox()
		expect(Math.round(at.y + at.height)).toBe(390)
		expect(Math.round(at.width)).toBe(844)
		await member.locator('#deliver-comment-body-inline').fill('from the sheet')
		await sheet.getByRole('button', { name: 'Send (Enter)' }).tap()
		await expect(sheet).toHaveCount(0)
		await expect(member.locator('.deliver-layout__panel')).toBeHidden()
		await phone.close()
	})

	test('over the whole piece the Comments are on the wave only, zoomed in on the bar too, where a tap opens the card and a drag seeks', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const ids = []
		const open = async (target, zoom) => {
			await target.goto(`/apps/deliver/versions/${versionId}`)
			await expect(target.locator('.deliver-wave canvas')).toBeVisible()
			await expect(target.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
			await target.getByRole('button', { name: zoom, exact: true }).click()
		}
		const timeOf = (target) => target.locator('video.deliver-player__video').evaluate((element) => element.currentTime)
		// The circle at 90 s, a quarter on: other cases leave Comments too, in counts of their own
		const circleOf = async (target) => {
			const circles = target.locator('.deliver-player__circle')
			await expect(circles.first()).toBeVisible()
			return circles.nth(await circles.evaluateAll((all) => all.findIndex((each) => Math.abs(parseFloat(each.style.left) - each.parentElement.clientWidth / 4) < 1)))
		}
		const card = (target) => target.getByRole('dialog', { name: /^Comment #/ })
		const canvas = page.locator('.deliver-wave canvas')

		// The wave is as high with Comments as without, at every zoom
		await page.route('**/versions/*/comments*', (route) => route.fulfill({ json: { ocs: { meta: { status: 'ok', statuscode: 200 }, data: { comments: [], manages: true, overwrittenAt: null, canComment: true, canApprove: false } } } }))
		await open(page, 'Whole')
		const heights = [(await canvas.boundingBox()).height]
		await page.getByRole('button', { name: '1 min', exact: true }).click()
		heights.push((await canvas.boundingBox()).height)
		await expect(page.locator('.deliver-player__circle')).toHaveCount(0)
		await page.unroute('**/versions/*/comments*')
		for (const [inFrame, body] of [[90000, 'on the bar'], [90100, 'close by']]) {
			const made = await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${versionId}/comments?format=json`, { data: { inFrame, body } })
			ids.push((await made.json()).ocs.data.id)
		}
		await open(page, 'Whole')
		await expect(page.locator('.deliver-comment').filter({ hasText: 'on the bar' })).toBeVisible()
		const stage = await canvas.boundingBox()
		const under = await page.locator('.deliver-player__timeline').boundingBox()
		expect([stage.height, stage.height]).toEqual(heights)
		expect(under.y).toBeCloseTo(stage.y + stage.height, 0)

		// Over the whole the circle is on the wave's lane, where it opens, and none is on the bar
		expect(await canvas.evaluate((element) => {
			const ratio = element.width / element.clientWidth
			const data = element.getContext('2d').getImageData(Math.round((element.clientWidth / 4 + 8) * ratio), element.height - Math.round(20 * ratio), 1, 1).data
			return data[3]
		})).toBe(255)
		await expect(page.locator('.deliver-player__circle')).toHaveCount(0)
		const row = { x: under.x + under.width / 4, y: under.y + under.height / 2 }
		await page.mouse.click(row.x, row.y)
		await expect.poll(() => timeOf(page)).toBeCloseTo(90, 0)
		await expect(card(page)).toHaveCount(0)

		// Zoomed in the bar has it too, translucent until the list selects it; a click on it opens the card of its count, which seeks nowhere
		await page.getByRole('button', { name: '1 min', exact: true }).click()
		expect((await canvas.boundingBox()).height).toBe(stage.height)
		const circle = await circleOf(page)
		await expect(circle).toHaveText('2')
		const back = () => circle.evaluate((element) => getComputedStyle(element).backgroundColor)
		expect(await back()).toMatch(/rgba\(0, 0, 0, 0\.\d+\)/)
		await page.mouse.click(row.x + 6, row.y)
		await expect(card(page)).toContainText('on the bar')
		await expect(card(page)).toContainText('1 of 2')
		expect(await timeOf(page)).toBeCloseTo(90, 0)
		await expect(circle).toHaveClass(/--ringed/)
		// A click on the wave closes the bar's card and does only that: no Play after the double-click wait
		const paused = (target) => target.locator('video.deliver-player__video').evaluate((element) => element.paused)
		await page.mouse.click(stage.x + stage.width / 2, stage.y + stage.height / 3)
		await expect(card(page)).toHaveCount(0)
		await page.waitForTimeout(600)
		expect(await paused(page)).toBe(true)
		await page.mouse.click(row.x + 6, row.y)
		await expect(card(page)).toContainText('on the bar')
		// A click beside it closes the card and seeks there exactly; a drag from the circle is the bar's
		await page.mouse.click(row.x + 14, row.y)
		await expect(card(page)).toHaveCount(0)
		await expect.poll(() => timeOf(page)).toBeCloseTo(90 + 14 / under.width * 360, 0)
		await page.mouse.move(row.x + 6, row.y)
		await page.mouse.down()
		await page.mouse.move(under.x + under.width / 2, row.y, { steps: 4 })
		await expect.poll(() => timeOf(page)).toBeCloseTo(180, 0)
		await page.mouse.up()
		await page.waitForTimeout(400)
		await expect(card(page)).toHaveCount(0)
		await page.locator('.deliver-comment').filter({ hasText: 'close by' }).locator('.deliver-comment__anchor').click()
		await expect(circle).toHaveClass(/--ringed/)
		await expect.poll(back).toBe('rgb(0, 0, 0)')

		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: { width: 852, height: 393 } })
		const member = await phone.newPage()
		await login(member)
		await open(member, '1 min')
		const at = await (await circleOf(member)).boundingBox()
		const touch = await phone.newCDPSession(member)
		const y = at.y + at.height / 2
		// A tap on it opens the card over it, held sideways too, and seeks nowhere; a tap elsewhere closes it
		await member.touchscreen.tap(at.x + at.width / 2, y)
		await expect(card(member)).toContainText('on the bar')
		const over = await card(member).boundingBox()
		expect(over.y + over.height).toBeLessThanOrEqual(at.y)
		expect(over.width).toBeLessThanOrEqual(264)
		expect(await timeOf(member)).toBeLessThan(1)
		await member.touchscreen.tap(at.x + at.width / 2, y - 120)
		await expect(card(member)).toHaveCount(0)
		await member.waitForTimeout(600)
		expect(await paused(member)).toBe(true)
		await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x + at.width / 2, y }] })
		for (const x of [at.x + 60, at.x + 160, at.x + 260]) {
			await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] })
		}
		await expect.poll(() => timeOf(member)).toBeGreaterThan(150)
		await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
		await member.waitForTimeout(500)
		await expect(card(member)).toHaveCount(0)
		await phone.close()
		for (const id of ids) {
			expect((await api.delete(`/ocs/v2.php/apps/deliver/api/v1/comments/${id}?format=json`)).ok()).toBe(true)
		}
		await api.dispose()
	})

	test('on a phone a long press on the Waveform in fullscreen leaves it for the field', async () => {
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
		try {
			const member = await phone.newPage()
			await login(member)
			await member.goto(`/apps/deliver/versions/${versionId}`)
			const canvas = member.locator('.deliver-wave canvas')
			await expect(canvas).toBeVisible()
			await expect(member.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
			await member.getByRole('button', { name: 'Fullscreen', exact: true }).tap()
			await expect(member.getByRole('button', { name: 'Leave fullscreen' })).toBeVisible()
			const box = await canvas.boundingBox()
			const touch = await phone.newCDPSession(member)
			await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] })
			await member.waitForTimeout(700)
			await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
			await expect(member.locator('#deliver-comment-body')).toBeFocused()
			await expect(member.getByRole('button', { name: 'Fullscreen', exact: true })).toBeVisible()
		} finally {
			await phone.close()
		}
	})

	test('on a phone a pinch only zooms, a long press comments, and the card hands the focus back; a Reviewer who may not comment reads the cards and writes nothing', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const comments = `/ocs/v2.php/apps/deliver/api/v1/versions/${versionId}/comments?format=json`
		const parent = (await (await api.post(comments, { data: { inFrame: 7500, body: 'for the phone' } })).json()).ocs.data
		expect((await api.post(comments, { data: { inFrame: 7500, body: 'and a reply', parentId: parent.id } })).ok()).toBe(true)

		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
		const member = await phone.newPage()
		await login(member)
		await member.goto(`/apps/deliver/versions/${versionId}`)
		const canvas = member.locator('.deliver-wave canvas')
		await expect(canvas).toBeVisible()
		await expect(member.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
		const field = member.locator('#deliver-comment-body')
		const anchor = member.locator('.deliver-comments__anchor')
		const box = await canvas.boundingBox()
		const y = box.y + box.height / 2
		const touch = await phone.newCDPSession(member)
		const fingers = (type, points) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, at], id) => ({ x, y: at, id })) })
		const shown = () => member.locator('.deliver-player__window').evaluate((element) => parseFloat(element.style.width.match(/[\d.]+%/)[0]))

		// Two fingers moving apart for most of a second zoom in and open no field
		const before = await shown()
		await fingers('touchStart', [[box.x + 150, y], [box.x + 240, y]])
		for (let step = 1; step <= 8; step++) {
			await member.waitForTimeout(100)
			await fingers('touchMove', [[box.x + 150 - step * 10, y], [box.x + 240 + step * 10, y]])
		}
		await fingers('touchEnd', [])
		await member.waitForTimeout(300)
		expect(await shown()).toBeLessThan(before)
		await expect(field).not.toBeFocused()
		await expect(anchor).toHaveText('0:00.000')

		// A finger resting a quarter of the stage to the right, 15 seconds on, opens the field there; it neither seeks nor goes fullscreen
		await member.getByRole('button', { name: '1 min' }).tap()
		const cancelled = () => member.evaluate(() => window.touchEnds.at(-1))
		await member.evaluate(() => {
			window.touchEnds = []
			document.addEventListener('touchend', (event) => window.touchEnds.push(event.defaultPrevented))
		})
		await fingers('touchStart', [[box.x + box.width * 0.75, y]])
		await member.waitForTimeout(700)
		await fingers('touchEnd', [])
		await expect(field).toBeFocused()
		// Its touchend is cancelled: iOS Safari sends a finger's mouse events otherwise, whose mousedown takes the focus from the field
		expect(await cancelled()).toBe(true)
		await expect(anchor).toHaveText('0:15.000')
		// The place waits on the wave as a line in the primary colour, over the wave not yet played
		const mark = await canvas.evaluate((element) => {
			const probe = document.createElement('span')
			probe.style.color = 'var(--color-primary-element)'
			element.parentElement.append(probe)
			const primary = getComputedStyle(probe).color.match(/\d+/g).map(Number)
			probe.remove()
			const ratio = element.width / element.clientWidth
			const pixel = element.getContext('2d').getImageData(Math.round(element.width * 0.75), Math.round(42 * ratio), 1, 1).data
			return Math.max(...primary.slice(0, 3).map((value, at) => Math.abs(value - pixel[at])))
		})
		expect(mark).toBeLessThan(8)
		expect(await member.locator('video.deliver-player__video').evaluate((element) => element.currentTime)).toBeLessThan(1)
		await expect(member.locator('.deliver-player--fullscreen')).toHaveCount(0)
		// A tap on a circle, 7.5 seconds on, opens its card: small, over the circle, beside the playhead, not a sheet
		const lane = await canvas.boundingBox()
		await fingers('touchStart', [[lane.x + lane.width * 0.625, lane.y + lane.height - 20]])
		await fingers('touchEnd', [])
		const small = member.getByRole('dialog', { name: /^Comment #/ })
		await expect(small).toContainText('for the phone')
		await expect(small).toContainText('1 reply')
		await expect(small).toBeFocused()
		// A tap is no long press: its touchend stays
		expect(await cancelled()).toBe(false)
		const over = await small.boundingBox()
		expect(over.width).toBeLessThan(lane.width / 2)
		expect(over.x).toBeGreaterThan(lane.x + lane.width / 2)
		expect(over.x + over.width).toBeLessThanOrEqual(lane.x + lane.width)
		expect(over.y + over.height).toBeLessThanOrEqual(lane.y + lane.height - 32)
		// A tap anywhere else closes it and hands the focus back to the field
		await fingers('touchStart', [[lane.x + lane.width * 0.3, y]])
		await fingers('touchEnd', [])
		await expect(small).toHaveCount(0)
		await expect(field).toBeFocused()
		// A single tap on the wave seeks nowhere but plays or pauses; a double tap on its right third skips ten seconds, in the middle nothing
		const time = () => member.locator('video.deliver-player__video').evaluate((element) => element.currentTime)
		const paused = () => member.locator('video.deliver-player__video').evaluate((element) => element.paused)
		const back = (at) => member.locator('video.deliver-player__video').evaluate((element, seconds) => {
			element.currentTime = seconds
		}, at)
		const tapAt = async (at, high = y) => {
			await fingers('touchStart', [[at, high]])
			await fingers('touchEnd', [])
		}
		// Both taps in one go in the page, so that a slow machine does not stretch them apart past DOUBLE_TAP_MS
		const doubleTapAt = (at) => canvas.evaluate((element, [x, high]) => {
			for (const type of ['pointerdown', 'pointerup', 'pointerdown', 'pointerup']) {
				element.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: high, pointerId: 9, pointerType: 'touch', bubbles: true, cancelable: true }))
			}
		}, [at, y])
		// A first tap that lets go of the empty field skips nothing either; the second is a tap of its own and plays
		await fingers('touchStart', [[box.x + box.width * 0.75, y]])
		await member.waitForTimeout(700)
		await fingers('touchEnd', [])
		await expect(anchor).toHaveText('0:15.000')
		await tapAt(box.x + box.width * 0.85)
		await tapAt(box.x + box.width * 0.85)
		await expect(anchor).toHaveText(/^0:00\./)
		await expect.poll(paused).toBe(false)
		expect(await time()).toBeLessThan(5)
		// Not at once: it waits whether a second tap comes, measured in the page, where a slow machine does not stretch it
		await member.locator('video.deliver-player__video').evaluate((element) => {
			document.addEventListener('pointerup', () => {
				element.tappedAt = performance.now()
			}, { capture: true, once: true })
			element.addEventListener('pause', () => {
				element.pausedAt = performance.now()
			}, { once: true })
		})
		await tapAt(box.x + box.width * 0.85)
		await expect.poll(paused).toBe(true)
		expect(await member.locator('video.deliver-player__video').evaluate((element) => element.pausedAt - element.tappedAt)).toBeGreaterThanOrEqual(DOUBLE_TAP_MS)
		const start = await time()
		await tapAt(box.x + box.width * 0.85)
		await expect.poll(paused).toBe(false)
		await tapAt(box.x + box.width * 0.85)
		await expect.poll(paused).toBe(true)
		// The seek back can land a microsecond beside where it was set, so the time after it is compared to a tenth of a millisecond, far below a moment of playback
		await back(start)
		// A tap beside the player's open menu, clear of it at the top, only closes it (#268), and two quick ones skip nothing: the second plays
		const beside = () => tapAt(box.x + box.width * 0.85, box.y + 60)
		const settings = member.getByRole('button', { name: 'Playback settings' })
		await settings.tap()
		await expect(member.getByRole('menuitem', { name: 'One Frame back' })).toBeVisible()
		await beside()
		await expect(member.getByRole('menuitem', { name: 'One Frame back' })).toBeHidden()
		await member.waitForTimeout(500)
		expect(await paused()).toBe(true)
		expect(await time()).toBeCloseTo(start, 4)
		await settings.tap()
		await expect(member.getByRole('menuitem', { name: 'One Frame back' })).toBeVisible()
		await beside()
		// The menu closes a frame after the touch; a second tap before that would still close it, which no finger is quick enough for
		await member.waitForFunction(() => document.querySelector('.v-popper__popper--shown') === null, null, { polling: 'raf' })
		await beside()
		await expect.poll(paused).toBe(false)
		expect(await time()).toBeLessThan(start + 5)
		await beside()
		await expect.poll(paused).toBe(true)
		await back(start)
		// A tap and then a resting finger opens the field without a moment of sound; the tap and the finger's coming down in one go in the page, within DOUBLE_TAP_MS on a slow machine too
		const pointer = (steps) => canvas.evaluate((element, [all, high]) => {
			for (const [type, x] of all) {
				element.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: high, pointerId: 9, pointerType: 'touch', bubbles: true, cancelable: true }))
			}
		}, [steps, y])
		await pointer([['pointerdown', box.x + box.width * 0.85], ['pointerup', box.x + box.width * 0.85], ['pointerdown', box.x + box.width * 0.75]])
		await member.waitForTimeout(700)
		await pointer([['pointerup', box.x + box.width * 0.75]])
		await expect(field).toBeFocused()
		expect(await paused()).toBe(true)
		expect(await time()).toBeCloseTo(start, 4)
		// A tap lets go of the empty field, and only does that
		await tapAt(box.x + box.width * 0.85)
		await member.waitForTimeout(500)
		expect(await paused()).toBe(true)
		await doubleTapAt(box.x + box.width * 0.5)
		await member.waitForTimeout(500)
		expect(await time()).toBeCloseTo(start, 4)
		expect(await paused()).toBe(true)
		await doubleTapAt(box.x + box.width * 0.85)
		await expect.poll(time).toBeCloseTo(start + 10, 0)
		await expect(member.locator('.deliver-player__flash')).toContainText('+10')
		await member.waitForTimeout(500)
		expect(await paused()).toBe(true)
		await doubleTapAt(box.x + box.width * 0.1)
		await expect.poll(time).toBeCloseTo(start, 0)
		// A long press on playing audio stops it
		await member.getByRole('button', { name: 'Play', exact: true }).tap()
		await expect.poll(() => member.locator('video.deliver-player__video').evaluate((element) => element.paused)).toBe(false)
		await fingers('touchStart', [[box.x + box.width * 0.75, y]])
		await member.waitForTimeout(700)
		await fingers('touchEnd', [])
		await expect.poll(() => member.locator('video.deliver-player__video').evaluate((element) => element.paused)).toBe(true)
		await phone.close()

		const link = (await (await api.post(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}/links?format=json`)).json()).ocs.data
		expect((await api.put(`/ocs/v2.php/apps/deliver/api/v1/links/${link.id}?format=json`, { data: { canComment: false } })).ok()).toBe(true)
		await api.dispose()
		const visitor = await browser.newContext({ baseURL: BROWSER_URL })
		const reviewer = await visitor.newPage()
		await reviewer.goto(`/apps/deliver/s/${link.token}/versions/${versionId}`)
		const wave = reviewer.locator('.deliver-wave canvas')
		await expect(wave).toBeVisible()
		await reviewer.getByRole('button', { name: '15 s' }).click()
		await reviewer.locator('.deliver-comment').filter({ hasText: 'for the phone' }).locator('.deliver-comment__anchor').click()
		const stage = await wave.boundingBox()
		await wave.click({ position: { x: stage.width / 2, y: stage.height - 20 } })
		const card = reviewer.getByRole('dialog', { name: /^Comment #/ })
		await expect(card).toContainText('for the phone')
		await expect(card).toContainText('1 reply')
		await expect(card.locator('textarea')).toHaveCount(0)
		await expect(card.getByRole('button', { name: 'Reply' })).toHaveCount(0)
		await expect(card.getByTitle('Go to this Frame')).toBeVisible()
		// A click elsewhere in the strip closes it, seeks, and opens no field
		await wave.click({ position: { x: stage.width * 0.75, y: stage.height - 20 } })
		await expect(card).toHaveCount(0)
		await expect.poll(() => reviewer.locator('video.deliver-player__video').evaluate((element) => element.currentTime)).toBeCloseTo(11.25, 0)
		await expect(reviewer.locator('#deliver-comment-body')).toHaveCount(0)
		await visitor.close()
	})

	test('Reply on a circle\'s card opens the Comment list at that Comment with its Reply field focused: upright, sideways and with the panel closed', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const made = await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${versionId}/comments?format=json`, { data: { inFrame: 22500, body: 'answer me' } })
		const id = (await made.json()).ocs.data.id
		/**
		 * Opens the Version, taps or clicks the circle 22.5 seconds on and Reply on its card
		 *
		 * @param {import('@playwright/test').Page} target - the Review view
		 * @param {boolean} touch - a finger, else the mouse
		 */
		const reply = async (target, touch) => {
			await target.goto(`/apps/deliver/versions/${versionId}`)
			const canvas = target.locator('.deliver-wave canvas')
			await expect(canvas).toBeVisible()
			await expect(target.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
			await target.getByRole('button', { name: '1 min', exact: true }).click()
			const lane = await canvas.boundingBox()
			const at = { x: lane.x + lane.width * 0.875, y: lane.y + lane.height - 20 }
			await (touch ? target.touchscreen.tap(at.x, at.y) : target.mouse.click(at.x, at.y))
			const card = target.getByRole('dialog', { name: /^Comment #/ })
			await expect(card).toContainText('answer me')
			await card.getByRole('button', { name: 'Reply', exact: true }).click()
			await expect(card).toHaveCount(0)
			const item = target.locator('.deliver-comments__list > .deliver-comment').filter({ hasText: 'answer me' })
			await expect(item.getByPlaceholder('Write a Reply')).toBeFocused()
			await expect(item.getByPlaceholder('Write a Reply')).toBeInViewport()
			await expect(item).toHaveClass(/deliver-comment--selected/)
		}

		// Upright the list comes up under the picture
		const upright = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
		const phone = await upright.newPage()
		await login(phone)
		await reply(phone, true)
		await expect(phone.locator('.deliver-layout--middle')).toHaveCount(1)
		await upright.close()
		// Sideways with the list closed, it opens beside the picture
		const sideways = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: { width: 852, height: 393 } })
		const held = await sideways.newPage()
		await login(held)
		await held.goto(`/apps/deliver/versions/${versionId}`)
		await expect(held.locator('.deliver-layout__panel')).toBeHidden()
		await reply(held, true)
		await expect(held.locator('.deliver-layout__panel')).toBeVisible()
		await sideways.close()
		// On a desktop the closed panel opens
		await page.goto(`/apps/deliver/versions/${versionId}`)
		await page.getByRole('button', { name: 'Hide Comments' }).click()
		await expect(page.locator('.deliver-layout__panel')).toBeHidden()
		await reply(page, false)
		await expect(page.locator('.deliver-layout__panel')).toBeVisible()
		expect((await api.delete(`/ocs/v2.php/apps/deliver/api/v1/comments/${id}?format=json`)).ok()).toBe(true)
		await api.dispose()
	})

	test('on a phone Reply on the card brings its field above the keyboard, upright and sideways, as a tap into the field does (#284)', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const made = await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${versionId}/comments?format=json`, { data: { inFrame: 22500, body: 'answer me above the keyboard' } })
		const id = (await made.json()).ocs.data.id
		for (const viewport of [PHONE.viewport, { width: 852, height: 393 }]) {
			// Nextcloud holds an iPhone's zoom at 1, and the zoom below stands in for the keyboard
			const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport, userAgent: ANDROID })
			// iOS brings a field above its keyboard as the field takes the focus, unless that focus
			// prevents scrolling; a scrollIntoView knows nothing of the keyboard. Chromium's would pan
			// the zoomed view below, so here it stays out
			await phone.addInitScript(() => {
				Element.prototype.scrollIntoView = () => {}
			})
			const target = await phone.newPage()
			await login(target)
			await target.goto(`/apps/deliver/versions/${versionId}`)
			const canvas = target.locator('.deliver-wave canvas')
			await expect(canvas).toBeVisible()
			await expect(target.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
			await target.getByRole('button', { name: '1 min', exact: true }).click()
			const lane = await canvas.boundingBox()
			await target.touchscreen.tap(lane.x + lane.width * 0.875, lane.y + lane.height - 20)
			const card = target.getByRole('dialog', { name: /^Comment #/ })
			await expect(card).toContainText('answer me above the keyboard')
			// The keyboard as iOS opens it: the visual viewport shrinks, the layout keeps the window's size.
			// Zoomed in, the visual viewport is as much smaller, and a field the browser brings into view lands in it
			const cdp = await phone.newCDPSession(target)
			await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 })
			await expect.poll(() => target.evaluate(() => window.visualViewport.scale)).toBe(2)
			// Zoomed, a click would miss: the press goes to the button itself
			await card.getByRole('button', { name: 'Reply', exact: true }).dispatchEvent('click')
			const field = target.locator('.deliver-comments__list > .deliver-comment').filter({ hasText: 'answer me above the keyboard' }).getByPlaceholder('Write a Reply')
			await expect(field).toBeFocused()
			// Its first line, where the text goes, in the zoomed view: as the browser brings the caret into view
			await expect.poll(() => field.evaluate((element) => {
				const box = element.getBoundingClientRect()
				const seen = window.visualViewport
				return box.top >= seen.offsetTop && box.top + 24 <= seen.offsetTop + seen.height
					&& box.left >= seen.offsetLeft && box.left < seen.offsetLeft + seen.width
			})).toBe(true)
			await phone.close()
		}
		expect((await api.delete(`/ocs/v2.php/apps/deliver/api/v1/comments/${id}?format=json`)).ok()).toBe(true)
		await api.dispose()
	})

	test('on a phone Reply on the card for a Comment far down the list scrolls only the list, upright and sideways, so the view stays where it is (#297)', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const ids = []
		// Comments early in the piece fill the list, so the one answered comes last, far down
		for (let i = 1; i <= 12; i++) {
			const made = await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${versionId}/comments?format=json`, { data: { inFrame: 100 * i, body: `early ${i}, with words enough for two lines in the list` } })
			ids.push((await made.json()).ocs.data.id)
		}
		const made = await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${versionId}/comments?format=json`, { data: { inFrame: 22500, body: 'answer me far down' } })
		ids.push((await made.json()).ocs.data.id)
		for (const viewport of [PHONE.viewport, { width: 852, height: 393 }]) {
			// Nextcloud holds an iPhone's zoom at 1, and the zoom below stands in for the keyboard
			const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport, userAgent: ANDROID })
			const target = await phone.newPage()
			await login(target)
			await target.goto(`/apps/deliver/versions/${versionId}`)
			const canvas = target.locator('.deliver-wave canvas')
			await expect(canvas).toBeVisible()
			await expect(target.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
			await target.getByRole('button', { name: '1 min', exact: true }).click()
			const lane = await canvas.boundingBox()
			await target.touchscreen.tap(lane.x + lane.width * 0.875, lane.y + lane.height - 20)
			const card = target.getByRole('dialog', { name: /^Comment #/ })
			await expect(card).toContainText('answer me far down')
			// About as much of the window as an iPhone's keyboard leaves: zoomed in, the visual viewport
			// is that much smaller, and the browser pans it, the whole view with it, to a field below it
			const cdp = await phone.newCDPSession(target)
			await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1.5 })
			await expect.poll(() => target.evaluate(() => window.visualViewport.scale)).toBe(1.5)
			// Zoomed, a click would miss: the press goes to the button itself
			await card.getByRole('button', { name: 'Reply', exact: true }).dispatchEvent('click')
			const item = target.locator('.deliver-comments__list > .deliver-comment').filter({ hasText: 'answer me far down' })
			const field = item.getByPlaceholder('Write a Reply')
			await expect(field).toBeFocused()
			// Settled, the smooth scroll of the reveal included
			await target.waitForTimeout(1000)
			const seen = await field.evaluate((element) => {
				const box = element.getBoundingClientRect()
				const view = window.visualViewport
				const list = element.closest('.deliver-comments__list')
				const scrolled = []
				for (let node = list.parentElement; node; node = node.parentElement) {
					if (node.scrollTop || node.scrollLeft) {
						scrolled.push(node.className)
					}
				}
				return {
					// Up and down only: the zoom narrows the view too, which a keyboard does not, so sideways it pans across to the list
					pan: [view.offsetTop, document.scrollingElement.scrollTop],
					scrolled,
					field: box.top >= 0 && box.top + 24 <= view.height,
					comment: element.closest('.deliver-comment').getBoundingClientRect().top >= list.getBoundingClientRect().top - 1,
				}
			})
			// The view stays, with its bar; the list alone brought the Comment to its top, the field above the keyboard
			expect(seen).toEqual({ pan: [0, 0], scrolled: [], field: true, comment: true })
			await phone.close()
		}
		for (const id of ids) {
			expect((await api.delete(`/ocs/v2.php/apps/deliver/api/v1/comments/${id}?format=json`)).ok()).toBe(true)
		}
		await api.dispose()
	})

	test('on a phone Reply on the card takes the focus from the Comment field, whose list would step aside for it (#284)', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const made = await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${versionId}/comments?format=json`, { data: { inFrame: 22500, body: 'answer me while writing' } })
		const id = (await made.json()).ocs.data.id
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
		const target = await phone.newPage()
		await login(target)
		await target.goto(`/apps/deliver/versions/${versionId}`)
		const canvas = target.locator('.deliver-wave canvas')
		await expect(canvas).toBeVisible()
		await expect(target.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
		await target.getByRole('button', { name: '1 min', exact: true }).click()
		// Writing in the Comment field, then a tap on a circle: on touch the field keeps the focus
		const composer = target.getByPlaceholder('Leave a Comment…')
		await composer.tap()
		await expect(composer).toBeFocused()
		const lane = await canvas.boundingBox()
		await target.touchscreen.tap(lane.x + lane.width * 0.875, lane.y + lane.height - 20)
		const card = target.getByRole('dialog', { name: /^Comment #/ })
		await expect(card).toContainText('answer me while writing')
		// The card took the focus, so the list is back once the Comment field has let go of writing
		await expect(target.locator('.deliver-layout--writing')).toHaveCount(0)
		await card.getByRole('button', { name: 'Reply', exact: true }).tap()
		const field = target.locator('.deliver-comments__list > .deliver-comment').filter({ hasText: 'answer me while writing' }).getByPlaceholder('Write a Reply')
		await expect(field).toBeFocused()
		await expect(field).toBeInViewport()
		await expect(target.locator('.deliver-layout--writing')).toHaveCount(0)
		await phone.close()
		expect((await api.delete(`/ocs/v2.php/apps/deliver/api/v1/comments/${id}?format=json`)).ok()).toBe(true)
		await api.dispose()
	})

	test('Reply shows its Comment where the list\'s search or filter hides it, and the small card closes as soon as playback starts', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const made = await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${versionId}/comments?format=json`, { data: { inFrame: 22500, body: 'hidden from the list' } })
		const id = (await made.json()).ocs.data.id
		expect((await api.put(`/ocs/v2.php/apps/deliver/api/v1/comments/${id}/resolved?format=json`, { data: { resolved: true } })).ok()).toBe(true)
		await page.goto(`/apps/deliver/versions/${versionId}`)
		const canvas = page.locator('.deliver-wave canvas')
		await expect(canvas).toBeVisible()
		const video = page.locator('video.deliver-player__video')
		await expect(video).toHaveJSProperty('readyState', 4)
		await page.getByRole('button', { name: '1 min', exact: true }).click()
		const lane = await canvas.boundingBox()
		const circle = { x: lane.x + lane.width * 0.875, y: lane.y + lane.height - 20 }
		const card = page.getByRole('dialog', { name: /^Comment #/ })
		const item = page.locator('.deliver-comments__list > .deliver-comment').filter({ hasText: 'hidden from the list' })
		const replyThere = async () => {
			await page.mouse.click(circle.x, circle.y)
			await expect(card).toContainText('hidden from the list')
			await card.getByRole('button', { name: 'Reply', exact: true }).click()
			await expect(card).toHaveCount(0)
			await expect(item.getByPlaceholder('Write a Reply')).toBeFocused()
			await expect(item.getByPlaceholder('Write a Reply')).toBeInViewport()
		}

		// A search that leaves it out goes
		await page.getByRole('button', { name: 'Search Comments' }).click()
		await page.locator('.deliver-comments__search').fill('nothing like it')
		await expect(item).toHaveCount(0)
		await replyThere()
		await expect(page.locator('.deliver-comments__search')).toHaveCount(0)
		// So does "Unresolved" for a resolved one
		await page.locator('.deliver-comments__show button').click()
		await page.getByRole('menuitemradio', { name: 'Unresolved' }).click()
		await expect(item).toHaveCount(0)
		await replyThere()
		await expect(page.locator('.deliver-comments__show')).toContainText('All Comments')

		// Playback starting closes the card, on the wave and on the bar
		await page.locator('.deliver-review__title').click()
		await page.mouse.click(circle.x, circle.y)
		await expect(card).toBeVisible()
		await page.keyboard.press('Space')
		await expect(card).toHaveCount(0)
		await expect.poll(() => video.evaluate((element) => element.paused)).toBe(false)
		await page.keyboard.press('Space')
		await expect.poll(() => video.evaluate((element) => element.paused)).toBe(true)
		const onBar = await page.locator('.deliver-player__circles > .deliver-player__circle').first().boundingBox()
		await page.mouse.click(onBar.x + onBar.width / 2, onBar.y + onBar.height / 2)
		await expect(card).toBeVisible()
		await page.keyboard.press('Space')
		await expect(card).toHaveCount(0)
		await expect.poll(() => video.evaluate((element) => element.paused)).toBe(false)
		await page.keyboard.press('Space')
		expect((await api.delete(`/ocs/v2.php/apps/deliver/api/v1/comments/${id}?format=json`)).ok()).toBe(true)
		await api.dispose()
	})

	test('+ and − step through the Waveform\'s zoom, 0 shows it whole, Shift+arrows keep ten seconds on audio (#391)', async () => {
		await page.goto(`/apps/deliver/versions/${versionId}`)
		await expect(page.locator('.deliver-wave canvas')).toBeVisible()
		const audio = page.locator('video.deliver-player__video')
		await expect(audio).toHaveJSProperty('readyState', 4)
		await page.getByRole('button', { name: '1 min' }).click()
		await page.locator('.deliver-review__title').click()
		const pressed = (name) => expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true')
		await page.keyboard.press('+')
		await pressed('15 s')
		await page.keyboard.press('+')
		await pressed('15 s')
		await page.keyboard.press('-')
		await pressed('1 min')
		await page.keyboard.press('-')
		await pressed('5 min')
		await page.keyboard.press('0')
		await pressed('Whole')
		await page.getByRole('button', { name: '1 min' }).click()
		await page.locator('.deliver-review__title').click()

		const time = () => audio.evaluate((element) => element.currentTime)
		const before = await time()
		await page.keyboard.press('Shift+ArrowRight')
		await expect.poll(time).toBeCloseTo(before + 10, 0)
	})
})

/**
 * @param {import('@playwright/test').Locator} videos - Compare's two media elements
 * @return {Promise<boolean[]>} whether each side is heard: by its gain where both play into the AudioContext (A7), by muting until then
 */
const heard = (videos) => videos.evaluateAll((all) => all.map((video) => video.deliverGain && !video.muted ? video.deliverGain.gain.value > 0.5 : !video.muted))

/**
 * The rows of Compare's lanes drawn all the way across, in CSS px from the canvas's top: bars leave gaps, a dividing line does not
 *
 * @param {import('@playwright/test').Page} on - the page
 * @return {Promise<number[]>} the rows
 */
function dividers(on) {
	return on.locator('.deliver-compare__lanes canvas').evaluate((element) => {
		const { width, height } = element
		const data = element.getContext('2d').getImageData(0, 0, width, height).data
		const rows = []
		for (let y = 0; y < height; y++) {
			let drawn = 0
			for (let x = 0; x < width; x++) {
				drawn += data[(y * width + x) * 4 + 3] > 0 ? 1 : 0
			}
			if (drawn > width * 0.95) {
				rows.push(y * element.clientHeight / height)
			}
		}
		return rows
	})
}

/**
 * Each divider row's colour near the canvas's left and right edge: drawn once, it is the same on both sides of the playhead
 *
 * @param {import('@playwright/test').Page} on - the page
 * @return {Promise<Array<Array<number[]>>>} per row, the left and the right pixel
 */
function dividerEnds(on) {
	return on.locator('.deliver-compare__lanes canvas').evaluate((element) => {
		const context = element.getContext('2d')
		const rows = []
		for (let y = 0; y < element.height; y++) {
			const row = context.getImageData(0, y, element.width, 1).data
			if (row.filter((value, index) => index % 4 === 3 && value > 0).length > element.width * 0.95) {
				rows.push([[...context.getImageData(2, y, 1, 1).data], [...context.getImageData(element.width - 3, y, 1, 1).data]])
			}
		}
		return rows
	})
}

/**
 * A line divides the two lanes, in the gap between them: under the first lane's name, above the second's
 *
 * @param {import('@playwright/test').Page} on - the page
 */
async function expectDivider(on) {
	await expect.poll(async () => (await dividers(on)).length).toBeGreaterThan(0)
	const canvas = await on.locator('.deliver-compare__lanes canvas').boundingBox()
	const [first, second] = await on.locator('.deliver-compare__lanes .deliver-wave__lane').evaluateAll((all) => all.map((each) => each.getBoundingClientRect()))
	for (const row of await dividers(on)) {
		expect(row).toBeGreaterThan(first.bottom - canvas.y)
		expect(row).toBeLessThan(second.top - canvas.y)
	}
}

/**
 * Holds a page's first Play to how far apart the sides stand on each reading (#255). A side started late stays that far
 * apart, so an offset counts only when two readings in a row show it: on CI a single reading came two of the output's
 * buffers apart (5.3 ms), as the output took them between the readings of A and B.
 */
function expectInStep(apart, what) {
	const sorted = apart.toSorted((x, y) => x - y)
	let run = 0
	let longest = 0
	for (const each of apart) {
		run = each >= 0.005 ? run + 1 : 0
		longest = Math.max(longest, run)
	}
	expect(longest, `${what}: ${apart.filter((each) => each >= 0.005).length} of ${apart.length} readings 5 ms or more apart, median ${sorted[apart.length >> 1]}, at most ${longest} in a row, the most ${sorted.at(-1)}`).toBeLessThan(2)
}

test('a page\'s first Play counts an offset only when two readings in a row show it', () => {
	const steady = Array(90).fill(0)
	expectInStep(steady.with(40, 0.0053), 'one reading apart')
	expect(() => expectInStep(steady.with(40, 0.0053).with(41, 0.0053), 'two in a row')).toThrow(/two in a row: 2 of 90 readings 5 ms or more apart, median 0, at most 2 in a row/)
	expect(() => expectInStep(steady.with(89, 0.006).with(88, 0.006).with(20, 0.006), 'two at the end')).toThrow(/at most 2 in a row/)
	// A side started late
	expect(() => expectInStep(Array(90).fill(0.008), 'late')).toThrow(/90 of 90/)
})

test.describe('Comparing sound', () => {
	test.describe.configure({ mode: 'default' })
	let browser
	let context
	let page
	let folder
	let projectId
	/** Each Asset's Versions, newest first */
	let mix
	let cut

	test.beforeAll(async ({ playwright }) => {
		await testUser(playwright)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		folder = 'deliver-e2e-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${folder}`
		expect((await api.fetch(dav, { method: 'MKCOL' })).status()).toBe(201)
		const created = await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav), autoIntake: true } })
		projectId = (await created.json()).ocs.data.id
		// One after the other, so the second of each stacks on the first as its V2
		for (const [name, file] of [['mix.webm', MIX_A], ['mix_v2.webm', MIX_B], ['cut.webm', CUT_A], ['cut_v2.webm', CUT_B]]) {
			expect((await api.fetch(`${dav}/${name}`, { method: 'PUT', data: readFileSync(file) })).status()).toBe(201)
		}
		const assets = async () => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json()).ocs.data.assets
		await expect.poll(async () => (await assets()).map((asset) => asset.versions.length).join()).toBe('2,2')
		const all = await assets()
		mix = all.find((asset) => asset.name === 'mix').versions
		cut = all.find((asset) => asset.name === 'cut').versions
		// ffmpeg makes the Waveforms
		const ready = async (version) => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/versions/${version.id}?format=json`)).json()).ocs.data.versions
			.every((each) => each.derived.waveform.state === 'ready')
		await expect.poll(async () => {
			execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', 'deliver:worker', '--once'], { stdio: 'inherit' })
			return await ready(mix[0]) && await ready(cut[0])
		}, { timeout: 60_000 }).toBe(true)
		await api.dispose()
		browser = await chromium.connectOverCDP(CDP)
		context = await browser.newContext({ baseURL: BROWSER_URL })
		page = await context.newPage()
		await login(page)
	})

	test.afterAll(async ({ playwright }) => {
		await context?.close()
		await browser?.close()
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)
		await api.fetch(`/remote.php/dav/files/${USER}/${folder}`, { method: 'DELETE' })
		await api.dispose()
	})

	test('two audio Versions compare on two lanes under one playhead, and 1, 2, Tab and the lanes\' names switch the sound while both play on', async () => {
		await page.goto(`/apps/deliver/compare/${mix[1].id}/${mix[0].id}`)
		const videos = page.locator('.deliver-compare video')
		await expect(videos).toHaveCount(2)
		await expect(videos.first()).toHaveJSProperty('readyState', 4)
		// No picture area and nothing to lay out: the lanes are the view
		await expect(page.locator('.deliver-compare__stage')).toBeHidden()
		await expect(page.getByRole('radio', { name: 'Wipe' })).toHaveCount(0)
		const canvas = page.locator('.deliver-compare__lanes canvas')
		await expect(canvas).toBeVisible()
		await expect(page.locator('.deliver-wave__lane')).toHaveText(['V1', 'V2'])
		await expectDivider(page)
		const side = page.getByRole('radio', { name: /^V2/ })
		expect(await heard(videos)).toEqual([true, false])

		await page.getByRole('button', { name: 'Play (Space)' }).click()
		await expect.poll(() => videos.first().evaluate((video) => video.currentTime)).toBeGreaterThan(0.5)
		// Both play unmuted into one AudioContext, the gains decide
		expect(await videos.evaluateAll((all) => all.map((video) => !video.muted && !!video.deliverGain))).toEqual([true, true])
		// The heard side's sound comes through the graph: a media element from another origin would give silence
		const level = await videos.first().evaluate((video) => new Promise((resolve) => {
			const analyser = video.deliverGain.context.createAnalyser()
			video.deliverGain.connect(analyser)
			setTimeout(() => {
				const data = new Float32Array(analyser.fftSize)
				analyser.getFloatTimeDomainData(data)
				resolve(Math.max(...data.map(Math.abs)))
			}, 300)
		}))
		expect(level).toBeGreaterThan(0.05)
		await page.keyboard.press('2')
		await expect.poll(() => heard(videos)).toEqual([false, true])
		await expect(side).toHaveAttribute('aria-checked', 'true')
		expect(await videos.evaluateAll((all) => all.map((video) => video.paused))).toEqual([false, false])
		await page.keyboard.press('1')
		await expect.poll(() => heard(videos)).toEqual([true, false])

		// A click on a wave pauses both sides, as on the one Waveform, a double click skips ten seconds, and the next click plays
		// them on; the player then has the focus, and Tab switches
		const box = await canvas.boundingBox()
		const paused = () => videos.evaluateAll((all) => all.map((video) => video.paused))
		await canvas.click({ position: { x: box.width * 0.6, y: box.height * 0.6 } })
		await expect.poll(paused).toEqual([true, true])
		const before = await videos.first().evaluate((video) => video.currentTime)
		await page.waitForTimeout(DOUBLE_TAP_MS + 50)
		await canvas.dblclick({ position: { x: box.width * 0.9, y: box.height * 0.6 } })
		await expect.poll(() => videos.first().evaluate((video) => video.currentTime)).toBeGreaterThan(before + 9)
		await page.waitForTimeout(DOUBLE_TAP_MS + 50)
		expect(await paused()).toEqual([true, true])
		await canvas.click({ position: { x: box.width * 0.6, y: box.height * 0.6 } })
		await expect.poll(paused).toEqual([false, false])
		// Over the whole piece the played part is laid over the rest: the line keeps its colour left of the playhead
		const ends = await dividerEnds(page)
		expect(ends.length).toBeGreaterThan(0)
		for (const [left, right] of ends) {
			expect(left).toEqual(right)
		}
		// Lanes have no strip: at their foot the mouse shows no place to go to
		await canvas.hover({ position: { x: box.width * 0.6, y: box.height - 5 } })
		expect(await page.locator('.deliver-wave').evaluate((element) => element.style.cursor)).toBe('')
		expect(await videos.first().evaluate((video) => video.paused)).toBe(false)
		await page.keyboard.press('Tab')
		await expect.poll(() => heard(videos)).toEqual([false, true])
		await page.keyboard.press('Tab')
		await expect.poll(() => heard(videos)).toEqual([true, false])
		// Moving through the page by keyboard, Tab moves the focus and leaves the sound alone
		await page.keyboard.press('Shift+Tab')
		await page.keyboard.press('Tab')
		await page.keyboard.press('Tab')
		expect(await heard(videos)).toEqual([true, false])
		expect(await page.evaluate(() => document.activeElement.classList.contains('deliver-compare'))).toBe(false)

		// A lane's name plays its side
		await page.locator('.deliver-wave__lane').nth(1).click()
		await expect.poll(() => heard(videos)).toEqual([false, true])
		await expect(side).toHaveAttribute('aria-checked', 'true')
		expect(await videos.evaluateAll((all) => all.map((video) => video.paused))).toEqual([false, false])
		await page.getByRole('button', { name: 'Pause (Space)' }).click()
	})

	test('switching ten times while both play seeks neither side, the heard sound runs on with the output, and the sides stay within milliseconds', async () => {
		await page.goto(`/apps/deliver/compare/${mix[1].id}/${mix[0].id}`)
		const videos = page.locator('.deliver-compare video')
		await expect(videos.first()).toHaveJSProperty('readyState', 4)
		await page.getByRole('button', { name: 'Play (Space)' }).click()
		await page.waitForTimeout(1500)
		// On every animation frame: both times, the clock of the output they play on, whose sound is heard, and every seek; a switch every 400 ms
		const run = await page.evaluate(() => new Promise((resolve) => {
			const [a, b] = document.querySelectorAll('.deliver-compare video')
			const halves = document.querySelectorAll('.deliver-compare__sound')
			let seeks = 0
			a.addEventListener('seeking', () => seeks++)
			b.addEventListener('seeking', () => seeks++)
			// What the app may not do to the output: suspend it or keep it waiting for sound
			const output = a.deliverGain.context
			let states = 0
			output.addEventListener('statechange', () => states++)
			const underrun = () => output.playbackStats?.underrunDuration
			const before = underrun()
			const samples = []
			const start = performance.now()
			let switches = 0
			const side = () => halves[0].getAttribute('aria-checked') === 'true' ? 'a' : 'b'
			const read = () => {
				const clock = output.currentTime
				return { ahead: (side() === 'a' ? a : b).currentTime - clock, apart: Math.abs(b.currentTime - a.currentTime) }
			}
			const tick = async () => {
				// Read twice, as on a page's first Play below; held up after the clock, a reading is too far ahead, never behind
				const first = read()
				await null
				const second = read()
				const now = performance.now()
				samples.push({ ahead: Math.min(first.ahead, second.ahead), apart: Math.min(first.apart, second.apart), running: output.state === 'running', side: side() })
				if (now - start > (switches + 1) * 400 && switches < 10) {
					switches++
					halves[switches % 2].click()
				}
				if (now - start < 4600) {
					requestAnimationFrame(tick)
				} else {
					resolve({ seeks, samples, states, underrun: [before, underrun()], playing: !a.paused && !b.paused })
				}
			}
			requestAnimationFrame(tick)
		}))
		await page.getByRole('button', { name: 'Pause (Space)' }).click()
		expect(run.playing).toBe(true)
		expect(run.seeks).toBe(0)
		expect(new Set(run.samples.map((sample) => sample.side)).size).toBe(2)
		// Without an offset the sides stand on the same second
		for (const sample of run.samples) {
			expect(sample.apart).toBeLessThan(0.01)
		}
		// The heard sound goes on with the output across every switch, ahead of its clock by the same on every frame. Not the
		// wall's clock: headless Chrome's stand-in for a sound card drops a buffer when the machine is late with it
		expect(run.samples.length).toBeGreaterThan(50)
		expect(run.samples.every((sample) => sample.running)).toBe(true)
		const ahead = run.samples.map((sample) => sample.ahead)
		expect(Math.max(...ahead) - Math.min(...ahead)).toBeLessThan(0.015)
		// And the app does not hold up the output: never suspended, and no more of its time without sound than the few buffers
		// a loaded machine is late with (AudioContext.playbackStats, Chrome only, brought up to date once a second)
		expect(run.states).toBe(0)
		expect(run.underrun, 'the browser has no AudioContext.playbackStats to tell a held up output by').toEqual([expect.any(Number), expect.any(Number)])
		expect(run.underrun[1] - run.underrun[0]).toBeLessThan(0.1)
	})

	test('on a page\'s first Play the sides are in step from the first second on, video and audio alike', async () => {
		for (const pair of [cut, mix]) {
			// A page of its own: the AudioContext is made by this Play
			const fresh = await context.newPage()
			await fresh.goto(`/apps/deliver/compare/${pair[1].id}/${pair[0].id}`)
			const videos = fresh.locator('.deliver-compare video')
			await expect(videos.first()).toHaveJSProperty('readyState', 4)
			// Each side is sought once, by the start itself: the heard side is never sought again
			await fresh.evaluate(() => {
				window.seeks = [0, 0]
				document.querySelectorAll('.deliver-compare video').forEach((video, side) => video.addEventListener('seeking', () => window.seeks[side]++))
			})
			await fresh.getByRole('button', { name: 'Play (Space)' }).click()
			await fresh.waitForTimeout(1000)
			expect(await fresh.evaluate(() => window.seeks)).toEqual([1, 1])
			const apart = await fresh.evaluate(() => new Promise((resolve) => {
				const [a, b] = document.querySelectorAll('.deliver-compare video')
				const found = []
				const start = performance.now()
				const read = () => Math.abs(b.currentTime - a.currentTime)
				const tick = async () => {
					// Read twice: the output may take a buffer (10 ms) between the readings of A and B, and is past it on the second
					const first = read()
					await null
					found.push(Math.min(first, read()))
					if (performance.now() - start < 1500) {
						requestAnimationFrame(tick)
					} else {
						resolve(found)
					}
				}
				requestAnimationFrame(tick)
			}))
			expectInStep(apart, pair === cut ? 'video' : 'audio')
			expect(await fresh.evaluate(() => window.seeks)).toEqual([1, 1])
			await fresh.close()
		}
	})

	test('the sides start as one although the second\'s play comes 50 ms after the first\'s', async () => {
		const fresh = await context.newPage()
		await fresh.addInitScript(() => {
			const play = HTMLMediaElement.prototype.play
			HTMLMediaElement.prototype.play = function() {
				const late = this === document.querySelectorAll('.deliver-compare video')[1] ? 50 : 0
				return new Promise((done) => setTimeout(done, late)).then(() => play.call(this))
			}
		})
		await fresh.goto(`/apps/deliver/compare/${mix[1].id}/${mix[0].id}`)
		const videos = fresh.locator('.deliver-compare video')
		await expect(videos.first()).toHaveJSProperty('readyState', 4)
		// The readings of the first 400 ms both play, before the side not heard would be put back
		const apart = await fresh.evaluate(() => new Promise((resolve) => {
			const [a, b] = document.querySelectorAll('.deliver-compare video')
			const found = []
			b.addEventListener('playing', () => {
				const start = performance.now()
				const tick = () => {
					found.push(b.currentTime - a.currentTime)
					if (performance.now() - start < 400) {
						requestAnimationFrame(tick)
					} else {
						resolve(found)
					}
				}
				tick()
			}, { once: true })
			document.querySelector('.deliver-compare__controls button[aria-label="Play (Space)"]').click()
		}))
		expect(Math.abs(apart.reduce((sum, each) => sum + each, 0) / apart.length)).toBeLessThan(0.005)
		await fresh.close()
	})

	test('only a start from a stand cuts the output: a seek while playing and a loop\'s next pass leave no hole in what is heard', async () => {
		const fresh = await context.newPage()
		// Every cut of the way out of the graph, and whether a side was playing
		await fresh.addInitScript(() => {
			window.cuts = []
			const disconnect = AudioNode.prototype.disconnect
			AudioNode.prototype.disconnect = function(...args) {
				window.cuts.push([...document.querySelectorAll('.deliver-compare video')].some((video) => !video.paused) ? 'playing' : 'standing')
				return disconnect.apply(this, args)
			}
		})
		await fresh.goto(`/apps/deliver/compare/${mix[1].id}/${mix[0].id}`)
		const videos = fresh.locator('.deliver-compare video')
		await expect(videos.first()).toHaveJSProperty('readyState', 4)
		const bar = await fresh.locator('.deliver-compare__timeline').boundingBox()
		const at = (share) => fresh.mouse.click(bar.x + bar.width * share, bar.y + bar.height / 2)
		const time = () => videos.first().evaluate((video) => video.currentTime)

		// A seek while playing
		await fresh.getByRole('button', { name: 'Play (Space)' }).click()
		await expect.poll(time).toBeGreaterThan(0.3)
		await fresh.keyboard.press('Shift+ArrowRight')
		await expect.poll(time).toBeGreaterThan(10)
		await at(0.2)
		await expect.poll(time).toBeLessThan(6)
		expect(await videos.evaluateAll((all) => all.map((video) => video.paused))).toEqual([false, false])
		await fresh.getByRole('button', { name: 'Pause (Space)' }).click()

		// A looped Range, round twice
		await at(0.25)
		await fresh.keyboard.press('i')
		await at(0.3)
		await fresh.keyboard.press('o')
		await at(0.25)
		await fresh.getByRole('button', { name: 'Loop the Range' }).click()
		await videos.first().evaluate((video) => {
			window.seeks = 0
			video.addEventListener('seeking', () => window.seeks++)
		})
		await fresh.getByRole('button', { name: 'Play (Space)' }).click()
		// The start's own and one a pass
		await expect.poll(() => fresh.evaluate(() => window.seeks)).toBeGreaterThan(2)
		expect(await fresh.evaluate(() => window.cuts)).toEqual(['standing', 'standing'])
		await fresh.close()
	})

	test('while the AudioContext is slow to start, one start waits at a time and a switch made meanwhile is the side heard', async () => {
		// A context that takes 300 ms to run, as a slow output may
		const slow = await browser.newContext({ baseURL: BROWSER_URL })
		await slow.addInitScript(() => {
			const resume = AudioContext.prototype.resume
			AudioContext.prototype.resume = function() {
				return new Promise((done) => setTimeout(done, 300)).then(() => resume.call(this))
			}
		})
		const page = await slow.newPage()
		await login(page)
		const open = async () => {
			await page.goto(`/apps/deliver/compare/${mix[1].id}/${mix[0].id}`)
			const videos = page.locator('.deliver-compare video')
			await expect(videos.first()).toHaveJSProperty('readyState', 4)
			await page.locator('.deliver-layout__bar h2').click()
			return videos
		}

		// Play, Pause and Play within the wait: each side is sought by the Pause and by the one start, never again while it plays
		let videos = await open()
		await videos.evaluateAll((all) => {
			window.seeks = [0, 0]
			all.forEach((video, side) => video.addEventListener('seeking', () => window.seeks[side]++))
		})
		await page.keyboard.press('Space')
		await page.keyboard.press('Space')
		await page.keyboard.press('Space')
		await page.waitForTimeout(1500)
		expect(await page.evaluate(() => window.seeks)).toEqual([2, 2])
		const state = await videos.evaluateAll((all) => all.map((video) => ({ paused: video.paused, time: video.currentTime })))
		expect(state.map((each) => each.paused)).toEqual([false, false])
		expect(Math.abs(state[1].time - state[0].time)).toBeLessThan(0.005)

		// A switch made while the context starts is the side heard once it runs
		videos = await open()
		await page.keyboard.press('Space')
		await page.waitForTimeout(100)
		await page.keyboard.press('2')
		await page.waitForTimeout(600)
		expect(await videos.evaluateAll((all) => all.map((video) => !!video.deliverGain && !video.muted))).toEqual([true, true])
		await expect.poll(() => heard(videos)).toEqual([false, true])
		await expect(page.getByRole('radio', { name: /^V2/ })).toHaveAttribute('aria-checked', 'true')

		// J within the wait walks back; the start waited for plays neither side forwards
		videos = await open()
		await page.keyboard.press('End')
		await videos.evaluateAll((all) => {
			window.played = 0
			all.forEach((video) => video.addEventListener('play', () => window.played++))
		})
		await page.keyboard.press('Shift+ArrowLeft')
		await page.keyboard.press('Space')
		await page.keyboard.press('j')
		const start = await videos.first().evaluate((video) => video.currentTime)
		await expect.poll(() => videos.evaluateAll((all) => all.every((video) => !!video.deliverGain))).toBe(true)
		await expect.poll(() => videos.first().evaluate((video) => video.currentTime)).toBeLessThan(start - 1)
		expect(await page.evaluate(() => window.played)).toBe(0)
		await slow.close()
	})

	test('a Range stays while a side\'s derived media are still being made and the pair is read again (#410)', async () => {
		// B's Thumbnail Strip is still being made on every read, so Compare reads the pair again every 10 s
		const versionCall = new RegExp(`/api/v1/versions/${cut[1].id}(\\?|$)`)
		await page.route(versionCall, async (route) => {
			const response = await route.fetch()
			const body = await response.json()
			for (const version of body.ocs.data.versions) {
				if (version.id === cut[0].id) {
					version.derived = { ...version.derived, thumbs: { ...version.derived?.thumbs, state: 'running' } }
				}
			}
			await route.fulfill({ response, json: body })
		})
		try {
			await page.goto(`/apps/deliver/compare/${cut[1].id}/${cut[0].id}`)
			await expect(page.locator('.deliver-compare video').first()).toHaveJSProperty('readyState', 4)
			const bar = await page.locator('.deliver-compare__timeline').boundingBox()
			const at = (share) => page.mouse.click(bar.x + bar.width * share, bar.y + bar.height / 2)
			await at(0.25)
			await page.keyboard.press('i')
			await at(0.5)
			await page.keyboard.press('o')
			await page.getByRole('button', { name: 'Loop the Range' }).click()
			const clear = page.getByRole('button', { name: 'Clear the Range (Esc)' })
			const times = await clear.getAttribute('title')

			// The same two Versions come back, read again: once they are on screen, the Range and its loop are as they were
			const reread = await page.waitForResponse(versionCall, { timeout: 20_000 })
			await reread.finished()
			await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
			await expect(clear).toHaveCount(1)
			await expect(clear).toHaveAttribute('title', times)
			await expect(page.getByRole('button', { name: 'Loop the Range' })).toHaveAttribute('aria-pressed', 'true')
		} finally {
			await page.unroute(versionCall)
		}
	})

	test('a Range leaves the time display clear, in a narrow window beside the Comment list too', async () => {
		try {
			for (const pair of [mix, cut]) {
				await page.goto(`/apps/deliver/compare/${pair[1].id}/${pair[0].id}`)
				await expect(page.locator('.deliver-compare video').first()).toHaveJSProperty('readyState', 4)
				await page.keyboard.press('i')
				await expect(page.getByRole('button', { name: 'Clear the Range (Esc)' })).toBeVisible()
				for (const width of [1280, 1024]) {
					await page.setViewportSize({ width, height: 720 })
					await expect(page.locator('.deliver-layout__panel')).toBeVisible()
					// Left to right, nothing in the row reaches into the next, nor out of the player
					await expect.poll(() => page.locator('.deliver-compare__controls').evaluate((row) => {
						const player = row.closest('.deliver-compare').getBoundingClientRect()
						const parts = [...row.querySelectorAll('button, input, .deliver-compare__timecode')].map((each) => each.getBoundingClientRect()).filter((box) => box.width > 0)
						return parts.every((box, i) => box.left >= (parts[i - 1]?.right ?? player.left) - 0.5 && box.right <= player.right + 0.5)
					}), `${pair === mix ? 'audio' : 'video'} at ${width} px`).toBe(true)
				}
				await page.setViewportSize({ width: 1280, height: 720 })
			}
		} finally {
			await page.setViewportSize({ width: 1280, height: 720 })
		}
	})

	test('a drag along the Compare bar goes on at the shuttle\'s speed, and after J forwards at 1×', async () => {
		await page.goto(`/apps/deliver/compare/${mix[1].id}/${mix[0].id}`)
		const videos = page.locator('.deliver-compare video')
		await expect(videos.first()).toHaveJSProperty('readyState', 4)
		await page.locator('.deliver-layout__bar h2').click()
		const state = () => videos.evaluateAll((all) => all.map((video) => video.paused ? 0 : video.playbackRate))
		const bar = await page.locator('.deliver-compare__timeline').boundingBox()
		const drag = async () => {
			await page.mouse.move(bar.x + bar.width * 0.2, bar.y + bar.height / 2)
			await page.mouse.down()
			await page.mouse.move(bar.x + bar.width * 0.3, bar.y + bar.height / 2, { steps: 5 })
			await expect.poll(state).toEqual([0, 0])
			await page.mouse.up()
		}
		await page.keyboard.press('Space')
		await expect.poll(state).toEqual([1, 1])
		await page.keyboard.press('l')
		await expect.poll(state).toEqual([2, 2])
		await drag()
		await expect.poll(state).toEqual([2, 2])
		await page.keyboard.press('j')
		await expect.poll(state).toEqual([0, 0])
		await drag()
		await expect.poll(state).toEqual([1, 1])
		await page.keyboard.press('k')
	})

	test('J right after L or Play walks back in Compare, before the browser has started the sides', async () => {
		await page.goto(`/apps/deliver/compare/${mix[1].id}/${mix[0].id}`)
		const videos = page.locator('.deliver-compare video')
		await expect(videos.first()).toHaveJSProperty('readyState', 4)
		await page.locator('.deliver-layout__bar h2').click()
		const times = () => videos.evaluateAll((all) => all.map((video) => video.currentTime))
		const paused = () => videos.evaluateAll((all) => all.map((video) => video.paused))
		// The first Play waits for the AudioContext; from the second on, the sides start at once
		await page.keyboard.press('Space')
		await expect.poll(async () => (await times())[0]).toBeGreaterThan(0)
		await page.keyboard.press('Space')
		await expect.poll(paused).toEqual([true, true])
		const bar = await page.locator('.deliver-compare__timeline').boundingBox()
		for (const start of ['l', ' ']) {
			await page.mouse.click(bar.x + bar.width * 0.5, bar.y + bar.height / 2)
			await expect.poll(async () => (await times())[0]).toBeCloseTo(10, 0)
			// Both keys in one task, so play() is still pending when J stops the sides
			await page.evaluate((key) => {
				for (const each of [key, 'j']) {
					document.body.dispatchEvent(new KeyboardEvent('keydown', { key: each, bubbles: true, cancelable: true }))
				}
			}, start)
			await expect.poll(async () => (await times())[0]).toBeLessThan(9)
			expect(await paused()).toEqual([true, true])
			await page.keyboard.press('k')
		}
	})

	test('a looped Range alternating A and B plays A, then B, then A, switching at each wrap', async () => {
		await page.goto(`/apps/deliver/compare/${mix[1].id}/${mix[0].id}`)
		const videos = page.locator('.deliver-compare video')
		await expect(videos.first()).toHaveJSProperty('readyState', 4)
		// The Range from 5 s to 6 s of the 20, by the bar and I and O, and back to its start
		const bar = await page.locator('.deliver-compare__timeline').boundingBox()
		const at = (share) => page.mouse.click(bar.x + bar.width * share, bar.y + bar.height / 2)
		await at(0.25)
		await page.keyboard.press('i')
		await at(0.3)
		await page.keyboard.press('o')
		// The Range's times are in the tooltip of the button that clears it
		await expect(page.getByRole('button', { name: 'Clear the Range (Esc)' })).toHaveAttribute('title', /0:05\.0\d\d – 0:06\.0\d\d/)
		await at(0.25)
		await page.getByRole('button', { name: 'Alternate A/B' }).click()
		// Alternating loops
		await expect(page.getByRole('button', { name: 'Loop the Range' })).toHaveAttribute('aria-pressed', 'true')

		// Whose sound plays on every animation frame, cut into passes where the time jumps back; where a pass starts is read
		// as A starts playing, as the next frame may come late, and from every frame, less what the output's clock went on since
		// the pass was sought (the frame before the time jumps back, or A starting to play), so that a jump right after it counts
		const passes = await page.evaluate(() => new Promise((resolve) => {
			const [a, b] = document.querySelectorAll('.deliver-compare video')
			const found = []
			let last = Infinity
			let sought
			const clock = () => a.deliverGain?.context.currentTime
			const cut = () => {
				const time = a.currentTime
				if (time < last - 0.3) {
					found.push({ from: sought && !a.seeking ? time - (clock() - sought) : time, to: time, heard: new Set(), at: sought })
				}
				last = time
				return time
			}
			a.addEventListener('playing', () => {
				cut()
				found.at(-1).at ??= clock()
			})
			const tick = () => {
				const time = cut()
				const gain = (video) => video.deliverGain && !video.muted ? video.deliverGain.gain.value > 0.5 : !video.muted
				const heard = gain(a) ? (gain(b) ? 'both' : 'a') : (gain(b) ? 'b' : 'none')
				const pass = found.at(-1)
				if (pass && !a.paused) {
					pass.to = time
					pass.heard.add(heard)
					if (pass.at) {
						pass.from = Math.max(pass.from, time - (clock() - pass.at))
					}
				}
				// The player seeks for the next pass in this very frame
				sought = a.paused ? undefined : clock()
				if (found.length > 3) {
					resolve(found.slice(0, 3).map((each) => ({ ...each, heard: [...each.heard] })))
				} else {
					requestAnimationFrame(tick)
				}
			}
			requestAnimationFrame(tick)
			document.querySelector('.deliver-compare__controls button[aria-label="Play (Space)"]').click()
		}))
		expect(passes.map((pass) => pass.heard)).toEqual([['a'], ['b'], ['a']])
		for (const pass of passes) {
			expect(pass.from).toBeCloseTo(5, 1)
			expect(pass.to).toBeGreaterThan(5.9)
			expect(pass.to).toBeLessThan(6.1)
		}
		await page.getByRole('button', { name: 'Pause (Space)' }).click()
		// The switch tells whose pass it is
		const now = (await heard(videos))[0] ? /^V1/ : /^V2/
		await expect(page.getByRole('radio', { name: now })).toHaveAttribute('aria-checked', 'true')
	})

	test('the Comments shown follow the side someone switches the sound to, named by its Version, and an alternating loop leaves the list alone', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const made = []
		// Only the newest Version takes Comments: V1's list stays empty
		for (const [version, body] of [[mix[0], 'Heard on V2']]) {
			const commented = await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${version.id}/comments?format=json`, { data: { inFrame: 1, body } })
			expect(commented.status(), await commented.text()).toBe(201)
			made.push((await commented.json()).ocs.data.id)
		}
		const heading = page.locator('.deliver-compare-view__heading')
		try {
			for (const pair of [cut, mix]) {
				await page.goto(`/apps/deliver/compare/${pair[1].id}/${pair[0].id}`)
				await expect(page.locator('.deliver-compare video').first()).toHaveJSProperty('readyState', 4)
				// No tabs: the heading, and on the mix, whose Comments the list holds
				await expect(page.getByRole('radio', { name: /^Comments on/ })).toHaveCount(0)
				const shows = async (number) => {
					await expect(heading).toHaveText(`Comments on V${number}`)
					if (pair === mix) {
						await expect(page.locator('.deliver-layout__panel')).toContainText(number === 2 ? 'Heard on V2' : 'No Comments yet.')
					}
				}
				await shows(1)
				await page.locator('.deliver-layout__bar h2').click()
				await page.keyboard.press('2')
				await shows(2)
				// The halves of the A/B switch
				await page.getByRole('radio', { name: /^V1/ }).click()
				await shows(1)
				await page.locator('.deliver-layout__bar h2').click()
				await page.keyboard.press('2')
				await shows(2)
				await page.keyboard.press('1')
				await shows(1)
			}
			// Tab, after a click into the player (on the bar: a click on a wave would play), and a lane's name
			await page.locator('.deliver-compare__timeline').click()
			await page.keyboard.press('Tab')
			await expect(heading).toHaveText('Comments on V2')
			await page.locator('.deliver-wave__lane').first().click()
			await expect(heading).toHaveText('Comments on V1')

			// Alternating, the passes switch the sound but not the list: V2's Comments stay with the focus on one
			const bar = await page.locator('.deliver-compare__timeline').boundingBox()
			const at = (share) => page.mouse.click(bar.x + bar.width * share, bar.y + bar.height / 2)
			await at(0.25)
			await page.keyboard.press('i')
			await at(0.3)
			await page.keyboard.press('o')
			await at(0.25)
			await page.keyboard.press('2')
			await page.getByRole('button', { name: 'Alternate A/B' }).click()
			await expect(heading).toHaveText('Comments on V2')
			const anchor = page.locator('.deliver-compare-view__anchor')
			await anchor.focus()
			await page.evaluate(() => {
				window.passes = new Set()
				const halves = document.querySelectorAll('.deliver-compare__sound')
				new MutationObserver(() => window.passes.add(halves[0].getAttribute('aria-checked'))).observe(halves[0], { attributes: true })
			})
			await page.locator('.deliver-compare__controls button[aria-label="Play (Space)"]').evaluate((button) => button.click())
			// A pass of each side
			await expect.poll(() => page.evaluate(() => window.passes.size), { timeout: 15_000 }).toBe(2)
			await page.locator('.deliver-compare__controls button[aria-label="Pause (Space)"]').evaluate((button) => button.click())
			await expect(heading).toHaveText('Comments on V2')
			await expect(page.locator('.deliver-compare-view__list')).toHaveText(/Heard on V2/)
			await expect(anchor).toBeFocused()
		} finally {
			for (const id of made) {
				await api.delete(`/ocs/v2.php/apps/deliver/api/v1/comments/${id}?format=json`)
			}
			await api.dispose()
		}
	})

	test('a double click on a video Compare\'s Waveforms skips ten seconds, not ten Frames; 1 and 2 switch nothing behind the shortcuts (#391)', async () => {
		await page.goto(`/apps/deliver/compare/${cut[1].id}/${cut[0].id}`)
		const videos = page.locator('.deliver-compare video')
		await expect(videos.first()).toHaveJSProperty('readyState', 4)
		const side = page.getByRole('radio', { name: /^V2/ })
		await expect(page.getByRole('radio', { name: /^V1/ })).toHaveAttribute('aria-checked', 'true')
		await page.locator('.deliver-layout__bar h2').click()
		await page.keyboard.press('?')
		await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible()
		await page.keyboard.press('2')
		await page.waitForTimeout(300)
		await expect(side).toHaveAttribute('aria-checked', 'false')
		await page.keyboard.press('Escape')
		await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveCount(0)

		await page.getByRole('button', { name: 'Waveforms' }).click()
		const canvas = page.locator('.deliver-compare__lanes canvas')
		await expect(canvas).toBeVisible()
		const box = await canvas.boundingBox()
		const time = () => videos.first().evaluate((video) => video.currentTime)
		const duration = await videos.first().evaluate((video) => video.duration)
		const before = await time()
		await canvas.dblclick({ position: { x: box.width * 0.9, y: box.height * 0.6 } })
		// Ten Frames would be 0.4 s
		await expect.poll(time).toBeGreaterThan(Math.min(before + 9, duration - 0.5))
		await page.waitForTimeout(DOUBLE_TAP_MS + 50)
	})

	test('a video Compare shows both Waveforms under the pictures when asked, and the pictures stay', async () => {
		await page.goto(`/apps/deliver/compare/${cut[1].id}/${cut[0].id}`)
		const videos = page.locator('.deliver-compare video')
		await expect(videos.first()).toHaveJSProperty('readyState', 4)
		await expect(page.locator('.deliver-compare__lanes')).toHaveCount(0)
		// The A/B switch replaces the small sound button of the bar
		await page.getByRole('radio', { name: /^V2/ }).click()
		await expect.poll(() => heard(videos)).toEqual([false, true])

		await page.getByRole('button', { name: 'Waveforms' }).click()
		await expect(page.locator('.deliver-compare__lanes canvas')).toBeVisible()
		await expect(page.locator('.deliver-compare__stage')).toBeVisible()
		for (const video of await videos.all()) {
			expect((await video.boundingBox()).height).toBeGreaterThan(100)
		}
		await page.getByRole('radio', { name: 'Wipe' }).click()
		await expect(page.locator('.deliver-compare__handle')).toBeVisible()
		await expect(page.locator('.deliver-compare__lanes canvas')).toBeVisible()
	})

	test('on a phone the Comment sheet pulled up takes the place of the pictures and Waveforms, and nothing of the player lies in it', async () => {
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
		const page = await phone.newPage()
		const errors = []
		page.on('pageerror', (error) => errors.push(error.message))
		await login(page)
		await page.goto(`/apps/deliver/compare/${cut[1].id}/${cut[0].id}`)
		await expect(page.locator('.deliver-compare video').first()).toHaveJSProperty('readyState', 4)
		await page.getByRole('button', { name: 'Playback settings' }).tap()
		await page.getByRole('menuitemcheckbox', { name: 'Waveforms' }).tap()
		await page.keyboard.press('Escape')
		await expect(page.locator('.deliver-compare__lanes canvas')).toBeVisible()
		const sheet = page.locator('.deliver-layout__panel')
		const grabber = page.locator('.deliver-layout__grabber')
		// Whatever of the player lies in the sheet's box, and whether a finger there reaches it
		const inSheet = () => page.evaluate(() => {
			const box = document.querySelector('.deliver-layout__panel').getBoundingClientRect()
			const found = []
			for (const element of document.querySelectorAll('.deliver-compare *')) {
				const each = element.getBoundingClientRect()
				if (each.width && each.height && each.bottom > box.top + 0.5 && each.top < box.bottom && each.right > box.left && each.left < box.right) {
					found.push(String(element.className?.baseVal ?? element.className))
				}
			}
			for (let y = box.top + 2; y < box.bottom; y += 8) {
				for (let x = box.left + 2; x < box.right; x += 8) {
					if (document.elementFromPoint(x, y)?.closest('.deliver-compare')) {
						found.push(`reached at ${x},${y}`)
					}
				}
			}
			return found
		})
		// The heights of the pictures and the Waveforms
		const folded = () => page.evaluate(() => ['.deliver-compare__stage', '.deliver-compare__lanes'].map((each) => document.querySelector(each).getBoundingClientRect().height))
		await grabber.tap()
		for (const width of [375, 390, 430]) {
			await page.setViewportSize({ width, height: PHONE.viewport.height })
			await expect(page.locator('.deliver-layout--middle')).toHaveCount(1)
			const halfway = (await sheet.boundingBox()).y
			expect(await inSheet()).toEqual([])
			await grabber.tap()
			await expect(page.locator('.deliver-layout--up')).toHaveCount(1)
			// Up, the list stands right under the A/B switch and the transport, well above its half height, as in the Review view
			const controls = await page.locator('.deliver-compare__controls').boundingBox()
			const top = (await sheet.boundingBox()).y
			expect(top).toBeLessThan(halfway - 100)
			expect(top).toBeCloseTo(controls.y + controls.height, 0)
			expect(await folded()).toEqual([0, 0])
			await expect(page.getByRole('radio', { name: /^V2/ })).toBeVisible()
			expect(await inSheet()).toEqual([])
			await grabber.tap()
		}
		// Sideways the list opens beside the pictures, clear of them too
		await page.setViewportSize({ width: 844, height: 390 })
		await page.getByRole('button', { name: 'Show Comments' }).tap()
		await expect(sheet).toBeVisible()
		expect(await inSheet()).toEqual([])

		// Two pieces of audio: their lanes, the view itself, fold away as the Review view's Waveform does
		await page.setViewportSize({ width: 390, height: PHONE.viewport.height })
		await page.goto(`/apps/deliver/compare/${mix[1].id}/${mix[0].id}`)
		await expect(page.locator('.deliver-compare video').first()).toHaveJSProperty('readyState', 4)
		await grabber.tap()
		await expect(page.locator('.deliver-layout--middle')).toHaveCount(1)
		const halfway = (await sheet.boundingBox()).y
		await grabber.tap()
		await expect(page.locator('.deliver-layout--up')).toHaveCount(1)
		expect(await folded()).toEqual([0, 0])
		const controls = await page.locator('.deliver-compare__controls').boundingBox()
		expect((await sheet.boundingBox()).y).toBeCloseTo(controls.y + controls.height, 0)
		expect((await sheet.boundingBox()).y).toBeLessThan(halfway - 100)
		expect(await inSheet()).toEqual([])
		// The Waveforms folded away to nothing and back draw on without an error
		expect(errors).toEqual([])
		await phone.close()
	})

	test('on a phone the grabber of Compare\'s sheet sits in the heading\'s row at its middle and top height, as in the Review view, beside the heading and clear of the list', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const commented = await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${cut[0].id}/comments?format=json`, { data: { inFrame: 1, body: 'On V2' } })
		expect(commented.status(), await commented.text()).toBe(201)
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: { width: 375, height: 667 } })
		try {
			const page = await phone.newPage()
			await login(page)
			// V2 leads, so its Comment is in the list
			await page.goto(`/apps/deliver/compare/${cut[0].id}/${cut[1].id}`)
			await expect(page.locator('.deliver-compare video').first()).toHaveJSProperty('readyState', 4)
			const grabber = page.locator('.deliver-layout__grabber')
			const heading = page.locator('.deliver-compare-view__heading')
			for (const level of ['middle', 'up']) {
				await grabber.tap()
				await expect(page.locator(`.deliver-layout--${level}`)).toHaveCount(1)
				const grab = await grabber.boundingBox()
				// In the heading's row, not a row of its own above it
				const head = await heading.boundingBox()
				expect(grab.y).toBeLessThan(head.y + head.height / 2)
				expect(grab.y + grab.height).toBeGreaterThan(head.y + head.height)
				expect(grab.y + grab.height).toBeLessThanOrEqual((await page.locator('.deliver-compare-view__list li').boundingBox()).y)
				const text = await heading.evaluate((element) => {
					const range = document.createRange()
					range.selectNodeContents(element)
					return range.getBoundingClientRect().right
				})
				// The handle drawn in the grabber's middle, 40 px wide, stays off the heading's text
				expect(text).toBeLessThan(grab.x + grab.width / 2 - 20)
			}
		} finally {
			await phone.close()
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/comments/${(await commented.json()).ocs.data.id}?format=json`)
			await api.dispose()
		}
	})

	test('on a phone held sideways, pictures, both lanes and the transport fit without scrolling', async () => {
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE, viewport: { width: 844, height: 390 } })
		const sideways = await phone.newPage()
		await login(sideways)
		await sideways.goto(`/apps/deliver/compare/${cut[1].id}/${cut[0].id}`)
		await expect(sideways.locator('.deliver-compare video').first()).toHaveJSProperty('readyState', 4)
		await sideways.getByRole('button', { name: 'Playback settings' }).click()
		await sideways.getByRole('menuitemcheckbox', { name: 'Waveforms' }).click()
		await sideways.keyboard.press('Escape')
		await expect(sideways.locator('.deliver-compare__lanes canvas')).toBeVisible()
		const stage = await sideways.locator('.deliver-compare__stage').boundingBox()
		const controls = await sideways.locator('.deliver-compare__controls').boundingBox()
		expect(stage.height).toBeGreaterThan(80)
		expect(controls.y + controls.height).toBeLessThanOrEqual(390)
		const sound = await sideways.getByRole('radio', { name: /^V1/ }).boundingBox()
		expect(sound.height).toBeGreaterThanOrEqual(44)
		await expectDivider(sideways)
		await phone.close()
	})
})

test.describe('Skipping ten seconds', () => {
	test.describe.configure({ mode: 'default' })
	let browser
	let context
	let page
	let folder
	let projectId
	let versionId

	test.beforeAll(async ({ playwright }) => {
		await testUser(playwright)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		folder = 'deliver-e2e-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${folder}`
		expect((await api.fetch(dav, { method: 'MKCOL' })).status()).toBe(201)
		expect((await api.fetch(`${dav}/long.webm`, { method: 'PUT', data: readFileSync(LONG) })).status()).toBe(201)
		const created = await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav), autoIntake: true } })
		projectId = (await created.json()).ocs.data.id
		const project = await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)
		versionId = (await project.json()).ocs.data.assets[0].versions[0].id
		await api.dispose()
		browser = await chromium.connectOverCDP(CDP)
		context = await browser.newContext({ baseURL: BROWSER_URL })
		page = await context.newPage()
		await login(page)
	})

	test.afterAll(async ({ playwright }) => {
		await context?.close()
		await browser?.close()
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)
		await api.fetch(`/remote.php/dav/files/${USER}/${folder}`, { method: 'DELETE' })
		await api.dispose()
	})

	test('the buttons jump ten seconds, Shift+arrows ten Frames, and both keep the playback state', async () => {
		await page.goto(`/apps/deliver/versions/${versionId}`)
		const video = page.locator('video.deliver-player__video')
		await expect(video).toHaveJSProperty('readyState', 4)
		const time = () => video.evaluate((element) => element.currentTime)

		await page.getByRole('button', { name: /^Forward 10 seconds/ }).click()
		await expect.poll(time).toBeCloseTo(10, 0)
		expect(await video.evaluate((element) => element.paused)).toBe(true)
		await page.getByRole('button', { name: /^Back 10 seconds/ }).click()
		await expect.poll(time).toBeCloseTo(0, 0)

		// On video Shift and the arrows jump ten Frames, as Frame.io does (#391)
		await page.locator('.deliver-review__title').click()
		const frame = () => video.evaluate((element) => Math.floor(element.currentTime * 25 + 0.001))
		await page.keyboard.press('Shift+ArrowRight')
		await expect.poll(frame).toBe(10)
		await page.keyboard.press('Shift+ArrowRight')
		await expect.poll(frame).toBe(20)
		await page.keyboard.press('Shift+ArrowLeft')
		await expect.poll(frame).toBe(10)
		expect(await video.evaluate((element) => element.paused)).toBe(true)

		await page.getByRole('button', { name: /^Play \(/ }).click()
		await expect.poll(time).toBeGreaterThan(1)
		await page.locator('.deliver-review__title').click()
		// Where the video stood as the key went down and where its seek landed, read in the page: no race against the clock
		const arm = () => video.evaluate((element) => {
			window.deliverJump = new Promise((resolve) => {
				let at = null
				const onKey = (event) => {
					if (event.key.startsWith('Arrow')) {
						at = element.currentTime
						window.removeEventListener('keydown', onKey, true)
					}
				}
				window.addEventListener('keydown', onKey, true)
				element.addEventListener('seeked', () => resolve({ at, landed: element.currentTime }), { once: true })
			})
		})
		for (const [key, by] of [['Shift+ArrowRight', 0.4], ['Shift+ArrowLeft', -0.4]]) {
			await arm()
			await page.keyboard.press(key)
			const { at, landed } = await page.evaluate(() => window.deliverJump)
			// Ten Frames at 25 fps from the Frame on screen, which lies up to 0.1 s behind the clock, to that Frame's middle: not ten seconds
			expect(Math.abs(landed - at - by)).toBeLessThan(0.12)
			// and it plays on from there
			await expect.poll(time).toBeGreaterThan(landed + 0.1)
			expect(await video.evaluate((element) => element.paused)).toBe(false)
		}
		await page.keyboard.press('k')
	})

	test('a finger held on the bar opens a zoomed section above it and seeks through it; a quick drag stays the bar\'s (#273)', async () => {
		const phone = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
		const touchPage = await phone.newPage()
		await login(touchPage)
		await touchPage.goto(`/apps/deliver/versions/${versionId}`)
		const video = touchPage.locator('video.deliver-player__video')
		await expect.poll(() => video.evaluate((element) => element.duration)).toBeCloseTo(30, 0)
		const cdp = await phone.newCDPSession(touchPage)
		const bar = await touchPage.locator('.deliver-player__timeline').boundingBox()
		const y = bar.y + bar.height / 2
		const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
		const frame = () => video.evaluate((element) => Math.floor(element.currentTime * 25 + 0.001))
		const paused = () => video.evaluate((element) => element.paused)
		const loupe = touchPage.locator('.deliver-player__loupe')
		const x = bar.x + bar.width / 2
		const onBar = (px) => Math.floor((px - bar.x) / bar.width * 750)

		// A quick drag goes through the whole piece, as ever
		await touch('touchStart', x)
		await touch('touchMove', x + bar.width * 0.2)
		await expect.poll(frame).toBe(onBar(x + bar.width * 0.2))
		await touch('touchEnd')
		await expect(loupe).toHaveCount(0)

		// Held still, a tenth of the piece opens above the bar, as wide as it, the playhead where the finger came down
		await touch('touchStart', x)
		await expect(loupe).toBeVisible()
		const at = onBar(x)
		expect(await frame()).toBe(at)
		const box = await loupe.boundingBox()
		expect(box.y + box.height).toBeLessThanOrEqual(bar.y)
		expect(box.x).toBeGreaterThanOrEqual(0)
		expect(box.x + box.width).toBeLessThanOrEqual(390)
		// Opaque, so nothing under it shows through
		await expect(loupe).toHaveCSS('background-color', 'rgb(0, 0, 0)')
		// Its ends are as far as the finger reaches, beyond the bar's ends too
		const ends = loupe.locator('.deliver-player__loupe-ends span')
		await expect(ends).toHaveCount(2)
		for (const [end, px] of [[1, bar.x + bar.width + 20], [0, bar.x - 20]]) {
			await touch('touchMove', px)
			await expect(touchPage.locator('.deliver-player__hover-time')).toHaveText(await ends.nth(end).textContent())
		}
		// The finger seeks through those three seconds, the Frame over it
		await touch('touchMove', x + bar.width * 0.4)
		const there = at + Math.round(0.4 * 75)
		await expect.poll(frame).toBe(there)
		await expect(touchPage.locator('.deliver-player__hover-time')).toHaveText('00:00:16:05')
		// Letting go keeps the place and opens nothing
		await touch('touchEnd')
		await expect(loupe).toHaveCount(0)
		await touchPage.waitForTimeout(300)
		expect(await frame()).toBe(there)
		expect(await paused()).toBe(true)
		await expect(touchPage.locator('[role="dialog"], .deliver-comment--selected')).toHaveCount(0)

		// A second finger on the bar starts no hold of its own: a drag goes on through the whole piece
		const fingers = (type, one, two) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: two === undefined ? [{ x: one, y, id: 0 }] : [{ x: one, y, id: 0 }, { x: two, y, id: 1 }] })
		await fingers('touchStart', x)
		await touchPage.waitForTimeout(60)
		await fingers('touchStart', x, x + 60)
		await fingers('touchMove', x + 50, x + 60)
		await touchPage.waitForTimeout(700)
		await expect(loupe).toHaveCount(0)
		await touch('touchEnd')

		// Playing, a hold holds playback as a drag does and lets it go on
		await touchPage.getByRole('button', { name: 'Play', exact: true }).tap()
		await expect.poll(paused).toBe(false)
		await touch('touchStart', x)
		await expect(loupe).toBeVisible()
		expect(await paused()).toBe(true)
		await touch('touchEnd')
		await expect.poll(paused).toBe(false)
		await phone.close()
	})
})

test.describe('Keyboard shortcuts', () => {
	test.describe.configure({ mode: 'default' })
	let browser
	let context
	let page
	let folder
	let projectId
	let longId
	let clipId
	let stillId
	/** An Asset's two Versions, the newest first, for Compare */
	let pair

	test.beforeAll(async ({ playwright }) => {
		await testUser(playwright)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		folder = 'deliver-e2e-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${folder}`
		expect((await api.fetch(dav, { method: 'MKCOL' })).status()).toBe(201)
		expect((await api.fetch(`${dav}/a-long.webm`, { method: 'PUT', data: readFileSync(LONG) })).status()).toBe(201)
		for (const name of ['b-clip.webm', 'd-pair.webm', 'd-pair_v2.webm']) {
			expect((await api.fetch(`${dav}/${name}`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		}
		const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
		expect((await api.fetch(`${dav}/c-board.png`, { method: 'PUT', data: pixel })).status()).toBe(201)
		const created = await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav), autoIntake: true } })
		projectId = (await created.json()).ocs.data.id
		const assets = (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json()).ocs.data.assets
		longId = assets.find((asset) => asset.name === 'a-long').versions[0].id
		clipId = assets.find((asset) => asset.name === 'b-clip').versions[0].id
		stillId = assets.find((asset) => asset.name === 'c-board').versions[0].id
		pair = assets.find((asset) => asset.name.startsWith('d-pair')).versions.map((version) => version.id)
		expect(pair).toHaveLength(2)
		for (const [id, inFrame, body] of [[longId, 25, 'first look'], [longId, 250, 'second look'], [stillId, 0, 'on the board']]) {
			await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${id}/comments?format=json`, { data: { inFrame, body } })
		}
		await api.dispose()
		browser = await chromium.connectOverCDP(CDP)
		context = await browser.newContext({ baseURL: BROWSER_URL })
		page = await context.newPage()
		await login(page)
	})

	test.afterAll(async ({ playwright }) => {
		await context?.close()
		await browser?.close()
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)
		await api.fetch(`/remote.php/dav/files/${USER}/${folder}`, { method: 'DELETE' })
		await api.dispose()
	})

	/**
	 * @return {Promise<object>} the Review view of the long clip, loaded, with the focus on the page
	 */
	async function openLong() {
		await page.goto(`/apps/deliver/versions/${longId}`)
		const video = page.locator('video.deliver-player__video')
		await expect(video).toHaveJSProperty('readyState', 4)
		await page.locator('.deliver-review__title').click()
		return video
	}

	test('? shows the shortcuts of the view, and ?, Escape or the button close and open them; the player hears no key meanwhile', async () => {
		const video = await openLong()
		const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
		await page.keyboard.press('?')
		await expect(dialog).toBeVisible()
		await expect(dialog).toContainText('Comments and Drawings')
		await expect(dialog).toContainText('Previous or next Asset')
		await expect(dialog).toContainText('10 Frames back or forward; on audio 10 seconds')
		await expect(dialog.locator('.deliver-shortcuts__row').filter({ hasText: 'The whole Waveform' }).locator('kbd')).toHaveText(['0', 'T'])
		await expect(dialog).not.toContainText('Hear side A or side B')
		// The arrows and the player's letters belong to the dialog while it is open
		await page.keyboard.press('ArrowRight')
		await page.keyboard.press('l')
		await page.waitForTimeout(300)
		await expect(dialog).toBeVisible()
		expect(await video.evaluate((element) => element.paused)).toBe(true)
		expect(await video.evaluate((element) => Math.floor(element.currentTime * 25 + 0.001))).toBe(0)
		await page.keyboard.press('?')
		await expect(dialog).toHaveCount(0)

		await page.getByRole('button', { name: 'Keyboard shortcuts (?)' }).click()
		await expect(dialog).toBeVisible()
		await page.keyboard.press('Escape')
		await expect(dialog).toHaveCount(0)

		// The Project shows only what applies there, and / puts the cursor into its search
		await page.goto(`/apps/deliver/projects/${projectId}`)
		await expect(page.getByText('a-long').first()).toBeVisible()
		await page.keyboard.press('?')
		await expect(dialog).toContainText('Navigation')
		await expect(dialog).not.toContainText('Playback')
		await page.keyboard.press('?')
		await expect(dialog).toHaveCount(0)
		// Behind another dialog ? opens nothing
		await page.getByRole('button', { name: 'Project settings' }).click()
		await expect(page.getByRole('dialog').first()).toBeVisible()
		await page.keyboard.press('?')
		await page.waitForTimeout(300)
		await expect(dialog).toHaveCount(0)
		await page.keyboard.press('Escape')
		await expect(page.getByRole('dialog')).toHaveCount(0)
		// The dialog gives the focus back to its button
		await expect(page.getByRole('button', { name: 'Project settings' })).toBeFocused()
		await page.keyboard.press('/')
		await expect(page.getByRole('searchbox', { name: 'Find an Asset' })).toBeFocused()
		// Typed there, / is a character
		await page.keyboard.type('a/')
		await expect(page.getByRole('searchbox', { name: 'Find an Asset' })).toHaveValue('a/')
	})

	test('a field entered right after a dialog closed keeps the focus, however late the dialog gives its own back', async () => {
		await page.goto(`/apps/deliver/projects/${projectId}`)
		await expect(page.getByText('a-long').first()).toBeVisible()
		await page.getByRole('button', { name: 'Project settings' }).click()
		// The dialog has the focus once it has faded in
		await expect.poll(() => page.evaluate(() => document.activeElement.closest('[role="dialog"]') !== null)).toBe(true)
		// A busy page runs its timers after the keys: these wait until told
		await page.evaluate(() => {
			const { setTimeout } = window
			const waiting = []
			window.setTimeout = (run, delay, ...rest) => delay ? setTimeout(run, delay, ...rest) : waiting.push(() => run(...rest))
			window.deliverRunTimers = () => {
				window.setTimeout = setTimeout
				waiting.forEach((run) => run())
				return waiting.length
			}
		})
		await page.keyboard.press('Escape')
		await expect(page.getByRole('dialog')).toHaveCount(0)
		await page.keyboard.press('/')
		const search = page.getByRole('searchbox', { name: 'Find an Asset' })
		await expect(search).toBeFocused()
		await page.keyboard.type('a')
		expect(await page.evaluate(() => window.deliverRunTimers())).toBeGreaterThan(0)
		await page.keyboard.type('/')
		await expect(search).toHaveValue('a/')
		await expect(search).toBeFocused()
	})

	test('a drag along the bar goes on at the speed it played at, 4× too, and after J forwards at 1×', async () => {
		const video = await openLong()
		// The rate, 0 while it stands
		const rate = () => video.evaluate((element) => element.paused ? 0 : element.playbackRate)
		const bar = await page.locator('.deliver-player__timeline').boundingBox()
		const y = bar.y + bar.height / 2
		const drag = async () => {
			await page.mouse.move(bar.x + bar.width * 0.2, y)
			await page.mouse.down()
			await page.mouse.move(bar.x + bar.width * 0.05, y, { steps: 5 })
			await expect.poll(rate).toBe(0)
			await page.mouse.up()
		}
		await page.keyboard.press('l')
		await page.keyboard.press('l')
		await page.keyboard.press('l')
		await expect.poll(rate).toBe(4)
		await drag()
		await expect.poll(rate).toBe(4)
		await page.keyboard.press('j')
		await expect.poll(rate).toBe(0)
		await drag()
		await expect.poll(rate).toBe(1)
		await page.keyboard.press('k')
	})

	test('Home, End, M, ↑, ↓, R and F act on the player', async () => {
		const video = await openLong()
		const frame = () => video.evaluate((element) => Math.floor(element.currentTime * 25 + 0.001))
		await page.keyboard.press('End')
		await expect.poll(frame).toBe(749)
		await page.keyboard.press('Home')
		await expect.poll(frame).toBe(0)

		await page.keyboard.press('m')
		await expect(video).toHaveJSProperty('muted', true)
		await expect(page.locator('.deliver-player__flash')).toHaveText('Muted')
		await page.keyboard.press('m')
		await expect(video).toHaveJSProperty('muted', false)
		await page.keyboard.press('ArrowDown')
		await page.keyboard.press('ArrowDown')
		await expect.poll(() => video.evaluate((element) => element.volume)).toBeCloseTo(0.8, 5)
		await expect(page.locator('.deliver-player__flash')).toHaveText('Volume 80 %')
		await page.keyboard.press('ArrowUp')
		await page.keyboard.press('ArrowUp')
		await expect.poll(() => video.evaluate((element) => element.volume)).toBe(1)

		const loop = page.getByRole('button', { name: 'Loop', exact: true })
		await page.keyboard.press('r')
		await expect(loop).toHaveAttribute('aria-pressed', 'true')
		await page.keyboard.press('r')
		await expect(loop).toHaveAttribute('aria-pressed', 'false')

		await page.keyboard.press('f')
		await expect(page.locator('.deliver-player--fullscreen')).toBeVisible()
		await page.keyboard.press('f')
		await expect(page.locator('.deliver-player--fullscreen')).toHaveCount(0)
	})

	/** Whether the browser itself shows an element fullscreen */
	const fullscreen = () => page.evaluate(() => document.fullscreenElement !== null)

	test('in fullscreen every menu of the player opens over the picture, in the Review view and in Compare, at a desktop\'s and a narrow window\'s width', async () => {
		const versionCall = /\/api\/v1\/versions\/\d+(\?|$)/
		// Captions, a Proxy beside the original and a Poster Frame to reset bring their menus too
		await page.route(versionCall, async (route) => {
			const response = await route.fetch()
			const body = await response.json()
			for (const version of body.ocs.data.versions) {
				version.captions = [{ language: 'de', url: version.url }]
				version.derived.proxy = { state: 'ready', url: version.url }
				version.resolution = null
				version.poster = true
			}
			await route.fulfill({ response, json: body })
		})
		const item = page.getByRole('menuitemradio')
		/** Opens the menu and picks from it, which a click can only where nothing covers it */
		const pick = async (menu, choice) => {
			await page.getByRole('button', { name: menu, exact: true }).click()
			await item.filter({ hasText: choice }).click()
			await expect(item).toHaveCount(0)
		}
		try {
			await openLong()
			const time = page.locator('.deliver-player__timecode')
			// Opened once outside fullscreen, a menu opens inside it all the same
			await pick('Guides', '9:16')
			await page.keyboard.press('f')
			await expect.poll(fullscreen).toBe(true)
			await pick('Guides', '1:1')
			await expect(page.locator('.deliver-guides__frame')).toHaveCount(1)
			await pick('Time display', 'Frames')
			await expect(time).toHaveText('0')
			await pick('Captions', 'German')
			await pick('Original', 'Proxy')
			await expect(page.getByRole('button', { name: 'Proxy', exact: true })).toBeVisible()
			await page.getByRole('button', { name: 'Poster Frame', exact: true }).click()
			await page.getByRole('menuitem', { name: 'Make the Frame the Poster Frame' }).click({ trial: true })
			await page.keyboard.press('Escape')
			await page.getByRole('button', { name: 'Leave fullscreen' }).click()
			await expect.poll(fullscreen).toBe(false)
			await pick('Guides', 'No guide')

			await page.goto(`/apps/deliver/compare/${pair[1]}/${pair[0]}`)
			await expect(page.locator('.deliver-compare video').first()).toHaveJSProperty('readyState', 4)
			await page.locator('.deliver-layout__bar h2').click()
			await page.keyboard.press('f')
			await expect.poll(fullscreen).toBe(true)
			await pick('Guides', '1:1')
			await expect(page.locator('.deliver-guides__frame')).toHaveCount(2)
			await page.keyboard.press('f')
			await expect.poll(fullscreen).toBe(false)
			await page.setViewportSize({ width: 900, height: 720 })
			await page.keyboard.press('f')
			await expect.poll(fullscreen).toBe(true)
			await pick('Playback settings', 'No guide')
			await expect(page.locator('.deliver-guides__frame')).toHaveCount(0)
			await page.keyboard.press('f')
			await expect.poll(fullscreen).toBe(false)
		} finally {
			// Fullscreen keeps the window's size
			await page.evaluate(() => document.fullscreenElement && document.exitFullscreen())
			await page.setViewportSize({ width: 1280, height: 720 })
			await page.unroute(versionCall)
		}
	})

	test('?, Shift+R and / leave fullscreen for the dialog and the fields they open, on a video, a still and in Compare', async () => {
		const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
		const player = page.locator('.deliver-player--fullscreen, .deliver-still--filling, .deliver-compare--fullscreen')
		const help = async () => {
			await page.keyboard.press('?')
			await expect(dialog).toBeVisible()
			await expect.poll(fullscreen).toBe(false)
			await expect(player).toHaveCount(0)
			await page.keyboard.press('?')
			await expect(dialog).toHaveCount(0)
		}
		for (const id of [longId, stillId]) {
			await page.goto(`/apps/deliver/versions/${id}`)
			await expect(page.locator('.deliver-comment').first()).toBeVisible()
			await page.locator('.deliver-review__title').click()
			await page.keyboard.press('Shift+ArrowDown')
			await expect(page.locator('.deliver-comment--selected')).toHaveCount(1)
			// The browser's own fullscreen, and the player filling the window where the browser has none
			for (const own of [true, false]) {
				const enter = async () => {
					await page.locator('.deliver-review__title').click()
					await page.evaluate((enabled) => Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: enabled }), own)
					await page.keyboard.press('f')
					await expect(page.getByRole('button', { name: 'Leave fullscreen' })).toBeVisible()
					expect(await fullscreen()).toBe(own)
				}
				await enter()
				await help()
				await enter()
				await page.keyboard.press('Shift+R')
				await expect(page.locator('.deliver-comment__reply-form textarea')).toBeFocused()
				await expect(page.getByRole('button', { name: 'Fullscreen', exact: true })).toBeVisible()
				expect(await fullscreen()).toBe(false)
				await page.keyboard.press('Escape')
				await enter()
				await page.keyboard.press('/')
				await expect(page.locator('.deliver-comments__search')).toBeFocused()
				await expect(page.getByRole('button', { name: 'Fullscreen', exact: true })).toBeVisible()
				expect(await fullscreen()).toBe(false)
			}
		}

		await page.goto(`/apps/deliver/compare/${pair[1]}/${pair[0]}`)
		await expect(page.locator('.deliver-compare video').first()).toHaveJSProperty('readyState', 4)
		await page.locator('.deliver-layout__bar h2').click()
		await page.keyboard.press('f')
		await expect.poll(fullscreen).toBe(true)
		await help()
	})

	test('P draws, Ctrl+Z and Shift+Ctrl+Z take back and bring back a stroke', async () => {
		await openLong()
		await page.keyboard.press('p')
		const bar = page.locator('.deliver-drawbar')
		await expect(bar).toBeVisible()
		const undo = bar.getByRole('button', { name: 'Undo' })
		await expect(undo).toBeDisabled()
		const box = await page.locator('.deliver-player__video').boundingBox()
		await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5)
		await page.mouse.down()
		await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.6, { steps: 8 })
		await page.mouse.up()
		await expect(undo).toBeEnabled()
		await page.keyboard.press('Control+z')
		await expect(undo).toBeDisabled()
		await page.keyboard.press('Control+Shift+z')
		await expect(undo).toBeEnabled()
		// The toolbar's Undo can be taken back too
		await undo.click()
		await expect(undo).toBeDisabled()
		await page.keyboard.press('Control+Shift+z')
		await expect(undo).toBeEnabled()
		// Esc ends drawing as Done does, the strokes kept for the Comment
		await page.keyboard.press('Escape')
		await expect(bar).toHaveCount(0)
		await page.keyboard.press('p')
		await expect(bar).toBeVisible()
		await expect(undo).toBeEnabled()
		await page.keyboard.press('p')
		await expect(bar).toHaveCount(0)
	})

	test('on a Review Link P draws only once the Reviewer gave a name, as C comments', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const link = (await (await api.post(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}/links?format=json`)).json()).ocs.data
		await api.dispose()
		const visitor = await browser.newContext({ baseURL: BROWSER_URL })
		const reviewer = await visitor.newPage()
		await reviewer.goto(`/apps/deliver/s/${link.token}/versions/${longId}`)
		await expect(reviewer.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
		await expect(reviewer.locator('.deliver-comments__gate')).toBeVisible()
		await reviewer.locator('.deliver-layout__title').click()
		const bar = reviewer.locator('.deliver-drawbar')
		await reviewer.keyboard.press('p')
		await reviewer.waitForTimeout(300)
		await expect(bar).toHaveCount(0)
		// Shift+R answers nothing either
		await reviewer.keyboard.press('Shift+ArrowDown')
		await reviewer.keyboard.press('Shift+R')
		await reviewer.waitForTimeout(300)
		await expect(reviewer.locator('.deliver-comment__reply-form')).toHaveCount(0)

		await reviewer.locator('#deliver-reviewer-name').fill('Mara')
		await reviewer.getByRole('button', { name: 'Start reviewing' }).click()
		await expect(reviewer.locator('.deliver-comments__gate')).toHaveCount(0)
		await reviewer.locator('.deliver-layout__title').click()
		await reviewer.keyboard.press('p')
		await expect(bar).toBeVisible()
		await reviewer.keyboard.press('Escape')
		await expect(bar).toHaveCount(0)
		await visitor.close()
	})

	/**
	 * Waits until the page has dealt with every answer it had until now: one more round to the server comes after them
	 *
	 * @param {import('@playwright/test').Page} view - the page
	 */
	const caughtUp = (view) => view.evaluate(() => fetch('/status.php', { cache: 'no-store' }).then((response) => response.text()))

	/**
	 * Holds the server's first answer to a question back, and lets later ones through
	 *
	 * @param {import('@playwright/test').Page} view - the page that asks
	 * @param {RegExp} question - the address asked
	 * @param {string} method - how it is asked
	 * @return {Promise<{asked: () => Promise<void>, answer: () => Promise<void>}>} what waits until it is asked, and what gives the answer and waits until the view has had it
	 */
	async function holdFirst(view, question, method = 'GET') {
		let ask
		let give
		const asked = new Promise((resolve) => {
			ask = resolve
		})
		const given = new Promise((resolve) => {
			give = resolve
		})
		let held = false
		await view.route(question, async (route) => {
			if (held || route.request().method() !== method) {
				return route.continue()
			}
			held = true
			ask()
			const response = await route.fetch()
			await given
			await route.fulfill({ response })
		})
		return {
			asked: () => asked,
			answer: async () => {
				const answered = view.waitForResponse((response) => question.test(response.url()) && response.request().method() === method)
				give()
				await (await answered).finished()
				await caughtUp(view)
				await view.unroute(question)
			},
		}
	}

	/**
	 * A Reviewer's page on a new Review Link of the Project
	 *
	 * @param {import('playwright-core').PlaywrightWorkerArgs['playwright']} playwright - for a request of its own
	 * @return {Promise<{visitor: object, reviewer: import('@playwright/test').Page, token: string}>} the page, the link's token and the context to close at the end
	 */
	async function onLink(playwright) {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const { token } = (await (await api.post(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}/links?format=json`)).json()).ocs.data
		await api.dispose()
		const visitor = await browser.newContext({ baseURL: BROWSER_URL })
		return { visitor, reviewer: await visitor.newPage(), token }
	}

	/**
	 * @param {import('@playwright/test').Page} view - the Review view or a Review Link
	 * @param {string} name - the clip that has to be open and playable there
	 */
	async function loaded(view, name) {
		await expect(view.locator('.deliver-layout__title')).toContainText(name)
		await expect(view.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
	}

	/**
	 * Back to the long clip from the overview of a Review Link
	 *
	 * @param {import('@playwright/test').Page} reviewer - the page on the link
	 */
	async function overOverview(reviewer) {
		await reviewer.getByRole('button', { name: 'All Assets' }).click()
		await reviewer.locator('.deliver-landing__name', { hasText: 'a-long' }).click()
	}

	/**
	 * From the long clip to the other, away before the server has answered about that, and back
	 *
	 * @param {import('@playwright/test').Page} view - the view, the long clip open
	 * @param {RegExp} question - what the view asks about the other clip
	 * @param {() => Promise<void>} back - opens the long clip again
	 */
	async function stepAwayAndBack(view, question, back) {
		await loaded(view, 'a-long')
		await expect(view.locator('.deliver-comment')).toHaveCount(2)
		await view.locator('.deliver-layout__title').click()
		const held = await holdFirst(view, question)
		await view.keyboard.press(']')
		await held.asked()
		await back()
		await loaded(view, 'a-long')
		await expect(view.locator('.deliver-comment')).toHaveCount(2)
		await held.answer()
		await loaded(view, 'a-long')
		await expect(view.locator('.deliver-comment')).toHaveCount(2)
	}

	test('the answer about an Asset left again before it came changes nothing on the Asset open now', async () => {
		await openLong()
		await stepAwayAndBack(page, new RegExp(`/api/v1/versions/${clipId}(\\?|$)`), () => page.goBack())
	})

	test('on a Review Link the answer about an Asset left again before it came changes nothing on the Asset open now', async ({ playwright }) => {
		const { visitor, reviewer, token } = await onLink(playwright)
		try {
			await reviewer.goto(`/apps/deliver/s/${token}/versions/${longId}`)
			await stepAwayAndBack(reviewer, new RegExp(`/api/context\\?versionId=${clipId}$`), () => overOverview(reviewer))
		} finally {
			await visitor.close()
		}
	})

	test('the first answer about an Asset opened, left and opened again does not take away a Reply half written', async () => {
		await openLong()
		await page.keyboard.press(']')
		await loaded(page, 'b-clip')
		const held = await holdFirst(page, new RegExp(`/api/v1/versions/${longId}(\\?|$)`))
		await page.keyboard.press('[')
		await held.asked()
		await page.goBack()
		await expect(page).toHaveURL(new RegExp(`/versions/${clipId}$`))
		await page.goForward()
		await loaded(page, 'a-long')
		await page.locator('.deliver-comment').first().getByRole('button', { name: 'Reply', exact: true }).click()
		const reply = page.locator('.deliver-comment__reply-form textarea')
		await reply.fill('half written')
		await held.answer()
		await expect(reply).toHaveValue('half written')
	})

	test('on a Review Link the first answer about an Asset opened, left and opened again leaves the Comment selected', async ({ playwright }) => {
		const { visitor, reviewer, token } = await onLink(playwright)
		try {
			await reviewer.goto(`/apps/deliver/s/${token}/versions/${clipId}`)
			await loaded(reviewer, 'b-clip')
			await reviewer.locator('.deliver-layout__title').click()
			const held = await holdFirst(reviewer, new RegExp(`/api/context\\?versionId=${longId}$`))
			await reviewer.keyboard.press('[')
			await held.asked()
			await overOverview(reviewer)
			await loaded(reviewer, 'a-long')
			await expect(reviewer.locator('.deliver-comment')).toHaveCount(2)
			await reviewer.locator('.deliver-layout__title').click()
			await reviewer.keyboard.press('Shift+ArrowDown')
			await expect(reviewer.locator('.deliver-comment--selected')).toHaveCount(1)
			await held.answer()
			await expect(reviewer.locator('.deliver-comment--selected')).toHaveCount(1)
		} finally {
			await visitor.close()
		}
	})

	/**
	 * Takes back a Comment a test wrote
	 *
	 * @param {import('playwright-core').PlaywrightWorkerArgs['playwright']} playwright - for a request of its own
	 * @param {import('@playwright/test').Request} sent - what posted it
	 */
	async function takeBack(playwright, sent) {
		const { id } = (await (await sent.response()).json()).ocs.data
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		expect((await api.delete(`/ocs/v2.php/apps/deliver/api/v1/comments/${id}?format=json`)).ok()).toBe(true)
		await api.dispose()
	}
	/** @return {Promise<import('@playwright/test').Request>} the next Comment sent, whichever Version it goes to */
	const nextSent = () => page.waitForRequest((request) => request.method() === 'POST' && /\/versions\/\d+\/comments/.test(request.url()))
	const card = (view, name) => view.locator('.deliver-card', { hasText: name }).locator('.deliver-card__link')

	test('a Comment written after leaving another Asset through the Project before it had loaded goes to the Asset open now', async ({ playwright }) => {
		await page.goto(`/apps/deliver/projects/${projectId}`)
		const held = await holdFirst(page, new RegExp(`/api/v1/versions/${clipId}(\\?|$)`))
		await card(page, 'b-clip').dblclick()
		await held.asked()
		await page.goBack()
		await card(page, 'a-long').dblclick()
		await expect(page.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
		await expect(page.locator('.deliver-comment')).toHaveCount(2)
		await held.answer()

		const next = nextSent()
		await page.getByPlaceholder('Leave a Comment…').fill('about the long one')
		await page.keyboard.press('Enter')
		const sent = await next
		await takeBack(playwright, sent)
		expect(sent.url()).toContain(`/versions/${longId}/comments`)
		await expect(page.locator('.deliver-review__title')).toContainText('a-long')
		await expect(page.locator('.deliver-comment')).toHaveCount(3)
	})

	test('a Poster Frame set just before stepping on leaves the Asset on screen with its own Comments until the next one opens', async ({ playwright }) => {
		await openLong()
		await expect(page.locator('.deliver-comment')).toHaveCount(2)
		const poster = await holdFirst(page, new RegExp(`/versions/${longId}/poster`), 'POST')
		try {
			await page.getByRole('button', { name: 'Make the Frame the Poster Frame' }).click()
			await poster.asked()
			const held = await holdFirst(page, new RegExp(`/api/v1/versions/${clipId}(\\?|$)`))
			await page.locator('.deliver-review__title').click()
			await page.keyboard.press(']')
			await held.asked()
			// Whatever asks about the other clip once more gets its answer first
			const again = []
			const note = (request) => new RegExp(`/api/v1/versions/${clipId}(\\?|$)`).test(request.url()) && again.push(request)
			page.on('request', note)
			await poster.answer()
			page.off('request', note)
			await Promise.all(again.map(async (request) => (await request.response()).finished()))
			await caughtUp(page)
			await expect(page.locator('.deliver-review__title')).toContainText('a-long')
			await expect(page.locator('.deliver-comment')).toHaveCount(2)
			await held.answer()
			await loaded(page, 'b-clip')
			await expect(page.locator('.deliver-comment')).toHaveCount(0)
		} finally {
			const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/versions/${longId}/poster?format=json`)
			await api.dispose()
		}
	})

	test('on a Review Link All Assets leads back to the overview after an Asset failed to load', async ({ playwright }) => {
		const { visitor, reviewer, token } = await onLink(playwright)
		try {
			await reviewer.goto(`/apps/deliver/s/${token}/versions/${longId}`)
			await loaded(reviewer, 'a-long')
			await reviewer.locator('.deliver-layout__title').click()
			const question = new RegExp(`/api/context\\?versionId=${clipId}$`)
			await reviewer.route(question, (route) => route.fulfill({ status: 500, json: {} }))
			await reviewer.keyboard.press(']')
			await expect(reviewer.locator('.deliver-layout__notice.notecard--error')).toBeVisible()
			await reviewer.getByRole('button', { name: 'All Assets' }).click()
			await reviewer.unroute(question)
			await reviewer.locator('.deliver-landing__name', { hasText: 'b-clip' }).click()
			await loaded(reviewer, 'b-clip')
			await expect(reviewer.locator('.notecard--error')).toHaveCount(0)
		} finally {
			await visitor.close()
		}
	})

	/**
	 * Leaves the other clip while the server still owes an answer about it, and expects no more questions about it
	 *
	 * @param {import('@playwright/test').Page} view - the view it opens from, with a clock of the test's own
	 * @param {RegExp} question - what the server still owes as it is left
	 * @param {() => Promise<void>} open - opens the other clip
	 * @param {() => Promise<void>} back - leaves it, for a page without a player
	 */
	async function leaveForGood(view, question, open, back) {
		const held = await holdFirst(view, question)
		await open()
		await held.asked()
		await back()
		const asked = []
		view.on('request', (request) => {
			if (request.url().includes(`/versions/${clipId}/`)) {
				asked.push(request.url())
			}
		})
		await held.answer()
		// Past the next time it would ask for changes
		await view.clock.runFor(6000)
		await caughtUp(view)
		expect(asked).toEqual([])
	}

	for (const [owed, member, link] of [
		['the Asset', () => `/api/v1/versions/${clipId}(\\?|$)`, () => `/api/context\\?versionId=${clipId}$`],
		['its Comments', () => `/versions/${clipId}/comments`, () => `/versions/${clipId}/comments`],
	]) {
		test(`an Asset left for the Project with the answer about ${owed} still to come is asked about no more, and its Comments stay Unseen`, async () => {
			const view = await context.newPage()
			try {
				await view.clock.install()
				await view.goto(`/apps/deliver/projects/${projectId}`)
				await leaveForGood(view, new RegExp(member()), () => card(view, 'b-clip').dblclick(), async () => {
					await view.goBack()
					await expect(card(view, 'b-clip')).toBeVisible()
				})
			} finally {
				await view.close()
			}
		})

		test(`an Asset left for the overview of a Review Link with the answer about ${owed} still to come is asked about no more`, async ({ playwright }) => {
			const { visitor, reviewer, token } = await onLink(playwright)
			try {
				await reviewer.clock.install()
				await reviewer.goto(`/apps/deliver/s/${token}/versions/${longId}`)
				await loaded(reviewer, 'a-long')
				await reviewer.locator('.deliver-layout__title').click()
				await leaveForGood(reviewer, new RegExp(link()), () => reviewer.keyboard.press(']'), async () => {
					await reviewer.getByRole('button', { name: 'All Assets' }).click()
					await expect(reviewer.locator('.deliver-landing__name', { hasText: 'a-long' })).toBeVisible()
				})
			} finally {
				await visitor.close()
			}
		})
	}

	test('another Version of the Asset, on screen before the server has answered, takes the Comment written then', async ({ playwright }) => {
		const [newest, older] = pair
		await page.goto(`/apps/deliver/versions/${older}`)
		await expect(page.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
		const held = await holdFirst(page, new RegExp(`/api/v1/versions/${newest}(\\?|$)`))
		await page.locator('.deliver-version-picker button').first().click()
		await page.getByRole('menuitemradio', { name: 'Version 2' }).click()
		await held.asked()
		// Only the newest Version takes Comments
		const field = page.getByPlaceholder('Leave a Comment…')
		await expect(field).toBeVisible()
		const next = nextSent()
		await field.fill('about the newest')
		await page.keyboard.press('Enter')
		const sent = await next
		await takeBack(playwright, sent)
		expect(sent.url()).toContain(`/versions/${newest}/comments`)
		await held.answer()
	})

	test('a Comment still being sent as another Asset opens neither shows there nor takes away what is being written there', async ({ playwright }) => {
		await openLong()
		await expect(page.locator('.deliver-comment')).toHaveCount(2)
		const field = page.getByPlaceholder('Leave a Comment…')
		const held = await holdFirst(page, new RegExp(`/versions/${longId}/comments`), 'POST')
		const next = nextSent()
		await field.fill('about the long one')
		await page.keyboard.press('Enter')
		await held.asked()
		await page.locator('.deliver-review__title').click()
		await page.keyboard.press(']')
		await expect(page.locator('.deliver-review__title')).toContainText('b-clip')
		await expect(page.getByText('No Comments yet.')).toBeVisible()
		await field.fill('half written')
		await held.answer()
		await expect(field).toHaveValue('half written')
		await expect(page.locator('.deliver-comment')).toHaveCount(0)
		await takeBack(playwright, await next)
	})

	test('the answer about a Version left again in Compare before it came keeps the Comments of the pair open now', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const put = async (name) => expect((await api.fetch(`/remote.php/dav/files/${USER}/${folder}/${name}`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		const stack = async () => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json())
			.ocs.data.assets.find((asset) => asset.name.startsWith('e-stack'))?.versions.map((version) => version.id) ?? []
		try {
			await put('e-stack.webm')
			await put('e-stack_v2.webm')
			await expect.poll(async () => (await stack()).length).toBe(2)
			// Only the newest Version takes Comments
			expect((await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${(await stack())[0]}/comments?format=json`, { data: { inFrame: 25, body: 'on the second' } })).ok()).toBe(true)
			await put('e-stack_v3.webm')
			await expect.poll(async () => (await stack()).length).toBe(3)
			const [third, second, first] = await stack()

			await page.goto(`/apps/deliver/compare/${second}/${first}`)
			const list = page.locator('.deliver-compare-view__list')
			await expect(list).toContainText('on the second')
			// The last answer Compare waits for, so what it shows with it is there at once
			const held = await holdFirst(page, new RegExp(`/api/v1/versions/${third}/comments(\\?|$)`))
			const pick = async (to) => {
				await page.locator('.deliver-version-picker button').first().click()
				await page.getByRole('menuitemradio', { name: `Version ${to}` }).click()
			}
			await pick(3)
			await held.asked()
			// The list shows the pair's Comments from before until they are there anew
			const anew = [second, first].map((id) => page.waitForResponse((response) => response.url().includes(`/versions/${id}/comments`)))
			await pick(2)
			await expect(page).toHaveURL(new RegExp(`/compare/${second}/${first}$`))
			await Promise.all(anew.map(async (response) => (await response).finished()))
			await caughtUp(page)
			await expect(list).toContainText('on the second')
			await held.answer()
			await expect(page.getByRole('heading', { name: 'Comments on V2' })).toBeVisible()
			await expect(list).toContainText('on the second')
		} finally {
			await api.dispose()
		}
	})

	test('Shift+↓ and Shift+↑ walk the Comment list, Shift+R replies, [ and ] step through the Assets', async () => {
		const video = await openLong()
		const frame = () => video.evaluate((element) => Math.floor(element.currentTime * 25 + 0.001))
		const selected = page.locator('.deliver-comment--selected')
		await page.keyboard.press('Shift+ArrowDown')
		await expect(selected).toContainText('first look')
		await expect.poll(frame).toBe(25)
		await page.keyboard.press('Shift+ArrowDown')
		await expect(selected).toContainText('second look')
		await expect.poll(frame).toBe(250)
		await page.keyboard.press('Shift+ArrowUp')
		await expect(selected).toContainText('first look')
		await expect.poll(frame).toBe(25)

		await page.keyboard.press('Shift+R')
		await expect(page.locator('.deliver-comment__reply-form')).toBeVisible()
		await page.locator('.deliver-review__title').click()

		// ] and [, also as AltGr+9 and AltGr+8 type them on a German keyboard, and Alt with Page Up or Down
		const title = page.locator('.deliver-review__title')
		await page.keyboard.press(']')
		await expect(title).toContainText('b-clip')
		await expect(page).toHaveURL(new RegExp(`/versions/${clipId}$`))
		await page.keyboard.press('Control+Alt+[')
		await expect(title).toContainText('a-long')
		await page.keyboard.press('Alt+PageDown')
		await expect(title).toContainText('b-clip')
		await page.keyboard.press('Alt+PageUp')
		await expect(title).toContainText('a-long')

		// / opens the Comment search
		await page.keyboard.press('/')
		await expect(page.locator('.deliver-comments__search')).toBeFocused()
	})
})

test.describe('Uploads whose name is taken', () => {
	test.describe.configure({ mode: 'default' })
	let api
	let dav
	let projectId
	let browser
	let context
	let page

	test.beforeAll(async ({ playwright }) => {
		await testUser(playwright)
	})

	// A Folder Project with one mix in it, open in the Project view
	test.beforeEach(async ({ playwright }) => {
		api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		dav = `/remote.php/dav/files/${USER}/deliver-e2e-${randomBytes(4).toString('hex')}`
		expect((await api.fetch(dav, { method: 'MKCOL' })).status()).toBe(201)
		const created = await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav), autoIntake: true } })
		projectId = (await created.json()).ocs.data.id
		expect((await api.fetch(`${dav}/mix.wav`, { method: 'PUT', data: readFileSync(MIX) })).status()).toBe(201)
		browser = await chromium.connectOverCDP(CDP)
		context = await browser.newContext({ baseURL: BROWSER_URL })
		page = await context.newPage()
		await login(page)
		await page.goto(`/apps/deliver/projects/${projectId}`)
	})

	test.afterEach(async () => {
		await context?.close()
		await browser?.close()
		await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)
		await api.fetch(dav, { method: 'DELETE' })
		await api.dispose()
	})

	const assets = async () => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json()).ocs.data.assets
	const versions = async () => (await assets()).map((asset) => asset.versions.map((version) => [version.name, version.number, version.autoStacked]))
	// Another file than the one there, which must stay as it is
	const other = Buffer.concat([readFileSync(MIX), Buffer.alloc(2)])

	test('a new Version gets its number in its name, wherever it is uploaded, and replaces nothing', async () => {
		// Another upload, interrupted, that was on its way to the name this one takes
		const interrupted = await page.evaluate((target) => {
			const record = { name: 'elsewhere.wav', size: 1, lastModified: 1, type: 'audio/wav', target, projectId: null, assetId: 1, folder: '/remote.php/dav/uploads/none', loaded: 0, status: 'uploading', seen: Date.now(), left: true }
			localStorage.setItem(`deliver.upload:${target}`, JSON.stringify(record))
			return `deliver.upload:${target}`
		}, `${BROWSER_URL}${dav}/mix_v2.wav`)
		await card(page, 'mix').click({ button: 'right' })
		let chooser = page.waitForEvent('filechooser')
		await page.getByRole('menuitem', { name: 'Upload a new Version' }).click()
		await (await chooser).setFiles({ name: 'mix.wav', mimeType: 'audio/wav', buffer: other })
		// The Member's own choice, so nothing to undo, though Auto Intake goes by the name
		await expect.poll(versions).toEqual([[['mix_v2.wav', 2, false], ['mix.wav', 1, false]]])
		expect((await api.fetch(`${dav}/mix.wav`, { method: 'HEAD' })).headers()['content-length']).toBe(String(readFileSync(MIX).length))
		await page.locator('.deliver-uploads-card__open').click()
		const uploads = page.getByRole('dialog', { name: 'Uploads' })
		await expect(uploads.locator('.deliver-uploads__name', { hasText: 'mix_v2.wav' })).toHaveCount(1)
		expect(await page.evaluate((key) => localStorage.getItem(key), interrupted)).not.toBeNull()
		await page.keyboard.press('Escape')

		// The next number is taken by a file outside the Stack, so the one after it
		expect((await api.fetch(`${dav}/mix_v3.wav`, { method: 'PUT', data: 'not a Version', headers: { 'If-None-Match': '*' } })).status()).toBe(201)
		const stray = (await assets()).find((asset) => asset.versions.some((version) => version.name === 'mix_v3.wav'))
		const strayed = stray.versions.find((version) => version.name === 'mix_v3.wav')
		if (stray.versions.length > 1) {
			expect((await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${strayed.id}/unstack?format=json`)).ok()).toBe(true)
		}
		await page.reload()
		const stack = page.locator('.deliver-card', { hasText: 'V2' })
		await stack.click({ button: 'right' })
		await page.getByRole('menuitem', { name: 'Manage Versions' }).click()
		await expect(page.locator('.deliver-stack')).toBeVisible()
		await page.evaluate((bytes) => {
			const files = new DataTransfer()
			files.items.add(new File([new Uint8Array(bytes)], 'mix_v2.wav', { type: 'audio/wav' }))
			document.querySelector('.deliver-stack').dispatchEvent(new DragEvent('drop', { dataTransfer: files, bubbles: true, cancelable: true }))
		}, [...other])
		await expect.poll(async () => (await versions()).find((names) => names.length === 3)?.[0][0]).toBe('mix_v4.wav')

		// The button in the Review view, where a name that is free stays as it is; with an upload still
		// interrupted it opens the dialog, which uploads the next Version of the Asset there (#265)
		const newest = (await assets()).find((asset) => asset.versions.length === 3).versions[0]
		await page.goto(`/apps/deliver/versions/${newest.id}`)
		await page.getByRole('button', { name: 'New Version' }).click()
		await expect(uploads).toContainText('Drop a file here to upload it as a new Version of')
		chooser = page.waitForEvent('filechooser')
		await uploads.getByRole('button', { name: 'Choose a file' }).click()
		await (await chooser).setFiles({ name: 'master.wav', mimeType: 'audio/wav', buffer: other })
		await expect.poll(async () => (await versions()).find((names) => names.length === 4)?.[0][0]).toBe('master.wav')
	})

	test('an upload is renamed in its row, with the keyboard, and told why a name does not do', async () => {
		await page.getByRole('button', { name: 'Upload', exact: true }).click()
		const uploads = page.getByRole('dialog', { name: 'Uploads' })
		await uploads.locator('input[type=file][multiple]').setInputFiles({ name: 'mix.wav', mimeType: 'audio/wav', buffer: other })
		const field = uploads.getByLabel('New name')
		await expect(field).toHaveValue('mix (2).wav')
		await expect(uploads.locator('.deliver-uploads__status--error')).toHaveText('A file with this name is already in the folder.')
		// It takes the focus from nobody; opened again, the dialog goes there, with the name without its extension selected
		await expect(field).not.toBeFocused()
		await page.keyboard.press('Escape')
		await page.locator('.deliver-uploads-card__open').click()
		await expect(field).toBeFocused()
		await expect(field).toHaveAccessibleName('New name for mix.wav')
		await expect(field).toHaveAccessibleDescription('A file with this name is already in the folder.')
		expect(await field.evaluate((input) => input.value.slice(input.selectionStart, input.selectionEnd))).toBe('mix (2)')

		// Escape leaves the upload refused, and the dialog open
		await page.keyboard.press('Escape')
		await expect(field).toHaveCount(0)
		await expect(uploads.getByRole('button', { name: 'Rename…' })).toBeFocused()
		await page.keyboard.press('Enter')
		await expect(field).toBeFocused()

		const form = uploads.locator('.deliver-upload-rename')
		for (const [name, why] of [['mix.mp3', 'Keep the extension .wav.'], ['a/b.wav', '"/" is not allowed in a filename.'], ['mix.wav', '"mix.wav" is already in the folder.'], [`${'a'.repeat(250)}.wav`, 'This name is too long.']]) {
			await field.fill(name)
			await page.keyboard.press('Enter')
			await expect(form.getByRole('alert')).toHaveText(why)
			await expect(field).toBeFocused()
		}
		// From the button too, the focus comes back to the field
		await field.fill('mix.wav')
		await page.keyboard.press('Tab')
		await expect(form.getByRole('button', { name: 'Rename and upload' })).toBeFocused()
		await page.keyboard.press('Enter')
		await expect(form.getByRole('alert')).toHaveText('"mix.wav" is already in the folder.')
		await expect(field).toBeFocused()

		// Escape while the name is checked leaves the upload refused
		let release
		const held = new Promise((resolve) => {
			release = resolve
		})
		await page.route('**/never.wav', async (route) => {
			await held
			await route.continue()
		})
		await field.fill('never.wav')
		const asked = page.waitForRequest('**/never.wav')
		await page.keyboard.press('Enter')
		await asked
		await page.keyboard.press('Escape')
		const answered = page.waitForResponse('**/never.wav')
		release()
		await answered
		await page.keyboard.press('Enter')
		await expect(field).toBeFocused()

		// A name the server does not take is asked for again
		let refused = 0
		await page.route('**/other%20mix.wav', (route) => route.request().method() === 'PUT' && ++refused === 1 ? route.fulfill({ status: 400 }) : route.continue())
		await field.fill('other mix.wav')
		await page.keyboard.press('Enter')
		await expect(uploads.locator('.deliver-uploads__status--error')).toHaveText('This name is not allowed.')
		await expect(field).toHaveValue('mix (2).wav')
		await field.focus()
		await field.fill('other mix.wav')
		await page.keyboard.press('Enter')
		await expect(uploads.getByText('Open', { exact: true })).toBeVisible()
		await expect(uploads.locator('.deliver-uploads__name')).toHaveText('other mix.wav')
		// Whoever was in the field stays with its upload
		await expect(uploads.locator('.deliver-uploads__item')).toBeFocused()
		expect((await versions()).flat().map(([name]) => name).sort()).toEqual(['mix.wav', 'other mix.wav'])
		expect((await api.fetch(`${dav}/mix.wav`, { method: 'HEAD' })).headers()['content-length']).toBe(String(readFileSync(MIX).length))
	})

	test('an upload dropped on the Project is renamed in the card in the corner', async () => {
		await page.evaluate((bytes) => {
			const files = new DataTransfer()
			files.items.add(new File([new Uint8Array(bytes)], 'mix.wav', { type: 'audio/wav' }))
			document.querySelector('.deliver-project').dispatchEvent(new DragEvent('drop', { dataTransfer: files, bubbles: true, cancelable: true }))
		}, [...other])
		const corner = page.locator('.deliver-uploads-card')
		await expect(corner.getByLabel('New name')).toHaveValue('mix (2).wav')
		// Whoever is typing elsewhere is not interrupted
		await expect(corner.getByLabel('New name')).not.toBeFocused()
		await corner.getByRole('button', { name: 'Rename and upload' }).click()
		await expect.poll(async () => (await versions()).flat().map(([name]) => name).sort()).toEqual(['mix (2).wav', 'mix.wav'])
		await expect(corner.getByLabel('New name')).toHaveCount(0)
	})

	test('an upload is renamed on a phone, by touch, or cancelled', async () => {
		await context.close()
		context = await browser.newContext({ baseURL: BROWSER_URL, ...PHONE })
		page = await context.newPage()
		await login(page)
		await page.goto(`/apps/deliver/projects/${projectId}`)
		await page.getByRole('button', { name: 'Upload', exact: true }).tap()
		const uploads = page.getByRole('dialog', { name: 'Uploads' })
		await uploads.locator('input[type=file][multiple]').setInputFiles([
			{ name: 'mix.wav', mimeType: 'audio/wav', buffer: other },
			{ name: 'mix.wav', mimeType: 'audio/wav', buffer: other },
		])
		const fields = uploads.getByLabel('New name')
		await expect(fields).toHaveCount(2)
		expect(await fields.evaluateAll((inputs) => inputs.map((input) => input.value))).toEqual(['mix (2).wav', 'mix (3).wav'])
		await uploads.getByRole('button', { name: 'Cancel the upload of mix.wav' }).last().tap()
		await expect(fields).toHaveCount(1)
		expect(await uploads.locator('.deliver-uploads').evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0)
		// Taken meanwhile, the suggestion gives way to the next one
		expect((await api.fetch(`${dav}/mix%20(2).wav`, { method: 'PUT', data: readFileSync(MIX) })).status()).toBe(201)
		await uploads.getByRole('button', { name: 'Rename and upload' }).tap()
		await expect(uploads.getByRole('alert')).toHaveText('"mix (2).wav" is already in the folder.')
		await expect(fields).toHaveValue('mix (3).wav')
		await uploads.getByRole('button', { name: 'Rename and upload' }).tap()
		await expect(uploads.getByText('Open', { exact: true })).toBeVisible()
		expect((await versions()).flat().map(([name]) => name).sort()).toEqual(['mix (2).wav', 'mix (3).wav', 'mix.wav'])
	})

	test('an upload whose answer was lost offers no other name, since the file there may be itself', async () => {
		let lost = false
		await page.route('**/lost.wav', async (route) => {
			if (route.request().method() === 'PUT' && !lost) {
				lost = true
				await api.fetch(`${dav}/lost.wav`, { method: 'PUT', data: other })
				await route.abort()
			} else {
				await route.continue()
			}
		})
		await page.getByRole('button', { name: 'Upload', exact: true }).click()
		const uploads = page.getByRole('dialog', { name: 'Uploads' })
		await uploads.locator('input[type=file][multiple]').setInputFiles({ name: 'lost.wav', mimeType: 'audio/wav', buffer: other })
		const said = uploads.locator('.deliver-uploads__status--error')
		for (let tries = 0; tries < 2; tries++) {
			await expect(said).toHaveText('A file with this name is already in the folder.')
			await expect(uploads.getByLabel('New name')).toHaveCount(0)
			await uploads.getByRole('button', { name: 'Try again' }).click()
		}
		await expect(said).toHaveText('A file with this name is already in the folder.')
		expect((await versions()).flat().map(([name]) => name).sort()).toEqual(['lost.wav', 'mix.wav'])
	})

	test('a chunked upload whose last answer was lost is taken only where the file there has its size and its own time (#262)', async () => {
		// Chunks of 5 MiB, the least Deliver sends, so a WAV of 6 MB goes up in two and is joined by a MOVE
		const occ = (...args) => execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', 'config:system:' + args[0], 'files.chunked_upload.max_size', ...args.slice(1)], { stdio: 'pipe' })
		// An instance's own value comes back afterwards; get fails where there is none
		const before = (() => {
			try {
				return JSON.parse(occ('get', '--output=json').toString())
			} catch {
				return null
			}
		})()
		occ('set', '--value', String(5 * 1024 * 1024), '--type', 'integer')
		try {
			const bytes = 6 * 1000 * 1000
			const big = Buffer.alloc(44 + bytes)
			big.write('RIFF', 0)
			big.writeUInt32LE(36 + bytes, 4)
			big.write('WAVEfmt ', 8)
			big.writeUInt32LE(16, 16)
			big.writeUInt16LE(1, 20)
			big.writeUInt16LE(2, 22)
			big.writeUInt32LE(48000, 24)
			big.writeUInt32LE(192000, 28)
			big.writeUInt16LE(4, 32)
			big.writeUInt16LE(16, 34)
			big.write('data', 36)
			big.writeUInt32LE(bytes, 40)
			await page.reload()
			// The first MOVE to each name reaches the server, its answer does not; before it, another file of the same size, with a time of its own, takes the second name
			const lost = new Set()
			await page.route(/\/\.file$/, async (route) => {
				const destination = route.request().headers().destination
				if (route.request().method() === 'MOVE' && !lost.has(destination)) {
					lost.add(destination)
					if (destination.endsWith('/theirs.wav')) {
						expect((await api.fetch(`${dav}/theirs.wav`, { method: 'PUT', data: big, headers: { 'X-OC-Mtime': '1700000000' } })).status()).toBe(201)
					}
					await route.fetch().catch(() => null)
					return route.abort()
				}
				return route.continue()
			})
			await page.getByRole('button', { name: 'Upload', exact: true }).click()
			const uploads = page.getByRole('dialog', { name: 'Uploads' })
			// Exported a week before it goes up; Playwright's files carry no time of their own
			const exported = Date.now() - 7 * 24 * 3600 * 1000
			const pick = (name) => uploads.locator('input[type=file][multiple]').evaluate((element, { name, bytes, lastModified }) => {
				const files = new DataTransfer()
				files.items.add(new File([Uint8Array.from(atob(bytes), (char) => char.charCodeAt(0))], name, { type: 'audio/wav', lastModified }))
				element.files = files.files
				element.dispatchEvent(new Event('change', { bubbles: true }))
			}, { name, bytes: big.toString('base64'), lastModified: exported })
			await pick('ours.wav')
			await expect(uploads.getByText('Open', { exact: true })).toBeVisible({ timeout: 30000 })
			// Files shows the file's own time, not when it was uploaded
			expect((await api.fetch(`${dav}/ours.wav`, { method: 'HEAD' })).headers()['last-modified']).toBe(new Date(Math.floor(exported / 1000) * 1000).toUTCString())
			await pick('theirs.wav')
			await expect(uploads.locator('.deliver-uploads__status--error')).toHaveText('A file with this name is already in the folder.', { timeout: 30000 })
			await expect(uploads.getByRole('button', { name: 'Try again' })).toBeVisible()
			await expect(uploads.getByLabel('New name')).toHaveCount(0)
			// The other file stays as it was
			expect((await api.fetch(`${dav}/theirs.wav`, { method: 'HEAD' })).headers()['last-modified']).toBe(new Date(1700000000 * 1000).toUTCString())
		} finally {
			if (before === null) {
				occ('delete')
			} else {
				occ('set', '--value', String(before), '--type', { number: Number.isInteger(before) ? 'integer' : 'double', boolean: 'boolean' }[typeof before] ?? 'string')
			}
		}
	})

	test('in the Review view the New Version button stands for the card: its bar, its stats, its window and a refused name, on a desktop and on a phone', async () => {
		const id = (await assets())[0].versions[0].id
		for (const [name, device] of [['desk', {}], ['phone', PHONE]]) {
			await context.close()
			context = await browser.newContext({ baseURL: BROWSER_URL, ...device })
			page = await context.newPage()
			await login(page)
			// The mix's name is taken, and Nextcloud holds the numbered one it goes on to, then refuses it
			let release
			const held = new Promise((resolve) => {
				release = resolve
			})
			await page.route(/\/mix_v\d+\.wav$/, async (route) => {
				if (route.request().method() !== 'PUT') {
					return route.continue()
				}
				await held
				return route.fulfill({ status: 400 })
			})
			await page.goto(`/apps/deliver/versions/${id}`)
			const bar = page.locator('.deliver-uploads-button')
			const button = bar.getByRole('button')
			// Idle, a phone has it in its menu only
			await expect(bar).toHaveCount(name === 'phone' ? 0 : 1)
			const file = { name: 'mix.wav', mimeType: 'audio/wav', buffer: other }
			if (name === 'phone') {
				await page.locator('.deliver-layout input[type=file][accept="audio/*"]').setInputFiles(file)
			} else {
				// On a desktop, idle, it picks the next Version at once
				await expect(button).toHaveAttribute('title', 'Upload a new cut and stack it on top')
				const chooser = page.waitForEvent('filechooser')
				await button.click()
				await (await chooser).setFiles(file)
			}
			await expect(bar.getByRole('progressbar')).toBeVisible()
			await expect(button).toHaveAttribute('title', /^1 upload · /)
			release()

			// Refused, it turns red and takes the focus from nobody; no card covers the Comment field (#265)
			await expect(button).toHaveAttribute('title', /^Something failed\. mix_v\d+\.wav\. This name is not allowed\.$/)
			await expect(button).toHaveClass(/button-vue--error/)
			await expect(page.locator('.deliver-uploads-card')).toHaveCount(0)
			expect(await page.locator('#deliver-comment-body').evaluate((field) => {
				const box = field.getBoundingClientRect()
				return field.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
			})).toBe(true)

			// A click or tap opens the window with the stats, at the field that asks for another name; on a phone a sheet from below, with no ✕ up at the top
			await button.click()
			const uploads = page.getByRole('dialog', { name: 'Uploads' })
			const field = uploads.getByLabel('New name')
			await expect(field).toBeFocused()
			await expect(page.locator('.deliver-sheet')).toHaveCount(name === 'phone' ? 1 : 0)
			// Every way out only closes the window, the sheet's gesture and the dialog's ✕, Close and Escape alike: the refused
			// upload stays, renamable, the button red, and the focus goes back to it; the field takes the first Escape itself
			const escape = async () => {
				await page.keyboard.press('Escape')
				await page.keyboard.press('Escape')
			}
			const closes = name === 'phone'
				? [async () => page.touchscreen.tap(195, (await uploads.boundingBox()).y / 2), escape]
				: [() => uploads.getByRole('button', { name: 'Close' }).last().click(), () => uploads.getByRole('button', { name: 'Close' }).first().click(), escape]
			await expect(uploads.getByRole('button', { name: 'Close' })).toHaveCount(name === 'phone' ? 0 : 2)
			for (const close of closes) {
				await close()
				await expect(uploads).toHaveCount(0)
				await expect(button).toHaveClass(/button-vue--error/)
				await expect(button).toBeFocused()
				await button.click()
				await expect(field).toBeFocused()
			}
			await field.fill(`${name} cut.wav`)
			await page.keyboard.press('Enter')
			await expect.poll(async () => (await versions()).flat().map(([each]) => each)).toContain(`${name} cut.wav`)
			if (name === 'phone') {
				// A tap on the strip above the sheet closes it
				const panel = await uploads.boundingBox()
				await page.touchscreen.tap(195, panel.y / 2)
				await expect(uploads).toHaveCount(0)
			}
		}
	})

	test('in the Review view a failed Processing keeps the New Version button red and its window at hand until it is hidden, on a desktop and on a phone', async () => {
		const id = (await assets())[0].versions[0].id
		for (const [name, device] of [['desk', {}], ['phone', PHONE]]) {
			await context.close()
			context = await browser.newContext({ baseURL: BROWSER_URL, ...device })
			page = await context.newPage()
			await login(page)
			// The Waveform of the new Version fails, as the server tells it
			await page.route(/\/api\/v1\/versions\/\d+(\?|$)/, async (route) => {
				if (route.request().method() !== 'GET') {
					return route.continue()
				}
				const response = await route.fetch()
				const json = await response.json()
				for (const version of json.ocs.data.versions) {
					if (version.id !== id && version.derived?.waveform) {
						version.derived.waveform.state = 'failed'
					}
				}
				return route.fulfill({ response, json })
			})
			await page.goto(`/apps/deliver/versions/${id}`)
			const bar = page.locator('.deliver-uploads-button')
			const button = bar.getByRole('button')
			const file = { name: 'mix.wav', mimeType: 'audio/wav', buffer: other }
			if (name === 'phone') {
				await page.locator('.deliver-layout input[type=file][accept="audio/*"]').setInputFiles(file)
			} else {
				const chooser = page.waitForEvent('filechooser')
				await button.click()
				await (await chooser).setFiles(file)
			}

			// Uploaded and processed, nothing runs any more, yet the button stays red and opens the window, where it can be processed again
			await expect(button).toHaveAttribute('title', /^Something failed/)
			await expect(button).toHaveClass(/button-vue--error/)
			await expect(bar.getByRole('progressbar')).toHaveCount(0)
			await button.click()
			const uploads = page.getByRole('dialog', { name: 'Uploads' })
			await expect(uploads.getByRole('button', { name: 'Process again' })).toBeVisible()
			if (name === 'phone') {
				// The name keeps its line, whole: Process again and Open go below it (#343)
				const item = uploads.locator('.deliver-uploads__item', { has: page.getByRole('button', { name: 'Process again' }) })
				await expect(uploads).toHaveCSS('transform', 'none')
				const nameBox = await item.locator('.deliver-uploads__name').boundingBox()
				expect((await item.getByRole('button', { name: 'Process again' }).boundingBox()).y).toBeGreaterThanOrEqual(nameBox.y + nameBox.height)
				expect(await item.locator('.deliver-uploads__name').evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
			}

			// Hidden, the button is idle again: on a phone in its menu only
			await uploads.getByRole('button', { name: 'Hide finished' }).click()
			await expect(uploads.getByRole('button', { name: 'Process again' })).toHaveCount(0)
			if (name === 'phone') {
				await page.touchscreen.tap(195, (await uploads.boundingBox()).y / 2)
			} else {
				await uploads.getByRole('button', { name: 'Close' }).last().click()
			}
			await expect(uploads).toHaveCount(0)
			await expect(bar).toHaveCount(name === 'phone' ? 0 : 1)
			if (name === 'desk') {
				await expect(button).toHaveAttribute('title', 'Upload a new cut and stack it on top')
				await expect(button).not.toHaveClass(/button-vue--error/)
			}
		}
	})
})

test.describe('Uploads without ffmpeg', () => {
	test.describe.configure({ mode: 'default' })
	let admin
	let projectId

	test.beforeAll(async ({ playwright }) => {
		await testUser(playwright)
		admin = await playwright.request.newContext({ baseURL: URL, httpCredentials: { username: ADMIN, password: ADMIN_PASSWORD, send: 'always' }, extraHTTPHeaders: ocsHeaders })
		expect((await admin.put('/ocs/v2.php/apps/deliver/api/v1/admin/settings?format=json', { data: { ffmpegPath: '/nonexistent/ffmpeg', ffprobePath: '/nonexistent/ffprobe' } })).ok()).toBe(true)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const dav = `/remote.php/dav/files/${USER}/deliver-e2e-${randomBytes(4).toString('hex')}`
		expect((await api.fetch(dav, { method: 'MKCOL' })).status()).toBe(201)
		const created = await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav) } })
		projectId = (await created.json()).ocs.data.id
		await api.dispose()
	})

	test.afterAll(async () => {
		await admin.put('/ocs/v2.php/apps/deliver/api/v1/admin/settings?format=json', { data: { ffmpegPath: '', ffprobePath: '' } })
		await admin.dispose()
	})

	test('Compare makes the Waveform a side lacks in this browser, as the Review view does', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const folder = 'deliver-e2e-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${folder}`
		expect((await api.fetch(dav, { method: 'MKCOL' })).status()).toBe(201)
		const created = await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav), autoIntake: true } })
		const project = (await created.json()).ocs.data.id
		const browser = await chromium.connectOverCDP(CDP)
		const context = await browser.newContext({ baseURL: BROWSER_URL })
		try {
			// One after the other, so the second stacks on the first as its V2
			for (const [name, file] of [['mix.webm', MIX_A], ['mix_v2.webm', MIX_B]]) {
				expect((await api.fetch(`${dav}/${name}`, { method: 'PUT', data: readFileSync(file) })).status()).toBe(201)
			}
			const versions = async () => {
				const assets = (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${project}?format=json`)).json()).ocs.data.assets
				return assets[0]?.versions ?? []
			}
			await expect.poll(async () => (await versions()).length).toBe(2)
			const [newest, first] = await versions()
			const states = async () => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/versions/${newest.id}?format=json`)).json()).ocs.data.versions
				.map((each) => each.derived.waveform.state)
			// Read without ffmpeg, and nobody made their Waveforms
			await expect.poll(async () => {
				execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', 'deliver:worker', '--once'], { stdio: 'inherit' })
				return (await versions()).every((each) => each.state === 'ready')
			}, { timeout: 30_000 }).toBe(true)
			expect(await states()).toEqual(['none', 'none'])

			const page = await context.newPage()
			await login(page)
			await page.goto(`/apps/deliver/compare/${first.id}/${newest.id}`)
			await expect(page.locator('.deliver-compare__lanes canvas')).toBeVisible()
			await expect.poll(states, { timeout: 30_000 }).toEqual(['ready', 'ready'])
			// Both lanes draw their wave once it is there: the loudness of each shows in its half of the switch
			await expect(page.locator('.deliver-compare__loudness')).toHaveCount(2)
		} finally {
			await context.close()
			await browser.close()
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${project}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})

	test('refuses what this browser can neither play nor convert, before it goes up, and takes what plays', async () => {
		const browser = await chromium.connectOverCDP(CDP)
		const context = await browser.newContext({ baseURL: BROWSER_URL })
		const page = await context.newPage()
		try {
			await login(page)
			await page.goto(`/apps/deliver/projects/${projectId}`)
			await page.getByRole('button', { name: 'Upload', exact: true }).click()
			const uploads = page.getByRole('dialog', { name: 'Uploads' })
			// The formats are there on a click, also while the list is empty (#344)
			await expect(uploads.getByText('Supported formats', { exact: true })).toBeVisible()
			await expect(uploads.getByText('JPEG, PNG, WebP, GIF and AVIF.')).toBeHidden()
			await uploads.locator('input[type=file][multiple]').setInputFiles({ name: 'master.mov', mimeType: 'video/quicktime', buffer: readFileSync(DNXHR) })
			await expect(uploads.locator('.deliver-uploads__status--error')).toContainText('This format needs ffmpeg, which this Nextcloud lacks.')
			await expect(uploads.getByText('Open', { exact: true })).toHaveCount(0)

			// What plays as it is goes up as ever
			await uploads.locator('input[type=file][multiple]').setInputFiles({ name: 'mix.wav', mimeType: 'audio/wav', buffer: readFileSync(MIX) })
			await expect(uploads.getByText('Open', { exact: true })).toHaveCount(1)
			await expect(uploads.locator('.deliver-uploads__status--error')).toHaveCount(1)
		} finally {
			await context.close()
			await browser.close()
		}
	})

	test('audio waits for no background job, its card gets its length, and a Waveform handed in shows in an open Review view', async ({ playwright }) => {
		test.setTimeout(90000)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const browser = await chromium.connectOverCDP(CDP)
		const context = await browser.newContext({ baseURL: BROWSER_URL })
		const page = await context.newPage()
		try {
			await login(page)
			await page.goto(`/apps/deliver/projects/${projectId}`)
			await page.getByRole('button', { name: 'Upload', exact: true }).click()
			const uploads = page.getByRole('dialog', { name: 'Uploads' })
			await uploads.locator('input[type=file][multiple]').setInputFiles({ name: 'take.ogg', mimeType: 'audio/ogg', buffer: readFileSync(TAKE) })
			await expect(uploads.locator('.deliver-uploads__made')).toHaveCount(1, { timeout: 30000 })
			await expect(uploads.getByText('Ready', { exact: true })).toBeVisible()
			await page.keyboard.press('Escape')
			await expect(card(page, 'take').locator('.deliver-card__status, .deliver-card__facts').first()).toContainText('0:05')

			// Open while its Waveform is still missing, and not made by this browser, as for a Reviewer
			const dav = `/remote.php/dav/files/${USER}/deliver-e2e-take-${randomBytes(4).toString('hex')}.ogg`
			expect((await api.fetch(dav, { method: 'PUT', data: readFileSync(TAKE) })).status()).toBe(201)
			const enabled = await (await api.post('/ocs/v2.php/apps/deliver/api/v1/assets?format=json', { data: { fileId: await fileId(api, dav), projectId } })).json()
			const { versionId } = enabled.ocs.data
			await page.route('**/waveform*', (route) => route.request().method() === 'POST' ? route.fulfill({ status: 409, json: { ocs: { data: { message: 'elsewhere' } } } }) : route.continue())
			await page.goto(`/apps/deliver/versions/${versionId}`)
			await expect(page.locator('video.deliver-player__video')).toHaveJSProperty('readyState', 4)
			await expect(page.locator('.deliver-wave canvas')).toHaveCount(0)
			const given = await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${versionId}/waveform?format=json`, { data: { peaks: Buffer.alloc(250, 60).toString('base64'), rate: 50, durationFrames: 5000 } })
			expect(given.ok()).toBe(true)
			await expect(page.locator('.deliver-wave canvas')).toBeVisible({ timeout: 20000 })
			await api.fetch(dav, { method: 'DELETE' })
		} finally {
			await api.dispose()
			await context.close()
			await browser.close()
		}
	})

	test('a cancel while the file is checked leaves nothing behind', async ({ playwright }) => {
		const browser = await chromium.connectOverCDP(CDP)
		const context = await browser.newContext({ baseURL: BROWSER_URL })
		const page = await context.newPage()
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		try {
			await login(page)
			await page.goto(`/apps/deliver/projects/${projectId}`)
			await page.getByRole('button', { name: 'Upload', exact: true }).click()
			const uploads = page.getByRole('dialog', { name: 'Uploads' })
			// Mediabunny loads lazily when the check starts; hold its chunks back so the cancel comes first
			let release
			const held = new Promise((resolve) => {
				release = resolve
			})
			await page.route('**/*.chunk.mjs*', async (route) => {
				await held
				await route.continue()
			})
			await uploads.locator('input[type=file][multiple]').setInputFiles({ name: 'cancelled.wav', mimeType: 'audio/wav', buffer: readFileSync(MIX) })
			await uploads.getByRole('button', { name: 'Cancel the upload of cancelled.wav' }).click()
			await expect(uploads.getByText('cancelled.wav')).toHaveCount(0)
			release()
			// The next upload only starts once the cancelled one has let go, so when it is done, a stray one would be too
			await uploads.locator('input[type=file][multiple]').setInputFiles({ name: 'after-cancel.wav', mimeType: 'audio/wav', buffer: readFileSync(MIX) })
			await expect(uploads.getByText('Open', { exact: true })).toHaveCount(1)
			const project = await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json()
			const names = project.ocs.data.assets.map((asset) => asset.versions[0].name)
			expect(names).toContain('after-cancel.wav')
			expect(names).not.toContain('cancelled.wav')
			await expect(uploads.getByText('cancelled.wav')).toHaveCount(0)
		} finally {
			await api.dispose()
			await context.close()
			await browser.close()
		}
	})

	test('a Proxy and Scrub Proxy made in this browser show on every Frame the picture of the original, with its sound in place', async ({ playwright }) => {
		test.setTimeout(180000)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const browser = await chromium.connectOverCDP(CDP)
		const context = await browser.newContext({ baseURL: BROWSER_URL })
		const page = await context.newPage()
		try {
			// Open-source Chromium encodes no H.264, so this stands in for its encoder: it notes the number each picture
			// carries and when it shows, and gives a chunk that has the headers of H.264 only
			await page.addInitScript(() => {
				window.encoded = []
				window.VideoEncoder = class {
					static isConfigSupported = async (config) => ({ supported: config.codec.startsWith('avc1'), config })
					state = 'unconfigured'
					encodeQueueSize = 0
					constructor({ output }) {
						this.output = output
					}

					configure(config) {
						this.state = 'configured'
						this.config = config
						this.pictures = []
						this.context = new OffscreenCanvas(config.width, config.height).getContext('2d', { willReadFrequently: true })
						window.encoded.push({ width: config.width, pictures: this.pictures })
					}

					encode(frame, { keyFrame = false } = {}) {
						const { width, height } = this.config
						this.context.drawImage(frame, 0, 0, width, height)
						const row = this.context.getImageData(0, height / 2, width, 1).data
						const number = Array.from({ length: 16 }, (_, bit) => row[Math.floor((bit + 0.5) * width / 16) * 4] > 127 ? 2 ** bit : 0).reduce((sum, value) => sum + value)
						this.pictures.push({ number, time: frame.timestamp / 1e6 })
						const key = keyFrame || this.pictures.length === 1
						this.output(
							new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: frame.timestamp, duration: frame.duration, data: new Uint8Array([0, 0, 0, 2, key ? 0x65 : 0x41, 0x80]) }),
							{ decoderConfig: { codec: this.config.codec, codedWidth: width, codedHeight: height, description: new Uint8Array([1, 0x42, 0, 0x1E, 0xFF, 0xE1, 0, 4, 0x67, 0x42, 0, 0x1E, 1, 0, 2, 0x68, 0xCE]) } },
						)
					}

					async flush() {}
					close() {
						this.state = 'closed'
					}
				}
			})
			await login(page)
			await page.goto(`/apps/deliver/projects/${projectId}`)
			await page.getByRole('button', { name: 'Upload', exact: true }).click()
			const uploads = page.getByRole('dialog', { name: 'Uploads' })
			for (const { file, rate, frames, late } of NUMBERED) {
				await page.evaluate(() => {
					window.encoded = []
				})
				await uploads.locator('input[type=file][multiple]').setInputFiles(file)
				const derived = async () => {
					const { assets } = (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${projectId}?format=json`)).json()).ocs.data
					const version = assets.map((asset) => asset.versions[0]).find(({ name }) => name === basename(file))
					return version && (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/versions/${version.id}?format=json`)).json()).ocs.data.versions[0].derived
				}
				await expect.poll(async () => {
					const made = await derived()
					return [made?.proxy.state, made?.scrub.state]
				}, { timeout: 60000 }).toEqual(['ready', 'ready'])

				const [count, per = 1] = rate.split('/').map(Number)
				// Mediabunny first tries the encoder on a single picture
				const encoded = (await page.evaluate(() => window.encoded)).filter(({ pictures }) => pictures.length > 1)
				expect(encoded.map(({ width }) => width).sort()).toEqual([320, 640])
				for (const { pictures } of encoded) {
					expect(pictures).toHaveLength(frames)
					const [{ time: first }] = pictures
					expect(pictures.filter(({ number, time }, frame) => number !== frame || Math.abs((time - first) * count / per - frame) > 0.1)).toEqual([])
				}
				// The Proxy keeps the picture as late as it was, to half a Frame, and the click of each second in its place
				const { pictures: [{ time: start }] } = encoded.find(({ width }) => width === 640)
				expect(Math.abs(start - late)).toBeLessThanOrEqual(per / count / 2 + 0.001)
				const proxy = await api.get((await derived()).proxy.url)
				const sound = execFileSync('docker', ['compose', 'exec', '-T', 'nextcloud', 'ffmpeg', '-loglevel', 'fatal', '-i', '-', '-map', '0:a', '-af', 'aresample=48000:async=1:first_pts=0', '-ac', '1', '-f', 'f32le', '-'], { input: await proxy.body(), maxBuffer: 2 ** 27 })
				const level = (at) => Math.abs(sound.readFloatLE(at * 4))
				const clicks = []
				for (let at = 0; at < sound.length / 4; at++) {
					if (level(at) > 0.2) {
						clicks.push(at / 48000)
						at += 24000
					}
				}
				expect(clicks.length).toBeGreaterThanOrEqual(3)
				expect(clicks.filter((time, second) => Math.abs(time - second) > 0.002)).toEqual([])
			}
		} finally {
			await context.close()
			await browser.close()
			await api.dispose()
		}
	})

	test('a renamed upload keeps what this browser made of it', async () => {
		// Six minutes of sound and a video, each decoded and handed in
		test.setTimeout(120000)
		const browser = await chromium.connectOverCDP(CDP)
		const context = await browser.newContext({ baseURL: BROWSER_URL })
		const page = await context.newPage()
		try {
			await page.addInitScript(() => {
				window.decoders = 0
				for (const kind of ['AudioDecoder', 'VideoDecoder']) {
					window[kind] = class extends window[kind] {
						constructor(init) {
							super(init)
							window.decoders++
						}
					}
				}
			})
			const decoders = () => page.evaluate(() => window.decoders)
			await login(page)
			await page.goto(`/apps/deliver/projects/${projectId}`)
			await page.getByRole('button', { name: 'Upload', exact: true }).click()
			const uploads = page.getByRole('dialog', { name: 'Uploads' })
			const picker = uploads.locator('input[type=file][multiple]')
			const opened = uploads.getByText('Open', { exact: true })
			for (const [index, file] of [
				{ name: 'song.ogg', mimeType: 'audio/ogg', buffer: readFileSync(LONG_MIX) },
				{ name: 'again.webm', mimeType: 'video/webm', buffer: readFileSync(CLIP) },
			].entries()) {
				// The Waveform of the one; the pass and the Thumbnail Strip of the other
				const [first, second] = [[1, 2], [4, 6]][index]
				await picker.setInputFiles(file)
				await expect(opened).toHaveCount(2 * index + 1)
				await expect(uploads.locator('.deliver-uploads__made')).toHaveCount(first, { timeout: 30000 })

				const before = await decoders()
				await picker.setInputFiles(file)
				await expect(uploads.getByLabel('New name')).toBeVisible()
				// It is made while the name is asked for
				await expect.poll(decoders).toBeGreaterThan(before)
				const made = await decoders()
				// Finished before it has a name, it does not stay at the last percent
				await expect(uploads.locator('.deliver-uploads__item').last()).not.toContainText('Encoding')
				await uploads.getByRole('button', { name: 'Rename and upload' }).click()
				await expect(opened).toHaveCount(2 * index + 2)
				await expect(uploads.locator('.deliver-uploads__made')).toHaveCount(second, { timeout: 30000 })
				expect(await decoders()).toBe(made)
			}
		} finally {
			await context.close()
			await browser.close()
		}
	})

	test('a Member uploads a Proxy of their own from the Asset card and removes it (ADR 0020)', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const dav = `/remote.php/dav/files/${USER}/deliver-e2e-${randomBytes(4).toString('hex')}`
		expect((await api.fetch(dav, { method: 'MKCOL' })).status()).toBe(201)
		const created = await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav), autoIntake: true } })
		const id = (await created.json()).ocs.data.id
		expect((await api.fetch(`${dav}/master.mov`, { method: 'PUT', data: readFileSync(DNXHR) })).status()).toBe(201)
		// The probe, so the card knows the Version gets a Proxy
		execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', 'deliver:worker', '--once'], { stdio: 'inherit' })
		const newest = async () => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)).json()).ocs.data.assets[0].versions[0]
		const browser = await chromium.connectOverCDP(CDP)
		const context = await browser.newContext({ baseURL: BROWSER_URL })
		const page = await context.newPage()
		try {
			await login(page)
			await page.goto(`/apps/deliver/projects/${id}`)
			await card(page, 'master').click({ button: 'right' })
			const chooser = page.waitForEvent('filechooser')
			await page.getByRole('menuitem', { name: 'Upload Proxy…' }).click()
			await (await chooser).setFiles({ name: 'master.proxy.mp4', mimeType: 'video/mp4', buffer: readFileSync(HAND_PROXY) })
			await expect.poll(async () => (await newest()).proxyHandedIn).toBe(true)
			// The card shows the upload until the server's answer is in, and its menu follows once the Project is read again
			await expect(async () => {
				await page.keyboard.press('Escape')
				await card(page, 'master').click({ button: 'right' })
				await expect(page.getByRole('menuitem', { name: 'Remove Proxy' })).toBeVisible({ timeout: 1000 })
			}).toPass()
			// The browser's pass from the hand Proxy is over by then: where it decodes H.264 it made the strip from it,
			// where it does not (CI's Chromium) that is no error, as the Proxy is in (#168)
			await expect(page.locator('.notecard--error')).toHaveCount(0)
			if (await page.evaluate(async () => (await VideoDecoder.isConfigSupported({ codec: 'avc1.42001e' })).supported)) {
				const shown = await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/versions/${(await newest()).id}?format=json`)).json()
				expect(shown.ocs.data.versions[0].derived.thumbs.state).toBe('ready')
			}
			// Another one of their own would replace it
			await expect(page.getByRole('menuitem', { name: 'Upload Proxy…' })).toBeVisible()
			await page.getByRole('menuitem', { name: 'Remove Proxy' }).click()
			await expect.poll(async () => (await newest()).proxyHandedIn).toBe(false)
			await card(page, 'master').click({ button: 'right' })
			await expect(page.getByRole('menuitem', { name: 'Upload Proxy…' })).toBeVisible()
			await expect(page.getByRole('menuitem', { name: 'Remove Proxy' })).toHaveCount(0)
			// Only the master became an Asset: the upload was hidden and is gone
			expect((await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)).json()).ocs.data.assets).toHaveLength(1)
		} finally {
			await context.close()
			await browser.close()
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})
	test('a video that needs no Proxy, uploaded in the Files app where Auto Intake takes it, gets its strip from this browser (#168)', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const folder = `deliver-e2e-${randomBytes(4).toString('hex')}`
		const dav = `/remote.php/dav/files/${USER}/${folder}`
		expect((await api.fetch(dav, { method: 'MKCOL' })).status()).toBe(201)
		const created = await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav), autoIntake: true } })
		const id = (await created.json()).ocs.data.id
		const browser = await chromium.connectOverCDP(CDP)
		const context = await browser.newContext({ baseURL: BROWSER_URL })
		const page = await context.newPage()
		const derived = async () => {
			const versionId = (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)).json()).ocs.data.assets[0]?.versions[0].id
			return versionId && (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/versions/${versionId}?format=json`)).json()).ocs.data.versions[0].derived
		}
		// A pass without a Proxy says that it is at the Version, so nobody is told of it before its strip (story 201)
		const reports = []
		page.on('request', (request) => request.url().includes('/pass/progress') && reports.push(request.method()))
		try {
			await login(page)
			await page.goto(`/apps/files/files?dir=/${folder}`)
			await page.locator('input[type=file]').first().setInputFiles({ name: 'clip.webm', mimeType: 'video/webm', buffer: readFileSync(CLIP) })
			// VP9 plays as it is, so no Proxy; the pass decodes it all the same, also without an H.264 encoder for the Scrub Proxy
			await expect.poll(async () => (await derived())?.thumbs.state, { timeout: 60_000 }).toBe('ready')
			expect((await derived()).proxy.state).toBe('none')
			expect(reports).toContain('POST')
		} finally {
			await context.close()
			await browser.close()
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})

	test('takes the original back from this computer after an upload through Deliver, whose time Files keeps (#357)', async ({ playwright }) => {
		test.setTimeout(120000)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const dav = `/remote.php/dav/files/${USER}/deliver-e2e-${randomBytes(4).toString('hex')}`
		expect((await api.fetch(dav, { method: 'MKCOL' })).status()).toBe(201)
		const created = await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav) } })
		const id = (await created.json()).ocs.data.id
		const newest = async () => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)).json()).ocs.data.assets[0]?.versions[0]
		const thumbs = async () => {
			const versionId = (await newest())?.id
			return versionId && (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/versions/${versionId}?format=json`)).json()).ocs.data.versions[0].derived.thumbs.state
		}
		// Exported a year before it goes up; Playwright's files carry no time of their own
		const exported = { bytes: readFileSync(CLIP).toString('base64'), lastModified: Date.now() - 365 * 24 * 3600 * 1000 }
		const pick = (input) => input.evaluate((element, { bytes, lastModified }) => {
			const files = new DataTransfer()
			files.items.add(new File([Uint8Array.from(atob(bytes), (char) => char.charCodeAt(0))], 'clip.webm', { type: 'video/webm', lastModified }))
			element.files = files.files
			element.dispatchEvent(new Event('change', { bubbles: true }))
		}, exported)
		const browser = await chromium.connectOverCDP(CDP)
		const context = await browser.newContext({ baseURL: BROWSER_URL })
		const page = await context.newPage()
		const action = page.getByRole('menuitem', { name: 'Make missing derived media from a file on this computer' })
		try {
			await login(page)
			await page.goto(`/apps/deliver/projects/${id}`)
			await page.getByRole('button', { name: 'Upload', exact: true }).click()
			const uploads = page.getByRole('dialog', { name: 'Uploads' })
			await pick(uploads.locator('input[type=file][multiple]'))
			await expect.poll(thumbs, { timeout: 30_000 }).toBe('ready')
			const uploaded = await newest()
			expect(uploaded.fileModified).toBe(Math.floor(exported.lastModified / 1000))

			// Made again, what the server cannot make is missing, and the file on this computer makes it
			expect((await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${uploaded.id}/regenerate?format=json`)).ok()).toBe(true)
			await expect.poll(async () => (await newest()).derivedFromBrowser).toContain('thumbs')
			await page.goto(`/apps/deliver/projects/${id}`)
			await expect(async () => {
				await page.keyboard.press('Escape')
				await card(page, 'clip').click({ button: 'right' })
				await expect(action).toBeVisible({ timeout: 1000 })
			}).toPass()
			const chooser = page.waitForEvent('filechooser')
			await action.click()
			await pick((await chooser).element())
			await expect.poll(thumbs, { timeout: 30_000 }).toBe('ready')
			await expect(page.getByText('This file is not the original of this Version')).toHaveCount(0)
		} finally {
			await context.close()
			await browser.close()
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})

	test('says why a file picked on this computer makes nothing, wherever the Project is scrolled', async ({ playwright }) => {
		test.setTimeout(120000)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const dav = `/remote.php/dav/files/${USER}/deliver-e2e-${randomBytes(4).toString('hex')}`
		expect((await api.fetch(dav, { method: 'MKCOL' })).status()).toBe(201)
		const created = await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav), autoIntake: true } })
		const id = (await created.json()).ocs.data.id
		// From a sync client, more than the window shows: no browser made anything of them
		for (const name of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
			expect((await api.fetch(`${dav}/clip-${name}.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		}
		const assets = async () => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)).json()).ocs.data.assets
		await expect.poll(async () => {
			execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', 'deliver:worker', '--once'], { stdio: 'inherit' })
			return (await assets()).filter((asset) => asset.versions[0].derivedFromBrowser.includes('thumbs')).length
		}, { timeout: 60_000 }).toBe(8)
		const browser = await chromium.connectOverCDP(CDP)
		const context = await browser.newContext({ baseURL: BROWSER_URL, viewport: { width: 1280, height: 500 } })
		const page = await context.newPage()
		const bytes = readFileSync(CLIP).toString('base64')
		// The one furthest down
		const last = page.locator('.deliver-card').last()
		const pick = async (lastModified, more = '') => {
			const action = page.getByRole('menuitem', { name: 'Make missing derived media from a file on this computer' })
			await expect(async () => {
				await page.keyboard.press('Escape')
				await last.click({ button: 'right' })
				await expect(action).toBeVisible({ timeout: 1000 })
			}).toPass()
			const chooser = page.waitForEvent('filechooser')
			await action.click()
			await (await chooser).element().evaluate((element, file) => {
				const files = new DataTransfer()
				files.items.add(new File([Uint8Array.from(atob(file.bytes), (char) => char.charCodeAt(0)), file.more], 'clip.webm', { type: 'video/webm', lastModified: file.lastModified }))
				element.files = files.files
				element.dispatchEvent(new Event('change', { bubbles: true }))
			}, { bytes, lastModified, more })
		}
		try {
			await login(page)
			await page.goto(`/apps/deliver/projects/${id}`)
			await expect(page.locator('.deliver-card')).toHaveCount(8)
			const name = (await last.textContent()).match(/clip-[a-h]/)[0]
			const version = (await assets()).find((asset) => asset.name === name).versions[0]
			// Another file
			await pick(version.fileModified * 1000, 'more')
			await expect(page.getByText('This file is not the original of this Version')).toBeInViewport()
			await expect(last).toBeInViewport()
			await expect(page.locator('.deliver-project__head')).not.toBeInViewport()

			// As large but dated otherwise, as after an upload through an older Deliver: it asks, and Cancel makes nothing
			const otherDay = version.fileModified * 1000 - 24 * 3600 * 1000
			const question = page.getByRole('dialog', { name: 'Is this the same file?' })
			await pick(otherDay)
			await expect(question).toBeVisible()
			await expect(page.getByText('This file is not the original of this Version')).toHaveCount(0)
			await question.getByRole('button', { name: 'Cancel' }).click()
			await expect(question).toHaveCount(0)
			await expect(page.locator('.deliver-project__error')).toHaveCount(0)

			// The original, whose derived media another browser has begun since the Project was read
			await page.route(`**/api/v1/versions/${version.id}*`, async (route) => {
				const response = await route.fetch()
				const body = await response.json()
				body.ocs.data.versions.forEach((each) => {
					each.derivedFromBrowser = []
				})
				await route.fulfill({ response, json: body })
			})
			await pick(version.fileModified * 1000)
			await expect(page.getByText('Another browser is making the derived media, or they are there already.')).toBeInViewport()
			await page.unroute(`**/api/v1/versions/${version.id}*`)

			// Closed, the note goes; and what the server takes none of, as without room on it, is told too
			await page.locator('.deliver-project__error').getByRole('button', { name: 'Close' }).click()
			await expect(page.getByText('Another browser is making the derived media')).toHaveCount(0)
			await page.route(/\/api\/v1\/versions\/\d+\/(thumbs|waveform|scrub)/, (route) => route.fulfill({ status: 507, json: { ocs: { data: { message: 'No room on the server' } } } }))
			await pick(version.fileModified * 1000)
			await expect(page.getByText('No room on the server')).toBeInViewport()

			// The one dated otherwise makes them once a person says it is the same
			await page.unroute(/\/api\/v1\/versions\/\d+\/(thumbs|waveform|scrub)/)
			await pick(otherDay)
			await question.getByRole('button', { name: 'Use this file' }).click()
			await expect.poll(async () => (await assets()).find((asset) => asset.name === name).versions[0].derivedFromBrowser, { timeout: 30_000 }).not.toContain('thumbs')
			await expect(page.locator('.deliver-project__error')).toHaveCount(0)
		} finally {
			await context.close()
			await browser.close()
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})

	test('the Asset card offers to make missing derived media in this browser only while something is missing, and never with ffmpeg (#168)', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const dav = `/remote.php/dav/files/${USER}/deliver-e2e-${randomBytes(4).toString('hex')}`
		expect((await api.fetch(dav, { method: 'MKCOL' })).status()).toBe(201)
		const created = await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav), autoIntake: true } })
		const id = (await created.json()).ocs.data.id
		// From a sync client: no browser made anything of it
		expect((await api.fetch(`${dav}/clip.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', 'deliver:worker', '--once'], { stdio: 'inherit' })
		const newest = async () => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)).json()).ocs.data.assets[0].versions[0]
		const { id: versionId } = await newest()
		const browser = await chromium.connectOverCDP(CDP)
		const context = await browser.newContext({ baseURL: BROWSER_URL })
		const page = await context.newPage()
		const action = page.getByRole('menuitem', { name: 'Make missing derived media in this browser' })
		const menu = async () => {
			await page.keyboard.press('Escape')
			await card(page, 'clip').click({ button: 'right' })
		}
		try {
			await login(page)
			await page.goto(`/apps/deliver/projects/${id}`)
			// Offered once this browser has read the headers: it decodes VP9, even where it encodes no H.264 for a Scrub Proxy
			await expect(async () => {
				await menu()
				await expect(action).toBeVisible({ timeout: 1000 })
			}).toPass()
			await action.click()
			await expect.poll(async () => (await newest()).derivedFromBrowser, { timeout: 30_000 }).not.toContain('thumbs')
			const shown = await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/versions/${versionId}?format=json`)).json()
			expect(shown.ocs.data.versions[0].derived.thumbs.state).toBe('ready')

			// A Scrub Proxy from elsewhere, where this browser could not make one: nothing is missing any more
			const upload = `${dav}/.scrub-upload`
			expect((await api.fetch(upload, { method: 'PUT', data: readFileSync(CLIP_SCRUB) })).status()).toBe(201)
			const given = await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${versionId}/scrub?format=json`, { data: { fileId: await fileId(api, upload) } })
			expect([200, 409]).toContain(given.status())
			await expect.poll(async () => (await newest()).derivedFromBrowser).toEqual([])
			await page.reload()
			await menu()
			await expect(page.getByRole('menuitem', { name: 'Open' })).toBeVisible()
			await expect(action).toHaveCount(0)

			// With ffmpeg the server makes it all
			expect((await api.post(`/ocs/v2.php/apps/deliver/api/v1/versions/${versionId}/regenerate?format=json`)).ok()).toBe(true)
			expect((await admin.put('/ocs/v2.php/apps/deliver/api/v1/admin/settings?format=json', { data: { ffmpegPath: '', ffprobePath: '' } })).ok()).toBe(true)
			await page.reload()
			await menu()
			await expect(page.getByRole('menuitem', { name: 'Open' })).toBeVisible()
			await expect(action).toHaveCount(0)
		} finally {
			await admin.put('/ocs/v2.php/apps/deliver/api/v1/admin/settings?format=json', { data: { ffmpegPath: '/nonexistent/ffmpeg', ffprobePath: '/nonexistent/ffprobe' } })
			await context.close()
			await browser.close()
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})

	test('an Asset whose file could not be read for a moment is checked again by the next menu, not taken for an unknown format', async ({ playwright }) => {
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const dav = `/remote.php/dav/files/${USER}/deliver-e2e-${randomBytes(4).toString('hex')}`
		expect((await api.fetch(dav, { method: 'MKCOL' })).status()).toBe(201)
		const created = await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav), autoIntake: true } })
		const id = (await created.json()).ocs.data.id
		// From a sync client: no browser made anything of them
		for (const name of ['clip', 'other']) {
			expect((await api.fetch(`${dav}/${name}.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		}
		execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', 'deliver:worker', '--once'], { stdio: 'inherit' })
		const browser = await chromium.connectOverCDP(CDP)
		const context = await browser.newContext({ baseURL: BROWSER_URL })
		const page = await context.newPage()
		try {
			await login(page)
			await page.goto(`/apps/deliver/projects/${id}`)
			for (const status of [500, 503]) {
				await page.route('**/clip.webm', (route) => route.fulfill({ status }))
				await card(page, 'clip').click({ button: 'right' })
				await expect(page.getByRole('menuitem', { name: 'Could not read the file.' })).toBeDisabled()
				await page.keyboard.press('Escape')
				await page.unroute('**/clip.webm')
			}
			await card(page, 'clip').click({ button: 'right' })
			await expect(page.getByRole('menuitem', { name: 'Make missing derived media in this browser' })).toBeEnabled()

			// Among several ticked it is left out, but the action says so
			await page.route('**/clip.webm', (route) => route.fulfill({ status: 503 }))
			await page.reload()
			await card(page, 'clip').getByRole('checkbox', { name: 'Select clip' }).check()
			await card(page, 'other').getByRole('checkbox', { name: 'Select other' }).check()
			await card(page, 'clip').click({ button: 'right' })
			await expect(page.getByRole('menuitem', { name: 'Make missing derived media in this browser' })).toContainText('For 1 Asset, 1 could not be read')
			await page.keyboard.press('Escape')
			await page.unroute('**/clip.webm')

			// The ⋯ of a Version under Manage Versions checks again too, in the same dialog
			await page.route('**/clip.webm', (route) => route.fulfill({ status: 500 }))
			await page.reload()
			await card(page, 'clip').click({ button: 'right' })
			await page.getByRole('menuitem', { name: 'Manage Versions' }).click()
			const more = page.locator('.deliver-stack__item').getByRole('button', { name: 'Actions' })
			await more.click()
			await expect(page.getByRole('button', { name: 'Could not read the file.' })).toBeDisabled()
			await more.click()
			await expect(page.getByRole('button', { name: 'Could not read the file.' })).toHaveCount(0)
			await page.unroute('**/clip.webm')
			await more.click()
			await expect(page.getByRole('button', { name: 'Make missing derived media in this browser' })).toBeEnabled()
		} finally {
			await context.close()
			await browser.close()
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})
	test('ticked Assets get their missing derived media made in this browser from one menu', async ({ playwright }) => {
		test.setTimeout(120000)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const dav = `/remote.php/dav/files/${USER}/deliver-e2e-${randomBytes(4).toString('hex')}`
		expect((await api.fetch(dav, { method: 'MKCOL' })).status()).toBe(201)
		const created = await api.post('/ocs/v2.php/apps/deliver/api/v1/projects?format=json', { data: { folderId: await fileId(api, dav), autoIntake: true } })
		const id = (await created.json()).ocs.data.id
		// From a sync client: no browser made anything of them. More files than a browser sends a server requests at a time come first
		const stuck = [1, 2, 3, 4, 5, 6, 7].map((number) => `held${number}`)
		for (const name of [...stuck, 'one', 'two', 'three']) {
			expect((await api.fetch(`${dav}/${name}.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		}
		execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', 'deliver:worker', '--once'], { stdio: 'inherit' })
		const lacking = async () => (await (await api.get(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)).json()).ocs.data.assets
			.filter((asset) => asset.versions[0].derivedFromBrowser.includes('thumbs')).map((asset) => asset.name).sort()
		const storage = await slowStorage()
		const browser = await chromium.connectOverCDP(CDP)
		const context = await browser.newContext({ baseURL: storage.url })
		const page = await context.newPage()
		try {
			await login(page)
			await page.goto(`/apps/deliver/projects/${id}`)
			const tick = async (names) => {
				for (const name of names) {
					await card(page, name).getByRole('checkbox', { name: `Select ${name}` }).check()
				}
			}
			const checking = page.getByRole('menuitem', { name: 'Checking whether this browser can convert it' })
			const make = page.getByRole('menuitem', { name: 'Make missing derived media in this browser' })
			// Not offered before the headers of both are read: the one read later would be left out
			storage.hold(/\/two\.webm/)
			await tick(['one', 'two'])
			await card(page, 'two').click({ button: 'right' })
			await expect(page.getByRole('menu', { name: '2 Assets selected' })).toBeVisible()
			await expect.poll(() => storage.held()).toBe(1)
			await expect(checking).toBeDisabled()
			await expect(make).toHaveCount(0)
			storage.release()
			await expect(make).toBeEnabled()
			await expect(make).not.toContainText('For')
			await page.keyboard.press('Escape')
			await expect(make).toHaveCount(0)

			// Storage that never answers for the first seven: their checks end after a while, and those behind them get theirs
			storage.hold(/\/held\d\.webm/)
			await tick(stuck)
			await card(page, 'held1').click({ button: 'right' })
			await expect.poll(() => storage.held()).toBe(4)
			await page.keyboard.press('Escape')
			// Leaving the Project ends those under way, and none follows
			await page.getByRole('link', { name: 'All Projects', exact: true }).click()
			await expect(page.locator('.deliver-card')).toHaveCount(0)
			await expect.poll(() => storage.held(), { timeout: 5000 }).toBe(0)

			// So low that the menu ends at the window's bottom, where it has no room to grow
			const room = { width: 1280, height: 420 }
			await page.setViewportSize(room)
			await page.goto(`/apps/deliver/projects/${id}`)
			await tick([...stuck, 'one', 'two'])
			await card(page, 'two').click({ button: 'right' })
			const bottom = async () => {
				const box = await page.getByRole('menu', { name: '9 Assets selected' }).boundingBox()
				return box.y + box.height
			}
			await expect.poll(bottom).toBe(room.height - 8)
			// Longer by a line, it moves up
			await expect(checking).toContainText('0 of 9 checked')
			await expect.poll(bottom).toBe(room.height - 8)
			await expect(make).toBeEnabled({ timeout: 40_000 })
			// It says for how many it is, and makes those while the others are still waited for
			await expect(make).toContainText('For 2 Assets')
			await make.click()
			// Both, one after the other (the third, not ticked, is not looked at: an earlier test may leave the server's ffmpeg on for a while)
			await expect.poll(async () => (await lacking()).filter((name) => name !== 'three'), { timeout: 45_000 }).toEqual(stuck)
			await expect(page.locator('.deliver-project__error')).toHaveCount(0)
			await expect(card(page, 'one').getByRole('checkbox', { name: 'Select one' })).not.toBeChecked()

			// The rest is still ticked, and the next menu checks again what was given up
			storage.release()
			await card(page, 'held1').click({ button: 'right' })
			await expect(page.getByRole('menu', { name: '7 Assets selected' })).toBeVisible()
			await expect(make).toBeEnabled()
			await expect(make).not.toContainText('For')

			// Ticked with nothing left to make, the menu does not offer it
			await page.goto(`/apps/deliver/projects/${id}`)
			await tick(['one', 'two'])
			await card(page, 'two').click({ button: 'right' })
			await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeVisible()
			await expect(page.getByRole('menuitem', { name: 'Make missing derived media in this browser' })).toHaveCount(0)
			await expect(page.locator('.deliver-project__error')).toHaveCount(0)
		} finally {
			await context.close()
			await browser.close()
			storage.close()
			await api.delete(`/ocs/v2.php/apps/deliver/api/v1/projects/${id}?format=json`)
			await api.fetch(dav, { method: 'DELETE' })
			await api.dispose()
		}
	})
})

/**
 * A Frame as ffmpeg decodes it from a fixture, the whole file from its start
 *
 * @param {string} fixture - one of fixtures.js
 * @param {number} frame - zero-based
 * @return {string} the PNG in base64
 */
function decodedFrame(fixture, frame) {
	return execFileSync('docker', ['compose', 'exec', '-T', '-w', '/var/www/html/custom_apps/deliver', 'nextcloud', 'ffmpeg', '-loglevel', 'error', '-i', `tests/e2e/media/${basename(fixture)}`, '-vf', `select=eq(n\\,${frame})`, '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-']).toString('base64')
}

/** Keeps every picture the page hands to a download, to read it back */
function keepPictures(on) {
	return on.evaluate(() => {
		const make = URL.createObjectURL
		window.deliverPictures = []
		URL.createObjectURL = (blob) => {
			window.deliverPictures.push(blob)
			return make.call(URL, blob)
		}
	})
}

/** The kept picture: its type, its size and how far it is from each of the given PNGs, by pixel */
function comparePicture(on, references) {
	return on.evaluate(async (pngs) => {
		const pixels = async (blob) => {
			const bitmap = await createImageBitmap(blob)
			const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
			const context = canvas.getContext('2d')
			context.drawImage(bitmap, 0, 0)
			return { size: [bitmap.width, bitmap.height], data: context.getImageData(0, 0, bitmap.width, bitmap.height).data }
		}
		const picture = window.deliverPictures.at(-1)
		const mine = await pixels(picture)
		const apart = []
		for (const png of pngs) {
			const other = await pixels(new Blob([Uint8Array.from(atob(png), (char) => char.charCodeAt(0))], { type: 'image/png' }))
			let sum = 0
			for (let i = 0; i < mine.data.length; i++) {
				sum += Math.abs(mine.data[i] - other.data[i])
			}
			apart.push(sum / mine.data.length)
		}
		return { type: picture.type, size: mine.size, apart }
	}, references)
}

/**
 * @param {import('@playwright/test').Locator} zoomed - the element the zoom transforms
 * @return {Promise<{scale: number, x: number, y: number}>} its zoom, offsets in px rounded to tenths
 */
function zoomOf(zoomed) {
	return zoomed.evaluate((element) => {
		const transform = getComputedStyle(element).transform
		const matrix = transform === 'none' ? new DOMMatrix() : new DOMMatrix(transform)
		return { scale: Math.round(matrix.a * 1000) / 1000, x: Math.round(matrix.e * 10) / 10 || 0, y: Math.round(matrix.f * 10) / 10 || 0 }
	})
}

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
	// The mate never logs in to the browser, but makes a link through the API
	const mate = await admin.post(`${users}?format=json`, { form: { userid: MATE, password: MATE_PASSWORD, displayName: 'Mara Mate' } })
	if (!mate.ok()) {
		expect((await admin.put(`${users}/${MATE}?format=json`, { form: { key: 'password', value: MATE_PASSWORD } })).ok()).toBe(true)
	}
	await admin.dispose()
}

/**
 * @param {import('@playwright/test').Page} page - the Project view
 * @param {string} name - an Asset's name; "8 seconds ago" below it would match "second" by text alone
 * @return {import('@playwright/test').Locator} its card
 */
function card(page, name) {
	return page.locator('.deliver-card').filter({ has: page.locator('.deliver-card__name', { hasText: new RegExp(`^\\s*${name}\\s*$`) }) })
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

/**
 * A click in the strip a quarter of the stage on seeks there, and C comments where it went
 * once the wave has glided: a click lands on what is drawn
 *
 * @param {import('@playwright/test').Page} page - the Review view
 * @param {import('@playwright/test').Locator} canvas - the Waveform's canvas
 * @param {{position: {x: number, y: number}}} quarterOn - where to click
 */
async function commentOnQuarter(page, canvas, quarterOn) {
	await expect.poll(() => canvas.evaluate((element) => Math.abs(element.drawnAt - document.querySelector('video.deliver-player__video').currentTime))).toBeLessThan(0.01)
	await canvas.click(quarterOn)
	await page.keyboard.press('c')
}

/**
 * Nextcloud behind a server of its own that holds back what it is told to, as storage does that is slow or never
 * answers. Held in the page (page.route), a request would take none of the browser's connections.
 *
 * @return {Promise<{url: string, hold: (what: RegExp) => void, held: () => number, release: () => void, close: () => void}>} it:
 *   hold() keeps back the paths that match from now on, held() counts those kept back, release() lets them and all others through
 */
async function slowStorage() {
	let what = null
	let kept = []
	const { hostname, port } = new globalThis.URL(URL)
	const server = http.createServer((request, response) => {
		const pass = () => {
			const onward = http.request({ hostname, port, path: request.url, method: request.method, headers: request.headers }, (answer) => {
				response.writeHead(answer.statusCode, answer.headers)
				answer.pipe(response)
			})
			onward.on('error', () => response.destroy())
			request.pipe(onward)
		}
		if (what?.test(request.url)) {
			kept.push(pass)
			response.on('close', () => {
				kept = kept.filter((each) => each !== pass)
			})
		} else {
			pass()
		}
	})
	await new Promise((resolve) => {
		server.listen(0, '127.0.0.1', resolve)
	})
	return {
		url: `http://localhost:${server.address().port}`,
		hold: (paths) => {
			what = paths
		},
		held: () => kept.length,
		release: () => {
			what = null
			kept.forEach((pass) => pass())
			kept = []
		},
		close: () => {
			server.closeAllConnections()
			server.close()
		},
	}
}
