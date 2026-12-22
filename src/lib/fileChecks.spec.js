import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkQueue, tally } from './fileChecks.js'

describe('checkQueue', () => {
	beforeEach(() => {
		vi.useFakeTimers()
	})
	afterEach(() => {
		vi.useRealTimers()
	})

	/**
	 * Checks as the browser runs them: each takes its time, or never ends of itself, until it is given up
	 *
	 * @param {number[]} times - milliseconds each takes, Infinity for storage that never answers
	 * @return {{ended: Array<{found: ?object, at: number}>, started: number[], most: () => number}} what became of each and when, in which order they started, and how many ran at once at most
	 */
	function run(times) {
		const queue = checkQueue(4, 20_000)
		const begin = Date.now()
		const ended = []
		const started = []
		let now = 0
		let most = 0
		times.forEach((time, i) => {
			queue.add(String(i), (signal) => new Promise((resolve, reject) => {
				started.push(i)
				most = Math.max(most, ++now)
				const end = (settle) => () => {
					now--
					settle({ i })
				}
				if (time < Infinity) {
					setTimeout(end(resolve), time)
				}
				signal.addEventListener('abort', end(reject))
			})).then((found) => {
				ended[i] = { found, at: Date.now() - begin }
			})
		})
		return { queue, ended, started, most: () => most }
	}

	it('gives up on none that only had to wait for its turn', async () => {
		const { ended, most } = run(Array(60).fill(2500))
		await vi.advanceTimersByTimeAsync(60_000)
		expect(ended.filter(({ found }) => found)).toHaveLength(60)
		expect(ended.at(-1).at).toBe(37_500)
		expect(most()).toBe(4)
	})

	it('reads those behind files that never answer, each of which it gives up 20 seconds after its own start', async () => {
		const { ended } = run([...Array(8).fill(Infinity), ...Array(12).fill(100)])
		await vi.advanceTimersByTimeAsync(60_000)
		expect(ended.map(({ found }) => found !== null)).toEqual([...Array(8).fill(false), ...Array(12).fill(true)])
		expect(ended.slice(0, 8).map(({ at }) => at)).toEqual([...Array(4).fill(20_000), ...Array(4).fill(40_000)])
		expect(ended.at(-1).at).toBeLessThan(41_000)
	})

	it('takes those asked for next, in their order', async () => {
		const { queue, started } = run(Array(8).fill(1000))
		// Running, or not there at all, one changes nothing
		queue.first(['7', '6', '0', 'none'])
		await vi.advanceTimersByTimeAsync(3000)
		expect(started).toEqual([0, 1, 2, 3, 6, 7, 4, 5])
	})

	it('has those ticked now wait only for what runs, not for all that were ticked before', async () => {
		const { queue, ended } = run([...Array(20).fill(Infinity), ...Array(3).fill(100)])
		queue.first(['20', '21', '22'])
		await vi.advanceTimersByTimeAsync(21_000)
		expect(ended.slice(20).map(({ found, at }) => [found !== null, at])).toEqual(Array(3).fill([true, 20_100]))
	})

	it('gives up all when it stops, and takes new ones after', async () => {
		const { queue, ended, started } = run([...Array(6).fill(Infinity)])
		queue.stop()
		await vi.advanceTimersByTimeAsync(0)
		expect(ended).toEqual(Array(6).fill({ found: null, at: 0 }))
		expect(started).toEqual([0, 1, 2, 3])
		await expect(queue.add('new', async () => 'read')).resolves.toBe('read')
	})
})

describe('tally', () => {
	const make = { offered: 'make', unread: false }
	const cannot = { reason: 'codec', unread: false }
	const nothing = { offered: null, unread: false }
	const unread = { reason: 'unread', unread: true }

	it('waits for all of them', () => {
		expect(tally([make, null, null], false)).toEqual({ says: 'checking', makes: 1, checked: 1, left: 2, unread: 0 })
		expect(tally([make, make, make], false)).toEqual({ says: 'make', makes: 3, checked: 3, left: 0, unread: 0 })
	})

	it('offers what there is once it has waited, and says what is left out', () => {
		expect(tally([make, null, unread], true)).toEqual({ says: 'make', makes: 1, checked: 2, left: 1, unread: 1 })
		expect(tally([make, make, unread], false)).toEqual({ says: 'make', makes: 2, checked: 3, left: 0, unread: 1 })
	})

	it('goes on checking while there is nothing to make yet', () => {
		expect(tally([unread, cannot, null], true)).toMatchObject({ says: 'checking', checked: 2, left: 1 })
	})

	it('says so where files could not be read, and nothing where this browser cannot make anything', () => {
		expect(tally([unread, unread, cannot], true)).toMatchObject({ says: 'unread', unread: 2 })
		expect(tally([cannot, nothing], true)).toBeNull()
		expect(tally([], false)).toBeNull()
	})
})
