import { chromium, expect, test } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { CLIP } from './fixtures.js'

// The app opens under every address Nextcloud gives it: self-contained, with the test user as review.spec.js makes it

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

// Cron does not know that the web server rewrites addresses, so the links in Nextcloud's notification mails hold index.php
test('a Version opens with and without index.php in its address, and the ways on from it stay there', async ({ playwright }) => {
	await testUser(playwright)
	const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
	const dav = `/remote.php/dav/files/${USER}/deliver-e2e-address-${randomBytes(4).toString('hex')}`
	await api.fetch(dav, { method: 'MKCOL' })
	expect((await api.fetch(`${dav}/clip.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
	const { id } = (await (await api.post(`${ocs}/projects?format=json`, { data: { folderId: await fileId(api, dav) } })).json()).ocs.data
	const browser = await chromium.connectOverCDP(CDP)
	const context = await browser.newContext({ baseURL: BROWSER_URL })
	try {
		const version = (await (await api.get(`${ocs}/projects/${id}?format=json`)).json()).ocs.data.assets[0].versions[0].id
		expect((await api.post(`${ocs}/versions/${version}/comments?format=json`, { data: { inFrame: 10, body: 'from the mail' } })).status()).toBe(201)
		const page = await context.newPage()
		await login(page)
		const comment = page.locator('.deliver-comment').filter({ hasText: 'from the mail' })
		for (const app of ['/index.php/apps/deliver', '/apps/deliver']) {
			const at = (path) => `${BROWSER_URL}${app}${path}`
			await page.goto(at(`/versions/${version}`))
			await expect(comment).toBeVisible()
			await page.locator('.deliver-review__project').click()
			await expect(page).toHaveURL(at(`/projects/${id}`))
			await expect(page.locator('.deliver-card__menu-host')).toHaveCount(1)
			await page.goBack()
			await expect(comment).toBeVisible()
			await page.reload()
			await expect(comment).toBeVisible()
			await expect(page).toHaveURL(at(`/versions/${version}`))
		}
	} finally {
		await context.close()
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
