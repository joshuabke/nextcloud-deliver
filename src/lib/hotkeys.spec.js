import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { actionFor, closesDialog, isHelpKey, keyCaps, mayWrite, neighbourOf, nextShuttle, nextVolume, shortcutGroups, togglesHelp, viewOf } from './hotkeys.js'

const key = (init) => ({ ctrlKey: false, metaKey: false, altKey: false, defaultPrevented: false, isComposing: false, repeat: false, target: { tagName: 'BODY' }, ...init })

describe('hotkeys', () => {
	it('maps the transport keys of the spec', () => {
		expect(actionFor(key({ key: ' ' }))).toBe('playPause')
		expect(actionFor(key({ key: 'ArrowRight' }))).toBe('stepForward')
		expect(actionFor(key({ key: ',' }))).toBe('stepBack')
		expect(actionFor(key({ key: 'J' }))).toBe('shuttleBack')
		expect(actionFor(key({ key: 'l' }))).toBe('shuttleForward')
		expect(actionFor(key({ key: 'I' }))).toBe('markIn')
		expect(actionFor(key({ key: 'o' }))).toBe('markOut')
		expect(actionFor(key({ key: 'c' }))).toBe('comment')
	})

	it('shows and hides the guides with G (#397)', () => {
		expect(actionFor(key({ key: 'g' }))).toBe('guides')
		expect(actionFor(key({ key: 'G' }))).toBe('guides')
	})

	it('downloads the Frame with Shift+S, and plain S does nothing', () => {
		expect(actionFor(key({ key: 'S', shiftKey: true }))).toBe('downloadFrame')
		expect(actionFor(key({ key: 's' }))).toBeNull()
		// Held down, the key repeats: one download, not a burst
		expect(actionFor(key({ key: 'S', shiftKey: true, repeat: true }))).toBeNull()
	})

	it('skips with Shift and the left and right arrows', () => {
		expect(actionFor(key({ key: 'ArrowRight', shiftKey: true }))).toBe('skipForward')
		expect(actionFor(key({ key: 'ArrowLeft', shiftKey: true }))).toBe('skipBack')
	})

	it('keeps out of the way while someone types', () => {
		expect(actionFor(key({ key: 'c', target: { tagName: 'TEXTAREA' } }))).toBeNull()
		expect(actionFor(key({ key: 'c', target: { tagName: 'DIV', isContentEditable: true } }))).toBeNull()
	})

	it('moves the Guide\'s frame with Alt and the arrows (#397)', () => {
		expect(actionFor(key({ key: 'ArrowLeft', altKey: true }))).toBe('guideLeft')
		expect(actionFor(key({ key: 'ArrowRight', altKey: true }))).toBe('guideRight')
		expect(actionFor(key({ key: 'ArrowUp', altKey: true }))).toBe('guideUp')
		expect(actionFor(key({ key: 'ArrowDown', altKey: true }))).toBe('guideDown')
		// Alt with anything else stays the browser's or the system's
		expect(actionFor(key({ key: 'g', altKey: true }))).toBeNull()
		expect(actionFor(key({ key: 'ArrowLeft', altKey: true, shiftKey: true }))).toBeNull()
		expect(actionFor(key({ key: 'ArrowLeft', altKey: true, target: { tagName: 'INPUT' } }))).toBeNull()
	})

	it('leaves browser shortcuts alone', () => {
		expect(actionFor(key({ key: 'l', ctrlKey: true }))).toBeNull()
		expect(actionFor(key({ key: 'F5' }))).toBeNull()
		expect(actionFor(key({ key: 'f', metaKey: true }))).toBeNull()
		expect(actionFor(key({ key: 'r', ctrlKey: true }))).toBeNull()
	})

	it('maps the keys along Frame.io (#391)', () => {
		const cases = {
			Home: 'start',
			End: 'end',
			m: 'mute',
			ArrowUp: 'volumeUp',
			ArrowDown: 'volumeDown',
			r: 'loop',
			f: 'fullscreen',
			p: 'draw',
			a: 'alternate',
			w: 'layout',
			x: 'swap',
			Escape: 'clearRange',
			0: 'zoomFit',
			t: 'zoomFit',
		}
		for (const [name, action] of Object.entries(cases)) {
			expect(actionFor(key({ key: name }))).toBe(action)
		}
		expect(actionFor(key({ key: 'M' }))).toBe('mute')
	})

	it('reads Shift with the arrows and R', () => {
		expect(actionFor(key({ key: 'ArrowUp', shiftKey: true }))).toBe('previousComment')
		expect(actionFor(key({ key: 'ArrowDown', shiftKey: true }))).toBe('nextComment')
		expect(actionFor(key({ key: 'R', shiftKey: true }))).toBe('reply')
		expect(actionFor(key({ key: 'r' }))).toBe('loop')
	})

	it('zooms with + and −, on English and German keyboards alike', () => {
		// + takes Shift on an English keyboard, = is its key without
		expect(actionFor(key({ key: '+', shiftKey: true }))).toBe('zoomIn')
		expect(actionFor(key({ key: '+' }))).toBe('zoomIn')
		expect(actionFor(key({ key: '=' }))).toBe('zoomIn')
		expect(actionFor(key({ key: '-' }))).toBe('zoomOut')
	})

	it('opens the shortcuts with ? and the search with /, which take Shift on a German keyboard', () => {
		expect(actionFor(key({ key: '?', shiftKey: true }))).toBe('help')
		expect(actionFor(key({ key: '/', shiftKey: true }))).toBe('search')
		expect(actionFor(key({ key: '/' }))).toBe('search')
		expect(actionFor(key({ key: '?', shiftKey: true, repeat: true }))).toBeNull()
	})

	it('steps through the Assets with the brackets, also as a German keyboard types them', () => {
		expect(actionFor(key({ key: '[' }))).toBe('previousAsset')
		expect(actionFor(key({ key: ']' }))).toBe('nextAsset')
		// A Mac's Option+5 and 6
		expect(actionFor(key({ key: '[', altKey: true }))).toBe('previousAsset')
		expect(actionFor(key({ key: ']', altKey: true }))).toBe('nextAsset')
		// AltGr+8 and 9 on Windows and Linux come as Ctrl+Alt
		expect(actionFor(key({ key: '[', altKey: true, ctrlKey: true }))).toBe('previousAsset')
		expect(actionFor(key({ key: ']', altKey: true, ctrlKey: true }))).toBe('nextAsset')
		// Cmd+[ is the browser's way back, Ctrl+[ alone nobody's here
		expect(actionFor(key({ key: '[', metaKey: true }))).toBeNull()
		expect(actionFor(key({ key: '[', ctrlKey: true }))).toBeNull()
		expect(actionFor(key({ key: ']', repeat: true }))).toBeNull()
	})

	it('steps through the Assets with Alt and Page Up or Page Down', () => {
		expect(actionFor(key({ key: 'PageUp', altKey: true }))).toBe('previousAsset')
		expect(actionFor(key({ key: 'PageDown', altKey: true }))).toBe('nextAsset')
		expect(actionFor(key({ key: 'PageDown' }))).toBeNull()
	})

	it('takes back and brings back a stroke with Ctrl or Cmd and Z', () => {
		expect(actionFor(key({ key: 'z', ctrlKey: true }))).toBe('undo')
		expect(actionFor(key({ key: 'z', metaKey: true }))).toBe('undo')
		expect(actionFor(key({ key: 'Z', ctrlKey: true, shiftKey: true }))).toBe('redo')
		expect(actionFor(key({ key: 'z', metaKey: true, shiftKey: true }))).toBe('redo')
		expect(actionFor(key({ key: 'z', ctrlKey: true, altKey: true }))).toBeNull()
		expect(actionFor(key({ key: 'z' }))).toBeNull()
		expect(actionFor(key({ key: 'z', ctrlKey: true, target: { tagName: 'TEXTAREA' } }))).toBeNull()
	})

	it('runs a switch once while its key is held', () => {
		for (const name of ['m', 'r', 'f', 'p', 'g', 'a', 'w', 'x']) {
			expect(actionFor(key({ key: name, repeat: true }))).toBeNull()
		}
		// Stepping and the volume go on while held
		expect(actionFor(key({ key: 'ArrowRight', repeat: true }))).toBe('stepForward')
		expect(actionFor(key({ key: 'ArrowUp', repeat: true }))).toBe('volumeUp')
		expect(actionFor(key({ key: 'ArrowRight', shiftKey: true, repeat: true }))).toBe('skipForward')
	})

	it('leaves the keys to a dialog, a menu or a list box over the page', () => {
		const inside = (selector) => ({ tagName: 'BUTTON', closest: (wanted) => wanted.includes(selector) ? {} : null })
		expect(actionFor(key({ key: 'ArrowUp', target: inside('[aria-modal="true"]') }))).toBeNull()
		expect(actionFor(key({ key: ' ', target: inside('[role="menu"]') }))).toBeNull()
		expect(actionFor(key({ key: 'ArrowDown', target: inside('[role="listbox"]') }))).toBeNull()
		expect(actionFor(key({ key: 'ArrowUp', target: { tagName: 'BUTTON', closest: () => null } }))).toBe('volumeUp')
	})

	it('leaves the keys alone while a dialog is open, wherever the focus is', () => {
		const page = (dialogs) => ({ tagName: 'BODY', closest: () => null, ownerDocument: { querySelectorAll: () => dialogs } })
		expect(actionFor(key({ key: 'l', target: page([{ getClientRects: () => [{}] }]) }))).toBeNull()
		// One hidden away is not open
		expect(actionFor(key({ key: 'l', target: page([{ getClientRects: () => [] }]) }))).toBe('shuttleForward')
		expect(actionFor(key({ key: 'l', target: page([]) }))).toBe('shuttleForward')
	})

	it('ignores keys while an input method composes', () => {
		expect(actionFor(key({ key: 'c', isComposing: true }))).toBeNull()
	})
})

