<script setup>
import { createFocusTrap } from 'focus-trap'
import { nextTick, onBeforeUnmount, onMounted, provide, ref } from 'vue'

// A sheet from below on a phone, as high as what it holds and at most up to a strip of the page:
// a tap on that strip, a stroke down and Escape close it, and nothing under it gets the tap.
// The default slot scrolls; the header slot stays above it and the footer slot below it
defineProps({
	/** What the sheet is about, for a screen reader */
	label: { type: String, required: true },
})

const emit = defineEmits(['close'])

// What is inside lays its form out as the sheet's rows (#343): inject('deliverSheet', false)
provide('deliverSheet', true)

/** The sheet with its strip, where the focus stays */
const root = ref(null)
const panel = ref(null)
/** The part that scrolls */
const body = ref(null)
/** Where the focus was before, the button that opened the sheet, so it goes back there */
const opener = document.activeElement
/** Whether the press began on the strip, so the click that follows closes the sheet; the release of a long press that opened it does not (#298) */
let downOnStrip = false
/** Where a stroke down began, while the sheet is scrolled to its top */
let strokeFrom = null
/** How far the sheet follows the finger down, in pixels */
const pulled = ref(0)

/**
 * A phone's keyboard covers the bottom of the layout viewport without
 * shrinking it: the sheet stands on the keyboard, as the Waveform's sheet
 * does, so its footer and the field one writes in stay in sight (#343)
 */
const keyboardRoom = ref(null)
const viewport = window.visualViewport

/** The visual viewport moved or shrank */
async function onViewport() {
	const covered = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
	keyboardRoom.value = covered > 0 ? { paddingBottom: covered + 'px', '--deliver-sheet-room': viewport.height + 'px' } : null
	await nextTick()
	const field = document.activeElement
	if (body.value?.contains(field)) {
		// With some room around it for a field's label, which sits on its top edge
		const [room, box, margin] = [body.value.getBoundingClientRect(), field.getBoundingClientRect(), 24]
		body.value.scrollTop += Math.max(0, box.bottom + margin - room.bottom) - Math.max(0, room.top - box.top + margin)
	}
}

/**
 * The strip closes the sheet on the click, not on the press: removed at the
 * press, the sheet would leave the click to whatever lies under the finger (#298).
 * Captured on the backdrop so a press on the strip while the panel still slides in,
 * whose click lands on the panel, still closes the sheet and never clicks an item (#315).
 *
 * @param {MouseEvent} event - the click following the press
 */
function stripClick(event) {
	if (downOnStrip && (event.target === event.currentTarget || event.detail !== 0)) {
		event.preventDefault()
		event.stopPropagation()
		emit('close')
	}
	downOnStrip = false
}

/**
 * A stroke from the grabber or the header, or from the body while it is at its top
 *
 * @param {TouchEvent} event - a finger on the sheet
 */
function strokeStart(event) {
	strokeFrom = body.value.scrollTop <= 0 || !body.value.contains(event.target) ? event.touches[0].clientY : null
}

/**
 * @param {TouchEvent} event - the finger moves
 */
function strokeMove(event) {
	if (strokeFrom !== null) {
		pulled.value = Math.max(0, event.touches[0].clientY - strokeFrom)
	}
}

/** A stroke down by more than a fifth of the sheet, or 80 px, closes it; a shorter one lets it spring back */
function strokeEnd() {
	const height = panel.value?.offsetHeight ?? 0
	if (strokeFrom !== null && pulled.value > Math.min(80, height / 5)) {
		emit('close')
	}
	strokeFrom = null
	pulled.value = 0
}

/**
 * Escape closes, unless something in the sheet took it already (an open list, a field of its own)
 *
 * @param {KeyboardEvent} event - the key
 */
function onKey(event) {
	if (event.key === 'Escape' && !event.defaultPrevented) {
		event.preventDefault()
		event.stopPropagation()
		emit('close')
	}
}

