<script setup>
import { computed } from 'vue'
import { ZOOM_STEPS, zoomPercent } from '../lib/gestures.js'
import { t } from '../lib/l10n.js'

const props = defineProps({
	/** The picture's zoom now, 1 for Fit */
	scale: { type: Number, required: true },
})

const emit = defineEmits(['zoomIn', 'zoomOut', 'fit'])

const percent = computed(() => zoomPercent(props.scale))
</script>

<template>
	<!-- Over the picture's corner, so the player's controls keep their room (#415); the picture's gestures stay out of it -->
	<div
		class="deliver-zoom"
		role="group"
		:aria-label="t('deliver', 'Zoom')"
		@pointerdown.stop
		@click.stop
		@dblclick.stop>
		<button
			type="button"
			class="deliver-zoom__step"
			:aria-label="t('deliver', 'Zoom out (−)')"
			:title="t('deliver', 'Zoom out (−)')"
			@click="emit('zoomOut')">
			−
		</button>
		<button
			type="button"
			class="deliver-zoom__fit"
			:aria-label="t('deliver', '{percent} %, fit (0)', { percent })"
			:title="t('deliver', 'Fit (0)')"
			@click="emit('fit')">
			{{ t('deliver', '{percent} %', { percent }) }}
		</button>
		<button
			type="button"
			class="deliver-zoom__step"
			:aria-label="t('deliver', 'Zoom in (+)')"
			:title="t('deliver', 'Zoom in (+)')"
			:disabled="scale >= ZOOM_STEPS[ZOOM_STEPS.length - 1]"
			@click="emit('zoomIn')">
			+
		</button>
	</div>
</template>

<style scoped>
.deliver-zoom {
	position: absolute;
	top: 8px;
	inset-inline-end: 8px;
	z-index: 2;
	display: flex;
	align-items: center;
	border-radius: var(--border-radius-pill);
	background: rgba(0, 0, 0, 0.6);
	color: #fff;
	cursor: default;
}

/* Nextcloud's buttons are tall and padded; these are small */
.deliver-zoom button {
	min-width: 28px;
	min-height: 0;
	height: 28px;
	margin: 0;
	padding: 0 8px;
	border: none;
	border-radius: var(--border-radius-pill);
	background: transparent;
	color: inherit;
	font-size: 13px;
	font-weight: bold;
	cursor: pointer;
}

.deliver-zoom .deliver-zoom__step {
	font-size: 16px;
}

.deliver-zoom button:hover:not(:disabled),
.deliver-zoom button:focus-visible {
	background: rgba(255, 255, 255, 0.2);
}

.deliver-zoom button:disabled {
	opacity: 0.4;
	cursor: default;
}

.deliver-zoom__fit {
	font-variant-numeric: tabular-nums;
}

/* A finger needs more to hit */
@media (pointer: coarse) {
	.deliver-zoom button {
		min-width: 40px;
		height: 36px;
	}
}
</style>
