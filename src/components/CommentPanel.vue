<script setup>
import wholeIcon from '@mdi/svg/svg/arrow-expand-horizontal.svg?raw'
import filterIcon from '@mdi/svg/svg/chevron-down.svg?raw'
import chevronIcon from '@mdi/svg/svg/chevron-right.svg?raw'
import drawingIcon from '@mdi/svg/svg/draw.svg?raw'
import internalIcon from '@mdi/svg/svg/lock-outline.svg?raw'
import searchIcon from '@mdi/svg/svg/magnify.svg?raw'
import attachmentIcon from '@mdi/svg/svg/paperclip.svg?raw'
import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import { computed, nextTick, ref, toRef, watch } from 'vue'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import NcActionCaption from '@nextcloud/vue/components/NcActionCaption'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcActionSeparator from '@nextcloud/vue/components/NcActionSeparator'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcCheckboxRadioSwitch from '@nextcloud/vue/components/NcCheckboxRadioSwitch'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import CommentComposer from './CommentComposer.vue'
import CommentItem from './CommentItem.vue'
import ContextMenu from './ContextMenu.vue'
import PersonAvatar from './PersonAvatar.vue'
import ShortcutsButton from './ShortcutsButton.vue'
import SortMenu from './SortMenu.vue'
import { COMMENT_SORTS, commenters, filtering, filterName, loosen, NO_FILTER, offersPeople, pickShow, SHOW_LABELS, showTicked, sortComments } from '../lib/commentFilter.js'
import { commentGroups, groupOf, readFolded, writeFolded } from '../lib/commentGroups.js'
import { neighbourOf } from '../lib/hotkeys.js'
import { t } from '../lib/l10n.js'
import { useCommentsStore } from '../store/comments.js'

const props = defineProps({
	/** How time is shown: { fps, mode, startFrame, dropFrame } */
	clock: { type: Object, required: true },
	/** Where a new Comment lands: { inFrame, outFrame } */
	anchor: { type: Object, required: true },
	/** Shapes drawn on the picture for this Comment (story 89) */
	draft: { type: Array, default: () => [] },
	drawing: { type: Boolean, default: false },
	/** Who can be mentioned: [{ id, name }]; empty where nobody can (story 90) */
	members: { type: Array, default: () => [] },
	/** Whether this Version has a picture to draw on */
	canDraw: { type: Boolean, default: false },
	/** The Range being marked in the player, or null; a still has none (story 107) */
	range: { type: Object, default: null },
})

const emit = defineEmits(['jump', 'claim', 'posted', 'left', 'draw', 'range', 'clearRange'])

const store = useCommentsStore()
/** A phone has no keyboard shortcuts to hint at */
const isMobile = useIsMobile()
/** The list's order: by Frame, newest first or by author (story 193) */
const sort = ref('frame')
/** Which Comments the list shows: by state, by who took part, with attachments or a Drawing, and the search's words, together; the list opens with every Comment. In the store, as the picture shows the Drawings of those alone */
store.filter = { ...NO_FILTER }
const filter = toRef(store, 'filter')
/** Who wrote a Comment or a Reply here; picking some shows only what they took part in */
const people = computed(() => commenters(store.threads))
/** Where more than one commented, or someone is picked, so the pick can be taken back on a Version only they commented on */
const offered = computed(() => offersPeople(filter.value, store.threads))
const filterLabel = computed(() => filterName(filter.value, store.threads))
/** Members alone see Internal Comments (story 196): in the app, never on a Review Link */
const seesInternal = computed(() => store.me?.type === 'user')
/** A still has no timeline, so nothing on it is about the whole Asset; while on, it stays to be taken back */
const offersWhole = computed(() => !props.clock.still || filter.value.whole)
/** Whether to say how many of the Comments the list shows */
const narrowed = computed(() => filtering(filter.value, store.threads) || filter.value.query.trim() !== '')

