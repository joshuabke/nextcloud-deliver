import { describe, expect, it } from 'bun:test'
import { commentLink, commentOf, threadOf, withoutComment } from './commentLink.js'

describe('commentLink', () => {
	it('is the Review view of the Version in the app for a Member', () => {
		expect(commentLink('https://cloud.example/apps/deliver/versions/7', 7, 42))
			.toBe('https://cloud.example/apps/deliver/versions/7?comment=42')
	})

	it('keeps index.php and a path the instance runs under', () => {
		expect(commentLink('https://example.org/nc/index.php/apps/deliver/versions/7?comment=3', 7, 42))
			.toBe('https://example.org/nc/index.php/apps/deliver/versions/7?comment=42')
	})

	it('names the Version of the Comment, whatever the page shows', () => {
		expect(commentLink('https://cloud.example/apps/deliver/compare/5/7', 5, 42))
			.toBe('https://cloud.example/apps/deliver/versions/5?comment=42')
	})

	it('stays on the Review Link for a Reviewer, from its landing page or a Version', () => {
		expect(commentLink('https://cloud.example/apps/deliver/s/AbC123', 7, 42))
			.toBe('https://cloud.example/apps/deliver/s/AbC123/versions/7?comment=42')
		expect(commentLink('https://cloud.example/apps/deliver/s/AbC123/versions/6', 7, 42))
			.toBe('https://cloud.example/apps/deliver/s/AbC123/versions/7?comment=42')
	})

	it('never hands on a Personal Link\'s key, the language or anything else of the query', () => {
		const link = commentLink('https://cloud.example/apps/deliver/s/AbC123/versions/7?r=secret-key&forceLanguage=de#top', 7, 42)
		expect(link).toBe('https://cloud.example/apps/deliver/s/AbC123/versions/7?comment=42')
		expect(link).not.toContain('secret-key')
	})
})

describe('commentOf', () => {
	it('reads the Comment an address opens', () => {
		expect(commentOf('https://cloud.example/apps/deliver/s/AbC/versions/7?r=k&comment=42')).toBe(42)
	})

	it('is null without one, or for anything but an id', () => {
		expect(commentOf('https://cloud.example/apps/deliver/versions/7')).toBeNull()
		expect(commentOf('https://cloud.example/apps/deliver/versions/7?comment=abc')).toBeNull()
		expect(commentOf('https://cloud.example/apps/deliver/versions/7?comment=-1')).toBeNull()
		expect(commentOf('https://cloud.example/apps/deliver/versions/7?comment=')).toBeNull()
	})
})

describe('withoutComment', () => {
	it('drops the Comment and keeps the rest', () => {
		expect(withoutComment('https://cloud.example/apps/deliver/s/AbC/versions/7?forceLanguage=de&comment=42'))
			.toBe('https://cloud.example/apps/deliver/s/AbC/versions/7?forceLanguage=de')
	})
})

describe('threadOf', () => {
	const comments = [
		{ id: 1, parentId: null },
		{ id: 2, parentId: 1 },
		{ id: 3, parentId: null },
	]

	it('is the Comment itself, or the one a Reply answers', () => {
		expect(threadOf(comments, 3)).toBe(comments[2])
		expect(threadOf(comments, 2)).toBe(comments[0])
	})

	it('is null for a Comment the Version does not have', () => {
		expect(threadOf(comments, 9)).toBeNull()
	})
})
