<script setup>
import checkIcon from '@mdi/svg/svg/check.svg?raw'
import moreIcon from '@mdi/svg/svg/dots-horizontal.svg?raw'
import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import { ref, watch } from 'vue'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import NcActionInput from '@nextcloud/vue/components/NcActionInput'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcDateTime from '@nextcloud/vue/components/NcDateTime'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcNoteCard from '@nextcloud/vue/components/NcNoteCard'
import ContextMenu from './ContextMenu.vue'
import NameText from './NameText.vue'
import { regenerateVersion, unstackVersion, updateVersion } from '../api.js'
import { useBusy } from '../composables/busy.js'
import { t } from '../lib/l10n.js'
import { previewUrl } from '../lib/preview.js'
import { stillSource } from '../lib/still.js'
import { proxyLine } from '../lib/uploadStatus.js'
import { useUploadsStore } from '../store/uploads.js'

const props = defineProps({
	/** The Version Stack of the Asset, newest first */
	versions: { type: Array, required: true },
	assetId: { type: Number, required: true },
	/** The WebDAV folder a dropped file goes to, next to the newest Version */
	folderUrl: { type: String, required: true },
	/** (version) => the menu entries that make what it lacks in this browser */
	missingOf: { type: Function, required: true },
	/** Why making it did not work, as the Project behind the dialog says it too */
	problem: { type: String, default: null },
})

const emit = defineEmits(['open', 'changed', 'menu'])

const { busy, error, run: runBusy } = useBusy()
/** A phone drops no files (Out of Scope); it uploads a new Version from the Asset's menu */
const isMobile = useIsMobile()
const dragging = ref(false)
/** The stills that failed to load, by URL, so a Version falls back from its Poster Frame to Nextcloud's preview, and a new Poster Frame gets its try */
const failed = ref(new Set())

/**
 * @param {object} version - one of the Stack
 * @return {?string} its Poster Frame, else Nextcloud's preview, whichever loads (#391)
 */
const stillOf = (version) => stillSource([version.poster?.url, previewUrl(version.fileId)], failed.value)

/**
 * @param {() => Promise<unknown>} action - a change to the Stack, which is reloaded after it
 */
function run(action) {
	return runBusy(async () => {
		await action()
		emit('changed')
	})
}

/** Version id → the number typed into its menu, until it is submitted */
const numbers = ref({})

/**
 * @param {object} version - the Version to renumber
 */
async function renumber(version) {
	const number = Number(numbers.value[version.id] ?? version.number)
	if (number === version.number) {
		return
	}
	if (!Number.isInteger(number) || number < 1) {
		error.value = t('deliver', 'A Version Number is a whole number from 1 up.')
		return
	}
	await run(() => updateVersion(version.id, { number }))
	delete numbers.value[version.id]
}

/** The Version whose ⋯ is open, on a phone as a sheet from below (#343): only then its file's headers are read for what this browser can make of it */
const menuFor = ref(null)
// Before its entries are drawn, so that they are of a fresh check where the last could not read the file
watch(menuFor, (version) => version && emit('menu'))

/**
 * @param {object} version - a Version of the Stack
 * @return {Array<object>} the entries of its menu beside the Version Number's field
 */
function menuItems(version) {
	return [
		props.versions.length > 1 && !version.autoStacked && { label: t('deliver', 'Unstack into its own Asset'), disabled: busy.value, action: () => run(() => unstackVersion(version.id)) },
		version.state === 'ready' && { label: t('deliver', 'Regenerate derived media'), disabled: busy.value, action: () => run(() => regenerateVersion(version.id)) },
		// Without their icons, as the others have none
		...props.missingOf(version).map((item) => ({ ...item, icon: undefined })),
	].filter(Boolean)
}

/**
 * @param {object} version - the Version whose number the sheet's field gives
 */
function renumberFromSheet(version) {
	menuFor.value = null
	renumber(version)
}

const uploads = useUploadsStore()

