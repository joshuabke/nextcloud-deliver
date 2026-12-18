/**
 * The App Store screenshots (docs/screenshots/; review.png is the README's
 * banner), all 2880×1500 (1440×750 at device scale 2), taken from the dev instance with
 * footage from Tears of Steel, (CC) Blender Foundation | mango.blender.org.
 *
 * node dev/screenshots.mjs
 *
 * Needs `make up`, ffmpeg, and the headless browser the e2e tests use
 * (DELIVER_CDP, DELIVER_BROWSER_URL as there). Recreates the users sarah and
 * leo on every run, so their files and Projects start clean, and enables the
 * Movie preview provider for the stills on the tiles. Their old Projects stay
 * until the hourly scan purges them, so between runs reset the instance
 * (`make down`, delete docker/, `make up`). Nothing is played aloud: the
 * shots pause wherever a click would start playback. Shrink the PNGs before
 * committing them: `pngquant --quality=80-98 --ext .png --force *.png` and
 * `oxipng -o 4 --strip safe *.png` (both in Alpine's packages).
 *
 * chromedp/headless-shell carries only DejaVu, and no emoji: copy Noto Sans,
 * Noto Sans Mono and Noto Color Emoji (github.com/google/fonts, ofl/) into
 * its /usr/share/fonts and restart it, or the shots look off and Reactions
 * show as boxes.
 */
import { chromium, request } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'

const URL = process.env.DELIVER_TEST_URL ?? 'http://localhost:8080'
const BROWSER_URL = process.env.DELIVER_BROWSER_URL ?? URL
const CDP = process.env.DELIVER_CDP ?? 'http://127.0.0.1:9222'
const ADMIN = { username: 'admin', password: process.env.DELIVER_TEST_PASSWORD ?? 'adminadmin123', send: 'always' }
const MEDIA = process.env.DELIVER_SHOTS_MEDIA ?? '/tmp/deliver-shots-media'
const OUT = new globalThis.URL('../docs/screenshots/', import.meta.url).pathname
const FILM = 'https://download.blender.org/demo/movies/ToS/tears_of_steel_720p.mov'
const OCS = { 'OCS-APIREQUEST': 'true', Accept: 'application/json' }
const API = '/ocs/v2.php/apps/deliver/api/v1'
/** Every shot in CSS px, as the README's banner: a laptop's window, 2880×1500 at device scale 2 */
const FRAME = { width: 1440, height: 750 }
/** An iPhone 16 Pro, upright */
const PHONE = { width: 393, height: 852 }

const USERS = {
	sarah: { name: 'Sarah Chen', password: 'shots-' + randomBytes(12).toString('hex') },
	leo: { name: 'Leo Park', password: 'shots-' + randomBytes(12).toString('hex') },
}

/** file name: [start in the film, seconds, extra ffmpeg arguments] */
const CLIPS = {
	'TOS_0405_closeup_v1.webm': [396, 16, ['-vf', 'eq=contrast=0.72:saturation=0.5:brightness=0.05']],
	'TOS_0405_closeup_v2.webm': [396, 16, []],
	'TOS_0030_bridge_v1.webm': [24, 20, []],
	'TOS_0050_console_v1.webm': [46, 10, []],
	'TOS_0150_sniper_v1.webm': [146, 10, []],
	'TOS_0450_drone_v1.webm': [446, 10, []],
	'TOS_0520_canal_v1.webm': [516, 10, []],
	'TOS_0195_lab_v1.webm': [190, 20, []],
	'TOS_0090_scope_v1.webm': [84, 16, []],
	'TOS_0310_rooftop_establishing_wide_dusk_sky_replacement_cleanup_regrade_v1.webm': [300, 12, []],
}

/** Three minutes of the film's mix, quiet at first, then the battle's score and blasts; v2 is its master at −14 LUFS */
const MIX = { start: 380, seconds: 180, v1: 'TOS_reel3_final_mix_v1.wav', v2: 'TOS_reel3_final_mix_v2.wav' }

