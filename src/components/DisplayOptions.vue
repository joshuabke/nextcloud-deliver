<script setup>
import landscapeIcon from '@mdi/svg/svg/crop-landscape.svg?raw'
import portraitIcon from '@mdi/svg/svg/crop-portrait.svg?raw'
import squareIcon from '@mdi/svg/svg/crop-square.svg?raw'
import listIcon from '@mdi/svg/svg/format-list-bulleted.svg?raw'
import gridIcon from '@mdi/svg/svg/view-grid-outline.svg?raw'
import { computed, useId } from 'vue'
import NcCheckboxRadioSwitch from '@nextcloud/vue/components/NcCheckboxRadioSwitch'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcRadioGroup from '@nextcloud/vue/components/NcRadioGroup'
import NcRadioGroupButton from '@nextcloud/vue/components/NcRadioGroupButton'
import { n, t } from '../lib/l10n.js'
import { TITLE_LINES } from '../lib/listView.js'

/** 'grid' for cards, 'list' for compact rows */
const layout = defineModel('layout', { type: String, required: true })

/** Grid display options: { size, aspect, fit, titleLines, info, collapseFolders } */
const options = defineModel('options', { type: Object, required: true })

defineProps({
	/** Rendered inside a phone BottomSheet: the same rows, touch-sized (#309); otherwise desktop-sized for a popover (#323) */
	sheet: { type: Boolean, default: false },
	/** On the Project list, which has no folders to collapse */
	projects: { type: Boolean, default: false },
})

const id = useId()
const layoutId = `${id}-layout`
const sizeId = `${id}-size`
const aspectId = `${id}-aspect`
const fitId = `${id}-fit`
const titleLinesId = `${id}-title-lines`
const infoId = `${id}-info`
const collapseId = `${id}-collapse`

/**
 * NcRadioGroupButton in `@nextcloud/vue` 9.12 omits `name` on its radio input (breaking
 * browser arrow-key navigation and single Tab stop per group) and drops `ariaLabel` when
 * `label` is set. Apply them on the native radio input directly.
 *
 * @param {HTMLElement} el - NcRadioGroupButton root element
 * @param {string|{name: string, ariaLabel?: string}} value - group name, or name plus accessible label
 */
function syncRadioInput(el, value) {
	const input = el.querySelector('input[type="radio"]')
	if (!input) {
		return
	}
	const { name, ariaLabel } = typeof value === 'string' ? { name: value } : value
	input.name = name
	if (ariaLabel) {
		input.setAttribute('aria-label', ariaLabel)
		input.removeAttribute('aria-labelledby')
	}
}

const vRadioInput = {
	mounted: (el, { value }) => syncRadioInput(el, value),
	updated: (el, { value }) => syncRadioInput(el, value),
}

/**
 * Replaces one or more grid options immutably so watchers and storage stay in sync
 *
 * @param {object} patch - changed option fields
 */
function update(patch) {
	options.value = { ...options.value, ...patch }
}

const size = computed({
	get: () => options.value.size,
	set: (value) => update({ size: value }),
})

const aspect = computed({
	get: () => options.value.aspect,
	set: (value) => update({ aspect: value }),
})

const fit = computed({
	get: () => options.value.fit,
	set: (value) => update({ fit: value }),
})

const titleLines = computed({
	get: () => options.value.titleLines,
	set: (value) => update({ titleLines: value }),
})

const info = computed({
	get: () => options.value.info,
	set: (value) => update({ info: value }),
})

const collapseFolders = computed({
	get: () => options.value.collapseFolders,
	set: (value) => update({ collapseFolders: value }),
})
</script>

