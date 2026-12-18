<script setup>
import { computed, nextTick, ref } from 'vue'
import { MOST_COLORS } from '../lib/branding.js'
import { colorAt, hslOf, nudge, pointOf } from '../lib/colorWheel.js'
import { t } from '../lib/l10n.js'

// One to three colours placed on a wheel of hues, grey in the middle (story 199): a place on it sets a colour's hue
// and saturation, its lightness stays; a click on the wheel adds a colour there, or moves the chosen one
/** The colours, #rrggbb */
const colors = defineModel({ type: Array, required: true })
/** Which of them is chosen, to move, change or remove; -1 for none */
const chosen = defineModel('chosen', { type: Number, default: -1 })
const props = defineProps({
	/** The lightness a new colour gets, 0 to 1 */
	lightness: { type: Number, default: 0.5 },
	disabled: { type: Boolean, default: false },
})

const wheel = ref(null)
/** The colours' points on the wheel, to give the keyboard's focus to */
const pointButtons = ref([])
/** The colour being dragged, -1 for none */
const dragging = ref(-1)
const points = computed(() => colors.value.map((color) => pointOf(color)))

/**
 * @param {PointerEvent} event - a pointer over the wheel
 * @return {{x: number, y: number}} where on it, 0 to 1 from the left and the top
 */
function placeOf(event) {
	const box = wheel.value.getBoundingClientRect()
	return { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height }
}

/**
 * @param {number} index - which colour
 * @param {string} color - its new value, #rrggbb
 */
function set(index, color) {
	colors.value = colors.value.map((each, i) => i === index ? color : each)
}

/**
 * @param {number} index - which colour
 * @param {PointerEvent} event - the pointer that moves it
 */
function moveTo(index, event) {
	const { x, y } = placeOf(event)
	set(index, colorAt(x, y, hslOf(colors.value[index]).l))
}

/**
 * A press on the wheel: on a colour it takes that one, elsewhere it adds one there while there is room, or moves the chosen one
 *
 * @param {PointerEvent} event - the press
 */
function press(event) {
	if (props.disabled) {
		return
	}
	const hit = Number(event.target.dataset?.index ?? -1)
	if (hit >= 0) {
		chosen.value = hit
	} else if (colors.value.length < MOST_COLORS) {
		const { x, y } = placeOf(event)
		colors.value = [...colors.value, colorAt(x, y, props.lightness)]
		chosen.value = colors.value.length - 1
	} else if (chosen.value >= 0) {
		moveTo(chosen.value, event)
	} else {
		return
	}
	dragging.value = chosen.value
	wheel.value.setPointerCapture?.(event.pointerId)
	event.preventDefault()
}

/**
 * @param {PointerEvent} event - the pointer moving while pressed
 */
function drag(event) {
	if (dragging.value >= 0) {
		moveTo(dragging.value, event)
	}
}

/**
 * Arrows turn the colour round the wheel or move it in and out; Delete removes it
 *
 * @param {number} index - which colour
 * @param {KeyboardEvent} event - the key
 */
function key(index, event) {
	const steps = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] }
	if (steps[event.key]) {
		set(index, nudge(colors.value[index], ...steps[event.key]))
	} else if (event.key === 'Delete' || event.key === 'Backspace') {
		colors.value = colors.value.filter((each, i) => i !== index)
		chosen.value = Math.min(index, colors.value.length - 1)
		// The focus stays on the wheel: on the next point, or the wheel itself once none is left
		nextTick(() => (pointButtons.value[chosen.value] ?? wheel.value)?.focus())
	} else {
		return
	}
	event.preventDefault()
}
</script>

<template>
	<div
		ref="wheel"
		tabindex="-1"
		class="deliver-wheel"
		:class="{ 'deliver-wheel--disabled': disabled }"
		role="group"
		:aria-label="t('deliver', 'Colour wheel')"
		data-test="color-wheel"
		@pointerdown="press"
		@pointermove="drag"
		@pointerup="dragging = -1"
		@pointercancel="dragging = -1">
		<button
			v-for="(point, index) in points"
			:key="index"
			ref="pointButtons"
			type="button"
			class="deliver-wheel__point"
			:class="{ 'deliver-wheel__point--chosen': index === chosen }"
			:style="{ left: point.x * 100 + '%', top: point.y * 100 + '%', background: colors[index] }"
			:data-index="index"
			:disabled="disabled"
			:aria-pressed="index === chosen"
			:aria-label="t('deliver', 'Background colour {number}: {color}', { number: index + 1, color: colors[index] })"
			:title="t('deliver', 'Arrow keys move it, Delete removes it')"
			@focus="chosen = index"
			@keydown="key(index, $event)" />
	</div>
</template>

<style scoped>
/* Hues round the rim, clockwise from red at the top, greying towards the middle */
.deliver-wheel {
	position: relative;
	flex: none;
	width: 180px;
	aspect-ratio: 1;
	border-radius: 50%;
	background:
		radial-gradient(closest-side, hsl(0 0% 50%), hsl(0 0% 50% / 0)),
		conic-gradient(hsl(0 100% 50%), hsl(60 100% 50%), hsl(120 100% 50%), hsl(180 100% 50%), hsl(240 100% 50%), hsl(300 100% 50%), hsl(360 100% 50%));
	cursor: crosshair;
	touch-action: none;
}

.deliver-wheel--disabled {
	opacity: 0.5;
	cursor: default;
}

/* The resets keep Nextcloud's button style away */
.deliver-wheel__point,
.deliver-wheel__point:hover {
	position: absolute;
	width: 24px;
	height: 24px;
	min-width: 0;
	min-height: 0;
	margin: 0;
	padding: 0;
	border: 3px solid #fff;
	border-radius: 50%;
	box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.5), 0 2px 6px rgba(0, 0, 0, 0.45);
	transform: translate(-50%, -50%);
	cursor: grab;
}

.deliver-wheel__point--chosen,
.deliver-wheel__point--chosen:hover {
	width: 30px;
	height: 30px;
	box-shadow: 0 0 0 2px var(--color-primary-element), 0 2px 6px rgba(0, 0, 0, 0.45);
}

.deliver-wheel__point:focus-visible {
	outline: 2px solid var(--color-main-text);
	outline-offset: 3px;
}
</style>
