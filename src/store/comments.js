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
import { aboutWholeAsset, mergeComments } from '../lib/merge.js'
import { numbersOf } from '../lib/reviewRecord.js'

/** How often the Review view asks for changes, in ms; a hidden tab asks less often */
const POLL_INTERVAL = 5000
const POLL_INTERVAL_HIDDEN = 30000

export const useCommentsStore = defineStore('comments', {
	state: () => ({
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
				...comment,
				replies: state.comments.filter((reply) => reply.parentId === comment.id),
			})),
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
		async open(versionId) {
			this.stop()
			this.versionId = versionId
			this.comments = []
			this.approvals = []
			this.selected = null
			this.replies = {}
			this.replyTo = null
			await this.reload()
			if (this.versionId !== versionId) {
				// Another Version was opened while this one loaded
				return
			}
			this.retime()
			document.addEventListener('visibilitychange', this.retime)
		},
		stop() {
			clearInterval(this.timer)
			this.timer = null
			document.removeEventListener('visibilitychange', this.retime)
		},
		/** A hidden tab polls less often (spec: API) */
		retime() {
			clearInterval(this.timer)
			this.timer = setInterval(() => this.poll(), document.hidden ? POLL_INTERVAL_HIDDEN : POLL_INTERVAL)
		},
		async reload() {
			const versionId = this.versionId
			const answer = await listComments(versionId)
			if (this.versionId !== versionId) {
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
			this.onScreen()
		},
		async poll() {
			const versionId = this.versionId
			try {
				const answer = await commentChanges(versionId, this.now)
				if (this.versionId !== versionId) {
					return
				}
				this.comments = mergeComments(this.comments, answer.comments, answer.ids)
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
			let comment = await createComment(this.versionId, { inFrame, outFrame, body, parentId, annotation, internal })
			this.comments = mergeComments(this.comments, [comment], null)
			for (const file of files) {
				try {
					comment = await attachFile(comment.id, file)
				} catch (e) {
					// The Comment stands; sending again would post it twice
					e.commentPosted = true
					e.fileName = file.name
					throw e
				}
				this.comments = mergeComments(this.comments, [comment], null)
			}
			return comment
		},
		async edit(id, body) {
			this.comments = mergeComments(this.comments, [await updateComment(id, body)], null)
		},
		async remove(id) {
			await deleteComment(id)
			const gone = new Set([id, ...this.comments.filter((comment) => comment.parentId === id).map((comment) => comment.id)])
			this.comments = this.comments.filter((comment) => !gone.has(comment.id))
		},
		async react(id, emoji, on) {
			this.comments = mergeComments(this.comments, [await reactComment(id, emoji, on)], null)
		},
		/**
		 * A Comment resolved lets go of the selection, so its Drawing leaves the picture and the open ones stand out again
		 *
		 * @param {number} id - the Comment
		 * @param {boolean} resolved - whether it is resolved now
		 */
		async setResolved(id, resolved) {
			this.comments = mergeComments(this.comments, [await resolveComment(id, resolved)], null)
			if (resolved && this.selected === id) {
				this.selected = null
			}
		},
		/**
		 * @param {string|null} status - approved, changes, or null to take my decision back
		 */
		async decide(status) {
			this.approvals = await decideVersion(this.versionId, status)
		},
		/** Clears the Unseen badges on screen */
		clearUnseen() {
			this.seenUntil = this.now
		},
	},
})
