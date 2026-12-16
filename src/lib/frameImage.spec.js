import { describe, expect, it } from 'vitest'
import { frameFileName } from './frameImage.js'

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
