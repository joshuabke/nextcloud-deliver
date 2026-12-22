import { describe, expect, it } from 'vitest'
import { numbersOf, pictureSource, placeOf, recordClock, recordThreads, stillFrames, stillSize, stripReason, stripTile } from './reviewRecord.js'

const comment = (id, inFrame, createdAt, extra = {}) => ({ id, parentId: null, inFrame, outFrame: null, createdAt, ...extra })

describe('recordThreads', () => {
	it('lists the Comments in timeline order, numbered as written, with their Replies as written', () => {
		const comments = [
			comment(1, 50, 100),
			comment(2, 10, 200, { resolved: true }),
			{ ...comment(3, 50, 400), parentId: 1 },
			{ ...comment(4, 50, 300), parentId: 1 },
			comment(5, 10, 150),
		]
		const threads = recordThreads(comments)
		expect(threads.map((thread) => [thread.id, thread.number])).toEqual([[5, 2], [2, 3], [1, 1]])
		expect(threads[2].replies.map((reply) => reply.id)).toEqual([4, 3])
		expect(threads[1].resolved).toBe(true)
	})

	it('marks the Comments made before the file was overwritten, those of the same second too (ADR 0018)', () => {
		const comments = [comment(1, 0, 100), comment(2, 5, 200), comment(3, 9, 201), { ...comment(4, 0, 300), parentId: 1 }]
		expect(recordThreads(comments, 200).map((thread) => [thread.id, thread.overwrittenAt])).toEqual([[1, 200], [2, 200], [3, null]])
		expect(recordThreads(comments).every((thread) => thread.overwrittenAt === null)).toBe(true)
	})

	it('marks a Comment of a Source or an Excerpt by its own file, not the one shown (ADR 0026)', () => {
		const from = (overwrittenAt) => ({ from: { versionId: 9, overwrittenAt } })
		const comments = [comment(1, 0, 100), comment(2, 1, 100, from(null)), comment(3, 2, 100, from(300)), comment(4, 3, 400, from(300))]
		expect(recordThreads(comments, 200).map((thread) => thread.overwrittenAt)).toEqual([200, null, 300, null])
		expect(recordThreads(comments).map((thread) => thread.overwrittenAt)).toEqual([null, null, 300, null])
	})

	it('keeps Internal Comments with their Replies, marked, as only Members open the record (story 196)', () => {
		const comments = [comment(1, 0, 100, { internal: true }), { ...comment(2, 0, 200, { internal: true }), parentId: 1 }, comment(3, 5, 150)]
		const threads = recordThreads(comments)
		expect(threads.map((thread) => [thread.id, thread.internal, thread.replies.map((reply) => reply.id)])).toEqual([[1, true, [2]], [3, false, []]])
	})

	it('lists the Comments about the whole Asset first, with no Frame to take a picture of (story 195)', () => {
		const comments = [comment(1, 0, 100), comment(2, null, 300), comment(3, 40, 150), comment(4, null, 200)]
		const threads = recordThreads(comments)
		expect(threads.map((thread) => thread.id)).toEqual([4, 2, 1, 3])
		expect(stillFrames(threads)).toEqual([0, 40])
	})

	it('numbers as the Comment list does, by when they were written', () => {
		expect([...numbersOf([comment(7, 0, 5), comment(3, 0, 5), comment(1, 0, 9)])]).toEqual([[3, 1], [7, 2], [1, 3]])
	})

	it('numbers a Comment for a Member as for a Reviewer, who never sees the Internal ones before it (#409)', () => {
		const member = [comment(1, 0, 10), comment(2, 0, 20, { internal: true }), comment(3, 0, 30), comment(4, 0, 40, { internal: true }), comment(5, 0, 50)]
		const reviewer = member.filter((each) => !each.internal)
		expect([...numbersOf(member)]).toEqual([[1, 1], [3, 2], [5, 3]])
		expect(numbersOf(member)).toEqual(numbersOf(reviewer))
		expect(recordThreads(member).map((thread) => [thread.id, thread.number ?? null])).toEqual([[1, 1], [2, null], [3, 2], [4, null], [5, 3]])
	})

	it('leaves the Comments of a Source or an Excerpt shown across unnumbered, so the Version\'s own keep their numbers (ADR 0026)', () => {
		const own = [comment(1, 0, 10), comment(3, 0, 30)]
		const shown = [...own, comment(2, 0, 20, { from: { versionId: 9 } })]
		expect(numbersOf(shown)).toEqual(numbersOf(own))
	})
})