/** Cuts the clips from the film, once: WebM, because the headless browser has no H.264 */
function media() {
	mkdirSync(MEDIA, { recursive: true })
	const film = join(MEDIA, 'tos720.mov')
	if (!existsSync(film)) {
		execFileSync('curl', ['-fsSL', '-o', film, FILM], { stdio: 'inherit' })
	}
	const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args])
	for (const [name, [start, seconds, extra]] of Object.entries(CLIPS)) {
		if (!existsSync(join(MEDIA, name))) {
			ffmpeg('-ss', start, '-t', seconds, '-i', film, ...extra, '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', '-b:v', '1500k', '-c:a', 'libopus', '-b:a', '96k', join(MEDIA, name))
		}
	}
	if (!existsSync(join(MEDIA, 'TOS_mix_stereo.wav'))) {
		ffmpeg('-ss', '30', '-t', '45', '-i', film, '-vn', '-ac', '2', '-ar', '48000', join(MEDIA, 'TOS_mix_stereo.wav'))
	}
	if (!existsSync(join(MEDIA, MIX.v1))) {
		ffmpeg('-ss', MIX.start, '-t', MIX.seconds, '-i', film, '-vn', '-ac', '2', '-ar', '48000', join(MEDIA, MIX.v1))
	}
	if (!existsSync(join(MEDIA, MIX.v2))) {
		ffmpeg('-i', join(MEDIA, MIX.v1), '-af', 'loudnorm=I=-14:TP=-1:LRA=11', '-ar', '48000', join(MEDIA, MIX.v2))
	}
	if (!existsSync(join(MEDIA, 'TOS_poster_still.png'))) {
		ffmpeg('-ss', '409', '-i', film, '-frames:v', '1', join(MEDIA, 'TOS_poster_still.png'))
	}
}

/**
 * @param {Response|import('@playwright/test').APIResponse} response - an OCS answer
 * @return {Promise<object>} its data, or an error with the body
 */
async function ocs(response) {
	if (!response.ok()) {
		throw new Error(`${response.status()} ${response.url()}: ${await response.text()}`)
	}
	return (await response.json()).ocs?.data
}

/** Sarah and Leo, fresh, in English */
async function users() {
	const admin = await request.newContext({ baseURL: URL, httpCredentials: ADMIN, extraHTTPHeaders: OCS })
	for (const [id, { name, password }] of Object.entries(USERS)) {
		await admin.delete(`/ocs/v2.php/cloud/users/${id}?format=json`)
		await ocs(await admin.post('/ocs/v2.php/cloud/users?format=json', { form: { userid: id, password, displayName: name } }))
		await ocs(await admin.put(`/ocs/v2.php/cloud/users/${id}?format=json`, { form: { key: 'language', value: 'en' } }))
		await ocs(await admin.put(`/ocs/v2.php/cloud/users/${id}?format=json`, { form: { key: 'locale', value: 'en_US' } }))
	}
	await admin.dispose()
}

/** @param {string} id - user id */
async function as(id) {
	return request.newContext({ baseURL: URL, httpCredentials: { username: id, password: USERS[id].password, send: 'always' }, extraHTTPHeaders: OCS })
}

/**
 * @param {import('@playwright/test').APIRequestContext} api - as the owner
 * @param {string} path - folder below the user's root
 * @return {Promise<number>} its file id
 */
async function fileId(api, path) {
	const response = await api.fetch(`/remote.php/dav/files/sarah/${path}`, {
		method: 'PROPFIND',
		headers: { Depth: '0', 'Content-Type': 'application/xml' },
		data: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><oc:fileid/></d:prop></d:propfind>',
	})
	return Number(/<oc:fileid>(\d+)<\/oc:fileid>/.exec(await response.text())[1])
}

