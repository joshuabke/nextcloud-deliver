import { defineStore } from 'pinia'
import {
	attachFile,
	commentChanges,
	createComment,
	decideVersion,
	deleteComment,
	listComments,
	markSeen,
	reactComment,
	resolveComment,
	updateComment,
} from '../api.js'
import { filterComments, NO_FILTER } from '../lib/commentFilter.js'
import { asShown, clipped, rightsOn } from '../lib/excerpts.js'
import { aboutWholeAsset, lacksAny, mergeComments } from '../lib/merge.js'
import { openings } from '../lib/openings.js'
import { numbersOf } from '../lib/reviewRecord.js'

/** How often the Review view asks for changes, in ms; a hidden tab asks less often */
const POLL_INTERVAL = 5000
const POLL_INTERVAL_HIDDEN = 30000

/** Which Version is open is the store's to say, for every view: an answer about one left since changes nothing */
const opening = openings()

export const useCommentsStore = defineStore('comments', {
	state: () => ({
		/** The Version whose Comments these are, which whatever is written goes to; null while none is open */
		versionId: null,
		comments: [],
		manages: false,
		/** When the Version's file was overwritten under Comments, or null; Comments made up to then are marked */
		overwrittenAt: null,
		/** Null until the first answer; false where the person may only read */
		canComment: null,
		/** Null until the first answer; whether this person may approve or request changes */
		canApprove: null,
		/** Whether this person may edit what they wrote: where they may comment (ADR 0016), a Reviewer where their link lets them */
		canEditOwn: false,
		/** Whether this person may delete what they wrote: a Member with Comment, a Reviewer always */
		canDeleteOwn: false,
		/** Me, in the shape of a Comment's author */
		me: null,
		/**
		 * Comments written after this are Unseen. The server's mark moves on as
		 * soon as Comments are on screen; this one only when the view opens or
		 * the person clears the badges, so a badge does not vanish while it is read.
		 */
		seenUntil: 0,
		/** The thread last clicked, revealed or opened on the Waveform, lifted out in the list and ringed on the Waveform, as Frame.io does */
		selected: null,
		/** Which Comments the list shows (stories 35, 38, 193); the picture shows the Drawings of those alone */
		filter: { ...NO_FILTER },
		/** The Comment being written: the field under the list and the one at the Waveform (N12) show the same text, files, Internal switch (story 196) and whether it is about the whole Asset (story 195) */
		draft: { body: '', files: [], internal: false, whole: false },
		/** Replies being written, by the Comment they answer, kept while the list's field for them is closed */
		replies: {},
		/** The Comment whose Reply field the list opens and focuses next: Reply on a circle's card (#273) */
		replyTo: null,
		/** The Version's length in Frames, null while unknown: the Comments of its Source or Excerpts are cut to it (ADR 0026) */
		durationFrames: null,
		/** Who approved or requested changes: [{ author, status, updatedAt }] */
		approvals: [],
		/** What one person may attach on this Version in all, in bytes, as the server says (story 92) */
		attachmentLimit: 20 * 1024 * 1024,
		/**
		 * Server time of the last answer, and the `since` of the next poll.
		 * Inclusive, because timestamps count whole seconds: "newer than"
		 * would miss a Comment written in the same second.
		 */
		now: 0,
		/** What placed and marked the Comments of the Source or the Excerpts in this list, as the server names it (ADR 0026); undefined until the first answer, and always on a Review Link */
		placing: undefined,
		timer: null,
	}),
	getters: {
		/**
		 * @param {object} state - the store state
		 * @return {Array<object>} top-level Comments, each with its Replies
		 */
		threads: (state) => state.comments
			.filter((comment) => comment.parentId === null)
			.map((comment) => ({
				...clipped(comment, state.durationFrames),
				replies: state.comments.filter((reply) => reply.parentId === comment.id),
			})),
		/**
		 * @param {object} state - the store state
		 * @return {function(object): {reply: boolean, editOwn: boolean, deleteOwn: boolean, deleteAny: boolean}} what this person may do with a Comment, one of the other side by what its own Version lets them (ADR 0026)
		 */
		rightsOf: (state) => (comment) => rightsOn(comment, state),
		/**
		 * @return {Array<object>} the threads with a Frame, which the timeline and the Waveform show; those about the whole Asset have no place there (#398)
		 */
		timed() {
			return this.threads.filter((thread) => !aboutWholeAsset(thread))
		},
		/**
		 * @return {Array<object>} the threads that pass the list's filter and search, in Frame order
		 */
		listed() {
			return filterComments(this.threads, this.filter)
		},
		/**
		 * @return {Map<number, number>} Comment id → its number, as the list and the cards show it: counted among the Comments everyone sees, none for an Internal one (numbersOf, #409)
		 */
		numbers() {
			return numbersOf(this.threads)
		},
		mine: (state) => (comment) => state.me !== null
			&& comment.author.type === state.me.type
			&& comment.author.id === state.me.id,
		/**
		 * @param {object} state - the store state
		 * @return {number} how many Comments by others are Unseen
		 */
		myDecision(state) {
			return state.approvals.find((approval) => this.mine(approval))?.status ?? null
		},
		unseenCount(state) {
			return state.comments.filter((comment) => comment.createdAt > state.seenUntil && !this.mine(comment)).length
		},
	},
	actions: {
		/**
		 * Opens a Version: its Comments come with what the view shows of it, so what is written always goes to the Version on screen
		 *
		 * @param {number} versionId - the Version
		 * @param {() => Promise<void>} load - loads what the view shows of it
		 * @param {boolean} shown - whether the view shows it already, as another Version of the same Asset
		 * @return {Promise<boolean>} whether it is still open once all is there; an error about one left meanwhile is dropped
		 */
		async open(versionId, load, shown) {
			this.end()
			let isOpen = opening.still()
			try {
				if (!shown) {
					await load()
					if (!isOpen()) {
						return false
					}
					// Until now the Asset before was on screen, and what was written went there
					this.end()
					isOpen = opening.still()
				}
				this.versionId = versionId
				this.comments = []
				this.approvals = []
				this.selected = null
				this.replies = {}
				this.replyTo = null
				this.placing = undefined
				await Promise.all([shown && load(), this.reload()])
			} catch (e) {
				if (isOpen()) {
					throw e
				}
			}
			if (!isOpen()) {
				return false
			}
			this.retime()
			document.addEventListener('visibilitychange', this.retime)
			return true
		},
		/** The view is left: nothing is open any more */
		stop() {
			this.end()
			this.versionId = null
		},
		/** Stops asking for changes and drops every answer still on its way */
		end() {
			opening.end()
			clearInterval(this.timer)
			this.timer = null
			document.removeEventListener('visibilitychange', this.retime)
		},
		/**
		 * @return {() => boolean} whether what is open now still is, to ask once an answer is there
		 */
		still() {
			return opening.still()
		},
		/** A hidden tab polls less often (spec: API) */
		retime() {
			clearInterval(this.timer)
			this.timer = setInterval(() => this.poll(), document.hidden ? POLL_INTERVAL_HIDDEN : POLL_INTERVAL)
		},
		async reload() {
			if (this.versionId === null) {
				return
			}
			const isOpen = opening.still()
			const answer = await listComments(this.versionId, true)
			if (!isOpen()) {
				return
			}
			this.comments = mergeComments([], answer.comments, null)
			this.manages = answer.manages
			this.overwrittenAt = answer.overwrittenAt
			this.canComment = answer.canComment
			this.canApprove = answer.canApprove
			this.canEditOwn = answer.canEditOwn
			this.canDeleteOwn = answer.canDeleteOwn
			this.me = answer.me
			this.seenUntil = answer.seenUntil
			this.approvals = answer.approvals
			this.attachmentLimit = answer.attachmentLimit
			this.now = answer.now
			this.placing = answer.placing
			this.onScreen()
		},
		async poll() {
			const versionId = this.versionId
			const isOpen = opening.still()
			try {
				const answer = await commentChanges(versionId, this.now, true)
				if (!isOpen()) {
					return
				}
				let comments = mergeComments(this.comments, answer.comments, answer.ids)
				if (answer.placing !== this.placing || lacksAny(comments, answer.ids)) {
					// Linking a Source, moving a start or overwriting the other side's file changes no Comment, so the answer above lacks them. Only the list
					// is read anew: reload() would take the Unseen badges off
					const list = await listComments(versionId, true)
					if (!isOpen()) {
						return
					}
					comments = mergeComments([], list.comments, null)
					this.placing = list.placing
				}
				this.comments = comments
				this.approvals = answer.approvals
				this.overwrittenAt = answer.overwrittenAt
				this.now = answer.now
				this.onScreen()
			} catch {
				// Offline for a moment: the next poll asks for the same span again
			}
		},
		/** Whatever a visible tab shows counts as seen on the server (story 36) */
		onScreen() {
			if (!document.hidden && this.me?.type !== 'unnamed') {
				markSeen(this.versionId, this.now).catch(() => {})
			}
		},
		/**
		 * Sends something about a Comment and puts the answer into the list, unless its Version was left meanwhile
		 *
		 * @param {Promise<object>} sent - the Comment as the server answers about it
		 * @param {() => boolean} isOpen - whether its Version is still open
		 * @return {Promise<object>} the same as this Version shows it
		 */
		async take(sent, isOpen = opening.still()) {
			const answer = await sent
			if (!isOpen()) {
				return answer
			}
			// Editing, reacting and attaching answer as on the Comment's own Version (ADR 0026)
			const comment = asShown(answer, this.comments.find((each) => each.id === answer.id))
			this.comments = mergeComments(this.comments, [comment], null)
			return comment
		},
		/**
		 * Posts a Comment, then attaches its files one by one (story 92)
		 *
		 * @param {object} fields - the Comment
		 * @param {number|null} fields.inFrame - its Frame, or where its Range starts; null for one about the whole Asset
		 * @param {number|null} fields.outFrame - where its Range ends
		 * @param {string} fields.body - its text
		 * @param {number|null} fields.parentId - the Comment it replies to
		 * @param {Array|null} fields.annotation - its Drawing
		 * @param {File[]} fields.files - what to attach
		 * @param {boolean} fields.internal - only Members see it (story 196); a Reply takes it from its Comment
		 * @return {Promise<object>} the Comment as it ended up
		 */
		async add({ inFrame, outFrame = null, body, parentId = null, annotation = null, files = [], internal = false }) {
			// A Reply to a Comment of the Source or an Excerpt goes into its one thread, on its own Version, and is answered as shown here (ADR 0026)
			const isOpen = opening.still()
			let comment = await this.take(createComment(this.versionId, { inFrame, outFrame, body, parentId, annotation, internal }), isOpen)
			for (const file of files) {
				try {
					comment = await this.take(attachFile(comment.id, file), isOpen)
				} catch (e) {
					// The Comment stands; sending again would post it twice
					e.commentPosted = true
					e.fileName = file.name
					throw e
				}
			}
			return comment
		},
		async edit(id, body) {
			await this.take(updateComment(id, body))
		},
		async remove(id) {
			await deleteComment(id)
			const gone = new Set([id, ...this.comments.filter((comment) => comment.parentId === id).map((comment) => comment.id)])
			this.comments = this.comments.filter((comment) => !gone.has(comment.id))
		},
		async react(id, emoji, on) {
			// On the Version shown, whose rights count for a Comment shown across (ADR 0026)
			await this.take(reactComment(id, emoji, on, this.versionId))
		},
		/**
		 * A Comment resolved lets go of the selection, so its Drawing leaves the picture and the open ones stand out again.
		 * It is resolved on this Version's Asset, also one of the Source or an Excerpt shown here (ADR 0026)
		 *
		 * @param {number} id - the Comment
		 * @param {boolean} resolved - whether it is resolved now
		 */
		async setResolved(id, resolved) {
			await this.take(resolveComment(id, resolved, this.versionId))
			if (resolved && this.selected === id) {
				this.selected = null
			}
		},
		/**
		 * @param {string|null} status - approved, changes, or null to take my decision back
		 */
		async decide(status) {
			const isOpen = opening.still()
			const approvals = await decideVersion(this.versionId, status)
			if (isOpen()) {
				this.approvals = approvals
			}
		},
		/** Clears the Unseen badges on screen */
		clearUnseen() {
			this.seenUntil = this.now
		},
	},
})
