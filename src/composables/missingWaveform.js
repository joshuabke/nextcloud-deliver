import { watch } from 'vue'
import { decodeInTurn, giveWaveform } from '../api.js'
import { fpsValue } from '../lib/timecode.js'

/**
 * Without ffmpeg the first Member to open audio decodes its missing Waveform,
 * for everyone after: in the Review view the Version open, in Compare both
 * sides, one after the other (decodeInTurn).
 *
 * @param {() => Array<object|null>} versions - the Versions on screen
 * @param {() => Promise<void>} reload - reads them again once a Waveform is handed in
 */
export function useMissingWaveforms(versions, reload) {
	const decoded = new Set()
	watch(versions, (list) => {
		for (const each of list) {
			if (each?.audioOnly !== true || each.derived?.waveform?.state !== 'none' || !each.url || decoded.has(each.id)) {
				continue
			}
			decoded.add(each.id)
			decodeInTurn(each.url, () => {})
				.then((waveform) => giveWaveform(each.id, waveform, Math.max(1, Math.round(waveform.seconds * fpsValue(each.fps)))))
				.then(reload)
				// The player plays without a Waveform; the next visit tries again
				.catch(() => {})
		}
	}, { immediate: true })
}
