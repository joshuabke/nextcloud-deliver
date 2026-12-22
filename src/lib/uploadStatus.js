/**
 * What the Uploads dialog says about an upload and its derived media
 * (stories 133–140), free of the store so Vitest can check it.
 */
import { n, t } from './l10n.js'

/** Derived media kinds in the order they are listed */
export const KINDS = ['waveform', 'proxy', 'thumbs']

/** The states of the Proxy this browser makes in which it is busy, so a closed tab would lose it */
const BUSY = ['running', 'uploading', 'handing']

/**
 * @param {?string} state - a Proxy's state
 * @return {boolean} whether the Proxy is being made, uploaded or taken by the server
 */
export const busy = (state) => BUSY.includes(state)

/**
 * What a browser's pass at a Version reports while it is at it, so that the
 * server neither takes the tab as gone nor tells of the Version before its
 * Thumbnail Strip and Waveform come (story 201).
 *
 * @param {{state: string, proxy?: boolean, again?: boolean}} status - of the pass, as handInPass keeps it until the whole pass is handed in
 * @return {string} 'proxy' while its Proxy is made or uploaded (that report counts for the pass too), 'pass' otherwise: waiting for its turn, the Proxy handed in or given up, the Scrub Proxy, Thumbnail Strip and Waveform going in, and a Proxy made in place of an Outdated one, which plays on meanwhile
 */
export const passReport = (status) => status.proxy && !status.again && ['running', 'uploading'].includes(status.state) ? 'proxy' : 'pass'

/**
 * @param {?{state: string, thumbs?: boolean}} status - of a Proxy or pass this browser makes or uploads
 * @param {boolean} ffmpeg - whether the server has ffmpeg
 * @return {boolean} whether a closed tab would lose it: not a pass beside ffmpeg (convertInTurn sets `thumbs`), whose jobs ffmpeg still has (ADR 0023)
 */
export const holdsTab = (status, ffmpeg) => busy(status?.state) && !(ffmpeg && status.thumbs !== undefined)

/**
 * @param {object} item - an upload
 * @return {boolean} whether its derived media are all made or failed, so nothing is left to watch
 */
export function settled(item) {
	const version = item.version
	// Until its Version is read for the first time, nothing is known
	if (!version?.derived) {
		return false
	}
	const running = KINDS.some((kind) => ['queued', 'running'].includes(version.derived[kind]?.state))
		|| busy(item.proxy?.state)
		// The Waveform this browser decodes is handed in after the upload
		|| item.waveform?.state === 'running'
	return !running && (version.playable !== null || Boolean(version.derived.error))
}

/**
 * @param {object} item - an upload
 * @return {boolean} whether something of it failed and can be made again; a failed probe leaves only its error
 */
export function processingFailed(item) {
	const version = item.version
	return KINDS.some((kind) => version?.derived?.[kind]?.state === 'failed')
		|| (version?.playable === null && Boolean(version.derived?.error))
}

/**
 * @param {number|null} seconds - time still needed
 * @return {string} it, as people say it
 */
export function timeLeft(seconds) {
	if (seconds === null || !Number.isFinite(seconds)) {
		return ''
	}
	if (seconds < 60) {
		return t('deliver', 'less than a minute left')
	}
	const minutes = Math.ceil(seconds / 60)
	return minutes < 60
		? n('deliver', '%n minute left', '%n minutes left', minutes)
		: t('deliver', '{hours} h {minutes} min left', { hours: Math.floor(minutes / 60), minutes: minutes % 60 })
}

/**
 * @param {?{mode: string, lastRunSecondsAgo: ?number, lastTurnSecondsAgo: ?number, interval: ?number, running: boolean, loadedAt: number}} queue
 *   - what queued derived media wait for, as the page was told when it loaded: mode 'worker', 'cron', 'webcron' or 'ajax', how long
 *   ago cron last ran, how long ago its last turn at the queue started, how far apart its last two turns there were, and whether a job ran on the server then (#328); null without ffmpeg
 * @param {number} now - milliseconds, as Date.now()
 * @return {?string} when the server's ffmpeg gets to them, or null without ffmpeg, where the browser makes them
 */
