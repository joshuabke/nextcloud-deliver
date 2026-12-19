<script setup>
import commentIcon from '@mdi/svg/svg/comment-plus-outline.svg?raw'
import fullscreenExitIcon from '@mdi/svg/svg/fullscreen-exit.svg?raw'
import fullscreenIcon from '@mdi/svg/svg/fullscreen.svg?raw'
import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import DrawingLayer from './DrawingLayer.vue'
import DrawToolbar from './DrawToolbar.vue'
import ZoomPill from './ZoomPill.vue'
import { useFullscreen } from '../composables/fullscreen.js'
import { useGestures } from '../composables/gestures.js'
import { COLORS, drawingsShown } from '../lib/drawing.js'
import { actionFor } from '../lib/hotkeys.js'
import { t } from '../lib/l10n.js'
import { watermarkTile } from '../lib/watermark.js'
import { useCommentsStore } from '../store/comments.js'

// The views hand it what they hand the VideoPlayer; the clock and its events mean nothing to a still
defineOptions({ inheritAttrs: false })

/** The drawing being made for the next Comment */
const draft = defineModel('draft', { type: Array, default: () => [] })

const props = defineProps({
	/** A still: one Frame, no timeline (story 95) */
	version: { type: Object, required: true },
	/** The Comments; the Drawings of those the list shows are on the picture, the selected one's first */
	comments: { type: Array, default: () => [] },
	canComment: { type: Boolean, default: false },
	/** Whether the Comment list is out of sight, so the controls offer a button to comment, as C does; in fullscreen they always do */
	commentButton: { type: Boolean, default: false },
	watermark: { type: String, default: null },
	drawing: { type: Boolean, default: false },
})

const emit = defineEmits(['comment', 'swipe', 'update:drawing'])

const root = ref(null)
const picture = ref({ width: 0, height: 0 })
const isMobile = useIsMobile()
const { fullscreen, filling, toggle: toggleFullscreen, exit: leaveFullscreen } = useFullscreen(root)
const stage = useTemplateRef('stage')
/** On a phone: tap for fullscreen, two fingers to zoom, a swipe to the next Asset (story 104); on a desktop Ctrl and the wheel zoom and a drag pans (story 207) */
const { zoom, panning, reset: resetZoom, step: stepZoom, listeners: gestures } = useGestures({
	tap: () => {
		if (isMobile.value) {
			toggleFullscreen()
		}
	},
	swipe: (step) => emit('swipe', step),
}, computed(() => !props.drawing), { stage })
const tool = ref('pen')
const color = ref(COLORS[0])
const store = useCommentsStore()

/** Every Comment of a still is on its one Frame: the Drawings of those the list shows, all at once */
const shownDrawings = computed(() => props.drawing
	? []
	: drawingsShown(props.comments, 0, { listed: store.listed, selected: store.selected, resolved: store.filter.show === 'resolved' }))

watch(() => props.version.id, () => resetZoom())

/* No frame to expose: the Review view reads a missing one as Frame 0, the only one a still has */
defineExpose({
	pause: () => {},
	/**
	 * @param {{id: number}} comment - the Comment picked in the list: Show the drawing selects it, so its Drawing comes first
	 */
	show: (comment) => {
		store.selected = comment.id
	},
})

/**
 * @param {Event} event - the picture has loaded
 */
function onLoad(event) {
	picture.value = { width: event.target.naturalWidth, height: event.target.naturalHeight }
}

/**
 * C comments on the still, as it does on a Frame; F goes in and out of fullscreen; + and − zoom, 0 and T fit (story 207); Esc ends drawing, the strokes kept, as Done does
 *
 * @param {KeyboardEvent} event - the keystroke
 */
function onKey(event) {
	const action = actionFor(event)
	const actions = {
		fullscreen: toggleFullscreen,
		zoomIn: () => stepZoom(1),
		zoomOut: () => stepZoom(-1),
		zoomFit: resetZoom,
		...(props.canComment ? { comment } : {}),
		...(props.drawing ? { clearRange: () => emit('update:drawing', false) } : {}),
	}
	const run = action === null ? null : actions[action]
	if (run) {
		event.preventDefault()
		run()
	}
}

