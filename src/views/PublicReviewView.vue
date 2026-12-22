<script setup>
import backIcon from '@mdi/svg/svg/arrow-left.svg?raw'
import previousIcon from '@mdi/svg/svg/chevron-left.svg?raw'
import nextIcon from '@mdi/svg/svg/chevron-right.svg?raw'
import downloadIcon from '@mdi/svg/svg/download.svg?raw'
import { showSuccess } from '@nextcloud/dialogs'
import { getCanonicalLocale } from '@nextcloud/l10n'
import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcEmptyContent from '@nextcloud/vue/components/NcEmptyContent'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcLoadingIcon from '@nextcloud/vue/components/NcLoadingIcon'
import NcNoteCard from '@nextcloud/vue/components/NcNoteCard'
import ApprovalControl from '../components/ApprovalControl.vue'
import AssetStepper from '../components/AssetStepper.vue'
import CommentComposer from '../components/CommentComposer.vue'
import CommentPanel from '../components/CommentPanel.vue'
import DueDate from '../components/DueDate.vue'
import ImageViewer from '../components/ImageViewer.vue'
import LinkLanding from '../components/LinkLanding.vue'
import NameText from '../components/NameText.vue'
import ReviewerMenu from '../components/ReviewerMenu.vue'
import ReviewLayout from '../components/ReviewLayout.vue'
import ShortcutsDialog from '../components/ShortcutsDialog.vue'
import VersionPicker from '../components/VersionPicker.vue'
import VideoPlayer from '../components/VideoPlayer.vue'
import { claimReviewer, errorMessage, getPublicContext, listPublicAssets } from '../api.js'
import { useHotkeys } from '../composables/hotkeys.js'
import { listOutOfSight, usePanelOpen } from '../composables/panel.js'
import { useReview } from '../composables/review.js'
import { commentOf, withoutComment } from '../lib/commentLink.js'
import { conflictMessage } from '../lib/conflict.js'
import { folderOrder } from '../lib/folders.js'
import { t } from '../lib/l10n.js'
import { addressOf } from '../lib/language.js'
import { openings } from '../lib/openings.js'
import { useCommentsStore } from '../store/comments.js'

const props = defineProps({
	/** The Version the link opened on; none opens the grid of its Assets */
	versionId: { type: Number, default: null },
	/** The link's title and description for that grid, the Reviewer this browser knows, the ZIP of all and, for a Member's preview, the way into the app */
	link: { type: Object, default: () => ({ title: '', description: null, reviewer: null, downloadAll: null, memberUrl: null }) },
	/** How the Project's Review Links look: accent colour, light or dark, background, logo (story 199) */
	branding: { type: Object, default: () => ({ accent: null, theme: 'dark', background: [], tint: 0, grain: 0, logo: null }) },
})

const store = useCommentsStore()
const panelOpen = usePanelOpen()
const isMobile = useIsMobile()
const context = ref(null)
/** An answer about a Version opened before the one open now is dropped */
const opening = openings()
const error = ref(null)
const personalLink = ref(null)
/** The Reviewer with name, address and mail wishes; the Comment answers only carry who they are */
const reviewer = ref(props.link.reviewer)
const reviewerName = computed(() => reviewer.value?.name ?? '')
const current = ref(props.versionId)
/** The newest Version of every Asset the link shows, to step through; null while loading */
const newest = ref(null)
/** The folder the landing page shows, kept while an Asset is open */
const landingFolder = ref('')
const landingSort = ref('name')

/** Who watches, and when: the Reviewer's name once they gave one (story 94) */
const watermarkText = computed(() => [
	store.me?.type === 'reviewer' ? reviewerName.value : t('deliver', 'Guest'),
	new Date().toLocaleDateString(getCanonicalLocale()),
].join(' · '))
const version = computed(() => context.value?.versions.find((each) => each.id === current.value) ?? null)
const assetIndex = computed(() => (newest.value ?? []).findIndex((each) => each.assetId === context.value?.asset?.id))
const assetCount = computed(() => newest.value?.length ?? 0)
/** On a phone, what does not fit into the bar: upright in a sheet, sideways as icons in the bar */
const menu = computed(() => ({
	title: context.value?.asset?.name ?? null,
	items: [
		assetCount.value > 1 && { label: t('deliver', 'Previous Asset'), icon: previousIcon, disabled: assetIndex.value <= 0, action: () => step(-1) },
		assetCount.value > 1 && { label: t('deliver', 'Next Asset'), icon: nextIcon, disabled: assetIndex.value < 0 || assetIndex.value >= assetCount.value - 1, action: () => step(1) },
		version.value?.downloadUrl && { label: t('deliver', 'Download the original'), icon: downloadIcon, href: version.value.downloadUrl, download: version.value.name },
	].filter(Boolean),
}))

