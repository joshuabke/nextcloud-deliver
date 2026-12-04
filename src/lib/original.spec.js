import { describe, expect, it } from 'vitest'
import { isOriginal } from './original.js'

// From a sync client or Nextcloud's own upload: Files keeps the file's own time
const version = { fileSize: 1000, fileModified: 1700000000, localModified: null }

describe('isOriginal', () => {
	it('takes a local file of the same size and time', () => {
		expect(isOriginal({ size: 1000, lastModified: 1700000000_000 }, version)).toBe(true)
		expect(isOriginal({ size: 1000, lastModified: 1700000002_900 }, version)).toBe(true)
	})

	it('refuses another size or a time more than two seconds off', () => {
		expect(isOriginal({ size: 999, lastModified: 1700000000_000 }, version)).toBe(false)
		expect(isOriginal({ size: 1000, lastModified: 1700000003_000 }, version)).toBe(false)
		expect(isOriginal({ size: 1000, lastModified: 1699999997_000 }, version)).toBe(false)
	})

	it('takes the time the file had where Deliver uploaded it from over the upload time in Files (#357)', () => {
		const uploaded = { fileSize: 1000, fileModified: 1700090000, localModified: 1700000000 }
		expect(isOriginal({ size: 1000, lastModified: 1700000001_000 }, uploaded)).toBe(true)
		expect(isOriginal({ size: 1000, lastModified: 1700090000_000 }, uploaded)).toBe(false)
		expect(isOriginal({ size: 999, lastModified: 1700000000_000 }, uploaded)).toBe(false)
	})

	it('refuses everything while the Version has no size or time to compare', () => {
		expect(isOriginal({ size: 1000, lastModified: 1700000000_000 }, { fileSize: null, fileModified: null })).toBe(false)
	})
})