describe('isHelpKey', () => {
	it('is ? anywhere but in a field, also inside the dialog it opened', () => {
		expect(isHelpKey(key({ key: '?', shiftKey: true }))).toBe(true)
		expect(isHelpKey(key({ key: '?', target: { tagName: 'BUTTON', closest: () => ({}) } }))).toBe(true)
		expect(isHelpKey(key({ key: '?', target: { tagName: 'INPUT' } }))).toBe(false)
		expect(isHelpKey(key({ key: '?', ctrlKey: true }))).toBe(false)
		expect(isHelpKey(key({ key: '/' }))).toBe(false)
	})
})

describe('togglesHelp', () => {
	const behindDialog = { tagName: 'BODY', closest: () => null, ownerDocument: { querySelectorAll: () => [{ getClientRects: () => [{}] }] } }

	it('opens nothing behind another dialog or a menu, and always closes its own', () => {
		expect(togglesHelp(key({ key: '?' }), false)).toBe(true)
		expect(togglesHelp(key({ key: '?', target: behindDialog }), false)).toBe(false)
		expect(togglesHelp(key({ key: '?', target: { tagName: 'BUTTON', closest: () => ({}) } }), false)).toBe(false)
		// Its own dialog is open: ? closes it from inside
		expect(togglesHelp(key({ key: '?', target: behindDialog }), true)).toBe(true)
	})
})

