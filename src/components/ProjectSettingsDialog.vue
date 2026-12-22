<script setup>
import { generateUrl } from '@nextcloud/router'
import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import { computed, ref, useId } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcCheckboxRadioSwitch from '@nextcloud/vue/components/NcCheckboxRadioSwitch'
import NcNoteCard from '@nextcloud/vue/components/NcNoteCard'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import DeliverDialog from './DeliverDialog.vue'
import ProjectBranding from './ProjectBranding.vue'
import ProjectMembers from './ProjectMembers.vue'
import ProjectSettingsFields from './ProjectSettingsFields.vue'
import TabBar from './TabBar.vue'
import { useBusy } from '../composables/busy.js'
import { confirmArchive, confirmProjectRemoval } from '../confirm.js'
import { projectDir } from '../lib/folders.js'
import { t } from '../lib/l10n.js'
import { useProjectsStore } from '../store/projects.js'

const props = defineProps({
	/** The Project to set up, as the Project list or the Project view has it */
	project: { type: Object, required: true },
})

const emit = defineEmits(['close', 'removed'])

const store = useProjectsStore()
const { busy, error, run } = useBusy()
const filesUrl = props.project.path ? generateUrl('/apps/files/') + '?' + new URLSearchParams({ dir: projectDir(props.project.path) }) : null
/** A Project without a folder has a name of its own (ADR 0009) */
const name = ref(props.project.name)
/** On a phone the dialog is a sheet, whose switches are rows of a group (#343) */
const isMobile = useIsMobile()

/** A Member with Manage finds the Members and the Branding on tabs of their own, without scrolling past the rest */
const tab = ref('general')
const idBase = 'deliver-project-settings-' + useId()
/** How many Members the Members tab lists, once it has loaded them */
const memberCount = ref(null)
const tabs = computed(() => [
	{ id: 'general', label: t('deliver', 'General') },
	{ id: 'members', label: t('deliver', 'Members'), count: memberCount.value },
	{ id: 'branding', label: t('deliver', 'Branding') },
])

/**
 * @param {string} id - a tab
 * @return {object} the attributes of its panel, none without tabs
 */
function panel(id) {
	return props.project.manages ? { id: `${idBase}-panel-${id}`, role: 'tabpanel', 'aria-labelledby': `${idBase}-tab-${id}`, tabindex: 0 } : {}
}

/**
 * @param {object} fields - the settings to change, or muted
 */
function save(fields) {
	return run(() => store.save(props.project.id, fields))
}

/** Deletes the Project: it goes to Deleted Projects (story 9) */
async function remove() {
	const options = await confirmProjectRemoval(props.project)
	if (options) {
		await run(async () => {
			await store.remove(props.project.id, options)
			emit('removed')
		})
	}
}

/** Archives the Project (ADR 0024) */
async function archive() {
	const options = await confirmArchive(props.project)
	if (options) {
		await run(async () => {
			await store.archive(props.project.id, options)
			emit('close')
		})
	}
}
</script>

<template>
	<DeliverDialog
		:name="t('deliver', 'Settings of {project}', { project: project.name })"
		size="normal"
		sheet
		@closing="emit('close')">
		<div class="deliver-project-settings">
			<TabBar
				v-if="project.manages"
				v-model="tab"
				class="deliver-project-settings__tabs"
				:tabs="tabs"
				:label="t('deliver', 'Project settings')"
				:idBase="idBase" />
			<div v-show="tab === 'general'" class="deliver-project-settings__panel" v-bind="panel('general')">
				<NcTextField
					v-if="project.manages && !project.folderId"
					v-model="name"
					:label="t('deliver', 'Name')"
					:disabled="busy"
					@blur="name.trim() && name !== project.name && save({ name })" />
				<div :class="isMobile ? 'deliver-sheet__group' : 'deliver-project-settings__switches'">
					<NcCheckboxRadioSwitch
						type="switch"
						:modelValue="project.muted"
						:disabled="busy"
						@update:modelValue="save({ muted: $event })">
						{{ t('deliver', 'Mute notifications') }}
					</NcCheckboxRadioSwitch>
					<NcCheckboxRadioSwitch
						v-if="project.manages && project.folderId"
						type="switch"
						:modelValue="project.autoIntake"
						:disabled="busy"
						@update:modelValue="save({ autoIntake: $event })">
						{{ t('deliver', 'Auto Intake: review every media file in this folder') }}
					</NcCheckboxRadioSwitch>
				</div>
				<ProjectSettingsFields
					v-if="project.manages"
					:project="project"
					:disabled="busy"
					@save="save" />
			</div>
			<template v-if="project.manages">
				<div v-show="tab === 'members'" class="deliver-project-settings__panel" v-bind="panel('members')">
					<ProjectMembers :project="project" @count="memberCount = $event" />
				</div>
				<div v-show="tab === 'branding'" class="deliver-project-settings__panel" v-bind="panel('branding')">
					<ProjectBranding :project="project" :disabled="busy" />
				</div>
			</template>
			<NcNoteCard v-if="error" type="error">
				{{ error }}
			</NcNoteCard>
		</div>
		<!-- What acts on the whole Project stands at the foot of the General tab -->
		<template v-if="tab === 'general'" #actions>
			<NcButton
				v-if="project.manages"
				variant="error"
				:disabled="busy"
				@click="remove">
				{{ t('deliver', 'Delete Project') }}
			</NcButton>
			<NcButton v-if="project.manages" :disabled="busy" @click="archive">
				{{ t('deliver', 'Archive Project') }}
			</NcButton>
			<NcButton v-if="filesUrl" :href="filesUrl">
				{{ t('deliver', 'Open in Files') }}
			</NcButton>
		</template>
	</DeliverDialog>
</template>

<style scoped>
.deliver-project-settings {
	display: flex;
	flex-direction: column;
	gap: calc(2 * var(--default-grid-baseline));
	padding-bottom: calc(2 * var(--default-grid-baseline));
}

/* The tabs stay in sight while a long panel scrolls under them */
.deliver-project-settings__tabs {
	position: sticky;
	top: 0;
	z-index: 1;
	background: var(--color-main-background);
}

.deliver-project-settings__panel {
	display: flex;
	flex-direction: column;
	gap: calc(2 * var(--default-grid-baseline));
	border-radius: var(--border-radius-element);
}

.deliver-project-settings__panel:focus-visible {
	outline: 2px solid var(--color-main-text);
	outline-offset: 2px;
}

/* Outside a sheet the switches stand in the column as before */
.deliver-project-settings__switches {
	display: contents;
}
</style>
