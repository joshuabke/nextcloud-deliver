<script setup>
import backIcon from '@mdi/svg/svg/arrow-left.svg?raw'
import dueIcon from '@mdi/svg/svg/calendar-clock.svg?raw'
import clearIcon from '@mdi/svg/svg/checkbox-blank-off-outline.svg?raw'
import selectIcon from '@mdi/svg/svg/checkbox-marked-outline.svg?raw'
import chevronDownIcon from '@mdi/svg/svg/chevron-down.svg?raw'
import chevronRightIcon from '@mdi/svg/svg/chevron-right.svg?raw'
import closeIcon from '@mdi/svg/svg/close.svg?raw'
import captionsIcon from '@mdi/svg/svg/closed-caption-outline.svg?raw'
import settingsIcon from '@mdi/svg/svg/cog-outline.svg?raw'
import compareIcon from '@mdi/svg/svg/compare.svg?raw'
import removeIcon from '@mdi/svg/svg/delete-outline.svg?raw'
import restoreIcon from '@mdi/svg/svg/delete-restore.svg?raw'
import downloadIcon from '@mdi/svg/svg/download.svg?raw'
import notUpIcon from '@mdi/svg/svg/eye-off-outline.svg?raw'
import addIcon from '@mdi/svg/svg/eye-plus-outline.svg?raw'
import assetIcon from '@mdi/svg/svg/filmstrip.svg?raw'
import filesIcon from '@mdi/svg/svg/folder-eye-outline.svg?raw'
import moveIcon from '@mdi/svg/svg/folder-move-outline.svg?raw'
import flatIcon from '@mdi/svg/svg/folder-off-outline.svg?raw'
import folderIcon from '@mdi/svg/svg/folder-outline.svg?raw'
import stackIcon from '@mdi/svg/svg/layers-outline.svg?raw'
import newVersionIcon from '@mdi/svg/svg/layers-plus.svg?raw'
import projectWideIcon from '@mdi/svg/svg/link-box-variant-outline.svg?raw'
import pausedIcon from '@mdi/svg/svg/link-variant-off.svg?raw'
import newLinkIcon from '@mdi/svg/svg/link-variant-plus.svg?raw'
import searchIcon from '@mdi/svg/svg/magnify.svg?raw'
import proxyIcon from '@mdi/svg/svg/movie-cog-outline.svg?raw'
import uploadProxyIcon from '@mdi/svg/svg/movie-open-plus-outline.svg?raw'
import removeProxyIcon from '@mdi/svg/svg/movie-open-remove-outline.svg?raw'
import openIcon from '@mdi/svg/svg/open-in-app.svg?raw'
import pickedIcon from '@mdi/svg/svg/playlist-check.svg?raw'
import addToLinkIcon from '@mdi/svg/svg/playlist-plus.svg?raw'
import printIcon from '@mdi/svg/svg/printer-outline.svg?raw'
import retryIcon from '@mdi/svg/svg/refresh.svg?raw'
import renameIcon from '@mdi/svg/svg/rename-outline.svg?raw'
import deleteIcon from '@mdi/svg/svg/trash-can-outline.svg?raw'
import uploadIcon from '@mdi/svg/svg/tray-arrow-up.svg?raw'
import audioIcon from '@mdi/svg/svg/waveform.svg?raw'
import { getCurrentUser } from '@nextcloud/auth'
import { showSuccess } from '@nextcloud/dialogs'
import { generateRemoteUrl, generateUrl } from '@nextcloud/router'
import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import { computed, nextTick, onBeforeUnmount, ref, watch, watchEffect } from 'vue'
import { useRouter } from 'vue-router'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcEmptyContent from '@nextcloud/vue/components/NcEmptyContent'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcLoadingIcon from '@nextcloud/vue/components/NcLoadingIcon'
import NcNoteCard from '@nextcloud/vue/components/NcNoteCard'
import NcSelect from '@nextcloud/vue/components/NcSelect'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import AssetCard from '../components/AssetCard.vue'
import CaptionsDialog from '../components/CaptionsDialog.vue'
import ContextMenu from '../components/ContextMenu.vue'
import DeletedAssetsDialog from '../components/DeletedAssetsDialog.vue'
import DeliverDialog from '../components/DeliverDialog.vue'
import DueDateDialog from '../components/DueDateDialog.vue'
import FilterBar from '../components/FilterBar.vue'
import LayoutSwitch from '../components/LayoutSwitch.vue'
import NameText from '../components/NameText.vue'
import NotUpForReviewCard from '../components/NotUpForReviewCard.vue'
import OutdatedProxies from '../components/OutdatedProxies.vue'
import ProjectSettingsDialog from '../components/ProjectSettingsDialog.vue'
import RenameDialog from '../components/RenameDialog.vue'
import ReviewLinkDialog from '../components/ReviewLinkDialog.vue'
import VersionStack from '../components/VersionStack.vue'
import { addToLink } from '../addToLink.js'
import { assignAsset, createReviewLink, deleteAsset, disableAsset, enableFile, errorMessage, regenerateVersion, removeProxy, renameFile, stackVersion, updateAsset } from '../api.js'
import { useHotkeys } from '../composables/hotkeys.js'
import { useGridOptions, useLayout } from '../composables/layout.js'
import { useQuery } from '../composables/query.js'
import { confirmOtherDate, confirmRemoval, confirmUnarchive } from '../confirm.js'
import { day } from '../lib/day.js'
import { checkQueue, tally } from '../lib/fileChecks.js'
import { addToSelection, allMissing, between, canSelect, FILTER_LABELS, FILTERS, found, passes, selectAll, SORT_OPTIONS, sortAssets, SORTS } from '../lib/filters.js'
import { folderLevel, groupByFolder, inFolder, projectDavPath, projectDir } from '../lib/folders.js'
import { n, t } from '../lib/l10n.js'
import { linkChoices } from '../lib/linkChoices.js'
import { gridStyle, mediaFit } from '../lib/listView.js'
import { acceptFor, mediaKind, stackKind } from '../lib/media.js'
import { versionHead } from '../lib/menu.js'
import { matchOriginal } from '../lib/original.js'
import { cannotConvert, inspect } from '../lib/proxy.js'
import { offer } from '../lib/proxyPlan.js'
import { stackSuggestions } from '../lib/suggestions.js'
import { useProjectsStore } from '../store/projects.js'
import { hasFfmpeg, proxySettings, useUploadsStore } from '../store/uploads.js'

const props = defineProps({
	id: { type: Number, required: true },
})

const store = useProjectsStore()
const router = useRouter()
const error = ref(null)
const settingsOpen = ref(false)
/** Whether its Deleted Assets are open, from the end of the Asset list (story 202) */
const deletedOpen = ref(false)
/** On a phone the header keeps icons; the search opens as a row of its own (story 109) */
const isMobile = useIsMobile()
const searchOpen = ref(false)
const uploads = useUploadsStore()
const versionInput = ref(null)
const proxyInput = ref(null)
const originalInput = ref(null)
let originalFor = null
/** The Version a Proxy made by hand is picked for (ADR 0020) */
let proxyFor = null
/** The right-click menu: where, and its entries */
const menu = ref(null)
/** The Asset whose own menu is open, so it can show what the browser found out meanwhile */
let menuFor = null
/** Opens the open menu again from the Project read anew, after its sheet's head renamed or dated what it shows (#342) */
let menuAgain = null
/** The Assets whose Due Date is being set */
const dueFor = ref(null)
/** The Version whose Captions the dialog adds and removes */
const captionsFor = ref(null)
/** The Review Link made from an Asset's menu, its settings open (#310) */
const linkOpen = ref(null)
/** The Asset a new Version is picked for */
const stackOn = ref(null)
const project = computed(() => store.details[props.id])
const searchBox = ref(null)
// / puts the cursor into the search, on a phone opening its row first (#391)
useHotkeys({
	search: () => {
		if (!project.value?.assets.length) {
			return false
		}
		searchOpen.value = true
		nextTick(() => searchBox.value?.$el?.querySelector('input')?.focus())
	},
})
/** The Asset whose Version Stack is being managed; managing is the Project view's, not the Review view's */
const managing = ref(null)
const managed = computed(() => project.value?.assets.find((asset) => asset.id === managing.value) ?? null)

