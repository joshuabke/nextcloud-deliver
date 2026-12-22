<script setup>
import wholeIcon from '@mdi/svg/svg/arrow-expand-horizontal.svg?raw'
import openIcon from '@mdi/svg/svg/check-circle-outline.svg?raw'
import resolvedIcon from '@mdi/svg/svg/check-circle.svg?raw'
import expandedIcon from '@mdi/svg/svg/chevron-down.svg?raw'
import collapsedIcon from '@mdi/svg/svg/chevron-right.svg?raw'
import clockIcon from '@mdi/svg/svg/clock-outline.svg?raw'
import moreIcon from '@mdi/svg/svg/dots-horizontal.svg?raw'
import penIcon from '@mdi/svg/svg/draw.svg?raw'
import reactIcon from '@mdi/svg/svg/emoticon-plus-outline.svg?raw'
import fileIcon from '@mdi/svg/svg/file-outline.svg?raw'
import fromIcon from '@mdi/svg/svg/link-variant.svg?raw'
import internalIcon from '@mdi/svg/svg/lock-outline.svg?raw'
import { formatFileSize } from '@nextcloud/files'
import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import { computed, inject, nextTick, ref, watch } from 'vue'
import { routerKey } from 'vue-router'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcDateTime from '@nextcloud/vue/components/NcDateTime'
import NcEmojiPicker from '@nextcloud/vue/components/NcEmojiPicker'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import ContextMenu from './ContextMenu.vue'
import PersonAvatar from './PersonAvatar.vue'
import { attachmentUrl } from '../api.js'
import { copyLink } from '../clipboard.js'
import { useBusy } from '../composables/busy.js'
import { commentLink } from '../lib/commentLink.js'
import { day } from '../lib/day.js'
import { overwrittenSince } from '../lib/excerpts.js'
import { n, t } from '../lib/l10n.js'
import { linkify } from '../lib/links.js'
import { splitMentions } from '../lib/mentions.js'
import { aboutWholeAsset } from '../lib/merge.js'
import { formatRange } from '../lib/timecode.js'
import { useCommentsStore } from '../store/comments.js'

const props = defineProps({
	/** A top-level Comment with its Replies, or a Reply */
	comment: { type: Object, required: true },
	/** How time is shown: { fps, mode, startFrame, dropFrame } */
	clock: { type: Object, required: true },
	isReply: { type: Boolean, default: false },
	/** Its place in the order Comments were written, shown as #n */
	number: { type: Number, default: null },
	/** The thread last clicked or jumped to: lifted out, its React button showing without a hover */
	selected: { type: Boolean, default: false },
})

const emit = defineEmits(['jump'])

/** Younger than this, a Comment shows "5 minutes ago"; older, its date (story 37) */
const FRESH = 7 * 24 * 3600

const store = useCommentsStore()
const editing = ref(false)
const draft = ref('')
const replying = ref(false)
const showReplies = ref(true)
/** Kept in the store, so a Reply half written survives its field closing */
const reply = computed({
	get: () => store.replies[props.comment.id] ?? '',
	set: (text) => {
		store.replies[props.comment.id] = text
	},
})
const { busy, error, run } = useBusy()
const replyField = ref(null)
const root = ref(null)

const mine = computed(() => store.mine(props.comment))
const unseen = computed(() => props.comment.createdAt > store.seenUntil && !mine.value)
const fresh = computed(() => store.now - props.comment.createdAt < FRESH)
/** When its file was overwritten after it was written, so it is perhaps about another picture (ADR 0018), or null */
const overwrittenAt = computed(() => overwrittenSince(props.comment, store.overwrittenAt))
/** On a Comment of the Source or an Excerpt shown here, what its own Version lets this Member do (ADR 0026) */
const rights = computed(() => store.rightsOf(props.comment))
const canReply = computed(() => !props.isReply && rights.value.reply)
/** A Member needs Comment to edit or delete their own Comments (ADR 0016), also on a Version closed for new ones; a Reviewer edits where their link lets them comment and always deletes */
const canEdit = computed(() => mine.value && rights.value.editOwn)
const canDelete = computed(() => (mine.value && rights.value.deleteOwn) || rights.value.deleteAny)
/** Reactions need a name to put on them, like Comments (story 91) */
const canReact = computed(() => rights.value.reply)

