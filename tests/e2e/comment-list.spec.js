import { chromium, expect, test } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { CLIP } from './fixtures.js'

// The Comment list's filters for Internal Comments and those about the whole Asset, and its groups folding away
// (#402, #398): self-contained, with the test user as review.spec.js makes it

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
/** An iPhone as Nextcloud accepts it, as in review.spec.js */
const PHONE = {
	viewport: { width: 390, height: 844 },
	deviceScaleFactor: 3,
	isMobile: true,
	hasTouch: true,
	userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',
}

const shown = (on) => on.locator('.deliver-comments__list > .deliver-comment').evaluateAll((all) => all.map((each) => each.querySelector('.deliver-comment__body')?.innerText.trim()))
const filter = (on) => on.locator('button.deliver-comments__show, .deliver-comments__show button')
const fold = (on, heading) => on.locator('.deliver-comments__fold').filter({ hasText: heading })

test.describe('Comment list', () => {
	test.describe.configure({ mode: 'default' })

	test('filters by Internal and by the whole Asset, sorts an Internal Comment as any other, and folds its groups away (#402, #398)', async ({ playwright }) => {
		test.setTimeout(120000)
		await testUser(playwright)
		const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		const name = 'deliver-e2e-list-' + randomBytes(4).toString('hex')
		const dav = `/remote.php/dav/files/${USER}/${name}`
		await api.fetch(dav, { method: 'MKCOL' })
		expect((await api.fetch(`${dav}/clip.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
		const { id } = (await (await api.post(`${ocs}/projects?format=json`, { data: { folderId: await fileId(api, dav) } })).json()).ocs.data
		const browser = await chromium.connectOverCDP(CDP)
		const contexts = []
		try {
			const version = (await (await api.get(`${ocs}/projects/${id}?format=json`)).json()).ocs.data.assets[0].versions[0].id
			const post = async (data) => (await (await api.post(`${ocs}/versions/${version}/comments?format=json`, { data })).json()).ocs.data
			await post({ inFrame: 10, body: 'early' })
			const late = await post({ inFrame: 30, body: 'late' })
			await post({ inFrame: null, body: 'overall fine' })
			// Written last, it stands at its Frame between the others, not at the bottom
			await post({ inFrame: 20, body: 'between us', internal: true })

			const member = await browser.newContext({ baseURL: BROWSER_URL })
			contexts.push(member)
			const page = await member.newPage()
			await login(page)
			await page.goto(`/apps/deliver/versions/${version}`)
			await expect.poll(() => shown(page)).toEqual(['overall fine', 'early', 'between us', 'late'])
			await page.getByRole('button', { name: 'Sort by: In timeline order' }).click()
			await page.getByRole('menuitemradio', { name: 'Newest first' }).click()
			await expect.poll(() => shown(page)).toEqual(['overall fine', 'between us', 'late', 'early'])
			// A reload brings the default order back: it is not remembered
			await page.reload()

			// Both on/offs in the filter's menu, for a Member
			await filter(page).click()
			await page.getByRole('menuitemcheckbox', { name: 'Internal' }).click()
			await expect.poll(() => shown(page)).toEqual(['between us'])
			await expect(filter(page)).toHaveText('Internal')
			await expect(page.locator('.deliver-comments__count')).toHaveText('1 of 4')
			await page.getByRole('menuitemcheckbox', { name: 'Internal' }).click()
			await page.getByRole('menuitemcheckbox', { name: 'Whole Asset' }).click()
			await expect.poll(() => shown(page)).toEqual(['overall fine'])
			await expect(filter(page)).toHaveText('Whole Asset')
			await page.getByRole('menuitemcheckbox', { name: 'Whole Asset' }).click()
			await page.keyboard.press('Escape')
			await expect.poll(() => shown(page)).toEqual(['overall fine', 'early', 'between us', 'late'])

			// Each heading folds its group away, with its count, and the browser keeps it so
			const timeline = fold(page, 'On the timeline')
			await expect(timeline).toHaveAttribute('aria-expanded', 'true')
			await timeline.click()
			await expect(timeline).toHaveAttribute('aria-expanded', 'false')
			await expect(timeline).toHaveText(/On the timeline\s*3/)
			await expect.poll(() => shown(page)).toEqual(['overall fine'])
			await page.reload()
			await expect.poll(() => shown(page)).toEqual(['overall fine'])
			// By keyboard too
			await fold(page, 'On the timeline').focus()
			await page.keyboard.press('Enter')
			await expect(fold(page, 'On the timeline')).toHaveAttribute('aria-expanded', 'true')
			await expect.poll(() => shown(page)).toEqual(['overall fine', 'early', 'between us', 'late'])
			await fold(page, 'About the whole Asset').click()
			await expect.poll(() => shown(page)).toEqual(['early', 'between us', 'late'])
			// A Comment written into a folded group unfolds it
			await page.locator('.deliver-comments__form').getByRole('button', { name: 'About the whole Asset' }).click()
			await page.locator('#deliver-comment-body').fill('sound too low')
			await page.locator('.deliver-comments__form button[title="Send (Enter)"]').click()
			await expect.poll(() => shown(page)).toEqual(['overall fine', 'sound too low', 'early', 'between us', 'late'])
			await expect(fold(page, 'About the whole Asset')).toHaveAttribute('aria-expanded', 'true')
			// A link to a Comment in a folded group unfolds it
			await fold(page, 'On the timeline').click()
			await expect.poll(() => shown(page)).toEqual(['overall fine', 'sound too low'])
			await page.goto(`/apps/deliver/versions/${version}?comment=${late.id}`)
			await expect(fold(page, 'On the timeline')).toHaveAttribute('aria-expanded', 'true')
			await expect(page.locator('.deliver-comment--selected')).toContainText('late')
			// Reply on a circle's card unfolds the group and opens the Comment's Reply field there
			await fold(page, 'On the timeline').click()
			await expect.poll(() => shown(page)).toEqual(['overall fine', 'sound too low'])
			await page.getByRole('button', { name: 'Comment by deliver-e2e at 00:00:00:10' }).focus()
			await page.keyboard.press('Enter')
			const card = page.getByRole('dialog', { name: /^Comment #/ })
			await expect(card).toContainText('early')
			await card.getByRole('button', { name: 'Reply' }).click()
			await expect(fold(page, 'On the timeline')).toHaveAttribute('aria-expanded', 'true')
			await expect(page.locator('.deliver-comment').filter({ hasText: 'early' }).locator('textarea')).toBeFocused()

			// On a phone the same on/offs in the filter's sheet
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
			await expect(sheet.getByRole('menuitemcheckbox', { name: 'Whole Asset' })).toBeVisible()
			await sheet.getByRole('menuitemcheckbox', { name: 'Internal' }).tap()
			await expect(sheet.getByRole('menuitemcheckbox', { name: 'Internal' })).toHaveAttribute('aria-checked', 'true')
			await small.keyboard.press('Escape')
			await expect(sheet).toHaveCount(0)
			await expect.poll(() => shown(small)).toEqual(['between us'])

			// A Reviewer on a Review Link, who never sees an Internal Comment, is offered no filter for them
			const link = (await (await api.post(`${ocs}/projects/${id}/links?format=json`)).json()).ocs.data
			const visitor = await browser.newContext({ baseURL: BROWSER_URL })
			contexts.push(visitor)
			const reviewer = await visitor.newPage()
			await reviewer.goto(`/apps/deliver/s/${link.token}/versions/${version}`)
			await reviewer.locator('#deliver-reviewer-name').fill('Rita')
			await reviewer.getByRole('button', { name: 'Start reviewing' }).click()
			await expect.poll(() => shown(reviewer)).toEqual(['overall fine', 'sound too low', 'early', 'late'])
			await filter(reviewer).click()
			await expect(reviewer.getByRole('menuitemcheckbox', { name: 'Whole Asset' })).toBeVisible()
			await expect(reviewer.getByRole('menuitemcheckbox', { name: 'Internal' })).toHaveCount(0)
		} finally {
			await Promise.all(contexts.map((each) => each.close()))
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
