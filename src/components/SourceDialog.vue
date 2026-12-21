<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcNoteCard from '@nextcloud/vue/components/NcNoteCard'
import NcSelect from '@nextcloud/vue/components/NcSelect'
import DeliverDialog from './DeliverDialog.vue'
import { errorMessage } from '../api.js'
import { folderOrder } from '../lib/folders.js'
import { t } from '../lib/l10n.js'
import { useProjectsStore } from '../store/projects.js'

// Picks the Asset whose newest Version the Version shown is an Excerpt of,
// its Source (ADR 0026, story 209), in this Project or another one

const props = defineProps({
	/** The Project of the Version shown, offered first */
	projectId: { type: Number, required: true },
	/** Its Asset, which cannot be its own Source */
	assetId: { type: Number, required: true },
	/** Links the Version shown to the Version given, the newest of the Asset picked */
	link: { type: Function, required: true },
})

const emit = defineEmits(['close'])

const projects = useProjectsStore()
const project = ref(null)
const asset = ref(null)
const error = ref(null)
const busy = ref(false)

const projectOptions = computed(() => projects.projects.map((each) => ({ id: each.id, label: each.name })))
/** Assets with a timeline the Member manages, as only Manage on both links them */
const assetOptions = computed(() => folderOrder(projects.details[project.value?.id]?.assets ?? [])
	.filter((each) => each.id !== props.assetId && each.manages && !each.versions[0]?.mimeType?.startsWith('image/'))
	.map((each) => ({ id: each.versions[0].id, label: each.name })))

onMounted(async () => {
	try {
		if (!projects.loaded) {
			await projects.fetchAll()
		}
		project.value = projectOptions.value.find((each) => each.id === props.projectId) ?? projectOptions.value[0] ?? null
	} catch (e) {
		error.value = errorMessage(e)
	}
})

watch(project, async (picked) => {
	asset.value = null
	if (picked && !projects.details[picked.id]) {
		await projects.fetch(picked.id).catch((e) => {
			error.value = errorMessage(e)
		})
	}
})

/** Hands the Asset's newest Version on to be linked */
async function submit() {
	if (!asset.value) {
		return
	}
	busy.value = true
	error.value = null
	try {
		await props.link(asset.value.id)
		emit('close')
	} catch (e) {
		error.value = errorMessage(e)
	} finally {
		busy.value = false
	}
}
</script>

<template>
	<DeliverDialog
		sheet
		:name="t('deliver', 'Excerpt of another Asset')"
		size="normal"
		@closing="emit('close')">
		<div class="deliver-source">
			<p class="deliver-source__hint">
				{{ t('deliver', 'This Version was cut from the newest Version of the Asset you pick, its Source. Where both lie on the session\'s timeline, each shows Members the other\'s Comments, at their place in it.') }}
			</p>
			<NcSelect
				v-model="project"
				:options="projectOptions"
				:clearable="false"
				:inputLabel="t('deliver', 'Project')" />
			<NcSelect
				v-model="asset"
				:options="assetOptions"
				:inputLabel="t('deliver', 'Source')"
				:placeholder="t('deliver', 'Pick an Asset')" />
			<NcNoteCard v-if="error" type="error">
				{{ error }}
			</NcNoteCard>
		</div>
		<template #actions>
			<NcButton variant="primary" :disabled="!asset || busy" @click="submit">
				{{ t('deliver', 'Take as Source') }}
			</NcButton>
		</template>
	</DeliverDialog>
</template>

<style scoped>
.deliver-source {
	display: flex;
	flex-direction: column;
	gap: calc(2 * var(--default-grid-baseline));
}

.deliver-source__hint {
	color: var(--color-text-maxcontrast);
}
</style>
