<script setup>
import { computed, inject } from 'vue'
import NcCheckboxRadioSwitch from '@nextcloud/vue/components/NcCheckboxRadioSwitch'
import NcSelect from '@nextcloud/vue/components/NcSelect'
import { t } from '../lib/l10n.js'

const props = defineProps({
	/** The Project whose settings these are */
	project: { type: Object, required: true },
	disabled: { type: Boolean, default: false },
})

const emit = defineEmits(['save'])

/** Frame rates a Project can default to, for Assets whose own rate is unknown (story 7) */
const RATES = [
	{ id: '24000/1001', label: '23.976' },
	{ id: '24/1', label: '24' },
	{ id: '25/1', label: '25' },
	{ id: '30000/1001', label: '29.97' },
	{ id: '30/1', label: '30' },
	{ id: '50/1', label: '50' },
	{ id: '60000/1001', label: '59.94' },
	{ id: '60/1', label: '60' },
]
const MODES = [
	{ id: 'smpte', label: t('deliver', 'Timecode') },
	{ id: 'frames', label: t('deliver', 'Frame counter') },
	{ id: 'seconds', label: t('deliver', 'Seconds') },
]

const rate = computed(() => RATES.find((each) => each.id === `${props.project.fps.num}/${props.project.fps.den}`) ?? null)
const mode = computed(() => MODES.find((each) => each.id === props.project.timecodeMode) ?? null)

/** In a sheet on a phone the selects are the phone's own pickers (#343) */
const inSheet = inject('deliverSheet', false)

/**
 * @param {string} id - a frame rate as num/den
 */
function saveRate(id) {
	const [num, den] = id.split('/').map(Number)
	emit('save', { fpsNum: num, fpsDen: den })
}
</script>

<template>
	<div v-if="inSheet" class="deliver-settings-selects">
		<label>
			<span>{{ t('deliver', 'Default frame rate') }}</span>
			<select :value="rate?.id ?? ''" :disabled="disabled" @change="saveRate($event.target.value)">
				<option v-if="!rate" value="" disabled />
				<option v-for="each in RATES" :key="each.id" :value="each.id">
					{{ each.label }}
				</option>
			</select>
		</label>
		<label>
			<span>{{ t('deliver', 'Show time as') }}</span>
			<select :value="mode?.id ?? ''" :disabled="disabled" @change="emit('save', { timecodeMode: $event.target.value })">
				<option v-if="!mode" value="" disabled />
				<option v-for="each in MODES" :key="each.id" :value="each.id">
					{{ each.label }}
				</option>
			</select>
		</label>
	</div>
	<div v-else class="deliver-settings-pair">
		<NcSelect
			:modelValue="rate"
			:options="RATES"
			:clearable="false"
			:disabled="disabled"
			:inputLabel="t('deliver', 'Default frame rate')"
			@update:modelValue="saveRate($event.id)" />
		<NcSelect
			:modelValue="mode"
			:options="MODES"
			:clearable="false"
			:disabled="disabled"
			:inputLabel="t('deliver', 'Show time as')"
			@update:modelValue="emit('save', { timecodeMode: $event.id })" />
	</div>
	<div :class="inSheet ? 'deliver-sheet__group' : 'deliver-settings-switches'">
		<NcCheckboxRadioSwitch
			type="switch"
			:modelValue="project.allowOlder"
			:disabled="disabled"
			@update:modelValue="emit('save', { allowOlder: $event })">
			{{ t('deliver', 'Members may comment on older Versions') }}
		</NcCheckboxRadioSwitch>
		<NcCheckboxRadioSwitch
			v-if="project.lockAvailable"
			type="switch"
			:modelValue="project.lockFiles"
			:disabled="disabled"
			@update:modelValue="emit('save', { lockFiles: $event })">
			{{ t('deliver', 'Protect files with Comments against deleting and renaming') }}
		</NcCheckboxRadioSwitch>
	</div>
</template>

<style scoped>
/* Side by side where there is room, one under the other on a phone or in the sidebar */
.deliver-settings-pair {
	display: flex;
	flex-wrap: wrap;
	gap: calc(2 * var(--default-grid-baseline));
}

.deliver-settings-pair > * {
	flex: 1 1 14em;
	min-width: 0;
}

/* Outside a sheet the switches stand in the form's column as before */
.deliver-settings-switches {
	display: contents;
}

/* In a sheet: the two pickers side by side, each a small card with its name over it */
.deliver-settings-selects {
	display: grid;
	grid-template-columns: 1fr 1fr;
	gap: calc(2 * var(--default-grid-baseline));
}

.deliver-settings-selects > label {
	display: flex;
	flex-direction: column;
	gap: var(--default-grid-baseline);
	min-width: 0;
	padding: calc(2 * var(--default-grid-baseline)) calc(3 * var(--default-grid-baseline));
	border-radius: var(--border-radius-large);
	background: var(--color-background-hover);
	color: var(--color-text-maxcontrast);
	font-size: var(--default-font-size);
}

.deliver-settings-selects select {
	width: 100%;
	min-width: 0;
	margin: 0;
	font-size: var(--deliver-sheet-font-size, 17px);
}
</style>
