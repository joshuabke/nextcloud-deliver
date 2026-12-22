<script setup>
import changesIcon from '@mdi/svg/svg/alert-circle-outline.svg?raw'
import approvedIcon from '@mdi/svg/svg/check-decagram.svg?raw'
import chevronDownIcon from '@mdi/svg/svg/chevron-down.svg?raw'
import chevronRightIcon from '@mdi/svg/svg/chevron-right.svg?raw'
import commentIcon from '@mdi/svg/svg/comment-outline.svg?raw'
import downloadIcon from '@mdi/svg/svg/download.svg?raw'
import folderIcon from '@mdi/svg/svg/folder-outline.svg?raw'
import audioIcon from '@mdi/svg/svg/music-note-outline.svg?raw'
import videoIcon from '@mdi/svg/svg/play-box-outline.svg?raw'
import { loadState } from '@nextcloud/initial-state'
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import DueDate from './DueDate.vue'
import LayoutSwitch from './LayoutSwitch.vue'
import MediaStill from './MediaStill.vue'
import NameText from './NameText.vue'
import SortMenu from './SortMenu.vue'
import { useGridOptions, useLayout } from '../composables/layout.js'
import { LINK_SORTS, SORT_OPTIONS, sortAssets } from '../lib/filters.js'
import { folderLevel, inFolder, zipped } from '../lib/folders.js'
import { n, t } from '../lib/l10n.js'
import { decisionOf, gridStyle, mediaFit } from '../lib/listView.js'
import { isStill } from '../lib/media.js'
import { runtime } from '../lib/timecode.js'

// A link with several Assets opens on its folders and Assets, folders first, under its description (stories 123, 125)
/** The folder shown, relative to the Project folder; '' for its top. The page above keeps it while an Asset is open */
const folder = defineModel('folder', { type: String, default: '' })
/** The order of the Assets, one of LINK_SORTS; kept with the folder while an Asset is open */
const sort = defineModel('sort', { type: String, default: 'name' })
const props = defineProps({
	/** The link's title and description, and where to download all of it, if the link lets */
	link: { type: Object, required: true },
	/** The newest Version of every Asset behind the link */
	assets: { type: Array, required: true },
	/** The logo the link's Project gave its Review Links; null for none (story 199) */
	logo: { type: String, default: null },
	/** Light, where the Project chose it; dark, like the Review view, otherwise */
	light: { type: Boolean, default: false },
	/** Inside the box it is put in, as the preview of a Project's look has it (story 199), rather than the whole window */
	contained: { type: Boolean, default: false },
})

const emit = defineEmits(['open'])

/** Cards or compact rows, remembered in this browser for this link */
const scope = () => `link-${loadState('deliver', 'token', '')}`
const look = useLayout(scope)
const gridOptions = useGridOptions(scope)
const cardsStyle = computed(() => look.value === 'grid' ? gridStyle(gridOptions.value) : undefined)
const gridClasses = computed(() => look.value === 'list'
	? 'deliver-landing__grid--list'
	: `deliver-landing__grid--${gridOptions.value.size}`)
const stillFit = computed(() => mediaFit(gridOptions.value.fit))
const foldersExpanded = ref(false)
watch([folder, () => gridOptions.value.collapseFolders], () => {
	foldersExpanded.value = false
})
/**
 * @param {object} asset - a link's Asset with its newest Version
 * @return {{kind: string, text: string, icon: string}|null} what the Reviewers decided on it
 */
function decisionOfAsset(asset) {
	const found = decisionOf(asset.approvals)
	return found && { ...found, icon: found.kind === 'changes' ? changesIcon : approvedIcon }
}
const lengthOf = (asset) => isStill(asset) ? null : runtime(asset.durationFrames, asset.fps)
const isAudio = (asset) => asset.mimeType?.startsWith('audio/')
/** What can go into a ZIP: a file shared without downloads shows but never downloads */
const downloadable = computed(() => props.assets.filter((asset) => asset.downloadUrl))

