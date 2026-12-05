/**
 * Uploads into Files through Nextcloud's WebDAV, in chunks once a file is
 * larger than one, so a cut of several gigabytes passes size limits of
 * proxies and goes on where it stopped (spec: Discovery and stacking). The
 * request function is axios or a fake of it, so only `browserEnv` touches `window`, when called.
 */
import { localModified } from './original.js'

/**
 * @param {AbortSignal} signal - stops the upload; a cancel ends the waiting too
 * @return {{signal: AbortSignal, online: () => boolean, untilOnline: () => Promise<void>, sleep: (seconds: number) => Promise<void>}} how uploadFile waits in a browser
 */
export function browserEnv(signal) {
	return {
		signal,
		online: () => navigator.onLine,
		untilOnline: () => new Promise((resolve) => {
			window.addEventListener('online', resolve, { once: true })
			signal.addEventListener('abort', resolve, { once: true })
		}),
		sleep: (seconds) => new Promise((resolve) => {
			setTimeout(resolve, seconds * 1000)
			signal.addEventListener('abort', resolve, { once: true })
		}),
	}
}

/**
 * @param {{headers: object}} response - Nextcloud's answer to a finished upload
 * @return {number} the file id; OC-FileId carries the instance id after the number, as in 00000123ocabc123
 */
function fileIdOf(response) {
	return parseInt(response.headers['oc-fileid'], 10)
}

/**
 * @param {{headers?: object}} response - Nextcloud's answer to a finished upload
 * @return {?string} the ETag of the content it took, without quotes; null where it gives none
 */
export function etagOf(response) {
	const etag = response?.headers?.['oc-etag'] ?? response?.headers?.etag
	return typeof etag === 'string' && etag !== '' ? etag.replace(/^(W\/)?"|"$/g, '') : null
}

/** So many taken names are walked past: a server that answers anything, with a login page say, has every one of them */
export const NAMES = 100

/** Pauses between attempts after a server error, in seconds */
const BACKOFF = [1, 2, 4, 8, 16]

/**
 * @param {number} size - the file's size in bytes
 * @param {number} chunkSize - the server's largest chunk
 * @return {Array<{number: number, start: number, end: number}>} the chunks, numbered from 1 as Nextcloud wants them
 */
export function chunkPlan(size, chunkSize) {
	const plan = []
	for (let start = 0; start < size; start += chunkSize) {
		plan.push({ number: plan.length + 1, start, end: Math.min(size, start + chunkSize) })
	}
	return plan
}

/**
 * @param {string} xml - a PROPFIND answer for an upload folder, depth 1
 * @return {Map<number, number>} chunk number → its size, for the chunks the server has
 */
export function parseChunks(xml) {
	const chunks = new Map()
	for (const [, response] of xml.matchAll(/<(?:\w+:)?response>([\s\S]*?)<\/(?:\w+:)?response>/g)) {
		const name = response.match(/<(?:\w+:)?href>[^<]*\/(\d+)<\/(?:\w+:)?href>/)?.[1]
		const size = response.match(/<(?:\w+:)?getcontentlength>(\d+)</)?.[1]
		if (name && size) {
			chunks.set(Number(name), Number(size))
		}
	}
	return chunks
}

/**
 * @param {{name: string, size: number, lastModified: number}} record - an upload that stopped
 * @param {File} file - one picked or dropped since
 * @return {boolean} whether it is the same file, so the upload goes on with it
 */
export const sameFile = (record, file) => record.name === file.name && record.size === file.size && record.lastModified === file.lastModified

/**
 * @param {string} target - the WebDAV URL of a file
 * @return {string} that of its folder
 */
export const folderOf = (target) => target.slice(0, target.lastIndexOf('/'))

/**
 * @param {{status: string, target: string, assetId: ?number, name: string, size: number, lastModified: number}} item - an upload
 * @param {string} folderUrl - the WebDAV URL of a folder
 * @param {?number} assetId - the Asset the file is to be a Version of
 * @param {File} file - one picked or dropped for it
 * @return {boolean} whether the upload stopped and goes on with this file, also under the name it took in the folder
 */
export const goesOn = (item, folderUrl, assetId, file) => item.status === 'interrupted' && folderOf(item.target) === folderUrl && item.assetId === assetId && sameFile(item, file)

/** A tab touches the record of the upload it sends this often, in milliseconds */
export const HEARTBEAT = 10 * 1000
/** How long an upload that stopped is offered to go on with (story 135); Nextcloud drops its folder after a day */
const KEPT = 24 * 60 * 60 * 1000

/**
 * @param {{seen: number}} record - an unfinished upload, as a tab left it
 * @param {number} now - the time
 * @return {boolean} whether it is younger than a day, so its chunks may still be there
 */