/** Only the Member app has a router; a Comment from the other side never shows on a Review Link (ADR 0026) */
const router = inject(routerKey, null)
/**
 * @param {{versionId: number, assetName: string, number: number}} ref - another Asset's Version
 * @return {string} its name, as the hints write it
 */
const named = (ref) => `${ref.assetName} v${ref.number}`
const fromUrl = computed(() => props.comment.from ? commentLink(window.location.href, props.comment.from.versionId, props.comment.id) : null)

/** Opens the Comment at its own Version */
function openFrom() {
	router.push({ path: `/versions/${props.comment.from.versionId}`, query: { comment: props.comment.id } })
}

/** On a phone the ⋯ opens a sheet from below (#343) */
const isMobile = useIsMobile()
const menuOpen = ref(false)
/** Anyone who reads a Comment may copy its link, to the Review view for a Member, through the Review Link for a Reviewer (#394) */
const canCopy = computed(() => !props.isReply)
const hasMenu = computed(() => canCopy.value || canEdit.value || canDelete.value)
const menuItems = computed(() => [
	canCopy.value && { label: t('deliver', 'Copy link'), action: copy },
	canEdit.value && { label: t('deliver', 'Edit'), action: startEdit },
	canDelete.value && { label: t('deliver', 'Delete'), action: () => run(() => store.remove(props.comment.id)) },
].filter(Boolean))

// Reply on a circle's card opens this Comment's Reply field and puts the focus in it (#273),
// still within the press on Reply, so a phone opens its keyboard. There the focus may scroll:
// iOS brings a field above its keyboard only as it takes a focus that does (#284). Lower down
// the list, iOS moved the whole view up for it, so first the list alone brings the Comment
// to its top, where the field is above the keyboard as on the first Comment (#297)
watch(() => store.replyTo, async (id) => {
	if (id !== props.comment.id || props.isReply) {
		return
	}
	store.replyTo = null
	if (canReply.value) {
		replying.value = true
		await nextTick()
		const touch = window.matchMedia('(pointer: coarse)').matches
		const list = root.value?.parentElement
		if (touch && list) {
			list.scrollTop += root.value.getBoundingClientRect().top - list.getBoundingClientRect().top
		}
		replyField.value?.focus({ preventScroll: !touch })
	}
}, { immediate: true })

/**
 * @param {{authors: Array<object>}} reaction - one emoji with who gave it
 * @return {boolean} whether one of them is me
 */
function reactedByMe(reaction) {
	return reaction.authors.some((author) => store.mine({ author }))
}

/**
 * @param {string} emoji - the reaction to switch
 */
function toggle(emoji) {
	const given = props.comment.reactions?.find((reaction) => reaction.emoji === emoji)
	return run(() => store.react(props.comment.id, emoji, !(given && reactedByMe(given))))
}
const pieces = computed(() => linkify(props.comment.body)
	.flatMap((piece) => piece.href ? [piece] : splitMentions(piece.text, props.comment.mentions)))
const anchor = computed(() => formatRange(props.comment, props.clock))

/** Copies the address that opens this Comment, from the page it is read on */
function copy() {
	return copyLink(commentLink(window.location.href, store.versionId, props.comment.id), t('deliver', 'Link copied'))
}

/** Opens the Comment for editing */
function startEdit() {
	draft.value = props.comment.body
	editing.value = true
}

/** Saves the edited body */
function saveEdit() {
	return run(async () => {
		await store.edit(props.comment.id, draft.value)
		editing.value = false
	})
}

/** Posts the Reply under this Comment */
function saveReply() {
	const isOpen = store.still()
	return run(async () => {
		await store.add({ inFrame: props.comment.inFrame, body: reply.value, parentId: props.comment.id })
		// Opened anew meanwhile, the Version may hold another Reply half written
		if (isOpen()) {
			reply.value = ''
			replying.value = false
		}
	})
}
</script>

