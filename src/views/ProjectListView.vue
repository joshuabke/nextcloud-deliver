<script setup>
import archiveIcon from '@mdi/svg/svg/archive-arrow-down-outline.svg?raw'
import muteIcon from '@mdi/svg/svg/bell-off-outline.svg?raw'
import unmuteIcon from '@mdi/svg/svg/bell-outline.svg?raw'
import settingsIcon from '@mdi/svg/svg/cog-outline.svg?raw'
import removeIcon from '@mdi/svg/svg/delete-outline.svg?raw'
import restoreIcon from '@mdi/svg/svg/delete-restore.svg?raw'
import filesIcon from '@mdi/svg/svg/folder-outline.svg?raw'
import icon from '@mdi/svg/svg/folder-play-outline.svg?raw'
import noProjectIcon from '@mdi/svg/svg/inbox-outline.svg?raw'
import remakeIcon from '@mdi/svg/svg/movie-cog-outline.svg?raw'
import openIcon from '@mdi/svg/svg/open-in-app.svg?raw'
import projectIcon from '@mdi/svg/svg/play-box-multiple-outline.svg?raw'
import addIcon from '@mdi/svg/svg/plus.svg?raw'
import { FilePickerType, getFilePickerBuilder } from '@nextcloud/dialogs'
import { loadState } from '@nextcloud/initial-state'
import { generateUrl } from '@nextcloud/router'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcCheckboxRadioSwitch from '@nextcloud/vue/components/NcCheckboxRadioSwitch'
import NcEmptyContent from '@nextcloud/vue/components/NcEmptyContent'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcLoadingIcon from '@nextcloud/vue/components/NcLoadingIcon'
import NcNoteCard from '@nextcloud/vue/components/NcNoteCard'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import ArchivedProjects from '../components/ArchivedProjects.vue'
import ContextMenu from '../components/ContextMenu.vue'
import DeletedAssetsDialog from '../components/DeletedAssetsDialog.vue'
import DeletedProjects from '../components/DeletedProjects.vue'
import DeliverDialog from '../components/DeliverDialog.vue'
import FilterBar from '../components/FilterBar.vue'
import LayoutSwitch from '../components/LayoutSwitch.vue'
import ProjectCard from '../components/ProjectCard.vue'
import ProjectSettingsDialog from '../components/ProjectSettingsDialog.vue'
import SearchResults from '../components/SearchResults.vue'
import { errorMessage, makeFolder } from '../api.js'
import { orDeletedProject } from '../composables/deletedProject.js'
import { useHotkeys } from '../composables/hotkeys.js'
import { useGridOptions, useLayout } from '../composables/layout.js'
import { useQuery } from '../composables/query.js'
import { useSearch } from '../composables/search.js'
import { confirmArchive, confirmProjectRemoval } from '../confirm.js'
import { FILTER_LABELS, PROJECT_FILTERS, projectPasses, SORT_OPTIONS, sortProjects, SORTS } from '../lib/filters.js'
import { projectDir } from '../lib/folders.js'
import { n, t } from '../lib/l10n.js'
import { gridStyle, mediaFit, PROJECT_LIST } from '../lib/listView.js'
import { searchable } from '../lib/search.js'
import { useProjectsStore } from '../store/projects.js'

const store = useProjectsStore()
const router = useRouter()
const error = ref(null)
/** The Project whose settings are open */
const settings = ref(null)
/** The Deleted Projects under the list, told when one more is deleted */
const deleted = ref(null)
/** The Project whose Deleted Assets are open (story 202) */
const deletedAssetsOf = ref(null)
// Every visit shows the news as they are now
store.fetchAll()

const filter = useQuery('filter', PROJECT_FILTERS, 'all')
const sort = useQuery('sort', SORTS, 'activity')
const query = useQuery('q', null, '')
/** From two characters on, the search across all Projects takes the place of the tiles (story 198); in the address, so the way back from a hit finds it again */
const found = useSearch(query)
const searching = computed(() => searchable(query.value))
const searchBox = ref(null)
// / puts the cursor into the search (#391)
useHotkeys({
	search: () => {
		const field = searchBox.value?.$el?.querySelector('input')
		if (!field) {
			return false
		}
		field.focus()
	},
})
/** Cards or compact rows and the cards' display options, remembered in this browser for the Project list */
const look = useLayout(() => PROJECT_LIST)
const gridOptions = useGridOptions(() => PROJECT_LIST)
// Without a Project there is nothing to show either way, nor the switch: the two tiles stand as they always did
const cardsStyle = computed(() => look.value === 'grid' && store.projects.length ? gridStyle(gridOptions.value) : undefined)
const gridClasses = computed(() => store.projects.length ? `deliver-projects__grid--${look.value === 'list' ? 'list' : gridOptions.value.size}` : undefined)
const filters = computed(() => PROJECT_FILTERS.map((id) => ({
	id,
	label: FILTER_LABELS[id],
	count: store.projects.filter((project) => projectPasses(project, id)).length,
})))
const projects = computed(() => sortProjects(
	store.projects.filter((project) => projectPasses(project, filter.value)
		&& project.name.toLocaleLowerCase().includes(query.value.trim().toLocaleLowerCase())),
	sort.value,
))

