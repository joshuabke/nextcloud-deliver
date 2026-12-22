import axios from '@nextcloud/axios'
import { loadState } from '@nextcloud/initial-state'
import { defineStore } from 'pinia'
import { chunkSizeFor, decodeInTurn, enableFile, errorMessage, getVersion, giveAudioWaveform, giveLoudness, measureWavInTurn, regenerateVersion, uploadsUrl } from '../api.js'
import { n, t } from '../lib/l10n.js'
import { mediaKind, reviewable, stackKind } from '../lib/media.js'
import { cannotConvert, clearProxies, convertInTurn, dropProxy, handInPass, inspect, uploadProxy } from '../lib/proxy.js'
import { atUpload, lightest, passOf } from '../lib/proxyPlan.js'
import { refusal } from '../lib/unsupported.js'
import { browserEnv, current, folderOf, goesOn, HEARTBEAT, retrying, sameFile, uploadFile } from '../lib/upload.js'
import { ACTIVE, mergeBoard, totals } from '../lib/uploadBoard.js'
import { freeName, nameRefused } from '../lib/uploadName.js'
import { busy, handOver, holdsTab, processingFailed, settled, timeLeft } from '../lib/uploadStatus.js'
import { versionNames } from '../lib/versionName.js'
import { useProjectsStore } from './projects.js'

/**
 * Uploads that are being sent, by any tab, and unfinished chunked ones to go
 * on with after a reload (story 135), a key of its own each after this prefix,
 * whatever name it goes to: one tab writes each, so no tab writes over
 * another's, and no upload over another's. Every tab shows them, so uploading is in one place however many tabs are open.
 */
const RECORD = 'deliver.upload:'
/** Finished uploads whose Processing the card still shows, in every tab and after a reload, until they are hidden: one key each by Version id */
const DONE = 'deliver.processing:'
/** A cancel asked for in one tab, for the tab that sends the upload: { key, at } */
const CANCEL = 'deliver.upload-cancel'
/** Whether the server has ffmpeg (story 138); without it the uploading browser decodes the Waveform */
export const hasFfmpeg = loadState('deliver', 'ffmpeg', true)
/** What queued derived media wait for, and when the page learnt it (#328); null without ffmpeg */
const queueState = loadState('deliver', 'queue', null)
export const ffmpegQueue = queueState && { ...queueState, loadedAt: Date.now() }
/** The Proxy resolution, the Proxy bitrate threshold and the Thumbnail Strip cap, for the Proxies this browser makes without ffmpeg (ADR 0019) */
export const proxySettings = loadState('deliver', 'proxy')
/**
 * @param {string} prefix - RECORD or DONE
 * @return {Array<{key: string, value: object}>} what every tab keeps under it
 */
function readAll(prefix) {
	const found = []
	try {
		for (let i = 0; i < localStorage.length; i++) {
			const key = localStorage.key(i)
			if (key?.startsWith(prefix)) {
				found.push({ key, value: JSON.parse(localStorage.getItem(key)) })
			}
		}
	} catch {
		// No storage, as in some private windows: the card then shows this tab alone
	}
	return found
}

/**
 * @param {string} key - where
 * @param {?object} value - what, or null to take it away
 */
function write(key, value) {
	try {
		if (value === null) {
			localStorage.removeItem(key)
		} else {
			localStorage.setItem(key, JSON.stringify(value))
		}
	} catch {
		// As in readAll
	}
}

let nextId = 1
let polling = null

/**
 * Every upload in Deliver, one file at a time, for as long as the tab is open
 * (stories 133–140). The dialog and its card in the corner show it.
 */
