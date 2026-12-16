import { ref } from 'vue'
import { stillSize, stripTile } from '../lib/reviewRecord.js'
import { frameToTime } from '../lib/timecode.js'

/** How long one picture may take before the rest go without (a seek that never ends, say) */
const PATIENCE = 20000

/**
 * @param {EventTarget} target - a media element or a picture
 * @param {string} name - the event that says it is ready
 * @return {Promise<void>} settled by that event, an error or the patience running out
 */
function ready(target, name) {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => finish(reject, new Error('Timed out')), PATIENCE)
		const done = () => finish(resolve)
		const failed = () => finish(reject, new Error('Not readable'))
		/**
		 * @param {(error?: Error) => void} settle - resolve or reject
		 * @param {Error} [error] - why it failed
		 */
		function finish(settle, error) {
			clearTimeout(timer)
			target.removeEventListener(name, done)
			target.removeEventListener('error', failed)
			settle(error)
		}
		target.addEventListener(name, done)
		target.addEventListener('error', failed)
	})
}

/**
 * @param {CanvasImageSource} picture - what to draw
 * @param {number[]} part - the part of it to take: x, y, width, height
 * @return {Promise<{url: string, width: number, height: number}>} it as a JPEG of at most stillSize
 */
async function snapshot(picture, [x, y, width, height]) {
	const size = stillSize(width, height)
	const canvas = document.createElement('canvas')
	canvas.width = size.width
	canvas.height = size.height
	canvas.getContext('2d').drawImage(picture, x, y, width, height, 0, 0, size.width, size.height)
	const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
	return { url: URL.createObjectURL(blob), width: size.width, height: size.height }
}

/**
 * @param {string} url - a picture
 * @return {Promise<HTMLImageElement>} it, decoded
 */
async function picture(url) {
	const image = new Image()
	image.src = url
	await image.decode()
	return image
}

/**
 * The pictures of the Frames a Version's Comments point to, for its Review
 * Record (story 197), taken in this browser as the Frame download does: from
 * what plays, sought to each Frame in turn, or the Thumbnail Strip's nearest
 * small picture where nothing plays any more. No server renders them.
 *
 * @return {object} the pictures by Frame, how far it got, and take() to start
 */
export function useRecordStills() {
	/** Frame → {url, width, height} */
	const stills = ref(new Map())
	const taken = ref(0)
	const total = ref(0)
	const done = ref(false)
	/** Whether some pictures could not be taken */
	const failed = ref(false)
	const urls = []
	let stopped = false

	/**
	 * @param {number} frame - a Frame
	 * @param {{url: string, width: number, height: number}} still - its picture
	 */
	function keep(frame, still) {
		if (still.url.startsWith('blob:')) {
			urls.push(still.url)
		}
		stills.value = new Map(stills.value).set(frame, still)
		taken.value++
	}

	/**
	 * @param {object} source - as pictureSource gives it
	 * @param {number[]} frames - the Frames, forwards
	 * @param {{num: number, den: number}} fps - the Version's frame rate
	 */
	async function takeFrom(source, frames, fps) {
		if (source.kind === 'image') {
			const image = await picture(source.url)
			for (const frame of frames) {
				keep(frame, { url: source.url, width: image.naturalWidth, height: image.naturalHeight })
			}
			return
		}
		if (source.kind === 'strip') {
			const [index, sheet] = await Promise.all([fetch(source.thumbs.index).then((answer) => answer.json()), picture(source.thumbs.url)])
			const width = sheet.naturalWidth / index.columns
			const height = sheet.naturalHeight / index.rows
			for (const frame of frames) {
				const { column, row } = stripTile(frame, fps, index)
				keep(frame, await snapshot(sheet, [column * width, row * height, width, height]))
			}
			return
		}
		const video = document.createElement('video')
		video.muted = true
		video.preload = 'auto'
		const loaded = ready(video, 'loadeddata')
		video.src = source.url
		try {
			await loaded
			for (const frame of frames) {
				if (stopped) {
					return
				}
				// The middle of the Frame, as a step goes there: its start can show the one before
				const sought = ready(video, 'seeked')
				video.currentTime = frameToTime(frame, fps)
				await sought
				keep(frame, await snapshot(video, [0, 0, video.videoWidth, video.videoHeight]))
			}
		} finally {
			video.removeAttribute('src')
			video.load()
		}
	}

	/**
	 * @param {object|null} source - as pictureSource gives it; null for none
	 * @param {number[]} frames - the Frames, forwards
	 * @param {{num: number, den: number}} fps - the Version's frame rate
	 */
	async function take(source, frames, fps) {
		total.value = source ? frames.length : 0
		try {
			if (source && frames.length) {
				await takeFrom(source, frames, fps)
			}
		} catch {
			failed.value = true
		}
		done.value = true
	}

	/** Lets the pictures go with the view */
	function stop() {
		stopped = true
		urls.forEach((url) => URL.revokeObjectURL(url))
	}

	return { stills, taken, total, done, failed, take, stop }
}
