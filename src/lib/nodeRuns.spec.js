import { describe, expect, it } from 'vitest'
import { nodeRuns } from './nodeRuns.js'

/**
 * @return {{state: {busy: boolean, error: ?string}, runs: object}} runs that show into a plain object
 */
function shown() {
	const state = { busy: false, error: null }
	const runs = nodeRuns({
		busy: (on) => {
			state.busy = on
		},
		error: (message) => {
			state.error = message
		},
		message: (e) => e.message,
	})
	return { state, runs }
}

/**
 * @return {{promise: Promise<void>, resolve: () => void, reject: (e: Error) => void}} a request answered by hand
 */
function request() {
	let resolve, reject
	const promise = new Promise((yes, no) => {
		resolve = yes
		reject = no
	})
	return { promise, resolve, reject }
}

describe('nodeRuns', () => {
	it('waits while a request runs and shows what went wrong', async () => {
		const { state, runs } = shown()
		const pending = request()
		const done = runs.run(() => pending.promise)
		expect(state.busy).toBe(true)
		pending.reject(new Error('Forbidden'))
		await done
		expect(state).toEqual({ busy: false, error: 'Forbidden' })
	})

	it('drops what a request for the node before brings, answer or error, once the list moved on', async () => {
		const { state, runs } = shown()
		const [first, second] = [request(), request()]
		const seen = []
		const late = runs.run(async (current) => {
			await first.promise
			if (current()) {
				seen.push('A')
			}
		})
		const failing = runs.run(() => second.promise)
		runs.moveOn()
		expect(state.busy).toBe(false)
		const next = request()
		const now = runs.run(async (current) => {
			await next.promise
			if (current()) {
				seen.push('B')
			}
		})
		first.resolve()
		second.reject(new Error('Not found'))
		await Promise.all([late, failing])
		// Still waiting for B, with no error of A's
		expect(state).toEqual({ busy: true, error: null })
		next.resolve()
		await now
		expect(seen).toEqual(['B'])
		expect(state).toEqual({ busy: false, error: null })
	})

	it('drops an answer for a node the list has left and come back to', async () => {
		const { runs } = shown()
		const old = request()
		let kept = false
		const late = runs.run(async (current) => {
			await old.promise
			kept = current()
		})
		runs.moveOn()
		runs.moveOn()
		old.resolve()
		await late
		expect(kept).toBe(false)
	})
})
