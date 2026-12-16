/**
 * A Project's branding of its Review Links (story 199): an accent colour and
 * light or dark, turned into the CSS variables of Nextcloud's primary colour
 * that the review page uses for buttons, marks and the part played. Whatever
 * colour a Member picks, what is written on it stays readable, and the
 * colour itself stands out from the page.
 */

/** The page each look stands on: the Review view's own dark, and white */
export const BACKGROUNDS = { dark: '#141416', light: '#ffffff' }

/**
 * @param {?string} value - what a colour field holds
 * @return {boolean} whether it is a colour as #rrggbb
 */
export function isAccent(value) {
	return /^#[0-9a-f]{6}$/i.test(value ?? '')
}

/**
 * @param {string} hex - #rrggbb
 * @return {number[]} red, green and blue, 0 to 255
 */
function channels(hex) {
	return [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))
}

/**
 * @param {number[]} rgb - red, green and blue, 0 to 255
 * @return {string} #rrggbb
 */
function hex(rgb) {
	return '#' + rgb.map((each) => Math.round(each).toString(16).padStart(2, '0')).join('')
}

/**
 * @param {string} color - #rrggbb
 * @return {number} its relative luminance (WCAG 2), 0 for black to 1 for white
 */
function luminance(color) {
	const [r, g, b] = channels(color).map((each) => {
		const c = each / 255
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
	})
	return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/**
 * @param {string} a - #rrggbb
 * @param {string} b - #rrggbb
 * @return {number} their contrast ratio (WCAG 2), 1 to 21
 */
export function contrast(a, b) {
	const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
	return (light + 0.05) / (dark + 0.05)
}

/**
 * @param {string} from - #rrggbb
 * @param {string} to - #rrggbb
 * @param {number} share - how much of `to`, 0 to 1
 * @return {string} the two mixed, #rrggbb
 */
function mix(from, to, share) {
	const [a, b] = [channels(from), channels(to)]
	return hex(a.map((each, i) => each + (b[i] - each) * share))
}

/**
 * Black or white, whichever stands out more from the colour: always at
 * least 4.5:1, so text on any accent is readable (WCAG AA).
 *
 * @param {string} color - #rrggbb
 * @return {string} #000000 or #ffffff
 */
export function textOn(color) {
	return contrast(color, '#000000') >= contrast(color, '#ffffff') ? '#000000' : '#ffffff'
}

/**
 * The accent as buttons and marks show it on the page: as picked, or moved
 * towards the page's text until it stands out from the page by 3:1, WCAG's
 * least for controls (a pale yellow darkens on white, a navy lightens on dark).
 *
 * @param {string} accent - #rrggbb
 * @param {'dark'|'light'} theme - the page it stands on
 * @return {string} #rrggbb
 */
export function elementColor(accent, theme) {
	const background = BACKGROUNDS[theme]
	const towards = theme === 'dark' ? '#ffffff' : '#000000'
	for (let share = 0; share < 1; share += 0.05) {
		const color = mix(accent, towards, share)
		if (contrast(color, background) >= 3) {
			return color
		}
	}
	return towards
}

/**
 * Nextcloud's primary colour variables for a Project's accent on its page.
 * Without an accent there are none, and Nextcloud's own colour stays.
 *
 * @param {?string} accent - #rrggbb, or null for none
 * @param {'dark'|'light'} theme - the page it stands on
 * @return {Object<string, string>} CSS custom property → value
 */
export function brandVariables(accent, theme) {
	if (!isAccent(accent)) {
		return {}
	}
	const element = elementColor(accent.toLowerCase(), theme)
	const text = textOn(element)
	// The light variant: a tint of the colour on the page, with the colour, or the page's text, written on it
	const light = mix(element, BACKGROUNDS[theme], 0.8)
	const lightText = contrast(element, light) >= 4.5 ? element : textOn(light)
	return {
		'--color-primary': element,
		'--color-primary-text': text,
		'--color-primary-hover': mix(element, text, 0.15),
		'--color-primary-light': light,
		'--color-primary-light-text': lightText,
		'--color-primary-light-hover': mix(light, lightText, 0.1),
		'--color-primary-element': element,
		'--color-primary-element-hover': mix(element, text, 0.15),
		'--color-primary-element-text': text,
		'--color-primary-element-text-dark': mix(text, element, 0.15),
		'--color-primary-element-light': light,
		'--color-primary-element-light-hover': mix(light, lightText, 0.1),
		'--color-primary-element-light-text': lightText,
	}
}