<template>
	<li
		ref="root"
		:data-comment="comment.id"
		class="deliver-comment"
		:class="{
			'deliver-comment--reply': isReply,
			'deliver-comment--resolved': comment.resolved,
			'deliver-comment--unseen': unseen,
			'deliver-comment--selected': selected,
		}">
		<PersonAvatar
			class="deliver-comment__avatar"
			:author="comment.author"
			:size="isReply ? 28 : 32"
			tooltip />
		<div class="deliver-comment__content">
			<div class="deliver-comment__head">
				<span class="deliver-comment__author">{{ comment.author.name }}</span>
				<NcDateTime
					class="deliver-comment__time"
					:timestamp="comment.createdAt * 1000"
					:relativeTime="fresh ? 'short' : false"
					:format="{ dateStyle: 'medium' }" />
				<span v-if="unseen" class="deliver-comment__new">{{ t('deliver', 'Unseen') }}</span>
				<span
					v-if="comment.internal && !isReply"
					class="deliver-comment__internal"
					:title="t('deliver', 'Only Members see it, never Reviewers on a Review Link')">
					<NcIconSvgWrapper :svg="internalIcon" :size="14" inline />
					{{ t('deliver', 'Internal') }}
				</span>
				<span class="deliver-comment__spacer" />
				<span v-if="number !== null" class="deliver-comment__number">#{{ number }}</span>
				<NcButton
					v-if="!isReply && store.manages"
					variant="tertiary"
					size="small"
					:disabled="busy"
					:aria-label="comment.resolved ? t('deliver', 'Mark as unresolved') : t('deliver', 'Mark as resolved')"
					:title="comment.resolved ? t('deliver', 'Mark as unresolved') : t('deliver', 'Mark as resolved')"
					@click.stop="run(() => store.setResolved(comment.id, !comment.resolved))">
					<template #icon>
						<NcIconSvgWrapper :class="{ 'deliver-comment__resolve--done': comment.resolved }" :svg="comment.resolved ? resolvedIcon : openIcon" :size="18" />
					</template>
				</NcButton>
				<NcIconSvgWrapper
					v-else-if="!isReply && comment.resolved"
					class="deliver-comment__resolve--done"
					:svg="resolvedIcon"
					:size="18"
					:name="t('deliver', 'Resolved')" />
				<template v-if="hasMenu && isMobile">
					<NcButton
						variant="tertiary"
						:aria-label="t('deliver', 'More')"
						aria-haspopup="dialog"
						@click="menuOpen = true">
						<template #icon>
							<NcIconSvgWrapper :svg="moreIcon" />
						</template>
					</NcButton>
					<ContextMenu
						v-if="menuOpen"
						:x="0"
						:y="0"
						:title="number ? t('deliver', 'Comment #{number}', { number }) : comment.author.name"
						:items="menuItems"
						@close="menuOpen = false" />
				</template>
				<NcActions v-else-if="hasMenu" :forceMenu="true" variant="tertiary">
					<NcActionButton v-if="canCopy" closeAfterClick @click="copy">
						{{ t('deliver', 'Copy link') }}
					</NcActionButton>
					<NcActionButton v-if="canEdit" @click="startEdit">
						{{ t('deliver', 'Edit') }}
					</NcActionButton>
					<NcActionButton v-if="canDelete" @click="run(() => store.remove(comment.id))">
						{{ t('deliver', 'Delete') }}
					</NcActionButton>
				</NcActions>
			</div>

			<!-- From the Source or an Excerpt of this Version: where it belongs, which opens it there (ADR 0026) -->
			<a
				v-if="comment.from && !isReply"
				class="deliver-comment__from"
				:href="fromUrl"
				@click.prevent="openFrom">
				<NcIconSvgWrapper :svg="fromIcon" :size="14" inline />
				{{ t('deliver', 'From {name}', { name: named(comment.from) }) }}
			</a>
			<span
				v-for="other in (isReply ? [] : comment.resolvedIn ?? [])"
				:key="other.assetId"
				class="deliver-comment__resolved-in">
				<NcIconSvgWrapper :svg="resolvedIcon" :size="14" inline />
				{{ t('deliver', 'Resolved in {name}', { name: named(other) }) }}
			</span>

			<span
				v-if="overwrittenAt !== null && !isReply"
				class="deliver-comment__overwritten"
				:title="t('deliver', 'The file was overwritten after this Comment was made')">
				{{ t('deliver', 'before the overwrite on {date}', { date: day(overwrittenAt) }) }}
			</span>

			<!-- About the whole Asset: no Frame to go to (#398) -->
			<span v-if="!isReply && aboutWholeAsset(comment)" class="deliver-comment__anchor deliver-comment__anchor--whole">
				<NcIconSvgWrapper :svg="wholeIcon" :size="14" inline />
				{{ t('deliver', 'Whole Asset') }}
			</span>

			<button
				v-else-if="!isReply && !clock.still"
				type="button"
				class="deliver-comment__anchor"
				:title="t('deliver', 'Go to this Frame')"
				@click="emit('jump', comment)">
				<NcIconSvgWrapper :svg="clockIcon" :size="14" inline />
				{{ anchor }}
				<NcIconSvgWrapper
					v-if="comment.annotation?.length"
					:svg="penIcon"
					:size="14"
					inline
					:name="t('deliver', 'With a drawing')" />
			</button>

			<!-- A still has no Frame to jump to: this selects the Comment, so its Drawing lies on top of the others -->
			<button
				v-if="!isReply && clock.still && comment.annotation?.length"
				type="button"
				class="deliver-comment__anchor"
				@click="emit('jump', comment)">
				<NcIconSvgWrapper :svg="penIcon" :size="14" inline />
				{{ t('deliver', 'Show the drawing') }}
			</button>

			<template v-if="editing">
				<textarea v-model="draft" class="deliver-comment__input" rows="3" />
				<div class="deliver-comment__buttons">
					<NcButton variant="tertiary" @click="editing = false">
						{{ t('deliver', 'Cancel') }}
					</NcButton>
					<NcButton variant="primary" :disabled="busy || !draft.trim()" @click="saveEdit">
						{{ t('deliver', 'Save') }}
					</NcButton>
				</div>
			</template>
			<!-- One line on purpose: the body keeps its line breaks (pre-wrap), so any template whitespace would show -->
			<!-- eslint-disable-next-line vue/singleline-html-element-content-newline, vue/max-attributes-per-line -->
			<p v-else class="deliver-comment__body"><template v-for="(piece, index) in pieces" :key="index"><a v-if="piece.href" :href="piece.href" target="_blank" rel="noopener noreferrer">{{ piece.text }}</a><span v-else-if="piece.mention" class="deliver-comment__mention" :title="piece.mention">{{ piece.text }}</span><template v-else>{{ piece.text }}</template></template></p>

			<ul v-if="comment.attachments?.length" class="deliver-comment__attachments">
				<li v-for="attachment in comment.attachments" :key="attachment.id">
					<a
						:href="attachmentUrl(attachment.id)"
						target="_blank"
						rel="noopener noreferrer"
						:title="attachment.name">
						<img
							v-if="/^image\/(png|jpeg|gif|webp)$/.test(attachment.mimeType)"
							:src="attachmentUrl(attachment.id)"
							:alt="attachment.name"
							loading="lazy">
						<template v-else>
							<NcIconSvgWrapper :svg="fileIcon" :size="16" inline />
							<span>{{ attachment.name }}</span>
							<span class="deliver-comment__size">{{ formatFileSize(attachment.size) }}</span>
						</template>
					</a>
				</li>
			</ul>

			<div v-if="comment.reactions?.length" class="deliver-comment__reactions">
				<button
					v-for="reaction in comment.reactions"
					:key="reaction.emoji"
					type="button"
					class="deliver-comment__reaction"
					:class="{ 'deliver-comment__reaction--mine': reactedByMe(reaction) }"
					:disabled="!canReact || busy"
					:title="reaction.authors.map((author) => author.name).join(', ')"
					@click="toggle(reaction.emoji)">
					{{ reaction.emoji }} {{ reaction.authors.length }}
				</button>
			</div>

			<p v-if="error" class="deliver-comment__error">
				{{ error }}
			</p>

			<div v-if="replying" class="deliver-comment__reply-form">
				<textarea
					ref="replyField"
					v-model="reply"
					class="deliver-comment__input"
					rows="2"
					:placeholder="comment.internal ? t('deliver', 'Write an internal Reply') : t('deliver', 'Write a Reply')" />
				<div class="deliver-comment__buttons">
					<NcButton variant="tertiary" @click="replying = false">
						{{ t('deliver', 'Cancel') }}
					</NcButton>
					<NcButton variant="primary" :disabled="busy || !reply.trim()" @click="saveReply">
						{{ t('deliver', 'Reply') }}
					</NcButton>
				</div>
			</div>
			<div v-if="!replying && (canReply || canReact)" class="deliver-comment__footer">
				<button
					v-if="canReply"
					type="button"
					class="deliver-comment__link"
					@click="replying = true">
					{{ t('deliver', 'Reply') }}
				</button>
				<span v-if="canReact" class="deliver-comment__react-at">
					<NcEmojiPicker @select="toggle">
						<NcButton
							class="deliver-comment__react"
							variant="tertiary"
							size="small"
							:aria-label="t('deliver', 'React')"
							:title="t('deliver', 'React')">
							<template #icon>
								<NcIconSvgWrapper :svg="reactIcon" :size="16" />
							</template>
						</NcButton>
					</NcEmojiPicker>
				</span>
			</div>

			<template v-if="comment.replies?.length">
				<button type="button" class="deliver-comment__link deliver-comment__toggle" @click="showReplies = !showReplies">
					<NcIconSvgWrapper :svg="showReplies ? expandedIcon : collapsedIcon" :size="16" inline />
					{{ n('deliver', '%n reply', '%n replies', comment.replies.length) }}
				</button>
				<ul v-show="showReplies" class="deliver-comment__replies">
					<CommentItem
						v-for="child in comment.replies"
						:key="child.id"
						:comment="child"
						:clock="clock"
						isReply />
				</ul>
			</template>
		</div>
	</li>
</template>

<style scoped>
/* A card without a line around it, as Frame.io has them; the border stays, transparent, for the selected one */
.deliver-comment {
	display: flex;
	transition: border-color 0.3s, background-color 0.15s;
	gap: calc(3 * var(--default-grid-baseline));
	padding: calc(3 * var(--default-grid-baseline));
	border: 1px solid transparent;
	border-radius: var(--border-radius-large);
	background: var(--deliver-comment, var(--color-background-hover));
}

.deliver-comment--selected {
	border-color: var(--color-border-dark);
	background: var(--deliver-comment-selected, var(--color-background-dark));
}

.deliver-comment__footer {
	display: flex;
	align-self: stretch;
	align-items: center;
	min-height: 26px;
}

/* React shows on the thread under the pointer or selected; a phone selects by a tap */
.deliver-comment__react-at {
	margin-inline-start: auto;
	visibility: hidden;
}

.deliver-comment:hover > .deliver-comment__content > .deliver-comment__footer > .deliver-comment__react-at,
.deliver-comment:focus-within > .deliver-comment__content > .deliver-comment__footer > .deliver-comment__react-at,
.deliver-comment--selected > .deliver-comment__content > .deliver-comment__footer > .deliver-comment__react-at {
	visibility: visible;
}

.deliver-comment--unseen {
	box-shadow: inset 3px 0 0 var(--color-primary-element);
}

/* A Reply hangs under its parent, behind a line */
.deliver-comment--reply {
	padding: var(--default-grid-baseline) 0 var(--default-grid-baseline) calc(3 * var(--default-grid-baseline));
	border: none;
	border-inline-start: 2px solid var(--color-border-dark);
	border-radius: 0;
	background: none;
	box-shadow: none;
}

.deliver-comment__avatar {
	flex-shrink: 0;
}

.deliver-comment__content {
	display: flex;
	flex-direction: column;
	align-items: flex-start;
	gap: 4px;
	flex: 1;
	min-width: 0;
}

.deliver-comment__head {
	display: flex;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
	align-self: stretch;
	min-height: 28px;
	margin-top: 2px;
}

.deliver-comment__author {
	font-weight: bold;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.deliver-comment__time,
.deliver-comment__number {
	flex-shrink: 0;
	color: var(--color-text-maxcontrast);
	font-size: 12px;
}

.deliver-comment__spacer {
	flex: 1;
}

.deliver-comment__overwritten {
	padding: 0 6px;
	border-radius: var(--border-radius-pill);
	background: var(--color-background-dark);
	color: var(--color-text-maxcontrast);
	font-size: 11px;
}

.deliver-comment__new {
	padding: 0 6px;
	border-radius: var(--border-radius-pill);
	background: var(--color-primary-element);
	color: var(--color-primary-element-text);
	font-size: 11px;
	font-weight: bold;
}

/* Only Members see it (story 196) */
.deliver-comment__internal {
	display: inline-flex;
	flex-shrink: 0;
	align-items: center;
	gap: 2px;
	padding: 0 6px;
	border-radius: var(--border-radius-pill);
	background: color-mix(in srgb, var(--color-warning) 22%, transparent);
	color: var(--color-warning-text);
	font-size: 11px;
	font-weight: bold;
}

/* A resolved Comment stays as it is, its tick green; --color-success is the tint behind success notes, too dark for a mark.
   On the icon, not on NcButton: the button's tertiary colour weighs the same, so the stylesheets' load order would pick */
.deliver-comment__resolve--done {
	color: var(--color-success-text);
}

.deliver-comment__from,
.deliver-comment__resolved-in {
	display: inline-flex;
	align-items: center;
	gap: 4px;
	max-width: 100%;
	color: var(--color-text-maxcontrast);
	font-size: 12px;
	overflow-wrap: anywhere;
}

.deliver-comment__from:hover {
	color: var(--color-main-text);
	text-decoration: underline;
}

.deliver-comment__resolved-in :deep(.icon-vue) {
	color: var(--color-success-text);
}

.deliver-comment__anchor {
	display: inline-flex;
	align-items: center;
	gap: 4px;
	min-height: 0;
	margin: 0;
	padding: 0;
	border: none;
	background: none;
	color: var(--deliver-timecode, var(--color-primary-element));
	font-family: monospace;
	font-size: 13px;
	font-weight: normal;
	cursor: pointer;
}

.deliver-comment__anchor:hover {
	text-decoration: underline;
}

.deliver-comment__anchor--whole {
	cursor: default;
}

.deliver-comment__anchor--whole:hover {
	text-decoration: none;
}

.deliver-comment__mention {
	padding: 0 4px;
	border-radius: var(--border-radius);
	background: color-mix(in srgb, var(--color-primary-element) 30%, transparent);
	font-weight: bold;
}

.deliver-comment__body {
	margin: 0;
	white-space: pre-wrap;
	overflow-wrap: anywhere;
	line-height: 1.5;
}

.deliver-comment__link {
	display: inline-flex;
	align-items: center;
	gap: 2px;
	min-height: 0;
	margin: 0;
	padding: 0;
	border: none;
	background: none;
	color: var(--color-text-maxcontrast);
	font-size: 13px;
	font-weight: normal;
	cursor: pointer;
}

.deliver-comment__link:hover {
	color: var(--color-main-text);
}

.deliver-comment__attachments {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
	align-self: stretch;
}

.deliver-comment__attachments a {
	display: flex;
	align-items: center;
	gap: 4px;
	max-width: 100%;
	padding: 4px 8px;
	border: 1px solid var(--color-border-dark);
	border-radius: var(--border-radius);
	color: var(--color-main-text);
	font-size: 13px;
}

.deliver-comment__attachments a:has(img) {
	padding: 0;
	overflow: hidden;
}

.deliver-comment__attachments img {
	display: block;
	max-width: 160px;
	max-height: 110px;
	object-fit: cover;
}

.deliver-comment__attachments span {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.deliver-comment__size {
	flex-shrink: 0;
	color: var(--color-text-maxcontrast);
}

.deliver-comment__reactions {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 4px;
}

.deliver-comment__reaction {
	min-height: 0;
	margin: 0;
	padding: 1px 8px;
	border: 1px solid var(--color-border-dark);
	border-radius: var(--border-radius-pill);
	background: none;
	color: var(--color-main-text);
	font-size: 13px;
	font-weight: normal;
	cursor: pointer;
}

.deliver-comment__reaction--mine {
	border-color: var(--color-primary-element);
	background: color-mix(in srgb, var(--color-primary-element) 25%, transparent);
}

.deliver-comment__react,
.deliver-comment__react :deep(.button-vue) {
	min-height: 26px;
	min-width: 26px;
	height: 26px;
	width: 26px;
}

.deliver-comment__replies {
	display: flex;
	flex-direction: column;
	gap: calc(2 * var(--default-grid-baseline));
	align-self: stretch;
}

.deliver-comment__reply-form {
	align-self: stretch;
}

.deliver-comment__input {
	width: 100%;
	resize: vertical;
}

.deliver-comment__buttons {
	display: flex;
	justify-content: flex-end;
	gap: var(--default-grid-baseline);
}

.deliver-comment__error {
	color: var(--color-error-text);
}
</style>