describe('mayWrite', () => {
	it('lets P and Shift+R act only where C does', () => {
		const version = { id: 1 }
		expect(mayWrite(version, true, { type: 'user' })).toBe(true)
		expect(mayWrite(version, true, { type: 'reviewer' })).toBe(true)
		// A Review Link that takes Comments, before the Reviewer gave a name
		expect(mayWrite(version, true, { type: 'unnamed' })).toBe(false)
		expect(mayWrite(version, false, { type: 'user' })).toBe(false)
		expect(mayWrite(version, null, { type: 'user' })).toBe(false)
		// The landing page of a Review Link shows no Version
		expect(mayWrite(null, true, { type: 'reviewer' })).toBe(false)
	})
})

describe('nextVolume', () => {
	it('turns the sound up and down by a tenth, from silence to full', () => {
		expect(nextVolume(1, 1)).toBe(1)
		expect(nextVolume(1, -1)).toBe(0.9)
		expect(nextVolume(0.7, 1)).toBe(0.8)
		expect(nextVolume(0.1, -1)).toBe(0)
		expect(nextVolume(0, -1)).toBe(0)
		// Steps land on whole tenths whatever floating point does
		expect(nextVolume(0.30000000000000004, -1)).toBe(0.2)
	})
})

describe('nextShuttle', () => {
	it('doubles to 4× in one direction and starts at 1× in the other or from a stand', () => {
		expect(nextShuttle(1, 1, false)).toBe(1)
		expect(nextShuttle(1, 1, true)).toBe(2)
		expect(nextShuttle(2, 1, true)).toBe(4)
		expect(nextShuttle(4, 1, true)).toBe(4)
		expect(nextShuttle(4, -1, true)).toBe(-1)
		expect(nextShuttle(-1, -1, true)).toBe(-2)
		expect(nextShuttle(-2, 1, true)).toBe(1)
	})
})

