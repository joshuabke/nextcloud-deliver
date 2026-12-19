/**
 * The keyboard map of Deliver (spec: Keyboard shortcuts), along Frame.io's:
 * fixed keys, listed by ? in the Keyboard shortcuts dialog. Free of the DOM
 * so Vitest can check it; the views run the action they get back and leave
 * an action that means nothing to them alone.
 */
import { t } from './l10n.js'

const KEYS = {
	' ': 'playPause',
	k: 'playPause',
	arrowright: 'stepForward',
	'.': 'stepForward',
	arrowleft: 'stepBack',
	',': 'stepBack',
	j: 'shuttleBack',
	l: 'shuttleForward',
	home: 'start',
	end: 'end',
	m: 'mute',
	arrowup: 'volumeUp',
	arrowdown: 'volumeDown',
	r: 'loop',
	f: 'fullscreen',
	i: 'markIn',
	o: 'markOut',
	c: 'comment',
	escape: 'clearRange',
	p: 'draw',
	g: 'guides',
	a: 'alternate',
	w: 'layout',
	x: 'swap',
	0: 'zoomFit',
	t: 'zoomFit',
}

/** Keys that are a character of their own, with Shift or without as the keyboard needs it (? and / take Shift on a German one, + on an English one) */
const SIGNS = {
	'?': 'help',
	'/': 'search',
	'+': 'zoomIn',
	'=': 'zoomIn',
	'-': 'zoomOut',
}

/** With Shift */
const SHIFT_KEYS = {
	arrowright: 'skipForward',
	arrowleft: 'skipBack',
	arrowup: 'previousComment',
	arrowdown: 'nextComment',
	r: 'reply',
	s: 'downloadFrame',
}

/** With Alt (Option on a Mac): the arrows move the Guide's frame (story 194), the steps of NUDGES in src/lib/guides.js */
const ALT_KEYS = {
	arrowleft: 'guideLeft',
	arrowright: 'guideRight',
	arrowup: 'guideUp',
	arrowdown: 'guideDown',
	pageup: 'previousAsset',
	pagedown: 'nextAsset',
}

/** The brackets step through the Assets; a German keyboard types them with Alt (a Mac's Option+5 and 6) or AltGr (Ctrl+Alt+8 and 9) */
const BRACKETS = {
	'[': 'previousAsset',
	']': 'nextAsset',
}

/** What a held key does once, not again with every repeat: switches, a download, a dialog, another Asset */
const ONCE = new Set(['help', 'search', 'mute', 'loop', 'fullscreen', 'draw', 'guides', 'alternate', 'layout', 'swap', 'reply', 'downloadFrame', 'previousAsset', 'nextAsset', 'comment', 'markIn', 'markOut', 'zoomFit'])

/**
 * Keys typed into a field are text, not hotkeys.
 *
 * @param {EventTarget|null} target - the event's target
 * @return {boolean} whether the keystroke belongs to a text field
 */
export function isTyping(target) {
	const element = /** @type {HTMLElement|null} */ (target)
	return element?.isContentEditable === true
		|| ['INPUT', 'TEXTAREA', 'SELECT'].includes(element?.tagName ?? '')
}

/**
 * A dialog over the page, a menu or a list to pick from has the arrows, Space
 * and Escape for itself: the player behind them does not hear them, also
 * while the focus is still outside an open dialog, as after a key opened it.
 *
 * @param {EventTarget|null} target - the event's target
 * @return {boolean} whether the keystroke belongs to a dialog, a menu or a list box
 */
export function isElsewhere(target) {
	const element = /** @type {HTMLElement|null} */ (target)
	if (element?.closest?.('[aria-modal="true"], [role="menu"], [role="listbox"]')) {
		return true
	}
	const dialogs = element?.ownerDocument?.querySelectorAll?.('[aria-modal="true"]') ?? []
	return [...dialogs].some((dialog) => dialog.getClientRects().length > 0)
}

