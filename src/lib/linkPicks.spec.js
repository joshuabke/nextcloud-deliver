import { describe, expect, it } from 'vitest'
import { afterPicks, linkPicks } from './linkPicks.js'

/** Saves that answer when told, each with what was sent */
function server() {
	const sent = []
	return {
		sent,
		save: (assetIds) => new Promise((resolve, reject) => sent.push({ assetIds, answer: () => resolve(assetIds), refuse: (message) => reject(new Error(message)) })),
	}
}
const settle = () => new Promise((resolve) => setTimeout(resolve))
/** A link as the page has it, each test with an id of its own */
let id = 0
const link = (assetIds, projectId = 1) => ({ id: ++id, projectId, assetIds })

describe('the Assets picked for a Review Link', () => {
	it('are saved one selection at a time, the latest last', async () => {
		const { sent, save } = server()
		const picks = linkPicks(link([1]))
		const done = picks.pick([1, 2], save)
		picks.pick([1, 2, 3], save)
		picks.pick([2, 3], save)
		expect(picks.picked.value).toEqual([2, 3])
		expect(sent.map((each) => each.assetIds)).toEqual([[1, 2]])
		sent[0].answer()
		await settle()
		expect(sent.map((each) => each.assetIds)).toEqual([[1, 2], [2, 3]])
		sent[1].answer()
		await done
		expect(picks.picked.value).toEqual([2, 3])
	})

	it('go back to what the link shows when the server refuses them', async () => {
		const { sent, save } = server()
		const picks = linkPicks(link([1]))
		const done = picks.pick([1, 2], save)
		sent[0].refuse('Not now')
		await done
		expect(picks.picked.value).toEqual([1])
		expect(picks.error.value.message).toBe('Not now')
	})

	it('are there when the link is opened again, while they are saved and until a list read afterwards has come', async () => {
		const { sent, save } = server()
		const stale = link([1])
		linkPicks(stale).pick([1, 2], save)
		linkPicks(stale).pick([2], save)
		expect(linkPicks(stale).picked.value).toEqual([2])

		// The list waits for the saves
		let read = 0
		let arrive
		const list = afterPicks(1, () => {
			read++
			return new Promise((resolve) => {
				arrive = resolve
			})
		})
		sent[0].answer()
		await settle()
		expect(read).toBe(0)
		sent[1].answer()
		await settle()
		expect(read).toBe(1)
		expect(linkPicks(stale).picked.value).toEqual([2])
		linkPicks(stale).follow([1])
		expect(linkPicks(stale).picked.value).toEqual([2])

		arrive('the links')
		expect(await list).toBe('the links')
		expect(linkPicks({ ...stale, assetIds: [2, 3] }).picked.value).toEqual([2, 3])
	})

	it('outlast a list that was read before the last of them was saved', async () => {
		const { sent, save } = server()
		const stale = link([1])
		const first = linkPicks(stale).pick([1, 2], save)
		sent[0].answer()
		await first
		let arrive
		const list = afterPicks(1, () => new Promise((resolve) => {
			arrive = resolve
		}))
		await settle()
		const second = linkPicks(stale).pick([2], save)
		sent[1].answer()
		await second
		arrive()
		await list
		expect(linkPicks(stale).picked.value).toEqual([2])
	})

	it('hold up no other Project\'s list', async () => {
		linkPicks(link([1], 2)).pick([1, 2], server().save)
		expect(await afterPicks(3, async () => 'the links')).toBe('the links')
	})
})
