<script setup>
import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcNoteCard from '@nextcloud/vue/components/NcNoteCard'
import ColorWheel from './ColorWheel.vue'
import DeliverDialog from './DeliverDialog.vue'
import LinkLanding from './LinkLanding.vue'
import SegmentedControl from './SegmentedControl.vue'
import { getProject } from '../api.js'
import { useBusy } from '../composables/busy.js'
import { DEFAULT_TINT, logoProblem, MOST_COLORS, pageLook, sampleAssets } from '../lib/branding.js'
import { t } from '../lib/l10n.js'
import { useProjectsStore } from '../store/projects.js'

// The look of a Project's Review Links, edited beside the page itself (story 199): the controls on one side, the
// Review Link page as Reviewers will see it on the other, with the Project's own Assets, changing as they change.
// Nothing is kept until Save.
const props = defineProps({
	/** The Project, with its branding */
	project: { type: Object, required: true },
})

const emit = defineEmits(['close'])

const store = useProjectsStore()
const { busy, error, run } = useBusy()
const isMobile = useIsMobile()

const THEMES = [
	{ id: 'dark', label: t('deliver', 'Dark') },
	{ id: 'light', label: t('deliver', 'Light') },
]
/** What a new colour on the wheel starts as: deep on dark, pale on light */
const LIGHTNESS = { dark: 0.3, light: 0.85 }

const saved = props.project.branding ?? { accent: null, theme: 'dark', background: [], tint: DEFAULT_TINT, grain: 0, logo: null }
const theme = ref(saved.theme)
const accent = ref(saved.accent)
const background = ref([...(saved.background ?? [])])
const tint = ref(saved.tint ?? DEFAULT_TINT)
const grain = ref(saved.grain ?? 0)
/** The colour chosen on the wheel */
const chosen = ref(background.value.length ? 0 : -1)
/** A logo picked here and not handed in yet, or null to take the saved one away; undefined leaves the saved one */
const logoFile = ref(undefined)
const logoPreview = ref(null)
const picker = ref(null)

/** The look as the page will take it */
const look = computed(() => pageLook({ accent: accent.value, theme: theme.value, background: background.value, tint: tint.value, grain: grain.value }))
const logo = computed(() => logoFile.value === undefined ? saved.logo : logoPreview.value)
/** Nextcloud's colours of the look in the box, as the page's body has them, and the look's own */
const previewTheme = computed(() => ({ ['data-theme-' + theme.value]: '' }))

/** The Project's first Assets, as the page lists them */
const assets = ref([])
const link = computed(() => ({ title: props.project.name, description: null, downloadAll: null, memberUrl: null }))
getProject(props.project.id).then((found) => {
	assets.value = sampleAssets(found.assets ?? [])
}).catch(() => {
	assets.value = []
})

// The page drawn at a desktop's width and scaled into the box; on a phone at its own width, as a phone shows it
const PAGE_WIDTH = 1000
const frame = ref(null)
const frameSize = ref({ width: PAGE_WIDTH, height: 600 })
const scale = computed(() => isMobile.value ? 1 : Math.min(1, frameSize.value.width / PAGE_WIDTH))
const pageStyle = computed(() => ({
	width: frameSize.value.width / scale.value + 'px',
	height: frameSize.value.height / scale.value + 'px',
	transform: `scale(${scale.value})`,
	...look.value.variables,
}))
let observer = null
onMounted(() => {
	observer = new ResizeObserver(([entry]) => {
		frameSize.value = { width: entry.contentRect.width, height: entry.contentRect.height }
	})
	observer.observe(frame.value)
})
onBeforeUnmount(() => {
	observer?.disconnect()
	if (logoPreview.value) {
		URL.revokeObjectURL(logoPreview.value)
	}
})

watch(background, (colors) => {
	if (chosen.value >= colors.length) {
		chosen.value = colors.length - 1
	}
})