export const current = (record, now) => now - record.seen < KEPT

/**
 * @param {{seen: number, left?: boolean}} record - an unfinished upload, as a tab left it
 * @param {number} now - the time
 * @return {boolean} whether another tab is still sending it, so this one must keep its hands off
 */
export const sentElsewhere = (record, now) => !record.left && now - record.seen <= 3 * HEARTBEAT

/**
 * Runs a request again after a lost network or a server error: while the
 * browser is offline it waits for the network without counting, a server
 * error is tried five more times with growing pauses.
 *
 * @param {() => Promise<object>} attempt - the request
 * @param {{signal?: AbortSignal, online: () => boolean, untilOnline: () => Promise<void>, sleep: (seconds: number) => Promise<void>, onPause?: (paused: boolean) => void}} env - how to wait
 * @return {Promise<object>} the response
 */
export async function retrying(attempt, { signal, online, untilOnline, sleep, onPause = () => {} }) {
	for (let tries = 0; ;) {
		try {
			return await attempt()
		} catch (error) {
			const status = error.response?.status
			if (signal?.aborted || (status !== undefined && status < 500)) {
				throw error
			}
			// Waiting ends with a cancel too, which then ends the upload
			if (!online()) {
				onPause(true)
				await untilOnline()
				if (signal?.aborted) {
					throw error
				}
				onPause(false)
				continue
			}
			if (tries >= BACKOFF.length) {
				throw error
			}
			await sleep(BACKOFF[tries++])
			if (signal?.aborted) {
				throw error
			}
		}
	}
}

/**
 * Puts a file into a folder of Files. It never replaces a file of the same
 * name: the name is checked first, and the last step refuses one that
 * appeared meanwhile. Where onTaken names another target, the upload goes on
 * there, with the chunks it sent.
 *
 * @param {object} options - what to upload, and how
 * @param {(config: object) => Promise<object>} options.request - axios, or a fake of it
 * @param {File} options.file - what to upload
 * @param {string} options.target - WebDAV URL the file gets
 * @param {?() => Promise<string>} [options.onTaken] - gives the next WebDAV URL to try where the last one is taken, a new one each time; null refuses the file
 * @param {string} options.uploadsUrl - WebDAV URL of the user's upload folders
 * @param {number} options.chunkSize - the server's largest chunk; 0 sends the file in one piece
 * @param {?string} options.folder - the upload folder of an upload that stopped, to go on with
 * @param {(folder: string) => void} options.onFolder - gets the upload folder once it exists, to go on after a reload
 * @param {(loaded: number) => void} options.onProgress - gets the bytes uploaded so far
 * @param {(etag: ?string) => void} [options.onEtag] - gets the ETag of the content the server took, so what is measured of it can be bound to it
 * @param {object} options.env - signal, online, untilOnline, sleep and onPause, as retrying takes them
 * @return {Promise<number>} the Nextcloud file id of the upload; fails with `unsure` where a file under its name may be this very upload
 */
