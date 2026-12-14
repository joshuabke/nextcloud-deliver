<script setup>
import closedIcon from '@mdi/svg/svg/chevron-down.svg?raw'
import openIcon from '@mdi/svg/svg/chevron-up.svg?raw'
import { ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import { useBusy } from '../composables/busy.js'
import { confirmUnarchive } from '../confirm.js'
import { day } from '../lib/day.js'
import { t } from '../lib/l10n.js'
import { useProjectsStore } from '../store/projects.js'

// The Archived Projects, collapsed under the Project list (ADR 0024)
const emit = defineEmits(['remove'])

const store = useProjectsStore()
const open = ref(false)
const { busy, error, run } = useBusy()

/**
 * Takes a Project out of the archive once the Member said so
 *
 * @param {object} project - the Archived Project
 */
async function unarchive(project) {
	if (await confirmUnarchive(project)) {
		await run(() => store.unarchive(project.id))
	}
}
</script>

<template>
	<section v-if="store.archived.length" class="deliver-archived">
		<NcButton
			variant="tertiary"
			:aria-expanded="String(open)"
			@click="open = !open">
			<template #icon>
				<NcIconSvgWrapper :svg="open ? openIcon : closedIcon" />
			</template>
			{{ t('deliver', 'Archived Projects ({count})', { count: store.archived.length }) }}
		</NcButton>
		<ul v-if="open" class="deliver-archived__list">
			<li v-for="project in store.archived" :key="project.id" class="deliver-archived__project">
				<div class="deliver-archived__about">
					<RouterLink class="deliver-archived__name" :to="`/projects/${project.id}`">
						{{ project.name }}
					</RouterLink>
					<span>{{ t('deliver', 'Archived on {date} by {name}', { date: day(project.archivedAt), name: project.archivedBy }) }}</span>
				</div>
				<template v-if="project.unarchives">
					<NcButton :disabled="busy" @click="unarchive(project)">
						{{ t('deliver', 'Unarchive') }}
					</NcButton>
					<NcButton :disabled="busy" variant="error" @click="emit('remove', project)">
						{{ t('deliver', 'Delete Project') }}
					</NcButton>
				</template>
			</li>
		</ul>
		<p v-if="error" class="deliver-archived__error">
			{{ error }}
		</p>
	</section>
</template>

<style scoped>
.deliver-archived {
	margin-top: calc(4 * var(--default-grid-baseline));
}

.deliver-archived__list {
	display: flex;
	flex-direction: column;
	gap: calc(2 * var(--default-grid-baseline));
	margin-top: calc(2 * var(--default-grid-baseline));
}

.deliver-archived__project {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
}

.deliver-archived__about {
	display: flex;
	flex-direction: column;
	flex: 1 1 240px;
	min-width: 0;
}

.deliver-archived__about span {
	color: var(--color-text-maxcontrast);
}

.deliver-archived__name {
	font-weight: bold;
	overflow-wrap: anywhere;
}

.deliver-archived__name:hover {
	text-decoration: underline;
}

.deliver-archived__error {
	color: var(--color-error-text);
}
</style>