describe('places', () => {
	const video = { fps: { num: 25, den: 1 }, startFrame: 25 * 3600, mimeType: 'video/mp4' }

	it('writes SMPTE from the start timecode, whatever the Project shows', () => {
		const clock = recordClock(video, { num: 25, den: 1 })
		expect(placeOf({ inFrame: 30, outFrame: null }, video, clock)).toBe('01:00:01:05')
		expect(placeOf({ inFrame: 30, outFrame: 60 }, video, clock)).toBe('01:00:01:05 – 01:00:02:10')
	})

	it('keeps drop-frame counting', () => {
		const ntsc = { ...video, fps: { num: 30000, den: 1001 }, startFrame: 0, dropFrame: true }
		expect(placeOf({ inFrame: 1800, outFrame: null }, ntsc, recordClock(ntsc, { num: 25, den: 1 }))).toBe('00:01:00;02')
	})

	it('writes audio in milliseconds from its start', () => {
		const audio = { fps: { num: 1000, den: 1 }, startFrame: 0, audioOnly: true, mimeType: 'audio/wav' }
		expect(placeOf({ inFrame: 61500, outFrame: null }, audio, recordClock(audio, { num: 25, den: 1 }))).toBe('1:01.500')
	})

	it('writes a Comment about the whole Asset as such, without a timecode', () => {
		expect(placeOf({ inFrame: null, outFrame: null }, video, recordClock(video, { num: 25, den: 1 }))).toBe('Whole Asset')
	})

	it('gives a Still no place', () => {
		const still = { fps: { num: 1, den: 1 }, mimeType: 'image/png' }
		expect(placeOf({ inFrame: 0, outFrame: null }, still, recordClock(still, { num: 25, den: 1 }))).toBeNull()
	})
})

describe('pictureSource', () => {
	const ready = { state: 'ready', url: '/thumbs', index: '/thumbs.json' }

	it('takes the Proxy before the original, the original where there is none', () => {
		expect(pictureSource({ url: '/dav/cut.mov', derived: { proxy: { url: '/proxy' } } })).toEqual({ kind: 'video', url: '/proxy' })
		expect(pictureSource({ url: '/dav/cut.mp4', derived: {} })).toEqual({ kind: 'video', url: '/dav/cut.mp4' })
	})

	it('never takes an original no browser plays', () => {
		expect(pictureSource({ url: '/dav/cut.mxf', playable: false, derived: { thumbs: ready } })).toEqual({ kind: 'strip', thumbs: ready })
	})

	it('takes the Thumbnail Strip where the file is gone', () => {
		expect(pictureSource({ url: null, state: 'missing', derived: { thumbs: ready } })).toEqual({ kind: 'strip', thumbs: ready })
		expect(pictureSource({ url: null, state: 'missing', derived: { thumbs: { state: 'queued' } } })).toBeNull()
	})

	it('says the file is gone only where it is, else that no browser plays it', () => {
		const missing = { url: null, state: 'missing', derived: { thumbs: ready } }
		const mxf = { url: '/dav/cut.mxf', playable: false, derived: { proxy: { state: 'failed' }, thumbs: ready } }
		expect(stripReason(missing, pictureSource(missing))).toBe('gone')
		expect(stripReason(mxf, pictureSource(mxf))).toBe('unplayable')
		expect(stripReason({ url: '/dav/cut.mp4' }, pictureSource({ url: '/dav/cut.mp4' }))).toBeNull()
	})

	it('takes a Still as it is, and nothing for audio', () => {
		expect(pictureSource({ url: '/dav/frame.png', mimeType: 'image/png' })).toEqual({ kind: 'image', url: '/dav/frame.png' })
		expect(pictureSource({ url: null, mimeType: 'image/png' })).toBeNull()
		expect(pictureSource({ url: '/dav/mix.wav', audioOnly: true, mimeType: 'audio/wav', derived: { thumbs: ready } })).toBeNull()
	})
})

describe('stills', () => {
	it('takes each Frame once, forwards', () => {
		expect(stillFrames([{ inFrame: 40 }, { inFrame: 3 }, { inFrame: 40 }, { inFrame: 0 }])).toEqual([0, 3, 40])
	})

	it('finds the nearest picture of the Thumbnail Strip, the last one past its end', () => {
		const strip = { count: 10, every: 2, columns: 4 }
		const fps = { num: 25, den: 1 }
		expect(stripTile(0, fps, strip)).toEqual({ column: 0, row: 0 })
		expect(stripTile(149, fps, strip)).toEqual({ column: 2, row: 0 })
		expect(stripTile(150, fps, strip)).toEqual({ column: 3, row: 0 })
		expect(stripTile(10000, fps, strip)).toEqual({ column: 1, row: 2 })
	})

	it('keeps pictures at most 1280 pixels wide', () => {
		expect(stillSize(3840, 2160)).toEqual({ width: 1280, height: 720 })
		expect(stillSize(320, 180)).toEqual({ width: 320, height: 180 })
	})
})