/**
 * @param {string} key - one person, as personKey has them
 */
function togglePerson(key) {
	const picked = filter.value.people
	filter.value.people = picked.includes(key) ? picked.filter((each) => each !== key) : [...picked, key]
}

/** On a phone the filter opens as a sheet from below (#343); the state's choices close it, the rest are on/off and leave it open */
const filterOpen = ref(false)
const filterItems = computed(() => [
	...Object.entries(SHOW_LABELS).map(([id, label]) => ({ label, checked: showTicked(filter.value, id, store.threads), action: () => { filter.value = pickShow(filter.value, id) } })),
	{ label: t('deliver', 'With attachments'), icon: attachmentIcon, group: 'kinds', checked: filter.value.attachments, keepOpen: true, action: () => { filter.value.attachments = !filter.value.attachments } },
	{ label: t('deliver', 'With a drawing'), icon: drawingIcon, checked: filter.value.drawing, keepOpen: true, action: () => { filter.value.drawing = !filter.value.drawing } },
	offersWhole.value && { label: t('deliver', 'Whole Asset'), icon: wholeIcon, checked: filter.value.whole, keepOpen: true, action: () => { filter.value.whole = !filter.value.whole } },
	seesInternal.value && { label: t('deliver', 'Internal'), icon: internalIcon, checked: filter.value.internal, keepOpen: true, action: () => { filter.value.internal = !filter.value.internal } },
	...(offered.value ? people.value : []).map(({ key, author }, index) => ({
		key,
		label: author.name,
		author,
		group: 'people',
		caption: index === 0 ? t('deliver', 'Written by') : undefined,
		checked: filter.value.people.includes(key),
		keepOpen: true,
		action: () => togglePerson(key),
	})),
	store.unseenCount && { label: t('deliver', 'Mark all as seen'), group: 'seen', action: () => store.clearUnseen() },
].filter(Boolean))
const searching = ref(false)
const composer = ref(null)
const reviewerName = ref('')
const reviewerEmail = ref('')
/** What the Reviewer wants mailed, once they give an address */
const wishes = ref({ replies: true, comments: false, versions: false })

/** On a Review Link that takes Comments, a Reviewer gives a name first (story 54) */
const needsName = computed(() => store.me?.type === 'unnamed' && store.canComment !== false)
const readOnly = computed(() => store.canComment === false)

// A logged-in visitor finds their display name already filled in (story 58)
watch(() => store.me, (me) => {
	if (me?.type === 'unnamed' && me.name && reviewerName.value === '') {
		reviewerName.value = me.name
	}
}, { immediate: true })

const threads = computed(() => sortComments(store.listed, sort.value))

/** Which of the list's two groups this browser keeps folded away, for every Version alike */
const folded = ref(readFolded())
/** Those about the whole Asset first under a heading of their own, the rest under another; each folds away where both are there (#398) */
const groups = computed(() => commentGroups(threads.value, folded.value))

/**
 * @param {'whole'|'timeline'} id - the group whose heading was pressed
 */
function toggleGroup(id) {
	folded.value = { ...folded.value, [id]: !folded.value[id] }
	writeFolded(folded.value)
}

/**
 * Unfolds the group a Comment stands in where it is folded away, so a jump to it or one just written shows
 *
 * @param {'whole'|'timeline'} id - the group
 */
function unfold(id) {
	if (groups.value.find((group) => group.id === id)?.folded) {
		toggleGroup(id)
	}
}

/**
 * @param {{whole: boolean}} [posted] - whether the Comment written is about the whole Asset
 */
function onPosted(posted) {
	unfold(posted?.whole ? 'whole' : 'timeline')
	emit('posted')
}

