<script setup>
import menuIcon from '@mdi/svg/svg/chevron-down.svg?raw'
import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import { computed, ref } from 'vue'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import ContextMenu from './ContextMenu.vue'
import { delivered } from '../lib/delivered.js'
import { t } from '../lib/l10n.js'

const props = defineProps({
	/** The Version Stack, newest first: [{ id, number }] */
	versions: { type: Array, required: true },
	current: { type: Number, required: true },
	/** Shown before the pill; the Version by default */
	label: { type: String, default: () => t('deliver', 'Version') },
})

const emit = defineEmits(['select'])

/** On a phone the pill says enough on its own */
const isMobile = useIsMobile()

const number = computed(() => props.versions.find((each) => each.id === props.current)?.number)

/** On a phone the Versions open as a sheet from below (#343) */
const open = ref(false)
const items = computed(() => props.versions.map((each) => ({
	label: t('deliver', 'Version {number}', { number: each.number }),
	description: delivered(each),
	checked: each.id === props.current,
	action: () => emit('select', each.id),
})))
</script>

<template>
	<div class="deliver-version-picker">
		<span v-if="label && !isMobile" class="deliver-version-picker__label deliver-layout__label">{{ label }}</span>
		<span v-if="versions.length < 2" class="deliver-version-picker__pill">v{{ number }}</span>
		<template v-else-if="isMobile">
			<NcButton
				class="deliver-version-picker__menu deliver-version-picker__menu--slim deliver-caret-after"
				variant="primary"
				aria-haspopup="dialog"
				@click="open = true">
				<template #icon>
					<NcIconSvgWrapper :svg="menuIcon" :size="18" />
				</template>
				{{ 'v' + number }}
			</NcButton>
			<ContextMenu
				v-if="open"
				:x="0"
				:y="0"
				:title="label || t('deliver', 'Version')"
				:items="items"
				@close="open = false" />
		</template>
		<NcActions
			v-else
			class="deliver-version-picker__menu deliver-caret-after"
			variant="primary"
			:menuName="'v' + number"
			:aria-label="t('deliver', 'Version {number}', { number })">
			<template #icon>
				<NcIconSvgWrapper :svg="menuIcon" :size="18" />
			</template>
			<NcActionButton
				v-for="each in versions"
				:key="each.id"
				:modelValue="each.id === current"
				type="radio"
				:description="delivered(each)"
				closeAfterClick
				@click="emit('select', each.id)">
				{{ t('deliver', 'Version {number}', { number: each.number }) }}
			</NcActionButton>
		</NcActions>
	</div>
</template>

<style scoped>
.deliver-version-picker {
	display: flex;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
}

.deliver-version-picker__label {
	color: var(--color-text-maxcontrast);
}

.deliver-version-picker__pill {
	padding: 4px 10px;
	border-radius: var(--border-radius-element);
	background: var(--color-primary-element);
	color: var(--color-primary-element-text);
	font-weight: bold;
}

.deliver-version-picker__menu :deep(.button-vue),
.button-vue.deliver-version-picker__menu {
	min-height: 30px;
	padding-inline: 10px;
}

/* On a phone the caret keeps only its own width, not a whole button's, so the bar leaves the names their room */
.button-vue.deliver-version-picker__menu--slim {
	padding-inline: 8px 2px;
}

.deliver-version-picker__menu--slim :deep(.button-vue__icon) {
	width: 20px;
	min-width: 20px;
}
</style>