export function waitFor(queue, now = Date.now()) {
	if (queue?.mode !== 'cron') {
		return {
			worker: t('deliver', 'Waiting for ffmpeg, starts in a moment'),
			webcron: t('deliver', 'Waiting for the next ffmpeg run, when the webcron service calls in'),
			ajax: t('deliver', 'Waiting for ffmpeg, which runs only while someone has a Nextcloud page open'),
		}[queue?.mode] ?? null
	}
	if (queue.lastRunSecondsAgo === null) {
		return t('deliver', 'Waiting for ffmpeg, but cron seems not to run')
	}
	const open = Math.max(0, now - queue.loadedAt) / 1000
	const ago = queue.lastRunSecondsAgo + open
	const minutes = (seconds) => Math.max(1, Math.round(seconds / 60))
	const last = { minutes: minutes(ago) }
	// Judged by what the server saw when the page loaded: the page is not told of the runs since, and a running job moves the queue.
	// ponytail: an hour without a second turn reads as stopped; a cron set to run less often than that reads so too
	if (!queue.running && queue.lastRunSecondsAgo > (queue.interval === null ? 3600 : Math.max(3 * queue.interval, 15 * 60))) {
		return t('deliver', 'Waiting for ffmpeg, but cron seems not to run (last cron run {minutes} min ago)', last)
	}
	if (queue.interval === null) {
		return t('deliver', 'Waiting for the next ffmpeg run by cron (last cron run {minutes} min ago)', last)
	}
	return t('deliver', 'Waiting for the next ffmpeg run by cron (about every {interval} min, next in about {next} min)', {
		interval: minutes(queue.interval),
		// From the turn's start: cron's run may end minutes later, after its queue work
		next: minutes(queue.interval - ((queue.lastTurnSecondsAgo + open) % queue.interval)),
	})
}

/**
 * @param {?{proxy?: boolean, thumbs?: boolean, waveform?: boolean}} pass - the status of a pass this browser makes, as convertInTurn keeps it
 * @param {string} kind - a derived medium, from KINDS
 * @return {boolean} whether the pass makes it; beside ffmpeg only the Thumbnail Strip and Waveform (ADR 0023)
 */
const makes = (pass, kind) => Boolean(pass && (kind === 'proxy' ? pass.proxy !== false : pass[kind]))

/**
 * @param {?object} version - as the API gives it
 * @param {?object} queue - as for waitFor
 * @param {?object} pass - this tab's pass over it, as for makes: what it makes waits for nothing
 * @return {?string} what of it waits for ffmpeg and until when, for the Review view; null while nothing does
 */
export function waitingOf(version, queue, pass = null) {
	const wait = waitFor(queue)
	if (!version || !wait || version.state === 'missing') {
		return null
	}
	// Not read yet: nothing else is known, so only the wait
	if (version.playable === null && !version.derived?.error) {
		return wait
	}
	const labels = { proxy: t('deliver', 'Proxy'), thumbs: t('deliver', 'Thumbnail Strip'), waveform: t('deliver', 'Waveform') }
	const queued = Object.keys(labels).filter((kind) => version.derived?.[kind]?.state === 'queued' && !makes(pass, kind))
	return queued.length ? `${queued.map((kind) => labels[kind]).join(', ')}: ${wait}` : null
}

/**
 * @param {object} item - an upload
 * @param {?object} queue - as for waitFor
 * @return {string} what it is doing
 */
export function statusOf(item, queue = null) {
	switch (item.status) {
		case 'waiting': return t('deliver', 'Waiting')
		case 'checking': return t('deliver', 'Checking whether this browser can convert it')
		case 'uploading': return `${Math.floor(item.loaded / Math.max(1, item.size) * 100)} %`
		case 'finishing': return t('deliver', 'Finishing on the server')
		case 'elsewhere': return {
			finishing: t('deliver', 'Finishing on the server'),
			paused: t('deliver', 'Paused until the network is back'),
		}[item.phase] ?? t('deliver', '{percent} %, in another tab', { percent: Math.floor(item.loaded / Math.max(1, item.size) * 100) })
		case 'paused': return t('deliver', 'Paused until the network is back')
		case 'interrupted': return t('deliver', 'Interrupted. Pick the file again to go on where it stopped.')
		case 'failed': return item.error
	}
	if (!item.version || item.version.playable === undefined) {
		return t('deliver', 'Uploaded')
	}
	if (processingFailed(item)) {
		return t('deliver', 'Processing failed')
	}
	if (item.version.playable === null) {
		return waitFor(queue) ? `${t('deliver', 'Uploaded')} · ${waitFor(queue)}` : t('deliver', 'Uploaded, waiting for the server to read it. That starts with the next background job.')
	}
	return settled(item) ? t('deliver', 'Ready') : t('deliver', 'Uploaded')
}

/**
 * How long this browser still needs to encode a Proxy, estimated from the
 * percent over the time since the pass began. Nothing before a few percent
 * and seconds, and nothing at 99 %, where it only finishes.
 *
 * @param {{progress: number, since?: number}} proxy - its status
 * @param {number} now - milliseconds
 * @return {?number} seconds, or null while the guess would be wild
 */
export function encodingEta({ progress, since }, now = Date.now()) {
	const elapsed = (now - since) / 1000
	if (!Number.isFinite(elapsed) || progress < 3 || progress >= 99 || elapsed < 5) {
		return null
	}
	return elapsed * (100 - progress) / progress
}