/** The Comment list out of sight: the player then offers a button to comment */
const collapsed = listOutOfSight(panelOpen, isMobile)
const { player, panel, inline, composing, startComment, closeInline, mode, clock, anchor, pinned, letGo, jump, reply, openComment, posted, drawing, draft, draw, range, markRange, clearRange } = useReview({
	version,
	projectMode: computed(() => context.value?.project.timecodeMode ?? 'smpte'),
	projectFps: computed(() => context.value?.project.fps ?? { num: 25, den: 1 }),
	refresh: () => reload(true),
	collapsed,
	openPanel: () => {
		panelOpen.value = true
	},
})

watch(current, async (versionId) => {
	// The address names what is open, so a reload or another language keeps it
	window.history.replaceState(window.history.state, '', addressOf(window.location.href, versionId))
	const isOpen = opening.begin()
	if (versionId === null) {
		store.stop()
		context.value = null
		return
	}
	error.value = null
	try {
		await reload()
		if (!isOpen()) {
			return
		}
		await store.open(versionId)
		if (!isOpen()) {
			return
		}
		// A Comment's link opens at it once (#394); the address then names the Version alone
		const linked = commentOf(window.location.href)
		if (linked !== null) {
			await openComment(linked)
			window.history.replaceState(window.history.state, '', withoutComment(window.location.href))
		}
	} catch (e) {
		if (isOpen()) {
			error.value = errorMessage(e)
		}
	}
}, { immediate: true })

listPublicAssets().then((entries) => {
	// Stepping through Assets follows the landing page: folders first, at every level
	newest.value = folderOrder(entries)
}).catch(() => {
	newest.value = []
})

/** Back to the landing page, in the folder of the Asset last open, which stepping may have changed */
function backToLanding() {
	landingFolder.value = newest.value?.[assetIndex.value]?.path ?? landingFolder.value
	current.value = null
}

onBeforeUnmount(() => store.stop())

// The Comments carry the name the Reviewer just gave themselves
watch(reviewerName, (now, before) => {
	if (before && now !== before && current.value !== null) {
		store.reload()
	}
})

/**
 * Loads what the link shows of this Version, unless another one was opened before the answer came.
 *
 * @param {boolean} again - it is open already and asks for derived media made since, which is no new view in the link's activity
 */
async function reload(again = false) {
	const versionId = current.value
	const isOpen = opening.still()
	const answered = await getPublicContext(again ? { versionId, again } : { versionId })
	if (!isOpen()) {
		return
	}
	context.value = answered
	// A Member's preview of a Version names no Reviewer, even where they review another Version as one
	reviewer.value = context.value.me?.type === 'reviewer' ? context.value.me : null
}

/**
 * @param {number} by - -1 for the previous Asset, 1 for the next
 */
function step(by) {
	const next = newest.value?.[assetIndex.value + by]
	if (next) {
		current.value = next.newestId
	}
}

// [ and ], or Alt+Page Up and Alt+Page Down, as the arrows beside the Asset's name
useHotkeys({
	previousAsset: () => current.value !== null && step(-1),
	nextAsset: () => current.value !== null && step(1),
})

/**
 * The Reviewer names themselves once. This browser remembers them from now
 * on, and the Personal Link does the same anywhere else (story 54).
 *
 * @param {{name: string, email: string}} identity - what they typed
 */
async function claim({ name, email, mail }) {
	error.value = null
	try {
		const claimed = await claimReviewer(name, email || null, mail)
		// An existing Reviewer is back only through the Personal Link in their mailbox
		if (claimed.returning) {
			showSuccess(t('deliver', 'Your Personal Link is on its way to {email}', { email: claimed.email }))
			return
		}
		// A mailed link needs no notice to bookmark it, only word of where it went
		personalLink.value = claimed.mailed ? null : claimed.link
		if (claimed.mailed) {
			showSuccess(t('deliver', 'Your Personal Link is on its way to {email}', { email: claimed.email }))
		}
		reviewer.value = claimed
		await store.reload()
	} catch (e) {
		// What is taken, the name or the address, in the page's language
		error.value = conflictMessage(e, { name, email }) ?? errorMessage(e)
	}
}
</script>