export const useUploadsStore = defineStore('uploads', {
	state: () => ({
		/** Filled by start() from what every tab keeps in localStorage */
		items: [],
		/** Whether the dialog is open; closed, the card sits in the corner while there are uploads */
		expanded: false,
		/** The folder of the view on screen that the dialog uploads into: { folderUrl, projectId, where }, in the Review view with what add() takes for the next Version too; or null */
		target: null,
		/** Whether the view on screen shows the uploads in its own button instead of the card: the Review view (#265) */
		inBar: false,
		/** Bytes per second, smoothed */
		speed: 0,
		running: false,
		/** The Proxies this tab makes of Versions on the server, by Version id: { state, progress, error } */
		proxies: {},
		/** The Projects whose Outdated Proxies this tab makes anew, by Project id: { total, done, versionId, controller } (ADR 0020) */
		remaking: {},
	}),
	getters: {
		/**
		 * @param {object} state - the store's
		 * @return {object[]} uploads still sending or waiting to
		 */
		active: (state) => state.items.filter((item) => ACTIVE.includes(item.status)),
		/**
		 * @param {object} state - the store's
		 * @return {object[]} uploads going on in this tab or another one
		 */
		sending: (state) => state.items.filter((item) => ACTIVE.includes(item.status) || item.status === 'elsewhere'),
		/**
		 * @param {object} state - the store's
		 * @return {object} bytes still to send for the whole queue of every tab, how many are sent, and the time left at their speeds together
		 */
		totals: (state) => totals(state.items, state.speed),
		/**
		 * @param {object} state - the store's
		 * @return {boolean} whether this browser is making or uploading a Proxy or pass that a closed tab would lose (holdsTab)
		 */
		converting: (state) => Object.keys(state.remaking).length > 0 || [...state.items.map((item) => item.proxy), ...Object.values(state.proxies)].some((proxy) => holdsTab(proxy, hasFfmpeg)),
		/**
		 * @param {object} state - the store's
		 * @return {(versionId: number) => ?object} the status of this tab's pass over the Version, the card's or an upload's while it runs, null without one
		 */
		passFor: (state) => (versionId) => state.proxies[versionId] ?? state.items.find((item) => item.version?.id === versionId && busy(item.proxy?.state))?.proxy ?? null,
		/** @return {(versionId: number) => boolean} whether this tab's pass makes derived media of the Version */
		passing() {
			return (versionId) => Boolean(this.passFor(versionId))
		},
		/** One line for the card, the dialog and the button in the Review view: how far the queue is */
		summary() {
			// The uploads of every tab, as the tab that sends them shows them
			const sending = this.sending.length
			if (sending > 0) {
				return [n('deliver', '%n upload', '%n uploads', sending), `${this.totals.percent} %`, timeLeft(this.totals.eta)].filter(Boolean).join(' · ')
			}
			if (this.items.some((item) => item.status === 'done' && !settled(item))) {
				return t('deliver', 'Processing')
			}
			if (this.items.some((item) => item.status === 'interrupted')) {
				return t('deliver', 'Uploads interrupted')
			}
			if (this.items.some((item) => item.status === 'failed' || processingFailed(item))) {
				return t('deliver', 'Something failed')
			}
			return t('deliver', 'All done')
		},
		/**
		 * @param {object} state - the store's
		 * @return {?object} the first upload that asks for another name, which the card shows
		 */
		refused: (state) => state.items.find((item) => item.taken),
		/** What the card or the button has to say */
		said() {
			return [this.summary, this.refused?.renamed ?? this.refused?.name, this.refused?.error].filter(Boolean).join('. ')
		},
		/**
		 * @param {object} state - the store's
		 * @return {boolean} whether any upload is still going, being processed, or asks for something, also to be processed again
		 */
		unsettled: (state) => state.items.some((item) => item.status !== 'done' || !settled(item) || processingFailed(item)),
		/**
		 * @param {object} state - the store's
		 * @return {boolean} whether an upload or its Processing failed, a refused name too
		 */
		failing: (state) => state.items.some((item) => item.status === 'failed' || processingFailed(item)),
		/** Whether the card may be closed: nothing sends, here or in another tab, and nothing is being made */
		closable() {
			return this.active.length === 0 && this.items.every((item) => item.status !== 'elsewhere' && (item.status !== 'done' || settled(item)))
		},
	},
	actions: {
		/** Shows what every tab has, now and whenever another tab changes it; once, by the dialog */
		start() {
			const now = Date.now()
			// What closed tabs left of their Proxies in the browser's private file system
			clearProxies()
			// Older than a day: the server no longer has the chunks, and the Processing is long over
			for (const { key, value } of [...readAll(RECORD), ...readAll(DONE)]) {
				if (!current(value, now)) {
					write(key, null)
				}
			}
			this.sync()
			// Also without a change: a tab that died without a word stops counting as sending after a while
			setInterval(() => this.sync(), HEARTBEAT)
			window.addEventListener('storage', (event) => {
				if (event.key === null || event.key.startsWith(RECORD) || event.key.startsWith(DONE)) {
					this.sync()
				} else if (event.key === CANCEL && event.newValue) {
					// Another tab asks to cancel an upload this one sends
					const { key } = JSON.parse(event.newValue)
					const item = this.active.find((each) => each.key === key)
					if (item) {
						this.cancel(item)
					}
				}
			})
		},
		/** Takes in the uploads other tabs send, stopped ones, and finished ones still shown */
		sync() {
			const records = readAll(RECORD).map(({ key, value }) => ({ ...value, key }))
			const done = readAll(DONE).map(({ value }) => value)
			const { items, added } = mergeBoard(this.items, records, done, Date.now(), () => nextId++)
			this.items = items
			// Read at once, so a finished one does not say Processing until the next round
			added.forEach((item) => this.refresh(item))
			this.watch()
		},
		/**
		 * Queues files for upload into a folder.
		 *
		 * @param {File[]} files - picked or dropped
		 * @param {object} where - where they go
		 * @param {string} where.folderUrl - WebDAV URL of the folder, without a trailing slash
		 * @param {?number} where.projectId - the Project they join, 0 for No Project; null for the Folder Project above the folder
		 * @param {?number} where.assetId - the Asset each becomes the next Version of (story 17)
		 * @param {object[]} where.versions - that Asset's Version Stack: its kind of media counts, and its next number where the file's name is taken
		 * @param {?(versionId: number) => void} where.onDone - gets the new Version id once it exists
		 * @param {boolean} expand - open the dialog, rather than only the card
		 */
		add(files, { folderUrl, projectId = null, assetId = null, versions = [], onDone = null }, expand = false) {
			const kind = stackKind(versions)
			for (const file of files) {
				const target = `${folderUrl}/${encodeURIComponent(file.name)}`
				// The same file to the same place goes on where it stopped, under the name it took
				const stopped = this.items.find((item) => goesOn(item, folderUrl, assetId, file))
				if (stopped) {
					this.resume(stopped, file)
					continue
				}
				const theirs = mediaKind(file.type)
				const item = {
					id: nextId++,
					// No crypto.randomUUID: it needs a secure context
					key: RECORD + Date.now().toString(36) + Math.random().toString(36).slice(2),
					name: file.name,
					size: file.size,
					lastModified: file.lastModified,
					type: file.type,
					target,
					// The name its file got in the folder, where that is not its own
					renamed: null,
					// Whether a file under its name may be this very upload, whose answer was lost
					unsure: false,
					// Its name was taken or not allowed, so its row asks for another one and suggests a free one
					taken: false,
					suggestion: null,
					projectId,
					assetId,
					// A Version of the Stack it goes on, to read the next number from
					stackedOn: versions[0]?.id ?? null,
					folder: null,
					fileId: null,
					status: 'waiting',
					loaded: 0,
					error: null,
					version: null,
					waveform: null,
					proxy: null,
					file,
					onDone,
				}
				// Pictures of other types upload too, into Files; video and audio only as Deliver takes them, playlists not
				if (!reviewable(file.type) && !file.type.startsWith('image/')) {
					Object.assign(item, { status: 'failed', error: t('deliver', 'Only video, audio and image files are uploaded.'), file: null })
				} else if (kind && theirs && theirs !== kind) {
					// Checked before the upload: a file of another kind would land in the folder as an Asset of its own
					Object.assign(item, { status: 'failed', error: t('deliver', 'A Version Stack holds one kind of media: video, audio or stills.'), file: null })
				}
				this.items.push(item)
			}
			this.expanded = this.expanded || expand
			this.pump()
		},
		/**
		 * @param {object} item - an interrupted upload
		 * @param {File} file - picked again; it goes on only if it is the same file
		 * @return {boolean} whether it was the same file
		 */
		resume(item, file) {
			if (!sameFile(item, file)) {
				return false
			}
			Object.assign(item, { file, status: 'waiting', error: null })
			this.pump()
			return true
		},
		/**
		 * @param {object} item - a failed upload
		 */
		retry(item) {
			Object.assign(item, { status: 'waiting', error: null, taken: false })
			this.pump()
		},
		/**
		 * Sends an upload whose name was taken under another one
		 *
		 * @param {object} item - the upload
		 * @param {string} name - what its file is to be called
		 * @param {AbortSignal} signal - leaves it refused after all
		 * @return {Promise<boolean>} false when that name is taken too
		 */
		async sendAs(item, name, signal) {
			const taken = await this.taken(item, name)
			if (signal.aborted) {
				return true
			}
			if (taken) {
				if (item.suggestion === name) {
					item.suggestion = await this.suggest(item, name)
				}
				return false
			}
			// Cancelled or tried again meanwhile, it is not this name's any more
			if (item.taken && this.items.includes(item)) {
				this.rename(item, name)
				this.retry(item)
			}
			return true
		},
		/**
		 * @param {object} item - an upload whose name is taken
		 * @param {string} name - that name
		 * @return {Promise<string>} a free one, which no other refused upload is offered either
		 */
		suggest(item, name) {
			return freeName(name, async (each) => this.items.some((other) => other !== item && other.taken && folderOf(other.target) === folderOf(item.target) && other.suggestion === each)
				|| this.taken(item, each))
		},
		/**
		 * @param {object} item - an upload
		 * @param {string} name - what its file might be called
		 * @return {Promise<boolean>} whether its folder has a file of that name, or another upload is to make one
		 */
		async taken(item, name) {
			const target = `${folderOf(item.target)}/${encodeURIComponent(name)}`
			return this.sending.some((each) => each !== item && each.target === target)
				|| axios.head(target).then(() => true, () => false)
		},
		/**
		 * Stops an upload and throws away what the server has of it. Once every
		 * byte is sent, the server makes the file whatever the browser does, so
		 * there is nothing to stop any more.
		 *
		 * @param {object} item - the upload
		 */
		cancel(item) {
			if (item.status === 'finishing' || (item.status === 'elsewhere' && item.phase === 'finishing')) {
				return
			}
			// The tab that sends it stops it; the records then take it off every list
			if (item.status === 'elsewhere') {
				write(CANCEL, { key: item.key, at: Date.now() })
				return
			}
			item.controller?.abort()
			// Nothing waits for the measurement of what is not uploaded, so the next file does not wait behind it
			item.measureController?.abort()
			item.proxying && dropProxy(item.proxying, item.proxy, item.proxyController)
			if (item.folder) {
				axios.delete(item.folder).catch(() => {})
			}
			this.forget(item)
			this.items = this.items.filter((each) => each !== item)
		},
		/** Takes the uploads off the list whose files and derived media are all there, in every tab */
		hideFinished() {
			this.drop(this.items.filter((item) => item.status === 'done' && settled(item)))
		},
		/** Closes the card in every tab; what is left to go on with comes back after a reload */
		close() {
			this.drop(this.items.filter((item) => !ACTIVE.includes(item.status) && item.status !== 'elsewhere'))
			this.expanded = false
		},
		/**
		 * @param {object[]} gone - uploads to take off the list, here and in the other tabs
		 */
		drop(gone) {
			// A refused one may still be making its Proxy
			gone.filter((item) => item.status === 'failed' && item.proxying).forEach((item) => dropProxy(item.proxying, item.proxy, item.proxyController))
			gone.filter((item) => item.version).forEach((item) => write(DONE + item.version.id, null))
			this.items = this.items.filter((item) => !gone.includes(item))
		},
		/**
		 * Makes the derived media of an upload's Version again (story 140)
		 *
		 * @param {object} item - the upload
		 */
		async processAgain(item) {
			await regenerateVersion(item.version.id)
			await this.refresh(item)
			this.watch()
		},
		/** Uploads one file after another */
		async pump() {
			if (this.running) {
				return
			}
			this.running = true
			try {
				for (let item; (item = this.items.find((each) => each.status === 'waiting'));) {
					await this.send(item)
				}
			} finally {
				this.running = false
			}
		},
		/**
		 * @param {object} item - the upload to send now
		 */
		async send(item) {
			// Without ffmpeg, what this browser can neither play nor convert is refused before it goes up (ADR 0019); with ffmpeg a video is only looked at for its pass (ADR 0023)
			if (!item.fileId && (hasFfmpeg ? /^video\//.test(item.type) : /^(video|audio)\//.test(item.type)) && !item.seen) {
				item.status = 'checking'
				// Cancel can come while Mediabunny loads, so the controller is there before
				item.controller = new AbortController()
				item.seen = await inspect(item.file, item.size, proxySettings).catch(() => null)
				if (item.controller.signal.aborted) {
					return
				}
				const why = !hasFfmpeg && refusal(item.seen, item.type, (type) => document.createElement(type.startsWith('audio/') ? 'audio' : 'video').canPlayType(type), { userAgent: navigator.userAgent, touchPoints: navigator.maxTouchPoints, secure: window.isSecureContext })
				if (why) {
					Object.assign(item, { status: 'failed', error: why, file: null })
					return
				}
			}
			item.status = item.fileId ? 'finishing' : 'uploading'
			item.controller = new AbortController()
			const signal = item.controller.signal
			const env = {
				...browserEnv(signal),
				onPause: (paused) => {
					item.status = paused ? 'paused' : item.loaded === item.size ? 'finishing' : 'uploading'
					// Nothing moves while offline, so no time left is known
					this.speed = 0
					this.remember(item)
				},
			}
			// A new Version whose name is taken gets the number it will have, as the server counts now, else the next free one
			const nextName = versionNames(item.name, async () => (await retrying(() => getVersion(item.stackedOn), env)).versions)
			const onTaken = async () => {
				const name = await nextName()
				this.rename(item, name)
				// Sent in one piece, it goes up again
				item.status = item.folder ? item.status : 'uploading'
				this.remember(item)
				return item.target
			}
			// ... and a video gets its Thumbnail Strip, Waveform and Scrub Proxy, and its Proxy where it needs one, in one pass while it goes up (#168); with ffmpeg its Thumbnail Strip and Waveform (ADR 0023)
			const want = item.type.startsWith('video/') && !item.proxying && passOf(item.seen, atUpload(item.seen, hasFfmpeg))
			if (want) {
				item.proxy = {}
				item.proxyController = new AbortController()
				item.proxying = convertInTurn(item.file, proxySettings, want, item.proxy, item.proxyController.signal)
				const { proxy } = item
				item.proxying.then((made) => {
					if (made && proxy.state === 'running' && item.status !== 'done') {
						proxy.state = 'made'
					}
				})
			}
			// Without ffmpeg the browser makes the Waveform while the file goes up (story 137); a WAV's is read on the server
			if (!hasFfmpeg && item.type.startsWith('audio/') && !/\.(wav|bwf)$/i.test(item.name) && !item.decoding) {
				item.waveform = { progress: 0, state: 'running' }
				item.decoding = decodeInTurn(item.file, (progress) => {
					item.waveform.progress = progress
				}).catch(() => null)
			}
			// ... and of a WAV, whose Waveform the server reads, its loudness (A9), quietly
			if (!hasFfmpeg && /\.(wav|bwf)$/i.test(item.name) && !item.measuring) {
				item.measureController = new AbortController()
				item.measuring = measureWavInTurn(item.file, item.measureController.signal).catch(() => null)
			}
			// Other tabs show it and leave it alone, also while a chunk or the final join takes long
			const beat = setInterval(() => signal.aborted || this.remember(item), HEARTBEAT)
			// Going away, a chunked upload waits for its file; one sent in one piece cannot go on
			const leave = () => item.folder ? this.remember(item, true) : this.forget(item)
			window.addEventListener('pagehide', leave)
			this.remember(item)
			let shared = 0
			// Bytes that were on the server before are not speed: the first report only sets the start
			let last = null
			try {
				// A file that arrived before is not sent again, only enabled (story 133)
				item.fileId ??= await uploadFile({
					request: axios.request,
					file: item.file,
					target: item.target,
					onTaken: item.stackedOn ? onTaken : null,
					uploadsUrl: uploadsUrl(),
					chunkSize: chunkSizeFor(item.size),
					folder: item.folder,
					onFolder: (folder) => {
						item.folder = folder
						item.strayed = false
						this.remember(item)
					},
					onEtag: (etag) => {
						item.etag = etag
					},
					onProgress: (loaded) => {
						const now = performance.now()
						if (last === null) {
							last = { at: now, loaded }
						} else if (now - last.at > 500) {
							const sample = (loaded - last.loaded) / ((now - last.at) / 1000)
							this.speed = this.speed ? this.speed * 0.8 + sample * 0.2 : sample
							last = { at: now, loaded }
						}
						item.loaded = loaded
						if (loaded === item.size && item.status === 'uploading') {
							item.status = 'finishing'
							this.remember(item)
						}
						// Other tabs follow its progress once a second
						if (now - shared > 1000) {
							shared = now
							this.remember(item)
						}
					},
					env,
				})
				this.forget(item)
				item.folder = null
				const asset = await enableFile(item.fileId, item.projectId, item.assetId)
				Object.assign(item, { status: 'done', loaded: item.size })
				// Its Processing shows in every tab, and after a reload
				write(DONE + asset.versionId, { versionId: asset.versionId, name: item.renamed ?? item.name, size: item.size, projectId: item.projectId, assetId: item.assetId, seen: Date.now() })
				this.handIn(item, asset)
				this.handInPass(item, asset)
				this.refreshProjects(item)
				item.onDone?.(asset.versionId)
				item.version = { id: asset.versionId }
				await this.refresh(item)
				this.watch()
			} catch (error) {
				// Cancelled or failed, it is nobody's to show elsewhere; a retry here records it again
				this.forget(item)
				// Once an answer was lost, a file under its name may be this very upload, so no other name is offered
				item.unsure ||= error.unsure
				// Nextcloud does not take the name it was given here
				const refused = nameRefused(item, error.response?.status)
				// Another name is asked for in its row; what this browser makes meanwhile goes on
				const taken = !signal.aborted && !item.fileId && !item.unsure && (error.response?.status === 412 || refused)
				if (taken) {
					clearInterval(beat)
					item.suggestion = await this.suggest(item, refused ? item.name : item.renamed ?? item.name)
				} else {
					// Its Proxy has no Version to go to; a retry makes it again
					item.proxying && dropProxy(item.proxying, item.proxy, item.proxyController)
					Object.assign(item, { proxy: null, proxying: null })
				}
				// An object store joins the chunks only under the name they were sent for: another try sends them anew
				if (item.strayed && error.response?.status >= 500) {
					item.folder = null
				}
				if (!signal.aborted) {
					Object.assign(item, { status: 'failed', error: refused ? t('deliver', 'This name is not allowed.') : errorMessage(error), taken })
				}
			} finally {
				clearInterval(beat)
				window.removeEventListener('pagehide', leave)
				if (this.active.length === 0) {
					this.speed = 0
				}
			}
		},
		/**
		 * Hands the Waveform the browser decoded to the server, once the Version exists
		 *
		 * @param {object} item - the upload
		 * @param {{versionId: number, waveformFromBrowser: boolean, loudnessFromBrowser: boolean}} asset - its Asset
		 */
		async handIn(item, asset) {
			// Bound to the content it was measured from: a file written again meanwhile is refused (A9)
			if (item.measuring && asset.loudnessFromBrowser && item.etag) {
				const loudness = await item.measuring
				await (loudness && giveLoudness(asset.versionId, loudness, item.etag).catch(() => {}))
			}
			if (!item.decoding) {
				return
			}
			if (!asset.waveformFromBrowser) {
				item.waveform = null
				return
			}
			const decoded = await item.decoding
			if (decoded === null) {
				item.waveform.state = 'failed'
				return
			}
			try {
				await giveAudioWaveform(asset.versionId, decoded, item.etag)
				item.waveform = { progress: 100, state: 'ready' }
				// With it came the length of audio whose headers tell none, which its card shows
				await this.refresh(item)
				this.refreshProjects(item)
			} catch {
				item.waveform.state = 'failed'
			}
		},
		/**
		 * Hands in what the pass of this browser makes of an upload (ADR 0019, #168)
		 *
		 * @param {object} item - the upload
		 * @param {{versionId: number}} asset - its Asset
		 */
		async handInPass(item, asset) {
			if (!item.proxying) {
				return
			}
			handOver(item.proxy)
			// The server takes no derived media from a Member without Manage on the Version
			if (!await handInPass(asset.versionId, item.proxying, item.proxy, item.proxyController)) {
				item.proxy = null
				return
			}
			await this.refresh(item)
			this.watch()
		},
		/**
		 * The action on the Asset card (#168), and what follows a Proxy by hand
		 * (ADR 0020): makes what a Version on the server lacks in one pass of
		 * this browser and hands it in, from the lightest file there is, over
		 * range requests, or from the hand Proxy this browser still holds.
		 * Never starts on its own.
		 *
		 * @param {{id: number}} version - the Version
		 * @param {?File} file - the hand Proxy just handed in, to decode in place of the Version's files
		 * @param {object} options - how
		 * @param {boolean} options.again - also what of it is outdated, from its original; each old one stays until its next is handed in
		 * @param {?AbortSignal} options.signal - stops it
		 * @return {Promise<object>} how it ended: ready, stopped or failed, with the reason; skipped, with the reason, where nothing was to be made or this browser cannot
		 */
		async makeMissing(version, file = null, { again = false, signal = null } = {}) {
			this.proxies[version.id] = { state: 'checking', progress: 0, error: null, again }
			const status = this.proxies[version.id]
			let stop = null
			try {
				// Another tab or Member may have made some of it since this view was read
				const now = (await getVersion(version.id).catch(() => null))?.versions.find((each) => each.id === version.id)
				const missing = [...(now?.derivedFromBrowser ?? []), ...(again && now ? now.outdated : [])]
				const source = file ?? (now && lightest(now))
				if (!missing.length || !source) {
					return { state: 'skipped', error: t('deliver', 'Another browser is making the derived media, or they are there already.') }
				}
				const seen = await inspect(source, 0, proxySettings).catch(() => null)
				const want = passOf(seen, missing)
				if (!want) {
					return { state: 'skipped', error: cannotConvert(seen) }
				}
				const controller = new AbortController()
				const making = convertInTurn(source, proxySettings, want, status, controller.signal)
				stop = () => dropProxy(making, status, controller)
				signal?.aborted ? stop() : signal?.addEventListener('abort', stop)
				const handedIn = await handInPass(version.id, making, status, controller)
				// Stopped, also while it went up: no failure
				if (signal?.aborted) {
					return { state: 'stopped', error: null }
				}
				if (!handedIn) {
					return { state: 'failed', error: null }
				}
				// A Proxy by hand or from another browser came first
				if (status.state === 'stopped') {
					return { state: 'stopped', error: t('deliver', 'Another browser is making the derived media, or they are there already.') }
				}
				// It ran through, but nothing came of it or the server took none
				return status.state === 'ready' && !status.given ? { state: 'skipped', error: status.refused } : status
			} finally {
				signal?.removeEventListener('abort', stop)
				delete this.proxies[version.id]
			}
		},
		/**
		 * Makes the Outdated Proxies of a Project anew in this browser, one
		 * Version after the other, wherever this tab goes in Deliver meanwhile
		 * (ADR 0020). Stopped or failed, what is not handed in yet stays as it was.
		 *
		 * @param {number} projectId - the Project
		 * @param {number[]} versionIds - its Versions with something outdated
		 * @return {Promise<?string>} why some of it could not be made, null when all was or it was stopped
		 */
		async remakeOutdated(projectId, versionIds) {
			const projects = useProjectsStore()
			const controller = new AbortController()
			this.remaking[projectId] = { total: versionIds.length, done: 0, versionId: null, controller }
			const run = this.remaking[projectId]
			let error = null
			try {
				for (const id of versionIds) {
					run.versionId = id
					const ended = await this.makeMissing({ id }, null, { again: true, signal: controller.signal }).catch((e) => ({ error: errorMessage(e) }))
					// Its card, and what is left, as the server has it now
					await projects.fetch(projectId).catch(() => {})
					if (controller.signal.aborted) {
						return null
					}
					const now = projects.details[projectId]?.assets.flatMap((asset) => asset.versions).find((version) => version.id === id)
					if (now?.outdated.length) {
						error ??= ended.error ?? t('deliver', 'This browser could not make the derived media.')
					}
					run.done++
				}
				return error
			} finally {
				delete this.remaking[projectId]
			}
		},
		/**
		 * A Proxy made by hand, from the Asset card (ADR 0020); the card shows
		 * how far its upload has got
		 *
		 * @param {{id: number, url: string}} version - the Version, with the WebDAV URL of its file
		 * @param {File} file - the Proxy
		 * @return {Promise<?string>} why it was not taken, null when it was
		 */
		async uploadProxy(version, file) {
			this.proxies[version.id] = { state: 'uploading', progress: 0, error: null }
			try {
				await uploadProxy(version.id, version.url, file, this.proxies[version.id])
				return null
			} catch (error) {
				return errorMessage(error) ?? t('deliver', 'The Proxy could not be uploaded.')
			} finally {
				delete this.proxies[version.id]
			}
		},
		/**
		 * @param {object} item - a finished upload, whose Version is read again
		 */
		async refresh(item) {
			try {
				const context = await getVersion(item.version.id)
				item.version = { ...context.versions.find((each) => each.id === item.version.id), manages: context.manages }
			} catch (error) {
				// Its Version is gone, deleted or taken out of Deliver: nothing is left to show; anything else is read again on the next round
				if (error.response?.status === 404) {
					this.drop([item])
				}
			}
		},
		/** Reads the Versions again every five seconds while derived media are being made */
		watch() {
			if (polling) {
				return
			}
			const unsettled = () => this.items.filter((item) => item.status === 'done' && item.version && !settled(item))
			const round = async () => {
				const open = unsettled()
				await Promise.all(open.map((item) => this.refresh(item)))
				open.filter(settled).forEach((item) => this.refreshProjects(item))
				// Read again: an upload that finished during this round found the timer still set and is only seen here
				polling = unsettled().length ? setTimeout(round, 5000) : null
			}
			polling = setTimeout(round, 5000)
		},
		/**
		 * @param {object} item - an upload whose Project should show it
		 */
		refreshProjects(item) {
			const projects = useProjectsStore()
			for (const [id, project] of Object.entries(projects.details)) {
				if (Number(id) === item.projectId || project.assets.some((asset) => asset.id === item.assetId)) {
					projects.fetch(Number(id)).catch(() => {})
				}
			}
		},
		/**
		 * @param {object} item - an upload
		 * @param {string} name - what its file is to be called in the folder
		 */
		rename(item, name) {
			item.renamed = name
			item.target = `${folderOf(item.target)}/${encodeURIComponent(name)}`
			// Its chunks, where it has some, were sent for another name
			item.strayed = Boolean(item.folder)
		},
		/**
		 * @param {object} item - an upload this tab sends, or sent until it stopped
		 * @param {boolean} left - whether this tab goes away, so another may go on with it at once
		 */
		remember(item, left = false) {
			const { key, name, renamed, size, lastModified, type, target, projectId, assetId, stackedOn, folder, loaded, status } = item
			// Status and speed too, so the other tabs show it just as this one does
			const shared = { name, renamed, size, lastModified, type, target, projectId, assetId, stackedOn, folder, loaded, status, speed: this.speed }
			write(key, { ...shared, seen: Date.now(), left })
		},
		/**
		 * @param {object} item - an upload that needs no going on with any more
		 */
		forget(item) {
			write(item.key, null)
		},
	},
})