/**
 * Tab stays inside the sheet. The trap joins `@nextcloud/vue`'s shared stack, as NcModal's does:
 * a trap under the sheet (the app navigation's on a phone) pauses while it is open, and one
 * over it (a confirmation) hands the focus back to it
 */
let trap = null

onMounted(async () => {
	viewport?.addEventListener('resize', onViewport)
	viewport?.addEventListener('scroll', onViewport)
	trap = createFocusTrap(root.value, {
		trapStack: (window._nc_focus_trap ??= []),
		initialFocus: false,
		fallbackFocus: panel.value,
		allowOutsideClick: true,
		escapeDeactivates: false,
		returnFocusOnDeactivate: false,
	})
	trap.activate()
	await nextTick()
	panel.value?.focus({ preventScroll: true })
})
// Before the next view mounts: a dialog opened from the sheet takes the focus after this
onBeforeUnmount(() => {
	viewport?.removeEventListener('resize', onViewport)
	viewport?.removeEventListener('scroll', onViewport)
	trap?.deactivate()
	if (opener?.isConnected) {
		opener.focus({ preventScroll: true })
	}
})
</script>

<template>
	<Teleport to="body">
		<div
			ref="root"
			class="deliver-sheet"
			:style="keyboardRoom"
			@pointerdown.capture="downOnStrip = $event.target === $event.currentTarget"
			@click.capture="stripClick"
			@contextmenu.prevent>
			<div
				ref="panel"
				class="deliver-sheet__panel"
				:class="{ 'deliver-sheet__panel--pulled': pulled > 0 }"
				:style="pulled ? { transform: `translateY(${pulled}px)` } : undefined"
				role="dialog"
				aria-modal="true"
				:aria-label="label"
				tabindex="-1"
				@keydown="onKey"
				@touchstart.passive="strokeStart"
				@touchmove.passive="strokeMove"
				@touchend="strokeEnd"
				@touchcancel="strokeEnd">
				<div class="deliver-sheet__grabber" aria-hidden="true" />
				<div v-if="$slots.header" class="deliver-sheet__header">
					<slot name="header" />
				</div>
				<div ref="body" class="deliver-sheet__body">
					<slot />
				</div>
				<div v-if="$slots.footer" class="deliver-sheet__footer">
					<slot name="footer" />
				</div>
			</div>
		</div>
	</Teleport>
</template>

<style scoped>
/* The page behind, dimmed; it takes every tap meant for the strip, and the page does not scroll under it.
   As high as NcModal's mask, so what opened later lies on top: a confirmation or a list from a sheet, a sheet from a dialog */
.deliver-sheet {
	position: fixed;
	inset: 0;
	z-index: 9998;
	display: flex;
	flex-direction: column;
	justify-content: flex-end;
	background: rgba(0, 0, 0, 0.4);
	touch-action: none;
}

.deliver-sheet__panel {
	--deliver-sheet-row: 54px;
	--deliver-sheet-font-size: 17px;
	--deliver-sheet-icon-size: 24px;
	box-sizing: border-box;
	display: flex;
	flex-direction: column;
	width: 100%;
	max-width: 640px;
	/* Up to a strip of the page, below the notch; dvh follows the toolbars of the browser */
	max-height: calc(var(--deliver-sheet-room, 100dvh) - max(48px, env(safe-area-inset-top) + 24px));
	margin: 0 auto;
	padding: 0 max(calc(3 * var(--default-grid-baseline)), env(safe-area-inset-right)) max(calc(3 * var(--default-grid-baseline)), env(safe-area-inset-bottom)) max(calc(3 * var(--default-grid-baseline)), env(safe-area-inset-left));
	border-radius: var(--border-radius-container-large, 16px) var(--border-radius-container-large, 16px) 0 0;
	background: var(--color-main-background);
	color: var(--color-main-text);
	box-shadow: 0 -2px 16px var(--color-box-shadow);
	animation: deliver-sheet-in 0.2s ease-out;
	outline: none;
}

