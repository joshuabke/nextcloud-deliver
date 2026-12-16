<script setup>
import { generateUrl } from '@nextcloud/router'
import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import { ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcCheckboxRadioSwitch from '@nextcloud/vue/components/NcCheckboxRadioSwitch'
import NcNoteCard from '@nextcloud/vue/components/NcNoteCard'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import DeliverDialog from './DeliverDialog.vue'
import ProjectBranding from './ProjectBranding.vue'
import ProjectMembers from './ProjectMembers.vue'
import ProjectSettingsFields from './ProjectSettingsFields.vue'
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

/**
 * @param {object} fields - the settings to change, or muted
 */
function save(fields) {
	return run(() => store.save(props.project.id, fields))
}

/**
 * @param {?File} file - the logo of the Project's Review Links, or null to remove it (story 199)
 */
function setLogo(file) {
	return run(() => store.setLogo(props.project.id, file))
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
			<template v-if="project.manages">
				<NcTextField
					v-if="!project.folderId"
					v-model="name"
					:label="t('deliver', 'Name')"
					:disabled="busy"
					@blur="name.trim() && name !== project.name && save({ name })" />
				<ProjectSettingsFields :project="project" :disabled="busy" @save="save" />
				<ProjectBranding
					:project="project"
					:disabled="busy"
					@save="save"
					@logo="setLogo" />
				<ProjectMembers :project="project" />
			</template>
			<NcNoteCard v-if="error" type="error">
				{{ error }}
			</NcNoteCard>
		</div>
		<template #actions>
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

/* Outside a sheet the switches stand in the column as before */
.deliver-project-settings__switches {
	display: contents;
}
</style>
