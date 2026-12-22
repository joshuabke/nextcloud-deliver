import { chromium, expect, test } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { CLIP } from './fixtures.js'

// Comment numbers count only what everyone on the Version sees (#409): self-contained, with the test user as review.spec.js makes it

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

test('a Member and a Reviewer see the same number on a Comment after an Internal one (#409)', async ({ playwright }) => {
	await testUser(playwright)
	const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
	const word = 'numbers' + randomBytes(4).toString('hex')
	const name = 'deliver-e2e-' + word
	const dav = `/remote.php/dav/files/${USER}/${name}`
	await api.fetch(dav, { method: 'MKCOL' })
	expect((await api.fetch(`${dav}/clip.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
	const { id } = (await (await api.post(`${ocs}/projects?format=json`, { data: { folderId: await fileId(api, dav) } })).json()).ocs.data
	const browser = await chromium.connectOverCDP(CDP)
	const member = await browser.newContext({ baseURL: BROWSER_URL })
	const visitor = await browser.newContext({ baseURL: BROWSER_URL })
	try {
		const version = (await (await api.get(`${ocs}/projects/${id}?format=json`)).json()).ocs.data.assets[0].versions[0].id
		const link = (await (await api.post(`${ocs}/projects/${id}/links?format=json`)).json()).ocs.data
		const post = async (data) => expect((await api.post(`${ocs}/versions/${version}/comments?format=json`, { data })).status()).toBe(201)
		await post({ inFrame: 10, body: 'first for all' })
		await post({ inFrame: 20, body: `${word} between us`, internal: true })
		await post({ inFrame: 30, body: 'see this one' })

		const page = await member.newPage()
		await login(page)
		await page.goto(`/apps/deliver/versions/${version}`)
		const internal = page.locator('.deliver-comment').filter({ hasText: 'between us' })
		await expect(internal.locator('.deliver-comment__internal')).toHaveText('Internal')
		// Its lock marks it; a number would be one the Reviewer never sees
		await expect(internal.locator('.deliver-comment__number')).toHaveCount(0)
		await expect(page.locator('.deliver-comment').filter({ hasText: 'first for all' }).locator('.deliver-comment__number')).toHaveText('#1')
		await expect(page.locator('.deliver-comment').filter({ hasText: 'see this one' }).locator('.deliver-comment__number')).toHaveText('#2')

		const reviewer = await visitor.newPage()
		await reviewer.goto(`/apps/deliver/s/${link.token}/versions/${version}`)
		await reviewer.locator('#deliver-reviewer-name').fill('Mara')
		await reviewer.getByRole('button', { name: 'Start reviewing' }).click()
		await expect(reviewer.locator('.deliver-comment')).toHaveCount(2)
		await expect(reviewer.locator('.deliver-comment').filter({ hasText: 'first for all' }).locator('.deliver-comment__number')).toHaveText('#1')
		await expect(reviewer.locator('.deliver-comment').filter({ hasText: 'see this one' }).locator('.deliver-comment__number')).toHaveText('#2')

		// A search hit on it says so too, as the list does (story 198)
		await page.goto(`/apps/deliver/?q=${word}`)
		const hit = page.locator('.deliver-search__group[data-kind="comments"] .deliver-search__hit').filter({ hasText: 'between us' })
		await expect(hit.locator('.deliver-search__internal')).toHaveText('Internal')
	} finally {
		await member.close()
		await visitor.close()
		await browser.close()
		await api.delete(`${ocs}/projects/${id}?format=json`)
		await api.fetch(dav, { method: 'DELETE' })
		await api.dispose()
	}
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
