import { describe, expect, it } from 'vitest'
import { advance, encodingEta, handOver, holdsTab, passReport, processingFailed, processingOf, proxyLine, settled, statusOf, timeLeft, waitFor, waitingOf } from './uploadStatus.js'

const done = (version) => ({ status: 'done', loaded: 10, size: 10, version })
const derived = (states, fields = {}) => ({ playable: true, derived: { error: null, progress: null, ...Object.fromEntries(Object.entries(states).map(([kind, state]) => [kind, { state }])) }, ...fields })

describe('upload status', () => {
	it('is settled once nothing is queued or running and the server has read the file', () => {
		expect(settled(done({ id: 1 }))).toBe(false)
		expect(settled(done(derived({ proxy: 'running', thumbs: 'ready' })))).toBe(false)
		expect(settled(done(derived({ proxy: 'ready', thumbs: 'failed' })))).toBe(true)
		expect(settled(done(derived({ proxy: 'none' }, { playable: null })))).toBe(false)
		// Audio without ffmpeg: read, but this browser still decodes its Waveform
		expect(settled({ ...done(derived({ waveform: 'none' })), waveform: { progress: 40, state: 'running' } })).toBe(false)
		expect(settled({ ...done(derived({ waveform: 'none' })), waveform: { progress: 100, state: 'ready' } })).toBe(true)
	})

	it('counts a failed kind or a failed probe as failed processing', () => {
		expect(processingFailed(done(derived({ thumbs: 'failed' })))).toBe(true)
		expect(processingFailed(done({ playable: null, derived: { error: 'no ffprobe' } }))).toBe(true)
		expect(processingFailed(done(derived({ thumbs: 'ready' })))).toBe(false)
	})

	it('says how far an upload is, and that a finishing one is in the server\'s hands', () => {
		expect(statusOf({ status: 'uploading', loaded: 5, size: 10 })).toBe('50 %')
		expect(statusOf({ status: 'finishing', loaded: 10, size: 10 })).toBe('Finishing on the server')
		expect(statusOf({ status: 'elsewhere', phase: 'uploading', loaded: 3, size: 10 })).toBe('30 %, in another tab')
		expect(statusOf({ status: 'elsewhere', phase: 'finishing', loaded: 10, size: 10 })).toBe('Finishing on the server')
		expect(statusOf(done(derived({ proxy: 'ready' })))).toBe('Ready')
	})

	it('says the time left as people say it', () => {
		expect(timeLeft(null)).toBe('')
		expect(timeLeft(30)).toBe('less than a minute left')
		expect(timeLeft(3 * 3600 + 120)).toBe('3 h 2 min left')
	})

	it('marks what is made, so it can sit at the end of the status line', () => {
		const lines = processingOf(done(derived({ proxy: 'running', thumbs: 'ready' })))
		expect(lines.map(({ kind, done }) => [kind, done])).toEqual([['proxy', false], ['thumbs', true]])
		const browser = processingOf({ ...done({ id: 1 }), waveform: { progress: 100, state: 'ready' } })
		expect(browser.map(({ kind, done }) => [kind, done])).toEqual([['browser', true]])
		const decoding = processingOf({ ...done({ id: 1 }), waveform: { progress: 40, state: 'running' } })
		expect(decoding.map(({ label, text }) => [label, text])).toEqual([['Waveform', 'Decoding 40 %']])
	})

	it('shows the Proxy this browser makes instead of the server\'s report of it, until it is there', () => {
		const making = { ...done(derived({ proxy: 'running', thumbs: 'none' })), proxy: { progress: 40, state: 'running' } }
		expect(processingOf(making).map(({ kind, text }) => [kind, text])).toEqual([['browserProxy', 'Encoding 40 %']])
		expect(settled(making)).toBe(false)
		// Made while the file goes up or its name is asked for, it waits for the Version
		const waiting = { status: 'failed', error: 'taken', version: null, proxy: { progress: 99, state: 'made' } }
		expect(processingOf(waiting).map(({ text, done }) => [text, done])).toEqual([['Encoded', false]])
		// Once there is a Version it goes up, never back to its last percent; one still being made goes on
		handOver(waiting.proxy)
		expect(processingOf(waiting)[0].text).toBe('Upload 0 %')
		handOver(making.proxy)
		expect(processingOf(making)[0].text).toBe('Encoding 40 %')
		const uploading = { ...done(derived({ proxy: 'none' })), proxy: { progress: 10, state: 'uploading' } }
		expect(processingOf(uploading)[0].text).toBe('Upload 10 %')
		expect(processingOf(uploading)[0].label).toBe('Proxy')
		expect(settled(uploading)).toBe(false)
		const handing = { ...done(derived({ proxy: 'none' })), proxy: { progress: 100, state: 'handing' } }
		expect(processingOf(handing)[0].text).toBe('Finishing on the server')
		expect(settled(handing)).toBe(false)
		const failed = { ...done(derived({ proxy: 'none' })), proxy: { state: 'failed', error: 'No room' } }
		expect(processingOf(failed)[0].text).toBe('No room')
		const there = { ...done(derived({ proxy: 'ready' })), proxy: { progress: 100, state: 'ready' } }
		expect(processingOf(there).map(({ kind }) => kind)).toEqual(['proxy'])
		expect(settled(there)).toBe(true)
	})

	it('shows the Thumbnail Strip and Waveform this browser makes beside ffmpeg as its pass, and ffmpeg\'s Proxy as queued (ADR 0023)', () => {
		const making = { ...done(derived({ proxy: 'queued', thumbs: 'queued', waveform: 'queued' })), proxy: { progress: 40, state: 'running', proxy: false, thumbs: true, waveform: true } }
		expect(processingOf(making).map(({ kind, text }) => [kind, text])).toEqual([['browserProxy', 'Encoding 40 %'], ['proxy', 'Waiting, starts with the next background job']])
		const handedIn = { ...making, version: derived({ proxy: 'queued', thumbs: 'ready', waveform: 'ready' }), proxy: { progress: 100, state: 'ready', proxy: false, thumbs: true, waveform: true } }
		expect(processingOf(handedIn).map(({ kind, done }) => [kind, done])).toEqual([['browserProxy', true], ['waveform', true], ['proxy', false], ['thumbs', true]])
	})
})

