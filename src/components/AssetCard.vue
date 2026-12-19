<script setup>
import changesIcon from '@mdi/svg/svg/alert-circle-outline.svg?raw'
import approvedIcon from '@mdi/svg/svg/check-decagram.svg?raw'
import commentIcon from '@mdi/svg/svg/comment-outline.svg?raw'
import moreIcon from '@mdi/svg/svg/dots-horizontal.svg?raw'
import assetIcon from '@mdi/svg/svg/filmstrip.svg?raw'
import offLinksIcon from '@mdi/svg/svg/link-variant-off.svg?raw'
import audioIcon from '@mdi/svg/svg/waveform.svg?raw'
import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcDateTime from '@nextcloud/vue/components/NcDateTime'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import DueDate from './DueDate.vue'
import MediaStill from './MediaStill.vue'
import NameText from './NameText.vue'
import { useLongPress } from '../composables/longpress.js'
import { n, t } from '../lib/l10n.js'
import { decisionOf } from '../lib/listView.js'
import { isStill } from '../lib/media.js'
import { runtime } from '../lib/timecode.js'
import { proxyLine, waitFor } from '../lib/uploadStatus.js'
import { ffmpegQueue, useUploadsStore } from '../store/uploads.js'

const props = defineProps({
	/** An Asset with its Version Stack, newest first */
	asset: { type: Object, required: true },
	/** The Assets its filename could join (story 14) */
	candidates: { type: Array, default: () => [] },
	/** Whether the Stack may be managed here */
	manages: { type: Boolean, default: false },
	/** Whether its checkbox is ticked (story 141) */
	selected: { type: Boolean, default: false },
	/** Whether any card is ticked, so every checkbox shows */
	selecting: { type: Boolean, default: false },
	/** Whether it may not join the ticked ones: Missing Assets go only with Missing ones (story 141) */
	locked: { type: Boolean, default: false },
	/** Whether my Review Links leave it out: Files does not let me share its file (ADR 0010) */
	offLinks: { type: Boolean, default: false },
	/** One compact row instead of a card; the same actions, the facts beside the name */
	list: { type: Boolean, default: false },
	/** How the card's still fits its frame in grid mode: 'contain' or 'cover' */
	fit: { type: String, default: 'contain' },
	/** How many lines the name takes on a card in grid mode (1 or 2) */
	titleLines: { type: Number, default: 2 },
	/** Whether to hide the line(s) under the name on a card in grid mode */
	hideInfo: { type: Boolean, default: false },
})

const emit = defineEmits(['stack', 'menu', 'versions', 'select', 'pick'])

/** The menu opens from a button on every screen, by a right click, and by a long press on a phone (stories 109 and 129) */
const isMobile = useIsMobile()
const { press, fromButton } = useLongPress((where) => emit('menu', where))

const newest = computed(() => props.asset.versions[0])

const router = useRouter()
const review = computed(() => `/versions/${newest.value.id}`)

/**
 * A click ticks the card, as in a file manager, and a double click opens it
 * (story 141). Enter on the keyboard, a tap on a phone and a card that cannot
 * be ticked open it at once; with Ctrl or Shift such a card opens elsewhere,
 * as any link.
 *
 * @param {MouseEvent} event - the click
 */
function onClick(event) {
	const add = event.ctrlKey || event.metaKey
	if (!props.manages || isMobile.value || event.detail === 0) {
		if (!add && !event.shiftKey) {
			event.preventDefault()
			router.push(review.value)
		}
		return
	}
	event.preventDefault()
	emit('pick', { range: event.shiftKey, add })
}
/** A Version stacked by its name waits here until a Member keeps or undoes it (story 13) */
const autoStacked = computed(() => props.manages && props.asset.versions.some((version) => version.autoStacked))
/** Comments by others on any Version of the Stack that I have not had on screen */
const unseen = computed(() => props.asset.versions.reduce((sum, version) => sum + version.unseen, 0))
const audio = computed(() => newest.value.mimeType?.startsWith('audio/'))
/** Requested changes outweigh approvals: the newest Version is not through while anyone wants changes (story 88) */
const decision = computed(() => {
	const found = decisionOf(newest.value.approvals)
	return found && { ...found, icon: found.kind === 'changes' ? changesIcon : approvedIcon }
})
/** Bottom right of the still, unless a status takes the place (story 130) */
const length = computed(() => isStill(newest.value) ? null : runtime(newest.value.durationFrames, newest.value.fps))
const uploads = useUploadsStore()
const status = computed(() => {
	if (newest.value.state === 'missing') {
		return { text: t('deliver', 'Missing'), kind: 'warning' }
	}
	// What this browser makes of it, from the card or its upload, also beside ffmpeg rather than the queue's wait (ADR 0019, 0023)
	const making = uploads.passFor(newest.value.id)
	const line = proxyLine(making)
	if (line) {
		return { text: line, kind: 'info' }
	}
	if (newest.value.processingFailed) {
		return { text: t('deliver', 'Processing failed'), kind: 'warning' }
	}
	// Only queued: when the server's ffmpeg gets to it, in full on hover (#328)
	const wait = newest.value.processing && !newest.value.processing.running && waitFor(ffmpegQueue)
	if (wait) {
		return { text: t('deliver', 'Waiting for ffmpeg'), title: wait, kind: 'info' }
	}
	if (newest.value.processing) {
		return {
			text: newest.value.processing.progress === null
				? t('deliver', 'Processing')
				: t('deliver', 'Processing, {percent} %', { percent: newest.value.processing.progress }),
			kind: 'info',
		}
	}
	return null
})
</script>