describe('neighbourOf', () => {
	it('walks through the list as shown', () => {
		expect(neighbourOf([4, 7, 9], 7, 1)).toBe(9)
		expect(neighbourOf([4, 7, 9], 7, -1)).toBe(4)
		expect(neighbourOf([4, 7, 9], 9, 1)).toBeNull()
		expect(neighbourOf([4, 7, 9], 4, -1)).toBeNull()
	})

	it('starts at either end where nothing in the list is selected', () => {
		expect(neighbourOf([4, 7, 9], null, 1)).toBe(4)
		expect(neighbourOf([4, 7, 9], null, -1)).toBe(9)
		expect(neighbourOf([4, 7, 9], 12, 1)).toBe(4)
		expect(neighbourOf([], null, 1)).toBeNull()
	})
})

describe('viewOf', () => {
	it('names the view of each route', () => {
		expect(viewOf('/')).toBe('projects')
		expect(viewOf('/projects/3')).toBe('project')
		expect(viewOf('/versions/12')).toBe('review')
		expect(viewOf('/versions/12/record')).toBe('record')
		expect(viewOf('/compare/4/5')).toBe('compare')
	})
})

describe('shortcutGroups', () => {
	const ids = (view) => shortcutGroups(view).map((group) => group.id)
	const keys = (view) => shortcutGroups(view).flatMap((group) => group.items.flatMap((item) => item.keys))

	it('shows only what applies to the view', () => {
		expect(ids('review')).toEqual(['playback', 'comments', 'guides', 'navigation'])
		expect(ids('compare')).toEqual(['playback', 'guides', 'compare', 'navigation'])
		expect(ids('projects')).toEqual(['navigation'])
		expect(ids('landing')).toEqual(['navigation'])
	})

	it('offers the Asset steps and the Frame download only in the Review view, the search where there is one', () => {
		expect(keys('review')).toEqual(expect.arrayContaining(['[', ']', 'Shift+S', '/']))
		expect(keys('compare')).not.toContain('[')
		expect(keys('compare')).not.toContain('Shift+S')
		expect(keys('compare')).not.toContain('/')
		expect(keys('project')).toEqual(['/', '?'])
	})

	it('names 0 and T for a fitted picture and the whole Waveform, and the wheel for the picture alone', () => {
		const items = (view) => shortcutGroups(view).flatMap((group) => group.items)
		const whole = items('review').find((item) => item.label === 'Fit the picture, or show the whole Waveform')
		expect(whole.keys).toEqual(['0', 'T'])
		expect(items('review').find((item) => item.keys.includes('Mod+Wheel')).label).toBe('Zoom the picture at the pointer, then drag it')
		// Compare's pictures do not zoom: there Ctrl and the wheel are the lanes' own
		expect(items('compare').some((item) => item.keys.includes('Mod+Wheel'))).toBe(false)
	})

	it('lists only keys that actionFor knows', () => {
		const event = (combo) => {
			const parts = combo === '+' ? ['+'] : combo.split('+')
			const name = parts.pop()
			return key({ key: name === 'Space' ? ' ' : name, shiftKey: parts.includes('Shift'), altKey: parts.includes('Alt'), ctrlKey: parts.includes('Mod') })
		}
		for (const view of ['review', 'compare', 'projects']) {
			for (const combo of keys(view)) {
				// 1, 2 and Tab are the A/B switch's own (src/lib/compare.js), Ctrl and the wheel the picture's (src/composables/gestures.js)
				if (!['1', '2', 'Tab', 'Mod+Wheel'].includes(combo)) {
					expect(actionFor(event(combo)), combo).not.toBeNull()
				}
			}
		}
	})
})

