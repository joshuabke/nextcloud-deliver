<script setup>
import excerptIcon from '@mdi/svg/svg/arrow-bottom-right.svg?raw'
import backIcon from '@mdi/svg/svg/arrow-left.svg?raw'
import sourceIcon from '@mdi/svg/svg/arrow-top-left.svg?raw'
import dueIcon from '@mdi/svg/svg/calendar-clock.svg?raw'
import previousIcon from '@mdi/svg/svg/chevron-left.svg?raw'
import nextIcon from '@mdi/svg/svg/chevron-right.svg?raw'
import compareIcon from '@mdi/svg/svg/compare.svg?raw'
import unlinkIcon from '@mdi/svg/svg/link-variant-off.svg?raw'
import linkIcon from '@mdi/svg/svg/link-variant-plus.svg?raw'
import printIcon from '@mdi/svg/svg/printer-outline.svg?raw'
import shareIcon from '@mdi/svg/svg/share-variant-outline.svg?raw'
import uploadIcon from '@mdi/svg/svg/tray-arrow-up.svg?raw'
import { showSuccess } from '@nextcloud/dialogs'
import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import { computed, onBeforeUnmount, ref, watch, watchEffect } from 'vue'
import { useRouter } from 'vue-router'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcEmptyContent from '@nextcloud/vue/components/NcEmptyContent'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcLoadingIcon from '@nextcloud/vue/components/NcLoadingIcon'
import NcNoteCard from '@nextcloud/vue/components/NcNoteCard'
import ApprovalControl from '../components/ApprovalControl.vue'
import AssetStepper from '../components/AssetStepper.vue'
import CommentComposer from '../components/CommentComposer.vue'
import CommentPanel from '../components/CommentPanel.vue'
import DeliverDialog from '../components/DeliverDialog.vue'
import DueDate from '../components/DueDate.vue'
import DueDateDialog from '../components/DueDateDialog.vue'
import ExcerptMenu from '../components/ExcerptMenu.vue'
import ExportMenu from '../components/ExportMenu.vue'
import ImageViewer from '../components/ImageViewer.vue'
import NameText from '../components/NameText.vue'
import ReviewLayout from '../components/ReviewLayout.vue'
import ReviewLinks from '../components/ReviewLinks.vue'
import SourceDialog from '../components/SourceDialog.vue'
import UploadsButton from '../components/UploadsButton.vue'
import VersionPicker from '../components/VersionPicker.vue'
import VideoPlayer from '../components/VideoPlayer.vue'
import { errorMessage, getVersion, listMembers, removePoster, removeSource, renameFile, setPoster, setSource, updateAsset } from '../api.js'
import { useHotkeys } from '../composables/hotkeys.js'
import { useLiveUpdates } from '../composables/live.js'
import { useMissingWaveforms } from '../composables/missingWaveform.js'
import { landscape, listOutOfSight, usePanelOpen } from '../composables/panel.js'
import { useReview } from '../composables/review.js'
import { commentOf } from '../lib/commentLink.js'
import { unplaced } from '../lib/excerpts.js'
import { folderOrder, uploadFolder } from '../lib/folders.js'
import { t } from '../lib/l10n.js'
import { acceptFor, isStill } from '../lib/media.js'
import { versionHead } from '../lib/menu.js'
import { waitingOf } from '../lib/uploadStatus.js'
import { useCommentsStore } from '../store/comments.js'
import { useProjectsStore } from '../store/projects.js'
import { ffmpegQueue, useUploadsStore } from '../store/uploads.js'

const props = defineProps({
	id: { type: Number, required: true },
})

const router = useRouter()
const store = useCommentsStore()
const projects = useProjectsStore()
const panelOpen = usePanelOpen()
/** A phone gets the essentials in the bar and the rest in its menu; exporting and restacking stay on larger screens */
const isMobile = useIsMobile()
/** A phone held upright: Compare and Share go into the menu, so the names in the bar keep their room */
const upright = computed(() => isMobile.value && !landscape.value)
useLiveUpdates(store)
const context = ref(null)
const error = ref(null)
const uploads = useUploadsStore()
const fileInput = ref(null)
const layout = ref(null)
/** The phone's date picker for a first Due Date sideways; once set, the date in the bar changes it */
const pickingDue = ref(false)
/** The Review Links of this Version's Asset, in a dialog */
const sharing = ref(false)
/** Who can be mentioned in this Project */
const members = ref([])
/** Picking the Source this Version is an Excerpt of (story 209) */
const pickingSource = ref(false)

