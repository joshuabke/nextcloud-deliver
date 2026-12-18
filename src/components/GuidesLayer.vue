<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { containedBox } from '../lib/drawing.js'
import { TAP_SLOP } from '../lib/gestures.js'
import { ACTION_SAFE, CENTRE, draggedOffset, guideAxis, guideFrame, guideOf, maskPath, safeBox, TITLE_SAFE } from '../lib/guides.js'

const props = defineProps({
	/** The picture's own size, to find where it sits in the box */
	pictureWidth: { type: Number, default: 0 },
	pictureHeight: { type: Number, default: 0 },
	/** The id of the chosen guide, or null for none */
	ratio: { type: String, default: null },
	/** Whether the title and action safe margins show */
	safe: { type: Boolean, default: false },
	/** Where the frame stands along the side with room, from 0 at one edge of the picture to 1 at the other */
	offset: { type: Number, default: CENTRE },
	/** Whether a pointer may take the frame: not while drawing, zoomed or wiping */
	movable: { type: Boolean, default: false },
	/** Asked once a pointer on the frame starts to drag, with its event: false keeps it for what else it does, as two fingers zooming */
	mayDrag: { type: Function, default: () => true },
})

/** The frame moved, and a click on it that did not, for what a click on the picture does */
const emit = defineEmits(['update:offset', 'click'])

const root = ref(null)
const size = ref({ width: 0, height: 0 })
const picture = computed(() => containedBox(props.pictureWidth, props.pictureHeight, size.value.width, size.value.height))
const ratioValue = computed(() => guideOf(props.ratio)?.ratio ?? null)
const frame = computed(() => guideFrame(picture.value, ratioValue.value, props.offset))
/** The frame can be taken where it has room to move */
const grabbable = computed(() => props.movable && guideAxis(picture.value, ratioValue.value) !== null)
const mask = computed(() => maskPath(picture.value, frame.value))
const margins = computed(() => props.safe ? [safeBox(frame.value, ACTION_SAFE), safeBox(frame.value, TITLE_SAFE)] : [])

let observer = null
onMounted(() => {
	observer = new ResizeObserver(([entry]) => {
		size.value = { width: entry.contentRect.width, height: entry.contentRect.height }
	})
	observer.observe(root.value)
})
onBeforeUnmount(() => {
	observer?.disconnect()
	letGo()
})

/** The pointer on the frame: where it came down, where the frame stood, and whether it drags yet */
let press = null
/** The click that ends a drag is no click on the picture */
let dragged = false
const dragging = ref(false)

/**
 * @param {PointerEvent} event - a pointer comes down on the frame
 */
function down(event) {
	dragged = false
	if (press || (event.pointerType === 'mouse' && event.button !== 0)) {
		return
	}
	// The layer may be zoomed with the picture: its pixels against the screen's
	const scale = root.value.getBoundingClientRect().width / (size.value.width || 1) || 1
	press = { id: event.pointerId, x: event.clientX, y: event.clientY, offset: props.offset, scale, target: event.currentTarget }
	window.addEventListener('pointermove', move)
	window.addEventListener('pointerup', up)
	window.addEventListener('pointercancel', up)
}

/**
 * Past the slop of a tap the pointer drags the frame, along its free side only
 *
 * @param {PointerEvent} event - the pointer moves, anywhere on the page
 */
function move(event) {
	if (event.pointerId !== press?.id) {
		return
	}
	const dx = event.clientX - press.x
	const dy = event.clientY - press.y
	if (!dragging.value) {
		if (Math.hypot(dx, dy) <= TAP_SLOP) {
			return
		}
		if (!props.mayDrag(event)) {
			letGo()
			return
		}
		dragging.value = true
		try {
			// Keeps the moves coming outside the window, and the click after them on the frame
			press.target.setPointerCapture(press.id)
		} catch {
			// A pointer the browser does not track, as in synthetic tests
		}
	}
	emit('update:offset', draggedOffset(press.offset, dx / press.scale, dy / press.scale, picture.value, ratioValue.value))
}

/**
 * @param {PointerEvent} event - a pointer lifts or the browser takes it
 */
function up(event) {
	if (event.pointerId === press?.id) {
		dragged = dragging.value
		letGo()
	}
}

/** Forgets the pointer */
function letGo() {
	press = null
	dragging.value = false
	window.removeEventListener('pointermove', move)
	window.removeEventListener('pointerup', up)
	window.removeEventListener('pointercancel', up)
}

/**
 * @param {MouseEvent} event - a click on the frame
 */
function click(event) {
	if (dragged) {
		dragged = false
		return
	}
	emit('click', event)
}
</script>

<template>
	<!-- Over the picture and under the drawings; the pointer goes through, but for the frame where it can move -->
	<div ref="root" class="deliver-guides" aria-hidden="true">
		<svg
			v-if="size.width && (ratio || safe)"
			:width="size.width"
			:height="size.height">
			<path
				v-if="mask"
				class="deliver-guides__mask"
				:d="mask"
				fill-rule="evenodd" />
			<rect
				v-if="ratio"
				class="deliver-guides__frame"
				:x="frame.left"
				:y="frame.top"
				:width="frame.width"
				:height="frame.height" />
			<rect
				v-for="(box, index) in margins"
				:key="index"
				class="deliver-guides__safe"
				:x="box.left"
				:y="box.top"
				:width="box.width"
				:height="box.height" />
		</svg>
		<div
			v-if="size.width && ratio && grabbable"
			class="deliver-guides__grab"
			:class="{ 'deliver-guides__grab--dragging': dragging }"
			:style="{ left: frame.left + 'px', top: frame.top + 'px', width: frame.width + 'px', height: frame.height + 'px' }"
			@pointerdown="down"
			@click="click" />
	</div>
</template>

<style scoped>
.deliver-guides {
	position: absolute;
	inset: 0;
	pointer-events: none;
}

.deliver-guides svg {
	display: block;
}

/* The frame, to drag; a click on it is a click on the picture */
.deliver-guides__grab {
	position: absolute;
	pointer-events: auto;
	cursor: grab;
	touch-action: none;
	user-select: none;
}

.deliver-guides__grab--dragging {
	cursor: grabbing;
}

.deliver-guides__mask {
	fill: rgba(0, 0, 0, 0.6);
}

.deliver-guides__frame,
.deliver-guides__safe {
	fill: none;
	stroke: rgba(255, 255, 255, 0.7);
	stroke-width: 1;
	vector-effect: non-scaling-stroke;
}

.deliver-guides__safe {
	stroke: rgba(255, 255, 255, 0.55);
	stroke-dasharray: 6 4;
}
</style>
