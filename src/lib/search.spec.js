import { describe, expect, it } from 'bun:test'
import { hitPlace, hitRoute, searchable, snippet } from './search.js'

describe('searchable', () => {
	it('asks the server from two characters on, spaces aside', () => {
		expect(searchable('')).toBe(false)
		expect(searchable(' a ')).toBe(false)
		expect(searchable('ab')).toBe(true)
		// One character as people see it, even when it takes two code units
		expect(searchable('😀')).toBe(false)
	})
})

describe('snippet', () => {
	it('keeps a short Comment whole, the match as it is written', () => {
		expect(snippet('The Logo comes late', 'logo')).toEqual({ before: 'The ', match: 'Logo', after: ' comes late' })
	})

	it('cuts a long Comment at words around the match, with ellipses', () => {
		const body = 'one two three four five six seven eight nine ten MATCH eleven twelve thirteen fourteen fifteen sixteen'
		const { before, match, after } = snippet(body, 'match', 20)
		expect(match).toBe('MATCH')
		expect(before).toBe('…eight nine ten ')
		expect(after).toBe(' eleven twelve…')
	})

	it('reads lines as one, and the text with its spaces as typed', () => {
		expect(snippet('first line\n\nsecond  line', 'line second')).toEqual({ before: 'first ', match: 'line second', after: ' line' })
	})

	it('shows the start where the text is nowhere in it', () => {
		expect(snippet('@Anna Berg look here', 'anna.b')).toEqual({ before: '', match: '', after: '@Anna Berg look here' })
		expect(snippet('a '.repeat(100), 'zz', 10).after).toBe('a a a a a a a a a a…')
	})
})

describe('hitPlace', () => {
	const clock = { fps: { num: 25, den: 1 }, mode: 'smpte', startFrame: 0, dropFrame: false }

	it('shows a Comment\'s Frame or Range, one about the whole Asset as such, and nothing on a Still (story 195)', () => {
		expect(hitPlace({ inFrame: 30, outFrame: null, clock })).toBe('00:00:01:05')
		expect(hitPlace({ inFrame: 30, outFrame: 60, clock })).toBe('00:00:01:05 – 00:00:02:10')
		expect(hitPlace({ inFrame: null, outFrame: null, clock })).toBe('Whole Asset')
		expect(hitPlace({ inFrame: 0, outFrame: null, clock: { ...clock, still: true } })).toBeNull()
	})
})

describe('hitRoute', () => {
	it('opens a Project, an Asset at its Version and a Comment where it is', () => {
		expect(hitRoute('projects', { id: 4 })).toEqual({ path: '/projects/4' })
		expect(hitRoute('assets', { id: 9, versionId: 12 })).toEqual({ path: '/versions/12' })
		expect(hitRoute('comments', { id: 30, versionId: 12 })).toEqual({ path: '/versions/12', query: { comment: '30' } })
	})
})