/** Its folders first, then its Assets, as Files shows a folder */
const level = computed(() => {
	const found = folderLevel(props.assets, folder.value)
	return { folders: found.folders, assets: sortAssets(found.assets, sort.value) }
})
const foldersCollapsed = computed(() => look.value === 'grid' && gridOptions.value.collapseFolders && level.value.folders.length > 0)
const sorts = SORT_OPTIONS.filter((each) => LINK_SORTS.includes(each.id))
/** Every Asset in the folder shown, at any depth */
const inView = computed(() => props.assets.filter((asset) => inFolder(asset, folder.value)))
/**
 * @param {string} path - a folder of the link
 * @return {boolean} whether it holds anything that downloads, so it can be picked for the ZIP
 */
const downloadsIn = (path) => downloadable.value.some((asset) => inFolder(asset, path))
/** The way back up, one entry per folder down to the one shown */
const crumbs = computed(() => folder.value === ''
	? []
	: folder.value.split('/').map((name, index, all) => ({ name, path: all.slice(0, index + 1).join('/') })))

/** Assets and folders picked for one ZIP, as on Frame.io; a folder goes down whole, its folders kept */
const selected = reactive(new Set())
const pickedFolders = reactive(new Set())
const picked = computed(() => selected.size + pickedFolders.size)
const selectionUrl = computed(() => props.link.downloadAll + '?assetIds=' + zipped(props.assets, selected, pickedFolders).join(','))
/** What "Select all" picks: whatever downloads in the folder shown, its folders whole */
const pickable = computed(() => [
	...level.value.folders.filter((sub) => downloadsIn(sub.path)).map((sub) => ({ folder: sub.path })),
	...level.value.assets.filter((asset) => asset.downloadUrl).map((asset) => ({ assetId: asset.assetId })),
])
const allPicked = computed(() => pickable.value.every((each) => each.folder !== undefined ? pickedFolders.has(each.folder) : selected.has(each.assetId)))

/**
 * @param {Set} set - the Assets or the folders picked
 * @param {number|string} key - the Asset id or folder picked or dropped
 * @param {boolean} on - picked or not
 */
function toggle(set, key, on) {
	if (on) {
		set.add(key)
	} else {
		set.delete(key)
	}
}

/** Picks whatever downloads in the folder shown */
function pickAll() {
	for (const each of pickable.value) {
		if (each.folder !== undefined) {
			pickedFolders.add(each.folder)
		} else {
			selected.add(each.assetId)
		}
	}
}

/** Drops every pick */
function clearPicks() {
	selected.clear()
	pickedFolders.clear()
}
// Another folder starts a new selection, so a ZIP holds only what is in view
watch(folder, clearPicks)

// Nextcloud's header and footer step aside, as for the Review view; a preview leaves them be
onMounted(() => props.contained || document.body.classList.add('deliver-review'))
onBeforeUnmount(() => props.contained || document.body.classList.remove('deliver-review'))
</script>