/** Why the list is empty: no Comments yet, or none that pass the search or the filter */
const emptyText = computed(() => {
	if (!store.threads.length) {
		return readOnly.value || isMobile.value ? t('deliver', 'No Comments yet.') : t('deliver', 'No Comments yet. Press C while playing to comment on the current Frame.')
	}
	if (filter.value.query.trim() || filtering({ ...filter.value, show: 'all' }, store.threads)) {
		return t('deliver', 'No Comment matches.')
	}
	return filter.value.show === 'open' ? t('deliver', 'Everything is resolved.') : t('deliver', 'Nothing resolved yet.')
})

const list = ref(null)

/**
 * Brings a Comment into view and marks it for a moment, for a jump to it;
 * where the search or a part of the filter hides it, that goes, so it is there (#273)
 *
 * @param {number} id - the Comment
 */
async function reveal(id) {
	const thread = store.threads.find((each) => each.id === id)
	if (thread) {
		const words = filter.value.query
		filter.value = loosen(filter.value, thread, store.threads)
		if (filter.value.query !== words) {
			searching.value = false
		}
		unfold(groupOf(thread))
	}
	await nextTick()
	const item = list.value?.querySelector(`[data-comment="${id}"]`)
	if (!item) {
		return
	}
	store.selected = id
	// The list alone scrolls: scrollIntoView moves every box around it too, on a phone the whole view (#297)
	const box = list.value.getBoundingClientRect()
	const at = item.getBoundingClientRect()
	const by = at.top < box.top || at.height > box.height ? at.top - box.top : Math.max(0, at.bottom - box.bottom)
	list.value.scrollBy({ top: by, behavior: 'smooth' })
	item.classList.add('deliver-comment--revealed')
	setTimeout(() => item.classList.remove('deliver-comment--revealed'), 1200)
}

const searchField = ref(null)

/** / opens the search, or puts the cursor back into it */
async function search() {
	searching.value = true
	await nextTick()
	searchField.value?.focus()
}

/**
 * @param {number} by - -1 for the Comment above, 1 for the one below
 * @return {?number} the Comment above or below the selected one in the list as shown, for Shift+↑ and Shift+↓
 */
function neighbour(by) {
	return neighbourOf(groups.value.flatMap((group) => group.threads).map((thread) => thread.id), store.selected, by)
}

defineExpose({ focus: () => composer.value?.focus(), reveal, search, neighbour })

/** Focuses the search field as it opens */
const vFocus = { mounted: (element) => element.focus() }

/** Hands the Reviewer's name to the view, which registers it */
function claim() {
	if (reviewerName.value.trim()) {
		emit('claim', { name: reviewerName.value, email: reviewerEmail.value, mail: wishes.value })
	}
}
</script>