describe('passReport', () => {
	it('reports the Proxy while it is made or uploaded', () => {
		expect(passReport({ state: 'running', proxy: true })).toBe('proxy')
		expect(passReport({ state: 'uploading', proxy: true })).toBe('proxy')
	})

	it('reports the pass until all of it is handed in, also after its Proxy', () => {
		expect(passReport({ state: 'running', proxy: false })).toBe('pass')
		expect(passReport({ state: 'handing', proxy: false })).toBe('pass')
		// The Proxy is in, the Scrub Proxy goes up and the Thumbnail Strip and Waveform come next
		expect(passReport({ state: 'handing', proxy: true })).toBe('pass')
		// The Proxy failed or was taken over: the rest still goes in
		expect(passReport({ state: 'failed', proxy: true })).toBe('pass')
		expect(passReport({ state: 'stopped', proxy: true })).toBe('pass')
	})

	it('reports the pass alone while a Proxy is made in place of an Outdated one, which plays on (ADR 0020)', () => {
		expect(passReport({ state: 'running', proxy: true, again: true })).toBe('pass')
		expect(passReport({ state: 'uploading', proxy: true, again: true })).toBe('pass')
	})
})

describe('holdsTab', () => {
	it('holds the tab for what only this browser makes, not for a pass beside ffmpeg (ADR 0023)', () => {
		expect(holdsTab({ state: 'running', proxy: true, thumbs: true }, false)).toBe(true)
		expect(holdsTab({ state: 'handing', proxy: false, thumbs: true }, true)).toBe(false)
		// A Proxy by hand goes up with ffmpeg too
		expect(holdsTab({ state: 'uploading', progress: 10 }, true)).toBe(true)
		expect(holdsTab({ state: 'ready', thumbs: true }, false)).toBe(false)
		expect(holdsTab(undefined, false)).toBe(false)
	})
})

