import { describe, expect, it } from 'vitest'
import { atUpload, convertible, fits, frameShift, heavy, lightest, lowerTarget, needsProxy, offer, passOf, plays, proxyBytes, proxySize, scrubFits, scrubSize, thumbGrid, thumbSlot, verdict, videoBitrate, whyNot } from './proxyPlan.js'

const video = (codec, codecString) => ({ type: 'video', codec, codecString })
const audio = (codec) => ({ type: 'audio', codec })

describe('what browsers play, as the server decides it', () => {
	it.each([
		['MP4', [video('avc', 'avc1.64001f'), audio('aac')], true],
		['QuickTime File Format', [video('avc', 'avc1.4d401e')], true],
		['QuickTime File Format', [video('prores', 'apch'), audio('pcm-s16')], false],
		['MP4', [video('avc', 'avc1.6e0028'), audio('aac')], false],
		['MP4', [video('avc', 'avc1.7a0028'), audio('aac')], false],
		['MP4', [video('hevc', 'hvc1.1.6.L93.B0'), audio('aac')], false],
		['MP4', [video('avc', 'avc1.640028'), audio('aac'), audio('ac3')], false],
		['WebM', [video('vp9', 'vp09.00.10.08'), audio('opus')], true],
		['WebM', [video('av1', 'av01.0.04M.08'), audio('opus')], false],
		['Matroska', [video('avc', 'avc1.640028'), audio('flac')], true],
		['MPEG Transport Stream', [video('avc', 'avc1.640028'), audio('aac')], false],
		['WAVE', [audio('pcm-s24')], true],
		['MP3', [audio('mp3')], true],
		['FLAC', [audio('flac')], true],
		['Ogg', [audio('opus')], true],
		['ADTS', [audio('aac')], true],
		['WAVE', [audio('ulaw')], false],
	])('%s %o plays: %s', (format, tracks, expected) => {
		expect(plays(format, tracks)).toBe(expected)
	})

	it('converts only what the server reads the Frames of without ffmpeg', () => {
		expect(convertible('QuickTime File Format')).toBe(true)
		expect(convertible('Matroska')).toBe(true)
		expect(convertible('MPEG Transport Stream')).toBe(false)
	})
})

describe('each Frame of the Proxy', () => {
	/**
	 * Which picture each Frame of the output shows, as Mediabunny's Conversion fills a constant frame rate
	 * (its VideoEncoderWrapper): each picture goes to the last Frame begun at its time, replaces nothing where one is
	 * there already, and a gap repeats the one before
	 *
	 * @param {number[]} times - when each picture shows in the file, and where the last one ends
	 * @param {number} begin - where the conversion begins
	 * @param {number} rate - the frame rate
	 * @return {number[]} the pictures
	 */
	const framesOf = (times, begin, rate) => {
		const slot = (time) => Math.floor((time - begin) * rate) / rate
		const out = []
		let last = null
		let at = 0
		const pad = (until) => {
			for (let i = 1; i < Math.round((until - at) * rate); i++) {
				out.push(last)
			}
		}
		for (let n = 0; n < times.length - 1; n++) {
			const time = slot(times[n])
			if (last === null || time > at) {
				if (last !== null) {
					pad(time)
				}
				out.push(n)
				at = time
			}
			last = n
		}
		pad(slot(times.at(-1)))
		return out
	}

	const rates = [[24000, 1001], [24, 1], [25, 1], [30000, 1001], [30, 1], [50, 1], [60000, 1001], [60, 1]]
	// The rate's own time base, as MP4 and MOV mostly have, and those that round every time: QuickTime's, Matroska's, MPEG's
	const bases = [null, 600, 1000, 90000]
	it.each(rates.flatMap(([count, per]) => bases.map((base) => [(count / per).toFixed(3), base ?? 'exact', count, per, base])))('shows its own picture at %s fps with times in 1/%s s', (_, __, count, per, base) => {
		const tick = base ? (n) => Math.round(n * per * base / count) / base : (n) => n * per / count
		const wrong = []
		for (const frames of [2, 25, 557, 900, 1719, 1744, 1918, 2048, 4316]) {
			// The picture from the start, a little, and between two Frames after the sound
			for (const late of [0, 0.021, 7.5 * per / count]) {
				const lead = base ? Math.round(late * base) / base : late
				const times = Array.from({ length: frames + 1 }, (_, n) => lead + tick(n))
				const seconds = times[frames] - lead
				const shown = framesOf(times, -frameShift(lead, { frames, seconds }), frames / seconds)
				if (shown.length !== frames || shown.some((picture, frame) => picture !== frame)) {
					wrong.push({ frames, late })
				}
			}
		}
		expect(wrong).toEqual([])
	})

	it('begins at most a Frame earlier', () => {
		for (const lead of [0, 0.019, 0.02, 0.021, 0.04, 0.3]) {
			const shift = frameShift(lead, { frames: 100, seconds: 4 })
			expect(shift).toBeGreaterThanOrEqual(0)
			expect(shift).toBeLessThanOrEqual(0.04 + 1e-9)
		}
	})
})