<template>
	<div class="deliver-public">
		<NcNoteCard v-if="error && !context" type="error">
			{{ error }}
		</NcNoteCard>
		<NcEmptyContent
			v-else-if="current === null && newest?.length === 0"
			:name="t('deliver', 'Nothing to review here')"
			:description="t('deliver', 'This link shows no file that is enabled for review.')" />
		<LinkLanding
			v-else-if="current === null && newest"
			v-model:folder="landingFolder"
			v-model:sort="landingSort"
			:link="link"
			:assets="newest"
			:logo="branding.logo"
			:light="branding.theme === 'light'"
			@open="current = $event">
			<template #me>
				<ReviewerMenu v-if="!link.memberUrl" v-model:reviewer="reviewer" />
			</template>
		</LinkLanding>
		<NcEmptyContent v-else-if="!context" :name="t('deliver', 'Loading…')">
			<template #icon>
				<NcLoadingIcon />
			</template>
		</NcEmptyContent>
		<ReviewLayout
			v-else
			v-model:panelOpen="panelOpen"
			:menu="menu"
			:light="branding.theme === 'light'">
			<template #start>
				<img
					v-if="branding.logo && !isMobile"
					class="deliver-public__logo"
					:src="branding.logo"
					alt="">
				<NcButton
					v-if="assetCount > 1"
					variant="tertiary"
					:aria-label="t('deliver', 'All Assets')"
					:title="t('deliver', 'All Assets')"
					@click="backToLanding">
					<template #icon>
						<NcIconSvgWrapper :svg="backIcon" />
					</template>
				</NcButton>
				<ReviewerMenu v-if="context.me?.type !== 'member'" v-model:reviewer="reviewer" />
				<div class="deliver-public__crumbs">
					<h2 class="deliver-layout__title">
						<NameText :name="context.asset?.name ?? ''" :title="context.asset?.name" />
					</h2>
					<DueDate v-if="isMobile" class="deliver-public__due" :modelValue="context.asset?.dueDate ?? null" />
				</div>
				<DueDate v-if="!isMobile" :modelValue="context.asset?.dueDate ?? null" />
			</template>
			<template #center>
				<AssetStepper :index="assetIndex" :count="assetCount" @step="step" />
			</template>
			<template #end>
				<ApprovalControl />
				<VersionPicker :versions="context.versions" :current="current" @select="current = $event" />
				<NcButton
					v-if="version?.downloadUrl && !isMobile"
					:href="version.downloadUrl"
					variant="tertiary"
					:aria-label="t('deliver', 'Download the original')"
					:title="t('deliver', 'Download the original')"
					download>
					<template #icon>
						<NcIconSvgWrapper :svg="downloadIcon" />
					</template>
					<span class="deliver-layout__label">{{ t('deliver', 'Download') }}</span>
				</NcButton>
			</template>

			<template #notice>
				<NcNoteCard v-if="context.me?.type === 'member'" type="info" class="deliver-layout__notice">
					{{ t('deliver', 'A preview of what Reviewers see. You comment and approve in Deliver.') }}
					<a :href="context.me.url" class="deliver-public__open">{{ t('deliver', 'Open in Deliver') }}</a>
				</NcNoteCard>
				<NcNoteCard v-if="error" type="error" class="deliver-layout__notice">
					{{ error }}
				</NcNoteCard>
				<NcNoteCard v-if="personalLink" type="success" class="deliver-layout__notice">
					{{ t('deliver', 'Bookmark your Personal Link. It makes you "{name}" again on any device:', { name: reviewerName }) }}
					<code>{{ personalLink }}</code>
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
				:canComment="store.canComment === true && store.me?.type !== 'unnamed'"
				:commentButton="collapsed"
				:canDownload="Boolean(version.downloadUrl)"
				:pending="pinned"
				:watermark="context.flags.watermark ? watermarkText : null"
				:composing="composing"
				@comment="startComment"
				@jump="jump"
				@reply="reply"
				@swipe="step"
				@seeked="letGo"
				@closeComposer="closeInline">
				<!-- With the list out of sight, a Comment on audio is written at the Waveform (N12): the same field as under the list -->
				<template #composer>
					<CommentComposer
						ref="inline"
						inline
						:clock="clock"
						:anchor="anchor"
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
					:draft="draft"
					:drawing="drawing"
					:canDraw="!!version && !version.audioOnly"
					:range="range"
					@draw="draw"
					@range="markRange"
					@clearRange="clearRange"
					@claim="claim"
					@jump="jump"
					@posted="posted"
					@left="letGo" />
			</template>
		</ReviewLayout>
		<ShortcutsDialog :view="current === null ? 'landing' : 'review'" />
	</div>
</template>

<style scoped>

/* As high as the buttons beside it, never wider than a short name */
.deliver-public__logo {
	flex: none;
	max-width: 160px;
	max-height: 32px;
	object-fit: contain;
}

.deliver-public__crumbs {
	display: flex;
	flex-direction: column;
	align-items: flex-start;
	min-width: 0;
	padding-inline-start: var(--default-grid-baseline);
	line-height: 1.25;
}

/* Not wider than the room left: the long name ends in an ellipsis instead of running under the buttons */
.deliver-public__crumbs .deliver-layout__title {
	max-width: 100%;
}

/* Small enough under the name that the bar keeps its slim row sideways */
.deliver-public__due {
	font-size: 12px;
}

.deliver-public__open {
	margin-inline-start: var(--default-grid-baseline);
	font-weight: bold;
	text-decoration: underline;
}

.deliver-layout__notice code {
	display: block;
	user-select: all;
	overflow-wrap: anywhere;
}
</style>