/**
 * Uploads the dropped file next to the newest Version and stacks it as the
 * next one (story 17), with the card in the corner (story 134); the
 * Project's Version Stacks are read again once it is there.
 *
 * @param {DragEvent} event - the drop
 */
function drop(event) {
	dragging.value = false
	const file = event.dataTransfer?.files?.[0]
	if (file) {
		uploads.add([file], { folderUrl: props.folderUrl, assetId: props.assetId, versions: props.versions })
	}
}
</script>

<template>
	<section
		class="deliver-stack"
		:class="{ 'deliver-stack--dragging': dragging }"
		@dragover.prevent="dragging = true"
		@dragleave="dragging = false"
		@drop.prevent="drop">
		<NcNoteCard v-if="error || problem" type="error">
			{{ error || problem }}
		</NcNoteCard>

		<ul class="deliver-stack__list">
			<li
				v-for="version in versions"
				:key="version.id"
				class="deliver-stack__item">
				<div class="deliver-stack__row">
					<button type="button" class="deliver-stack__open" @click="emit('open', version.id)">
						<img
							v-if="version.state === 'ready' && stillOf(version)"
							class="deliver-stack__still"
							:src="stillOf(version)"
							alt=""
							@error="failed = new Set(failed).add(stillOf(version))">
						<span v-else class="deliver-stack__still" />
						<span class="deliver-stack__text">
							<strong>{{ t('deliver', 'Version {number}', { number: version.number }) }}</strong>
							<NameText class="deliver-stack__file" :name="version.name" :title="version.name" />
							<span class="deliver-stack__file">
								<template v-if="version.deliveredBy">{{ version.deliveredBy.name }} · </template><NcDateTime :timestamp="version.createdAt * 1000" />
							</span>
							<span v-if="uploads.passing(version.id)" class="deliver-stack__file">{{ proxyLine(uploads.passFor(version.id)) }}</span>
						</span>
					</button>
					<span v-if="version.state === 'missing'" class="deliver-stack__badge">{{ t('deliver', 'Missing') }}</span>
					<NcButton
						v-if="isMobile"
						variant="tertiary"
						:aria-label="t('deliver', 'More')"
						aria-haspopup="dialog"
						@click="menuFor = version">
						<template #icon>
							<NcIconSvgWrapper :svg="moreIcon" />
						</template>
					</NcButton>
					<NcActions
						v-else
						:forceMenu="true"
						@update:open="menuFor = $event ? version : null">
						<NcActionInput
							type="number"
							:modelValue="String(numbers[version.id] ?? version.number)"
							:label="t('deliver', 'Version Number')"
							:disabled="busy"
							@update:modelValue="numbers[version.id] = $event"
							@submit="renumber(version)" />
						<NcActionButton v-if="versions.length > 1 && !version.autoStacked" :disabled="busy" @click="run(() => unstackVersion(version.id))">
							{{ t('deliver', 'Unstack into its own Asset') }}
						</NcActionButton>
						<NcActionButton v-if="version.state === 'ready'" :disabled="busy" @click="run(() => regenerateVersion(version.id))">
							{{ t('deliver', 'Regenerate derived media') }}
						</NcActionButton>
						<NcActionButton
							v-for="item in menuFor?.id === version.id ? missingOf(version) : []"
							:key="item.label"
							:disabled="item.disabled"
							closeAfterClick
							@click="item.action()">
							{{ item.label }}
						</NcActionButton>
					</NcActions>
				</div>
				<!-- An automatic stack stays visible until a Member keeps or undoes it (story 13) -->
				<div v-if="version.autoStacked" class="deliver-stack__auto">
					<span>{{ t('deliver', 'Stacked automatically, going by its name') }}</span>
					<NcButton variant="tertiary" :disabled="busy" @click="run(() => unstackVersion(version.id))">
						{{ t('deliver', 'Undo') }}
					</NcButton>
					<NcButton variant="secondary" :disabled="busy" @click="run(() => updateVersion(version.id, { autoStacked: false }))">
						{{ t('deliver', 'Keep') }}
					</NcButton>
				</div>
			</li>
		</ul>

		<ContextMenu
			v-if="isMobile && menuFor"
			:x="0"
			:y="0"
			:title="t('deliver', 'Version {number}', { number: menuFor.number })"
			:items="menuItems(menuFor)"
			@close="menuFor = null">
			<form class="deliver-sheet__group" @submit.prevent="renumberFromSheet(menuFor)">
				<div class="deliver-sheet__row">
					<label class="deliver-sheet__label" for="deliver-stack-number">{{ t('deliver', 'Version Number') }}</label>
					<input
						id="deliver-stack-number"
						class="deliver-stack__number"
						type="number"
						:value="numbers[menuFor.id] ?? menuFor.number"
						:disabled="busy"
						@input="numbers[menuFor.id] = $event.target.value">
					<NcButton
						type="submit"
						variant="tertiary"
						:aria-label="t('deliver', 'Save')"
						:title="t('deliver', 'Save')"
						:disabled="busy">
						<template #icon>
							<NcIconSvgWrapper :svg="checkIcon" />
						</template>
					</NcButton>
				</div>
			</form>
		</ContextMenu>
		<p v-if="!isMobile" class="deliver-stack__drop">
			{{ t('deliver', 'Drop a file here to upload it next to the newest Version and stack it on top.') }}
		</p>
	</section>
