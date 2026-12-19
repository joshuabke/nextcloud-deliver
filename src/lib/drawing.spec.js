import { describe, expect, it } from 'vitest'
import { containedBox, drawingsAt, drawingsShown, keeps, redoPile, shapePath } from './drawing.js'

describe('drawing', () => {
	it('finds where a contained picture sits', () => {
		const close = (box, expected) => Object.entries(expected).forEach(([key, value]) => expect(box[key]).toBeCloseTo(value, 6))
		close(containedBox(1920, 1080, 1000, 1000), { left: 0, top: 218.75, width: 1000, height: 562.5 })
		close(containedBox(1080, 1920, 1000, 500), { left: 359.375, top: 0, width: 281.25, height: 500 })
	})

	it('draws boxes, arrows and strokes in screen pixels', () => {
		expect(shapePath({ tool: 'box', points: [[0.1, 0.1], [0.5, 0.5]] }, 100, 200)).toBe('M10.0 20.0H50.0V100.0H10.0Z')
		expect(shapePath({ tool: 'pen', points: [[0, 0], [1, 1]] }, 10, 10)).toBe('M0.0 0.0L10.0 10.0')
		expect(shapePath({ tool: 'arrow', points: [[0, 0.5], [1, 0.5]] }, 100, 100)).toMatch(/^M0\.0 50\.0L100\.0 50\.0M/)
	})

	it('keeps a stroke point only once the pen moved', () => {
		expect(keeps([], [0, 0])).toBe(true)
		expect(keeps([[0, 0]], [0.001, 0])).toBe(false)
		expect(keeps([[0, 0]], [0.01, 0])).toBe(true)
	})

	it('shows the drawings of Comments on the Frame or around it', () => {
		const shapes = [{ tool: 'pen', color: '#ff0000', points: [[0, 0]] }]
		const comments = [
			{ id: 1, inFrame: 10, outFrame: null, annotation: shapes },
			{ id: 2, inFrame: 5, outFrame: 20, annotation: shapes },
			{ id: 3, inFrame: 10, outFrame: null, annotation: null },
			// About the whole Asset: no Frame, so on none, Frame 0 of a still neither
			{ id: 4, inFrame: null, outFrame: null, annotation: shapes },
		]
		expect(drawingsAt(comments, 10).map((c) => c.id)).toEqual([1, 2])
		expect(drawingsAt(comments, 0)).toEqual([])
		expect(drawingsAt(comments, 11).map((c) => c.id)).toEqual([2])
	})

	describe('every Drawing on the Frame at once', () => {
		const red = [{ tool: 'pen', color: '#ff0000', points: [[0, 0], [1, 1]] }]
		const blue = [{ tool: 'box', color: '#0a84ff', points: [[0.2, 0.2], [0.4, 0.4]] }]
		const green = [{ tool: 'arrow', color: '#34c759', points: [[0.5, 0.5], [0.9, 0.9]] }]
		const video = [
			{ id: 1, inFrame: 10, outFrame: null, resolved: false, annotation: red },
			{ id: 2, inFrame: 10, outFrame: null, resolved: false, annotation: blue },
			{ id: 3, inFrame: 4, outFrame: 30, resolved: false, annotation: green },
			{ id: 4, inFrame: 10, outFrame: null, resolved: false, annotation: null },
			{ id: 5, inFrame: 12, outFrame: null, resolved: false, annotation: red },
		]
		const shown = (comments, frame, options) => drawingsShown(comments, frame, options).map(({ id, faded }) => [id, faded])

		it('shows each Drawing on the Frame and on a Range around it, none faded while none is selected', () => {
			expect(shown(video, 10)).toEqual([[1, false], [2, false], [3, false]])
			expect(drawingsShown(video, 10).map((each) => each.shapes)).toEqual([red, blue, green])
			expect(shown(video, 12)).toEqual([[3, false], [5, false]])
			expect(shown(video, 31)).toEqual([])
		})

		it('puts the selected Comment\'s Drawing on top and lets the others step back', () => {
			expect(shown(video, 10, { selected: 1 })).toEqual([[2, true], [3, true], [1, false]])
			expect(shown(video, 10, { selected: 3 })).toEqual([[1, true], [2, true], [3, false]])
		})

		it('fades nothing where the selected Comment has no Drawing on this Frame', () => {
			expect(shown(video, 10, { selected: 5 })).toEqual([[1, false], [2, false], [3, false]])
			expect(shown(video, 10, { selected: 4 })).toEqual([[1, false], [2, false], [3, false]])
		})

		it('leaves off what the list\'s filter or search hides, but for the selected Comment', () => {
			const listed = video.filter((comment) => comment.id !== 2)
			expect(shown(video, 10, { listed })).toEqual([[1, false], [3, false]])
			expect(shown(video, 10, { listed: [] })).toEqual([])
			// Selected, as a jump to a Comment the filter hides selects it
			expect(shown(video, 10, { listed: [], selected: 2 })).toEqual([[2, false]])
		})

		it('leaves off a resolved Comment\'s Drawing unless it is selected or the list shows the resolved alone', () => {
			const done = video.map((comment) => comment.id === 2 ? { ...comment, resolved: true } : comment)
			expect(shown(done, 10)).toEqual([[1, false], [3, false]])
			expect(shown(done, 10, { selected: 2 })).toEqual([[1, true], [3, true], [2, false]])
			expect(shown(done, 10, { listed: [done[1]], resolved: true })).toEqual([[2, false]])
		})

		it('keeps a still, all its Comments on Frame 0, to those the list shows, and the selected one first', () => {
			const still = [
				{ id: 7, inFrame: 0, outFrame: null, resolved: false, annotation: red },
				{ id: 8, inFrame: 0, outFrame: null, resolved: true, annotation: blue },
				{ id: 9, inFrame: 0, outFrame: null, resolved: false, annotation: green },
				{ id: 10, inFrame: 0, outFrame: null, resolved: false, annotation: [] },
			]
			expect(shown(still, 0)).toEqual([[7, false], [9, false]])
			expect(shown(still, 0, { selected: 7 })).toEqual([[9, true], [7, false]])
			// With a drawing, by Carl alone: the list's own choice
			expect(shown(still, 0, { listed: [still[2]] })).toEqual([[9, false]])
			expect(shown(still, 0, { listed: [still[1]], resolved: true, selected: 8 })).toEqual([[8, false]])
		})
	})
})

describe('redoPile', () => {
	const [a, b, c, d] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]

	it('keeps what Undo took, the last on top', () => {
		expect(redoPile([a, b, c], [a, b], [])).toEqual([c])
		expect(redoPile([a, b], [a], [c])).toEqual([c, b])
	})

	it('gives it back to Redo, from the top', () => {
		expect(redoPile([a], [a, b], [c, b])).toEqual([c])
		expect(redoPile([a, b], [a, b, c], [c])).toEqual([])
	})

	it('forgets it all once something new is drawn or the strokes go', () => {
		expect(redoPile([a, b], [a, b, d], [c])).toEqual([])
		expect(redoPile([a, b], [], [c])).toEqual([])
	})
})