/** Takes the Project out of the archive once the Member said so (ADR 0024) */
async function unarchive() {
	if (!await confirmUnarchive(project.value)) {
		return
	}
	try {
		await store.unarchive(props.id)
	} catch (e) {
		error.value = errorMessage(e)
	}
}

/** Ids of the Assets picked with their checkboxes, to delete together (story 141) */
const selected = ref([])

/**
 * Runs a call for each of several Assets, keeps the last error, takes them
 * out of the selection and reads the Project again
 *
 * @param {object[]} assets - the Assets
 * @param {(asset: object) => Promise<unknown>} call - what to do with each
 */
async function forEach(assets, call) {
	error.value = null
	for (const asset of assets) {
		try {
			await call(asset)
		} catch (e) {
			error.value = errorMessage(e)
		}
	}
	const done = assets.map((asset) => asset.id)
	selected.value = selected.value.filter((id) => !done.includes(id))
	await store.fetch(props.id).catch(() => {})
}

watch(() => props.id, async (id) => {
	error.value = null
	selected.value = []
	try {
		await store.fetch(id)
	} catch (e) {
		error.value = errorMessage(e)
	}
}, { immediate: true })

// While derived media is being made, look again every ten seconds for the progress
let recheck = null
watch([() => props.id, project], ([id, current], [shownId, shown]) => {
	// Removed from its settings, the Project leaves the store, and the dialog with it before it can say so;
	// another Project not loaded yet is no removal
	if (id === shownId && shown && !current) {
		router.push('/')
		return
	}
	// Ticked Assets that are gone since are no longer ticked
	selected.value = selected.value.filter((id) => current?.assets.some((asset) => asset.id === id))
	clearTimeout(recheck)
	if (current?.assets.some((asset) => asset.versions[0].processing || asset.versions.some((version) => version.remaking))) {
		recheck = setTimeout(() => store.fetch(props.id).catch(() => {}), 10000)
	}
})
onBeforeUnmount(() => clearTimeout(recheck))

/** Stacks a filename suggests, where more than one Asset matched (story 14) */
const suggestions = computed(() => stackSuggestions(project.value?.assets ?? []))

/**
 * @param {object} asset - the Asset to stack away
 * @param {object} target - the Asset it should join
 */
async function accept(asset, target) {
	error.value = null
	try {
		await stackVersion(asset.versions[0].id, target.id)
		await store.fetch(props.id)
	} catch (e) {
		error.value = errorMessage(e)
	}
}

/** Folder, filter, order and search live in the address, so the way back from a Review keeps them */
const me = getCurrentUser()?.uid ?? ''
const folder = useQuery('folder', null, '')
const filter = useQuery('filter', FILTERS, 'all')
const sort = useQuery('sort', SORTS, 'activity')
const query = useQuery('q', null, '')
/** Folders as Files shows them, or every Asset below the folder at once, grouped by folder */
const layout = useQuery('view', ['folders', 'flat'], 'folders')
/** Cards or compact rows, remembered in this browser for this Project; not the folders/flat layout above */
const scope = () => `project-${props.id}`
const look = useLayout(scope)
const gridOptions = useGridOptions(scope)
const cardsStyle = computed(() => look.value === 'grid' ? gridStyle(gridOptions.value) : undefined)
const gridClasses = computed(() => look.value === 'list'
	? 'deliver-project__grid--list'
	: `deliver-project__grid--${gridOptions.value.size}`)
const stillFit = computed(() => mediaFit(gridOptions.value.fit))
/** Whether the folder cards at the top fold into a collapsible row */
const foldersCollapsed = computed(() => look.value === 'grid' && gridOptions.value.collapseFolders)
/** Whether the collapsed folders row is currently open */
const foldersExpanded = ref(false)
watch([folder, () => gridOptions.value.collapseFolders], () => {
	foldersExpanded.value = false
})
const inView = computed(() => (project.value?.assets ?? []).filter((asset) => inFolder(asset, folder.value)))
const filters = computed(() => FILTERS.map((id) => ({
	id,
	label: FILTER_LABELS[id],
	count: inView.value.filter((asset) => passes(asset, id, me)).length,
})))
const shown = computed(() => inView.value.filter((asset) => passes(asset, filter.value, me) && found(asset, query.value)))
/** The folder's own folders and Assets; a filter or a search looks through every folder, as a flat view */
const browsing = computed(() => layout.value === 'folders' && filter.value === 'all' && query.value.trim() === '')
const level = computed(() => folderLevel(shown.value, folder.value))
// Sorted within each folder, the folders themselves by path
const groups = computed(() => browsing.value
	? [{ path: folder.value, assets: sortAssets(level.value.assets, sort.value) }]
	: groupByFolder(sortAssets(shown.value, sort.value)))
/** The Asset cards on screen, which ticking and the select-all box act on */
const onScreen = computed(() => groups.value.flatMap((group) => group.assets))
/** Whether this Member manages the Project's Review Links: Share (ADR 0016, 0017) */
const canShare = computed(() => project.value?.access?.share ?? false)
/** The Project's Review Links as its navigation reads them, for "Add to a Review Link…" (#310) */
const projectLinks = computed(() => store.links[props.id] ?? null)
/** The Assets my Review Links leave out, where I make links: Files does not let me share their files (ADR 0010) */
const offLinks = computed(() => project.value?.access?.share ? project.value.assets.filter((asset) => asset.offLinks).length : 0)
// Ticked Assets a filter, a search or another folder takes off the screen are no longer ticked: the menu acts only on what is in sight
watch(onScreen, (now) => {
	selected.value = selected.value.filter((id) => now.some((asset) => asset.id === id))
})
/** The Assets on screen that can be ticked */
const selectable = computed(() => selectAll(onScreen.value.filter((asset) => asset.manages)))
/** Whether the ticked Assets are Missing ones; null while none is ticked. Missing ones are only ticked together (story 141) */
const tickedMissing = computed(() => {
	const first = project.value?.assets.find((asset) => selected.value.includes(asset.id))
	return first ? allMissing(first) : null
})

/** The Asset ticked or unticked last, where a shift-click range starts */
let anchor = null

/**
 * A click ticks or unticks one card; a shift-click ticks every card on screen
 * from the one clicked last to this one, of those that may join the ticked ones
 *
 * @param {object} asset - an Asset whose checkbox was clicked
 * @param {boolean} range - whether Shift was held
 */
function toggle(asset, range) {
	if (!range && !selected.value.includes(asset.id) && tickedMissing.value !== null && tickedMissing.value !== allMissing(asset)) {
		return
	}
	if (range && anchor !== null) {
		const missing = tickedMissing.value ?? allMissing(asset)
		const order = onScreen.value
		const added = between(order, anchor, asset.id).filter((each) => each.manages && allMissing(each) === missing)
		selected.value = [...new Set([...selected.value, ...added.map((each) => each.id)])]
	} else {
		selected.value = selected.value.includes(asset.id) ? selected.value.filter((id) => id !== asset.id) : [...selected.value, asset.id]
	}
	anchor = asset.id
}

/**
 * A click on a card ticks it alone; with Ctrl or Cmd it joins the ticked ones,
 * with Shift the cards up to it do (story 141)
 *
 * @param {object} asset - the Asset clicked
 * @param {{range: boolean, add: boolean}} how - the keys held
 */
function pick(asset, { range, add }) {
	if (range || add) {
		toggle(asset, range)
		return
	}
	selected.value = [asset.id]
	anchor = asset.id
}

/**
 * Adds an Asset to the selection, as its menu's "Select" entry does (#313)
 *
 * @param {object} asset - the Asset to select
 */
function select(asset) {
	const next = addToSelection(selected.value, asset, tickedMissing.value)
	if (next !== selected.value) {
		selected.value = next
		anchor = asset.id
	}
}
/** Media files in the folder on screen that are no Assets, greyed out under them to add one by one; they have no state to filter by */
const notUpForReview = computed(() => filter.value !== 'all'
	? []
	: (project.value?.notEnabled ?? []).filter((file) => (browsing.value ? file.path === folder.value : inFolder(file, folder.value)) && file.name.toLocaleLowerCase().includes(query.value.trim().toLocaleLowerCase())))
/** File ids being added, so a second click waits */
const adding = ref(new Set())
/**
 * Upload goes into the folder on screen: anywhere in a Folder Project's
 * folder, and in another Project only once a folder of it is open
 */
