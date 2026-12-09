import { watch } from 'vue'
import { giveWaveform } from '../api.js'
import { fpsValue } from '../lib/timecode.js'
import { decodeWaveform } from '../lib/waveform.js'
import { hasFfmpeg } from '../store/uploads.js'

/** One after the other, but apart from the uploads' own turn, which a long mix read from the server would hold up */
let turn = Promise.resolve()

/**
 * Without ffmpeg the first Member to open audio decodes its missing Waveform,
 * for everyone after: in the Review view the Version open, in Compare both
 * sides, one after the other. With ffmpeg the server makes it.
 *
 * @param {() => Array<object|null>} versions - the Versions on screen
 * @param {() => Promise<void>} reload - reads them again once a Waveform is handed in
 */
export function useMissingWaveforms(versions, reload) {
	if (hasFfmpeg) {
		return
	}
	const decoded = new Set()
	watch(versions, (list) => {
		for (const each of list) {
			if (each?.audioOnly !== true || each.derived?.waveform?.state !== 'none' || !each.url || decoded.has(each.id)) {
				continue
			}
			decoded.add(each.id)
			turn = turn.then(() => decodeWaveform(each.url))
				.then((waveform) => giveWaveform(each.id, waveform, Math.max(1, Math.round(waveform.seconds * fpsValue(each.fps)))))
				.then(reload)
				// The player plays without a Waveform; the next visit tries again
				.catch(() => {})
		}
	}, { immediate: true })
}