/**
 * Takes a progress report of the encoder into the status of a Proxy. The
 * estimate begins with the first report and again when the percent drops,
 * which is the second pass at a lower bitrate.
 *
 * @param {{progress: number, since?: number}} status - the Proxy's, changed
 * @param {number} progress - the encoder's percent
 * @param {number} now - milliseconds
 */
export function advance(status, progress, now = Date.now()) {
	if (status.since === undefined || progress < status.progress) {
		status.since = now
	}
	status.progress = progress
}

/**
 * A pass made before there was a Version to hand it in for goes up now
 *
 * @param {{state: string, progress: number}} proxy - its status, changed
 */
export function handOver(proxy) {
	if (proxy.state === 'made') {
		Object.assign(proxy, { state: 'uploading', progress: 0 })
	}
}

/**
 * Where the pass this browser makes has got, to follow "Proxy" or "Derived media"
 *
 * @param {{state: string, progress?: number, error?: string, since?: number}} proxy - its status
 * @return {?string} the phase and its percentage, or null while nothing is to say
 */
export function proxyPhase(proxy) {
	return {
		checking: null,
		running: [t('deliver', 'Encoding {percent} %', { percent: proxy.progress }), timeLeft(encodingEta(proxy))].filter(Boolean).join(' · '),
		uploading: t('deliver', 'Upload {percent} %', { percent: proxy.progress }),
		handing: t('deliver', 'Finishing on the server'),
		// Made, but there is no Version yet to hand it in for: a name is asked for, or the file still goes up
		made: t('deliver', 'Encoded'),
		ready: t('deliver', 'Done'),
		// Taken over by a Proxy by hand or ffmpeg, or stopped on purpose
		stopped: t('deliver', 'Stopped'),
		failed: proxy.error ?? t('deliver', 'Failed'),
	}[proxy.state]
}

/**
 * @param {{proxy?: boolean}} pass - the status of a pass this browser makes (#168)
 * @return {string} what it is named after: the Proxy it makes, or the derived media where it makes none
 */
const passLabel = (pass) => pass.proxy === false ? t('deliver', 'Derived media') : t('deliver', 'Proxy')

/**
 * @param {?{state: string, progress?: number, error?: string, proxy?: boolean}} proxy - the status of a pass this browser makes
 * @return {?string} "Proxy: <phase>" or "Derived media: <phase>", or null while nothing is to say
 */
export function proxyLine(proxy) {
	const phase = proxy && proxyPhase(proxy)
	return phase ? `${passLabel(proxy)}: ${phase}` : null
}

/**
 * @param {object} item - a finished upload
 * @param {?object} queue - as for waitFor
 * @return {Array<{kind: string, label: string, text: string, done: boolean}>} its derived media and how far each is (story 136)
 */
export function processingOf(item, queue = null) {
	const labels = {
		waveform: t('deliver', 'Waveform'),
		proxy: t('deliver', 'Proxy'),
		thumbs: t('deliver', 'Thumbnail Strip'),
	}
	const lines = []
	// The Waveform this browser makes, also while the file still uploads (story 137)
	if (item.waveform && item.version?.derived?.waveform?.state !== 'ready') {
		lines.push({
			kind: 'browser',
			label: t('deliver', 'Waveform'),
			text: { running: t('deliver', 'Decoding {percent} %', { percent: item.waveform.progress }), ready: t('deliver', 'Done'), failed: t('deliver', 'Failed') }[item.waveform.state],
			done: item.waveform.state === 'ready',
		})
	}
	// The pass this browser makes where the server has no ffmpeg, also while the file still uploads (ADR 0019, #168)
	if (item.proxy && item.version?.derived?.proxy?.state !== 'ready') {
		lines.push({
			kind: 'browserProxy',
			label: passLabel(item.proxy),
			text: proxyPhase(item.proxy),
			done: item.proxy.state === 'ready',
		})
	}
	const derived = item.version?.derived
	for (const kind of derived ? KINDS : []) {
		const state = derived[kind]?.state
		// What this browser's pass makes shows as its pass
		const fromBrowser = (kind === 'waveform' && item.waveform) || makes(item.proxy, kind)
		if (state === 'none' || state === undefined || (fromBrowser && state !== 'ready')) {
			continue
		}
		lines.push({
			kind,
			label: labels[kind],
			text: {
				queued: waitFor(queue) ?? t('deliver', 'Waiting, starts with the next background job'),
				running: derived.progress === null ? t('deliver', 'Running') : `${derived.progress} %`,
				ready: t('deliver', 'Done'),
				failed: t('deliver', 'Failed'),
			}[state],
			done: state === 'ready',
		})
	}
	return lines
}