/** The right-click menu: where, and for which Project */
const menu = ref(null)

/**
 * @param {{clientX: number, clientY: number}} event - the right click, the long press or the menu button
 * @param {object} project - the Project under it
 */
function openMenu(event, project) {
	menu.value = {
		x: event.clientX,
		y: event.clientY,
		// A phone's sheet names the Project above its menu, as its card shows it
		head: {
			name: project.name,
			icon: project.none ? noProjectIcon : project.folderId ? icon : projectIcon,
			line: n('deliver', '%n Asset', '%n Assets', project.activity.assets),
			timestamp: project.activity.lastActivity,
		},
		items: [
			!project.none && { label: t('deliver', 'Project settings'), icon: settingsIcon, action: () => { settings.value = project } },
			{ label: t('deliver', 'Open'), icon: openIcon, action: () => router.push(`/projects/${project.id}`) },
			project.muted
				? { label: t('deliver', 'Notify me again'), icon: unmuteIcon, action: () => save(project, { muted: false }) }
				: { label: t('deliver', 'Mute notifications'), icon: muteIcon, action: () => save(project, { muted: true }) },
			project.path && { label: t('deliver', 'Open in Files'), icon: filesIcon, href: generateUrl('/apps/files/') + '?' + new URLSearchParams({ dir: projectDir(project.path) }) },
			project.deletedAssets > 0 && { label: t('deliver', 'Deleted Assets ({count})', { count: project.deletedAssets }), icon: restoreIcon, action: () => { deletedAssetsOf.value = project } },
			project.keptOutdated && { label: t('deliver', 'Make old Proxies again…'), icon: remakeIcon, action: () => askAgain(project) },
			project.manages && { label: t('deliver', 'Archive Project'), icon: archiveIcon, action: () => archive(project) },
			project.manages && { label: t('deliver', 'Delete Project'), icon: removeIcon, danger: true, action: () => remove(project) },
		].filter(Boolean),
	}
}

/**
 * @param {object} project - the Project to change
 * @param {object} fields - its new settings
 */
async function save(project, fields) {
	try {
		await store.save(project.id, fields)
	} catch (e) {
		error.value = errorMessage(e)
	}
}

/**
 * @param {object} project - the Project whose Outdated Proxies were left as they are; opened, it asks about them again (OutdatedProxies)
 */
async function askAgain(project) {
	await save(project, { keepOutdated: false })
	router.push(`/projects/${project.id}`)
}

/**
 * Deletes the Project after asking: it goes to Deleted Projects (story 9)
 *
 * @param {object} project - the Project to remove
 */
async function remove(project) {
	const options = await confirmProjectRemoval(project)
	if (options) {
		try {
			await store.remove(project.id, options)
			await deleted.value?.load()
		} catch (e) {
			error.value = errorMessage(e)
		}
	}
}

/**
 * @param {object} project - the Project to archive, after asking (ADR 0024)
 */
async function archive(project) {
	const options = await confirmArchive(project)
	if (options) {
		try {
			await store.archive(project.id, options)
		} catch (e) {
			error.value = errorMessage(e)
		}
	}
}

/** The name of a new Project, while its dialog is open */
const naming = ref(null)
/** Whether the new Project gets a folder of its own, named after it, for uploads to go to (story 98) */
const ownFolder = ref(true)
/** Where that folder goes, from the Member's home: the admin's default place, /Deliver unless set otherwise */
const parent = ref(loadState('deliver', 'projectFolder', '/Deliver'))
const folderPath = computed(() => `${parent.value.replace(/\/$/, '')}/${naming.value?.trim() ?? ''}`)

/** Picks the folder the new Project's folder goes into */
async function pickParent() {
	try {
		const [folder] = await getFilePickerBuilder(t('deliver', 'Where the folder of the new Project goes'))
			.setMultiSelect(false)
			.allowDirectories(true)
			.setMimeTypeFilter(['httpd/unix-directory'])
			.setType(FilePickerType.Choose)
			.build()
			.pickNodes()
		parent.value = folder.path || '/'
	} catch {
		// Closed without a choice
	}
}

/**
 * A Project with a new folder of its own, which makes it a Folder Project; or
 * one by name alone, which collects files from anywhere without moving them
 * and has nowhere to upload to (ADR 0009)
 */