/** Three Projects of Sarah's, shared with Leo, with Comments on video and on sound, Approvals and a Reviewer */
async function seed() {
	const sarah = await as('sarah')
	const put = (path, file) => sarah.fetch(`/remote.php/dav/files/sarah/${path}`, { method: 'PUT', data: readFileSync(join(MEDIA, file)) })
	const folders = { cut: 'Tears of Steel', trailer: 'Tears of Steel – Trailer', sound: 'Tears of Steel – Sound' }
	for (const folder of Object.values(folders)) {
		await sarah.fetch(`/remote.php/dav/files/sarah/${encodeURIComponent(folder)}`, { method: 'MKCOL' })
		await ocs(await sarah.post('/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json', {
			form: { path: `/${folder}`, shareType: 0, shareWith: 'leo', permissions: 31 },
		}))
	}
	const cut = encodeURIComponent(folders.cut)
	const sound = encodeURIComponent(folders.sound)
	for (const file of ['TOS_0030_bridge_v1.webm', 'TOS_0050_console_v1.webm', 'TOS_0090_scope_v1.webm', 'TOS_0150_sniper_v1.webm', 'TOS_0195_lab_v1.webm', 'TOS_0310_rooftop_establishing_wide_dusk_sky_replacement_cleanup_regrade_v1.webm', 'TOS_0405_closeup_v1.webm', 'TOS_0450_drone_v1.webm', 'TOS_0520_canal_v1.webm']) {
		await put(`${cut}/${file}`, file)
	}
	await put(`${cut}/TOS_poster_still.png`, 'TOS_poster_still.png')
	await put(`${sound}/${MIX.v1}`, MIX.v1)
	await put(`${encodeURIComponent(folders.trailer)}/TOS_trailer_v1.webm`, 'TOS_0195_lab_v1.webm')

	const enable = async (folder) => ocs(await sarah.post(`${API}/projects?format=json`, { data: { folderId: await fileId(sarah, encodeURIComponent(folder)), autoIntake: true } }))
	const mixing = await enable(folders.sound)
	const trailer = await enable(folders.trailer)
	const project = await enable(folders.cut)
	const leo = await as('leo')
	const comment = async (api, version, fields) => ocs(await api.post(`${API}/versions/${version.id}/comments?format=json`, { data: fields }))
	const react = async (api, { id }, emoji) => ocs(await api.put(`${API}/comments/${id}/reactions?format=json`, { data: { emoji } }))
	const tree = async (of = project) => (await ocs(await sarah.get(`${API}/projects/${of.id}?format=json`))).assets
	const [flat] = (await tree()).find((a) => a.name === 'TOS_0405_closeup').versions
	await comment(leo, flat, { inFrame: 24, body: 'Flat log plate, grade pending.' })
	// The graded cut arrives later and stacks onto the flat one; only the newest takes Comments
	await put(`${cut}/TOS_0405_closeup_v2.webm`, 'TOS_0405_closeup_v2.webm')
	const assets = await tree()
	const asset = (name) => assets.find((a) => a.name === name)
	const closeup = asset('TOS_0405_closeup')
	const graded = closeup.versions.find((v) => v.id !== flat.id)

	// Frames of the close-up: the arm 0–71, the lab 96–191 and 312–384, the hologram 192–300
	await comment(sarah, graded, {
		inFrame: 30,
		body: 'Arm needs more motion blur on the way up.',
		annotation: [{ tool: 'arrow', color: '#ff3b30', points: [[0.92, 0.88], [0.7, 0.5]] }],
	})
	await comment(leo, graded, { inFrame: 130, body: 'Skin tones sit well now, much better than v1.' })
	const first = await comment(leo, graded, {
		inFrame: 210,
		outFrame: 290,
		body: 'Hologram text drifts against the background here, needs a tighter track.',
		annotation: [{ tool: 'box', color: '#ffcc00', points: [[0.45, 0.2], [0.89, 0.6]] }],
	})
	await comment(sarah, graded, { inFrame: 210, body: 'Agreed, I\'ll send it back to VFX with the new plate.', parentId: first.id })
	await react(leo, first, '👍')
	// One about the whole Asset, at the top of the list, and one among the Members that the client never sees
	await comment(leo, graded, { inFrame: null, body: 'Overall the grade is there, only the VFX notes are left.' })
	await comment(sarah, graded, { inFrame: 150, body: 'Budget allows one more VFX round on this shot.', internal: true })
	// Due in a few days, whenever the shots are taken
	const inDays = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10)
	await ocs(await sarah.put(`${API}/assets/${closeup.id}?format=json`, { data: { dueDate: inDays(3) } }))
	await ocs(await sarah.put(`${API}/assets/${asset('TOS_0195_lab').id}?format=json`, { data: { dueDate: inDays(8) } }))
	await ocs(await leo.put(`${API}/versions/${asset('TOS_0030_bridge').versions[0].id}/approval?format=json`, { data: { status: 'approved' } }))
	await comment(leo, asset('TOS_0090_scope').versions[0], { inFrame: 60, body: 'Scope reticle flickers for two frames.' })

	// The mix: a note on the first pass, then the master stacks onto it and takes the notes on sound.
	// Probed first, as sound counts its Frames at its own rate, not the Project's
	worker()
	const [quiet] = (await tree(mixing)).find((a) => a.name === 'TOS_reel3_final_mix').versions
	const { fps } = (await ocs(await sarah.get(`${API}/versions/${quiet.id}?format=json`))).versions.find((v) => v.id === quiet.id)
	const at = (seconds) => Math.round(seconds * fps.num / fps.den)
	await comment(leo, quiet, { inFrame: at(30), body: 'Runs hot and peaks over 0 dBTP, master it to −14 LUFS.' })
	await put(`${sound}/${MIX.v2}`, MIX.v2)
	const master = (await tree(mixing)).find((a) => a.name === 'TOS_reel3_final_mix').versions.find((v) => v.id !== quiet.id)
	await comment(leo, master, { inFrame: at(21), body: 'Dialogue gets lost under the score here.' })
	await comment(sarah, master, { inFrame: at(33), body: 'Hold the swell until the door blows.' })
	const blasts = await comment(leo, master, {
		inFrame: at(44),
		outFrame: at(53),
		body: 'The blasts pump the limiter, pull them back by 2 dB.',
	})
	await comment(sarah, master, { inFrame: at(44), body: 'On it, new pass tonight.', parentId: blasts.id })
	await react(sarah, blasts, '👍')
	await react(leo, blasts, '🔥')
	await comment(sarah, master, { inFrame: at(62), body: 'Room tone jumps at the cut.' })
	await comment(leo, master, { inFrame: at(71), body: 'Love how the score drops out here.' })
	await comment(sarah, master, { inFrame: at(128), body: 'Ending rings a little long.' })

	// A Review Link for the client, and her own Personal Link
	const link = await ocs(await sarah.post(`${API}/projects/${project.id}/links?format=json`))
	await ocs(await sarah.put(`${API}/links/${link.id}?format=json`, { data: {
		label: 'Reel 3 – grade and VFX',
		description: 'The graded cut of reel 3 with the first VFX shots. Please leave your notes by Friday.',
	} }))
	const reviewer = await ocs(await sarah.post(`${API}/links/${link.id}/reviewers?format=json`, { data: { name: 'Ines Visser' } }))
	const client = await request.newContext({ baseURL: URL })
	const personal = new globalThis.URL(reviewer.link ?? reviewer.personalLink)
	await client.get(personal.pathname + personal.search)
	const token = personal.pathname.split('/').pop()
	const pub = (path, data, method = 'post') => client[method](`/apps/deliver/s/${token}/api${path}`, { data })
	const asked = await pub(`/versions/${graded.id}/comments`, { inFrame: 312, outFrame: 380, body: 'Can we hold on his reaction a little longer before the cut?' })
	if (!asked.ok()) {
		throw new Error(`Reviewer comment: ${asked.status()} ${await asked.text()}`)
	}
	await pub(`/versions/${graded.id}/approval`, { status: 'changes' }, 'put')

	await Promise.all([sarah.dispose(), leo.dispose(), client.dispose()])
	return { project, graded, trailer, quiet, master, personal: personal.pathname + personal.search }
}