<template>
	<section class="deliver-comments">
		<!-- Without a name there is nothing to do here, so the name comes first, over the Comments -->
		<div v-if="needsName" class="deliver-comments__gate">
			<form class="deliver-comments__claim" @submit.prevent="claim">
				<h3>{{ t('deliver', 'Who is reviewing?') }}</h3>
				<label for="deliver-reviewer-name">
					{{ t('deliver', 'Your name, so the editor knows whose feedback this is') }}
				</label>
				<input
					id="deliver-reviewer-name"
					v-model="reviewerName"
					type="text"
					:placeholder="t('deliver', 'Name')">
				<input v-model="reviewerEmail" type="email" :placeholder="t('deliver', 'Email (optional)')">
				<fieldset class="deliver-comments__wishes" :disabled="!reviewerEmail.trim()">
					<legend>{{ reviewerEmail.trim() ? t('deliver', 'Mail me about') : t('deliver', 'With an email address, Deliver can mail you about') }}</legend>
					<NcCheckboxRadioSwitch v-model="wishes.replies" :disabled="!reviewerEmail.trim()">
						{{ t('deliver', 'Replies to my Comments') }}
					</NcCheckboxRadioSwitch>
					<NcCheckboxRadioSwitch v-model="wishes.comments" :disabled="!reviewerEmail.trim()">
						{{ t('deliver', 'Every new Comment') }}
					</NcCheckboxRadioSwitch>
					<NcCheckboxRadioSwitch v-model="wishes.versions" :disabled="!reviewerEmail.trim()">
						{{ t('deliver', 'New Versions') }}
					</NcCheckboxRadioSwitch>
				</fieldset>
				<NcButton variant="primary" type="submit" :disabled="!reviewerName.trim()">
					{{ t('deliver', 'Start reviewing') }}
				</NcButton>
			</form>
		</div>
		<div class="deliver-comments__head">
			<template v-if="isMobile">
				<NcButton
					variant="tertiary"
					class="deliver-comments__show deliver-comments__show--phone deliver-caret-after"
					aria-haspopup="dialog"
					:title="filterLabel"
					@click="filterOpen = true">
					<template #icon>
						<NcIconSvgWrapper :svg="filterIcon" />
					</template>
					{{ filterLabel }}
				</NcButton>
				<ContextMenu
					v-if="filterOpen"
					:x="0"
					:y="0"
					:title="t('deliver', 'Filter')"
					:items="filterItems"
					@close="filterOpen = false" />
			</template>
			<NcActions
				v-else
				variant="tertiary"
				class="deliver-comments__show deliver-caret-after"
				:menuName="filterLabel"
				:title="filterLabel"
				:aria-label="t('deliver', 'Filter')">
				<template #icon>
					<NcIconSvgWrapper :svg="filterIcon" />
				</template>
				<NcActionButton
					v-for="(label, id) in SHOW_LABELS"
					:key="id"
					:modelValue="showTicked(filter, id, store.threads)"
					type="radio"
					closeAfterClick
					@click="filter = pickShow(filter, id)">
					{{ label }}
				</NcActionButton>
				<NcActionSeparator />
				<NcActionButton v-model="filter.attachments" type="checkbox">
					<template #icon>
						<NcIconSvgWrapper :svg="attachmentIcon" />
					</template>
					{{ t('deliver', 'With attachments') }}
				</NcActionButton>
				<NcActionButton v-model="filter.drawing" type="checkbox">
					<template #icon>
						<NcIconSvgWrapper :svg="drawingIcon" />
					</template>
					{{ t('deliver', 'With a drawing') }}
				</NcActionButton>
				<NcActionButton v-if="offersWhole" v-model="filter.whole" type="checkbox">
					<template #icon>
						<NcIconSvgWrapper :svg="wholeIcon" />
					</template>
					{{ t('deliver', 'Whole Asset') }}
				</NcActionButton>
				<NcActionButton v-if="seesInternal" v-model="filter.internal" type="checkbox">
					<template #icon>
						<NcIconSvgWrapper :svg="internalIcon" />
					</template>
					{{ t('deliver', 'Internal') }}
				</NcActionButton>
				<!-- Picking nobody shows everyone's; one person alone has nothing to pick from -->
				<template v-if="offered">
					<NcActionCaption :name="t('deliver', 'Written by')" />
					<NcActionButton
						v-for="{ key, author } in people"
						:key="key"
						:modelValue="filter.people.includes(key)"
						type="checkbox"
						@click="togglePerson(key)">
						<template #icon>
							<span class="deliver-comments__avatar">
								<PersonAvatar :author="author" :size="20" />
							</span>
						</template>
						{{ author.name }}
					</NcActionButton>
				</template>
				<template v-if="store.unseenCount">
					<NcActionSeparator />
					<NcActionButton @click="store.clearUnseen()">
						{{ t('deliver', 'Mark all as seen') }}
					</NcActionButton>
				</template>
			</NcActions>
			<span v-if="store.unseenCount" class="deliver-comments__unseen" :title="t('deliver', '{count} unseen', { count: store.unseenCount })">
				{{ store.unseenCount }}
			</span>
			<span class="deliver-comments__spacer" />
			<span
				v-if="narrowed"
				class="deliver-comments__count"
				:title="t('deliver', '{shown} of {total} Comments shown', { shown: threads.length, total: store.threads.length })">
				{{ t('deliver', '{shown} of {total}', { shown: threads.length, total: store.threads.length }) }}
			</span>
			<SortMenu v-model="sort" :sorts="COMMENT_SORTS" iconOnly />
			<NcButton
				variant="tertiary"
				:pressed="searching"
				:aria-label="t('deliver', 'Search Comments')"
				:title="t('deliver', 'Search Comments')"
				@click="searching = !searching; filter.query = ''">
				<template #icon>
					<NcIconSvgWrapper :svg="searchIcon" />
				</template>
			</NcButton>
			<slot name="tools" />
			<ShortcutsButton v-if="!isMobile" />
		</div>
		<input
			v-if="searching"
			ref="searchField"
			v-model="filter.query"
			v-focus
			class="deliver-comments__search"
			type="search"
			:placeholder="t('deliver', 'Search Comments')"
			@keydown.esc="searching = false; filter.query = ''">

		<ul v-if="threads.length" ref="list" class="deliver-comments__list">
			<template v-for="group in groups" :key="group.id">
				<li v-if="group.heading" class="deliver-comments__group">
					<button
						v-if="group.foldable"
						type="button"
						class="deliver-comments__fold"
						:aria-expanded="String(!group.folded)"
						@click="toggleGroup(group.id)">
						<NcIconSvgWrapper
							class="deliver-comments__chevron"
							:class="{ 'deliver-comments__chevron--open': !group.folded }"
							:svg="chevronIcon"
							:size="16"
							inline />
						{{ group.heading }}
						<span v-if="group.folded" class="deliver-comments__group-count">{{ group.count }}</span>
					</button>
					<template v-else>
						{{ group.heading }}
					</template>
				</li>
				<CommentItem
					v-for="thread in group.threads"
					:key="thread.id"
					:comment="thread"
					:clock="clock"
					:number="store.numbers.get(thread.id)"
					:selected="store.selected === thread.id"
					@click="store.selected = thread.id"
					@jump="emit('jump', $event)" />
			</template>
		</ul>
		<p v-else class="deliver-comments__empty">
			{{ emptyText }}
		</p>

		<CommentComposer
			ref="composer"
			:clock="clock"
			:anchor="anchor"
			:draft="draft"
			:drawing="drawing"
			:members="members"
			:canDraw="canDraw"
			:range="range"
			@posted="onPosted"
			@left="emit('left')"
			@draw="emit('draw')"
			@range="emit('range')"
			@clearRange="emit('clearRange')" />
	</section>
