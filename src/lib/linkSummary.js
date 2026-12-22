import { n, t } from './l10n.js'

/**
 * Whether a Review Link opens for Reviewers: live, paused by a Member, or
 * switched on but past its expiry date (#76)
 *
 * @param {{live: boolean, review: boolean}} link - a Review Link as the server lists it
 * @return {'live'|'paused'|'expired'} its state
 */
export function linkState(link) {
	if (link.live) {
		return 'live'
	}
	return link.review ? 'expired' : 'paused'
}

/**
 * What a list of an Asset's or a Project's Review Links says under each title (#391):
 * its state, what it shows from where the list is, and how many Reviewers are on it
 *
 * @param {{live: boolean, review: boolean, assetIds: ?number[], reviewerIds?: number[]}} link - a Review Link
 * @param {?number} assetId - the Asset the list is about, null for the whole Project
 * @return {string[]} the facts, in that order; the Reviewers only where there are any
 */
export function linkFacts(link, assetId) {
	const state = { live: t('deliver', 'Live'), paused: t('deliver', 'Paused'), expired: t('deliver', 'Expired') }[linkState(link)]
	let scope
	if (link.assetIds === null) {
		scope = t('deliver', 'Whole Project')
	} else if (assetId !== null && link.assetIds.length === 1 && link.assetIds[0] === assetId) {
		scope = t('deliver', 'Only this Asset')
	} else {
		scope = n('deliver', '%n Asset', '%n Assets', link.assetIds.length)
	}
	const reviewers = link.reviewerIds?.length ?? 0
	return [state, scope, ...(reviewers > 0 ? [n('deliver', '%n Reviewer', '%n Reviewers', reviewers)] : [])]
}