/** C or the Comment button; fullscreen ends, so the field shows */
async function comment() {
	if (fullscreen.value) {
		await leaveFullscreen()
	}
	emit('comment', { inFrame: 0, outFrame: null })
}

onMounted(() => {
	window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
	window.removeEventListener('keydown', onKey)
})
</script>

<template>
	<div ref="root" class="deliver-still" :class="{ 'deliver-still--filling': filling }">
		<div ref="stage" class="deliver-still__stage" v-on="gestures">
			<div
				class="deliver-still__zoom"
				:class="{ 'deliver-still__zoom--pannable': zoom.scale > 1 && !drawing, 'deliver-still__zoom--panning': panning }"
				:style="zoom.scale > 1 ? { transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})` } : null">
				<img
					v-if="version.url"
					class="deliver-still__picture"
					:src="version.url"
					:alt="version.name"
					draggable="false"
					@load="onLoad">
				<DrawingLayer
					v-model:draft="draft"
					:pictureWidth="picture.width"
					:pictureHeight="picture.height"
					:shown="shownDrawings"
					:editing="drawing"
					:tool="tool"
					:color="color" />
			</div>
			<ZoomPill
				v-if="zoom.scale > 1 && !drawing"
				:scale="zoom.scale"
				@zoomIn="stepZoom(1)"
				@zoomOut="stepZoom(-1)"
				@fit="resetZoom" />
			<div v-if="watermark" class="deliver-still__watermark" :style="{ backgroundImage: watermarkTile(watermark) }" />
			<DrawToolbar
				v-if="drawing"
				v-model:tool="tool"
				v-model:color="color"
				v-model:draft="draft"
				@done="emit('update:drawing', false)" />
		</div>
		<div class="deliver-still__controls">
			<span class="deliver-still__size">{{ picture.width ? `${picture.width} × ${picture.height}` : '' }}</span>
			<NcButton
				v-if="canComment && (commentButton || fullscreen)"
				variant="tertiary"
				:aria-label="t('deliver', 'Comment (C)')"
				:title="t('deliver', 'Comment (C)')"
				@click="comment">
				<template #icon>
					<NcIconSvgWrapper :svg="commentIcon" />
				</template>
			</NcButton>
			<NcButton
				variant="tertiary"
				:aria-label="fullscreen ? t('deliver', 'Leave fullscreen') : t('deliver', 'Fullscreen')"
				:title="fullscreen ? t('deliver', 'Leave fullscreen') : t('deliver', 'Fullscreen')"
				@click="toggleFullscreen">
				<template #icon>
					<NcIconSvgWrapper :svg="fullscreen ? fullscreenExitIcon : fullscreenIcon" />
				</template>
			</NcButton>
		</div>
	</div>
</template>

<style scoped>
.deliver-still {
	display: flex;
	flex-direction: column;
	height: 100%;
	background: var(--color-main-background);
	/* A finger held on the picture must not select text or open the callout */
	user-select: none;
	-webkit-user-select: none;
	-webkit-touch-callout: none;
}

.deliver-still__stage {
	position: relative;
	flex: 1;
	min-height: 160px;
	overflow: hidden;
	background: #000;
	touch-action: none;
}

.deliver-still__zoom {
	position: absolute;
	inset: 0;
}

/* Zoomed in, the mouse grabs the picture to move it (story 207) */
.deliver-still__zoom--pannable {
	cursor: grab;
}

.deliver-still__zoom--panning {
	cursor: grabbing;
}

/* Fullscreen without the browser's help: the viewer covers the window */
.deliver-still--filling {
	position: fixed;
	inset: 0;
	z-index: 10000;
	padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
}

.deliver-still__picture {
	position: absolute;
	inset: 0;
	width: 100%;
	height: 100%;
	object-fit: contain;
}

.deliver-still__watermark {
	position: absolute;
	inset: 0;
	pointer-events: none;
}

.deliver-still__controls {
	display: flex;
	align-items: center;
	justify-content: flex-end;
	gap: calc(2 * var(--default-grid-baseline));
	padding: var(--default-grid-baseline) calc(2 * var(--default-grid-baseline));
	border-top: 1px solid var(--color-border);
}

.deliver-still__size {
	color: var(--color-text-maxcontrast);
	font-family: monospace;
	font-size: 13px;
}
</style>
