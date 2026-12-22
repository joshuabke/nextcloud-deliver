import { chromium, expect, test } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { CLIP } from './fixtures.js'

// The password page of a Review Link (#390), as its Reviewer meets it; self-contained

const URL = process.env.DELIVER_TEST_URL ?? 'http://localhost:8080'
const CDP = process.env.DELIVER_CDP ?? 'http://127.0.0.1:9222'
const BROWSER_URL = process.env.DELIVER_BROWSER_URL ?? URL
const auth = {
	username: process.env.DELIVER_TEST_USER ?? 'admin',
	password: process.env.DELIVER_TEST_PASSWORD ?? 'adminadmin123',
	send: 'always',
}
const ocs = '/ocs/v2.php/apps/deliver/api/v1'

test('a Review Link with a password asks for it, again after a wrong one, and opens what was asked for with the right one, in the language chosen on this browser (#390)', async ({ playwright }) => {
	const api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: { 'OCS-APIREQUEST': 'true', Accept: 'application/json' } })
	const data = async (response) => (await (await response).json()).ocs.data
	const dav = `/remote.php/dav/files/${auth.username}/deliver-e2e-password-${randomBytes(4).toString('hex')}`
	const folder = await api.fetch(dav, { method: 'MKCOL' })
	expect((await api.fetch(`${dav}/clip.webm`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
	const { id } = await data(api.post(`${ocs}/projects?format=json`, { data: { folderId: parseInt(folder.headers()['oc-fileid']) } }))
	const browser = await chromium.connectOverCDP(CDP)
	const contexts = []
	try {
		const version = (await data(api.get(`${ocs}/projects/${id}?format=json`))).assets[0].versions[0].id
		const link = await data(api.post(`${ocs}/projects/${id}/links?format=json`))
		const password = 'Review-' + randomBytes(6).toString('hex')
		expect((await api.put(`${ocs}/links/${link.id}?format=json`, { data: { password } })).ok()).toBe(true)
		const address = `/apps/deliver/s/${link.token}/versions/${version}`

		const reviewer = await browser.newContext({ baseURL: BROWSER_URL, locale: 'en-US' })
		contexts.push(reviewer)
		const page = await reviewer.newPage()
		await page.goto(address)
		await expect(page.getByRole('heading', { name: 'This review is protected by a password' })).toBeVisible()
		const field = page.getByLabel('Password')
		await expect(field).toBeFocused()
		await expect(page.getByRole('alert')).toHaveCount(0)
		await field.fill('not-the-password')
		await page.getByRole('button', { name: 'Open' }).click()
		await expect(page.getByRole('alert')).toHaveText('The password is not right. Please try again.')
		await field.fill(password)
		await field.press('Enter')
		await page.waitForURL(`**${address}`)
		await expect(page.locator('.deliver-player__video')).toBeVisible()

		// A Reviewer who picked German before is asked in German, also after a wrong password
		const german = await browser.newContext({ baseURL: BROWSER_URL, locale: 'en-US' })
		contexts.push(german)
		await german.addCookies([{ name: 'deliver_language', value: 'de', url: BROWSER_URL }])
		const seite = await german.newPage()
		await seite.goto(address)
		await expect(seite.getByRole('heading', { name: 'Dieses Review ist durch ein Passwort geschützt' })).toBeVisible()
		await seite.getByLabel('Passwort').fill('not-the-password')
		await seite.getByRole('button', { name: 'Öffnen' }).click()
		await expect(seite.getByRole('alert')).toHaveText('Das Passwort stimmt nicht. Bitte versuche es noch einmal.')
		await seite.getByLabel('Passwort').fill(password)
		await seite.getByRole('button', { name: 'Öffnen' }).click()
		await seite.waitForURL(`**${address}?forceLanguage=de`)
		await expect(seite.locator('.deliver-player__video')).toBeVisible()
	} finally {
		for (const context of contexts) {
			await context.close()
		}
		await browser.close()
		await api.delete(`${ocs}/projects/${id}?format=json`)
		await api.fetch(dav, { method: 'DELETE' })
		await api.dispose()
	}
})
