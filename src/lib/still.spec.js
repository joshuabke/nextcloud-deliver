import { describe, expect, it } from 'vitest'
import { stillSource } from './still.js'

describe('stillSource', () => {
	const poster = '/apps/deliver/versions/7/media/poster?v=100'
	const preview = '/core/preview?fileId=3&x=400&y=400&a=1'

	it('shows the Poster Frame first, else Nextcloud\'s preview (#391)', () => {
		expect(stillSource([poster, preview], new Set())).toBe(poster)
		expect(stillSource([null, preview], new Set())).toBe(preview)
	})

	it('falls back to the preview where the Poster Frame fails, and to nothing where both do', () => {
		expect(stillSource([poster, preview], new Set([poster]))).toBe(preview)
		expect(stillSource([poster, preview], new Set([poster, preview]))).toBe(null)
	})

	it('tries a Poster Frame set after the preview failed, as on a server without ffmpeg', () => {
		const failed = new Set([preview])
		expect(stillSource([null, preview], failed)).toBe(null)
		expect(stillSource([poster, preview], failed)).toBe(poster)
	})

	it('tries a new Poster Frame where the one before failed', () => {
		expect(stillSource(['/apps/deliver/versions/7/media/poster?v=101', preview], new Set([poster]))).toBe('/apps/deliver/versions/7/media/poster?v=101')
	})
})
