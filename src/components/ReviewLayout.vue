<script setup>
import commentsIcon from '@mdi/svg/svg/comment-text-multiple-outline.svg?raw'
import panelIcon from '@mdi/svg/svg/dock-right.svg?raw'
import moreIcon from '@mdi/svg/svg/dots-horizontal.svg?raw'
import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import ContextMenu from './ContextMenu.vue'
import { landscape, sheet } from '../composables/panel.js'
import { t } from '../lib/l10n.js'

/** Whether the panel beside the player is open; on a phone it always is, under the player */
const panelOpen = defineModel('panelOpen', { type: Boolean, default: true })

defineProps({
	/** What does not fit into a phone's bar: { items, head, title } as ContextMenu takes them, or null */
	menu: { type: Object, default: null },
	/** A Review Link of a Project that chose light (story 199): the bar and the Comments light, the player dark as ever */
	light: { type: Boolean, default: false },
})

/** Whether the menu's sheet is open; turned sideways it goes, and stays closed when upright again */
const menuOpen = ref(false)
defineExpose({
	/** Closes the menu's sheet, as when the view could not follow what its head changed */
	closeMenu: () => {
		menuOpen.value = false
	},
})

/**
 * Below 1024 px a phone: upright, the picture takes the room and only the
 * field to write in sits below it, the Comment list comes up in its place;
 * sideways, the picture fills the window under a slim bar and the list opens beside it
 */
const isMobile = useIsMobile()
const sideways = computed(() => isMobile.value && landscape.value)
const upright = computed(() => isMobile.value && !landscape.value)
watch(upright, () => {
	menuOpen.value = false
})
const { level, aside, writing } = sheet
/**
 * The Review view takes the whole window; Nextcloud's header and footer step
 * aside. Down to the screen's edges too: without viewport-fit some browsers
 * (Firefox on the iPhone) leave the strip by the rounded corners and the
 * home indicator blank; the view pads its content out of it instead.
 */
const viewport = document.querySelector('meta[name=viewport]')
const viewportBefore = viewport?.content
onMounted(() => {
	document.body.classList.add('deliver-review')
	if (viewport) {
		viewport.content = viewportBefore + ', viewport-fit=cover'
	}
})
onBeforeUnmount(() => {
	document.body.classList.remove('deliver-review')
	if (viewport) {
		viewport.content = viewportBefore
	}
	level.value = 0
	writing.value = false
})

/** Where the finger came down on the grabber */
let grab = null

/**
 * @param {PointerEvent} event - a finger on the grabber
 */
function grabStart(event) {
	grab = event.clientY
	event.currentTarget.setPointerCapture?.(event.pointerId)
}

/**
 * Up or down by a stroke, either way by a tap (story 106)
 *
 * @param {PointerEvent} event - the finger lifts
 */
function grabEnd(event) {
	if (grab === null) {
		return
	}
	const dy = event.clientY - grab
	grab = null
	if (Math.abs(dy) < 10) {
		step()
	} else {
		level.value = Math.max(0, Math.min(2, level.value + (dy < 0 ? 1 : -1)))
	}
}

/** A tap: one level up, and from the top back to the middle */
function step() {
	level.value = level.value === 2 ? 1 : level.value + 1
}
</script>

