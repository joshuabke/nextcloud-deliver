<script setup>
import { computed, ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import BrandingEditor from './BrandingEditor.vue'
import { pageLook, TEXTS } from '../lib/branding.js'
import { t } from '../lib/l10n.js'

// How the Project's Review Links look to Reviewers (story 199): in small here, edited beside the page itself
const props = defineProps({
	/** The Project, with its branding */
	project: { type: Object, required: true },
	disabled: { type: Boolean, default: false },
})

const editing = ref(false)
const branding = computed(() => props.project.branding ?? { accent: null, theme: 'dark', background: [], logo: null })
/** The page as a Reviewer sees it: its background, the accent on a button, the logo */
const previewStyle = computed(() => ({
	color: TEXTS[branding.value.theme === 'light' ? 'light' : 'dark'].main,
	...pageLook(branding.value).variables,
}))
</script>

<template>
	<div class="deliver-branding">
		<h4>{{ t('deliver', 'Review Links') }}</h4>
		<p class="deliver-branding__hint">
			{{ t('deliver', 'How the Review Links of this Project look to Reviewers.') }}
		</p>
		<div
			class="deliver-branding__preview"
			:class="{ 'deliver-branding__preview--light': branding.theme === 'light' }"
			:style="previewStyle"
			data-test="branding-summary">
			<img
				v-if="branding.logo"
				class="deliver-branding__logo"
				:src="branding.logo"
				:alt="t('deliver', 'Logo')">
			<strong v-else>{{ project.name }}</strong>
			<span class="deliver-branding__button">{{ t('deliver', 'Approve') }}</span>
		</div>
		<NcButton :disabled="disabled" @click="editing = true">
			{{ t('deliver', 'Edit the look…') }}
		</NcButton>
		<BrandingEditor v-if="editing" :project="project" @close="editing = false" />
	</div>
</template>

<style scoped>
.deliver-branding {
	display: flex;
	flex-direction: column;
	align-items: flex-start;
	gap: calc(2 * var(--default-grid-baseline));
}

.deliver-branding__hint {
	margin: 0;
	color: var(--color-text-maxcontrast);
}

/* The page's look in small: its background, the logo, a button in the accent */
.deliver-branding__preview {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: calc(3 * var(--default-grid-baseline));
	align-self: stretch;
	min-height: 72px;
	padding: calc(2 * var(--default-grid-baseline)) calc(4 * var(--default-grid-baseline));
	border: 1px solid var(--color-border-dark);
	border-radius: var(--border-radius-large);
	background: var(--deliver-brand-grain, none), var(--deliver-brand-gradient, #141416);
}

.deliver-branding__preview--light {
	background: var(--deliver-brand-grain, none), var(--deliver-brand-gradient, #ffffff);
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