describe('keyCaps', () => {
	it('writes the keys as a Mac\'s caps show them, and as others do', () => {
		expect(keyCaps('Shift+Mod+Z', true)).toEqual(['⇧', '⌘', 'Z'])
		expect(keyCaps('Shift+Mod+Z', false)).toEqual(['Shift', 'Ctrl', 'Z'])
		expect(keyCaps('Alt+ArrowLeft', true)).toEqual(['⌥', '←'])
		expect(keyCaps('+', false)).toEqual(['+'])
		expect(keyCaps('-', false)).toEqual(['−'])
		expect(keyCaps('Mod+Wheel', true)).toEqual(['⌘', 'Wheel'])
	})
})

describe('closesDialog', () => {
	it('closes a dialog on Escape from fields that NcModal hotkeys ignore (#306)', () => {
		for (const target of [
			{ tagName: 'INPUT' },
			{ tagName: 'TEXTAREA' },
			{ tagName: 'SELECT' },
			{ tagName: 'DIV', isContentEditable: true },
		]) {
			expect(closesDialog(key({ key: 'Escape', target }))).toBe(true)
		}
	})

	it('leaves non-field targets to NcModal itself', () => {
		expect(closesDialog(key({ key: 'Escape', target: { tagName: 'BUTTON' } }))).toBe(false)
		expect(closesDialog(key({ key: 'Escape', target: { tagName: 'DIV' } }))).toBe(false)
	})

	it('ignores Escape that was already handled, modified, composing or repeated', () => {
		const input = { tagName: 'INPUT' }
		expect(closesDialog(key({ key: 'Escape', target: input, defaultPrevented: true }))).toBe(false)
		expect(closesDialog(key({ key: 'Escape', target: input, isComposing: true }))).toBe(false)
		expect(closesDialog(key({ key: 'Escape', target: input, repeat: true }))).toBe(false)
		expect(closesDialog(key({ key: 'Escape', target: input, ctrlKey: true }))).toBe(false)
		expect(closesDialog(key({ key: 'Escape', target: input, metaKey: true }))).toBe(false)
		expect(closesDialog(key({ key: 'Escape', target: input, altKey: true }))).toBe(false)
		expect(closesDialog(key({ key: 'Enter', target: input }))).toBe(false)
	})

	it('routes every NcDialog in src/ through DeliverDialog', () => {
		const direct = []
		const walk = (dir) => {
			for (const entry of readdirSync(dir, { withFileTypes: true })) {
				const full = join(dir, entry.name)
				if (entry.isDirectory()) {
					walk(full)
				} else if (entry.name.endsWith('.vue') && entry.name !== 'DeliverDialog.vue') {
					if (readFileSync(full, 'utf8').includes('@nextcloud/vue/components/NcDialog')) {
						direct.push(full)
					}
				}
			}
		}
		walk(join(import.meta.dirname, '..'))
		expect(direct).toEqual([])
	})
})