const canUpload = computed(() => {
	if (project.value?.none === false && !project.value.manages) {
		return false
	}
	return project.value?.path ? project.value.filesWrite : folder.value.startsWith('/')
})
/** The Assets being put into another Project, while its dialog is open */
const assigning = ref(null)
const assignTo = ref(null)
/** Where an Asset can go: the Projects this Member sees, and No Project (ADR 0009) */
const assignOptions = computed(() => [
	{ id: 0, label: t('deliver', 'No Project') },
	...store.projects.filter((each) => !each.none).map((each) => ({ id: each.id, label: each.name })),
].filter((each) => each.id !== project.value?.id))

/**
 * @param {object[]} assets - the Assets to put into another Project
 */
async function openAssign(assets) {
	assignTo.value = null
	assigning.value = assets
	if (!store.loaded) {
		await store.fetchAll().catch(() => {})
	}
}

/** Puts the Assets into the Project picked; no file moves */
async function assign() {
	const [assets, to] = [assigning.value, assignTo.value.id]
	assigning.value = null
	await forEach(assets, (asset) => assignAsset(asset.id, to))
	await store.fetchAll().catch(() => {})
}

/** The file being renamed, as { name, url }, while its dialog is open */
const renaming = ref(null)
/** The file not up for review being added to an Asset, while its dialog is open */
const stackingFile = ref(null)
const stackTarget = ref(null)
const stackOptions = computed(() => stackOptionsFor(stackingFile.value))

/**
 * @param {?object} file - a file not up for review
 * @return {object[]} the Assets it can join: the same kind of media, and stacks this Member may change (story 131)
 */
function stackOptionsFor(file) {
	return (project.value?.assets ?? [])
		.filter((asset) => asset.manages && stackKind(asset.versions) === mediaKind(file?.mimeType))
		.map((asset) => ({ id: asset.id, label: asset.name }))
}

/**
 * @param {string} url - WebDAV URL of the file
 * @param {string} name - its name
 * @param {number} fileId - the file, which Deliver renames
 * @param {boolean} mayRename - whether this Member may rename it
 * @return {object[]} Download and, with write access, Rename (story 131)
 */
function fileItems(url, name, fileId, mayRename) {
	return [
		{ label: t('deliver', 'Download'), icon: downloadIcon, group: 'file', href: url, download: name },
		// On a phone the pencil in the sheet's head renames it (#342)
		mayRename && !isMobile.value && { label: t('deliver', 'Rename…'), icon: renameIcon, action: () => { renaming.value = { name, fileId } } },
	]
}

/**
 * @param {string} name - the new name of the file in renaming
 */
async function rename(name) {
	try {
		await renameFile(renaming.value.fileId, name)
	} catch (e) {
		error.value = errorMessage(e)
	}
	await store.fetch(props.id).catch(() => {})
}

/**
 * @param {MouseEvent} event - the right click
 * @param {object} file - a media file in the folder that is no Asset
 */
function openFileMenu(event, file) {
	menuFor = null
	const canAdd = file.canAdd
	const dir = projectDir(project.value.path) + (file.path ? '/' + file.path : '')
	menu.value = {
		x: event.clientX,
		y: event.clientY,
		head: {
			name: file.name,
			icon: file.mimeType.startsWith('audio/') ? audioIcon : assetIcon,
			line: file.path || project.value.name,
			rename: canAdd ? (name) => renameHere(file.fileId, name) : null,
		},
		items: [
			canAdd && { label: t('deliver', 'Add for review'), icon: addIcon, action: () => add(file) },
			canAdd && stackOptionsFor(file).length > 0 && { label: t('deliver', 'Add as a new Version of…'), icon: newVersionIcon, action: () => openStacking(file) },
			...fileItems(davFolder(file.path) + '/' + encodeURIComponent(file.name), file.name, file.fileId, canAdd),
			{ label: t('deliver', 'Show in Files'), icon: filesIcon, href: generateUrl('/apps/files/files/{fileId}', { fileId: file.fileId }) + '?' + new URLSearchParams({ dir, opendetails: 'true' }) },
		].filter(Boolean),
	}
	menuAgain = () => {
		const fresh = project.value.notEnabled?.find((each) => each.fileId === file.fileId)
		if (fresh) {
			openFileMenu({ clientX: menu.value.x, clientY: menu.value.y }, fresh)
		}
	}
}

/**
 * Renames a file from the head of a phone's sheet, which shows any error itself
 *
 * @param {number} fileId - the file
 * @param {string} name - its new name
 */
async function renameHere(fileId, name) {
	await renameFile(fileId, name)
	await showAgain()
}

/**
 * Sets the Due Date from the head of a phone's sheet, which shows any error itself
 *
 * @param {object} asset - the Asset
 * @param {string|null} dueDate - the new Due Date, or null
 */
async function dueHere(asset, dueDate) {
	await updateAsset(asset.id, { dueDate })
	await showAgain()
}

/**
 * Reads the Project again and shows the menu still open with what changed;
 * read in vain, the menu closes and says why, so no entry keeps the old name
 */
async function showAgain() {
	try {
		await store.fetch(props.id)
	} catch (e) {
		menu.value = null
		error.value = errorMessage(e)
		return
	}
	if (menu.value) {
		menuAgain?.()
	}
}

/**
 * @param {object} file - the file not up for review to add to an Asset
 */
function openStacking(file) {
	stackTarget.value = null
	stackingFile.value = file
}

/** Adds the file for review and stacks it on top of the Asset picked */
async function addAsVersion() {
	const file = stackingFile.value
	stackingFile.value = null
	adding.value.add(file.fileId)
	try {
		await enableFile(file.fileId, null, stackTarget.value.id)
	} catch (e) {
		error.value = errorMessage(e)
	} finally {
		adding.value.delete(file.fileId)
	}
	await store.fetch(props.id).catch(() => {})
}

/**
 * @param {{fileId: number}} file - a media file that is no Asset yet
 */
async function add(file) {
	adding.value.add(file.fileId)
	try {
		await enableFile(file.fileId, project.value.id)
		await store.fetch(props.id)
	} catch (e) {
		error.value = errorMessage(e)
	} finally {
		adding.value.delete(file.fileId)
	}
}

/** Files dragged over the view; enter and leave fire for every child, so they are counted */
const dragDepth = ref(0)

/**
 * The Uploads dialog uploads into the folder on screen, and each file
 * becomes an Asset right away, with or without Auto Intake (story 99)
 */