</template>

<style scoped>
.deliver-stack {
	display: flex;
	flex-direction: column;
	gap: calc(3 * var(--default-grid-baseline));
	overflow-y: auto;
}

.deliver-stack__list {
	display: flex;
	flex-direction: column;
	gap: calc(2 * var(--default-grid-baseline));
}

.deliver-stack__item {
	padding: calc(2 * var(--default-grid-baseline));
	border: 1px solid var(--color-border);
	border-radius: var(--border-radius-large);
}

.deliver-stack__row {
	display: flex;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
}

.deliver-stack__open {
	display: flex;
	align-items: center;
	gap: calc(3 * var(--default-grid-baseline));
	flex: 1;
	min-width: 0;
	margin: 0;
	padding: 0;
	border: none;
	background: none;
	color: var(--color-main-text);
	text-align: start;
	cursor: pointer;
}

.deliver-stack__still {
	flex: none;
	width: 80px;
	height: 45px;
	object-fit: cover;
	border-radius: var(--border-radius);
	background: var(--color-background-dark);
}

.deliver-stack__text {
	display: flex;
	flex-direction: column;
	min-width: 0;
}

.deliver-stack__file {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	color: var(--color-text-maxcontrast);
	font-size: 13px;
}

.deliver-stack__badge {
	padding: 0 8px;
	border-radius: var(--border-radius-pill);
	background: var(--color-warning);
	color: var(--color-warning-text);
	font-size: 12px;
}

.deliver-stack__auto {
	display: flex;
	align-items: center;
	gap: var(--default-grid-baseline);
	margin-top: calc(2 * var(--default-grid-baseline));
	padding-top: calc(2 * var(--default-grid-baseline));
	border-top: 1px solid var(--color-border);
	font-size: 13px;
}

.deliver-stack__auto span {
	flex: 1;
}

/* The Version Number's field in a phone's sheet, with its check beside it */
.deliver-stack__number {
	width: 6em;
	min-height: var(--default-clickable-area);
	margin: 0;
}

.deliver-stack__drop {
	padding: calc(4 * var(--default-grid-baseline));
	border: 2px dashed var(--color-border-dark);
	border-radius: var(--border-radius-large);
	color: var(--color-text-maxcontrast);
	text-align: center;
}

.deliver-stack--dragging .deliver-stack__drop {
	border-color: var(--color-primary-element);
	background: var(--color-primary-element-light);
	color: var(--color-main-text);
}
</style>