describe('who gets a Proxy', () => {
	it('gets one when browsers cannot play it, however light', () => {
		expect(needsProxy(false, 1000, 10, 20)).toBe(true)
	})
	it('gets one above the Proxy bitrate threshold', () => {
		expect(needsProxy(true, 30e6, 10, 20)).toBe(true)
		expect(needsProxy(true, 20e6, 10, 20)).toBe(false)
	})
})

describe('the Proxy', () => {
	it('keeps the short side within the Proxy resolution, portrait too, in even pixels', () => {
		expect(proxySize({ width: 3840, height: 2160 }, 1080)).toEqual({ width: 1920, height: 1080 })
		expect(proxySize({ width: 1080, height: 1920 }, 720)).toEqual({ width: 720, height: 1280 })
		expect(proxySize({ width: 2048, height: 858 }, 720)).toEqual({ width: 1718, height: 720 })
		expect(proxySize({ width: 640, height: 360 }, 1080)).toEqual({ width: 640, height: 360 })
		expect(proxySize({ width: 3840, height: 2160 }, 1081).height).toBe(1080)
	})

	it('takes about 8 Mbit/s at 1080p and stays a tenth below the threshold with its sound', () => {
		expect(videoBitrate({ width: 1920, height: 1080 }, 20)).toBe(8e6)
		expect(videoBitrate({ width: 1280, height: 720 }, 20)).toBeCloseTo(3.56e6, -4)
		expect(videoBitrate({ width: 3840, height: 2160 }, 20)).toBe(18e6 - 160e3)
		expect(videoBitrate({ width: 1920, height: 1080 }, 5)).toBe(4.5e6 - 160e3)
	})

	it('needs room for ten minutes at 1080p of about 750 MB', () => {
		expect(proxyBytes(600, 8e6) / 1e6).toBeCloseTo(767, -1)
	})

	it('fits when it has the Frames of the original within half a Frame of its length', () => {
		const original = { frames: 1800, seconds: 1800 / 29.9985 }
		expect(fits({ frames: 1800, seconds: 1800 / 29.9985 + 0.01 }, original)).toBe(true)
		expect(fits({ frames: 1800, seconds: 1800 * 1001 / 30000 }, original), 'snapped to 29.97, it drifts a Frame').toBe(false)
		expect(fits({ frames: 1799, seconds: original.seconds }, original)).toBe(false)
	})
})

