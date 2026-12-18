/**
 * The colour wheel of a Project's background (story 199): a colour's hue
 * runs round it, clockwise from red at the top as CSS draws a conic
 * gradient, and its saturation out from the grey middle. Its lightness is
 * not on the wheel: moving a colour keeps it.
 */

/**
 * @param {string} hex - #rrggbb
 * @return {{h: number, s: number, l: number}} hue in degrees, 0 to 360; saturation and lightness, 0 to 1
 */
export function hslOf(hex) {
	const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
	const max = Math.max(r, g, b)
	const min = Math.min(r, g, b)
	const l = (max + min) / 2
	const d = max - min
	if (d === 0) {
		return { h: 0, s: 0, l }
	}
	const s = d / (1 - Math.abs(2 * l - 1))
	const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
	return { h: h * 60, s: Math.min(1, s), l }
}

/**
 * @param {{h: number, s: number, l: number}} hsl - hue in degrees; saturation and lightness, 0 to 1
 * @return {string} #rrggbb
 */
export function hexOf({ h, s, l }) {
	const c = (1 - Math.abs(2 * l - 1)) * s
	const at = (((h % 360) + 360) % 360) / 60
	const x = c * (1 - Math.abs((at % 2) - 1))
	const [r, g, b] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(at) % 6]
	const m = l - c / 2
	return '#' + [r, g, b].map((each) => Math.round((each + m) * 255).toString(16).padStart(2, '0')).join('')
}

/**
 * @param {string} hex - #rrggbb
 * @return {{x: number, y: number}} where it sits on the wheel, 0 to 1 from the left and the top
 */
export function pointOf(hex) {
	const { h, s } = hslOf(hex)
	const angle = h * Math.PI / 180
	return { x: 0.5 + Math.sin(angle) * s / 2, y: 0.5 - Math.cos(angle) * s / 2 }
}

/**
 * @param {number} x - 0 to 1 from the left of the wheel
 * @param {number} y - 0 to 1 from its top
 * @param {number} lightness - the lightness the colour keeps, 0 to 1
 * @return {string} #rrggbb of the place, the rim where it lies outside
 */
export function colorAt(x, y, lightness) {
	const dx = x - 0.5
	const dy = 0.5 - y
	const s = Math.min(1, Math.hypot(dx, dy) * 2)
	const h = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360
	return hexOf({ h, s, l: lightness })
}

/**
 * A step by the keyboard: round the wheel, or in and out
 *
 * @param {string} hex - #rrggbb
 * @param {number} hue - degrees to turn, clockwise
 * @param {number} saturation - how much further out, -1 to 1
 * @return {string} #rrggbb
 */
export function nudge(hex, hue, saturation) {
	const { h, s, l } = hslOf(hex)
	return hexOf({ h: h + hue, s: Math.min(1, Math.max(0, s + saturation)), l })
}