<template>
	<!-- The Review view is dark in any theme, like every video tool: the picture is what should stand out.
		It hangs off the body: Nextcloud's content area carries a backdrop filter, which makes that area,
		not the window, the frame for anything fixed; on the iPhone the view ended up under the header -->
	<Teleport to="body">
		<div
			class="deliver-layout"
			:class="{
				'deliver-layout--mobile': isMobile,
				'deliver-layout--upright': upright,
				'deliver-layout--sideways': sideways,
				'deliver-layout--down': upright && level === 0,
				'deliver-layout--middle': upright && level === 1 && !writing,
				'deliver-layout--up': upright && level === 2 && !writing,
				'deliver-layout--writing': isMobile && writing,
				'deliver-layout--light': light,
			}">
			<!-- Sideways a slim one; while writing there the keyboard leaves no room for it -->
			<div v-show="!(sideways && writing)" class="deliver-layout__bar">
				<div class="deliver-layout__start">
					<slot name="start" />
				</div>
				<div v-if="!isMobile" class="deliver-layout__center">
					<slot name="center" />
				</div>
				<div class="deliver-layout__end">
					<slot name="end" />
					<!-- What does not fit into a phone's bar upright, in the same sheet as an Asset's menu (#342); sideways the bar is wide enough for all of it as icons -->
					<template v-if="isMobile && menu?.items.length">
						<template v-if="sideways">
							<NcButton
								v-for="item in menu.items"
								:key="item.label"
								variant="tertiary"
								:href="item.href"
								:download="item.download"
								:disabled="item.disabled"
								:aria-label="item.label"
								:title="item.label"
								@click="item.action?.()">
								<template #icon>
									<NcIconSvgWrapper :svg="item.icon" />
								</template>
							</NcButton>
						</template>
						<NcButton
							v-else
							variant="tertiary"
							:aria-label="t('deliver', 'More')"
							@click="menuOpen = true">
							<template #icon>
								<NcIconSvgWrapper :svg="moreIcon" />
							</template>
						</NcButton>
						<ContextMenu
							v-if="menuOpen && upright"
							:x="0"
							:y="0"
							v-bind="menu"
							@close="menuOpen = false" />
					</template>
					<!-- Sideways the list beside the picture, from the bar: over the picture the button covered it -->
					<NcButton
						v-if="sideways"
						variant="tertiary"
						:pressed="aside"
						:aria-label="aside ? t('deliver', 'Hide Comments') : t('deliver', 'Show Comments')"
						@click="aside = !aside">
						<template #icon>
							<NcIconSvgWrapper :svg="commentsIcon" />
						</template>
					</NcButton>
					<NcButton
						v-if="!isMobile"
						variant="tertiary"
						:pressed="panelOpen"
						:aria-label="panelOpen ? t('deliver', 'Hide Comments') : t('deliver', 'Show Comments')"
						:title="panelOpen ? t('deliver', 'Hide Comments') : t('deliver', 'Show Comments')"
						@click="panelOpen = !panelOpen">
						<template #icon>
							<NcIconSvgWrapper :svg="panelIcon" />
						</template>
					</NcButton>
				</div>
			</div>
			<slot name="notice" />
			<div class="deliver-layout__body" :class="{ 'deliver-layout__body--wide': !panelOpen && !isMobile }">
				<div class="deliver-layout__main">
					<slot />
				</div>
				<div v-show="sideways ? aside : panelOpen || isMobile" class="deliver-layout__panel">
					<button
						v-if="upright"
						type="button"
						class="deliver-layout__grabber"
						:aria-label="level === 2 ? t('deliver', 'Show the picture') : t('deliver', 'Pull the Comments up')"
						@pointerdown="grabStart"
						@pointerup="grabEnd"
						@pointercancel="grab = null"
						@keydown.enter.prevent="step"
						@keydown.space.prevent="step" />
					<slot name="panel" />
				</div>
			</div>
		</div>
	</Teleport>
</template>

<style>
/* While the Review view is open, Nextcloud's header and the public page's footer step aside */
body.deliver-review #header,
body.deliver-review footer {
	display: none !important;
}

/* Words beside an icon or a value that says it alone go first where the bar gets tight; a button keeps its aria-label */
@media (max-width: 1279px) {
	.deliver-layout__label {
		display: none;
	}
}

/* A menu button with its arrow after the text, as a select has it */
.deliver-caret-after .button-vue__wrapper {
	flex-direction: row-reverse;
}
</style>

<style scoped>
/* Dark, the whole view; on a light Review Link (story 199) the player alone, the rest in Nextcloud's light */
.deliver-layout:not(.deliver-layout--light),
.deliver-layout--light .deliver-layout__main {
	--color-main-background: #141416;
	--color-main-background-rgb: 20, 20, 22;
	--color-main-text: #ececef;
	--color-text-maxcontrast: #9a9aa2;
	--color-border: #2a2a2f;
	--color-border-dark: #3a3a40;
	--color-border-maxcontrast: #56565e;
	--color-background-hover: rgba(255, 255, 255, 0.08);
	--color-background-dark: #1f1f23;
	--color-background-darker: #27272c;
	--color-primary-element-light: rgba(255, 255, 255, 0.1);
	--color-primary-element-light-hover: rgba(255, 255, 255, 0.16);
	--color-primary-element-light-text: #ececef;
	/* Note cards take their tint from these */
	--color-success: #17301d;
	--color-success-text: #5fd068;
	--color-info: #15283a;
	--color-info-text: #6ea8ff;
	--color-warning: #35290f;
	--color-warning-text: #f5c518;
	--color-error: #3a1818;
	--color-error-text: #ff7b72;
	--deliver-card: #19191c;
	--deliver-comment: #1c1c20;
	--deliver-comment-selected: #26262b;
	--deliver-timecode: #6ea8ff;
	color: var(--color-main-text);
	color-scheme: dark;
}

.deliver-layout--light {
	--deliver-card: var(--color-main-background);
	--deliver-comment: var(--color-background-hover);
	--deliver-comment-selected: var(--color-background-dark);
	--deliver-timecode: var(--color-primary-element-light-text);
	/* What dims the Comments under the name form */
	--deliver-gate: rgba(255, 255, 255, 0.78);
	/* The Frame a Comment is being written on, and its Drawing: the yellow, dark enough to read on white */
	--deliver-mark: #7a5c00;
	color-scheme: light;
}

.deliver-layout {
	position: fixed;
	inset: 0;
	z-index: 1000;
	display: flex;
	padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
	flex-direction: column;
	min-width: 0;
	/* A Review Link's Project may give the page round the player a background (story 199); the player stays dark */
	background: var(--deliver-brand-grain, none), var(--deliver-brand-gradient, var(--color-main-background));
	color: var(--color-main-text);
}

.deliver-layout:not(.deliver-layout--light) {
	--color-text-maxcontrast: var(--deliver-brand-muted, #9a9aa2);
}

/* The player's side dark in either look, the Project's background round it (above) */
.deliver-layout__main {
	background: var(--color-main-background);
}

@media (prefers-reduced-transparency: reduce) {
	.deliver-layout {
		--deliver-brand-grain: none;
	}
}

.deliver-layout__bar {
	display: grid;
	/* The end never under its buttons' width, or they would lie over the arrows in the middle; the name gives way */
	grid-template-columns: minmax(0, 1fr) auto minmax(max-content, 1fr);
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
	min-height: 56px;
	padding: 0 calc(3 * var(--default-grid-baseline));
	border-bottom: 1px solid var(--color-border);
}

.deliver-layout__start,
.deliver-layout__center,
.deliver-layout__end {
	display: flex;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
	min-width: 0;
}

.deliver-layout__end {
	justify-content: flex-end;
}

/* The views' own title in the bar, and their notes above the picture */
:slotted(.deliver-layout__title) {
	margin: 0;
	font-size: 16px;
	/* Nextcloud gives headings more; with a Due Date over or under it the name fits the slim bar sideways */
	line-height: 1.25;
	font-weight: bold;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

:slotted(.deliver-layout__notice) {
	margin: calc(2 * var(--default-grid-baseline)) calc(3 * var(--default-grid-baseline)) 0;
}

.deliver-layout__body {
	display: grid;
	grid-template-columns: minmax(0, 1fr) 440px;
	flex: 1;
	min-height: 0;
}

.deliver-layout__body--wide {
	grid-template-columns: minmax(0, 1fr);
}

.deliver-layout__main {
	display: flex;
	flex-direction: column;
	min-height: 0;
	min-width: 0;
}

.deliver-layout__panel {
	display: flex;
	flex-direction: column;
	min-height: 0;
	border-inline-start: 1px solid var(--color-border);
	overflow: hidden;
}

/* On a phone: the bar in one row, the player on top at its width, the Comments below; the page itself does not scroll */
.deliver-layout--mobile .deliver-layout__bar {
	display: flex;
	min-height: 48px;
	padding: 0 var(--default-grid-baseline);
	gap: var(--default-grid-baseline);
}

/* Sideways the picture has little height to give: the bar takes no more than its buttons */
.deliver-layout--sideways .deliver-layout__bar {
	box-sizing: border-box;
	min-height: 44px;
}

.deliver-layout--mobile .deliver-layout__start {
	flex: 1;
	gap: var(--default-grid-baseline);
}

.deliver-layout--mobile .deliver-layout__end {
	flex: none;
	gap: 2px;
}

.deliver-layout--mobile .deliver-layout__body {
	display: flex;
	flex-direction: column;
	overflow: hidden;
}

/* The grabber: a short bar to pull the list up over the picture and back; the resets keep Nextcloud's button style away */
.deliver-layout__grabber {
	flex: none;
	position: relative;
	width: 100%;
	height: 20px;
	min-height: 0;
	margin: 0;
	padding: 0;
	border: none;
	border-radius: 0;
	background: none;
	cursor: grab;
	touch-action: none;
}

.deliver-layout__grabber::after {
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

/* Upright: the list waits below the grabber until it is pulled up */
.deliver-layout--down :deep(.deliver-comments__head),
.deliver-layout--down :deep(.deliver-comments__list),
.deliver-layout--down :deep(.deliver-comments__empty) {
	display: none;
}

/* Halfway: a 16:9 picture at full width with its timeline and controls (74 px; Compare keeps its own room), the list below */
.deliver-layout--upright.deliver-layout--middle .deliver-layout__main {
	--deliver-player-foot: 74px;
	flex: none;
	height: calc(56.25vw + var(--deliver-player-foot));
}

/* A Version with sound has a 48 px bar (+16 px), so the picture keeps its 16:9 height (#320) */
.deliver-layout--upright.deliver-layout--middle .deliver-layout__main:has(.deliver-player__timeline--wave) {
	--deliver-player-foot: 90px;
}

/* Compare's markers and controls need more; 136.5 px where its controls wrap. Keyed on Compare, not on the missing player: while the next Asset loads no player is mounted, and the list would jump */
.deliver-layout--upright.deliver-layout--middle .deliver-layout__main:has(.deliver-compare) {
	--deliver-player-foot: 102px;
}

@media (max-width: 440px) {
	.deliver-layout--upright.deliver-layout--middle .deliver-layout__main:has(.deliver-compare) {
		--deliver-player-foot: 136.5px;
	}
}

/* Pulled up: of the player only its timeline and controls stay (in Compare with its A/B switch), the picture plays on unseen */
.deliver-layout--upright.deliver-layout--up .deliver-layout__main {
	flex: none;
}

.deliver-layout--upright.deliver-layout--middle .deliver-layout__panel,
.deliver-layout--upright.deliver-layout--up .deliver-layout__panel {
	position: relative;
	flex: 1;
}

/* Pulled out, the grabber sits in the middle of the list's head row, between its filter and its buttons (in Compare, beside its heading) */
.deliver-layout--middle .deliver-layout__grabber,
.deliver-layout--up .deliver-layout__grabber {
	position: absolute;
	top: 0;
	left: 50%;
	z-index: 1;
	width: 72px;
	height: 52px;
	transform: translateX(-50%);
}

.deliver-layout--middle .deliver-layout__grabber::after,
.deliver-layout--up .deliver-layout__grabber::after {
	top: 24px;
}

.deliver-layout--up :deep(.deliver-player__stage),
.deliver-layout--up :deep(.deliver-still__stage) {
	flex: 0 0 0;
	min-height: 0;
}

/* Compare's pictures and Waveforms too: they kept their least height, so the list stopped under them, lower with the Waveforms than halfway.
	Specific enough to win over Compare's own heights (with the Waveforms, and the lanes of two pieces of audio on a phone) */
.deliver-layout--upright.deliver-layout--up :deep(.deliver-compare .deliver-compare__stage),
.deliver-layout--upright.deliver-layout--up :deep(.deliver-compare .deliver-compare__lanes) {
	flex: 0 0 0;
	min-height: 0;
	overflow: hidden;
	border: none;
}

/* Writing: the list steps aside, so the picture and the field both stay above the keyboard */
.deliver-layout--writing :deep(.deliver-comments__head),
.deliver-layout--writing :deep(.deliver-comments__list),
.deliver-layout--writing :deep(.deliver-comments__empty),
.deliver-layout--writing .deliver-layout__grabber {
	display: none;
}

/* Upright: the picture as large as the room allows, the field below it */
.deliver-layout--upright .deliver-layout__main {
	flex: 1;
}

.deliver-layout--upright .deliver-layout__panel {
	flex: none;
	max-height: 100%;
	border-inline-start: none;
	border-top: 1px solid var(--color-border);
}

/* Sideways: the picture fills the room under the bar, the list opens beside it, as a live chat does */
.deliver-layout--sideways .deliver-layout__body {
	flex-direction: row;
}

.deliver-layout--sideways .deliver-layout__main {
	position: relative;
	flex: 1;
}

.deliver-layout--sideways .deliver-layout__panel {
	flex: none;
	width: min(360px, 45%);
}
</style>
