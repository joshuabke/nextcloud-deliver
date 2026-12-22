import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { threadOf } from '../lib/commentLink.js'
import { redoPile } from '../lib/drawing.js'
import { mayWrite } from '../lib/hotkeys.js'
import { derivedPending, isStill } from '../lib/media.js'
import { useCommentsStore } from '../store/comments.js'
import { leaveFullscreen } from './fullscreen.js'
import { useHotkeys } from './hotkeys.js'
import { landscape, sheet } from './panel.js'

/** How long to wait before asking again while derived media is being made */
export const DERIVED_RECHECK = 10000

/**
 * What the Member and the public Review view share: where a new Comment lands,
 * the time display, and a context that refreshes itself while derived media
 * is on its way.
 *
 * @param {object} options - the view's state
 * @param {import('vue').Ref<object|null>} options.version - the Version on screen
 * @param {import('vue').Ref<string>} options.projectMode - the Project's timecode display
 * @param {import('vue').Ref<{num: number, den: number}>} options.projectFps - the Project's frame rate, at which audio is read as timecode
 * @param {() => Promise<void>} options.refresh - reloads the view's context
 * @param {import('vue').Ref<boolean>} options.collapsed - whether the Comment list is out of sight: on a desktop the panel closed, on a phone held sideways the list not beside the picture
 * @param {() => void} options.openPanel - brings the Comment list out
 */
