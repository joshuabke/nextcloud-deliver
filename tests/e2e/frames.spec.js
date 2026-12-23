import { chromium, expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { CODED, LATE } from './fixtures.js'

// The Frame the players name is the one on screen: read from the picture itself, which carries its number.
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
/** CODED has 280 Frames */
const LAST = 279

/**
 * @param {number[]} apart - how many Frames each time
 * @return {number} how many on average: under load a key may fall a Frame or two beside the picture it was meant for
 */
const average = (apart) => apart.reduce((sum, each) => sum + Math.abs(each), 0) / apart.length

/**
 * @param {string} timecode - as the players show it, at 30 fps, alone or at the start of a text
 * @return {number} the Frame
 */
function frameOf(timecode) {
	const [hours, minutes, seconds, frames] = /(\d+):(\d+):(\d+):(\d+)/.exec(timecode).slice(1).map(Number)
	return ((hours * 60 + minutes) * 60 + seconds) * 30 + frames
}

test.describe('The Frame on screen', () => {
	test.describe.configure({ mode: 'default' })
	let api
	let browser
	let context
	let page
	let name
	let dav
	let projectId
	/** Each Asset's two Versions, newest first, the same picture twice: CODED's, and LATE's */
	let versions
	let late

	test.beforeAll(async ({ playwright }) => {
		await testUser(playwright)
		api = await playwright.request.newContext({ baseURL: URL, httpCredentials: auth, extraHTTPHeaders: ocsHeaders })
		name = 'deliver-e2e-frames-' + randomBytes(4).toString('hex')
		dav = `/remote.php/dav/files/${USER}/${name}`
		// Beside the Project a folder for what stands in as a Proxy
		for (const folder of [dav, dav + '-proxy']) {
			expect((await api.fetch(folder, { method: 'MKCOL' })).status()).toBe(201)
		}
		projectId = (await (await api.post(`${ocs}/projects?format=json`, { data: { folderId: await fileId(api, dav), autoIntake: true } })).json()).ocs.data.id
		for (const [file, clip] of [[`${dav}/coded.webm`, CODED], [`${dav}/coded_v2.webm`, CODED], [`${dav}-proxy/coded.webm`, CODED], [`${dav}/late.webm`, LATE], [`${dav}/late_v2.webm`, LATE]]) {
			expect((await api.fetch(file, { method: 'PUT', data: readFileSync(clip) })).status()).toBe(201)
		}
		// Read by ffmpeg, so its length in Frames is known
		await expect.poll(async () => {
			execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', 'deliver:worker', '--once'], { stdio: 'inherit' })
			const { assets } = (await (await api.get(`${ocs}/projects/${projectId}?format=json`)).json()).ocs.data
			;[versions, late] = ['coded', 'late'].map((each) => assets.find((asset) => asset.versions[0].name.startsWith(each)).versions)
			return [...versions.map((each) => each.durationFrames), ...late.map((each) => each.durationFrames > LAST)]
		}, { timeout: 30_000 }).toEqual([LAST + 1, LAST + 1, true, true])
		browser = await chromium.connectOverCDP(CDP)
		context = await browser.newContext({ baseURL: BROWSER_URL })
		await context.addInitScript(() => {
			/**
			 * @param {HTMLVideoElement} video - shows CODED
			 * @return {number} the Frame's number, read from the picture
			 */
			window.pictureIn = (video) => {
				const canvas = document.createElement('canvas')
				Object.assign(canvas, { width: 320, height: 180 })
				const drawing = canvas.getContext('2d', { willReadFrequently: true })
				drawing.drawImage(video, 0, 0)
				return Array.from({ length: 9 }, (_, bit) => drawing.getImageData(bit * 35 + 17, 90, 1, 1).data[0] > 128 ? 2 ** bit : 0).reduce((sum, value) => sum + value)
			}
			// What was on screen as a key went down, before the player hears of it
			window.addEventListener('keydown', () => {
				window.seen = window.pictureIn(document.querySelector('.deliver-player__video, .deliver-compare video'))
			}, true)
		})
		page = await context.newPage()
		await login(page)
	})

	test.afterAll(async () => {
		await context?.close()
		await browser?.close()
		await api.delete(`${ocs}/projects/${projectId}?format=json`)
		for (const folder of [dav, dav + '-proxy']) {
			await api.fetch(folder, { method: 'DELETE' })
		}
		await api.dispose()
	})

	/**
	 * @param {object[]} of - an Asset's Versions
	 * @return {Promise<import('@playwright/test').Locator>} the Review view's video, loaded
	 */
	async function openReview(of = versions) {
		await page.goto(`/apps/deliver/versions/${of[0].id}`)
		const video = page.locator('video.deliver-player__video')
		await expect(video).toHaveJSProperty('readyState', 4)
		await page.locator('.deliver-review__title').click()
		return video
	}

	/**
	 * @param {object[]} of - an Asset's Versions
	 * @return {Promise<import('@playwright/test').Locator>} both videos of Compare, loaded
	 */
	async function openCompare(of = versions) {
		await page.goto(`/apps/deliver/compare/${of[1].id}/${of[0].id}`)
		const videos = page.locator('.deliver-compare video')
		for (const video of await videos.all()) {
			await expect(video).toHaveJSProperty('readyState', 4)
		}
		await page.locator('.deliver-layout__bar h2').click()
		return videos
	}

	/**
	 * Plays and pauses again and again, each time after another while
	 *
	 * @param {import('@playwright/test').Locator} videos - the videos, the leading one first
	 * @param {import('@playwright/test').Locator} timecode - the player's
	 * @param {number} times - how often
	 * @return {Promise<{seen: number, named: number, shown: number[]}[]>} for each pause the Frame on screen before it, the one the player names and those on screen after it
	 */
	async function pauses(videos, timecode, times) {
		const found = []
		await page.keyboard.press('Home')
		for (let i = 0; i < times; i++) {
			await page.keyboard.press('Space')
			await page.waitForTimeout(250 + (i * 37) % 113)
			await page.keyboard.press('Space')
			await expect.poll(() => videos.evaluateAll((all) => all.every((video) => video.paused && !video.seeking))).toBe(true)
			// The picture sought may come a moment after the seek
			await page.waitForTimeout(150)
			found.push({
				seen: await page.evaluate(() => window.seen),
				named: frameOf(await timecode.innerText()),
				shown: await videos.evaluateAll((all) => all.map(window.pictureIn)),
			})
		}
		return found
	}

	test('after a pause the timecode names the Frame on screen, the one that was there as the key went down', async () => {
		const video = await openReview()
		const found = await pauses(video, page.locator('.deliver-player__timecode'), 20)
		expect(found.map((each) => each.named - each.shown[0])).toEqual(found.map(() => 0))
		expect(average(found.map((each) => each.shown[0] - each.seen))).toBeLessThan(1.5)
	})

	test('in Compare a pause stays where it was, both sides on the Frame the timecode names', async () => {
		const videos = await openCompare()
		const found = await pauses(videos, page.locator('.deliver-compare__timecode'), 12)
		expect(found.map((each) => each.shown.map((shown) => shown - each.named))).toEqual(found.map(() => [0, 0]))
		expect(average(found.map((each) => each.shown[0] - each.seen))).toBeLessThan(1.5)
	})

	for (const [where, open, timecode, clip] of [
		['in the Review view', openReview, '.deliver-player__timecode', () => versions],
		['in Compare', openCompare, '.deliver-compare__timecode', () => versions],
		['in the Review view, its pictures starting late,', openReview, '.deliver-player__timecode', () => late],
		['in Compare, its pictures starting late,', openCompare, '.deliver-compare__timecode', () => late],
	]) {
		test(`${where} a pause right on the middle of a Frame, the next one on screen already, shows the Frame the timecode names`, async () => {
			const videos = await open(clip())
			// Seldom by itself (3 pauses in 100), so every pause is made to end like that: the element on the middle of the Frame
			// told of last, the next one's picture, and a seek to where the element stands skipped, as Chrome does. Every other
			// time the clock tells of the step of 0.1 ms before, as Chrome's does after about one pause in ten. It keeps to the
			// Frame told of while it plays too, so that a busy machine names no other
			await videos.evaluateAll((all) => {
				const { get, set } = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')
				let shown = 0
				const told = (now, { mediaTime }) => {
					shown = Math.round(mediaTime * 30)
					all[0].requestVideoFrameCallback(told)
				}
				all[0].requestVideoFrameCallback(told)
				let behind = 0.0001
				for (const video of all) {
					let stands = null
					Object.defineProperty(video, 'currentTime', {
						configurable: true,
						get: () => stands !== null ? stands - behind : (video.paused ? get.call(video) : (shown + 0.5) / 30),
						set(to) {
							if (stands === null || Math.abs(to - stands) > 1e-6) {
								stands = null
								set.call(video, to)
							}
						},
					})
					video.pause = () => {
						const played = !video.paused
						HTMLMediaElement.prototype.pause.call(video)
						if (played) {
							if (video === all[0]) {
								window.stoppedOn = shown
								behind = 0.0001 - behind
							}
							stands = (shown + 0.5) / 30
							set.call(video, (shown + 1.5) / 30)
						}
					}
					video.play = () => {
						if (stands !== null) {
							set.call(video, stands)
							stands = null
						}
						return HTMLMediaElement.prototype.play.call(video)
					}
				}
			})
			const found = []
			for (let i = 0; i < 6; i++) {
				const [pause] = await pauses(videos, page.locator(timecode), 1)
				found.push({ ...pause, stoppedOn: await page.evaluate(() => window.stoppedOn) })
			}
			expect(found.map((each) => each.named)).toEqual(found.map((each) => each.stoppedOn))
			expect(found.map((each) => each.shown)).toEqual(found.map((each) => each.shown.map(() => each.named)))
		})
	}

	test('I and O while it plays set the Range at the Frames on screen, in the Review view and in Compare', async () => {
		const marks = async (times) => {
			const apart = []
			for (let i = 0; i < 6; i++) {
				await page.keyboard.press('Home')
				await page.keyboard.press('Space')
				const seen = []
				for (const key of ['i', 'o']) {
					await page.waitForTimeout(400 + i * 41)
					await page.keyboard.press(key)
					seen.push(await page.evaluate(() => window.seen))
				}
				const [from, to] = (await times()).match(/\d+:\d+:\d+:\d+/g).map(frameOf)
				apart.push(from - seen[0], to - seen[1])
				await page.keyboard.press('Space')
				await page.keyboard.press('Escape')
			}
			return apart
		}
		await openReview()
		const review = await marks(() => page.locator('.deliver-player__chip-times').innerText())
		expect(average(review), review.join()).toBeLessThan(1.5)
		await openCompare()
		const compare = await marks(() => page.getByRole('button', { name: 'Clear the Range (Esc)' }).getAttribute('title'))
		expect(average(compare), compare.join()).toBeLessThan(1.5)
	})

	test('End goes to the last Frame, and playing out stops there too, in the Review view and in Compare', async () => {
		for (const [open, timecode] of [[openReview, '.deliver-player__timecode'], [openCompare, '.deliver-compare__timecode']]) {
			const video = (await open()).first()
			const named = async () => frameOf(await page.locator(timecode).innerText())
			await page.keyboard.press('End')
			await expect.poll(named).toBe(LAST)
			await expect.poll(() => video.evaluate((element) => window.pictureIn(element))).toBe(LAST)
			await page.keyboard.press('Shift+ArrowLeft')
			await expect.poll(named).toBe(LAST - 10)
			await page.keyboard.press('Space')
			await expect.poll(() => video.evaluate((element) => element.ended)).toBe(true)
			await expect(page.getByRole('button', { name: /^Play \(/ })).toBeVisible()
			expect(await named()).toBe(LAST)
		}
	})

	test('a looped Range up to the last Frame goes round again, in Compare with the other side\'s sound each time', async () => {
		for (const [open, player] of [[openReview, '.deliver-player'], [openCompare, '.deliver-compare']]) {
			await open()
			await page.keyboard.press('End')
			await page.keyboard.press('o')
			for (let i = 0; i < 3; i++) {
				await page.keyboard.press('Shift+ArrowLeft')
			}
			await page.keyboard.press('i')
			await page.keyboard.press(player === '.deliver-compare' ? 'a' : 'r')
			await page.keyboard.press('Space')
			// Where each pass starts, and whose sound it has in Compare
			const passes = await page.evaluate(() => new Promise((resolve) => {
				const video = document.querySelector('.deliver-player__video, .deliver-compare video')
				const found = []
				let last = video.currentTime
				const until = performance.now() + 8000
				const tick = () => {
					if (video.currentTime < last - 0.3) {
						found.push({ from: Math.floor(video.currentTime * 30), side: document.querySelector('.deliver-compare__sound--on kbd')?.textContent })
					}
					last = video.currentTime
					if (found.length === 4 || performance.now() > until) {
						resolve(found)
					} else {
						requestAnimationFrame(tick)
					}
				}
				tick()
			}))
			expect(passes).toHaveLength(4)
			for (const { from } of passes) {
				expect(from).toBeGreaterThanOrEqual(LAST - 31)
				expect(from).toBeLessThan(LAST - 15)
			}
			expect(passes.map((pass) => pass.side)).toEqual(player === '.deliver-compare' ? ['2', '1', '2', '1'] : Array(4).fill(undefined))
			await page.keyboard.press('Space')
		}
	})

	test('while the other quality loads the player keeps its Frame, for a Comment too', async () => {
		let deliver
		const held = new Promise((resolve) => {
			deliver = resolve
		})
		await page.route(/\/api\/v1\/versions\/\d+(\?|$)/, async (route) => {
			const response = await route.fetch()
			const body = await response.json()
			for (const each of body.ocs.data.versions) {
				each.derived.proxy = { ...each.derived.proxy, state: 'ready', url: `${dav}-proxy/coded.webm`, resolution: 180 }
			}
			await route.fulfill({ response, json: body })
		})
		await page.route(/-proxy\/coded\.webm/, async (route) => {
			await held
			await route.continue()
		})
		try {
			const video = await openReview()
			for (let i = 0; i < 5; i++) {
				await page.keyboard.press('Shift+ArrowRight')
			}
			const timecode = page.locator('.deliver-player__timecode')
			await expect(timecode).toContainText('00:00:01:20')
			await page.locator('.deliver-player__quality').click()
			await page.getByRole('menuitemradio', { name: 'Proxy · 180p' }).click()
			await expect(video).toHaveJSProperty('readyState', 0)
			await page.waitForTimeout(500)
			await expect(timecode).toContainText('00:00:01:20')
			await page.locator('.deliver-review__title').click()
			await page.keyboard.press('c')
			await expect(page.locator('.deliver-comments__anchor')).toHaveText(/00:00:01:20/)
			deliver()
			await expect(video).toHaveJSProperty('readyState', 4)
			await expect.poll(() => video.evaluate((element) => window.pictureIn(element))).toBe(50)
			await expect(timecode).toContainText('00:00:01:20')
		} finally {
			deliver()
			await page.unrouteAll({ behavior: 'ignoreErrors' })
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