/** @param {...string} args - for occ in the dev instance */
function occ(...args) {
	execFileSync('docker', ['compose', 'exec', '-T', '-u', 'www-data', 'nextcloud', 'php', 'occ', ...args], { stdio: 'inherit' })
}

/** Stills of videos on Project tiles and cards: Nextcloud's Movie preview provider, beside the image ones it replaces */
function previews() {
	const providers = ['PNG', 'JPEG', 'GIF', 'Movie']
	providers.forEach((provider, i) => occ('config:system:set', 'enabledPreviewProviders', String(i), '--value', `OC\\Preview\\${provider}`))
}

/** Derived media for everything just uploaded, before the browser looks; loudness comes after the rest, so twice */
function worker() {
	occ('deliver:worker', '--once')
	occ('deliver:worker', '--once')
}

/**
 * @param {import('@playwright/test').Page} page - a Review or Compare view
 * @param {import('@playwright/test').Locator} anchor - a Comment's place, clicked to stand on it
 */
async function standOn(page, anchor) {
	await anchor.click()
	// Silent: whatever the click started stops before the shot
	await page.evaluate(() => document.querySelectorAll('video, audio').forEach((media) => media.pause()))
}

/**
 * The four phone screens side by side on the background of the desktop shots
 *
 * @param {import('@playwright/test').Page} page - logged in, for Nextcloud's background
 * @param {string[]} files - four PNGs at PHONE size and device scale 3
 * @param {string} path - where the picture goes, at FRAME's size
 */
