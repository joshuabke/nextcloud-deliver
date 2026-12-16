import { getCanonicalLocale } from '@nextcloud/l10n'

/**
 * @param {number} seconds - a moment, as the server stores it
 * @return {string} its date where the browser is, in the user's language: "Oct 26, 2025"
 */
export function day(seconds) {
	return new Date(seconds * 1000).toLocaleDateString(getCanonicalLocale(), { dateStyle: 'medium' })
}

/**
 * @param {number} seconds - a moment, as the server stores it
 * @return {string} its date and time where the browser is, in the user's language: "Oct 26, 2025, 2:05 PM"
 */
export function dayAndTime(seconds) {
	return new Date(seconds * 1000).toLocaleString(getCanonicalLocale(), { dateStyle: 'medium', timeStyle: 'short' })
}