/** A colour where there is room: deep on dark, pale on light, at a hue the others leave */
function addColor() {
	const hues = ['#4a2f6b', '#1f4f6e', '#6b3a2a']
	const pale = ['#e8d6ff', '#d6ecff', '#ffe0d1']
	const start = (theme.value === 'light' ? pale : hues).find((each) => !background.value.includes(each)) ?? hues[0]
	background.value = [...background.value, start]
	chosen.value = background.value.length - 1
}

/**
 * @param {number} index - which colour
 * @param {string} color - its new value from the colour field
 */
function setColor(index, color) {
	background.value = background.value.map((each, i) => i === index ? color : each)
	chosen.value = index
}

/** Takes the chosen colour off the background */
function removeColor() {
	background.value = background.value.filter((each, i) => i !== chosen.value)
}

/** Why a logo picked here would be refused, told before anything is saved */
const LOGO_PROBLEMS = {
	type: t('deliver', 'A logo is a PNG, JPEG or WebP picture. SVG is not taken, as it can carry scripts.'),
	bytes: t('deliver', 'A logo has at most 1 MB'),
	side: t('deliver', 'A logo is at most 4096 pixels wide and high'),
}

/**
 * Takes a picked logo into the page, if the server will take it too
 *
 * @param {Event} event - the file input's change
 */
async function picked(event) {
	const file = event.target.files?.[0]
	event.target.value = ''
	if (!file) {
		return
	}
	error.value = null
	const url = URL.createObjectURL(file)
	let problem = logoProblem(file)
	if (!problem) {
		const picture = new Image()
		picture.src = url
		try {
			await picture.decode()
			problem = logoProblem(file, { width: picture.naturalWidth, height: picture.naturalHeight })
		} catch {
			problem = 'type'
		}
	}
	if (problem) {
		URL.revokeObjectURL(url)
		error.value = LOGO_PROBLEMS[problem]
		return
	}
	if (logoPreview.value) {
		URL.revokeObjectURL(logoPreview.value)
	}
	logoFile.value = file
	logoPreview.value = url
}

/** Takes the logo off the page, the saved one too once saved */
function removeLogo() {
	logoFile.value = null
	logoPreview.value = null
}

/** Keeps the logo first, as only the server reads it to the end, then the look, and closes */
function save() {
	return run(async () => {
		if (logoFile.value !== undefined && (logoFile.value !== null || saved.logo)) {
			await store.setLogo(props.project.id, logoFile.value)
		}
		await store.save(props.project.id, {
			theme: theme.value,
			accent: accent.value ?? '',
			background: background.value,
			tint: tint.value,
			grain: grain.value,
		})
		emit('close')
	})
}
</script>