describe('the Thumbnail Strip the browser makes in the same pass', () => {
	it('has the grid of the server: a picture a second up to the cap, then fewer', () => {
		expect(thumbGrid(24, 600, { width: 1920, height: 1080 })).toEqual({ every: 1, count: 24, columns: 5, rows: 5, tileHeight: 90 })
		expect(thumbGrid(3600, 600, { width: 1920, height: 1080 })).toEqual({ every: 6, count: 600, columns: 25, rows: 24, tileHeight: 90 })
		expect(thumbGrid(0.5, 600, { width: 1080, height: 1920 })).toEqual({ every: 1, count: 1, columns: 1, rows: 1, tileHeight: 284 })
	})

	it('rounds the height to even as ffmpeg does', () => {
		expect(thumbGrid(10, 600, { width: 2048, height: 858 }).tileHeight).toBe(68)
	})

	it('puts each picture where the fps filter of ffmpeg does, the last before half past each mark winning', () => {
		// fps=1 on 25 fps takes frames 12, 37, 62: 0.48 s, 1.48 s, 2.48 s
		const second = { every: 1, count: 3 }
		expect(thumbSlot(second, 0)).toBe(0)
		expect(thumbSlot(second, 0.48)).toBe(0)
		expect(thumbSlot(second, 0.52)).toBe(1)
		expect(thumbSlot(second, 1.48)).toBe(1)
		expect(thumbSlot(second, 2.52)).toBeNull()
		// fps=1/6 takes 2.96 s, 8.96 s
		expect(thumbSlot({ every: 6, count: 600 }, 2.96)).toBe(0)
		expect(thumbSlot({ every: 6, count: 600 }, 3)).toBe(1)
	})
})

describe('why this browser makes no Proxy', () => {
	const hevc = { codec: 'hevc' }
	it.each([
		['a codec other browsers may decode', { video: true, container: 'MP4', undecodable: hevc }, 'codec'],
		['a track Mediabunny cannot name', { video: true, container: 'QuickTime File Format', undecodable: { codec: null } }, 'format'],
		['HEVC in MPEG-TS, which the server cannot read', { video: true, container: 'MPEG Transport Stream', undecodable: hevc }, 'format'],
		['E-AC-3 in an audio-only .m4a', { video: false, container: 'MP4', undecodable: { codec: 'eac3' } }, 'format'],
		['nothing in the way before the encoder', { video: true, container: 'MP4', undecodable: undefined }, null],
	])('%s', (_, file, reason) => {
		expect(whyNot(file)).toBe(reason)
	})
})

describe('a Proxy above the Proxy bitrate threshold', () => {
	it('is measured by its bytes and length', () => {
		expect(heavy(3_000_000, 1, 20)).toBe(true)
		expect(heavy(3_000_000, 1, 25)).toBe(false)
		expect(heavy(1, 0, 2)).toBe(false)
	})

	it('is made again with the picture bitrate scaled by the overshoot, below the threshold', () => {
		// 10 Mbit/s came out as 30 with the sound: a third, aiming at 85 % of 20 Mbit/s
		const next = lowerTarget(10e6, 3.75e6, 1, 30)
		expect(next).toBeLessThan(10e6)
		expect(next).toBeCloseTo(10e6 * (25.5e6 - 160e3) / (30e6 - 160e3), -3)
		expect(lowerTarget(1, 1e9, 1, 2)).toBe(100_000)
	})
})