const version = computed(() => context.value?.versions.find((each) => each.id === props.id) ?? null)
/** What of the Version waits for the server's ffmpeg, and until when (#328) */
const waiting = computed(() => waitingOf(version.value, ffmpegQueue, version.value && uploads.passFor(version.value.id)))
const projectName = computed(() => context.value?.project.none ? t('deliver', 'No Project') : context.value?.project.name)

/** The Project's Assets in the order the Project view shows them, to step through */
const assets = computed(() => {
	const project = projects.details[context.value?.project.id]
	return project ? folderOrder(project.assets) : []
})
const assetIndex = computed(() => assets.value.findIndex((asset) => asset.id === context.value?.asset.id))
/** The Version to compare with: the one before this, or the newest when this is the first */
const compareWith = computed(() => {
	const stack = context.value?.versions ?? []
	const index = stack.findIndex((each) => each.id === props.id)
	return (stack[index + 1] ?? stack[0])?.id
})
const folderUrl = computed(() => uploadFolder(context.value?.versions ?? []))
const mayShare = computed(() => Boolean(context.value?.access.share && version.value?.url))
const mayUpload = computed(() => Boolean(context.value?.manages && context.value.filesWrite && folderUrl.value))

/**
 * @param {{assetName: string, number: number}} ref - another Asset's Version
 * @return {string} its name, as the menu writes it
 */
const named = (ref) => `${ref.assetName} v${ref.number}`
/** The Version's Source and Excerpts to open, and with Manage to link and unlink (ADR 0026) */
const excerptItems = computed(() => {
	const shown = version.value
	if (!shown || isStill(shown)) {
		return []
	}
	const manages = context.value.manages === true
	const excerpts = shown.excerpts ?? []
	return [
		shown.source && { label: t('deliver', 'Excerpt of {name}', { name: named(shown.source) }), icon: sourceIcon, action: () => router.push(`/versions/${shown.source.versionId}`) },
		...excerpts.map((excerpt) => ({ label: t('deliver', 'Source of {name}', { name: named(excerpt) }), icon: excerptIcon, action: () => router.push(`/versions/${excerpt.versionId}`) })),
		// A Source is no Excerpt itself
		manages && excerpts.length === 0 && { label: shown.source ? t('deliver', 'Change the Source…') : t('deliver', 'Excerpt of another Asset…'), icon: linkIcon, action: () => { pickingSource.value = true } },
		manages && shown.source && { label: t('deliver', 'Remove the Source'), icon: unlinkIcon, action: () => unlink(props.id) },
		...(manages ? excerpts : []).map((excerpt) => ({ label: t('deliver', 'Remove the link to {name}', { name: named(excerpt) }), icon: unlinkIcon, action: () => unlink(excerpt.versionId) })),
	].filter(Boolean)
})
/** The linked Versions whose Comments have no place here, as a file carries no start */
const unplacedLinks = computed(() => unplaced(version.value))

/**
 * Makes this Version an Excerpt of the Version given; its Comments and the Source's then show on each other
 *
 * @param {number} sourceId - the newest Version of the Asset picked
 */
async function link(sourceId) {
	const isOpen = store.still()
	await show(setSource(props.id, sourceId))
	if (isOpen()) {
		await store.reload()
	}
}

/**
 * @param {number} excerptId - this Version, or one of its Excerpts
 */
async function unlink(excerptId) {
	error.value = null
	try {
		const isOpen = store.still()
		await removeSource(excerptId)
		if (isOpen()) {
			await reload()
			await store.reload()
		}
	} catch (e) {
		error.value = errorMessage(e)
	}
}

