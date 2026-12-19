/**
 * A Project's branding of its Review Links (story 199): light or dark, an
 * accent colour and a background of one to three colours, turned into the
 * CSS variables the review page uses: Nextcloud's primary colour for
 * buttons, marks and the part played, and the page's background with its
 * grain. Whatever a Member picks, text on the page and on the accent stays
 * readable, and the accent stands out from the page.
 */

/** The page each look stands on: the Review view's own dark, and white */
export const BACKGROUNDS = { dark: '#141416', light: '#ffffff' }
/** What is written on it: the Review view's own on dark, Nextcloud's on light */
export const TEXTS = {
	dark: { main: '#ececef', muted: '#9a9aa2' },
	light: { main: '#222222', muted: '#6b6b6b' },
}
/** A background has one to three colours */
export const MOST_COLORS = 3
/** How strongly the colours tint the page and how much grain lies on it, 0 to 100, unless the Project set them */
export const DEFAULT_TINT = 60
/** How much of the page the grain covers at its strongest, 0 to 1 */
export const GRAIN_OPACITY = 0.12
/** The darkest and the lightest of the grain's noise */
const NOISE = ['#000000', '#ffffff']
/** What a logo may be, as the server takes it: no SVG, which can carry scripts */
export const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp']
export const LOGO_BYTES = 1024 * 1024
export const LOGO_SIDE = 4096
/** WCAG's least for text */
const READABLE = 4.5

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
export function mix(from, to, share) {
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
 * towards the page's text until it stands out from every colour of the page
 * by 3:1, WCAG's least for controls (a pale yellow darkens on white, a navy
 * lightens on dark).
 *
 * @param {string} accent - #rrggbb
 * @param {'dark'|'light'} theme - the page it stands on
 * @param {string[]} [page] - the colours the page's background takes; its plain one without
 * @return {string} #rrggbb
 */