<template>
	<li
		class="deliver-card deliver-card__menu-host"
		:class="{ 'deliver-card--row': list, 'deliver-card--selecting': manages && (selecting || isMobile), 'deliver-card--selected': selected }"
		v-on="press">
		<a
			class="deliver-card__link"
			:href="router.resolve(review).href"
			@click="onClick"
			@dblclick="router.push(review)">
			<div class="deliver-card__still">
				<NcIconSvgWrapper :svg="audio ? audioIcon : assetIcon" :size="40" />
				<MediaStill
					v-if="!audio && newest.state === 'ready'"
					:fileId="newest.fileId"
					:scrubUrl="newest.scrubUrl"
					:posterUrl="newest.posterUrl"
					:fit="list ? 'contain' : fit" />
				<span v-if="!list" class="deliver-card__version">{{ t('deliver', 'V{number}', { number: newest.number }) }}</span>
				<span
					v-if="unseen && !list"
					class="deliver-card__comments deliver-card__comments--unseen"
					:title="n('deliver', '%n Unseen Comment', '%n Unseen Comments', unseen)">
					<NcIconSvgWrapper :svg="commentIcon" :size="14" inline />
					{{ unseen }}
				</span>
				<span v-else-if="newest.comments && !list" class="deliver-card__comments">
					<NcIconSvgWrapper :svg="commentIcon" :size="14" inline />
					{{ newest.comments }}
				</span>
				<span
					v-if="decision && !list"
					class="deliver-card__decision"
					:class="`deliver-card__decision--${decision.kind}`"
					:title="decision.text">
					<NcIconSvgWrapper :svg="decision.icon" :size="14" inline />
				</span>
				<template v-if="!list">
					<span
						v-if="status"
						class="deliver-card__status"
						:class="`deliver-card__status--${status.kind}`"
						:title="status.title">{{ status.text }}</span>
					<span v-else-if="length" class="deliver-card__status">{{ length }}</span>
				</template>
			</div>
			<NameText
				class="deliver-card__name"
				:name="asset.name"
				:lines="list ? 2 : titleLines"
				:title="newest.name" />
			<!-- What the badges on the still say, in the row's own line -->
			<div v-if="list" class="deliver-card__facts">
				<span class="deliver-card__fact deliver-card__fact--bold">{{ t('deliver', 'V{number}', { number: newest.number }) }}</span>
				<span
					v-if="status"
					class="deliver-card__fact"
					:class="`deliver-card__fact--${status.kind}`"
					:title="status.title">{{ status.text }}</span>
				<span v-else-if="length" class="deliver-card__fact">{{ length }}</span>
				<span
					v-if="decision"
					class="deliver-card__fact"
					:class="`deliver-card__fact--${decision.kind}`"
					:title="decision.text">
					<NcIconSvgWrapper :svg="decision.icon" :size="14" inline />
				</span>
				<span
					v-if="unseen || newest.comments"
					class="deliver-card__fact"
					:class="{ 'deliver-card__fact--unseen': unseen }"
					:title="unseen ? n('deliver', '%n Unseen Comment', '%n Unseen Comments', unseen) : undefined">
					<NcIconSvgWrapper :svg="commentIcon" :size="14" inline />
					{{ unseen || newest.comments }}
				</span>
				<DueDate v-if="asset.dueDate" :modelValue="asset.dueDate" />
			</div>
			<div v-if="!list && !hideInfo" class="deliver-card__meta">
				<template v-if="newest.deliveredBy">{{ newest.deliveredBy.name }} · </template><NcDateTime :timestamp="newest.createdAt * 1000" />
			</div>
			<DueDate v-if="asset.dueDate && !list && !hideInfo" class="deliver-card__due" :modelValue="asset.dueDate" />
		</a>
		<!-- Outside the link, so ticking it does not open the Asset -->
		<input
			v-if="manages"
			class="deliver-card__select"
			type="checkbox"
			:checked="selected"
			:disabled="locked"
			:title="!locked ? undefined : t('deliver', 'Missing Assets are selected only together with other Missing ones')"
			:aria-label="t('deliver', 'Select {name}', { name: asset.name })"
			@click="emit('select', $event.shiftKey)">
		<NcButton
			class="deliver-card__more"
			variant="tertiary"
			:aria-label="t('deliver', 'Actions for {name}', { name: asset.name })"
			@click="fromButton">
			<template #icon>
				<NcIconSvgWrapper :svg="moreIcon" />
			</template>
		</NcButton>
		<div v-if="offLinks" class="deliver-card__suggestion" :title="t('deliver', 'Files does not let you share this file')">
			<NcIconSvgWrapper :svg="offLinksIcon" :size="16" inline />
			<span>{{ t('deliver', 'Not on your Review Links') }}</span>
		</div>
		<div v-if="autoStacked" class="deliver-card__suggestion">
			<span>{{ t('deliver', 'Stacked automatically, going by its name') }}</span>
			<NcButton variant="secondary" @click="emit('versions', asset)">
				{{ t('deliver', 'Manage Versions') }}
			</NcButton>
		</div>
		<div v-if="candidates.length" class="deliver-card__suggestion">
			<span>{{ t('deliver', 'Stack as a Version of:') }}</span>
			<NcButton
				v-for="candidate in candidates"
				:key="candidate.id"
				variant="secondary"
				:title="candidate.versions[0].name"
				@click="emit('stack', asset, candidate)">
				{{ candidate.name }}
			</NcButton>
		</div>
	</li>