async function createNamed() {
	error.value = null
	try {
		// A Deleted Project around the new folder offers itself back first (story 149)
		const project = ownFolder.value
			? await orDeletedProject(async () => store.create(await makeFolder(folderPath.value)))
			: await store.createNamed(naming.value)
		naming.value = null
		if (project) {
			router.push(`/projects/${project.id}`)
		} else {
			await Promise.all([store.fetchAll(), deleted.value?.load()])
		}
	} catch (e) {
		error.value = errorMessage(e)
	}
}

/** Picks a folder, or makes one, and turns it into a Folder Project with Auto Intake (story 98) */
async function create() {
	error.value = null
	let folder
	try {
		[folder] = await getFilePickerBuilder(t('deliver', 'Pick the folder for the new Project'))
			.setMultiSelect(false)
			.allowDirectories(true)
			.setMimeTypeFilter(['httpd/unix-directory'])
			.setType(FilePickerType.Choose)
			.build()
			.pickNodes()
	} catch {
		// Closed without a choice
		return
	}
	try {
		// A folder whose Project is deleted offers that one back first (story 149)
		const project = await orDeletedProject(() => store.create(folder.fileid))
		if (project) {
			router.push(`/projects/${project.id}`)
		} else {
			await Promise.all([store.fetchAll(), deleted.value?.load()])
		}
	} catch (e) {
		error.value = errorMessage(e)
	}
}
</script>

<template>
	<div class="deliver-projects">
		<div class="deliver-projects__head">
			<h2>{{ t('deliver', 'Projects') }}</h2>
			<NcTextField
				v-if="store.projects.length || store.archived.length"
				ref="searchBox"
				v-model="query"
				class="deliver-projects__search"
				:label="t('deliver', 'Search all Projects')"
				type="search"
				:showTrailingButton="query !== ''"
				@trailingButtonClick="query = ''" />
		</div>
		<FilterBar
			v-if="store.projects.length && !searching"
			v-model:filter="filter"
			v-model:sort="sort"
			:filters="filters"
			:sorts="SORT_OPTIONS">
			<template #start>
				<LayoutSwitch v-model="look" v-model:options="gridOptions" projects />
			</template>
		</FilterBar>
		<NcNoteCard v-if="error || (searching && found.error.value)" type="error">
			{{ error ?? found.error.value }}
		</NcNoteCard>
		<SearchResults
			v-if="searching"
			:results="found.results.value"
			:searching="found.searching.value"
			:text="query.trim()" />
		<NcEmptyContent v-else-if="!store.loaded" :name="t('deliver', 'Loading…')">
			<template #icon>
				<NcLoadingIcon />
			</template>
		</NcEmptyContent>
		<ul
			v-else
			class="deliver-projects__grid"
			:class="gridClasses"
			:style="cardsStyle">
			<ProjectCard
				v-for="project in projects"
				:key="project.id"
				:project="project"
				:list="look === 'list'"
				:fit="mediaFit(gridOptions.fit)"
				:titleLines="gridOptions.titleLines"
				:hideInfo="!gridOptions.info"
				@contextmenu.prevent="openMenu($event, project)"
				@menu="openMenu($event, project)" />
			<li>
				<button type="button" class="deliver-projects__new" @click="naming = ''">
					<NcIconSvgWrapper :svg="projects.length ? addIcon : icon" :size="projects.length ? 32 : 48" />
					<strong>{{ t('deliver', 'New Project') }}</strong>
					<span class="deliver-projects__new-what">{{ t('deliver', 'Give it a name, and a folder of its own for uploads') }}</span>
				</button>
			</li>
			<li>
				<button type="button" class="deliver-projects__new" @click="create">
					<NcIconSvgWrapper :svg="filesIcon" :size="32" />
					<strong>{{ t('deliver', 'Project from a folder') }}</strong>
					<span class="deliver-projects__new-what">{{ t('deliver', 'Every media file in the folder is reviewed') }}</span>
				</button>
			</li>
		</ul>
		<ArchivedProjects v-show="!searching" @remove="remove" />
		<DeletedProjects
			v-if="store.loaded"
			v-show="!searching"
			ref="deleted"
			@restored="store.fetchAll()" />
		<DeliverDialog
			v-if="naming !== null"
			:name="t('deliver', 'New Project')"
			size="small"
			@closing="naming = null">
			<form id="deliver-new-project" @submit.prevent="createNamed">
				<NcTextField v-model="naming" :label="t('deliver', 'Name')" autofocus />
				<NcCheckboxRadioSwitch v-model="ownFolder" type="switch">
					{{ t('deliver', 'Create a Project folder') }}
				</NcCheckboxRadioSwitch>
				<div v-if="ownFolder" class="deliver-projects__folder">
					<span>{{ t('deliver', 'Folder: {path}', { path: folderPath }) }}</span>
					<NcButton variant="tertiary" @click="pickParent">
						{{ t('deliver', 'Choose a place') }}
					</NcButton>
				</div>
				<p v-else class="deliver-projects__hint">
					{{ t('deliver', 'Without a folder it collects files from anywhere, added in the Files sidebar; there is nowhere to upload to.') }}
				</p>
			</form>
			<template #actions>
				<NcButton
					type="submit"
					form="deliver-new-project"
					variant="primary"
					:disabled="!naming.trim() || (ownFolder && (naming.includes('/') || ['.', '..'].includes(naming.trim())))">
					{{ t('deliver', 'Create') }}
				</NcButton>
			</template>
		</DeliverDialog>
		<ContextMenu
			v-if="menu"
			v-bind="menu"
			@close="menu = null" />
		<DeletedAssetsDialog
			v-if="deletedAssetsOf"
			:project="deletedAssetsOf"
			@changed="store.fetchAll()"
			@close="deletedAssetsOf = null" />
		<ProjectSettingsDialog
			v-if="settings"
			:project="settings"
			@close="settings = null"
			@removed="settings = null; deleted?.load()" />
	</div>