<template>
	<DeliverDialog
		:name="t('deliver', 'Look of the Review Links')"
		size="large"
		sheet
		@closing="emit('close')">
		<div class="deliver-brand-editor">
			<div class="deliver-brand-editor__controls">
				<div class="deliver-brand-editor__row">
					<span id="deliver-brand-editor-theme" class="deliver-brand-editor__label">{{ t('deliver', 'Appearance') }}</span>
					<SegmentedControl v-model="theme" :options="THEMES" aria-labelledby="deliver-brand-editor-theme" />
				</div>

				<div class="deliver-brand-editor__group" role="group" aria-labelledby="deliver-brand-editor-background">
					<span id="deliver-brand-editor-background" class="deliver-brand-editor__label">{{ t('deliver', 'Background') }}</span>
					<p class="deliver-brand-editor__hint">
						{{ t('deliver', 'Up to three colours, blended into a gradient. Place them on the wheel or pick them below.') }}
					</p>
					<div class="deliver-brand-editor__wheel">
						<ColorWheel
							v-model="background"
							v-model:chosen="chosen"
							:lightness="LIGHTNESS[theme]"
							:disabled="busy" />
					</div>
					<div class="deliver-brand-editor__swatches">
						<input
							v-for="(color, index) in background"
							:key="index"
							type="color"
							class="deliver-brand-editor__swatch"
							:class="{ 'deliver-brand-editor__swatch--chosen': index === chosen }"
							:value="color"
							:disabled="busy"
							:aria-label="t('deliver', 'Background colour {number}', { number: index + 1 })"
							@focus="chosen = index"
							@input="setColor(index, $event.target.value)">
						<NcButton
							v-if="background.length < MOST_COLORS"
							variant="secondary"
							:disabled="busy"
							@click="addColor">
							{{ t('deliver', 'Add colour') }}
						</NcButton>
						<NcButton
							v-if="chosen >= 0"
							variant="tertiary"
							:disabled="busy"
							@click="removeColor">
							{{ t('deliver', 'Remove colour') }}
						</NcButton>
					</div>
					<template v-if="background.length">
						<label class="deliver-brand-editor__slider">
							<span>{{ t('deliver', 'Strength') }}</span>
							<input
								v-model.number="tint"
								type="range"
								min="0"
								max="100"
								step="1"
								:disabled="busy">
							<span class="deliver-brand-editor__value">{{ t('deliver', '{percent} %', { percent: tint }) }}</span>
						</label>
						<label class="deliver-brand-editor__slider">
							<span>{{ t('deliver', 'Grain') }}</span>
							<input
								v-model.number="grain"
								type="range"
								min="0"
								max="100"
								step="1"
								:disabled="busy">
							<span class="deliver-brand-editor__value">{{ t('deliver', '{percent} %', { percent: grain }) }}</span>
						</label>
						<p v-if="look.lowered" class="deliver-brand-editor__hint" data-test="branding-lowered">
							{{ t('deliver', 'Shown at {percent} %, so that text stays readable on every part of the page.', { percent: look.tint }) }}
						</p>
					</template>
				</div>

				<div class="deliver-brand-editor__row">
					<label for="deliver-brand-editor-accent" class="deliver-brand-editor__label">{{ t('deliver', 'Accent colour') }}</label>
					<span class="deliver-brand-editor__inline">
						<input
							id="deliver-brand-editor-accent"
							type="color"
							class="deliver-brand-editor__swatch"
							:value="accent ?? '#0082c9'"
							:disabled="busy"
							@input="accent = $event.target.value">
						<NcButton
							v-if="accent"
							variant="tertiary"
							:disabled="busy"
							@click="accent = null">
							{{ t('deliver', 'Use Nextcloud\'s colour') }}
						</NcButton>
					</span>
				</div>

				<div class="deliver-brand-editor__row">
					<span class="deliver-brand-editor__label">{{ t('deliver', 'Logo') }}</span>
					<span class="deliver-brand-editor__inline">
						<input
							ref="picker"
							type="file"
							accept="image/png,image/jpeg,image/webp"
							class="deliver-brand-editor__file"
							:aria-label="t('deliver', 'Logo')"
							@change="picked">
						<NcButton :disabled="busy" @click="picker.click()">
							{{ logo ? t('deliver', 'Replace logo…') : t('deliver', 'Upload logo…') }}
						</NcButton>
						<NcButton
							v-if="logo"
							variant="tertiary"
							:disabled="busy"
							@click="removeLogo">
							{{ t('deliver', 'Remove logo') }}
						</NcButton>
					</span>
				</div>
				<p class="deliver-brand-editor__hint">
					{{ t('deliver', 'PNG, JPEG or WebP, up to 1 MB. It stands at the top of the Review Link, so pick one that shows on the appearance above.') }}
				</p>
				<NcNoteCard v-if="error" type="error">
					{{ error }}
				</NcNoteCard>
			</div>

			<div class="deliver-brand-editor__preview">
				<p class="deliver-brand-editor__hint">
					{{ t('deliver', 'The Review Link page as Reviewers will see it, with this Project\'s Assets') }}
				</p>
				<div ref="frame" class="deliver-brand-editor__frame">
					<!-- Only to look at: nothing in it takes a click or the keyboard's focus -->
					<div
						class="deliver-brand-editor__page"
						:style="pageStyle"
						v-bind="previewTheme"
						inert
						data-test="branding-preview">
						<LinkLanding
							:link="link"
							:assets="assets"
							:logo="logo"
							:light="theme === 'light'"
							contained />
					</div>
				</div>
			</div>
		</div>
		<template #actions>
			<NcButton :disabled="busy" @click="emit('close')">
				{{ t('deliver', 'Cancel') }}
			</NcButton>
			<NcButton variant="primary" :disabled="busy" @click="save">
				{{ t('deliver', 'Save') }}
			</NcButton>
		</template>
	</DeliverDialog>