/**
 * NcModal listens for Escape through @nextcloud/vue's useHotKey, which ignores
 * inputs, textareas, selects and contentEditable elements. From any of those,
 * bare Escape closes the dialog unless a child control already handled it (#306).
 *
 * @param {KeyboardEvent} event - a keydown bubbling out of a dialog
 * @return {boolean} whether the dialog should close
 */
export function closesDialog(event) {
	return event.key === 'Escape'
		&& !event.defaultPrevented
		&& !event.isComposing
		&& !event.repeat
		&& !event.ctrlKey
		&& !event.metaKey
		&& !event.altKey
		&& isTyping(event.target)
}

/**
 * @param {KeyboardEvent} event - the keystroke
 * @return {string|null} the action, before what is held down and where the focus is are weighed
 */
function keyAction(event) {
	const key = event.key ?? ''
	// The brackets with Alt or AltGr, as a German keyboard types them; Cmd+[ stays the browser's way back
	if (key in BRACKETS) {
		return event.metaKey || (event.ctrlKey && !event.altKey) ? null : BRACKETS[key]
	}
	const lower = key.toLowerCase()
	if (event.ctrlKey || event.metaKey) {
		// Ctrl+Z, or Cmd+Z on a Mac, takes back a stroke while drawing; with Shift it comes back
		return lower === 'z' && !event.altKey ? (event.shiftKey ? 'redo' : 'undo') : null
	}
	if (event.altKey) {
		return event.shiftKey ? null : ALT_KEYS[lower] ?? null
	}
	if (key in SIGNS) {
		return SIGNS[key]
	}
	if (event.shiftKey) {
		// Shift, so a stray S starts no download
		if (lower in SHIFT_KEYS) {
			return SHIFT_KEYS[lower]
		}
	} else if (lower === 's') {
		return null
	}
	return KEYS[lower] ?? null
}

/**
 * @param {KeyboardEvent} event - the keystroke
 * @return {string|null} the action to run, or null when the key means nothing here
 */
export function actionFor(event) {
	if (event.isComposing || isTyping(event.target) || isElsewhere(event.target)) {
		return null
	}
	const action = keyAction(event)
	return action !== null && event.repeat && ONCE.has(action) ? null : action
}

/**
 * ? opens and closes the Keyboard shortcuts, also from within their own dialog
 *
 * @param {KeyboardEvent} event - the keystroke
 * @return {boolean} whether it is ?
 */
export function isHelpKey(event) {
	return event.key === '?' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat && !event.isComposing && !isTyping(event.target)
}

/**
 * P and Shift+R write, so they act only where C does: with a Version on
 * screen, for someone who may comment, and on a Review Link only once the
 * Reviewer gave a name (story 54)
 *
 * @param {?object} version - the Version on screen, none on a Review Link's landing page
 * @param {?boolean} canComment - whether the comments store lets this person comment
 * @param {?{type: string}} me - who they are, as the comments store has it
 * @return {boolean} whether a key may start a Drawing or a Reply
 */
export function mayWrite(version, canComment, me) {
	return Boolean(version) && canComment === true && me?.type !== 'unnamed'
}

/**
 * ? opens the Keyboard shortcuts unless another dialog, a menu or a list box is open; it always closes them
 *
 * @param {KeyboardEvent} event - the keystroke
 * @param {boolean} open - whether the Keyboard shortcuts are open
 * @return {boolean} whether to open or close them
 */
export function togglesHelp(event, open) {
	return isHelpKey(event) && (open || !isElsewhere(event.target))
}

/** How far ↑ and ↓ turn the sound up or down */
export const VOLUME_STEP = 0.1

/**
 * @param {number} volume - the volume now, 0 to 1
 * @param {number} direction - 1 up, -1 down
 * @return {number} the next step's volume, on whole tenths, from 0 to 1
 */
export function nextVolume(volume, direction) {
	return Math.min(1, Math.max(0, Math.round((volume + direction * VOLUME_STEP) * 10) / 10))
}