describe('proxyLine', () => {
	it('names the phase after "Proxy", and says nothing without one', () => {
		expect(proxyLine({ state: 'running', progress: 40 })).toBe('Proxy: Encoding 40 %')
		expect(proxyLine({ state: 'checking' })).toBeNull()
		expect(proxyLine(undefined)).toBeNull()
	})

	it('names a pass without a Proxy after the derived media, and one taken over as stopped (#168)', () => {
		expect(proxyLine({ state: 'running', progress: 40, proxy: false })).toBe('Derived media: Encoding 40 %')
		expect(proxyLine({ state: 'stopped', proxy: true })).toBe('Proxy: Stopped')
	})
})

describe('encodingEta', () => {
	const since = 1_000_000
	const at = (progress, seconds) => encodingEta({ progress, since }, since + seconds * 1000)
	it('says nothing at 0 %, early or without a start', () => {
		expect(at(0, 30)).toBeNull()
		expect(at(2, 30)).toBeNull()
		expect(at(40, 3)).toBeNull()
		expect(encodingEta({ progress: 40 }, since)).toBeNull()
	})
	it('extrapolates a steady pace', () => {
		expect(at(40, 120)).toBe(180)
		expect(at(10, 10)).toBe(90)
	})
	it('says nothing at 99 %, and counts a second pass from its own start', () => {
		expect(at(99, 300)).toBeNull()
		expect(encodingEta({ progress: 50, since: since + 290_000 }, since + 300_000)).toBe(10)
	})
	it('is part of the running phase only', () => {
		// Off the minute boundary, so the milliseconds until proxyLine reads the clock do not round it up
		expect(proxyLine({ state: 'running', progress: 40, since: Date.now() - 100_000 })).toBe('Proxy: Encoding 40 % · 3 minutes left')
	})
})