<template>
	<div class="deliver-landing" :class="{ 'deliver-landing--light': light, 'deliver-landing--contained': contained }">
		<div class="deliver-landing__page">
			<div v-if="link.memberUrl" class="deliver-landing__preview">
				{{ t('deliver', 'A preview of what Reviewers see. You comment and approve in Deliver.') }}
				<NcButton :href="link.memberUrl" variant="primary">
					{{ t('deliver', 'Open in Deliver') }}
				</NcButton>
			</div>
			<div class="deliver-landing__head">
				<div class="deliver-landing__intro">
					<img
						v-if="logo"
						class="deliver-landing__logo"
						:src="logo"
						alt="">
					<h2>{{ link.title }}</h2>
					<p class="deliver-landing__count">
						{{ n('deliver', '%n Asset', '%n Assets', inView.length) }}
					</p>
					<p v-if="link.description" class="deliver-landing__description">
						{{ link.description }}
					</p>
				</div>
				<div class="deliver-landing__actions">
					<NcButton
						v-if="link.downloadAll && pickable.length && !allPicked"
						variant="tertiary"
						@click="pickAll">
						{{ t('deliver', 'Select all') }}
					</NcButton>
					<LayoutSwitch v-model="look" v-model:options="gridOptions" />
					<SortMenu v-if="assets.length > 1" v-model="sort" :sorts="sorts" />
					<!-- The Reviewer's own menu -->
					<slot name="me" />
					<template v-if="picked > 0">
						<NcButton variant="tertiary" @click="clearPicks">
							{{ n('deliver', 'Deselect %n', 'Deselect %n', picked) }}
						</NcButton>
						<NcButton :href="selectionUrl" variant="primary" download>
							<template #icon>
								<NcIconSvgWrapper :svg="downloadIcon" />
							</template>
							{{ t('deliver', 'Download selection') }}
						</NcButton>
					</template>
					<NcButton
						v-else-if="link.downloadAll"
						:href="link.downloadAll"
						variant="secondary"
						download>
						<template #icon>
							<NcIconSvgWrapper :svg="downloadIcon" />
						</template>
						{{ t('deliver', 'Download all') }}
					</NcButton>
				</div>
			</div>
			<div v-if="folder !== ''" class="deliver-landing__crumbs">
				<button type="button" class="deliver-landing__crumb" @click="folder = ''">
					{{ link.title || t('deliver', 'All files') }}
				</button>
				<template v-for="crumb in crumbs" :key="crumb.path">
					<span aria-hidden="true">/</span>
					<button
						type="button"
						class="deliver-landing__crumb"
						:aria-current="crumb.path === folder ? 'location' : undefined"
						@click="folder = crumb.path">
						{{ crumb.name }}
					</button>
				</template>
			</div>
			<button
				v-if="foldersCollapsed"
				type="button"
				class="deliver-landing__folders-toggle"
				:aria-expanded="foldersExpanded"
				@click="foldersExpanded = !foldersExpanded">
				<NcIconSvgWrapper :svg="folderIcon" :size="20" />
				<span class="deliver-landing__folders-label">{{ n('deliver', '%n folder', '%n folders', level.folders.length) }}</span>
				<NcIconSvgWrapper :svg="foldersExpanded ? chevronDownIcon : chevronRightIcon" :size="20" />
			</button>
			<ul class="deliver-landing__grid" :class="gridClasses" :style="cardsStyle">
				<template v-if="!foldersCollapsed || foldersExpanded">
					<li v-for="sub in level.folders" :key="'folder:' + sub.path" class="deliver-landing__card deliver-landing__card--folder">
						<div class="deliver-landing__media">
							<button type="button" class="deliver-landing__folder" @click="folder = sub.path">
								<NcIconSvgWrapper :svg="folderIcon" :size="40" />
								<NameText
									class="deliver-landing__folder-name"
									:name="sub.name"
									:lines="look === 'list' ? 2 : gridOptions.titleLines"
									:title="sub.name" />
								<span class="deliver-landing__count">{{ n('deliver', '%n Asset', '%n Assets', sub.count) }}</span>
							</button>
							<input
								v-if="link.downloadAll"
								:disabled="!downloadsIn(sub.path)"
								type="checkbox"
								class="deliver-landing__pick"
								:class="{ 'deliver-landing__pick--shown': picked > 0 }"
								:checked="pickedFolders.has(sub.path)"
								:aria-label="t('deliver', 'Select {name}', { name: sub.name })"
								@change="toggle(pickedFolders, sub.path, $event.target.checked)">
						</div>
					</li>
				</template>
				<li v-for="asset in level.assets" :key="asset.assetId" class="deliver-landing__card">
					<div class="deliver-landing__media">
						<button
							type="button"
							class="deliver-landing__open"
							:aria-label="asset.name"
							@click="emit('open', asset.newestId)">
							<span class="deliver-landing__still">
								<NcIconSvgWrapper :svg="isAudio(asset) ? audioIcon : videoIcon" :size="40" />
								<MediaStill
									:fileId="asset.fileId"
									:scrubUrl="asset.scrubUrl"
									:posterUrl="asset.posterUrl"
									:fit="look === 'list' ? 'contain' : stillFit" />
								<span v-if="look === 'grid'" class="deliver-landing__badge">{{ t('deliver', 'V{number}', { number: asset.number }) }}</span>
							</span>
						</button>
						<input
							v-if="link.downloadAll"
							:disabled="!asset.downloadUrl"
							type="checkbox"
							class="deliver-landing__pick"
							:class="{ 'deliver-landing__pick--shown': picked > 0 }"
							:checked="selected.has(asset.assetId)"
							:aria-label="t('deliver', 'Select {name}', { name: asset.name })"
							@change="toggle(selected, asset.assetId, $event.target.checked)">
					</div>
					<div class="deliver-landing__foot">
						<div class="deliver-landing__text">
							<button
								type="button"
								class="deliver-landing__name"
								:title="asset.name"
								@click="emit('open', asset.newestId)">
								<NameText
									class="deliver-landing__name-text"
									:name="asset.name"
									:lines="look === 'list' ? 2 : gridOptions.titleLines" />
							</button>
							<div v-if="look === 'list'" class="deliver-landing__facts">
								<span class="deliver-landing__fact-version">{{ t('deliver', 'V{number}', { number: asset.number }) }}</span>
								<span v-if="lengthOf(asset)">{{ lengthOf(asset) }}</span>
								<span v-if="decisionOfAsset(asset)" :title="decisionOfAsset(asset).text" :class="`deliver-landing__fact--${decisionOfAsset(asset).kind}`">
									<NcIconSvgWrapper :svg="decisionOfAsset(asset).icon" :size="14" inline />
								</span>
								<span v-if="asset.comments">
									<NcIconSvgWrapper :svg="commentIcon" :size="14" inline />
									{{ asset.comments }}
								</span>
								<DueDate v-if="asset.dueDate" :modelValue="asset.dueDate" />
							</div>
						</div>
						<DueDate v-if="asset.dueDate && look === 'grid' && gridOptions.info" :modelValue="asset.dueDate" />
						<NcButton
							v-if="asset.downloadUrl"
							:href="asset.downloadUrl"
							variant="tertiary"
							:aria-label="t('deliver', 'Download {name}', { name: asset.name })"
							:title="t('deliver', 'Download the original')"
							download>
							<template #icon>
								<NcIconSvgWrapper :svg="downloadIcon" />
							</template>
						</NcButton>
					</div>
				</li>
			</ul>
		</div>
	</div>