/**
 * J and L step through 1×, 2× and 4×; pressed against the direction playing, or from a stand, they start at 1×
 *
 * @param {number} speed - the playback rate now, negative going backwards
 * @param {number} direction - 1 forwards (L), -1 backwards (J)
 * @param {boolean} playing - whether it plays
 * @return {number} the next rate, negative going backwards
 */
export function nextShuttle(speed, direction, playing) {
	const same = playing && Math.sign(speed) === direction
	return (same ? Math.min(Math.abs(speed) * 2, 4) : 1) * direction
}

/**
 * Shift+↑ and Shift+↓ walk through the Comment list as it is shown
 *
 * @param {number[]} ids - the Comments in the list's order
 * @param {?number} selected - the Comment selected now
 * @param {number} by - -1 for the one above, 1 for the one below
 * @return {?number} the Comment to select; the first or the last where none or none in the list is, and none beyond either end
 */
export function neighbourOf(ids, selected, by) {
	if (ids.length === 0) {
		return null
	}
	const at = ids.indexOf(selected)
	if (at < 0) {
		return by > 0 ? ids[0] : ids[ids.length - 1]
	}
	return ids[at + by] ?? null
}

/**
 * @param {string} path - the app's route, such as /versions/12
 * @return {'projects'|'project'|'review'|'compare'|'record'} which view it shows, for the shortcuts that apply there
 */
export function viewOf(path) {
	if (path.startsWith('/compare/')) {
		return 'compare'
	}
	if (/^\/versions\/[^/]+\/record/.test(path)) {
		return 'record'
	}
	if (path.startsWith('/versions/')) {
		return 'review'
	}
	return path.startsWith('/projects/') ? 'project' : 'projects'
}

/** The views each group of shortcuts applies to */
const PLAYERS = ['review', 'compare']

/**
 * The Keyboard shortcuts dialog's content: the groups for this view, each a
 * list of what keys do. Each entry's keys are alternatives, each one keys
 * pressed together, joined by +.
 *
 * @param {string} view - as viewOf gives it; a Review Link's page is 'review', its landing page 'landing'
 * @return {{id: string, title: string, items: {keys: string[], label: string}[]}[]} the groups that apply there
 */
