import { linkApi, listReviewLinks } from './api.js'
import { withAsset } from './lib/linkChoices.js'

/** The last addition asked for, done or failed: the next one starts after it */
let last = Promise.resolve()

/**
 * Puts an Asset onto a Review Link that shows picked Assets (#310). What the
 * link shows is saved as a whole, so it is read right before, one addition
 * after the other: what anyone added meanwhile stays.
 *
 * @param {number} projectId - the link's Project, 0 for No Project
 * @param {{id: number, assetIds: number[]}} link - the link, as the page knows it
 * @param {number} assetId - the Asset
 * @return {Promise<object>} the link as it is now
 */
export function addToLink(projectId, link, assetId) {
	const added = last.then(async () => {
		// One that is gone is still asked for, so that the server says so
		const now = (await listReviewLinks(projectId)).links.find((each) => each.id === link.id) ?? link
		return now.assetIds === null || now.assetIds.includes(assetId) ? now : linkApi(link).update({ assetIds: withAsset(now, assetId) })
	})
	last = added.catch(() => {})
	return added
}
