import { chromium, expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { CLIP, NUMBERED, OLD_PROXY, OLD_SCRUB } from './fixtures.js'

// Outdated Proxies (ADR 0020): who manages a Project is asked whether those an earlier Deliver made in a
// browser are to be made again; until its next is there, each old one plays.
// Self-contained, with the test users as review.spec.js makes them

const URL = process.env.DELIVER_TEST_URL ?? 'http://localhost:8080'
const ADMIN = process.env.DELIVER_TEST_USER ?? 'admin'
const ADMIN_PASSWORD = process.env.DELIVER_TEST_PASSWORD ?? 'adminadmin123'
const USER = 'deliver-e2e'
/** The same per run as in review.spec.js, drawn in globalSetup (#337) */
const PASSWORD = 'deliver-e2e-' + (process.env.DELIVER_E2E_PASSWORD ?? randomBytes(12).toString('hex'))
/** Its own, as review.spec.js gives deliver-e2e-mate a name only where it makes the account */
const MATE = 'deliver-e2e-outdated-mate'
const MATE_PASSWORD = 'mate-' + (process.env.DELIVER_E2E_MATE_PASSWORD ?? randomBytes(12).toString('hex'))
const CDP = process.env.DELIVER_CDP ?? 'http://127.0.0.1:9222'
const BROWSER_URL = process.env.DELIVER_BROWSER_URL ?? URL
const ocsHeaders = { 'OCS-APIREQUEST': 'true', Accept: 'application/json' }
const ocs = '/ocs/v2.php/apps/deliver/api/v1'
const MASTER = NUMBERED[2].file

test.describe('Outdated Proxies', () => {
	test.describe.configure({ mode: 'default' })
	let admin
	let api
	let browser
	let context
	let page
	let dav
	let folder
	let id

	test.beforeEach(async ({ playwright }) => {
		const as = (username, password) => playwright.request.newContext({ baseURL: URL, httpCredentials: { username, password, send: 'always' }, extraHTTPHeaders: ocsHeaders })
		admin = await as(ADMIN, ADMIN_PASSWORD)
		await testUser(USER, PASSWORD)
		await testUser(MATE, MATE_PASSWORD)
		await ffmpeg(false)
		api = await as(USER, PASSWORD)
		folder = 'deliver-e2e-outdated-' + randomBytes(4).toString('hex')
		dav = `/remote.php/dav/files/${USER}/${folder}`
		expect((await api.fetch(dav, { method: 'MKCOL' })).status()).toBe(201)
		const created = await api.post(`${ocs}/projects?format=json`, { data: { folderId: await fileId(dav), autoIntake: true } })
		id = (await created.json()).ocs.data.id
		browser = await chromium.connectOverCDP(CDP)
		context = await browser.newContext({ baseURL: BROWSER_URL })
		page = await context.newPage()
	})

	test.afterEach(async () => {
		await context?.close()
		await browser?.close()
		await ffmpeg(true)
		await api.delete(`${ocs}/projects/${id}?format=json`)
		await api.fetch(dav, { method: 'DELETE' })
		await api.dispose()
		await admin.dispose()
	})

	const notice = (heading) => page.locator('.deliver-outdated', { hasText: heading })
	/** What is outdated of each Version, by its file's name */
	const outdated = async () => Object.fromEntries((await (await api.get(`${ocs}/projects/${id}?format=json`)).json()).ocs.data.assets
		.flatMap((asset) => asset.versions).map((version) => [version.name, version.outdated.join(' ')]))

	test('a Manager has this browser make them again one after the other, stops, leaves the rest, and takes that back from the Project list', async () => {
		test.setTimeout(180000)
		const versions = await withOldProxies(['film.mkv', 'film_v2.mkv', 'trailer.mkv'])
		expect(await outdated()).toEqual({ 'film.mkv': 'proxy scrub', 'film_v2.mkv': 'proxy scrub', 'trailer.mkv': 'proxy scrub' })

		// A Member without Manage is told nothing
		expect((await api.post('/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json', { form: { path: `/${folder}`, shareType: 0, shareWith: MATE, permissions: 31 } })).ok()).toBe(true)
		expect((await api.put(`${ocs}/projects/${id}/members?format=json`, { data: { type: 'user', principal: MATE, level: 'comment', share: true, approve: false } })).status()).toBe(200)
		const mates = await browser.newContext({ baseURL: BROWSER_URL })
		try {
			const mate = await mates.newPage()
			await login(mate, MATE, MATE_PASSWORD)
			await mate.goto(`/apps/deliver/projects/${id}`)
			await expect(mate.locator('.deliver-card')).toHaveCount(2)
			await expect(mate.locator('.deliver-outdated')).toHaveCount(0)
		} finally {
			await mates.close()
		}

		await page.addInitScript(encoder)
		await login(page, USER, PASSWORD)
		await page.goto(`/apps/deliver/projects/${id}`)
		// The older Version of the film counts too
		await expect(notice('3 videos may show the wrong picture')).toBeVisible()
		await expect(notice('Nothing is deleted first')).toBeVisible()

		// The second one's upload never gets through, so that Stop comes while it is under way
		let proxies = 0
		await page.route(/\/\.deliver-proxy-/, (route) => route.request().method() === 'PUT' && ++proxies > 1 ? null : route.continue())
		await page.getByRole('button', { name: 'Make them again' }).click()
		await expect(notice('1 of 3 done · Proxy: ')).toBeVisible({ timeout: 60000 })
		await expect.poll(() => proxies, { timeout: 60000 }).toBe(2)
		await page.getByRole('button', { name: 'Stop', exact: true }).click()
		await expect(notice('2 videos may show the wrong picture')).toBeVisible()
		await expect(page.locator('.deliver-project__error')).toHaveCount(0)
		await page.unrouteAll()
		// The first has its new Proxy and Scrub Proxy, the others play the old ones
		const left = Object.entries(await outdated()).filter(([, kinds]) => kinds)
		expect(left.map(([, kinds]) => kinds)).toEqual(['proxy scrub', 'proxy scrub'])
		for (const [name] of left) {
			expect((await (await api.get(`/apps/deliver/versions/${versions[name]}/media/proxy`)).body()).equals(readFileSync(OLD_PROXY))).toBe(true)
		}

		await page.getByRole('button', { name: 'Leave them as they are' }).click()
		await expect(page.locator('.deliver-outdated')).toHaveCount(0)
		await page.reload()
		await expect(page.locator('.deliver-card')).toHaveCount(2)
		await expect(page.locator('.deliver-outdated')).toHaveCount(0)

		// Caught up on from the Project's menu, through to the end
		await page.goto('/apps/deliver/')
		await page.locator('.deliver-project-card', { hasText: folder }).click({ button: 'right' })
		await page.getByRole('menuitem', { name: 'Make old Proxies again…' }).click()
		await expect(notice('2 videos may show the wrong picture')).toBeVisible()
		await page.getByRole('button', { name: 'Make them again' }).click()
		await expect(page.locator('.deliver-outdated')).toHaveCount(0, { timeout: 60000 })
		await expect(page.locator('.deliver-project__error')).toHaveCount(0)
		expect(await outdated()).toEqual({ 'film.mkv': '', 'film_v2.mkv': '', 'trailer.mkv': '' })
		await page.goto('/apps/deliver/')
		await page.locator('.deliver-project-card', { hasText: folder }).click({ button: 'right' })
		await expect(page.getByRole('menuitem', { name: 'Archive Project' })).toBeVisible()
		await expect(page.getByRole('menuitem', { name: 'Make old Proxies again…' })).toHaveCount(0)
	})

	test('with ffmpeg the same notice has the server make them again', async () => {
		await withOldProxies(['film.mkv'])
		await ffmpeg(true)
		await login(page, USER, PASSWORD)
		await page.goto(`/apps/deliver/projects/${id}`)
		await expect(notice('The server can make them again')).toContainText('1 video may show the wrong picture')
		await page.getByRole('button', { name: 'Make them again' }).click()
		await expect(notice('1 video to go')).toContainText('You can leave this page')
		await page.getByRole('button', { name: 'Stop', exact: true }).click()
		await expect(notice('1 video may show the wrong picture')).toBeVisible()
		await page.getByRole('button', { name: 'Make them again' }).click()
		await expect(notice('1 video to go')).toBeVisible()
		worker()
		// The Project looks again every ten seconds while something is being made
		await expect(page.locator('.deliver-outdated')).toHaveCount(0, { timeout: 20000 })
		expect(await outdated()).toEqual({ 'film.mkv': '' })
	})

	test('an older Version gets what it lacks made in this browser from its menu under Manage Versions', async () => {
		for (const name of ['clip.webm', 'clip_v2.webm']) {
			expect((await api.fetch(`${dav}/${name}`, { method: 'PUT', data: readFileSync(CLIP) })).status()).toBe(201)
			// Taken in one after the other, so the second stacks on the first
			await outdated()
		}
		worker()
		const lacking = async () => (await (await api.get(`${ocs}/projects/${id}?format=json`)).json()).ocs.data.assets[0].versions
			.map((version) => version.derivedFromBrowser.includes('thumbs'))
		expect(await lacking()).toEqual([true, true])
		await login(page, USER, PASSWORD)
		await page.goto(`/apps/deliver/projects/${id}`)
		await page.locator('.deliver-card').click({ button: 'right' })
		await page.getByRole('menuitem', { name: 'Manage Versions' }).click()
		const first = page.locator('.deliver-stack__item', { hasText: 'Version 1' })
		await first.getByRole('button', { name: 'Actions' }).click()
		await page.getByRole('button', { name: 'Make missing derived media in this browser' }).click()
		await expect.poll(lacking, { timeout: 30000 }).toEqual([true, false])
	})

	/**
	 * @param {string[]} names - files taken in one after the other, each with the Proxy and Scrub Proxy of an earlier Deliver
	 * @return {Promise<object>} their Version ids by name
	 */
	async function withOldProxies(names) {
		for (const name of names) {
			expect((await api.fetch(`${dav}/${name}`, { method: 'PUT', data: readFileSync(MASTER) })).status()).toBe(201)
			await outdated()
		}
		worker()
		const { assets } = (await (await api.get(`${ocs}/projects/${id}?format=json`)).json()).ocs.data
		const versions = Object.fromEntries(assets.flatMap((asset) => asset.versions).map((version) => [version.name, version.id]))
		for (const version of Object.values(versions)) {
			for (const [kind, file] of [['proxy', OLD_PROXY], ['scrub', OLD_SCRUB]]) {
				const upload = `${dav}/.deliver-${kind}-${randomBytes(4).toString('hex')}`
				expect((await api.fetch(upload, { method: 'PUT', data: readFileSync(file) })).status()).toBe(201)
				const given = await api.post(`${ocs}/versions/${version}/${kind}?format=json`, { data: { fileId: await fileId(upload), converted: true } })
				expect(given.status(), await given.text()).toBe(200)
			}
		}
		return versions
	}

	/**
	 * @param {boolean} there - whether the server has ffmpeg
	 */
	async function ffmpeg(there) {
		expect((await admin.put(`${ocs}/admin/settings?format=json`, { data: there ? { ffmpegPath: '', ffprobePath: '' } : { ffmpegPath: '/nonexistent/ffmpeg', ffprobePath: '/nonexistent/ffprobe' } })).ok()).toBe(true)
	}

	/**
	 * Creates the user, or gives it this run's password; in English either way
	 *
	 * @param {string} user - its name
	 * @param {string} password - its password
	 */
	async function testUser(user, password) {
		const users = '/ocs/v2.php/cloud/users'
		const created = await admin.post(`${users}?format=json`, { form: { userid: user, password } })
		if (!created.ok()) {
			expect((await admin.put(`${users}/${user}?format=json`, { form: { key: 'password', value: password } })).ok()).toBe(true)
		}
		expect((await admin.put(`${users}/${user}?format=json`, { form: { key: 'language', value: 'en' } })).ok()).toBe(true)
	}

	/**
	 * @param {string} path - a WebDAV path
	 * @return {Promise<number>} its file id
	 */
	async function fileId(path) {
		const response = await api.fetch(path, {
			method: 'PROPFIND',
			headers: { Depth: '0', 'Content-Type': 'application/xml' },
			data: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><oc:fileid/></d:prop></d:propfind>',
		})
		return Number(/<oc:fileid>(\d+)<\/oc:fileid>/.exec(await response.text())[1])
	}
})

/** Runs the queued jobs once, as cron does */
function worker() {
	execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', 'deliver:worker', '--once'], { stdio: 'inherit' })
}

/** Open-source Chromium encodes no H.264: this gives chunks that have its headers only, which is all the server reads */
function encoder() {
	window.VideoEncoder = class {
		static isConfigSupported = async (config) => ({ supported: config.codec.startsWith('avc1'), config })
		state = 'unconfigured'
		encodeQueueSize = 0
		first = true
		constructor({ output }) {
			this.output = output
		}

		configure(config) {
			this.state = 'configured'
			this.config = config
		}

		encode(frame, { keyFrame = false } = {}) {
			const key = keyFrame || this.first
			this.first = false
			this.output(
				new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: frame.timestamp, duration: frame.duration, data: new Uint8Array([0, 0, 0, 2, key ? 0x65 : 0x41, 0x80]) }),
				{ decoderConfig: { codec: this.config.codec, codedWidth: this.config.width, codedHeight: this.config.height, description: new Uint8Array([1, 0x42, 0, 0x1E, 0xFF, 0xE1, 0, 4, 0x67, 0x42, 0, 0x1E, 1, 0, 2, 0x68, 0xCE]) } },
			)
		}

		async flush() {}
		close() {
			this.state = 'closed'
		}
	}
}

/**
 * @param {import('@playwright/test').Page} page - the page to log in
 * @param {string} user - who
 * @param {string} password - theirs
 */
async function login(page, user, password) {
	await page.goto('/index.php/login')
	await page.locator('#user').fill(user)
	await page.locator('#password').fill(password)
	await page.getByRole('button', { name: 'Log in', exact: true }).click()
	await page.waitForURL(/apps|dashboard/)
}