async function collage(page, files, path) {
	await page.goto('/apps/deliver/')
	const background = await page.evaluate(() => {
		const style = getComputedStyle(document.body)
		return `${style.backgroundColor} ${style.backgroundImage} center / cover no-repeat`
	})
	const height = FRAME.height - 2 * 48
	const width = Math.round(height * PHONE.width / PHONE.height)
	const screens = files.map((file) => `<img src="data:image/png;base64,${readFileSync(file).toString('base64')}">`).join('')
	await page.setViewportSize(FRAME)
	await page.setContent(`<!doctype html><style>
		body { margin: 0; width: ${FRAME.width}px; height: ${FRAME.height}px; background: ${background};
			display: flex; align-items: center; justify-content: space-evenly; }
		img { width: ${width}px; height: ${height}px; border-radius: 28px; box-shadow: 0 8px 32px rgb(0 0 0 / 0.35); }
	</style>${screens}`)
	await page.waitForLoadState('networkidle')
	await page.screenshot({ path })
}

/**
 * @param {object} seeded - what seed() made
 * @param {{id: number}} seeded.project - the cut's Project
 * @param {{id: number}} seeded.graded - the close-up's v2
 * @param {{id: number}} seeded.trailer - the trailer's Project, for the uploads
 * @param {{id: number}} seeded.quiet - the mix's v1
 * @param {{id: number}} seeded.master - the mix's v2
 * @param {string} seeded.personal - Ines's Personal Link, path and query
 */
