import { describe, expect, it } from 'vitest'
import { backgroundOf, BACKGROUNDS, blends, brandVariables, contrast, elementColor, gradientOf, GRAIN_OPACITY, grainOf, isAccent, logoProblem, mix, pageLook, sampleAssets, textOn, TEXTS } from './branding.js'
import { colorAt, hslOf, nudge, pointOf } from './colorWheel.js'

/**
 * @param {string} text - #rrggbb
 * @param {string[]} page - every colour of the page
 * @return {number} the least contrast of the text on any of them
 */
const leastOn = (text, page) => Math.min(...page.map((each) => contrast(text, each)))

describe('branding', () => {
	it('takes a colour only as #rrggbb', () => {
		expect(isAccent('#FF6600')).toBe(true)
		expect(isAccent('#ff660')).toBe(false)
		expect(isAccent('red')).toBe(false)
		expect(isAccent(null)).toBe(false)
	})

	it('measures contrast as WCAG does', () => {
		expect(contrast('#000000', '#ffffff')).toBeCloseTo(21)
		expect(contrast('#ffffff', '#ffffff')).toBeCloseTo(1)
		expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2)
	})

	it('writes black or white on a colour, whichever reads', () => {
		expect(textOn('#ffeb3b')).toBe('#000000')
		expect(textOn('#1a237e')).toBe('#ffffff')
		// Every colour has one of the two at 4.5:1 or more
		for (const color of ['#ff6600', '#00b050', '#808080', '#0082c9', '#ff00ff', '#777777', '#ffeb3b']) {
			expect(contrast(color, textOn(color))).toBeGreaterThanOrEqual(4.5)
		}
	})

	it('keeps a colour that stands out from the page as it is', () => {
		expect(elementColor('#ff6600', 'dark')).toBe('#ff6600')
		expect(elementColor('#0082c9', 'light')).toBe('#0082c9')
	})

	it('darkens a pale colour on white and lightens a deep one on dark, until it stands out', () => {
		const yellow = elementColor('#ffeb3b', 'light')
		expect(yellow).not.toBe('#ffeb3b')
		expect(contrast(yellow, BACKGROUNDS.light)).toBeGreaterThanOrEqual(3)
		const navy = elementColor('#0d1040', 'dark')
		expect(navy).not.toBe('#0d1040')
		expect(contrast(navy, BACKGROUNDS.dark)).toBeGreaterThanOrEqual(3)
		// White on white turns grey, no darker than it takes
		expect(elementColor('#ffffff', 'light')).toBe('#8c8c8c')
	})

	it('gives no variables without an accent, so Nextcloud\'s colour stays', () => {
		expect(brandVariables(null, 'dark')).toEqual({})
		expect(brandVariables('nonsense', 'light')).toEqual({})
	})

	it('sets Nextcloud\'s primary colour with readable text on it and on its tint', () => {
		for (const theme of ['dark', 'light']) {
			for (const accent of ['#FFEB3B', '#0d1040', '#ff6600', '#00b050']) {
				const variables = brandVariables(accent, theme)
				expect(contrast(variables['--color-primary-element'], BACKGROUNDS[theme])).toBeGreaterThanOrEqual(3)
				expect(contrast(variables['--color-primary-element'], variables['--color-primary-element-text'])).toBeGreaterThanOrEqual(4.5)
				expect(contrast(variables['--color-primary-element-light'], variables['--color-primary-element-light-text'])).toBeGreaterThanOrEqual(4.5)
			}
		}
		expect(brandVariables('#FF6600', 'dark')['--color-primary-element']).toBe('#ff6600')
	})

	it('mixes the background\'s colours in tenths, so its contrast is judged on every part of it', () => {
		expect(blends(['#ff0000'])).toEqual(['#ff0000'])
		const two = blends(['#000000', '#ffffff'])
		expect(two).toContain('#000000')
		expect(two).toContain('#ffffff')
		expect(two).toContain('#808080')
		const three = blends(['#ff0000', '#00ff00', '#0000ff'])
		expect(three).toEqual(expect.arrayContaining(['#ff0000', '#00ff00', '#0000ff', '#808000', '#008080', '#800080']))
	})

	it('leaves the page as it was without background colours', () => {
		for (const theme of ['dark', 'light']) {
			expect(backgroundOf({ theme, background: [], tint: 80 })).toEqual({
				colors: [],
				tint: 0,
				lowered: false,
				grain: 0,
				page: [BACKGROUNDS[theme]],
				muted: TEXTS[theme].muted,
			})
			expect(pageLook({ accent: null, theme })).toEqual({ variables: {}, tint: 0, lowered: false })
		}
	})

	it('tints the page with the colours at the strength set where text reads on it', () => {
		const pastel = backgroundOf({ theme: 'light', background: ['#ffd6e0', '#d6e8ff'], tint: 100, grain: 0 })
		expect(pastel).toMatchObject({ colors: ['#ffd6e0', '#d6e8ff'], tint: 100, lowered: false })
		const navy = backgroundOf({ theme: 'dark', background: ['#1a2a6c'], tint: 70 })
		expect(navy.colors).toEqual([mix(BACKGROUNDS.dark, '#1a2a6c', 0.7)])
		expect(navy.tint).toBe(70)
	})

	it('lowers the strength until text reads on every part of the page, grain included', () => {
		for (const theme of ['dark', 'light']) {
			for (const background of [['#ff0000', '#00ff00', '#0000ff'], ['#ffffff'], ['#000000', '#ffeb3b'], ['#808080']]) {
				for (const grain of [0, 100]) {
					const found = backgroundOf({ theme, background, tint: 100, grain })
					expect(found.lowered).toBe(found.tint < 100)
					const grained = found.page.flatMap((each) => [each, mix(each, '#000000', grain / 100 * GRAIN_OPACITY), mix(each, '#ffffff', grain / 100 * GRAIN_OPACITY)])
					expect(leastOn(TEXTS[theme].main, grained)).toBeGreaterThanOrEqual(4.5)
					expect(leastOn(found.muted, grained)).toBeGreaterThanOrEqual(4.5)
				}
			}
		}
		const red = backgroundOf({ theme: 'dark', background: ['#ff0000'], tint: 100 })
		expect(red.lowered).toBe(true)
		// One strength more and the text would no longer read
		const above = mix(BACKGROUNDS.dark, '#ff0000', (red.tint + 1) / 100)
		expect(contrast(TEXTS.dark.main, above)).toBeLessThan(4.5)
		// Grain takes a little more of the strength
		expect(backgroundOf({ theme: 'dark', background: ['#ff0000'], tint: 100, grain: 100 }).tint).toBeLessThan(red.tint)
	})

	it('moves the muted text towards the text only as far as it must', () => {
		const plain = backgroundOf({ theme: 'dark', background: ['#1a2a6c'], tint: 30 })
		expect(plain.muted).toBe(TEXTS.dark.muted)
		const strong = backgroundOf({ theme: 'dark', background: ['#3f51b5'], tint: 100 })
		expect(strong.muted).not.toBe(TEXTS.dark.muted)
		expect(leastOn(strong.muted, strong.page)).toBeGreaterThanOrEqual(4.5)
	})

	it('names the muted text where it changes: Nextcloud\'s on light, the page\'s own on dark', () => {
		const dark = pageLook({ theme: 'dark', background: ['#3f51b5'], tint: 100 }).variables
		expect(dark['--deliver-brand-muted']).toBe(backgroundOf({ theme: 'dark', background: ['#3f51b5'], tint: 100 }).muted)
		expect(dark['--color-text-maxcontrast']).toBeUndefined()
		const light = pageLook({ theme: 'light', background: ['#ffb300'], tint: 100 }).variables
		expect(light['--color-text-maxcontrast']).toBe(backgroundOf({ theme: 'light', background: ['#ffb300'], tint: 100 }).muted)
		expect(light['--deliver-brand-muted']).toBeUndefined()
	})

	it('keeps the accent apart from every colour of the background', () => {
		const look = pageLook({ accent: '#3f51b5', theme: 'dark', background: ['#1a237e', '#311b92'], tint: 100 })
		const page = backgroundOf({ theme: 'dark', background: ['#1a237e', '#311b92'], tint: 100 }).page
		expect(leastOn(look.variables['--color-primary-element'], page)).toBeGreaterThanOrEqual(3)
		expect(elementColor('#3f51b5', 'dark', page)).toBe(look.variables['--color-primary-element'])
	})

	it('draws one colour flat, two as a slope and three as glows', () => {
		expect(gradientOf(['#112233'])).toBe('#112233')
		expect(gradientOf(['#112233', '#445566'])).toBe('linear-gradient(135deg, #112233, #445566)')
		const three = gradientOf(['#110000', '#001100', '#000011'])
		expect(three.match(/radial-gradient/g)).toHaveLength(3)
		expect(three).toMatch(/, #[0-9a-f]{6}$/)
	})

	it('draws the grain from a number only', () => {
		expect(decodeURIComponent(grainOf(100))).toContain("opacity='0.120'")
		expect(decodeURIComponent(grainOf(25))).toContain("opacity='0.030'")
		expect(decodeURIComponent(grainOf('1\'/><script>'))).toContain("opacity='0.000'")
		expect(grainOf(50)).toMatch(/^url\("data:image\/svg\+xml,[^"]+"\)$/)
	})

	it('gives the page the background\'s variables, and takes nothing but colours into them', () => {
		const look = pageLook({ accent: null, theme: 'dark', background: ['#4a2f6b', 'red;}', '#1F4F6E'], tint: 40, grain: 30 })
		expect(look.variables['--deliver-brand-gradient']).toBe(gradientOf([mix(BACKGROUNDS.dark, '#4a2f6b', 0.4), mix(BACKGROUNDS.dark, '#1f4f6e', 0.4)]))
		expect(look.variables['--deliver-brand-grain']).toBe(grainOf(30))
		expect(pageLook({ accent: null, theme: 'dark', background: ['#4a2f6b'], tint: 0 }).variables['--deliver-brand-gradient']).toBeUndefined()
		expect(pageLook({ accent: null, theme: 'dark', background: ['#4a2f6b'], grain: 0 }).variables['--deliver-brand-grain']).toBeUndefined()
	})
})

describe('preview', () => {
	it('shows a Project\'s first Assets by their newest Version, in one place and without downloads', () => {
		const version = (id, number) => ({ id, number, fileId: id * 10, createdAt: 1, mimeType: 'video/mp4', durationFrames: 250, fps: { num: 25, den: 1 }, comments: 2, approvals: { approved: 1 }, scrubUrl: null })
		const assets = [
			{ id: 1, name: 'cut', path: 'a/b', dueDate: 5, versions: [version(12, 2), version(11, 1)] },
			{ id: 2, name: 'empty', versions: [] },
			...[3, 4, 5, 6, 7, 8].map((id) => ({ id, name: 'mix ' + id, path: '', versions: [version(id * 100, 1)] })),
		]
		const shown = sampleAssets(assets)
		expect(shown).toHaveLength(6)
		expect(shown[0]).toEqual({
			assetId: 1,
			newestId: 12,
			fileId: 120,
			name: 'cut',
			path: '',
			number: 2,
			createdAt: 1,
			count: 2,
			mimeType: 'video/mp4',
			dueDate: 5,
			durationFrames: 250,
			fps: { num: 25, den: 1 },
			comments: 2,
			approvals: { approved: 1 },
			scrubUrl: null,
			posterUrl: null,
			downloadUrl: null,
		})
		expect(shown.map((each) => each.assetId)).toEqual([1, 3, 4, 5, 6, 7])
	})
})

describe('logo', () => {
	it('is refused before saving where the server would refuse it', () => {
		expect(logoProblem({ size: 2000, type: 'image/png' })).toBeNull()
		expect(logoProblem({ size: 2000, type: 'image/webp' }, { width: 4096, height: 300 })).toBeNull()
		expect(logoProblem({ size: 2000, type: 'image/svg+xml' })).toBe('type')
		expect(logoProblem({ size: 2000, type: 'image/gif' })).toBe('type')
		expect(logoProblem({ size: 1024 * 1024 + 1, type: 'image/jpeg' })).toBe('bytes')
		expect(logoProblem({ size: 2000, type: 'image/png' }, { width: 4097, height: 10 })).toBe('side')
	})
})

describe('colour wheel', () => {
	it('puts red at the top, its hue clockwise and grey in the middle', () => {
		expect(pointOf('#ff0000')).toEqual({ x: 0.5, y: 0 })
		expect(pointOf('#808080')).toEqual({ x: 0.5, y: 0.5 })
		const cyan = pointOf('#00ffff')
		expect(cyan.x).toBeCloseTo(0.5)
		expect(cyan.y).toBeCloseTo(1)
	})

	it('finds the colour of a place again, in its own lightness', () => {
		for (const color of ['#4a2f6b', '#1f4f6e', '#6b3a2a', '#ffd6e0', '#00ff00']) {
			const { x, y } = pointOf(color)
			expect(colorAt(x, y, hslOf(color).l)).toBe(color)
		}
		// Outside the wheel, its rim
		expect(colorAt(0.5, -1, 0.5)).toBe('#ff0000')
	})

	it('steps round the wheel and in and out, keeping the lightness', () => {
		expect(nudge('#ff0000', 120, 0)).toBe('#00ff00')
		expect(nudge('#ff0000', 0, -1)).toBe('#808080')
		expect(hslOf(nudge('#4a2f6b', 10, 0.1)).l).toBeCloseTo(hslOf('#4a2f6b').l, 2)
	})
})
