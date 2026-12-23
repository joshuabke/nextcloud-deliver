import { describe, expect, it } from 'vitest'
import { AUDIO_MODES, formatAt, formatLength, formatRange, frameToTime, lengthIn, MODES, modesFor, runtime, smpte, stepOf, stopTime, timeToFrame } from './timecode.js'

const PAL = { num: 25, den: 1 }
const FILM = { num: 24000, den: 1001 }
const NTSC = { num: 30000, den: 1001 }

describe('frames and seconds', () => {
	it('reads the frame a position falls into', () => {
		expect(timeToFrame(0, PAL)).toBe(0)
		expect(timeToFrame(0.039, PAL)).toBe(0)
		expect(timeToFrame(0.04, PAL)).toBe(1)
		expect(timeToFrame(-1, PAL)).toBe(0)
	})

	it('seeks to the middle of a frame so the browser shows that frame', () => {
		expect(frameToTime(0, PAL)).toBeCloseTo(0.02)
		expect(timeToFrame(frameToTime(37, PAL), PAL)).toBe(37)
		expect(timeToFrame(frameToTime(37, FILM), FILM)).toBe(37)
	})

	it('never seeks a stopped element to where it stands, also a few steps past what its clock told, and leaves the middle of the Frame by next to nothing', () => {
		for (const fps of [FILM, PAL, NTSC, { num: 30, den: 1 }, { num: 60000, den: 1001 }, { num: 120, den: 1 }, { num: 16, den: 1 }]) {
			for (const frame of [0, 1, 10, 87, 1797, 215783]) {
				const middle = frameToTime(frame, fps)
				// Without sound the clock goes in steps of 0.1 ms: each one around the middle, and right on it
				const steps = Array.from({ length: 41 }, (_, i) => (Math.round(middle * 1e4) + i - 20) / 1e4)
				for (const clock of [middle, ...steps]) {
					const to = stopTime(frame, fps, clock)
					for (const ranOn of [0, 1e-4, 2e-4, 5e-4]) {
						// A browser counts in microseconds
						expect(Math.abs(to - clock - ranOn)).toBeGreaterThan(2e-6)
					}
					// Pictures that start after sound with a run-up may change less than a millisecond from the middle
					expect(Math.abs(to - middle)).toBeLessThan(2e-4)
				}
			}
		}
		// Anywhere else it is the middle, as for any seek
		expect(stopTime(87, PAL, 3.51)).toBe(frameToTime(87, PAL))
	})

	it('takes the length the server counted, else the nearest whole Frame of a rounded duration', () => {
		expect(lengthIn({ durationFrames: 100, fps: PAL }, 4.02)).toBe(100)
		// 100 Frames at 30 fps as WebM rounds them, and 97 at 23.976 as MP4 does
		expect(lengthIn({ durationFrames: null, fps: { num: 30, den: 1 } }, 3.333)).toBe(100)
		expect(lengthIn({ durationFrames: null, fps: FILM }, 4.045708)).toBe(97)
		// A recording that never got its length
		expect(lengthIn({ durationFrames: null, fps: PAL }, Infinity)).toBe(0)
	})
})

