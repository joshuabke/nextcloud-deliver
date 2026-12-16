<script setup>
import { computed, ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import SegmentedControl from './SegmentedControl.vue'
import { BACKGROUNDS, brandVariables } from '../lib/branding.js'
import { t } from '../lib/l10n.js'

// How the Project's Review Links look to Reviewers (story 199): light or dark, an accent colour, a logo
const props = defineProps({
	/** The Project, with its branding */
	project: { type: Object, required: true },
	disabled: { type: Boolean, default: false },
})

const emit = defineEmits(['save', 'logo'])

const THEMES = [
	{ id: 'dark', label: t('deliver', 'Dark') },
	{ id: 'light', label: t('deliver', 'Light') },
]

const branding = computed(() => props.project.branding ?? { accent: null, theme: 'dark', logo: null })
const theme = computed({
	get: () => branding.value.theme,
	set: (value) => emit('save', { theme: value }),
})
/** The page as a Reviewer sees it: its background, the accent on a button, the logo */
const previewStyle = computed(() => ({
	background: BACKGROUNDS[branding.value.theme],
	color: branding.value.theme === 'dark' ? '#ececef' : '#222222',
	...brandVariables(branding.value.accent, branding.value.theme),
}))
const picker = ref(null)

/**
 * @param {Event} event - the file input's change
 */
function picked(event) {
	const file = event.target.files?.[0]
	event.target.value = ''
	if (file) {
		emit('logo', file)
	}
}
</script>

<template>
	<div class="deliver-branding">
		<h3 class="deliver-branding__title">
			{{ t('deliver', 'Review Links') }}
		</h3>
		<p class="deliver-branding__hint">
			{{ t('deliver', 'How the Review Links of this Project look to Reviewers.') }}
		</p>
		<div class="deliver-branding__row">
			<span id="deliver-branding-theme">{{ t('deliver', 'Appearance') }}</span>
			<SegmentedControl v-model="theme" :options="THEMES" aria-labelledby="deliver-branding-theme" />
		</div>
		<div class="deliver-branding__row">
			<label for="deliver-branding-accent">{{ t('deliver', 'Accent colour') }}</label>
			<span class="deliver-branding__accent">
				<input
					id="deliver-branding-accent"
					type="color"
					:value="branding.accent ?? '#0082c9'"
					:disabled="disabled"
					@change="emit('save', { accent: $event.target.value })">
				<NcButton
					v-if="branding.accent"
					variant="tertiary"
					:disabled="disabled"
					@click="emit('save', { accent: '' })">
					{{ t('deliver', 'Use Nextcloud\'s colour') }}
				</NcButton>
			</span>
		</div>
		<div class="deliver-branding__row">
			<span>{{ t('deliver', 'Logo') }}</span>
			<span class="deliver-branding__accent">
				<input
					ref="picker"
					type="file"
					accept="image/png,image/jpeg,image/webp"
					class="deliver-branding__file"
					:aria-label="t('deliver', 'Logo')"
					@change="picked">
				<NcButton :disabled="disabled" @click="picker.click()">
					{{ branding.logo ? t('deliver', 'Replace logo…') : t('deliver', 'Upload logo…') }}
				</NcButton>
				<NcButton
					v-if="branding.logo"
					variant="tertiary"
					:disabled="disabled"
					@click="emit('logo', null)">
					{{ t('deliver', 'Remove logo') }}
				</NcButton>
			</span>
		</div>
		<p class="deliver-branding__hint">
			{{ t('deliver', 'PNG, JPEG or WebP, up to 1 MB. It stands at the top of the Review Link, so pick one that shows on the appearance above.') }}
		</p>
		<div class="deliver-branding__preview" :style="previewStyle" data-test="branding-preview">
			<img
				v-if="branding.logo"
				class="deliver-branding__logo"
				:src="branding.logo"
				:alt="t('deliver', 'Logo')">
			<strong v-else>{{ project.name }}</strong>
			<span class="deliver-branding__button">{{ t('deliver', 'Approve') }}</span>
		</div>
	</div>
</template>

<style scoped>
.deliver-branding {
	display: flex;
	flex-direction: column;
	gap: calc(2 * var(--default-grid-baseline));
}

.deliver-branding__title {
	margin: calc(2 * var(--default-grid-baseline)) 0 0;
	font-size: 16px;
}

.deliver-branding__hint {
	margin: 0;
	color: var(--color-text-maxcontrast);
}

.deliver-branding__row {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: calc(2 * var(--default-grid-baseline));
}

.deliver-branding__accent {
	display: flex;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
}

/* A swatch as high as a button; the resets keep Nextcloud's input style away */
.deliver-branding__accent input[type='color'] {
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

.deliver-branding__file {
	display: none;
}

/* The page's look in small: its background, the logo, a button in the accent */
.deliver-branding__preview {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: calc(3 * var(--default-grid-baseline));
	min-height: 72px;
	padding: calc(2 * var(--default-grid-baseline)) calc(4 * var(--default-grid-baseline));
	border: 1px solid var(--color-border-dark);
	border-radius: var(--border-radius-large);
}

.deliver-branding__logo {
	max-width: 200px;
	max-height: 48px;
	object-fit: contain;
}

.deliver-branding__button {
	padding: 6px 16px;
	border-radius: var(--border-radius-element);
	background: var(--color-primary-element);
	color: var(--color-primary-element-text);
	font-weight: bold;
}
</style>