<template>
	<div :class="sheet ? 'deliver-sheet__groups' : 'deliver-display'">
		<NcRadioGroup
			v-model="layout"
			class="deliver-display-sheet__layout"
			:label="t('deliver', 'Layout')"
			hideLabel>
			<NcRadioGroupButton
				v-radio-input="layoutId"
				class="deliver-display-sheet__segment deliver-display-sheet__stacked deliver-display-sheet__layout-option"
				value="grid"
				:label="t('deliver', 'Grid')">
				<template #icon>
					<NcIconSvgWrapper :svg="gridIcon" :size="sheet ? 24 : 20" inline />
				</template>
			</NcRadioGroupButton>
			<NcRadioGroupButton
				v-radio-input="layoutId"
				class="deliver-display-sheet__segment deliver-display-sheet__stacked deliver-display-sheet__layout-option"
				value="list"
				:label="t('deliver', 'List')">
				<template #icon>
					<NcIconSvgWrapper :svg="listIcon" :size="sheet ? 24 : 20" inline />
				</template>
			</NcRadioGroupButton>
		</NcRadioGroup>
		<template v-if="layout === 'grid'">
			<div class="deliver-sheet__group">
				<div class="deliver-sheet__row">
					<span class="deliver-sheet__label">{{ t('deliver', 'Card size') }}</span>
					<NcRadioGroup
						v-model="size"
						class="deliver-sheet__control"
						:label="t('deliver', 'Card size')"
						hideLabel>
						<NcRadioGroupButton
							v-radio-input="sizeId"
							class="deliver-display-sheet__segment"
							value="s"
							:label="t('deliver', 'S')" />
						<NcRadioGroupButton
							v-radio-input="sizeId"
							class="deliver-display-sheet__segment"
							value="m"
							:label="t('deliver', 'M')" />
						<NcRadioGroupButton
							v-radio-input="sizeId"
							class="deliver-display-sheet__segment"
							value="l"
							:label="t('deliver', 'L')" />
					</NcRadioGroup>
				</div>
				<div class="deliver-sheet__row">
					<span class="deliver-sheet__label">{{ t('deliver', 'Aspect ratio') }}</span>
					<NcRadioGroup
						v-model="aspect"
						class="deliver-sheet__control"
						:label="t('deliver', 'Aspect ratio')"
						hideLabel>
						<NcRadioGroupButton
							v-radio-input="aspectId"
							class="deliver-display-sheet__segment deliver-display-sheet__stacked deliver-display-sheet__aspect"
							value="landscape"
							:label="t('deliver', 'Landscape')">
							<template #icon>
								<NcIconSvgWrapper :svg="landscapeIcon" :size="sheet ? 18 : 16" inline />
							</template>
						</NcRadioGroupButton>
						<NcRadioGroupButton
							v-radio-input="aspectId"
							class="deliver-display-sheet__segment deliver-display-sheet__stacked deliver-display-sheet__aspect"
							value="square"
							:label="t('deliver', 'Square')">
							<template #icon>
								<NcIconSvgWrapper :svg="squareIcon" :size="sheet ? 18 : 16" inline />
							</template>
						</NcRadioGroupButton>
						<NcRadioGroupButton
							v-radio-input="aspectId"
							class="deliver-display-sheet__segment deliver-display-sheet__stacked deliver-display-sheet__aspect"
							value="portrait"
							:label="t('deliver', 'Portrait')">
							<template #icon>
								<NcIconSvgWrapper :svg="portraitIcon" :size="sheet ? 18 : 16" inline />
							</template>
						</NcRadioGroupButton>
					</NcRadioGroup>
				</div>
				<div class="deliver-sheet__row">
					<span class="deliver-sheet__label">{{ t('deliver', 'Thumbnail') }}</span>
					<NcRadioGroup
						v-model="fit"
						class="deliver-sheet__control"
						:label="t('deliver', 'Thumbnail')"
						hideLabel>
						<NcRadioGroupButton
							v-radio-input="fitId"
							class="deliver-display-sheet__segment"
							value="fit"
							:label="t('deliver', 'Fit')" />
						<NcRadioGroupButton
							v-radio-input="fitId"
							class="deliver-display-sheet__segment"
							value="fill"
							:label="t('deliver', 'Fill')" />
					</NcRadioGroup>
				</div>
				<div class="deliver-sheet__row">
					<span class="deliver-sheet__label">{{ t('deliver', 'Title lines') }}</span>
					<NcRadioGroup
						v-model="titleLines"
						class="deliver-sheet__control"
						:label="t('deliver', 'Title lines')"
						hideLabel>
						<NcRadioGroupButton
							v-for="lines in TITLE_LINES"
							:key="lines"
							v-radio-input="{ name: titleLinesId, ariaLabel: n('deliver', '%n line', '%n lines', lines) }"
							class="deliver-display-sheet__segment"
							:value="lines"
							:label="String(lines)" />
					</NcRadioGroup>
				</div>
			</div>
			<div class="deliver-sheet__group">
				<div class="deliver-sheet__row">
					<label :for="infoId" class="deliver-sheet__label">{{ t('deliver', 'Show card info') }}</label>
					<NcCheckboxRadioSwitch
						:id="infoId"
						v-model="info"
						class="deliver-sheet__control"
						type="switch"
						:aria-label="t('deliver', 'Show card info')" />
				</div>
				<div v-if="!projects" class="deliver-sheet__row">
					<label :for="collapseId" class="deliver-sheet__label">{{ t('deliver', 'Collapse folders') }}</label>
					<NcCheckboxRadioSwitch
						:id="collapseId"
						v-model="collapseFolders"
						class="deliver-sheet__control"
						type="switch"
						:aria-label="t('deliver', 'Collapse folders')" />
				</div>
			</div>
		</template>
	</div>