export function useReview({ version, projectMode, projectFps, refresh, collapsed, openPanel }) {
	const player = ref(null)
	const panel = ref(null)
	/** The field at the Waveform, while it is open (N12) */
	const inline = ref(null)
	const store = useCommentsStore()
	/** Session-local override of the Project's timecode display (story 22); audio has its own, starting at milliseconds */
	const videoMode = ref(projectMode.value)
	const audioMode = ref('ms')
	watch(projectMode, (value) => {
		videoMode.value = value
	})
	const audio = computed(() => version.value?.audioOnly === true)
	const mode = computed({
		get: () => (audio.value ? audioMode : videoMode).value,
		set: (value) => {
			(audio.value ? audioMode : videoMode).value = value
		},
	})

	const clock = computed(() => ({
		fps: version.value?.fps ?? { num: 25, den: 1 },
		displayFps: audio.value ? projectFps.value : undefined,
		mode: mode.value,
		startFrame: version.value?.startFrame ?? 0,
		dropFrame: version.value?.dropFrame ?? false,
		/** A still has no time to show (story 95) */
		still: isStill(version.value),
	}))

	/**
	 * Set by C, the Comment button, entering the Comment field or its first
	 * keystroke; until then a new Comment lands where the player stands.
	 */
	const pinned = ref(null)
	/** Whether typing set the pin, so emptying the field lets go of it again */
	let pinnedByTyping = false
	/** A place on audio pinned by C or a long press, or one pinned by entering the field: let go again while nothing is written (story 181) */
	let loose = false
	/** Whether the field holds text */
	let written = false
	const anchor = computed(() => pinned.value ?? { inFrame: player.value?.frame ?? 0, outFrame: null })
	/** Drawing on the picture, and the shapes drawn so far for the next Comment (story 89) */
	const drawing = ref(false)
	const draft = ref([])
	watch(() => version.value?.id, () => {
		pinned.value = null
		pinnedByTyping = false
		loose = false
		written = false
		// A Comment half written belongs to its Version, as the field under the list did when it went with the view
		store.draft = { body: '', files: [], internal: false, whole: false }
		drawing.value = false
		draft.value = []
		player.value?.clearRange?.()
	})

	/** The strokes Undo or Ctrl+Z took back, for Redo or Shift+Ctrl+Z, the last on top */
	let undone = []
	watch(draft, (now, before) => {
		undone = drawing.value ? redoPile(before ?? [], now ?? [], undone) : []
	})
	// What was taken back while drawing comes back only in the same go
	watch(drawing, (now) => {
		if (!now) {
			undone = []
		}
	})

	/** Drawing stops the picture and fixes the Frame the Comment goes to */
	function draw() {
		if (drawing.value) {
			drawing.value = false
			return
		}
		player.value?.pause()
		// A Drawing is about its Frame, not the whole Asset, also begun with P, where the switch is still on (#398):
		// the Frame on screen now, as with C, for a place typing pinned meanwhile showed nowhere
		if (store.draft.whole) {
			store.draft.whole = false
			pinned.value = null
			pinnedByTyping = false
		}
		pinned.value ??= anchor.value
		// Its strokes are presses outside the field, which would let go of a place pinned by entering it
		loose = false
		drawing.value = true
	}

	/**
	 * Whether the field is open at the Waveform: on audio with its Waveform
	 * while the Comment list is out of sight, a Comment begins there instead
	 * of bringing the list out (N12)
	 */
	const composing = ref(false)

	/**
	 * The field gets the focus once a hidden panel is out; on a phone held
	 * sideways the list comes out beside the picture for it
	 *
	 * @param {{inFrame: number, outFrame: ?number}} where - the Frame or Range to comment on
	 */
	function pin(where) {
		// C, a long press or a Range is about that place, not the whole Asset (#398)
		store.draft.whole = false
		pinnedByTyping = false
		loose = audio.value && where.outFrame === null
		pinned.value = where
		if (composing.value) {
			nextTick(() => inline.value?.focus())
			return
		}
		sheet.aside.value = true
		nextTick(() => panel.value?.focus())
	}

	/**
	 * C, the Comment button or a long press on the Waveform; fullscreen ends, so the field shows
	 *
	 * @param {{inFrame: number, outFrame: ?number}} where - the Frame or Range to comment on
	 */
	async function startComment(where) {
		await leaveFullscreen()
		if (audio.value && version.value?.derived?.waveform?.state === 'ready' && collapsed?.value) {
			composing.value = true
		} else {
			openPanel?.()
		}
		pin(where)
	}

	/** The field at the Waveform closes by itself once its place is let go or used up; opening the list takes the Comment there */
	watch(pinned, (place) => {
		if (place === null) {
			composing.value = false
		}
	})
	watch(() => collapsed?.value, (now) => {
		if (!now && composing.value) {
			composing.value = false
			nextTick(() => panel.value?.focus())
		}
	})

	/** The field at the Waveform is closed from there: Escape, a click outside, a Comment's card; its place goes with an empty field */
	function closeInline() {
		composing.value = false
		letGo()
	}

	// The first keystroke fixes where the Comment goes; emptying the field undoes that, whichever field it is
	watch(() => store.draft.body.trim() === '', (empty, wasEmpty) => {
		if (!empty && wasEmpty !== false) {
			hold()
		} else if (empty && wasEmpty === false) {
			release()
		}
	}, { immediate: true })

	/**
	 * @param {{id: number, inFrame: ?number}} comment - the Comment to seek to; one about the whole Asset is only shown in the list
	 */
	function jump(comment) {
		// On a phone a list in place of the picture steps down, so the Frame shows above it
		if (sheet.level.value === 2) {
			sheet.level.value = 1
		}
		panel.value?.reveal(comment.id)
		if (comment.inFrame === null) {
			return
		}
		// A Comment is read standing still
		player.value?.pause?.()
		if (player.value?.show) {
			player.value.show(comment)
		} else {
			player.value?.seekTo(comment.inFrame)
		}
	}

	/**
	 * Reply on a circle's card, or Shift+R: fullscreen ends, and the Comment
	 * list comes out at that Comment, its Reply field open and focused; on a
	 * phone the list comes up as far as it shows it, held sideways it opens
	 * beside the picture (#273)
	 *
	 * @param {{id: number}} comment - the Comment to answer
	 */
	async function reply(comment) {
		await leaveFullscreen()
		openPanel?.()
		sheet.aside.value = true
		if (!landscape.value) {
			sheet.level.value = Math.max(1, sheet.level.value)
		}
		store.replyTo = comment.id
		nextTick(() => panel.value?.reveal(comment.id))
	}

	/**
	 * Opens the Comment a link names, once its Version's Comments are in
	 * (#394): the list comes out, as for Reply on a card, and the player
	 * stands paused at its Frame or Range with the Comment selected in the
	 * list; a Reply's link opens its thread.
	 *
	 * @param {number} id - the Comment or Reply
	 * @return {Promise<boolean>} whether this Version has it
	 */
	async function openComment(id) {
		const thread = threadOf(store.comments, id)
		if (!thread) {
			return false
		}
		openPanel?.()
		sheet.aside.value = true
		if (!landscape.value) {
			sheet.level.value = Math.max(1, sheet.level.value)
		}
		await nextTick()
		jump(thread)
		return true
	}

	/**
	 * Entering the Comment field stops playback, audio and video, as C does,
	 * and pins the Frame of that moment (story 28). Where C, a long press, a
	 * Range or typing already holds a place, as when the app itself focuses
	 * the field after C, only a press into it stops playback that ran on, as
	 * when the field kept the focus through a tap on the Waveform. Read from
	 * the focus and the press, which a phone gives without any key.
	 *
	 * @param {FocusEvent|PointerEvent} event - the focus goes, or a pointer comes down, somewhere on the page
	 */
	function onEnter(event) {
		if (!['deliver-comment-body', 'deliver-comment-body-inline'].includes(event.target?.id)) {
			return
		}
		if (pinned.value === null) {
			player.value?.pause?.()
			pinned.value = anchor.value
			loose = true
		} else if (event.type === 'pointerdown') {
			player.value?.pause?.()
		}
	}
	document.addEventListener('focusin', onEnter)
	document.addEventListener('pointerdown', onEnter, true)

	/**
	 * Typing started: playback stops if it ran on with the field open, and
	 * where nothing holds a place yet the Comment belongs to the Frame on
	 * screen now, read as playback stops, not to wherever the player is when
	 * it is sent.
	 */
	function hold() {
		written = true
		player.value?.pause?.()
		if (pinned.value === null) {
			pinned.value = anchor.value
			pinnedByTyping = true
		}
	}

	/** The field was emptied again: follow the player once more */
	function release() {
		written = false
		// The field at the Waveform keeps its place while it is open, empty or not (N12a)
		if ((pinnedByTyping || loose) && !composing.value) {
			pinned.value = null
			pinnedByTyping = false
			loose = false
		}
	}

	/**
	 * Escape or leaving the empty field, or a seek: a place on audio pinned
	 * without a word written is let go, and the next Comment follows the player
	 * again; once something is written it stays until sent or emptied
	 */
	function letGo() {
		if (loose && !written) {
			pinned.value = null
			loose = false
		}
	}

	/** The Range being marked in the player, while it has one (story 107) */
	const range = computed(() => player.value?.range ?? null)
	// A Range, by I and O or its button, is about that passage, not the whole Asset (#398)
	watch(range, (marked) => {
		if (marked !== null) {
			store.draft.whole = false
		}
	})

	/** The Range button: first its start at the Frame on screen, then its end, which pins it */
	function markRange() {
		if (range.value === null) {
			player.value?.markIn()
			return
		}
		player.value.markOut()
		pin(player.value.range)
	}

	/** Drops the Range, and a pin on it; the field at the Waveform keeps a place, the Range's start (N12a) */
	function clearRange() {
		player.value?.clearRange()
		if (pinned.value && pinned.value.outFrame !== null) {
			if (composing.value) {
				pinned.value = { inFrame: pinned.value.inFrame, outFrame: null }
				loose = true
			} else {
				pinned.value = null
			}
		}
	}

	/** The pinned anchor is used up once its Comment is posted */
	function posted() {
		pinnedByTyping = false
		loose = false
		written = false
		pinned.value = null
		drawing.value = false
		draft.value = []
	}

	/**
	 * Shift+↑ and Shift+↓: the Comment above or below the selected one in the list, as a click on it jumps
	 *
	 * @param {number} by - -1 up, 1 down
	 * @return {boolean} whether there was one
	 */
	function stepComment(by) {
		const id = panel.value?.neighbour(by) ?? null
		const thread = store.threads.find((each) => each.id === id)
		if (!thread) {
			return false
		}
		jump(thread)
		return true
	}

	/** /: the Comment list comes out, also from fullscreen, with the cursor in its search */
	async function search() {
		await leaveFullscreen()
		openPanel?.()
		sheet.aside.value = true
		nextTick(() => panel.value?.search())
	}

	// The keys of the Review view beside the player's own (#391)
	useHotkeys({
		draw: () => {
			if (!mayWrite(version.value, store.canComment, store.me) || version.value.audioOnly) {
				return false
			}
			if (!drawing.value) {
				openPanel?.()
			}
			draw()
		},
		undo: () => {
			if (!drawing.value || draft.value.length === 0) {
				return false
			}
			draft.value = draft.value.slice(0, -1)
		},
		redo: () => {
			if (!drawing.value || undone.length === 0) {
				return false
			}
			draft.value = [...draft.value, undone[undone.length - 1]]
		},
		reply: () => {
			const thread = store.threads.find((each) => each.id === store.selected)
			if (!thread || !mayWrite(version.value, store.canComment, store.me)) {
				return false
			}
			reply(thread)
		},
		previousComment: () => stepComment(-1),
		nextComment: () => stepComment(1),
		search: () => {
			if (!panel.value) {
				return false
			}
			search()
		},
	})

	let recheck = null
	// A refresh brings a new derived object, so this asks again for as long as the server is at it
	watch(() => version.value?.derived, () => {
		clearTimeout(recheck)
		if (derivedPending(version.value)) {
			recheck = setTimeout(() => refresh().catch(() => {}), DERIVED_RECHECK)
		}
	}, { immediate: true })
	onBeforeUnmount(() => {
		document.removeEventListener('focusin', onEnter)
		document.removeEventListener('pointerdown', onEnter, true)
		clearTimeout(recheck)
		store.draft = { body: '', files: [], internal: false, whole: false }
	})

	return { player, panel, inline, composing, startComment, closeInline, mode, clock, anchor, pinned, pin, hold, release, letGo, jump, reply, openComment, posted, drawing, draft, draw, range, markRange, clearRange }
}