describe('advance', () => {
	it('starts the estimate with the first report, also at 0, and keeps it on a repeated percent', () => {
		const status = { progress: 0 }
		advance(status, 0, 100)
		expect(status).toEqual({ progress: 0, since: 100 })
		advance(status, 0, 200)
		advance(status, 30, 300)
		advance(status, 30, 400)
		expect(status).toEqual({ progress: 30, since: 100 })
	})
	it('starts it again when the percent drops, for the second pass', () => {
		const status = { progress: 0 }
		advance(status, 80, 100)
		advance(status, 5, 900)
		expect(status).toEqual({ progress: 5, since: 900 })
	})

	it('says what queued derived media wait for, by how the server runs ffmpeg (#328)', () => {
		const mode = (name) => ({ mode: name, lastRunSecondsAgo: null, interval: null, loadedAt: 0 })
		expect(waitFor(mode('ajax'))).toBe('Waiting for ffmpeg, which runs only while someone has a Nextcloud page open')
		expect(waitFor(mode('webcron'))).toBe('Waiting for the next ffmpeg run, when the webcron service calls in')
		expect(waitFor(mode('worker'))).toBe('Waiting for ffmpeg, starts in a moment')
		expect(waitFor(null)).toBeNull()

		const ajax = mode('ajax')
		const queued = done(derived({ proxy: 'running', thumbs: 'queued' }))
		expect(processingOf(queued, ajax).find((line) => line.kind === 'thumbs').text).toBe(waitFor(ajax))
		expect(statusOf(done(derived({}, { playable: null })), ajax)).toBe(`Uploaded · ${waitFor(ajax)}`)
		// Without ffmpeg the browser makes them, and the words stay as they were
		expect(processingOf(queued).find((line) => line.kind === 'thumbs').text).toBe('Waiting, starts with the next background job')
		expect(statusOf(done(derived({}, { playable: null })))).toBe('Uploaded, waiting for the server to read it. That starts with the next background job.')
	})

	it('takes how often cron runs from its last two turns at the queue, and says when it seems to have stopped (#328)', () => {
		const cron = (lastRunSecondsAgo, interval = null, running = false, lastTurnSecondsAgo = lastRunSecondsAgo) => ({ mode: 'cron', lastRunSecondsAgo, lastTurnSecondsAgo, interval, running, loadedAt: 1_000_000 })
		expect(waitFor(cron(120, 300), 1_000_000)).toBe('Waiting for the next ffmpeg run by cron (about every 5 min, next in about 3 min)')
		// The page has been open for two minutes since
		expect(waitFor(cron(120, 300), 1_120_000)).toBe('Waiting for the next ffmpeg run by cron (about every 5 min, next in about 1 min)')
		// A turn it missed: the next falls on the same beat
		expect(waitFor(cron(420, 300), 1_000_000)).toBe('Waiting for the next ffmpeg run by cron (about every 5 min, next in about 3 min)')
		// A run that ended 20 s ago after four minutes of queue work: the next turn comes 5 min after this one started
		expect(waitFor(cron(20, 300, false, 270), 1_000_000)).toBe('Waiting for the next ffmpeg run by cron (about every 5 min, next in about 1 min)')
		expect(waitFor(cron(30, 60), 1_000_000)).toBe('Waiting for the next ffmpeg run by cron (about every 1 min, next in about 1 min)')
		// Only one turn seen: when it was
		expect(waitFor(cron(600), 1_000_000)).toBe('Waiting for the next ffmpeg run by cron (last cron run 10 min ago)')
		// Long past three turns, or an hour after the only one
		expect(waitFor(cron(1200, 300), 1_000_000)).toBe('Waiting for ffmpeg, but cron seems not to run (last cron run 20 min ago)')
		expect(waitFor(cron(5400), 1_000_000)).toBe('Waiting for ffmpeg, but cron seems not to run (last cron run 90 min ago)')
		expect(waitFor(cron(null), 1_000_000)).toBe('Waiting for ffmpeg, but cron seems not to run')
		// The page knows only the runs before it loaded: open for 14 minutes it keeps the beat, not a verdict
		expect(waitFor(cron(120, 300), 1_840_000)).toBe('Waiting for the next ffmpeg run by cron (about every 5 min, next in about 4 min)')
		// A job running on the server moves the queue, however long since cron came to it
		expect(waitFor(cron(1800, 300, true), 1_000_000)).toBe('Waiting for the next ffmpeg run by cron (about every 5 min, next in about 5 min)')
	})

	it('names in the Review view what waits for ffmpeg, and nothing while none does (#328)', () => {
		const ajax = { mode: 'ajax', lastRunSecondsAgo: null, interval: null, loadedAt: 0 }
		const version = derived({ proxy: 'queued', thumbs: 'running', waveform: 'queued' })
		expect(waitingOf(version, ajax)).toBe(`Proxy, Waveform: ${waitFor(ajax)}`)
		expect(waitingOf(version, null)).toBeNull()
		expect(waitingOf(derived({ thumbs: 'running' }), ajax)).toBeNull()
		expect(waitingOf(derived({}, { playable: null }), ajax)).toBe(waitFor(ajax))
		expect(waitingOf(derived({ thumbs: 'queued' }, { state: 'missing' }), ajax)).toBeNull()
		// What this tab's pass makes beside ffmpeg waits for nothing (ADR 0023)
		const pass = { state: 'running', proxy: false, thumbs: true, waveform: true }
		expect(waitingOf(derived({ proxy: 'queued', thumbs: 'queued', waveform: 'queued' }), ajax, pass)).toBe(`Proxy: ${waitFor(ajax)}`)
	})
})
