import { describe, expect, it } from 'vitest'
import { BACKGROUNDS, brandVariables, contrast, elementColor, isAccent, textOn } from './branding.js'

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
})
