<script setup>
import calendarIcon from '@mdi/svg/svg/calendar-clock.svg?raw'
import closeIcon from '@mdi/svg/svg/close.svg?raw'
import { getCanonicalLocale } from '@nextcloud/l10n'
import { computed, ref } from 'vue'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import DueDateDialog from './DueDateDialog.vue'
import { dayOf, urgency } from '../lib/due.js'
import { t } from '../lib/l10n.js'

const props = defineProps({
	/** YYYY-MM-DD, or null */
	modelValue: { type: String, default: null },
	/** Whether the date can be set here */
	editable: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue'])

const picking = ref(false)
const today = dayOf(new Date())

const kind = computed(() => props.modelValue ? urgency(props.modelValue, today) : null)
/** The pill shows the date alone, its calendar says what it is; the whole phrase is what screen readers say and the tooltip */
const date = computed(() => props.modelValue
	? new Date(props.modelValue + 'T12:00:00').toLocaleDateString(getCanonicalLocale(), { day: 'numeric', month: 'short' })
	: null)
const label = computed(() => {
	if (!props.modelValue) {
		return t('deliver', 'Due Date')
	}
	return { today: t('deliver', 'Today'), tomorrow: t('deliver', 'Tomorrow') }[kind.value] ?? date.value
})
const phrase = computed(() => {
	if (!props.modelValue) {
		return null
	}
	const named = { today: t('deliver', 'Due today'), tomorrow: t('deliver', 'Due tomorrow') }[kind.value]
	return named ?? (kind.value === 'overdue' ? t('deliver', 'Was due {date}', { date: date.value }) : t('deliver', 'Due {date}', { date: date.value }))
})

</script>

<template>
	<span
		v-if="modelValue || editable"
		class="deliver-due"
		:class="[kind && `deliver-due--${kind}`, { 'deliver-due--empty': !modelValue }]">
		<component
			:is="editable ? 'button' : 'span'"
			:type="editable ? 'button' : undefined"
			class="deliver-due__button"
			:title="editable ? t('deliver', 'Set the Due Date; Members are reminded the day before and on the day') : phrase ?? undefined"
			@click="picking = editable">
			<NcIconSvgWrapper :svg="calendarIcon" :size="16" inline />
			<template v-if="phrase">
				<span class="deliver-due__label" aria-hidden="true">{{ label }}</span>
				<span class="hidden-visually">{{ phrase }}</span>
			</template>
			<span v-else>{{ label }}</span>
		</component>
		<button
			v-if="editable && modelValue"
			type="button"
			class="deliver-due__clear"
			:aria-label="t('deliver', 'Clear the Due Date')"
			:title="t('deliver', 'Clear the Due Date')"
			@click="emit('update:modelValue', null)">
			<NcIconSvgWrapper :svg="closeIcon" :size="14" inline />
		</button>
		<DueDateDialog
			v-if="picking"
			:modelValue="modelValue"
			@update:modelValue="emit('update:modelValue', $event)"
			@close="picking = false" />
	</span>
</template>

<style scoped>
/* A span, so it can stand inside a button (#342) */
.deliver-due {
	display: inline-flex;
	align-items: center;
	flex-shrink: 0;
	border-radius: var(--border-radius-pill);
	background: var(--color-background-dark);
	font-size: 13px;
}

/* Through .deliver-due: Nextcloud's global button rule outranks a single class and would add its margin and font size */
.deliver-due .deliver-due__button,
.deliver-due .deliver-due__clear {
	display: inline-flex;
	align-items: center;
	gap: 4px;
	min-height: 0;
	margin: 0;
	padding: 3px 10px;
	border: none;
	border-radius: var(--border-radius-pill);
	background: none;
	color: inherit;
	font-size: inherit;
	font-weight: normal;
	cursor: pointer;
}

.deliver-due span.deliver-due__button {
	cursor: default;
}

/* What Nextcloud's button rule gave on hover and focus before the reset above outranked it */
.deliver-due button:hover,
.deliver-due button:focus {
	background: var(--color-primary-element-light-hover);
}

.deliver-due .deliver-due__clear {
	padding: 3px 8px 3px 0;
}

.deliver-due--empty {
	color: var(--color-text-maxcontrast);
}

.deliver-due--tomorrow {
	background: #c77800;
	color: #fff;
}

.deliver-due--today,
.deliver-due--overdue {
	background: #c62828;
	color: #fff;
}
</style>