describe('the pass of the browser for derived media (#168)', () => {
	const seen = { reason: null, convertible: true, scrubbable: true, needsProxy: false }

	it('makes the Thumbnail Strip, Waveform and Scrub Proxy of every upload, the Proxy only where it gets one', () => {
		expect(atUpload(seen)).toEqual(['thumbs', 'waveform', 'scrub'])
		expect(atUpload({ ...seen, needsProxy: true })).toEqual(['proxy', 'thumbs', 'waveform', 'scrub'])
		expect(atUpload(null)).toEqual([])
		expect(passOf(seen, atUpload(seen))).toEqual({ proxy: false, thumbs: true, waveform: true, scrub: true })
	})

	it('makes only the Thumbnail Strip and Waveform where the server has ffmpeg (ADR 0023), also without an encoder', () => {
		expect(atUpload({ ...seen, needsProxy: true }, true)).toEqual(['thumbs', 'waveform'])
		expect(atUpload(null, true)).toEqual([])
		expect(passOf({ ...seen, reason: 'encoder', convertible: false, scrubbable: false, needsProxy: true }, atUpload(seen, true))).toEqual({ proxy: false, thumbs: true, waveform: true, scrub: false })
	})

	it('makes only what the Version lacks, and nothing when it lacks nothing', () => {
		expect(passOf(seen, ['scrub'])).toEqual({ proxy: false, thumbs: false, waveform: false, scrub: true })
		expect(passOf(seen, [])).toBe(null)
	})

	it('decodes without an H.264 encoder, but then makes no Scrub Proxy and no missing Proxy', () => {
		const noEncoder = { reason: 'encoder', convertible: false, scrubbable: false }
		expect(passOf(noEncoder, ['thumbs', 'waveform', 'scrub'])).toEqual({ proxy: false, thumbs: true, waveform: true, scrub: false })
		expect(passOf(noEncoder, ['scrub'])).toBe(null)
		expect(passOf(noEncoder, ['proxy', 'thumbs'])).toBe(null)
	})

	it('makes nothing of what this browser cannot decode', () => {
		expect(passOf({ ...seen, reason: 'codec' }, ['thumbs'])).toBe(null)
		expect(passOf({ ...seen, reason: 'format' }, ['thumbs'])).toBe(null)
		expect(passOf(null, ['thumbs'])).toBe(null)
	})

	it('decodes the Proxy where there is one, else the original', () => {
		expect(lightest({ url: '/original', derived: { proxy: { url: '/proxy' } } })).toBe('/proxy')
		expect(lightest({ url: '/original', derived: { proxy: { url: null } } })).toBe('/original')
		// An Outdated Proxy would pass its pictures on (ADR 0020); beside one made by hand only the Scrub Proxy may be outdated
		expect(lightest({ url: '/original', derived: { proxy: { url: '/proxy' } }, outdated: ['proxy', 'scrub'] })).toBe('/original')
		expect(lightest({ url: '/original', derived: { proxy: { url: '/proxy' } }, outdated: ['scrub'] })).toBe('/proxy')
	})
})

describe('the Scrub Proxy from the browser (#169)', () => {
	it('is 320 wide at most and of even height, as ffmpeg scales it', () => {
		expect(scrubSize({ width: 3840, height: 2160 })).toEqual({ width: 320, height: 180 })
		expect(scrubSize({ width: 1080, height: 1920 })).toEqual({ width: 320, height: 568 })
		expect(scrubSize({ width: 241, height: 135 })).toEqual({ width: 240, height: 134 })
	})

	it('goes in only below 0.5 Mbit/s', () => {
		expect(scrubFits(1_875_000, 60)).toBe(true)
		expect(scrubFits(3_750_000, 60)).toBe(false)
		expect(scrubFits(1, 0)).toBe(false)
	})
})

describe('what the card offers (#168)', () => {
	const noEncoder = { reason: 'encoder', convertible: false, scrubbable: false }

	it('offers the pass where this browser makes some of what is missing', () => {
		expect(offer(noEncoder, ['thumbs', 'scrub'])).toBe('make')
	})

	it('says why not where a Proxy, strip or Waveform is missing, and offers nothing for a Scrub Proxy alone', () => {
		expect(offer(noEncoder, ['proxy', 'thumbs'])).toBe('cannot')
		expect(offer({ reason: 'codec' }, ['thumbs'])).toBe('cannot')
		expect(offer(noEncoder, ['scrub'])).toBe(null)
		expect(offer(null, ['scrub'])).toBe(null)
	})
})

describe('what becomes of a Proxy the browser made', () => {
	const original = { frames: 50, seconds: 2 }

	it('keeps one that fits, and makes one above the threshold once more', () => {
		expect(verdict({ frames: 50, seconds: 2, bytes: 1e6 }, original, 20, false)).toBe('keep')
		expect(verdict({ frames: 50, seconds: 2, bytes: 1e7 }, original, 20, false)).toBe('again')
	})

	it('leaves it out of the pass where its Frames are off or the second go is above the threshold too', () => {
		expect(verdict({ frames: 49, seconds: 2, bytes: 1e6 }, original, 20, false)).toBe('frames')
		expect(verdict({ frames: 50, seconds: 2, bytes: 1e7 }, original, 20, true)).toBe('heavy')
	})
})
