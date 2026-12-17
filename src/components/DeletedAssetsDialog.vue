<script setup>
import { ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcEmptyContent from '@nextcloud/vue/components/NcEmptyContent'
import NcLoadingIcon from '@nextcloud/vue/components/NcLoadingIcon'
import DeliverDialog from './DeliverDialog.vue'
import { deleteAssetForGood, listDeletedAssets, restoreAsset } from '../api.js'
import { useBusy } from '../composables/busy.js'
import { confirmDeleteAssetForGood } from '../confirm.js'
import { day } from '../lib/day.js'
import { n, t } from '../lib/l10n.js'

// The Deleted Assets of one Project, to restore with their files and review or to delete for good (story 202)
const props = defineProps({
	/** The Project, or No Project, as the Project list has it */
	project: { type: Object, required: true },
})

const emit = defineEmits(['close', 'changed'])

const assets = ref(null)
const { busy, error, run } = useBusy()

/** Asks the server again, after one came back or went for good */
async function load() {
	assets.value = (await listDeletedAssets(props.project.id)).assets
}
run(load)

/**
 * @param {object} asset - a Deleted Asset
 */
function restore(asset) {
	return run(async () => {
		await restoreAsset(asset.id)
		await load()
		emit('changed')
	})
}

/**
 * @param {object} asset - a Deleted Asset
 */
async function deleteForGood(asset) {
	if (await confirmDeleteAssetForGood(asset.name)) {
		await run(async () => {
			await deleteAssetForGood(asset.id)
			await load()
			emit('changed')
		})
	}
}
</script>

<template>
	<DeliverDialog
		:name="t('deliver', 'Deleted Assets')"
		size="normal"
		sheet
		@closing="emit('close')">
		<p class="deliver-deleted-assets__hint">
			{{ t('deliver', 'Restored, an Asset comes back with its Comments, Drawings and Approvals, and its files from your trash of Files while they are still there.') }}
		</p>
		<NcEmptyContent v-if="!assets && !error" :name="t('deliver', 'Loading…')">
			<template #icon>
				<NcLoadingIcon />
			</template>
		</NcEmptyContent>
		<NcEmptyContent v-else-if="assets?.length === 0" :name="t('deliver', 'No deleted Assets')" />
		<ul v-else-if="assets" class="deliver-deleted-assets">
			<li v-for="asset in assets" :key="asset.id" class="deliver-deleted-assets__asset">
				<div class="deliver-deleted-assets__about">
					<strong>{{ asset.name }}</strong>
					<span>{{ n('deliver', '%n Version', '%n Versions', asset.versions) }} · {{ n('deliver', '%n Comment', '%n Comments', asset.comments) }}</span>
					<span>{{ t('deliver', 'Deleted on {date} by {name}', { date: day(asset.deletedAt), name: asset.deletedBy }) }}</span>
					<span>{{ t('deliver', 'Will be deleted for good on {date}', { date: day(asset.goesAt) }) }}</span>
				</div>
				<NcButton :disabled="busy" @click="restore(asset)">
					{{ t('deliver', 'Restore') }}
				</NcButton>
				<NcButton :disabled="busy" variant="error" @click="deleteForGood(asset)">
					{{ t('deliver', 'Delete for good') }}
				</NcButton>
			</li>
		</ul>
		<p v-if="error" class="deliver-deleted-assets__error">
			{{ error }}
		</p>
	</DeliverDialog>
</template>

<style scoped>
.deliver-deleted-assets {
	display: flex;
	flex-direction: column;
	gap: calc(3 * var(--default-grid-baseline));
	margin-bottom: calc(2 * var(--default-grid-baseline));
}

.deliver-deleted-assets__asset {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
}

.deliver-deleted-assets__about {
	display: flex;
	flex-direction: column;
	flex: 1 1 240px;
	min-width: 0;
	overflow-wrap: anywhere;
}

.deliver-deleted-assets__about span,
.deliver-deleted-assets__hint {
	color: var(--color-text-maxcontrast);
}

.deliver-deleted-assets__error {
	color: var(--color-error-text);
}
</style>