.deliver-sheet__panel--pulled {
	transition: none;
}

.deliver-sheet__header {
	flex: none;
	padding-bottom: calc(3 * var(--default-grid-baseline));
	font-size: var(--deliver-sheet-font-size);
	font-weight: bold;
	text-align: center;
	overflow-wrap: anywhere;
}

.deliver-sheet__body {
	flex: 1 1 auto;
	/* Its scrollbar in the panel's padding on the right, clear of the groups */
	margin-inline-end: calc(-3 * var(--default-grid-baseline));
	padding-inline-end: calc(3 * var(--default-grid-baseline));
	min-height: 0;
	overflow-y: auto;
	overscroll-behavior: contain;
	touch-action: pan-y;
	font-size: var(--deliver-sheet-font-size);
}

/* A dialog's actions, below what scrolls */
.deliver-sheet__footer {
	flex: none;
	display: flex;
	flex-wrap: wrap;
	gap: calc(2 * var(--default-grid-baseline));
	padding-top: calc(3 * var(--default-grid-baseline));
}

.deliver-sheet__footer > * {
	flex: 1 1 auto;
}

/* Shared sheet blocks and touch-sized rows (#309) */
.deliver-sheet__body :deep(.deliver-sheet__groups) {
	display: flex;
	flex-direction: column;
	gap: calc(3 * var(--default-grid-baseline));
}

.deliver-sheet__body :deep(.deliver-sheet__group) {
	overflow: hidden;
	border-radius: var(--border-radius-large);
	background: var(--color-background-hover);
}

.deliver-sheet__body :deep(.deliver-sheet__group > :not(:first-child)) {
	border-top: 1px solid var(--color-border);
}

.deliver-sheet__body :deep(.deliver-sheet__row),
.deliver-sheet__body :deep(.deliver-sheet__item) {
	box-sizing: border-box;
	display: flex;
	align-items: center;
	gap: calc(4 * var(--default-grid-baseline));
	width: 100%;
	min-width: 0;
	min-height: var(--deliver-sheet-row);
	margin: 0;
	padding: calc(2 * var(--default-grid-baseline)) calc(4 * var(--default-grid-baseline));
	color: var(--color-main-text);
	font-size: var(--deliver-sheet-font-size);
	line-height: 1.3;
}

.deliver-sheet__body :deep(.deliver-sheet__row) {
	flex-wrap: wrap;
	gap: calc(2 * var(--default-grid-baseline)) calc(3 * var(--default-grid-baseline));
}

.deliver-sheet__body :deep(.deliver-sheet__item) {
	border: none;
	border-radius: 0;
	background: none;
	box-shadow: none;
	font: inherit;
	font-size: var(--deliver-sheet-font-size);
	font-weight: normal;
	text-align: start;
	text-decoration: none;
	cursor: pointer;
}

.deliver-sheet__body :deep(.deliver-sheet__item:hover),
.deliver-sheet__body :deep(.deliver-sheet__item:focus-visible) {
	background: var(--color-background-darker);
	outline: none;
}

.deliver-sheet__body :deep(.deliver-sheet__item--disabled),
.deliver-sheet__body :deep(.deliver-sheet__item--disabled:hover) {
	background: none;
	color: var(--color-text-maxcontrast);
	cursor: default;
}

.deliver-sheet__body :deep(.deliver-sheet__item--danger) {
	color: var(--color-error-text);
}

.deliver-sheet__body :deep(.deliver-sheet__label) {
	flex: 1;
	min-width: 0;
	margin: 0;
	font-size: var(--deliver-sheet-font-size);
	font-weight: normal;
}

.deliver-sheet__body :deep(.deliver-sheet__row > .deliver-sheet__label) {
	flex: 1 1 auto;
}

.deliver-sheet__body :deep(label.deliver-sheet__label) {
	cursor: pointer;
}