</template>

<style scoped>
.deliver-comments {
	position: relative;
	display: flex;
	flex-direction: column;
	flex: 1;
	min-height: 0;
}

/* The Comments stay visible, dimmed, under the name form; on a small screen the form scrolls */
.deliver-comments__gate {
	position: absolute;
	inset: 0;
	z-index: 3;
	display: flex;
	align-items: safe center;
	justify-content: center;
	overflow-y: auto;
	padding: calc(3 * var(--default-grid-baseline));
	background: var(--deliver-gate, rgba(20, 20, 22, 0.78));
	backdrop-filter: blur(2px);
}

.deliver-comments__gate .deliver-comments__claim {
	width: 100%;
	max-width: 360px;
	padding: calc(4 * var(--default-grid-baseline));
	border: 1px solid var(--color-border-dark);
	border-radius: var(--border-radius-large);
	background: var(--deliver-card, var(--color-main-background));
	box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
}

.deliver-comments__claim h3 {
	margin: 0;
	font-size: 18px;
}

.deliver-comments__claim label {
	color: var(--color-text-maxcontrast);
}

.deliver-comments__claim input {
	width: 100%;
	margin: 0;
}

.deliver-comments__wishes {
	margin: 0;
	padding: 0;
	border: none;
}

.deliver-comments__wishes legend {
	margin-bottom: 2px;
	color: var(--color-text-maxcontrast);
	font-size: 13px;
}