export function shortcutGroups(view) {
	const groups = [
		{
			id: 'playback',
			views: PLAYERS,
			title: t('deliver', 'Playback'),
			items: [
				{ keys: ['Space', 'K'], label: t('deliver', 'Play or pause') },
				{ keys: ['J', 'L'], label: t('deliver', 'Play backwards or forwards, faster with every press') },
				{ keys: ['ArrowLeft', ',', 'ArrowRight', '.'], label: t('deliver', 'One Frame back or forward') },
				{ keys: ['Shift+ArrowLeft', 'Shift+ArrowRight'], label: t('deliver', '10 Frames back or forward; on audio 10 seconds') },
				{ keys: ['Home', 'End'], label: t('deliver', 'To the start or the end') },
				{ keys: ['M'], label: t('deliver', 'Mute or sound on') },
				{ keys: ['ArrowUp', 'ArrowDown'], label: t('deliver', 'Volume up or down') },
				{ keys: ['R'], label: t('deliver', 'Loop on or off') },
				{ keys: ['F'], label: t('deliver', 'Fullscreen on or off') },
				{ keys: ['+', '-'], label: t('deliver', 'Zoom the picture or the Waveform in or out') },
				{ keys: ['0', 'T'], label: t('deliver', 'Fit the picture, or show the whole Waveform') },
				...(view === 'review' ? [{ keys: ['Mod+Wheel'], label: t('deliver', 'Zoom the picture at the pointer, then drag it') }] : []),
			],
		},
		{
			id: 'comments',
			views: ['review'],
			title: t('deliver', 'Comments and Drawings'),
			items: [
				{ keys: ['C'], label: t('deliver', 'Comment on the current Frame') },
				{ keys: ['I', 'O'], label: t('deliver', 'Start or end of the Range') },
				{ keys: ['Escape'], label: t('deliver', 'Clear the Range, stop drawing or close a card') },
				{ keys: ['P'], label: t('deliver', 'Draw on the picture') },
				{ keys: ['Mod+Z', 'Shift+Mod+Z'], label: t('deliver', 'Undo or redo a stroke while drawing') },
				{ keys: ['Shift+R'], label: t('deliver', 'Reply to the selected Comment') },
				{ keys: ['Shift+ArrowUp', 'Shift+ArrowDown'], label: t('deliver', 'Previous or next Comment in the list') },
			],
		},
		{
			id: 'guides',
			views: PLAYERS,
			title: t('deliver', 'Guides and Frames'),
			items: [
				{ keys: ['G'], label: t('deliver', 'Show or hide the Guides') },
				{ keys: ['Alt+ArrowLeft', 'Alt+ArrowRight', 'Alt+ArrowUp', 'Alt+ArrowDown'], label: t('deliver', 'Move the Guide\'s frame') },
				...(view === 'review' ? [{ keys: ['Shift+S'], label: t('deliver', 'Download the Frame as PNG') }] : []),
			],
		},
		{
			id: 'compare',
			views: ['compare'],
			title: t('deliver', 'Compare'),
			items: [
				{ keys: ['1', '2'], label: t('deliver', 'Hear side A or side B') },
				{ keys: ['Tab'], label: t('deliver', 'Switch the sound, after a click into the player') },
				{ keys: ['A'], label: t('deliver', 'Alternate A/B on every pass of the loop') },
				{ keys: ['W'], label: t('deliver', 'Side by side or Wipe') },
				{ keys: ['X'], label: t('deliver', 'Swap sides') },
			],
		},
		{
			id: 'navigation',
			views: ['projects', 'project', 'review', 'compare', 'record', 'landing'],
			title: t('deliver', 'Navigation'),
			items: [
				...(view === 'review' ? [{ keys: ['[', ']', 'Alt+PageUp', 'Alt+PageDown'], label: t('deliver', 'Previous or next Asset') }] : []),
				...(['projects', 'project', 'review'].includes(view) ? [{ keys: ['/'], label: t('deliver', 'Search') }] : []),
				{ keys: ['?'], label: t('deliver', 'Show or hide the Keyboard shortcuts') },
			],
		},
	]
	return groups.filter((group) => group.views.includes(view)).map((group) => ({ id: group.id, title: group.title, items: group.items }))
}

/**
 * @param {string} combo - keys pressed together, such as Shift+Mod+Z
 * @param {boolean} mac - whether the keyboard is a Mac's
 * @return {string[]} each key as its cap shows it: ⌘ and ⌥ on a Mac, Ctrl and Alt elsewhere
 */
export function keyCaps(combo, mac) {
	const caps = {
		Mod: mac ? '⌘' : t('deliver', 'Ctrl'),
		Alt: mac ? '⌥' : t('deliver', 'Alt'),
		Shift: mac ? '⇧' : t('deliver', 'Shift'),
		Space: t('deliver', 'Space'),
		Escape: t('deliver', 'Esc'),
		Home: t('deliver', 'Home'),
		End: t('deliver', 'End'),
		PageUp: t('deliver', 'Page Up'),
		PageDown: t('deliver', 'Page Down'),
		Wheel: t('deliver', 'Wheel'),
		ArrowLeft: '←',
		ArrowRight: '→',
		ArrowUp: '↑',
		ArrowDown: '↓',
		'-': '−',
	}
	// A + of its own is the key itself
	const keys = combo === '+' ? ['+'] : combo.split('+')
	return keys.map((key) => caps[key] ?? key)
}

/**
 * @param {string} platform - navigator.platform or the user agent
 * @return {boolean} whether its keyboard has ⌘ and ⌥
 */
export const isMac = (platform) => /Mac|iPhone|iPad/.test(platform)