describe('timecode display', () => {
	it('counts whole frames per timecode second, also at 23.976', () => {
		expect(smpte(0, PAL)).toBe('00:00:00:00')
		expect(smpte(24, PAL)).toBe('00:00:00:24')
		expect(smpte(25, PAL)).toBe('00:00:01:00')
		expect(smpte(1500, PAL)).toBe('00:01:00:00')
		expect(smpte(24, FILM)).toBe('00:00:01:00')
	})

	it('skips the dropped frame numbers at 29.97', () => {
		expect(smpte(1798, NTSC, true)).toBe('00:00:59;28')
		expect(smpte(1800, NTSC, true)).toBe('00:01:00;02')
		expect(smpte(17982, NTSC, true)).toBe('00:10:00;00')
	})

	it('follows the Project setting', () => {
		expect(formatAt(50, { fps: PAL, mode: 'frames' })).toBe('50')
		expect(formatAt(50, { fps: PAL, mode: 'seconds' })).toBe('2.00 s')
		expect(formatAt(50, { fps: PAL, mode: 'smpte' })).toBe('00:00:02:00')
	})

	it('starts SMPTE at the embedded start timecode, and only SMPTE', () => {
		const hourOne = { fps: PAL, startFrame: 90000 }
		expect(formatAt(50, { ...hourOne, mode: 'smpte' })).toBe('01:00:02:00')
		expect(formatAt(50, { ...hourOne, mode: 'frames' })).toBe('50')
		expect(formatAt(50, { ...hourOne, mode: 'seconds' })).toBe('2.00 s')
	})

	it('writes a length from nothing, whatever the start timecode', () => {
		const tenHours = { fps: PAL, startFrame: 900000 }
		expect(formatLength(100, { ...tenHours, mode: 'smpte' })).toBe('00:00:04:00')
		expect(formatLength(100, { ...tenHours, mode: 'frames' })).toBe('100')
		expect(formatLength(100, { ...tenHours, mode: 'seconds' })).toBe('4.00 s')
		expect(formatLength(1800, { fps: NTSC, startFrame: 107892, dropFrame: true })).toBe('00:01:00;02')
		// A Broadcast WAV that starts an hour into the session
		const wav = { fps: { num: 1000, den: 1 }, displayFps: PAL, startFrame: 3600000 }
		expect(formatLength(4000, { ...wav, mode: 'ms' })).toBe('0:04.000')
		expect(formatLength(4000, { ...wav, mode: 'smpte' })).toBe('00:00:04:00')
		expect(formatLength(4000, { ...wav, mode: 'frames' })).toBe('100')
	})

	it('writes a Range from its in to its out Frame', () => {
		expect(formatRange({ inFrame: 25, outFrame: null }, { fps: PAL })).toBe('00:00:01:00')
		expect(formatRange({ inFrame: 25, outFrame: 50 }, { fps: PAL, mode: 'frames' })).toBe('25 – 50')
	})
})

describe('audio in milliseconds (ADR 0007)', () => {
	const MS = { num: 1000, den: 1 }
	// A Take that starts 4:12.350 into the session, read in a 25 fps Project
	const audio = { fps: MS, displayFps: PAL, startFrame: 252350 }

	it('shows session time to the millisecond', () => {
		expect(formatAt(1234, { ...audio, mode: 'ms' })).toBe('4:13.584')
		expect(formatAt(0, { ...audio, mode: 'ms', startFrame: 3600000 })).toBe('1:00:00.000')
	})

	it('shows timecode and frames at the Project frame rate', () => {
		expect(formatAt(1234, { ...audio, mode: 'smpte' })).toBe('00:04:13:14')
		expect(formatAt(1234, { ...audio, mode: 'frames' })).toBe('30')
	})

	it('offers milliseconds first for audio, and the old modes for video', () => {
		expect(modesFor(audio)).toEqual(AUDIO_MODES)
		expect(AUDIO_MODES[0]).toBe('ms')
		expect(modesFor({ fps: PAL })).toEqual(MODES)
	})

	it('steps by a Frame of the Project, not by a millisecond', () => {
		expect(stepOf(audio)).toBe(40)
		expect(stepOf({ fps: MS, displayFps: FILM })).toBe(42)
		expect(stepOf({ fps: PAL })).toBe(1)
	})
})

describe('runtime on a card (story 130)', () => {
	it('reads m:ss below an hour and h:mm:ss from one', () => {
		expect(runtime(49 * 25, { num: 25, den: 1 })).toBe('0:49')
		expect(runtime(17982, { num: 24000, den: 1001 })).toBe('12:30')
		expect(runtime(3725000, { num: 1000, den: 1 })).toBe('1:02:05')
	})

	it('is unknown until probed', () => {
		expect(runtime(null, { num: 25, den: 1 })).toBeNull()
		expect(runtime(100, { num: null, den: null })).toBeNull()
	})
})