</template>

<style scoped>
/* The whole window, dark like the Review view it leads into, on the Project's background where it has one (story 199) */
.deliver-landing {
	--color-main-text: #ececef;
	--color-text-maxcontrast: var(--deliver-brand-muted, #9a9aa2);
	--color-background-hover: #2a2a30;
	--landing-surface: #1c1c20;
	--landing-border: #2e2e35;
	--landing-approved: #4caf50;
	--landing-changes: #f0a030;
	position: fixed;
	inset: 0;
	z-index: 1000;
	overflow-y: auto;
	background: var(--deliver-brand-grain, none), var(--deliver-brand-gradient, #141416);
	color: var(--color-main-text);
	color-scheme: dark;
}

.deliver-landing--contained {
	position: absolute;
	z-index: auto;
}

/* The grain is a texture over the page: gone for who asks for less of that */
@media (prefers-reduced-transparency: reduce) {
	.deliver-landing {
		--deliver-brand-grain: none;
	}
}

/* Light, where the Project chose it (story 199): Nextcloud's light colours, stills still on dark */
.deliver-landing--light {
	--color-main-text: inherit;
	--color-text-maxcontrast: inherit;
	--color-background-hover: inherit;
	--landing-surface: var(--color-main-background);
	--landing-border: var(--color-border-dark);
	--landing-approved: #2e7d32;
	--landing-changes: #a35400;
	background: var(--deliver-brand-grain, none), var(--deliver-brand-gradient, var(--color-main-background));
	color-scheme: light;
}

/* Above the title, no higher than a line of buttons and never wider than the column */
.deliver-landing__logo {
	display: block;
	max-width: min(280px, 100%);
	max-height: 56px;
	margin-bottom: calc(3 * var(--default-grid-baseline));
	object-fit: contain;
}

.deliver-landing__page {
	max-width: 1200px;
	margin: 0 auto;
	padding: calc(6 * var(--default-grid-baseline)) calc(4 * var(--default-grid-baseline));
}

/* A Member's preview: the page as Reviewers see it, and the way into the app */
.deliver-landing__preview {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: calc(2 * var(--default-grid-baseline));
	margin-bottom: calc(4 * var(--default-grid-baseline));
	padding: calc(2 * var(--default-grid-baseline)) calc(3 * var(--default-grid-baseline));
	border: 1px solid var(--color-primary-element);
	border-radius: var(--border-radius-large);
	background: var(--landing-surface);
}

.deliver-landing__head {
	display: flex;
	flex-wrap: wrap;
	align-items: flex-end;
	justify-content: space-between;
	gap: calc(3 * var(--default-grid-baseline));
	margin-bottom: calc(5 * var(--default-grid-baseline));
	padding-bottom: calc(4 * var(--default-grid-baseline));
	border-bottom: 1px solid var(--landing-border);
}

.deliver-landing__intro {
	min-width: 0;
}

.deliver-landing__intro h2 {
	margin: 0;
	color: var(--color-main-text);
	/* A Project's folder name without spaces breaks rather than running out sideways */
	overflow-wrap: anywhere;
}

.deliver-landing__count {
	color: var(--color-text-maxcontrast);
}

/* No larger than the folder's name above it */
.deliver-landing__folder .deliver-landing__count {
	font-size: var(--font-size-small, 13px);
}

.deliver-landing__description {
	margin-top: calc(2 * var(--default-grid-baseline));
	max-width: 70ch;
	white-space: pre-line;
}

.deliver-landing__actions {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
}

/* Nextcloud's global button style would give these a minimum height, padding and a background on hover */
.deliver-landing__crumbs {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: var(--default-grid-baseline);
	margin-bottom: calc(3 * var(--default-grid-baseline));
	color: var(--color-text-maxcontrast);
}

.deliver-landing__crumb,
.deliver-landing__crumb:hover {
	min-height: 0;
	margin: 0;
	padding: 0 var(--default-grid-baseline);
	border: none;
	background: none;
	color: var(--color-main-text);
	font-weight: normal;
	cursor: pointer;
}

.deliver-landing__crumb[aria-current] {
	font-weight: bold;
	cursor: default;
}

.deliver-landing__folder,
.deliver-landing__folder:hover {
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: var(--default-grid-baseline);
	width: 100%;
	height: 100%;
	min-height: 160px;
	margin: 0;
	padding: calc(4 * var(--default-grid-baseline));
	border: none;
	background: none;
	color: var(--color-main-text);
	cursor: pointer;
}

/* Up to two lines, smaller, cut shortly before the end (NameText); the title holds the name whole */
.deliver-landing__folder-name,
.deliver-landing__name-text {
	max-width: 100%;
	font-size: var(--font-size-small, 13px);
	font-weight: bold;
}

.deliver-landing__folders-toggle,
.deliver-landing__folders-toggle:hover {
	display: flex;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
	width: 100%;
	min-height: var(--default-clickable-area);
	margin: 0 0 calc(3 * var(--default-grid-baseline));
	padding: calc(2 * var(--default-grid-baseline)) calc(3 * var(--default-grid-baseline));
	border: 1px solid var(--landing-border);
	border-radius: var(--border-radius-large);
	background: var(--landing-surface);
	color: var(--color-main-text);
	font-weight: bold;
	text-align: start;
	cursor: pointer;
}

.deliver-landing__folders-toggle:hover,
.deliver-landing__folders-toggle:focus-visible {
	border-color: var(--color-primary-element);
}

.deliver-landing__folders-label {
	flex: 1;
}

.deliver-landing__grid {
	--gap: calc(4 * var(--default-grid-baseline));
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(min(260px, calc(50% - var(--gap) / 2)), 1fr));
	gap: var(--gap);
}

.deliver-landing__grid--s {
	grid-template-columns: repeat(auto-fill, minmax(min(180px, calc((100% - 2 * var(--gap) - 1px) / 3)), 1fr));
}

.deliver-landing__grid--l {
	grid-template-columns: repeat(auto-fill, minmax(min(360px, 100%), 1fr));
}

@media (max-width: 600px) {
	.deliver-landing__grid {
		--gap: calc(2 * var(--default-grid-baseline));
	}
}

.deliver-landing__card {
	display: flex;
	flex-direction: column;
	min-width: 0;
	overflow: hidden;
	border: 1px solid var(--landing-border);
	border-radius: var(--border-radius-large);
	background: var(--landing-surface);
	transition: border-color 0.1s, transform 0.1s;
}

.deliver-landing__card:hover,
.deliver-landing__card:focus-within {
	border-color: var(--color-primary-element);
}

/* Nextcloud's global button style would give these a background on hover, a minimum height and padding */
.deliver-landing__open,
.deliver-landing__open:hover,
.deliver-landing__name,
.deliver-landing__name:hover {
	display: block;
	min-height: 0;
	margin: 0;
	padding: 0;
	border: none;
	border-radius: 0;
	background: none;
	color: inherit;
	text-align: start;
	cursor: pointer;
}

.deliver-landing__open {
	width: 100%;
}

.deliver-landing__media {
	position: relative;
}

/* Shown on hover, once anything is picked, and always where there is no hover */
.deliver-landing__pick {
	position: absolute;
	top: calc(2 * var(--default-grid-baseline));
	inset-inline-start: calc(2 * var(--default-grid-baseline));
	width: 22px;
	height: 22px;
	min-height: 0;
	margin: 0;
	accent-color: var(--color-primary-element);
	cursor: pointer;
	opacity: 0;
}

.deliver-landing__card:hover .deliver-landing__pick,
.deliver-landing__pick:focus-visible,
.deliver-landing__pick:checked,
.deliver-landing__pick--shown {
	opacity: 1;
}

/* Kept so the stills line up, but nothing to pick */
.deliver-landing__pick:disabled {
	visibility: hidden;
}

@media (hover: none) {
	.deliver-landing__pick {
		opacity: 1;
	}
}

.deliver-landing__card:has(.deliver-landing__pick:checked) {
	border-color: var(--color-primary-element);
	box-shadow: 0 0 0 1px var(--color-primary-element);
}

.deliver-landing__still {
	position: relative;
	display: flex;
	align-items: center;
	justify-content: center;
	width: 100%;
	aspect-ratio: var(--deliver-still-ratio, 16 / 9);
	overflow: hidden;
	background: #0c0c0e;
	color: #6c6c74;
}

.deliver-landing__badge {
	position: absolute;
	top: calc(2 * var(--default-grid-baseline));
	inset-inline-end: calc(2 * var(--default-grid-baseline));
	padding: 0 6px;
	border-radius: var(--border-radius);
	background: rgba(0, 0, 0, 0.75);
	color: #fff;
	font-weight: bold;
}

.deliver-landing__foot {
	display: flex;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
	min-height: 48px;
	padding: var(--default-grid-baseline) var(--default-grid-baseline) var(--default-grid-baseline) calc(3 * var(--default-grid-baseline));
	border-top: 1px solid var(--landing-border);
}

.deliver-landing__name {
	flex: 1;
	min-width: 0;
}

.deliver-landing__text {
	display: flex;
	flex: 1;
	flex-direction: column;
	min-width: 0;
}

.deliver-landing__facts {
	display: flex;
	flex-wrap: wrap;
	gap: 2px calc(2 * var(--default-grid-baseline));
	color: var(--color-text-maxcontrast);
	font-size: 13px;
}

.deliver-landing__fact-version {
	color: var(--color-main-text);
	font-weight: bold;
}

.deliver-landing__fact--approved {
	color: var(--landing-approved);
}

.deliver-landing__fact--changes {
	color: var(--landing-changes);
}

/* Compact rows: the still shrinks to a thumbnail beside the name and its facts */
.deliver-landing__grid--list {
	grid-template-columns: minmax(0, 1fr);
	gap: calc(2 * var(--default-grid-baseline));
}

.deliver-landing__grid--list .deliver-landing__card {
	flex-direction: row;
	align-items: center;
}

/* The pick box has a column of its own before the still, only where the link lets pick */
.deliver-landing__grid--list .deliver-landing__media {
	display: flex;
	flex: none;
	align-items: center;
}

.deliver-landing__grid--list .deliver-landing__pick {
	position: static;
	flex: none;
	order: -1;
	margin-inline: calc(3 * var(--default-grid-baseline)) 0;
}

.deliver-landing__grid--list .deliver-landing__open {
	width: 96px;
}

.deliver-landing__grid--list .deliver-landing__still {
	aspect-ratio: 16 / 9;
}

.deliver-landing__grid--list .deliver-landing__foot {
	flex: 1;
	min-width: 0;
	min-height: 0;
	border-top: none;
}

.deliver-landing__grid--list .deliver-landing__folder,
.deliver-landing__grid--list .deliver-landing__folder:hover {
	flex: 1;
	flex-direction: row;
	width: auto;
	min-width: 0;
	min-height: 0;
	padding: calc(2 * var(--default-grid-baseline)) calc(3 * var(--default-grid-baseline));
}

.deliver-landing__grid--list .deliver-landing__folder-name {
	flex: 1;
	text-align: start;
}

.deliver-landing__grid--list .deliver-landing__card--folder .deliver-landing__media {
	flex: 1;
}

@media (max-width: 480px) {
	.deliver-landing__grid--list .deliver-landing__open {
		width: 72px;
	}
}
</style>