</template>

<style scoped src="./card.css"></style>

<style scoped>
.deliver-card {
	position: relative;
	display: flex;
	flex-direction: column;
	gap: calc(2 * var(--default-grid-baseline));
	min-width: 0;
}

.deliver-card__version,
.deliver-card__comments,
.deliver-card__status {
	position: absolute;
	display: flex;
	align-items: center;
	gap: 3px;
	padding: 1px 6px;
	border-radius: var(--border-radius);
	background: rgba(0, 0, 0, 0.7);
	color: #fff;
	font-size: 12px;
	font-weight: bold;
}

.deliver-card__decision {
	position: absolute;
	top: 6px;
	inset-inline-end: 6px;
	display: flex;
	padding: 3px;
	border-radius: 50%;
	color: #fff;
}

.deliver-card__decision--approved {
	background: #2e7d32;
}

.deliver-card__decision--changes {
	background: #c77800;
}

.deliver-card__comments--unseen {
	background: var(--color-primary-element);
	color: var(--color-primary-element-text);
}

.deliver-card__version {
	top: 6px;
	inset-inline-start: 6px;
}

.deliver-card__comments {
	bottom: 6px;
	inset-inline-start: 6px;
}

.deliver-card__status {
	bottom: 6px;
	inset-inline-end: 6px;
}

.deliver-card__status--warning {
	background: var(--color-warning);
	color: var(--color-warning-text);
}

.deliver-card__meta {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.deliver-card__suggestion {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: var(--default-grid-baseline);
	padding: 0 calc(2 * var(--default-grid-baseline));
	color: var(--color-text-maxcontrast);
	font-size: 13px;
}

/* Top left over the still; shown on hover, on every card once one is ticked, and always on a phone, which has no hover */
.deliver-card__select {
	position: absolute;
	top: 14px;
	inset-inline-start: 14px;
	width: 20px;
	height: 20px;
	min-height: 0;
	margin: 0;
	cursor: pointer;
	accent-color: var(--color-primary-element);
	opacity: 0;
}

.deliver-card__select:disabled {
	cursor: not-allowed;
}

.deliver-card:hover .deliver-card__select,
.deliver-card__select:focus-visible,
.deliver-card--selecting .deliver-card__select {
	opacity: 1;
}

/* The Version moves aside for the checkbox while it shows */
.deliver-card:has(.deliver-card__select):hover .deliver-card__version,
.deliver-card--selecting .deliver-card__version {
	inset-inline-start: 38px;
}

.deliver-card__link {
	/* A double click opens the card rather than marking its name */
	user-select: none;
}

.deliver-card--selected {
	outline: 2px solid var(--color-primary-element);
	border-radius: var(--border-radius-large);
}

.deliver-card__fact {
	display: inline-flex;
	align-items: center;
	gap: 3px;
	color: var(--color-text-maxcontrast);
	font-size: 13px;
	white-space: nowrap;
}

.deliver-card__fact--bold {
	color: var(--color-main-text);
	font-weight: bold;
}

.deliver-card__fact--unseen {
	color: var(--color-primary-element);
	font-weight: bold;
}

.deliver-card__fact--warning {
	color: var(--color-warning-text);
	font-weight: bold;
}

.deliver-card__fact--approved {
	color: #2e7d32;
}

.deliver-card__fact--changes {
	color: #c77800;
}

/* The checkbox gets a column of its own left of the still instead of lying over it */
.deliver-card--row .deliver-card__select {
	top: 50%;
	transform: translateY(-50%);
}

.deliver-card--row:has(.deliver-card__select) .deliver-card__link {
	padding-inline-start: 40px;
}
</style>