export function elementColor(accent, theme, page = [BACKGROUNDS[theme]]) {
	const towards = theme === 'dark' ? '#ffffff' : '#000000'
	for (let share = 0; share < 1; share += 0.05) {
		const color = mix(accent, towards, share)
		if (page.every((background) => contrast(color, background) >= 3)) {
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
 * @param {string[]} [page] - the colours the page's background takes; its plain one without
 * @return {Object<string, string>} CSS custom property → value
 */
export function brandVariables(accent, theme, page = [BACKGROUNDS[theme]]) {
	if (!isAccent(accent)) {
		return {}
	}
	const element = elementColor(accent.toLowerCase(), theme, [BACKGROUNDS[theme], ...page])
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

/**
 * Every colour a background of these colours takes, closely enough to judge
 * its contrast: the colours themselves and their mixes in tenths. A gradient
 * of them, or layers of them over one another, never leaves these mixes.
 *
 * @param {string[]} colors - one to three, #rrggbb
 * @return {string[]} #rrggbb
 */
export function blends(colors) {
	const found = new Set()
	const [a, b = a, c = b] = colors
	for (let i = 0; i <= 10; i++) {
		for (let j = 0; i + j <= 10; j++) {
			// a, b and c in the shares i, j and the rest, mixed as two steps of two
			const ab = i + j === 0 ? b : mix(b, a, i / (i + j))
			found.add(mix(c, ab, (i + j) / 10))
		}
	}
	return [...found]
}

/**
 * @param {number} value - what was set
 * @return {number} a whole number from 0 to 100
 */
function percent(value) {
	return Math.min(100, Math.max(0, Math.round(Number(value) || 0)))
}

/**
 * The Project's background on its page: its colours over the page's own at
 * the strength set, lowered where text would no longer read on every part of
 * it, grain included (WCAG AA, 4.5:1), and the muted text moved towards the
 * text until it reads there too.
 *
 * @param {{theme: string, background?: string[], tint?: number, grain?: number}} branding - as the server sends it
 * @return {{colors: string[], tint: number, lowered: boolean, grain: number, page: string[], muted: string}} the colours as the page shows them, the strength they got, and every colour the page takes
 */
export function backgroundOf(branding) {
	const theme = branding.theme === 'light' ? 'light' : 'dark'
	const base = BACKGROUNDS[theme]
	const picked = (branding.background ?? []).filter(isAccent).slice(0, MOST_COLORS).map((each) => each.toLowerCase())
	const wanted = picked.length ? percent(branding.tint ?? DEFAULT_TINT) : 0
	const grain = percent(branding.grain ?? 0) / 100 * GRAIN_OPACITY
	/**
	 * What the grain makes of the colours at worst: each a little darker and a little lighter
	 *
	 * @param {string[]} colors - #rrggbb
	 * @return {string[]} #rrggbb
	 */
	const grained = (colors) => grain === 0 ? colors : colors.flatMap((each) => [mix(each, NOISE[0], grain), mix(each, NOISE[1], grain)])
	const readable = (color, page) => page.every((each) => contrast(color, each) >= READABLE)
	let tint = wanted
	let page = [base]
	for (; tint >= 0; tint--) {
		page = blends(picked.length ? picked.map((each) => mix(base, each, tint / 100)) : [base])
		if (readable(TEXTS[theme].main, grained(page))) {
			break
		}
	}
	tint = Math.max(tint, 0)
	let muted = TEXTS[theme].muted
	for (let step = 1; !readable(muted, grained(page)) && step <= 20; step++) {
		muted = mix(TEXTS[theme].muted, TEXTS[theme].main, step / 20)
	}
	return {
		colors: tint === 0 ? [] : picked.map((each) => mix(base, each, tint / 100)),
		tint,
		lowered: tint < wanted,
		grain: grain === 0 ? 0 : percent(branding.grain),
		page,
		muted,
	}
}

/**
 * What the preview of a Project's page shows: its first Assets as the page
 * lists them, all in one place, without the folders they are in.
 *
 * @param {object[]} assets - the Project's Assets with their Versions, newest first, as the app has them
 * @param {number} most - how many
 * @return {object[]} the newest Version of each as the page's list has them
 */
export function sampleAssets(assets, most = 6) {
	return assets.filter((asset) => asset.versions?.length).slice(0, most).map((asset) => {
		const newest = asset.versions[0]
		return {
			assetId: asset.id,
			newestId: newest.id,
			fileId: newest.fileId,
			name: asset.name,
			path: '',
			number: newest.number,
			createdAt: newest.createdAt,
			count: asset.versions.length,
			mimeType: newest.mimeType,
			dueDate: asset.dueDate ?? null,
			durationFrames: newest.durationFrames,
			fps: newest.fps,
			comments: newest.comments ?? 0,
			approvals: newest.approvals,
			scrubUrl: newest.scrubUrl ?? null,
			posterUrl: newest.posterUrl ?? null,
			downloadUrl: null,
		}
	})
}

/**
 * @param {string[]} colors - the background's colours as the page shows them, one to three
 * @return {string} the CSS background layers of them: one colour, a slope from corner to corner, or three glows
 */
export function gradientOf(colors) {
	if (colors.length === 1) {
		return colors[0]
	}
	if (colors.length === 2) {
		return `linear-gradient(135deg, ${colors[0]}, ${colors[1]})`
	}
	const middle = mix(colors[2], mix(colors[1], colors[0], 0.5), 2 / 3)
	return [
		`radial-gradient(circle at 0% 0%, ${colors[0]}, transparent 70%)`,
		`radial-gradient(circle at 100% 15%, ${colors[1]}, transparent 70%)`,
		`radial-gradient(circle at 40% 100%, ${colors[2]}, transparent 75%)`,
		middle,
	].join(', ')
}

/**
 * A tile of fine noise, drawn by the browser: no picture to load
 *
 * @param {number} grain - 1 to 100
 * @return {string} the CSS image of it
 */
export function grainOf(grain) {
	const opacity = (percent(grain) / 100 * GRAIN_OPACITY).toFixed(3)
	const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='g'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='3' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/><feComponentTransfer><feFuncR type='linear' slope='3' intercept='-1'/><feFuncG type='linear' slope='3' intercept='-1'/><feFuncB type='linear' slope='3' intercept='-1'/><feFuncA type='linear' slope='0' intercept='1'/></feComponentTransfer></filter><rect width='100%' height='100%' filter='url(#g)' opacity='${opacity}'/></svg>`
	return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}

/**
 * Every CSS variable of a Project's look on its page: the accent, the
 * background and its grain, and the muted text where it has to change to
 * read on it. The page takes the background from --deliver-brand-gradient
 * and --deliver-brand-grain, its own colour where there are none. Light
 * takes Nextcloud's colours, so its muted text is Nextcloud's variable;
 * dark has colours of its own and takes it from --deliver-brand-muted.
 *
 * @param {{accent: ?string, theme: string, background?: string[], tint?: number, grain?: number}} branding - as the server sends it
 * @return {{variables: Object<string, string>, tint: number, lowered: boolean}} the variables, and the strength the background got
 */
export function pageLook(branding) {
	const theme = branding.theme === 'light' ? 'light' : 'dark'
	const background = backgroundOf(branding)
	const variables = brandVariables(branding.accent, theme, background.page)
	if (background.muted !== TEXTS[theme].muted) {
		variables[theme === 'light' ? '--color-text-maxcontrast' : '--deliver-brand-muted'] = background.muted
	}
	if (background.colors.length) {
		variables['--deliver-brand-gradient'] = gradientOf(background.colors)
	}
	if (background.grain) {
		variables['--deliver-brand-grain'] = grainOf(background.grain)
	}
	return { variables, tint: background.tint, lowered: background.lowered }
}

/**
 * Why the server would refuse a logo, told before anything is saved: too
 * large, not a PNG, JPEG or WebP, or too wide or high once its size is known
 *
 * @param {{size: number, type: string}} file - the picked file
 * @param {?{width: number, height: number}} [picture] - its size in pixels, once read
 * @return {?('bytes'|'type'|'side')} what is wrong with it, null for nothing
 */
export function logoProblem(file, picture = null) {
	if (!LOGO_TYPES.includes(file.type)) {
		return 'type'
	}
	if (file.size > LOGO_BYTES) {
		return 'bytes'
	}
	if (picture && (picture.width < 1 || picture.height < 1 || picture.width > LOGO_SIDE || picture.height > LOGO_SIDE)) {
		return 'side'
	}
	return null
}