watchEffect(() => {
	uploads.target = project.value && canUpload.value
		? { folderUrl: davFolder(folder.value), projectId: project.value.id, where: folder.value ? folder.value.replace(/^\//, '') : project.value.name }
		: null
})
onBeforeUnmount(() => {
	uploads.target = null
})

/**
 * @param {string} path - a folder of the Project, '' for the Project folder, or from the Member's home with a leading slash
 * @return {string} its WebDAV URL, without a trailing slash
 */
function davFolder(path) {
	const base = path.startsWith('/') ? project.value.davHome : generateRemoteUrl('dav') + '/files/' + projectDavPath(project.value.path)
	return base + path.split('/').filter(Boolean).map((part) => '/' + encodeURIComponent(part)).join('')
}

/** Milliseconds the menu of several Assets waits for all of them to be checked before it offers what it has found so far */
const MENU_PATIENCE = 5000

/**
 * On a ticked card while others are ticked too, the menu acts on all of them,
 * with what can be done to several at once (story 141)
 *
 * @param {MouseEvent} event - the right click
 * @param {object} asset - the Asset under it
 */
function openMenu(event, asset) {
	const many = selected.value.length > 1 && selected.value.includes(asset.id)
	menuFor = many ? null : asset
	forgetUnread()
	menu.value = {
		x: event.clientX,
		y: event.clientY,
		title: many ? n('deliver', '%n Asset selected', '%n Assets selected', selected.value.length) : null,
		head: many ? null : assetHead(asset),
		items: (many ? selectionItems() : assetItems(asset)).filter(Boolean),
		// Redrawn when the checks of the ticked Assets are in, and only then
		selection: many,
		waited: false,
	}
	if (many) {
		const opened = menu.value
		setTimeout(() => {
			if (menu.value === opened) {
				opened.waited = true
				opened.items = selectionItems(true).filter(Boolean)
			}
		}, MENU_PATIENCE)
	}
	menuAgain = () => {
		const fresh = project.value.assets.find((each) => each.id === asset.id)
		if (fresh) {
			openMenu({ clientX: menu.value.x, clientY: menu.value.y }, fresh)
		}
	}
}

// Links read while an Asset's menu is open, as on a Project opened again from what was read before, show in it at once (#310)
watch(projectLinks, () => {
	if (menu.value && menuFor) {
		menu.value.items = assetItems(menuFor).filter(Boolean)
	}
})

/**
 * @param {object} asset - an Asset
 * @return {object} what a phone's sheet shows above its menu: the newest Version's still, file name, number and who delivered it
 */
function assetHead(asset) {
	const newest = asset.versions[0]
	return {
		...versionHead(newest),
		// A pencil and a calendar there in place of Rename and the Due Date among the entries (#342)
		rename: asset.manages && asset.filesWrite && newest.url ? (name) => renameHere(newest.fileId, name) : null,
		due: asset.manages ? { value: asset.dueDate, set: (dueDate) => dueHere(asset, dueDate) } : null,
	}
}

/** What this browser can do for a Version, by Version id, what the card plays and what it lacks: null while it reads the headers, then offer()'s answer, `unread` where it could not read them */
const proxyChecks = ref({})
/** Four at once, each for 20 seconds at most: its headers are a few range requests, but storage may have to wake up first */
const checkQueued = checkQueue(4, 20_000)
// Another Project, or another view, needs the connections for its own
watch(() => props.id, () => {
	menu.value = null
	checkQueued.stop()
})
onBeforeUnmount(() => checkQueued.stop())

/**
 * @param {object} version - a Version
 * @return {string} the key its check is stored under; read again once a Proxy arrives or something else is made
 */
function checkKey(version) {
	return [version.id, version.playUrl, ...version.derivedFromBrowser].join(' ')
}

/** What could not be read is looked at again when a menu opens: it may have been the connection or the storage */
function forgetUnread() {
	proxyChecks.value = Object.fromEntries(Object.entries(proxyChecks.value).filter(([, check]) => !check?.unread))
}

/**
 * Whether this browser can make what a Version lacks: read once from the
 * headers of the file it would decode, the open menu redrawn once known
 *
 * @param {object} version - one that lacks derived media
 * @return {?object} {offered} or {reason} once read or given up, null while being read
 */
function checkOf(version) {
	const key = checkKey(version)
	if (proxyChecks.value[key] === undefined) {
		proxyChecks.value[key] = null
		// A few range requests for the headers, not the whole file; what the card plays is the lightest file there is
		checkQueued.add(key, (signal) => inspect(version.playUrl, 0, proxySettings, signal)).then((seen) => {
			const offered = offer(seen, version.derivedFromBrowser)
			proxyChecks.value[key] = { unread: seen === null, ...(offered === 'cannot' ? { reason: cannotConvert(seen) } : { offered }) }
			if (menu.value && menuFor?.versions[0].id === version.id) {
				menu.value.items = assetItems(menuFor).filter(Boolean)
			} else if (menu.value?.selection) {
				menu.value.items = selectionItems(menu.value.waited).filter(Boolean)
			}
		})
	}
	return proxyChecks.value[key]
}

/**
 * The action for a Version that lacks derived media where the server has no
 * ffmpeg (#168): offered once this browser has read the headers of the file
 * it would decode, the Proxy where there is one, else the original, and can
 * make what is missing; otherwise it says why not.
 *
 * @param {object} version - one that lacks derived media
 * @return {object|false} its menu entry
 */
function missingItem(version) {
	const check = checkOf(version)
	// Asked about alone, it need not wait for the many ticked before
	checkQueued.first([checkKey(version)])
	if (check?.offered === null) {
		return false
	}
	return check?.offered === 'make'
		? { label: t('deliver', 'Make missing derived media in this browser'), icon: proxyIcon, action: () => makeMissing(version) }
		: { label: check?.reason ?? t('deliver', 'Checking whether this browser can convert it'), icon: proxyIcon, disabled: true }
}

/**
 * The same for several Assets: offered once all are checked, or for those
 * found so far when that takes long, and it says so when it is not for all
 *
 * @param {Array<{asset: object, check: ?object}>} checks - the ticked Assets that lack derived media, and what checkOf() says of each
 * @param {boolean} waited - whether the menu has been open for as long as it waits for checks
 * @return {object|false} its menu entry
 */
function missingOfSeveral(checks, waited) {
	const { says, makes, checked, left, unread } = tally(checks.map(({ check }) => check), waited) ?? {}
	if (says === 'checking') {
		return {
			label: t('deliver', 'Checking whether this browser can convert it'),
			description: waited ? t('deliver', '{checked} of {total} checked', { checked, total: checks.length }) : null,
			icon: proxyIcon,
			disabled: true,
		}
	}
	if (says === 'unread') {
		return { label: n('deliver', '%n file could not be read', '%n files could not be read', unread), icon: proxyIcon, disabled: true }
	}
	const lacking = checks.filter(({ check }) => check?.offered === 'make').map(({ asset }) => asset)
	return says === 'make' && {
		label: t('deliver', 'Make missing derived media in this browser'),
		description: left > 0
			? n('deliver', 'For %n Asset, {left} not checked yet', 'For %n Assets, {left} not checked yet', makes, { left })
			: unread > 0 ? n('deliver', 'For %n Asset, {unread} could not be read', 'For %n Assets, {unread} could not be read', makes, { unread }) : null,
		icon: proxyIcon,
		action: () => makeMissingFor(lacking),
	}
}

/**
 * @param {object} version - gets what it lacks from this browser
 * @param {?File} file - a file this browser decodes in place of the Version's: its original picked here, or a hand Proxy just handed in
 * @param {boolean} follows - whether it only follows a hand Proxy, which is in: nothing left to make, or a browser that cannot, is no error then
 */
async function makeMissing(version, file = null, follows = false) {
	error.value = null
	const status = await uploads.makeMissing(version, file).catch(() => ({ state: 'failed' }))
	if (status.state === 'failed' || (status.state !== 'ready' && !follows)) {
		error.value = status.error ?? t('deliver', 'This browser could not make the derived media.')
	}
	await store.fetch(props.id).catch(() => {})
}

/**
 * The same, from a copy of the original on this computer, where the server has none to read (sync clients, Auto Intake)
 *
 * @param {object} version - one that lacks derived media
 * @return {object|false} its menu entry, false where making it is not offered
 */
function missingFromFileItem(version) {
	return proxyChecks.value[checkKey(version)]?.offered === 'make'
		&& { label: t('deliver', 'Make missing derived media from a file on this computer'), icon: proxyIcon, action: () => pickOriginal(version) }
}

/**
 * Both ways to make what a Version lacks, when its Asset's Manager may and the browser can
 *
 * @param {object} asset - an Asset
 * @param {object} version - the Version of it asked about
 * @return {object[]} the menu entries, none where nothing is missing
 */
function missingEntries(asset, version = asset.versions[0]) {
	return lacksDerivedMedia(asset, version) ? [missingItem(version), missingFromFileItem(version)].filter(Boolean) : []
}

/**
 * @param {object} asset - an Asset
 * @param {object} version - the Version of it asked about
 * @return {boolean} whether that lacks derived media this browser could make, its Manager asking and no pass on it already
 */
function lacksDerivedMedia(asset, version = asset.versions[0]) {
	return Boolean(asset.manages && version.derivedFromBrowser?.length && version.playUrl && !uploads.passing(version.id))
}

/**
 * Makes what each of several Assets lacks in this browser, one pass after the
 * other (convertInTurn); each card shows how far its own has got, and the
 * first reason one of them could not is said
 *
 * @param {object[]} assets - Assets whose newest Version lacks derived media
 */
async function makeMissingFor(assets) {
	error.value = null
	selected.value = selected.value.filter((id) => !assets.some((asset) => asset.id === id))
	// Each card shows its own as soon as it is done, not after the last
	const ended = await Promise.all(assets.map((asset) => uploads.makeMissing(asset.versions[0])
		.catch(() => ({ state: 'failed' }))
		.finally(() => store.fetch(props.id).catch(() => {}))))
	const failed = ended.find((status) => status.state !== 'ready')
	if (failed) {
		error.value = failed.error ?? t('deliver', 'This browser could not make the derived media.')
	}
	await store.fetch(props.id).catch(() => {})
}

/**
 * @param {object} version - its original is picked on this computer
 */
function pickOriginal(version) {
	originalFor = version
	originalInput.value.click()
}

/**
 * Makes what the Version lacks from the picked file, if it is the original
 *
 * @param {Event} event - the file input's change event
 */
async function uploadOriginal(event) {
	const file = event.target.files?.[0]
	event.target.value = ''
	if (!file || !originalFor) {
		return
	}
	const version = originalFor
	error.value = null
	const match = matchOriginal(file, version)
	if (match === 'other') {
		error.value = t('deliver', 'This file is not the original of this Version: its size differs.')
		return
	}
	if (match === 'date' && !await confirmOtherDate()) {
		return
	}
	await makeMissing(version, file)
}

/**
 * @param {object} version - the newest Version of an Asset, which takes a Proxy made by hand
 */
function pickProxy(version) {
	proxyFor = version
	proxyInput.value.click()
}

/**
 * Hands in the Proxy picked for a Version, made by hand (ADR 0020)
 *
 * @param {Event} event - the file input's change event
 */
async function uploadProxy(event) {
	const file = event.target.files?.[0]
	event.target.value = ''
	if (!file || !proxyFor) {
		return
	}
	const version = proxyFor
	error.value = await uploads.uploadProxy(version, file)
	await store.fetch(props.id).catch(() => {})
	// Without ffmpeg this browser makes the rest from the hand Proxy it still holds, in one pass (ADR 0020)
	if (!error.value && !hasFfmpeg) {
		await makeMissing(version, file, true)
	}
}

/**
 * Removes a Proxy handed in; ffmpeg or this browser makes the next (ADR 0020)
 *
 * @param {object} version - the newest Version of an Asset
 */
async function dropHandedIn(version) {
	error.value = null
	try {
		await removeProxy(version.id)
	} catch (e) {
		error.value = errorMessage(e)
	}
	await store.fetch(props.id).catch(() => {})
}

/**
 * @param {object} asset - an Asset
 * @return {Array<object|false>} its menu
 */
function assetItems(asset) {
	const [newest, previous] = asset.versions
	const dir = asset.path.startsWith('/') ? asset.path : projectDir(project.value.path) + (asset.path ? '/' + asset.path : '')
	// In groups, a line between them on a desktop: open, review and share, Versions and media, the file, then what removes it
	return [
		{ label: t('deliver', 'Open'), icon: openIcon, group: 'open', action: () => router.push(`/versions/${newest.id}`) },
		previous && { label: t('deliver', 'Compare with the Version before'), icon: compareIcon, action: () => router.push(`/compare/${previous.id}/${newest.id}`) },
		...shareItems(asset),
		asset.manages && !isMobile.value && { label: asset.dueDate ? t('deliver', 'Change the Due Date') : t('deliver', 'Set a Due Date'), icon: dueIcon, group: 'review', action: () => { dueFor.value = [asset] } },
		{ label: t('deliver', 'Print Review Record'), icon: printIcon, group: 'review', action: () => router.push(`/versions/${newest.id}/record`) },
		asset.manages && asset.filesWrite && { label: t('deliver', 'Upload a new Version'), icon: newVersionIcon, group: 'media', action: () => pickVersion(asset) },
		asset.manages && { label: t('deliver', 'Manage Versions'), icon: stackIcon, group: 'media', action: () => { managing.value = asset.id } },
		asset.manages && newest.processingFailed && { label: t('deliver', 'Process again'), icon: retryIcon, group: 'media', action: () => processAgain([asset]) },
		...missingEntries(asset).map((item) => ({ ...item, group: 'media' })),
		asset.manages && newest.takesProxy && newest.url && !uploads.proxies[newest.id] && { label: t('deliver', 'Upload Proxy…'), icon: uploadProxyIcon, group: 'media', action: () => pickProxy(newest) },
		asset.manages && newest.proxyHandedIn && !uploads.proxies[newest.id] && { label: t('deliver', 'Remove Proxy'), icon: removeProxyIcon, group: 'media', action: () => dropHandedIn(newest) },
		asset.manages && asset.filesWrite && newest.url && newest.mimeType?.startsWith('video/') && { label: t('deliver', 'Add Captions…'), icon: captionsIcon, group: 'media', action: () => { captionsFor.value = newest } },
		...(newest.url ? fileItems(newest.url, newest.name, newest.fileId, asset.manages && asset.filesWrite) : []),
		{
			label: t('deliver', 'Show in Files'),
			icon: filesIcon,
			group: 'file',
			href: generateUrl('/apps/files/files/{fileId}', { fileId: newest.fileId }) + '?' + new URLSearchParams({ dir, opendetails: 'true' }),
		},
		asset.manages && { label: t('deliver', 'Move to Project…'), icon: moveIcon, group: 'file', action: () => openAssign([asset]) },
		canSelect(asset, selected.value, tickedMissing.value) && { label: t('deliver', 'Select'), icon: selectIcon, group: 'file', action: () => select(asset) },
		...dangerItems([asset], { removes: asset.manages, deletes: asset.manages && asset.filesWrite }),
	]
}

/**
 * Removing and deleting, each saying what becomes of the files, as both are
 * red and look alike otherwise
 *
 * @param {object[]} assets - the Assets they act on
 * @param {{removes: boolean, deletes: boolean}} may - whether this Member may remove them, and delete their files
 * @return {Array<object|false>} the menu entries
 */
function dangerItems(assets, { removes, deletes }) {
	return [
		removes && {
			label: project.value.none ? t('deliver', 'Remove from Deliver') : t('deliver', 'Remove from Project'),
			description: t('deliver', 'Deletes the Comments, keeps the files'),
			icon: removeIcon,
			danger: true,
			action: () => remove(assets),
		},
		deletes && {
			label: t('deliver', 'Delete'),
			description: t('deliver', 'Moves the files to the trash; restore from Deleted Assets'),
			icon: deleteIcon,
			danger: true,
			action: () => deleteFiles(assets),
		},
	]
}

/**
 * A Review Link for this Asset alone, or the Asset added to one the Project
 * has (#310): for a Member with Share, where Files lets them share its file
 *
 * @param {object} asset - an Asset
 * @return {object[]} the menu entries
 */
function shareItems(asset) {
	if (!canShare.value || !asset.versions[0].url) {
		return []
	}
	if (asset.offLinks) {
		return [{ label: t('deliver', 'New Review Link'), description: t('deliver', 'Files does not let you share this file'), icon: newLinkIcon, group: 'review', disabled: true }]
	}
	const links = projectLinks.value?.links ?? []
	return [
		{ label: t('deliver', 'New Review Link'), icon: newLinkIcon, group: 'review', action: () => newLinkFor(asset) },
		links.length > 0 && {
			label: t('deliver', 'Add to a Review Link…'),
			icon: addToLinkIcon,
			key: 'add-to-link',
			items: linkChoices(links, asset.id).map((choice) => ({
				label: choice.title,
				key: 'link-' + choice.link.id,
				description: choice.why ?? (choice.link.live ? null : t('deliver', 'Paused or expired')),
				icon: !choice.link.live ? pausedIcon : choice.link.assetIds === null ? projectWideIcon : pickedIcon,
				disabled: !choice.adds,
				action: () => addTo(choice, asset),
			})),
		},
	].filter(Boolean)
}

/**
 * Makes a live Review Link that shows only this Asset and opens its settings (#310)
 *
 * @param {object} asset - an Asset
 */
async function newLinkFor(asset) {
	error.value = null
	try {
		const created = await createReviewLink(props.id, [asset.id])
		await store.fetchLinks(props.id)
		linkOpen.value = projectLinks.value?.links.find((link) => link.token === created.token) ?? { ...created, title: asset.name }
	} catch (e) {
		error.value = errorMessage(e)
	}
}

/**
 * @param {{link: object, title: string}} choice - a Review Link that shows picked Assets, not this one
 * @param {object} asset - the Asset to add to it
 */
async function addTo(choice, asset) {
	error.value = null
	try {
		await addToLink(props.id, choice.link, asset.id)
		showSuccess(t('deliver', 'Added to "{link}"', { link: choice.title }))
	} catch (e) {
		error.value = errorMessage(e)
	}
	await store.fetchLinks(props.id)
}

/** Switches and invitations made in the link's settings show in the navigation */
function closeLink() {
	linkOpen.value = null
	store.fetchLinks(props.id)
}

/**
 * Only what applies to each ticked Asset on its own; opening, comparing,
 * Versions and the file of one Asset stay on its own menu
 *
 * @param {boolean} waited - whether the menu has been open for as long as it waits for checks
 * @return {Array<object|false>} the menu of the ticked Assets
 */
function selectionItems(waited = false) {
	const assets = project.value.assets.filter((asset) => selected.value.includes(asset.id))
	// Of Missing Assets, only their review data is left to go
	if (tickedMissing.value) {
		return [
			{ label: t('deliver', 'Clear the selection'), icon: clearIcon, action: () => { selected.value = [] } },
			{ label: t('deliver', 'Delete'), icon: deleteIcon, danger: true, action: () => deleteFiles(assets) },
		]
	}
	const failed = assets.filter((asset) => asset.versions[0].processingFailed)
	const checks = assets.filter((asset) => lacksDerivedMedia(asset)).map((asset) => ({ asset, check: checkOf(asset.versions[0]) }))
	// Those ticked before and no longer wait behind them
	checkQueued.first(checks.map(({ asset }) => checkKey(asset.versions[0])))
	return [
		failed.length > 0 && { label: t('deliver', 'Process again'), icon: retryIcon, action: () => processAgain(failed) },
		missingOfSeveral(checks, waited),
		{ label: t('deliver', 'Set a Due Date'), icon: dueIcon, action: () => { dueFor.value = assets } },
		{ label: t('deliver', 'Move to Project…'), icon: moveIcon, action: () => openAssign(assets) },
		{ label: t('deliver', 'Clear the selection'), icon: clearIcon, action: () => { selected.value = [] } },
		...dangerItems(assets, { removes: true, deletes: true }),
	]
}

/**
 * @param {object} asset - the Asset the next Version is for
 */
function pickVersion(asset) {
	stackOn.value = asset
	// Set before the click: the next Version is the same kind of media
	versionInput.value.accept = acceptFor(asset.versions[0]?.mimeType)
	versionInput.value.click()
}

/**
 * Uploads the picked file next to the Asset's newest Version and stacks it on top (story 17)
 *
 * @param {Event} event - the file input's change event
 */
function uploadStacked(event) {
	const file = event.target.files?.[0]
	event.target.value = ''
	if (file && stackOn.value) {
		uploads.add([file], { folderUrl: davFolder(stackOn.value.path), projectId: project.value.id, assetId: stackOn.value.id, versions: stackOn.value.versions })
	}
}

/**
 * Makes the derived media of the newest Versions again after they failed (story 140)
 *
 * @param {object[]} assets - Assets whose newest Version failed
 */
function processAgain(assets) {
	return forEach(assets, (asset) => regenerateVersion(asset.versions[0].id))
}

/**
 * @param {string|null} dueDate - the new Due Date of the Assets in dueFor, or null
 */
function setDue(dueDate) {
	return forEach(dueFor.value, (asset) => updateAsset(asset.id, { dueDate }))
}

/**
 * Removes Assets with their Comments and Versions; the files stay, and Auto Intake leaves them out (stories 4 and 132)
 *
 * @param {object[]} assets - the Assets to remove
 */
async function remove(assets) {
	const confirmed = await confirmRemoval(
		project.value.none
			? n('deliver', 'Remove this Asset from Deliver?', 'Remove %n Assets from Deliver?', assets.length)
			: n('deliver', 'Remove this Asset from the Project?', 'Remove %n Assets from the Project?', assets.length),
		n('deliver', 'Its Comments and Versions are deleted. The files themselves stay untouched.', 'Their Comments and Versions are deleted. The files themselves stay untouched.', assets.length),
		t('deliver', 'Remove'),
	)
	if (confirmed) {
		await forEach(assets, (asset) => disableAsset(asset.id))
	}
}

/**
 * Deletes Assets with their files: the files go to the trash of Files, the
 * Assets to Deleted Assets instead of turning Missing (stories 141 and 202)
 *
 * @param {object[]} assets - the Assets to delete
 */
async function deleteFiles(assets) {
	const confirmed = await confirmRemoval(
		n('deliver', 'Delete this Asset?', 'Delete %n Assets?', assets.length),
		assets.every(allMissing)
			? n('deliver', 'Its files are in the trash of Files already. It goes to Deleted Assets at the end of this page, from where it can be restored with its Comments until it is deleted for good.', 'Their files are in the trash of Files already. They go to Deleted Assets at the end of this page, from where they can be restored with their Comments until they are deleted for good.', assets.length)
			: n('deliver', 'The files of all its Versions go to the trash of Files. It goes to Deleted Assets at the end of this page, from where it can be restored with its files and Comments until it is deleted for good.', 'The files of all their Versions go to the trash of Files. They go to Deleted Assets at the end of this page, from where they can be restored with their files and Comments until they are deleted for good.', assets.length),
		t('deliver', 'Delete'),
	)
	if (confirmed) {
		await forEach(assets, (asset) => deleteAsset(asset.id))
	}
}

/**
 * A drop uploads at once, with the card in the corner (story 134)
 *
 * @param {DragEvent} event - the drop
 */
function dropped(event) {
	dragDepth.value = 0
	if (uploads.target) {
		uploads.add([...(event.dataTransfer?.files ?? [])], uploads.target)
	}
}
</script>

<template>
	<div
		class="deliver-project"
		:class="{ 'deliver-project--dragging': dragDepth > 0 && canUpload }"
		@dragenter.prevent="dragDepth++"
		@dragleave="dragDepth--"
		@dragover.prevent
		@drop.prevent="dropped">
		<div v-if="dragDepth > 0 && canUpload" class="deliver-project__drop">
			{{ folder
				? t('deliver', 'Drop files to upload them into {folder}', { folder })
				: t('deliver', 'Drop files to upload them into the Project') }}
		</div>
		<NcNoteCard v-if="error" class="deliver-project__error" type="error">
			<div class="deliver-project__error-row">
				<span>{{ error }}</span>
				<NcButton
					v-if="project"
					variant="tertiary"
					size="small"
					:aria-label="t('deliver', 'Close')"
					:title="t('deliver', 'Close')"
					@click="error = null">
					<template #icon>
						<NcIconSvgWrapper :svg="closeIcon" :size="18" />
					</template>
				</NcButton>
			</div>
		</NcNoteCard>
		<NcEmptyContent v-if="!project && !error" :name="t('deliver', 'Loading Project…')">
			<template #icon>
				<NcLoadingIcon />
			</template>
		</NcEmptyContent>
		<template v-else-if="project">
			<div class="deliver-project__head">
				<NcButton
					variant="tertiary"
					to="/"
					:aria-label="t('deliver', 'All Projects')"
					:title="t('deliver', 'All Projects')">
					<template #icon>
						<NcIconSvgWrapper :svg="backIcon" />
					</template>
				</NcButton>
				<h2>
					{{ project.name }}<template v-if="folder">
						<span class="deliver-project__path"> / {{ folder.replace(/^\//, '') }}</span>
					</template>
				</h2>
				<span class="deliver-project__spacer" />
				<NcButton
					v-if="isMobile && project.assets.length"
					variant="tertiary"
					:pressed="searchOpen || query !== ''"
					:aria-label="t('deliver', 'Find an Asset')"
					@click="searchOpen = !searchOpen">
					<template #icon>
						<NcIconSvgWrapper :svg="searchIcon" />
					</template>
				</NcButton>
				<NcTextField
					v-else-if="project.assets.length"
					ref="searchBox"
					v-model="query"
					class="deliver-project__search"
					:label="t('deliver', 'Find an Asset')"
					type="search"
					:showTrailingButton="query !== ''"
					@trailingButtonClick="query = ''" />
				<NcButton
					v-if="canUpload"
					:variant="isMobile ? 'tertiary' : 'secondary'"
					:aria-label="t('deliver', 'Upload')"
					@click="uploads.expanded = true">
					<template #icon>
						<NcIconSvgWrapper :svg="uploadIcon" />
					</template>
					<template v-if="!isMobile">
						{{ t('deliver', 'Upload') }}
					</template>
				</NcButton>
				<NcButton
					v-if="!project.none"
					variant="tertiary"
					:aria-label="t('deliver', 'Project settings')"
					:title="t('deliver', 'Project settings')"
					@click="settingsOpen = true">
					<template #icon>
						<NcIconSvgWrapper :svg="settingsIcon" />
					</template>
				</NcButton>
			</div>
			<NcNoteCard v-if="project.archivedAt" type="info">
				<div class="deliver-project__archived">
					<span>{{ t('deliver', 'Archived on {date} by {name}', { date: day(project.archivedAt), name: project.archivedBy }) }}</span>
					<NcButton v-if="project.unarchives" @click="unarchive">
						{{ t('deliver', 'Unarchive') }}
					</NcButton>
				</div>
			</NcNoteCard>
			<OutdatedProxies v-else :project="project" @error="error = $event" />
			<NcTextField
				v-if="isMobile && (searchOpen || query !== '')"
				ref="searchBox"
				v-model="query"
				:label="t('deliver', 'Find an Asset')"
				type="search"
				:showTrailingButton="query !== ''"
				@trailingButtonClick="query = ''; searchOpen = false" />
			<FilterBar
				v-if="project.assets.length"
				v-model:filter="filter"
				v-model:sort="sort"
				:filters="filters"
				:sorts="SORT_OPTIONS">
				<template #start>
					<!-- Ticked while any Asset is: a click clears the selection, otherwise it ticks every card on screen that may be changed -->
					<input
						v-if="selectable.length"
						class="deliver-project__select-all"
						type="checkbox"
						:checked="selected.length > 0"
						:aria-label="selected.length ? t('deliver', 'Clear the selection') : t('deliver', 'Select all')"
						:title="selected.length ? t('deliver', 'Clear the selection') : t('deliver', 'Select all')"
						@change="selected = selected.length ? [] : selectable.map((asset) => asset.id)">
					<NcButton
						variant="tertiary"
						:pressed="layout === 'flat'"
						:aria-label="t('deliver', 'Show every Asset without folders')"
						:title="t('deliver', 'Show every Asset without folders')"
						@click="layout = layout === 'flat' ? 'folders' : 'flat'">
						<template #icon>
							<NcIconSvgWrapper :svg="flatIcon" />
						</template>
					</NcButton>
					<LayoutSwitch v-model="look" v-model:options="gridOptions" />
				</template>
			</FilterBar>
			<NcNoteCard v-if="offLinks" type="warning">
				{{ n('deliver', '%n Asset is not on your Review Links: Files does not let you share its file. On an external storage, an admin switches on "Enable sharing" for it.', '%n Assets are not on your Review Links: Files does not let you share their files. On an external storage, an admin switches on "Enable sharing" for it.', offLinks) }}
			</NcNoteCard>
			<NcEmptyContent
				v-if="project.assets.length && shown.length === 0"
				:name="t('deliver', 'No Asset fits')" />
			<NcEmptyContent
				v-if="project.assets.length === 0"
				:name="t('deliver', 'No Assets yet')"
				:description="project.autoIntake
					? t('deliver', 'Every video or audio file placed in this folder becomes an Asset.')
					: project.path
						? t('deliver', 'Enable files for review in the Deliver tab of the Files sidebar.')
						: t('deliver', 'Add files to this Project in the Deliver tab of the Files sidebar, wherever they lie.')" />
			<div v-if="browsing && level.folders.length" class="deliver-project__group deliver-project__folders">
				<button
					v-if="foldersCollapsed"
					type="button"
					class="deliver-project__folders-toggle"
					:aria-expanded="foldersExpanded"
					@click="foldersExpanded = !foldersExpanded">
					<NcIconSvgWrapper :svg="folderIcon" :size="20" />
					<span class="deliver-project__folders-label">{{ n('deliver', '%n folder', '%n folders', level.folders.length) }}</span>
					<NcIconSvgWrapper :svg="foldersExpanded ? chevronDownIcon : chevronRightIcon" :size="20" />
				</button>
				<ul
					v-if="!foldersCollapsed || foldersExpanded"
					class="deliver-project__grid"
					:class="gridClasses"
					:style="cardsStyle">
					<li v-for="sub in level.folders" :key="sub.path">
						<button type="button" class="deliver-project__folder-card" @click="folder = sub.path">
							<NcIconSvgWrapper :svg="folderIcon" :size="32" />
							<NameText
								class="deliver-project__folder-name"
								:name="sub.name"
								:lines="look === 'list' ? 2 : gridOptions.titleLines"
								:title="sub.name" />
							<span class="deliver-project__folder-count">{{ n('deliver', '%n Asset', '%n Assets', sub.count) }}</span>
						</button>
					</li>
				</ul>
			</div>
			<section v-for="group in groups" :key="group.path" class="deliver-project__group">
				<h3 v-if="group.path !== folder" class="deliver-project__folder">
					<NcIconSvgWrapper :svg="folderIcon" :size="20" />
					{{ group.path }}
				</h3>
				<ul class="deliver-project__grid" :class="gridClasses" :style="cardsStyle">
					<AssetCard
						v-for="asset in group.assets"
						:key="asset.id"
						:asset="asset"
						:candidates="suggestions.get(asset.id) ?? []"
						:manages="asset.manages"
						:selected="selected.includes(asset.id)"
						:selecting="selected.length > 0"
						:locked="tickedMissing !== null && tickedMissing !== allMissing(asset)"
						:offLinks="offLinks > 0 && asset.offLinks"
						:list="look === 'list'"
						:fit="stillFit"
						:titleLines="gridOptions.titleLines"
						:hideInfo="!gridOptions.info"
						@select="toggle(asset, $event)"
						@pick="pick(asset, $event)"
						@stack="accept"
						@versions="managing = $event.id"
						@contextmenu.prevent="openMenu($event, asset)"
						@menu="openMenu($event, asset)" />
				</ul>
			</section>
			<section v-if="notUpForReview.length" class="deliver-project__group">
				<h3 class="deliver-project__folder deliver-project__not-up-head">
					<NcIconSvgWrapper :svg="notUpIcon" :size="20" />
					{{ t('deliver', 'Not up for review') }}
				</h3>
				<ul class="deliver-project__grid" :class="gridClasses" :style="cardsStyle">
					<NotUpForReviewCard
						v-for="file in notUpForReview"
						:key="file.fileId"
						:file="file"
						:where="file.path ? file.path : project.name"
						:canAdd="file.canAdd"
						:adding="adding.has(file.fileId)"
						:list="look === 'list'"
						:titleLines="gridOptions.titleLines"
						:hideInfo="!gridOptions.info"
						@add="add(file)"
						@contextmenu.prevent="openFileMenu($event, file)"
						@menu="openFileMenu($event, file)" />
				</ul>
			</section>
			<!-- Where a Member looks right after deleting one: the end of the Assets, as Deleted Projects end the Project list -->
			<NcButton
				v-if="project.deletedAssets"
				class="deliver-project__deleted"
				variant="tertiary"
				@click="deletedOpen = true">
				<template #icon>
					<NcIconSvgWrapper :svg="restoreIcon" />
				</template>
				{{ t('deliver', 'Deleted Assets ({count})', { count: project.deletedAssets }) }}
			</NcButton>
			<DeletedAssetsDialog
				v-if="deletedOpen"
				:project="project"
				@changed="store.fetch(props.id).catch(() => {})"
				@close="deletedOpen = false" />
			<input
				ref="versionInput"
				type="file"
				accept="video/*,audio/*,image/*"
				hidden
				@change="uploadStacked">
			<input
				ref="proxyInput"
				type="file"
				accept="video/mp4"
				hidden
				@change="uploadProxy">
			<input
				ref="originalInput"
				type="file"
				accept="video/*,audio/*"
				hidden
				@change="uploadOriginal">
			<ContextMenu
				v-if="menu"
				v-bind="menu"
				@close="menu = null" />
			<DeliverDialog
				v-if="managed"
				sheet
				:name="t('deliver', 'Versions of {asset}', { asset: managed.name })"
				size="normal"
				@closing="managing = null">
				<VersionStack
					class="deliver-project__stack"
					:versions="managed.versions"
					:assetId="managed.id"
					:folderUrl="davFolder(managed.path)"
					:missingOf="(version) => missingEntries(managed, version)"
					:problem="error"
					@menu="forgetUnread"
					@open="router.push(`/versions/${$event}`)"
					@changed="store.fetch(props.id)" />
			</DeliverDialog>
			<DeliverDialog
				v-if="assigning"
				sheet
				:name="assigning.length === 1
					? t('deliver', 'Move {asset} to another Project', { asset: assigning[0].name })
					: n('deliver', 'Move %n Asset to another Project', 'Move %n Assets to another Project', assigning.length)"
				size="small"
				@closing="assigning = null">
				<p class="deliver-project__hint">
					{{ t('deliver', 'Its Versions and Comments go along. The files stay where they are.') }}
				</p>
				<NcSelect
					v-model="assignTo"
					:inputLabel="t('deliver', 'Project')"
					:options="assignOptions"
					:clearable="false" />
				<template #actions>
					<NcButton variant="primary" :disabled="!assignTo" @click="assign">
						{{ t('deliver', 'Move') }}
					</NcButton>
				</template>
			</DeliverDialog>
			<DeliverDialog
				v-if="stackingFile"
				sheet
				:name="t('deliver', 'Add {file} as a new Version', { file: stackingFile.name })"
				size="small"
				@closing="stackingFile = null">
				<p class="deliver-project__hint">
					{{ t('deliver', 'It goes on top of the Asset\'s Version Stack.') }}
				</p>
				<NcSelect
					v-model="stackTarget"
					:inputLabel="t('deliver', 'Asset')"
					:options="stackOptions"
					:clearable="false" />
				<template #actions>
					<NcButton variant="primary" :disabled="!stackTarget" @click="addAsVersion">
						{{ t('deliver', 'Add') }}
					</NcButton>
				</template>
			</DeliverDialog>
			<RenameDialog
				v-if="renaming"
				:name="renaming.name"
				@rename="rename"
				@close="renaming = null" />
			<ReviewLinkDialog
				v-if="linkOpen"
				:link="linkOpen"
				:assets="project.assets"
				:people="projectLinks?.reviewers ?? []"
				:canMail="projectLinks?.canMail ?? false"
				@update="linkOpen = { ...linkOpen, ...$event }"
				@deleted="closeLink"
				@close="closeLink" />
			<CaptionsDialog
				v-if="captionsFor"
				:version="captionsFor"
				@close="captionsFor = null" />
			<DueDateDialog
				v-if="dueFor"
				:modelValue="dueFor.length === 1 ? dueFor[0].dueDate : null"
				@update:modelValue="setDue"
				@close="dueFor = null" />
			<ProjectSettingsDialog
				v-if="settingsOpen"
				:project="project"
				@close="settingsOpen = false" />
		</template>
	</div>
</template>

<style scoped>
.deliver-project__stack {
	padding-bottom: calc(4 * var(--default-grid-baseline));
}

.deliver-project {
	position: relative;
	min-height: 100%;
	display: flex;
	flex-direction: column;
	gap: calc(4 * var(--default-grid-baseline));
	padding: 0 calc(4 * var(--default-grid-baseline)) calc(6 * var(--default-grid-baseline));
}

/* In sight wherever the Project is scrolled: a menu far down may be what failed. Opaque, as the cards pass under it */
.deliver-project > .deliver-project__error {
	position: sticky;
	top: calc(2 * var(--default-grid-baseline));
	z-index: 5;
	/* Beside the button of the navigation, as the head */
	margin-inline-start: var(--default-clickable-area);
}

.deliver-project__archived {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline)) calc(4 * var(--default-grid-baseline));
}

.deliver-project__error-row {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: calc(2 * var(--default-grid-baseline));
}

.deliver-project__select-all {
	width: 20px;
	height: 20px;
	min-height: 0;
	margin: 0 calc(2 * var(--default-grid-baseline));
	cursor: pointer;
	accent-color: var(--color-primary-element);
}

/* One row next to the navigation toggle, which sits in the top left corner */
.deliver-project__head {
	display: flex;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
	min-height: calc(var(--default-clickable-area) + 4 * var(--default-grid-baseline));
	padding-inline-start: var(--default-clickable-area);
	border-bottom: 1px solid var(--color-border);
}

.deliver-project__path {
	color: var(--color-text-maxcontrast);
	font-weight: normal;
}

.deliver-project__head h2 {
	min-width: 0;
	margin: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-size: 20px;
}

.deliver-project__drop {
	position: absolute;
	inset: calc(2 * var(--default-grid-baseline));
	z-index: 10;
	display: flex;
	align-items: center;
	justify-content: center;
	border: 2px dashed var(--color-primary-element);
	border-radius: var(--border-radius-large);
	background: rgba(var(--color-main-background-rgb), 0.85);
	font-size: 18px;
	font-weight: bold;
	/* The counter on the view decides, not this layer */
	pointer-events: none;
}

.deliver-project__search {
	width: 200px !important;
	flex: none;
}

.deliver-project__spacer {
	flex: 1;
}

.deliver-project__folder {
	display: flex;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
	margin: 0 0 calc(2 * var(--default-grid-baseline));
	padding-bottom: calc(2 * var(--default-grid-baseline));
	border-bottom: 1px solid var(--color-border);
	font-size: 16px;
}

/* Nextcloud's global button style would give it a minimum height, padding and a background on hover */
.deliver-project__folder-card,
.deliver-project__folder-card:hover {
	display: flex;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
	width: 100%;
	/* As tall as a neighbour whose name takes two lines */
	height: 100%;
	min-height: 0;
	margin: 0;
	padding: calc(3 * var(--default-grid-baseline));
	border: 1px solid var(--color-border);
	border-radius: var(--border-radius-large);
	background: var(--color-main-background);
	color: var(--color-main-text);
	text-align: start;
	cursor: pointer;
}

.deliver-project__folder-card:hover,
.deliver-project__folder-card:focus-visible {
	border-color: var(--color-primary-element);
}

/* As an Asset's name: two lines, smaller */
.deliver-project__folder-name {
	flex: 1;
	min-width: 0;
	font-size: var(--font-size-small, 13px);
	font-weight: bold;
}

.deliver-project__folder-count {
	color: var(--color-text-maxcontrast);
	font-size: var(--font-size-small, 13px);
}

.deliver-project__folders {
	display: flex;
	flex-direction: column;
	gap: calc(2 * var(--default-grid-baseline));
}

.deliver-project__folders-toggle,
.deliver-project__folders-toggle:hover {
	display: flex;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
	width: 100%;
	min-height: var(--default-clickable-area);
	margin: 0;
	padding: calc(2 * var(--default-grid-baseline)) calc(3 * var(--default-grid-baseline));
	border: 1px solid var(--color-border);
	border-radius: var(--border-radius-large);
	background: var(--color-main-background);
	color: var(--color-main-text);
	font-weight: bold;
	text-align: start;
	cursor: pointer;
}

.deliver-project__folders-toggle:hover,
.deliver-project__folders-toggle:focus-visible {
	border-color: var(--color-primary-element);
}

.deliver-project__folders-label {
	flex: 1;
}

.deliver-project__grid {
	--gap: calc(2 * var(--default-grid-baseline));
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(min(220px, calc(50% - var(--gap) / 2)), 1fr));
	gap: var(--gap);
}

.deliver-project__grid--s {
	grid-template-columns: repeat(auto-fill, minmax(min(160px, calc((100% - 2 * var(--gap) - 1px) / 3)), 1fr));
}

.deliver-project__grid--l {
	grid-template-columns: repeat(auto-fill, minmax(min(320px, 100%), 1fr));
}

.deliver-project__grid--list {
	grid-template-columns: minmax(0, 1fr);
	gap: 0;
}

.deliver-project__grid--list > li {
	border-bottom: 1px solid var(--color-border);
}

.deliver-project__grid--list .deliver-project__folder-card {
	border-width: 0;
	border-radius: var(--border-radius-large);
	padding-block: var(--default-grid-baseline);
	min-height: calc(var(--default-clickable-area) + 2 * var(--default-grid-baseline));
}

.deliver-project__deleted {
	align-self: flex-start;
}

.deliver-project__hint {
	margin-bottom: calc(2 * var(--default-grid-baseline));
	color: var(--color-text-maxcontrast);
}

.deliver-project__not-up-head {
	color: var(--color-text-maxcontrast);
}
</style>

<style scoped src="../components/card.css"></style>
