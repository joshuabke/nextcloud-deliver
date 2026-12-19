import { t } from './l10n.js'
import { linkTitle } from './linkTitle.js'

/**
 * The Review Links an Asset's menu offers to add it to (#310): first those
 * it is not on yet, in the order they came, then those that show it already,
 * as the whole Project or picked, which cannot take it and say why
 *
 * @param {Array<{id: number, assetIds: ?number[], title?: string, label?: ?string, assetName?: ?string}>} links - the Project's Review Links
 * @param {number} assetId - the Asset
 * @return {Array<{link: object, title: string, adds: boolean, why: ?string}>} each link, whether adding takes the Asset onto it, and why not
 */
export function linkChoices(links, assetId) {
	const choices = links.map((link) => {
		const whole = link.assetIds === null
		const shown = whole || link.assetIds.includes(assetId)
		return {
			link,
			title: link.title ?? linkTitle(link),
			adds: !shown,
			why: whole ? t('deliver', 'Shows the whole Project') : shown ? t('deliver', 'Shows this Asset already') : null,
		}
	})
	return [...choices.filter((choice) => choice.adds), ...choices.filter((choice) => !choice.adds)]
}

/**
 * @param {{assetIds: number[]}} link - a Review Link that shows picked Assets
 * @param {number} assetId - an Asset it does not show yet
 * @return {number[]} what it shows with the Asset added at the end
 */
export function withAsset(link, assetId) {
	return [...link.assetIds, assetId]
}