</template>

<style scoped>
/* Grid/List: two full-width segments above the rows, in the sheet and the popover alike */
.deliver-display-sheet__layout {
	width: 100%;
	min-width: 0;
	margin: 0;
	padding: 0;
	border: 0;
}

/* Desktop popover: the sheet's rows in desktop sizes, icon beside label (#323) */
.deliver-display {
	display: flex;
	flex-direction: column;
	gap: calc(2 * var(--default-grid-baseline));
}

.deliver-display .deliver-sheet__group {
	border-radius: var(--border-radius-large);
	background: var(--color-background-hover);
}

.deliver-display .deliver-sheet__group > :not(:first-child) {
	border-top: 1px solid var(--color-border);
}

.deliver-display .deliver-sheet__row {
	box-sizing: border-box;
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: var(--default-grid-baseline) calc(3 * var(--default-grid-baseline));
	min-height: 40px;
	padding: 3px calc(3 * var(--default-grid-baseline));
}

.deliver-display .deliver-sheet__label {
	flex: 1 1 auto;
	min-width: 0;
	margin: 0;
}

.deliver-display label.deliver-sheet__label {
	cursor: pointer;
}

.deliver-display .deliver-sheet__control {
	flex: none;
	max-width: 100%;
	margin: 0;
	padding: 0;
	border: 0;
}

.deliver-display .deliver-display-sheet__segment {
	min-width: var(--default-clickable-area);
	white-space: nowrap;
}

.deliver-display .deliver-display-sheet__stacked {
	gap: var(--default-grid-baseline);
	padding-inline: calc(2 * var(--default-grid-baseline));
}

.deliver-display .deliver-display-sheet__stacked :deep(> div:first-child) {
	width: auto;
	height: auto;
}

.deliver-display .deliver-display-sheet__aspect {
	flex: 0 1 auto;
	padding-inline: 6px;
	font-size: var(--font-size-small, 13px);
}

/* Phone display sheet: touch-sized segments, icon over label (#302, #309) */
.deliver-sheet__groups .deliver-display-sheet__segment {
	box-sizing: border-box;
	min-width: 44px;
	min-height: 44px;
	padding: calc(2 * var(--default-grid-baseline)) calc(3 * var(--default-grid-baseline));
	font-size: var(--default-font-size);
	line-height: 1.2;
	white-space: nowrap;
}

.deliver-sheet__groups .deliver-display-sheet__stacked {
	flex-direction: column;
	gap: var(--default-grid-baseline);
}

.deliver-sheet__groups .deliver-display-sheet__stacked :deep(> div:first-child) {
	width: auto;
	height: auto;
}

.deliver-sheet__groups .deliver-display-sheet__layout-option {
	min-height: 68px;
	padding: calc(2.5 * var(--default-grid-baseline)) calc(2 * var(--default-grid-baseline));
}

.deliver-sheet__groups .deliver-display-sheet__aspect {
	flex: 0 1 auto;
	gap: 2px;
	padding: var(--default-grid-baseline) 5px;
	font-size: var(--font-size-small, 13px);
	line-height: 1.15;
}

.deliver-sheet__groups .deliver-display-sheet__aspect :deep(> div:last-of-type) {
	font-weight: 500;
}
</style>
