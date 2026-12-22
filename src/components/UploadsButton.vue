<script setup>
import uploadIcon from '@mdi/svg/svg/tray-arrow-up.svg?raw'
import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcProgressBar from '@nextcloud/vue/components/NcProgressBar'
import { t } from '../lib/l10n.js'
import { useUploadsStore } from '../store/uploads.js'

defineProps({
	/** Whether a click picks the next Version while nothing is going on */
	canPick: { type: Boolean, default: false },
})
const emit = defineEmits(['pick'])

/**
 * The Review view's upload button stands for the card in the corner, which
 * would cover the Comment field there (#265): while uploads go on, are processed
 * or ask for something, it shows how far they are, says it on hover, and opens
 * the Uploads dialog; a refused name or anything failed turns it red, without taking the focus
 */
const store = useUploadsStore()
const isMobile = useIsMobile()
const root = ref(null)
/** Whether this button opened the window, so the focus comes back here when it closes */
let opened = false
watch(() => store.expanded, async (expanded) => {
	if (!expanded && opened) {
		opened = false
		await nextTick()
		root.value?.querySelector('button')?.focus()
	}
})

/** Opens the window while anything is unsettled, else picks the next Version */
function click() {
	if (store.unsettled) {
		opened = true
		store.expanded = true
	} else {
		emit('pick')
	}
}

onMounted(() => {
	store.inBar = true
})
onBeforeUnmount(() => {
	store.inBar = false
})
</script>

<template>
	<div v-if="store.unsettled || (canPick && !isMobile)" ref="root" class="deliver-uploads-button">
		<span class="hidden-visually" role="status">{{ store.unsettled ? store.said : '' }}</span>
		<NcButton
			:variant="store.failing ? 'error' : isMobile ? 'tertiary' : undefined"
			:size="isMobile ? undefined : 'large'"
			:aria-label="isMobile ? t('deliver', 'Uploads') : t('deliver', 'New Version')"
			:title="store.unsettled ? store.said : t('deliver', 'Upload a new cut and stack it on top')"
			@click="click">
			<template #icon>
				<NcIconSvgWrapper :svg="uploadIcon" />
			</template>
			<template v-if="!isMobile">
				<span class="deliver-layout__label">{{ t('deliver', 'New Version') }}</span>
			</template>
		</NcButton>
		<NcProgressBar
			v-if="store.unsettled && !store.closable"
			class="deliver-uploads-button__progress"
			:value="store.sending.length ? store.totals.percent : 100" />
	</div>
</template>

<style scoped>
.deliver-uploads-button {
	position: relative;
	flex: none;
}

/* Inside the button's edge, under its text */
.deliver-uploads-button__progress {
	position: absolute;
	inset-inline: calc(2 * var(--default-grid-baseline));
	inset-block-end: 3px;
	width: auto;
	pointer-events: none;
	/* Its track shows on the dark bar too */
	--color-background-dark: var(--color-border-maxcontrast);
}
</style>
