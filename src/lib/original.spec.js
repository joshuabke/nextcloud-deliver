import { describe, expect, it } from 'bun:test'
import { localModified, matchOriginal } from './original.js'

// Files keeps the file's own time, through Deliver as through a sync client or Nextcloud's own upload
const version = { fileSize: 1000, fileModified: 1700000000 }

describe('localModified', () => {
	it('gives the time of a file in whole seconds', () => {
		expect(localModified({ lastModified: 1700000000_999 })).toBe(1700000000)
		expect(localModified({ lastModified: 86401_000 })).toBe(86401)
		expect(localModified({ lastModified: 4294967295_000 })).toBe(4294967295)
	})

	it('gives none for a time out of range, so the upload leaves the time to Nextcloud (#262)', () => {
		// 1960-01-01 and 2200-01-01, as Chrome reads such files
		expect(localModified({ lastModified: -315619200000 })).toBeNull()
		expect(localModified({ lastModified: 7258118400000 })).toBeNull()
		expect(localModified({ lastModified: 4294967296_000 })).toBeNull()
		// Nextcloud answers 500 to these, though it keeps the file
		expect(localModified({ lastModified: 0 })).toBeNull()
		expect(localModified({ lastModified: 86400_999 })).toBeNull()
		expect(localModified({ lastModified: Number.NaN })).toBeNull()
	})
})

describe('matchOriginal', () => {
	it('takes a local file of the same size and time', () => {
		expect(matchOriginal({ size: 1000, lastModified: 1700000000_000 }, version)).toBe('same')
		expect(matchOriginal({ size: 1000, lastModified: 1700000002_900 }, version)).toBe('same')
	})

	it('leaves a time more than two seconds off to a person', () => {
		expect(matchOriginal({ size: 1000, lastModified: 1700000003_000 }, version)).toBe('date')
		expect(matchOriginal({ size: 1000, lastModified: 1699999997_000 }, version)).toBe('date')
	})

	it('refuses another size, whatever its time', () => {
		expect(matchOriginal({ size: 999, lastModified: 1700000000_000 }, version)).toBe('other')
	})

	it('refuses everything while the Version has no size or time to compare', () => {
		expect(matchOriginal({ size: 1000, lastModified: 1700000000_000 }, { fileSize: null, fileModified: null })).toBe('other')
	})
})
