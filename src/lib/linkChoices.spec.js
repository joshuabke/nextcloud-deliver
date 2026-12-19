import { describe, expect, it } from 'vitest'
import { linkChoices, withAsset } from './linkChoices.js'

const link = (id, assetIds, more = {}) => ({ id, assetIds, label: null, assetName: null, ...more })

describe('the Review Links an Asset can be added to', () => {
	it('offers the links that do not show it yet first, in their order', () => {
		const choices = linkChoices([link(1, null), link(2, [7]), link(3, [8]), link(4, [9, 10])], 7)
		expect(choices.map((choice) => [choice.link.id, choice.adds])).toEqual([[3, true], [4, true], [1, false], [2, false]])
	})

	it('says why a link cannot take it: the whole Project, or the Asset already on it', () => {
		const [whole, picked] = linkChoices([link(1, null), link(2, [7])], 7)
		expect(whole.why).toBe('Shows the whole Project')
		expect(picked.why).toBe('Shows this Asset already')
	})

	it('gives no reason for a link that takes it', () => {
		expect(linkChoices([link(1, [8])], 7)[0].why).toBeNull()
	})

	it('titles each link as the navigation does: its label, else what it shows', () => {
		const choices = linkChoices([link(1, [8], { label: 'For the client' }), link(2, [8], { assetName: 'teaser.mov' }), link(3, [8, 9]), link(4, [8], { title: 'Kept' })], 7)
		expect(choices.map((choice) => choice.title)).toEqual(['For the client', 'teaser.mov', '2 Assets', 'Kept'])
	})

	it('offers nothing without links', () => {
		expect(linkChoices([], 7)).toEqual([])
	})
})

describe('an Asset added to a Review Link', () => {
	it('comes after the Assets it shows already, which stay', () => {
		const before = link(1, [8, 9])
		expect(withAsset(before, 7)).toEqual([8, 9, 7])
		expect(before.assetIds).toEqual([8, 9])
	})
})