/** The Comment list out of sight: the player then offers a button to comment */
const collapsed = listOutOfSight(panelOpen, isMobile)
const { player, panel, inline, composing, startComment, closeInline, mode, clock, anchor, pinned, letGo, jump, reply, openComment, posted, drawing, draft, draw, range, markRange, clearRange } = useReview({
	version,
	projectMode: computed(() => context.value?.project.timecodeMode ?? 'smpte'),
	projectFps: computed(() => context.value?.project.fps ?? { num: 25, den: 1 }),
	refresh: reload,
	collapsed,
	openPanel: () => {
		panelOpen.value = true
	},
})

watch(() => props.id, async (id) => {
	error.value = null
	try {
		if (!await store.open(id, load, version.value !== null)) {
			return
		}
		// A Comment's link opens at it once (#394); the address then names the Version alone
		const linked = commentOf(window.location.href)
		if (linked !== null) {
			await openComment(linked)
			router.replace({ query: { ...router.currentRoute.value.query, comment: undefined } })
		}
		listMembers(id).then((list) => {
			if (props.id === id) {
				members.value = list
			}
		}).catch(() => {})
		if (!projects.details[context.value.project.id]) {
			projects.fetch(context.value.project.id).catch(() => {})
		}
	} catch (e) {
		error.value = errorMessage(e)
	}
}, { immediate: true })

onBeforeUnmount(() => store.stop())
// The Comments of the Source or an Excerpt are cut to this Version's ends (ADR 0026)
watch(() => version.value?.durationFrames ?? null, (frames) => {
	store.durationFrames = frames
}, { immediate: true })

/**
 * Shows what the server says about the Version open, unless another one was opened before the answer came
 *
 * @param {Promise<object>} answer - the Version with its Version Stack
 */
async function show(answer) {
	const isOpen = store.still()
	const answered = await answer
	if (isOpen()) {
		context.value = answered
	}
}

/** Loads the Version */
async function load() {
	await show(getVersion(props.id))
}

/**
 * Loads the Version on screen again, after a change to it or new derived media. While another Asset opens, the one before is
 * still there with its Comments: its opening alone brings the new one, so both change together
 */
async function reload() {
	if (store.versionId === props.id) {
		await load()
	}
}

// Linked elsewhere, or a file read again with another start, while the view is open: the Comments came anew with it,
// and the start, the length and the Source shown here are this context's (ADR 0026)
watch(() => store.placing, (now, before) => {
	if (now !== undefined && before !== undefined) {
		reload().catch(() => {})
	}
})

useMissingWaveforms(() => [version.value], reload)

/**
 * @param {string|null} dueDate - the new Due Date, or null
 */
async function saveDue(dueDate) {
	context.value.asset.dueDate = (await updateAsset(context.value.asset.id, { dueDate })).dueDate
	projects.fetch(context.value.project.id).catch(() => {})
}

/**
 * @param {string|null} dueDate - the new Due Date, or null
 */
async function setDue(dueDate) {
	try {
		await saveDue(dueDate)
	} catch (e) {
		error.value = errorMessage(e)
	}
}

/**
 * The Frame the player took becomes the Version's Poster Frame, on its card and its Review Links at once (#391)
 *
 * @param {{frame: number, picture: ?Blob}} taken - the Frame, and its picture where the browser could take one
 */
async function takePoster({ frame, picture }) {
	error.value = null
	if (!picture) {
		error.value = t('deliver', 'This browser could not take a picture of the Frame.')
		return
	}
	try {
		await setPoster(props.id, picture, frame)
		showSuccess(t('deliver', 'The Frame is the Poster Frame now'))
		await reload()
		projects.fetch(context.value.project.id).catch(() => {})
	} catch (e) {
		error.value = errorMessage(e)
	}
}

/** Nextcloud's preview stands for the Version again (#391) */
async function resetPoster() {
	error.value = null
	try {
		await removePoster(props.id)
		showSuccess(t('deliver', 'The Poster Frame is reset'))
		await reload()
		projects.fetch(context.value.project.id).catch(() => {})
	} catch (e) {
		error.value = errorMessage(e)
	}
}