export async function uploadFile({ request, file, target, onTaken = null, uploadsUrl, chunkSize, folder = null, onFolder = () => {}, onProgress = () => {}, onEtag = () => {}, env }) {
	const { signal } = env
	const send = (config) => retrying(() => request({ ...config, signal }), env)
	// Only a 404 says the name is free: a lost answer or a server error is asked again, any other answer fails the upload
	const taken = () => send({ method: 'HEAD', url: target }).then(() => true, (error) => {
		if (signal?.aborted || error.response?.status !== 404) {
			throw error
		}
		return false
	})
	// Files shows the file's own modification time, as after Nextcloud's own upload and a sync client, the same for all
	// its attempts, which also tells it from another file of its name after a lost answer. Out of range none is sent:
	// Nextcloud gives it the time it arrives, and nothing proves it after a lost answer
	const mtime = localModified(file)
	const stamp = mtime === null ? {} : { 'X-OC-Mtime': String(mtime) }
	// Whether an upload that stopped has no chunks left: joined, perhaps, though nobody heard
	let gone = false
	// Ask first, so a taken name is refused now rather than after the whole upload
	const findName = async () => {
		for (let tries = 0; await taken(); tries++) {
			if (!onTaken || tries >= NAMES) {
				throw Object.assign(new Error('taken'), { response: { status: 412 }, unsure: gone })
			}
			target = await onTaken()
		}
	}
	// The step that makes the file, under the next free name where another file took its own meanwhile. After a lost
	// answer a taken name may well be this very file, which nothing proves: refused then, neither adopted nor sent twice
	const finish = async (step) => {
		let lost = false
		const attempt = () => step().catch((error) => {
			lost ||= error.response?.status === undefined || error.response.status >= 500
			throw error
		})
		for (;;) {
			try {
				return await retrying(attempt, env)
			} catch (error) {
				const refused = target
				error.unsure = lost
				if (error.response?.status !== 412 || !onTaken || lost) {
					throw error
				}
				await findName()
				if (target === refused) {
					throw error
				}
			}
		}
	}
	if (!chunkSize || file.size <= chunkSize) {
		await findName()
		const response = await finish(() => request({
			method: 'PUT',
			url: target,
			data: file,
			headers: { 'Content-Type': file.type || 'application/octet-stream', 'If-None-Match': '*', ...stamp },
			onUploadProgress: (event) => onProgress(event.loaded),
			signal,
		}))
		onEtag(etagOf(response))
		return fileIdOf(response)
	}
	// The chunks the server still has from before; none when their folder is gone
	let have = new Map()
	if (folder) {
		have = await request({ method: 'PROPFIND', url: folder, headers: { Depth: '1' }, signal }).then((response) => parseChunks(response.data), () => null)
		if (have === null) {
			folder = null
			have = new Map()
			gone = true
			// A file under its name may be this very one, so it is refused as ever
			onTaken = null
		}
	}
	await findName()
	const headers = { Destination: target, 'OC-Total-Length': String(file.size) }
	if (!folder) {
		// No crypto.randomUUID: it needs a secure context, and an instance may run on plain http
		folder = `${uploadsUrl}/deliver-${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`
		await send({ method: 'MKCOL', url: folder, headers })
		onFolder(folder)
	}
	const plan = chunkPlan(file.size, chunkSize)
	const missing = plan.filter((chunk) => have.get(chunk.number) !== chunk.end - chunk.start)
	let done = file.size - missing.reduce((sum, chunk) => sum + chunk.end - chunk.start, 0)
	onProgress(done)
	for (const chunk of missing) {
		await send({
			method: 'PUT',
			url: `${folder}/${chunk.number}`,
			data: file.slice(chunk.start, chunk.end),
			headers: { ...headers, 'Content-Type': 'application/octet-stream' },
			onUploadProgress: (event) => onProgress(done + event.loaded),
		})
		done += chunk.end - chunk.start
		onProgress(done)
	}
	// A MOVE whose answer is lost (a proxy giving up while the server joins a large file) may have worked all the same.
	// Sent again, it would find its folder gone, so the file there is taken as this one where it has this one's size and
	// the time it sent; another file that took the name meanwhile has not, unless it is as large and as old to the second.
	// Without a time sent nothing is taken. An answer the server did give stands: a 412 means another file took the name
	// meanwhile, and that is not this one.
	return finish(async () => {
		try {
			const moved = await request({ method: 'MOVE', url: `${folder}/.file`, headers: { ...headers, ...stamp, Destination: target, Overwrite: 'F' }, signal })
			onEtag(etagOf(moved))
			return fileIdOf(moved)
		} catch (error) {
			const answered = error.response?.status !== undefined && error.response.status < 500
			const arrived = signal?.aborted || answered || mtime === null ? null : await ownFileAt(request, target, file.size, mtime, signal)
			if (arrived) {
				return arrived
			}
			throw error
		}
	})
}

/**
 * @param {(config: object) => Promise<object>} request - axios, or a fake of it
 * @param {string} url - WebDAV URL of a file
 * @param {number} size - the upload's size in bytes
 * @param {number} mtime - the modification time the upload gave the file, in seconds
 * @param {AbortSignal} [signal] - ends the request
 * @return {Promise<?number>} its file id where it has that size and time, else null
 */
function ownFileAt(request, url, size, mtime, signal) {
	return request({
		method: 'PROPFIND',
		url,
		headers: { Depth: '0' },
		data: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><oc:fileid/><d:getcontentlength/><d:getlastmodified/></d:prop></d:propfind>',
		signal,
	}).then(({ data }) => {
		const prop = (name) => data.match(new RegExp(`<(?:\\w+:)?${name}>([^<]*)<`))?.[1]
		const own = Number(prop('getcontentlength')) === size && Date.parse(prop('getlastmodified')) === mtime * 1000
		return own ? Number(prop('fileid')) || null : null
	}, () => null)
}

/**
 * @param {(config: object) => Promise<object>} request - axios, or a fake of it
 * @param {string} url - WebDAV URL of a file or folder
 * @param {AbortSignal} [signal] - ends the request
 * @return {Promise<?number>} its file id, or null when there is nothing
 */
export function fileIdAt(request, url, signal) {
	return request({
		method: 'PROPFIND',
		url,
		headers: { Depth: '0' },
		data: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><oc:fileid/></d:prop></d:propfind>',
		signal,
	}).then((response) => Number(response.data.match(/<(?:\w+:)?fileid>(\d+)</)?.[1]) || null, () => null)
}
