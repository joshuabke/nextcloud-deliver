import { describe, expect, it } from 'vitest'
import { linkFacts, linkState } from './linkSummary.js'

const link = (fields) => ({ live: true, review: true, assetIds: null, reviewerIds: [], ...fields })

describe('linkState', () => {
	it('tells live, paused and expired apart', () => {
		expect(linkState(link({}))).toBe('live')
		expect(linkState(link({ live: false, review: false }))).toBe('paused')
		// Switched on, yet it opens for nobody: past its expiry date
		expect(linkState(link({ live: false, review: true }))).toBe('expired')
	})

	it('calls a paused link paused, past its expiry date or not', () => {
		expect(linkState(link({ live: false, review: false, expireDate: '2020-01-01' }))).toBe('paused')
	})
})

describe('linkFacts', () => {
	it('says what a link shows from the Asset the list is about', () => {
		expect(linkFacts(link({}), 7)).toEqual(['Live', 'Whole Project'])
		expect(linkFacts(link({ assetIds: [7] }), 7)).toEqual(['Live', 'Only this Asset'])
		expect(linkFacts(link({ assetIds: [7, 8, 9] }), 7)).toEqual(['Live', '3 Assets'])
	})

	it('counts the Assets of a link on one Asset from the Project\'s list', () => {
		expect(linkFacts(link({ assetIds: [7] }), null)).toEqual(['Live', '1 Asset'])
	})

	it('counts the Reviewers where there are any', () => {
		expect(linkFacts(link({ reviewerIds: [1, 2] }), null)).toEqual(['Live', 'Whole Project', '2 Reviewers'])
		expect(linkFacts(link({ reviewerIds: [1], review: false, live: false }), null)).toEqual(['Paused', 'Whole Project', '1 Reviewer'])
		expect(linkFacts({ live: false, review: true, assetIds: null }, null)).toEqual(['Expired', 'Whole Project'])
	})
})