.deliver-sheet__body :deep(.deliver-sheet__control) {
	flex: none;
	max-width: 100%;
	margin: 0;
	padding: 0;
	border: 0;
	font-size: var(--default-font-size);
}

.deliver-sheet__body :deep(.deliver-sheet__item .icon-vue) {
	flex: none;
	width: var(--deliver-sheet-icon-size);
	min-width: var(--deliver-sheet-icon-size);
	height: var(--deliver-sheet-icon-size);
	min-height: var(--deliver-sheet-icon-size);
	opacity: 1;
}

/* A form in a sheet (#343): a switch, checkbox or radio is a row of its group, or a group of its own, or of a row (.deliver-sheet__switch),
   its text first and the control at the end; a hint under it belongs to it */
.deliver-sheet__body :deep(:is(.deliver-sheet__group > .checkbox-radio-switch, .deliver-sheet__group > ul > li > .checkbox-radio-switch, .checkbox-radio-switch.deliver-sheet__group, .deliver-sheet__switch > .checkbox-radio-switch)) {
	display: flex;
	flex: 1 1 auto;
	align-items: stretch;
	min-height: var(--deliver-sheet-row);
	margin: 0;
	padding: 0;
}

.deliver-sheet__body :deep(:is(.deliver-sheet__group > .checkbox-radio-switch, .deliver-sheet__group > ul > li > .checkbox-radio-switch, .checkbox-radio-switch.deliver-sheet__group, .deliver-sheet__switch > .checkbox-radio-switch) .checkbox-radio-switch__content) {
	box-sizing: border-box;
	flex: 1 1 auto;
	flex-direction: row-reverse;
	align-items: center;
	justify-content: space-between;
	gap: calc(3 * var(--default-grid-baseline));
	max-width: none;
	min-height: var(--deliver-sheet-row);
	padding: calc(2 * var(--default-grid-baseline)) calc(4 * var(--default-grid-baseline));
	border-radius: 0;
	font-size: var(--deliver-sheet-font-size);
	line-height: 1.3;
}

.deliver-sheet__body :deep(.deliver-sheet__group > ul) {
	margin: 0;
}

.deliver-sheet__body :deep(.deliver-sheet__group > ul > li + li) {
	border-top: 1px solid var(--color-border);
}

.deliver-sheet__body :deep(.deliver-sheet__group > p) {
	margin: 0;
	padding: 0 calc(4 * var(--default-grid-baseline)) calc(2 * var(--default-grid-baseline));
	color: var(--color-text-maxcontrast);
	font-size: var(--default-font-size);
}

.deliver-sheet__body :deep(.deliver-sheet__group > .checkbox-radio-switch + p) {
	border-top: none;
}

.deliver-sheet__body :deep(.deliver-sheet__group > :is(form, input, label)) {
	box-sizing: border-box;
	width: 100%;
	margin: 0;
	padding: calc(2 * var(--default-grid-baseline)) calc(4 * var(--default-grid-baseline));
}

/* Section titles over the groups */
.deliver-sheet__panel .deliver-sheet__body :deep(:is(h3, h4)) {
	margin: calc(4 * var(--default-grid-baseline)) calc(4 * var(--default-grid-baseline)) var(--default-grid-baseline);
	color: var(--color-text-maxcontrast);
	font-size: var(--default-font-size);
	font-weight: normal;
}

/* The bar to pull at, as the Comment sheet of the Review view has it */
.deliver-sheet__grabber {
	flex: none;
	position: relative;
	height: 20px;
}

.deliver-sheet__grabber::after {
	content: '';
	position: absolute;
	top: 8px;
	left: 50%;
	width: 40px;
	height: 4px;
	border-radius: 2px;
	background: var(--color-border-maxcontrast);
	transform: translateX(-50%);
}

@keyframes deliver-sheet-in {
	from {
		transform: translateY(100%);
	}
}

@media (prefers-reduced-motion: reduce) {
	.deliver-sheet__panel {
		animation: none;
	}
}
</style>