.deliver-comments__wishes:disabled {
	opacity: 0.55;
}

.deliver-comments__head {
	display: flex;
	align-items: center;
	gap: 2px;
	padding: var(--default-grid-baseline) calc(2 * var(--default-grid-baseline));
}

.deliver-comments__show :deep(.button-vue),
.button-vue.deliver-comments__show {
	font-weight: normal;
}

/* A long filter's name is cut; its title has it whole. On a phone it stays clear of the grabber in the middle of the row */
.deliver-comments__show {
	min-width: 0;
	max-width: 60%;
}

.button-vue.deliver-comments__show--phone {
	max-width: calc(50% - 44px);
}

/* A person's avatar where the menu's other entries have their icon */
.deliver-comments__avatar {
	display: flex;
	flex: none;
	align-items: center;
	justify-content: center;
	width: var(--default-clickable-area);
	height: var(--default-clickable-area);
}

.deliver-comments__count {
	flex: none;
	padding: 0 var(--default-grid-baseline);
	color: var(--color-text-maxcontrast);
	font-size: 13px;
	white-space: nowrap;
}

.deliver-comments__unseen {
	padding: 0 7px;
	border-radius: var(--border-radius-pill);
	background: var(--color-primary-element);
	color: var(--color-primary-element-text);
	font-size: 12px;
	font-weight: bold;
}

.deliver-comments__spacer {
	flex: 1;
}

.deliver-comments__search {
	margin: 0 calc(3 * var(--default-grid-baseline)) calc(2 * var(--default-grid-baseline));
}

.deliver-comments__list {
	flex: 1;
	min-height: 0;
	overflow-y: auto;
	display: flex;
	flex-direction: column;
	gap: calc(3 * var(--default-grid-baseline));
	padding: var(--default-grid-baseline) calc(3 * var(--default-grid-baseline)) calc(3 * var(--default-grid-baseline));
}

/* On a phone, room under the last Comments while a Reply field is open, so the list can bring any of them to its top, above the keyboard (#297) */
@media (pointer: coarse) {
	.deliver-comments__list:has(.deliver-comment__reply-form)::after {
		content: '';
		flex: none;
		height: 100%;
	}
}

/* Over those about the whole Asset, and over the rest after them */
.deliver-comments__group {
	margin-bottom: calc(-2 * var(--default-grid-baseline));
	color: var(--color-text-maxcontrast);
	font-size: 12px;
	font-weight: bold;
}

/* Where both groups are there, a heading folds its group away and back: the whole row, without a button's look */
.deliver-comments__group .deliver-comments__fold {
	display: inline-flex;
	align-items: center;
	gap: 2px;
	min-height: 0;
	margin: 0 0 0 -4px;
	padding: 2px 6px 2px 2px;
	border: none;
	border-radius: var(--border-radius);
	background: none;
	color: inherit;
	font: inherit;
	cursor: pointer;
}

.deliver-comments__fold:hover {
	color: var(--color-main-text);
}

.deliver-comments__fold:focus-visible {
	outline: 2px solid var(--color-primary-element);
}

.deliver-comments__chevron {
	transition: transform 0.15s;
}

.deliver-comments__chevron--open {
	transform: rotate(90deg);
}

.deliver-comments__group-count {
	margin-left: var(--default-grid-baseline);
	font-weight: normal;
}

/* The Comment jumped to */
.deliver-comments__list :deep(.deliver-comment--revealed) {
	border-color: var(--color-primary-element);
}

.deliver-comments__empty {
	flex: 1;
	padding: calc(4 * var(--default-grid-baseline));
	color: var(--color-text-maxcontrast);
	text-align: center;
}

.deliver-comments__claim {
	display: flex;
	flex-direction: column;
	gap: calc(2 * var(--default-grid-baseline));
}
</style>