async function shoot({ project, graded, trailer, quiet, master, personal }) {
	mkdirSync(OUT, { recursive: true })
	const browser = await chromium.connectOverCDP(CDP)
	const desktop = await browser.newContext({ baseURL: BROWSER_URL, viewport: FRAME, deviceScaleFactor: 2 })
	const page = await desktop.newPage()
	await page.goto('/index.php/login')
	await page.locator('#user').fill('sarah')
	await page.locator('#password').fill(USERS.sarah.password)
	await page.getByRole('button', { name: 'Log in', exact: true }).click()
	await page.waitForURL(/apps|dashboard/)
	// Sarah's session, before the desktop changes how her Projects look
	const session = await desktop.storageState()

	const settle = () => page.waitForTimeout(1500)
	// The README's banner too: a Range with a Drawing, a Reply and a Reaction, the Waveform in the bar under the picture
	await page.goto(`/apps/deliver/versions/${graded.id}`)
	await standOn(page, page.locator('.deliver-comment', { hasText: 'Hologram' }).locator('.deliver-comment__anchor').first())
	// The Internal Comment above it at the top of the list
	await page.locator('.deliver-comment', { hasText: 'Budget' }).evaluate((comment) => comment.scrollIntoView({ block: 'start' }))
	await settle()
	await page.screenshot({ path: join(OUT, 'review.png') })

	// Sound: the scrolling Waveform a minute wide, its Comments' circles on it
	await page.goto(`/apps/deliver/versions/${master.id}`)
	await page.locator('.deliver-wave__step', { hasText: '1 min' }).click()
	await standOn(page, page.locator('.deliver-comment', { hasText: 'blasts' }).locator('.deliver-comment__anchor').first())
	await page.locator('.deliver-comment', { hasText: 'swell' }).evaluate((comment) => comment.scrollIntoView({ block: 'start' }))
	await settle()
	await page.screenshot({ path: join(OUT, 'audio.png') })

	// Two masters of the mix on the A/B switch, their Waveforms and their loudness
	await page.goto(`/apps/deliver/compare/${quiet.id}/${master.id}`)
	await page.locator('.deliver-compare__sound').nth(1).click()
	await standOn(page, page.locator('.deliver-compare-view__anchor').nth(2))
	await settle()
	await page.screenshot({ path: join(OUT, 'compare.png') })

	// Two rows of medium cards by name, the display options open over the first; a long name cut before its end
	await page.goto(`/apps/deliver/projects/${project.id}`)
	await page.getByRole('button', { name: 'Latest activity' }).click()
	await page.getByText('Name', { exact: true }).click()
	await page.getByRole('button', { name: 'Display options' }).click()
	const display = page.getByRole('dialog', { name: 'Display options' })
	await display.getByText('Grid', { exact: true }).click()
	await display.getByText('M', { exact: true }).click()
	await settle()
	await page.screenshot({ path: join(OUT, 'project.png') })

	// The close-up's Review Record, as it prints: each Comment with its Frame and Drawing
	await page.goto(`/apps/deliver/versions/${graded.id}/record`)
	await page.waitForFunction(() => document.querySelector('.deliver-record__toolbar button:not([disabled])') !== null && !document.querySelector('.deliver-record__toolbar button[disabled]'))
	await settle()
	await page.screenshot({ path: join(OUT, 'record.png') })

	// The Review Link as the client sees it, in the Project's Branding: a logo, the accent and a tinted background (no grain, which no PNG shrinks)
	const logo = await desktop.newPage()
	await logo.setViewportSize({ width: 560, height: 120 })
	await logo.setContent(`<!doctype html><style>
		body { margin: 0; height: 120px; display: flex; align-items: center; gap: 22px; color: #fff;
			font: 600 56px 'Noto Sans', sans-serif; letter-spacing: 0.14em; }
		i { width: 44px; height: 44px; border-radius: 50%; background: #ff8a3d; }
	</style><i></i>NORTHLIGHT`)
	const mark = await logo.screenshot({ omitBackground: true })
	await logo.close()
	const sarah = await as('sarah')
	await ocs(await sarah.put(`${API}/projects/${project.id}?format=json`, {
		data: { theme: 'dark', accent: '#ff8a3d', background: ['#0e3a4c', '#ff8a3d'], tint: 60, grain: 0 },
	}))
	await ocs(await sarah.post(`${API}/projects/${project.id}/logo?format=json`, {
		multipart: { file: { name: 'northlight.png', mimeType: 'image/png', buffer: mark } },
	}))
	await sarah.dispose()
	const client = await browser.newContext({ baseURL: BROWSER_URL, viewport: FRAME, deviceScaleFactor: 2 })
	const landing = await client.newPage()
	await landing.goto(personal)
	// Medium cards in landscape, filled with their stills
	const asList = landing.getByRole('button', { name: 'Show the Assets as a list' })
	if (await asList.getAttribute('aria-pressed') === 'true') {
		await asList.click()
	}
	await landing.getByRole('button', { name: 'Display options' }).click()
	const look = landing.getByRole('dialog', { name: 'Display options' })
	await look.getByText('Landscape', { exact: true }).click()
	await look.getByText('Fill', { exact: true }).click()
	await landing.keyboard.press('Escape')
	// The popover hands the focus back to its button once it is closed
	await landing.waitForTimeout(500)
	await landing.evaluate(() => document.activeElement?.blur())
	await landing.mouse.move(0, 0)
	await landing.waitForLoadState('networkidle')
	await landing.waitForTimeout(2000)
	await landing.screenshot({ path: join(OUT, 'link.png') })
	await client.close()

	// The Uploads dialog: two files uploaded and processed, the third on its way on a slow line
	await page.goto(`/apps/deliver/projects/${trailer.id}`)
	await page.getByRole('button', { name: 'Upload' }).click()
	const pick = (files) => page.locator('.deliver-uploads input[type=file]').setInputFiles(files.map(([name, file]) => ({
		name,
		mimeType: name.endsWith('.wav') ? 'audio/wav' : 'video/webm',
		buffer: readFileSync(join(MEDIA, file)),
	})))
	await pick([['TOS_trailer_v2.webm', 'TOS_0030_bridge_v1.webm'], ['TOS_trailer_mix.wav', 'TOS_mix_stereo.wav']])
	await page.locator('.deliver-uploads__summary').waitFor({ state: 'detached' })
	worker()
	const cdp = await desktop.newCDPSession(page)
	await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 20, downloadThroughput: -1, uploadThroughput: 300 * 1024 })
	await pick([['TOS_teaser_v1.webm', 'TOS_0195_lab_v1.webm'], ['TOS_teaser_v1_alt.webm', 'TOS_0090_scope_v1.webm']])
	await page.waitForTimeout(7000)
	await page.screenshot({ path: join(OUT, 'uploads.png') })
	await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })

	// An iPhone as Nextcloud accepts it, with Sarah's session
	const phone = await browser.newContext({
		baseURL: BROWSER_URL,
		storageState: session,
		viewport: PHONE,
		deviceScaleFactor: 3,
		isMobile: true,
		hasTouch: true,
		userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',
	})
	const mobile = await phone.newPage()
	const screens = [1, 2, 3, 4].map((n) => join(MEDIA, `phone-${n}.png`))
	const still = () => mobile.waitForTimeout(2000)

	// A Project, as a list
	await mobile.goto(`/apps/deliver/projects/${project.id}`)
	await still()
	await mobile.screenshot({ path: screens[0] })

	// The Review view upright: the Waveform in the bar, the Comment list halfway up, standing on the hologram
	await mobile.goto(`/apps/deliver/versions/${graded.id}`)
	await mobile.locator('.deliver-layout__grabber').tap()
	await mobile.locator('.deliver-comment', { hasText: 'Hologram' }).locator('.deliver-comment__anchor').first().tap()
	await mobile.evaluate(() => document.querySelectorAll('video, audio').forEach((media) => media.pause()))
	await still()
	await mobile.screenshot({ path: screens[1] })

	// An Asset's menu as a sheet from below
	await mobile.goto(`/apps/deliver/projects/${project.id}`)
	await mobile.getByRole('button', { name: 'Actions for TOS_0405_closeup' }).tap()
	await still()
	await mobile.screenshot({ path: screens[2] })

	// The display sheet, over the cards in two columns
	await mobile.goto(`/apps/deliver/projects/${project.id}`)
	await mobile.getByRole('button', { name: 'Display options' }).tap()
	await mobile.locator('.deliver-display-sheet__layout-option', { hasText: 'Grid' }).tap()
	await still()
	await mobile.screenshot({ path: screens[3] })

	await collage(page, screens, join(OUT, 'phone.png'))
	await browser.close()
}

media()
previews()
await users()
const seeded = await seed()
worker()
await shoot(seeded)
process.stdout.write(`Screenshots in ${OUT}\n`)
