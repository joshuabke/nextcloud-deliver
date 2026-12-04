import { describe, expect, it } from 'vitest'
import { isOriginal, localModified } from './original.js'

// From a sync client or Nextcloud's own upload: Files keeps the file's own time
const version = { fileSize: 1000, fileModified: 1700000000, localModified: null }

describe('localModified', () => {
	it('gives the time of a file in whole seconds', () => {
		expect(localModified({ lastModified: 1700000000_999 })).toBe(1700000000)
		expect(localModified({ lastModified: 0 })).toBe(0)
		expect(localModified({ lastModified: 4294967295_000 })).toBe(4294967295)
	})

	it('gives none for a time the server does not keep, so the upload is enabled all the same (#357)', () => {
		// 1960-01-01 and 2200-01-01, as Chrome reads such files
		expect(localModified({ lastModified: -315619200000 })).toBeNull()
		expect(localModified({ lastModified: 7258118400000 })).toBeNull()
		expect(localModified({ lastModified: 4294967296_000 })).toBeNull()
		expect(localModified({ lastModified: Number.NaN })).toBeNull()
	})
})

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