/**
 * Renames the Asset's newest file, which names the Asset, from the head of the menu's sheet
 *
 * @param {string} name - the new name
 */
async function rename(name) {
	await renameFile(context.value.versions[0].fileId, name)
	projects.fetch(context.value.project.id).catch(() => {})
	try {
		await reload()
	} catch (e) {
		// Renamed all the same: the sheet goes rather than keep its field with an error, and the view says why it shows the old name (#343)
		layout.value?.closeMenu()
		error.value = errorMessage(e)
	}
}

/**
 * On a phone, what does not fit into the bar: upright a sheet with the Asset's head, as on its card,
 * where the pencil renames it and the calendar sets its Due Date (#342); sideways icons in the bar
 */
const menu = computed(() => {
	if (!context.value) {
		return null
	}
	const newest = context.value.versions[0]
	return {
		head: {
			...versionHead(newest),
			// filesWrite is the shown Version's file: the pencil only where that is the newest, whose name the Asset has
			rename: context.value.manages && context.value.filesWrite && newest.url && props.id === newest.id ? rename : null,
			due: context.value.manages ? { value: context.value.asset.dueDate, set: saveDue } : null,
		},
		items: [
			upright.value && context.value.versions.length > 1 && { label: t('deliver', 'Compare with another Version'), icon: compareIcon, group: 'review', action: () => router.push(`/compare/${compareWith.value}/${props.id}`) },
			upright.value && mayShare.value && { label: t('deliver', 'Share'), icon: shareIcon, group: 'review', action: () => { sharing.value = true } },
			// Sideways the bar keeps its icons; the Asset's menu has it there
			upright.value && { label: t('deliver', 'Print Review Record'), icon: printIcon, group: 'review', action: () => router.push(`/versions/${props.id}/record`) },
			{ label: t('deliver', 'Previous Asset'), icon: previousIcon, group: 'step', disabled: assetIndex.value <= 0, action: () => step(-1) },
			{ label: t('deliver', 'Next Asset'), icon: nextIcon, disabled: assetIndex.value < 0 || assetIndex.value >= assets.value.length - 1, action: () => step(1) },
			mayUpload.value && { label: t('deliver', 'New Version'), icon: uploadIcon, action: () => fileInput.value.click() },
			// Upright the sheet's head has the calendar
			landscape.value && context.value.manages && !context.value.asset.dueDate && { label: t('deliver', 'Set a Due Date'), icon: dueIcon, action: () => { pickingDue.value = true } },
			// Only upright too: a Source of many Excerpts would push the name and the Comments button out of the bar
			...(upright.value ? excerptItems.value : []).map((item, index) => ({ ...item, group: index === 0 ? 'excerpts' : undefined })),
		].filter(Boolean),
	}
})

/**
 * @param {number} by - -1 for the previous Asset, 1 for the next
 */
function step(by) {
	const asset = assets.value[assetIndex.value + by]
	if (asset) {
		router.push(`/versions/${asset.versions[0].id}`)
	}
}

// [ and ], or Alt+Page Up and Alt+Page Down, as the arrows beside the Asset's name
useHotkeys({
	previousAsset: () => step(-1),
	nextAsset: () => step(1),
})

/**
 * Where a file picked here, or in the Uploads dialog, goes: the next Version,
 * opened once it is there, unless the Member moved on
 */
watchEffect(() => {
	const from = props.id
	uploads.target = mayUpload.value
		? {
				folderUrl: folderUrl.value,
				projectId: context.value.project.id,
				assetId: context.value.asset.id,
				versions: context.value.versions,
				where: context.value.asset.name,
				onDone: (versionId) => {
					if (props.id === from && router.currentRoute.value.path === `/versions/${from}`) {
						router.push(`/versions/${versionId}`)
					}
				},
			}
		: null
})
onBeforeUnmount(() => {
	uploads.target = null
})

/**
 * Uploads the picked file as the next Version, shown by the button in the bar (story 134)
 *
 * @param {Event} event - the file input's change event
 */
function upload(event) {
	const file = event.target.files?.[0]
	event.target.value = ''
	if (file) {
		uploads.add([file], uploads.target)
	}
}
</script>

