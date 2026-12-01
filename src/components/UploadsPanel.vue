<script setup>
import doneIcon from '@mdi/svg/svg/check-circle-outline.svg?raw'
import expandIcon from '@mdi/svg/svg/chevron-up.svg?raw'
import closeIcon from '@mdi/svg/svg/close.svg?raw'
import uploadIcon from '@mdi/svg/svg/tray-arrow-up.svg?raw'
import { formatFileSize } from '@nextcloud/files'
import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcProgressBar from '@nextcloud/vue/components/NcProgressBar'
import BottomSheet from './BottomSheet.vue'
import DeliverDialog from './DeliverDialog.vue'
import NameText from './NameText.vue'
import UploadRename from './UploadRename.vue'
import { t } from '../lib/l10n.js'
import { processingFailed, processingOf, settled, statusOf } from '../lib/uploadStatus.js'
import { ffmpegQueue, hasFfmpeg, useUploadsStore } from '../store/uploads.js'

const store = useUploadsStore()
const isMobile = useIsMobile()
const picker = ref(null)
const repicker = ref(null)
/** The interrupted upload whose file is being picked again */
let repicking = null
const dragging = ref(false)

/** Where to read what a server without ffmpeg can do about it (story 138) */
const FFMPEG_HELP = 'https://github.com/joshuabke/nextcloud-deliver/blob/main/docs/admin.md#derived-media'

/** Whether any upload is done and processed, for "Hide finished" */
const finished = computed(() => store.items.some((item) => item.status === 'done' && settled(item)))

/** Back to the card, or in the Review view to its button */
function collapse() {
	store.expanded = false
}

/** The fields of the dialog that ask for another name */
const renames = ref([])
// Opened, the dialog goes to the first of them; one that appears later takes the focus from nobody
watch(() => store.expanded, async (expanded) => {
	await nextTick()
	if (expanded) {
		renames.value[0]?.enter()
	}
})

/**
 * @param {File[]} files - picked or dropped in the dialog
 */
function addHere(files) {
	if (store.target) {
		// One file is the next Version, more would stack on it all at once
		store.add(store.target.assetId ? files.slice(0, 1) : files, store.target)
	}
}

/**
 * @param {Event} event - the file input's change event
 */
function picked(event) {
	const files = [...(event.target.files ?? [])]
	event.target.value = ''
	addHere(files)
}

/**
 * @param {DragEvent} event - the drop on the dialog
 */
function dropped(event) {
	dragging.value = false
	addHere([...(event.dataTransfer?.files ?? [])])
}

/**
 * @param {object} item - an interrupted upload
 */
function pickAgain(item) {
	repicking = item
	repicker.value.accept = item.type || ''
	repicker.value.click()
}

/**
 * @param {Event} event - the file input's change event
 */
function repicked(event) {
	const file = event.target.files?.[0]
	event.target.value = ''
	if (file && repicking && !store.resume(repicking, file)) {
		repicking.error = t('deliver', 'That is not the same file: {name} has another size or date.', { name: file.name })
	}
}

/**
 * The browser asks before a reload or a closed tab ends an upload (story 135)
 *
 * @param {BeforeUnloadEvent} event - leaving the page
 */
function warn(event) {
	// Also while this browser makes a Proxy: it is lost with the tab (ADR 0019)
	if (store.active.length > 0 || store.converting) {
		event.preventDefault()
	}
}
onMounted(() => {
	window.addEventListener('beforeunload', warn)
	// The card shows every tab's uploads, and comes back after a reload
	store.start()
})
onBeforeUnmount(() => window.removeEventListener('beforeunload', warn))
</script>

