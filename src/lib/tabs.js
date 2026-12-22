/**
 * Where a key moves the focus in a row of tabs, as the WAI-ARIA tabs pattern has it:
 * the arrows step to the neighbour and wrap around, Home and End go to the ends.
 *
 * @param {string} key - KeyboardEvent.key
 * @param {number} index - the tab that has the focus
 * @param {number} count - how many tabs there are
 * @param {boolean} rtl - the row runs from right to left
 * @return {number|null} the tab to focus and choose, or null for a key tabs leave alone
 */
export function tabAfterKey(key, index, count, rtl = false) {
	if (count < 1) {
		return null
	}
	const [back, forth] = rtl ? ['ArrowRight', 'ArrowLeft'] : ['ArrowLeft', 'ArrowRight']
	switch (key) {
		case forth:
			return (index + 1) % count
		case back:
			return (index - 1 + count) % count
		case 'Home':
			return 0
		case 'End':
			return count - 1
		default:
			return null
	}
}