<template>
	<NcNoteCard v-if="error && !context" type="error" class="deliver-review__error">
		{{ error }}
	</NcNoteCard>
	<NcEmptyContent v-else-if="!context" :name="t('deliver', 'Loading Version…')">
		<template #icon>
			<NcLoadingIcon />
		</template>
	</NcEmptyContent>
	<ReviewLayout
		v-else
		ref="layout"
		v-model:panelOpen="panelOpen"
		:menu="menu"
		class="deliver-review">
		<template #start>
			<NcButton
				variant="tertiary"
				:to="`/projects/${context.project.id}`"
				:aria-label="t('deliver', 'Back to {project}', { project: projectName })"
				:title="t('deliver', 'Back to {project}', { project: projectName })">
				<template #icon>
					<NcIconSvgWrapper :svg="backIcon" />
				</template>
			</NcButton>
			<div class="deliver-review__crumbs">
				<div class="deliver-review__over">
					<RouterLink class="deliver-review__project" :to="`/projects/${context.project.id}`">
						{{ projectName }}
					</RouterLink>
					<DueDate
						v-if="isMobile && context.asset.dueDate"
						class="deliver-review__due"
						:modelValue="context.asset.dueDate"
						:editable="context.manages"
						@update:modelValue="setDue" />
				</div>
				<h2 class="deliver-layout__title deliver-review__title" tabindex="-1">
					<NameText :name="context.asset.name" :title="context.asset.name" />
				</h2>
			</div>
			<DueDate
				v-if="!isMobile"
				class="deliver-review__due"
				:modelValue="context.asset.dueDate"
				:editable="context.manages"
				@update:modelValue="setDue" />
		</template>
		<template #center>
			<AssetStepper :index="assetIndex" :count="assets.length" @step="step" />
		</template>
		<template #end>
			<ApprovalControl />
			<!-- Upright on a phone Compare and Share are in the menu -->
			<NcButton
				v-if="context.versions.length > 1 && !upright"
				variant="tertiary"
				:to="`/compare/${compareWith}/${id}`"
				:aria-label="t('deliver', 'Compare with another Version')"
				:title="t('deliver', 'Compare with another Version')">
				<template #icon>
					<NcIconSvgWrapper :svg="compareIcon" />
				</template>
			</NcButton>
			<VersionPicker :versions="context.versions" :current="id" @select="$router.push(`/versions/${$event}`)" />
			<ExcerptMenu v-if="!isMobile && excerptItems.length" :items="excerptItems" />
			<UploadsButton :canPick="mayUpload" @pick="fileInput.click()" />
			<template v-if="mayUpload">
				<input
					ref="fileInput"
					type="file"
					:accept="acceptFor(version?.mimeType)"
					hidden
					@change="upload">
			</template>
			<!-- Sideways on a phone as an icon -->
			<NcButton
				v-if="mayShare && !upright"
				:variant="isMobile ? 'tertiary' : undefined"
				:aria-label="t('deliver', 'Share')"
				:title="t('deliver', 'Share')"
				@click="sharing = true">
				<template #icon>
					<NcIconSvgWrapper :svg="shareIcon" />
				</template>
				<template v-if="!isMobile">
					<span class="deliver-layout__label">{{ t('deliver', 'Share') }}</span>
				</template>
			</NcButton>
		</template>

		<template #notice>
			<NcNoteCard v-if="error" type="error" class="deliver-layout__notice">
				{{ error }}
			</NcNoteCard>
			<NcNoteCard v-if="version?.state === 'missing'" type="warning" class="deliver-layout__notice">
				{{ t('deliver', 'The file of this Version is gone from the Project folder. Its Comments are kept.') }}
			</NcNoteCard>
			<NcNoteCard v-if="waiting" type="info" class="deliver-layout__notice">
				{{ waiting }}
			</NcNoteCard>
			<NcNoteCard
				v-for="other in unplacedLinks"
				:key="other.versionId"
				type="info"
				class="deliver-layout__notice">
				{{ t('deliver', 'The Comments of {name} have no place here: this file or that one carries no start in the session.', { name: named(other) }) }}
			</NcNoteCard>
		</template>

		<component
			:is="clock.still ? ImageViewer : VideoPlayer"
			v-if="version"
			ref="player"
			v-model:mode="mode"
			v-model:draft="draft"
			v-model:drawing="drawing"
			:version="version"
			:comments="store.timed"
			:clock="clock"
			:canComment="store.canComment === true"
			:commentButton="collapsed"
			:canDownload="version.canDownload === true"
			:canSetPoster="context.manages === true"
			:pending="pinned"
			:composing="composing"
			@comment="startComment"
			@jump="jump"
			@reply="reply"
			@swipe="step"
			@seeked="letGo"
			@closeComposer="closeInline"
			@poster="takePoster"
			@resetPoster="resetPoster">
			<!-- With the list out of sight, a Comment on audio is written at the Waveform (N12): the same field as under the list -->
			<template #composer>
				<CommentComposer
					ref="inline"
					inline
					:clock="clock"
					:anchor="anchor"
					:members="members"
					:range="range"
					@posted="posted"
					@left="letGo"
					@range="markRange"
					@clearRange="clearRange" />
			</template>
		</component>

		<template #panel>
			<CommentPanel
				ref="panel"
				:clock="clock"
				:anchor="anchor"
				:members="members"
				:draft="draft"
				:drawing="drawing"
				:canDraw="!!version && !version.audioOnly"
				:range="range"
				@draw="draw"
				@range="markRange"
				@clearRange="clearRange"
				@jump="jump"
				@posted="posted"
				@left="letGo">
				<template #tools>
					<NcButton
						v-if="!isMobile"
						variant="tertiary"
						:to="`/versions/${id}/record`"
						:aria-label="t('deliver', 'Print Review Record')"
						:title="t('deliver', 'Print Review Record')">
						<template #icon>
							<NcIconSvgWrapper :svg="printIcon" />
						</template>
					</NcButton>
					<ExportMenu
						v-if="context.manages && !isMobile"
						:versionId="id"
						:audioOnly="version?.audioOnly ?? false"
						:wavExport="version?.wavExport ?? false"
						:still="clock.still" />
				</template>
			</CommentPanel>
		</template>
	</ReviewLayout>
	<SourceDialog
		v-if="pickingSource && context"
		:projectId="context.project.id"
		:assetId="context.asset.id"
		:link="link"
		@close="pickingSource = false" />
	<DueDateDialog
		v-if="pickingDue && context"
		:modelValue="context.asset.dueDate"
		@update:modelValue="setDue"
		@close="pickingDue = false" />
	<DeliverDialog
		v-if="sharing && version"
		sheet
		:name="t('deliver', 'Review Links on {name}', { name: context.asset.name })"
		size="normal"
		@closing="sharing = false">
		<ReviewLinks
			:projectId="context.project.id"
			:assetId="context.asset.id"
			:assets="projects.details[context.project.id]?.assets ?? null"
			@changed="projects.fetchLinks(context.project.id)" />
	</DeliverDialog>
</template>

<style scoped>
.deliver-review__crumbs {
	display: flex;
	flex-direction: column;
	min-width: 0;
	line-height: 1.25;
}

/* The Project this Asset belongs to, one click back */
.deliver-review__over {
	display: flex;
	align-items: center;
	gap: var(--default-grid-baseline);
	min-width: 0;
}

.deliver-review__due {
	flex: none;
	font-size: 12px;
}

/* In the bar a slim pill, under the buttons beside it */
.deliver-review__due :deep(.deliver-due__button) {
	gap: 3px;
	padding: 1px 7px;
}

.deliver-review__due :deep(.icon-vue svg) {
	width: 14px;
	height: 14px;
}

.deliver-review__project {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	color: var(--color-text-maxcontrast);
	font-size: 12px;
}

.deliver-review__project:hover {
	text-decoration: underline;
}

.deliver-review__title {
	outline: none;
}

.deliver-review__error {
	margin: calc(var(--default-clickable-area) + 4 * var(--default-grid-baseline)) calc(4 * var(--default-grid-baseline));
}

</style>