</template>

<style scoped>
/* Controls beside the page; on a phone the page above them, staying in sight while they scroll */
.deliver-brand-editor {
	display: grid;
	grid-template-columns: 340px minmax(0, 1fr);
	gap: calc(4 * var(--default-grid-baseline));
	height: min(75vh, 760px);
}

.deliver-brand-editor__controls {
	display: flex;
	flex-direction: column;
	gap: calc(3 * var(--default-grid-baseline));
	min-height: 0;
	overflow-y: auto;
	padding-inline-end: calc(2 * var(--default-grid-baseline));
}

.deliver-brand-editor__preview {
	display: flex;
	flex-direction: column;
	gap: var(--default-grid-baseline);
	min-height: 0;
}

.deliver-brand-editor__frame {
	position: relative;
	flex: 1;
	min-height: 0;
	overflow: hidden;
	border: 1px solid var(--color-border-dark);
	border-radius: var(--border-radius-large);
}

.deliver-brand-editor__page {
	position: absolute;
	top: 0;
	left: 0;
	transform-origin: 0 0;
	pointer-events: none;
}

.deliver-brand-editor__row {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: calc(2 * var(--default-grid-baseline));
}

.deliver-brand-editor__group {
	display: flex;
	flex-direction: column;
	gap: calc(2 * var(--default-grid-baseline));
}

.deliver-brand-editor__label {
	font-weight: bold;
}

.deliver-brand-editor__hint {
	margin: 0;
	color: var(--color-text-maxcontrast);
}

.deliver-brand-editor__wheel {
	display: flex;
	justify-content: center;
	padding: calc(2 * var(--default-grid-baseline)) 0;
}

.deliver-brand-editor__swatches,
.deliver-brand-editor__inline {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
}

/* A swatch as high as a button; the resets keep Nextcloud's input style away */
.deliver-brand-editor__swatch {
	width: 44px;
	height: var(--default-clickable-area);
	min-height: 0;
	margin: 0;
	padding: 2px;
	border: 1px solid var(--color-border-dark);
	border-radius: var(--border-radius-element);
	background: none;
	cursor: pointer;
}

.deliver-brand-editor__swatch--chosen {
	outline: 2px solid var(--color-primary-element);
	outline-offset: 2px;
}

.deliver-brand-editor__slider {
	display: grid;
	grid-template-columns: 80px minmax(0, 1fr) 48px;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
}

.deliver-brand-editor__slider input {
	width: 100%;
	min-height: 0;
	margin: 0;
	accent-color: var(--color-primary-element);
}

.deliver-brand-editor__value {
	text-align: end;
	font-variant-numeric: tabular-nums;
}

.deliver-brand-editor__file {
	display: none;
}

@media (max-width: 1024px) {
	.deliver-brand-editor {
		display: flex;
		flex-direction: column;
		height: auto;
	}

	.deliver-brand-editor__preview {
		position: sticky;
		top: 0;
		z-index: 1;
		order: -1;
		background: var(--color-main-background);
	}

	.deliver-brand-editor__frame {
		flex: none;
		height: 36vh;
	}

	.deliver-brand-editor__controls {
		overflow: visible;
	}
}
</style>