</template>

<style scoped>
.deliver-projects {
	display: flex;
	flex-direction: column;
	gap: calc(4 * var(--default-grid-baseline));
	padding: 0 calc(4 * var(--default-grid-baseline)) calc(6 * var(--default-grid-baseline));
}

.deliver-projects__folder {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: calc(2 * var(--default-grid-baseline));
	min-width: 0;
	overflow-wrap: anywhere;
}

.deliver-projects__hint {
	color: var(--color-text-maxcontrast);
}

.deliver-projects__head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: calc(2 * var(--default-grid-baseline));
	min-height: calc(var(--default-clickable-area) + 4 * var(--default-grid-baseline));
	margin: 0;
	border-bottom: 1px solid var(--color-border);
}

.deliver-projects__head h2 {
	margin: 0;
	font-size: 20px;
}

.deliver-projects__search {
	width: min(280px, 60%) !important;
	flex: none;
}

.deliver-projects__new {
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: var(--default-grid-baseline);
	width: calc(100% - 4 * var(--default-grid-baseline));
	/* Taller than its aspect ratio where its text needs it, as in two or three columns on a phone */
	min-height: auto;
	aspect-ratio: var(--deliver-still-ratio, 16 / 9);
	margin: calc(2 * var(--default-grid-baseline));
	padding: calc(4 * var(--default-grid-baseline));
	border: 2px dashed var(--color-border-dark);
	border-radius: var(--border-radius);
	background: none;
	color: var(--color-text-maxcontrast);
	font-weight: normal;
	text-align: center;
	white-space: normal;
	cursor: pointer;
}

.deliver-projects__new:hover,
.deliver-projects__new:focus-visible {
	border-color: var(--color-primary-element);
	color: var(--color-main-text);
}

.deliver-projects__new strong {
	color: var(--color-main-text);
}

/* Card sizes: M 260 px on a desktop and one column on a phone, as the list always had (#345), S three and 180 px, L one and 360 px */
.deliver-projects__grid {
	--gap: calc(2 * var(--default-grid-baseline));
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(min(260px, 100%), 1fr));
	gap: var(--gap);
}

.deliver-projects__grid--s {
	grid-template-columns: repeat(auto-fill, minmax(min(180px, calc((100% - 2 * var(--gap) - 1px) / 3)), 1fr));
}

.deliver-projects__grid--l {
	grid-template-columns: repeat(auto-fill, minmax(min(360px, 100%), 1fr));
}

.deliver-projects__grid--list {
	grid-template-columns: minmax(0, 1fr);
	gap: 0;
}

.deliver-projects__grid--list > li {
	border-bottom: 1px solid var(--color-border);
}

/* Small cards leave the tiles their name alone */
.deliver-projects__grid--s .deliver-projects__new-what {
	display: none;
}

/* The two tiles that make a Project are rows too: icon, name and what it does, in one line */
.deliver-projects__grid--list .deliver-projects__new {
	flex-direction: row;
	flex-wrap: wrap;
	justify-content: flex-start;
	column-gap: calc(2 * var(--default-grid-baseline));
	aspect-ratio: auto;
	width: calc(100% - 2 * var(--default-grid-baseline));
	min-height: var(--default-clickable-area);
	margin: var(--default-grid-baseline);
	padding: var(--default-grid-baseline) calc(2 * var(--default-grid-baseline));
	text-align: start;
}
</style>
