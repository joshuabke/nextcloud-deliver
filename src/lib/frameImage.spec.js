import { describe, expect, it, vi } from 'vitest'
import { frameAtProxySize, frameFileName, frameUrlOf, frameWays, posterSize, showFrame } from './frameImage.js'

const clock = { fps: { num: 25, den: 1 }, mode: 'frames', startFrame: 0, dropFrame: false }

describe('frameFileName', () => {
	it('names the picture after the file and the timecode of its Frame, whatever the time display', () => {
		expect(frameFileName('trailer v3.mov', 37, clock)).toBe('trailer v3_00-00-01-12.png')
	})

	it('counts from the Version\'s start timecode', () => {
		expect(frameFileName('cut.mp4', 12, { ...clock, startFrame: 25 * 3600 })).toBe('cut_01-00-00-12.png')
	})

	it('reads drop-frame timecode without a semicolon', () => {
		const ntsc = { fps: { num: 30000, den: 1001 }, mode: 'smpte', startFrame: 0, dropFrame: true }
		expect(frameFileName('cut.mov', 1800, ntsc)).toBe('cut_00-01-00-02.png')
	})

	it('keeps a name without an extension whole', () => {
		expect(frameFileName('master', 0, clock)).toBe('master_00-00-00-00.png')
		expect(frameFileName('.hidden', 0, clock)).toBe('.hidden_00-00-00-00.png')
	})
})

describe('frameWays', () => {
	const server = '/apps/deliver/versions/7/frame/__frame__'

	it('asks the server first, then reads the original, then takes what plays', () => {
		expect(frameWays({ frameUrl: server, original: 'original.mov', playing: 'proxy.mp4' })).toEqual(['server', 'original', 'playing'])
	})

	it('reads the original in this browser where the server cuts no Frames, as without ffmpeg', () => {
		expect(frameWays({ frameUrl: null, original: 'original.webm', playing: 'proxy.mp4' })).toEqual(['original', 'playing'])
	})

	it('takes what plays where that is the original already', () => {
		expect(frameWays({ frameUrl: null, original: 'original.webm', playing: 'original.webm' })).toEqual(['playing'])
	})

	it('takes the Proxy where no browser plays the original, and says so', () => {
		const sources = { frameUrl: null, original: null, playing: 'proxy.mp4' }
		expect(frameWays(sources)).toEqual(['playing'])
		expect(frameAtProxySize(sources)).toBe(true)
		expect(frameAtProxySize({ ...sources, frameUrl: server })).toBe(false)
		expect(frameAtProxySize({ frameUrl: null, original: 'original.webm', playing: 'proxy.mp4' })).toBe(false)
		expect(frameAtProxySize({ frameUrl: null, original: 'original.webm', playing: 'original.webm' })).toBe(false)
	})

	it('puts the Frame into the server\'s URL', () => {
		expect(frameUrlOf(server, 12)).toBe('/apps/deliver/versions/7/frame/12')
	})
})

describe('posterSize', () => {
	it('makes a large picture small enough for a card, in proportion (#391)', () => {
		expect(posterSize(3840, 2160)).toEqual({ width: 960, height: 540 })
		expect(posterSize(4096, 1716)).toEqual({ width: 960, height: 402 })
	})

	it('holds the long side of an upright picture to the same', () => {
		expect(posterSize(1080, 1920)).toEqual({ width: 540, height: 960 })
	})

	it('keeps a small picture as it is', () => {
		expect(posterSize(640, 360)).toEqual({ width: 640, height: 360 })
	})

	it('never makes a side vanish', () => {
		expect(posterSize(10000, 1)).toEqual({ width: 960, height: 1 })
	})
})

/** A media element as far as showFrame reads it: seeks end a tick later, unless it has no data */
class FakeElement extends EventTarget {
	constructor(readyState, currentTime = 0, { ends = true, after = 4 } = {}) {
		super()
		this.readyState = readyState
		this.after = after
		this.time = currentTime
		this.seeking = false
		this.seeks = 0
		this.ends = ends
	}

	get currentTime() {
		return this.time
	}

	set currentTime(seconds) {
		this.time = seconds
		this.seeks++
		this.seeking = true
		if (this.ends) {
			setTimeout(() => {
				this.seeking = false
				this.readyState = this.after
				this.dispatchEvent(new Event('seeked'))
			}, 0)
		}
	}
}

describe('showFrame', () => {
	it('seeks and waits until the element shows the picture there', async () => {
		const element = new FakeElement(4, 0)
		expect(await showFrame(element, 0.5)).toBe(true)
		expect([element.currentTime, element.seeks]).toEqual([0.5, 1])
	})

	it('does not seek an element without metadata, which would never end the seek (#391)', async () => {
		const element = new FakeElement(0, 0, { ends: false })
		expect(await showFrame(element, 0.5)).toBe(false)
		expect(element.seeks).toBe(0)
	})

	it('waits for the picture where a seek left the element without it for the moment, as a step just did', async () => {
		const element = new FakeElement(1, 0.5)
		element.seeking = true
		expect(await showFrame(element, 0.5)).toBe(true)
		expect(element.seeks).toBe(1)
	})

	it('tells where the seek ended without the picture', async () => {
		expect(await showFrame(new FakeElement(4, 0, { after: 1 }), 0.5)).toBe(false)
	})

	it('waits for no seek where the element stands at the time already', async () => {
		const element = new FakeElement(4, 0.5, { ends: false })
		expect(await showFrame(element, 0.5)).toBe(true)
		expect(element.seeks).toBe(0)
	})

	it('gives up on a seek that does not end in time, and leaves no listener behind', async () => {
		vi.useFakeTimers()
		try {
			const element = new FakeElement(4, 0, { ends: false })
			const removed = vi.spyOn(element, 'removeEventListener')
			const shown = showFrame(element, 0.5, 1000)
			await vi.advanceTimersByTimeAsync(1000)
			expect(await shown).toBe(false)
			expect(removed).toHaveBeenCalledWith('seeked', expect.any(Function))
		} finally {
			vi.useRealTimers()
		}
	})
})
