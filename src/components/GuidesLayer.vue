<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { containedBox } from '../lib/drawing.js'
import { ACTION_SAFE, guideFrame, guideOf, maskPath, safeBox, TITLE_SAFE } from '../lib/guides.js'

const props = defineProps({
	/** The picture's own size, to find where it sits in the box */
	pictureWidth: { type: Number, default: 0 },
	pictureHeight: { type: Number, default: 0 },
	/** The id of the chosen guide, or null for none */
	ratio: { type: String, default: null },
	/** Whether the title and action safe margins show */
	safe: { type: Boolean, default: false },
})

const root = ref(null)
const size = ref({ width: 0, height: 0 })
const picture = computed(() => containedBox(props.pictureWidth, props.pictureHeight, size.value.width, size.value.height))
const frame = computed(() => guideFrame(picture.value, guideOf(props.ratio)?.ratio ?? null))
const mask = computed(() => maskPath(picture.value, frame.value))
const margins = computed(() => props.safe ? [safeBox(frame.value, ACTION_SAFE), safeBox(frame.value, TITLE_SAFE)] : [])

let observer = null
onMounted(() => {
	observer = new ResizeObserver(([entry]) => {
		size.value = { width: entry.contentRect.width, height: entry.contentRect.height }
	})
	observer.observe(root.value)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
	<!-- Over the picture and under the drawings; the pointer goes through -->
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