<template>
	<!-- A dialog, on a phone a sheet from below that a stroke down or a tap above it closes (#265) -->
	<component
		:is="isMobile ? BottomSheet : DeliverDialog"
		v-if="store.expanded"
		v-bind="isMobile ? { label: t('deliver', 'Uploads') } : { name: t('deliver', 'Uploads'), size: 'normal' }"
		v-on="isMobile ? { close: collapse } : { closing: collapse }">
		<template v-if="isMobile" #header>
			{{ t('deliver', 'Uploads') }}
		</template>
		<div class="deliver-uploads">
			<div
				v-if="store.target"
				class="deliver-uploads__drop"
				:class="{ 'deliver-uploads__drop--dragging': dragging }"
				@dragover.prevent="dragging = true"
				@dragleave="dragging = false"
				@drop.prevent="dropped">
				<!-- Phones have no dropping, only the button (story 109) -->
				<template v-if="!isMobile">
					<NcIconSvgWrapper :svg="uploadIcon" :size="32" />
					<!-- In the Review view the next Version of the Asset on screen -->
					<span v-if="store.target.assetId">{{ t('deliver', 'Drop a file here to upload it as a new Version of {where}', { where: store.target.where }) }}</span>
					<span v-else>{{ t('deliver', 'Drop files here to upload them into {where}', { where: store.target.where }) }}</span>
				</template>
				<NcButton variant="primary" @click="picker.click()">
					{{ store.target.assetId ? t('deliver', 'Choose a file') : t('deliver', 'Choose files') }}
				</NcButton>
				<input
					ref="picker"
					type="file"
					accept="video/*,audio/*,image/*"
					:multiple="!store.target.assetId"
					hidden
					@change="picked">
			</div>
			<p v-if="store.sending.length" class="deliver-uploads__summary">
				{{ store.summary }}<template v-if="store.totals.speed > 0">
					· {{ t('deliver', '{speed}/s', { speed: formatFileSize(store.totals.speed) }) }}
				</template>
			</p>
			<ul v-if="store.items.length" class="deliver-uploads__list">
				<li
					v-for="item in store.items"
					:key="item.id"
					class="deliver-uploads__item"
					tabindex="-1">
					<div class="deliver-uploads__row">
						<NameText class="deliver-uploads__name" :name="item.renamed ?? item.name" :title="item.renamed ?? item.name" />
						<span class="deliver-uploads__size">{{ formatFileSize(item.size) }}</span>
						<NcButton
							v-if="item.status === 'interrupted'"
							variant="secondary"
							@click="pickAgain(item)">
							{{ t('deliver', 'Pick the file again') }}
						</NcButton>
						<NcButton
							v-if="item.status === 'failed' && item.file"
							variant="secondary"
							@click="store.retry(item)">
							{{ t('deliver', 'Try again') }}
						</NcButton>
						<NcButton
							v-if="processingFailed(item) && item.version.manages"
							variant="secondary"
							@click="store.processAgain(item)">
							{{ t('deliver', 'Process again') }}
						</NcButton>
						<NcButton
							v-if="item.status === 'done' && item.version?.id"
							variant="tertiary"
							:to="`/versions/${item.version.id}`"
							@click="store.expanded = false">
							{{ t('deliver', 'Open') }}
						</NcButton>
						<NcButton
							v-if="!['done', 'finishing'].includes(item.status) && item.phase !== 'finishing'"
							variant="tertiary"
							:aria-label="t('deliver', 'Cancel the upload of {name}', { name: item.renamed ?? item.name })"
							:title="t('deliver', 'Cancel')"
							@click="store.cancel(item)">
							<template #icon>
								<NcIconSvgWrapper :svg="closeIcon" />
							</template>
						</NcButton>
					</div>
					<NcProgressBar
						v-if="['uploading', 'finishing', 'paused', 'elsewhere'].includes(item.status)"
						:value="Math.floor(item.loaded / Math.max(1, item.size) * 100)" />
					<div class="deliver-uploads__row">
						<span
							:id="`deliver-upload-reason-${item.id}`"
							class="deliver-uploads__status"
							:class="{ 'deliver-uploads__status--error': item.status === 'failed' || processingFailed(item) || (item.status === 'interrupted' && item.error) }">
							{{ item.status === 'interrupted' && item.error ? item.error : statusOf(item, ffmpegQueue) }}
						</span>
						<!-- What is made sits at the end of the status line; only what is still going on takes a line of its own -->
						<span
							v-for="line in processingOf(item, ffmpegQueue).filter((each) => each.done)"
							:key="line.kind"
							class="deliver-uploads__made">
							<NcIconSvgWrapper :svg="doneIcon" :size="16" />
							{{ line.label }}
						</span>
					</div>
					<UploadRename v-if="item.taken" ref="renames" :item="item" />
					<ul v-if="processingOf(item, ffmpegQueue).some((line) => !line.done)" class="deliver-uploads__processing">
						<li v-for="line in processingOf(item, ffmpegQueue).filter((each) => !each.done)" :key="line.kind">
							<span>{{ line.label }}</span>
							<span>{{ line.text }}</span>
						</li>
					</ul>
				</li>
			</ul>
			<!-- Facts, not errors: what Deliver takes and what plays here (story 138) -->
			<details class="deliver-uploads__formats" :open="store.items.length === 0">
				<summary>{{ t('deliver', 'Which files Deliver takes') }}</summary>
				<dl>
					<dt>{{ t('deliver', 'Video') }}</dt>
					<dd>
						{{ t('deliver', 'MP4 and MOV with H.264, and WebM with VP8 or VP9, play as they are.') }}
						{{ hasFfmpeg
							? t('deliver', 'Everything else ffmpeg reads, such as ProRes, H.265, MXF or AVI, plays as a Proxy.')
							: t('deliver', 'ProRes, H.265 and AV1 become a Proxy in your browser while they upload, where it decodes them. MXF, AVI, DNxHD and other formats need ffmpeg, which this Nextcloud lacks.') }}
					</dd>
					<dt>{{ t('deliver', 'Audio') }}</dt>
					<dd>
						{{ t('deliver', 'WAV, FLAC, MP3, AAC and Ogg play as they are.') }}
						{{ hasFfmpeg
							? t('deliver', 'Other audio ffmpeg reads plays as a Proxy.')
							: t('deliver', 'Other audio needs ffmpeg.') }}
					</dd>
					<dt>{{ t('deliver', 'Pictures') }}</dt>
					<dd>{{ t('deliver', 'JPEG, PNG, WebP, GIF and AVIF.') }}</dd>
				</dl>
				<p v-if="!hasFfmpeg" class="deliver-uploads__hint">
					<a :href="FFMPEG_HELP" target="_blank" rel="noopener noreferrer">{{ t('deliver', 'What can be done without ffmpeg ↗') }}</a>
				</p>
			</details>
			<!-- What the dialog has at its foot; leaving the sheet is its own gesture -->
			<div v-if="isMobile && (finished || store.inBar && store.closable)" class="deliver-uploads__actions">
				<NcButton v-if="finished" variant="tertiary" @click="store.hideFinished()">
					{{ t('deliver', 'Hide finished') }}
				</NcButton>
				<NcButton v-if="store.inBar && store.closable" variant="secondary" @click="store.close()">
					{{ t('deliver', 'Close') }}
				</NcButton>
			</div>
		</div>
		<template v-if="!isMobile" #actions>
			<NcButton v-if="finished" variant="tertiary" @click="store.hideFinished()">
				{{ t('deliver', 'Hide finished') }}
			</NcButton>
			<!-- Without the card, closing the dialog when everything is over is what the card's ✕ does -->
			<NcButton variant="secondary" @click="store.inBar && store.closable ? store.close() : collapse()">
				{{ store.sending.length ? t('deliver', 'Continue in the background') : t('deliver', 'Close') }}
			</NcButton>
		</template>
	</component>
	<!-- Minimised: a card in the corner, a bar on phones, on every view but the Review view, whose button stands for it (story 134) -->
	<div
		v-else-if="store.items.length && !store.inBar"
		class="deliver-uploads-card"
		:class="{ 'deliver-uploads-card--bar': isMobile }"
		tabindex="-1">
		<span class="hidden-visually" role="status">{{ store.said }}</span>
		<button type="button" class="deliver-uploads-card__open" @click="store.expanded = true">
			<NcIconSvgWrapper :svg="store.sending.length ? uploadIcon : doneIcon" :size="20" />
			<span class="deliver-uploads-card__text">{{ store.summary }}</span>
			<NcIconSvgWrapper :svg="expandIcon" :size="20" />
		</button>
		<NcButton
			v-if="store.closable"
			variant="tertiary"
			:aria-label="t('deliver', 'Close')"
			@click="store.close()">
			<template #icon>
				<NcIconSvgWrapper :svg="closeIcon" />
			</template>
		</NcButton>
		<!-- A refused name is settled right here too, one upload after the other -->
		<div v-if="store.refused" :key="store.refused.id" class="deliver-uploads-card__refused">
			<NameText class="deliver-uploads-card__text" :name="store.refused.renamed ?? store.refused.name" :title="store.refused.renamed ?? store.refused.name" />
			<span :id="`deliver-upload-reason-${store.refused.id}`" class="deliver-uploads__status--error">{{ store.refused.error }}</span>
			<UploadRename :item="store.refused" />
		</div>
		<NcProgressBar v-if="store.sending.length" class="deliver-uploads-card__progress" :value="store.totals.percent" />
	</div>
	<input
		ref="repicker"
		type="file"
		hidden
		@change="repicked">
</template>

<style scoped>
.deliver-uploads {
	display: flex;
	flex-direction: column;
	gap: calc(3 * var(--default-grid-baseline));
	padding-bottom: calc(2 * var(--default-grid-baseline));
}

.deliver-uploads__actions {
	display: flex;
	justify-content: flex-end;
	gap: calc(2 * var(--default-grid-baseline));
}

.deliver-uploads__drop {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
	padding: calc(4 * var(--default-grid-baseline));
	border: 2px dashed var(--color-border-dark);
	border-radius: var(--border-radius-large);
	text-align: center;
}

.deliver-uploads__drop--dragging {
	border-color: var(--color-primary-element);
	background: var(--color-primary-element-light);
}

.deliver-uploads__summary {
	margin: 0;
	font-weight: bold;
}

.deliver-uploads__list {
	display: flex;
	flex-direction: column;
	gap: calc(2 * var(--default-grid-baseline));
}

.deliver-uploads__item {
	display: flex;
	flex-direction: column;
	gap: var(--default-grid-baseline);
	padding-bottom: calc(2 * var(--default-grid-baseline));
	border-bottom: 1px solid var(--color-border);
}

.deliver-uploads__row {
	display: flex;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
	min-width: 0;
}

.deliver-uploads__name {
	flex: 1;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.deliver-uploads__size,
.deliver-uploads__status,
.deliver-uploads__processing,
.deliver-uploads__hint {
	color: var(--color-text-maxcontrast);
}

.deliver-uploads__made {
	display: inline-flex;
	align-items: center;
	gap: var(--default-grid-baseline);
	color: var(--color-text-maxcontrast);
	white-space: nowrap;
}

.deliver-uploads__status + .deliver-uploads__made {
	margin-inline-start: auto;
}

.deliver-uploads__status--error {
	color: var(--color-error-text);
}

.deliver-uploads__processing li {
	display: flex;
	justify-content: space-between;
	gap: calc(2 * var(--default-grid-baseline));
	padding-inline-start: calc(3 * var(--default-grid-baseline));
}

.deliver-uploads__formats summary {
	cursor: pointer;
	font-weight: bold;
}

.deliver-uploads__formats dl {
	display: grid;
	grid-template-columns: max-content minmax(0, 1fr);
	gap: var(--default-grid-baseline) calc(3 * var(--default-grid-baseline));
	margin-top: calc(2 * var(--default-grid-baseline));
}

.deliver-uploads__formats dt {
	font-weight: bold;
}

.deliver-uploads__formats dd {
	margin: 0;
	color: var(--color-text-maxcontrast);
}

.deliver-uploads__hint {
	margin: calc(2 * var(--default-grid-baseline)) 0 0;
}

.deliver-uploads__hint a {
	text-decoration: underline;
}

.deliver-uploads-card {
	position: fixed;
	inset-block-end: calc(4 * var(--default-grid-baseline));
	inset-inline-end: calc(4 * var(--default-grid-baseline));
	z-index: 1500;
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	width: 320px;
	padding: var(--default-grid-baseline);
	border-radius: var(--border-radius-large);
	background: var(--color-main-background);
	box-shadow: 0 0 12px var(--color-box-shadow);
}

/* Off the body, it lacks the border-box Nextcloud gives everything in the content area */
.deliver-uploads-card,
.deliver-uploads-card :deep(*) {
	box-sizing: border-box;
}

.deliver-uploads-card--bar {
	inset-inline: 0;
	inset-block-end: 0;
	width: auto;
	border-radius: 0;
}

.deliver-uploads-card__open {
	display: flex;
	flex: 1;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
	min-width: 0;
	min-height: var(--default-clickable-area);
	margin: 0;
	padding: 0 calc(2 * var(--default-grid-baseline));
	border: none;
	background: none;
	text-align: start;
}

/* Nextcloud makes an icon span in a plain button inline-block, which puts the svg at the top */
.deliver-uploads-card__open > .icon-vue {
	display: flex;
}

.deliver-uploads-card__text {
	flex: 1;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.deliver-uploads-card__refused {
	display: flex;
	flex: 1 0 100%;
	flex-direction: column;
	gap: var(--default-grid-baseline);
	min-width: 0;
	padding: var(--default-grid-baseline) calc(2 * var(--default-grid-baseline)) calc(2 * var(--default-grid-baseline));
}

.deliver-uploads-card__progress {
	flex-basis: 100%;
	margin: 0 calc(2 * var(--default-grid-baseline)) var(--default-grid-baseline);
}
</style>
