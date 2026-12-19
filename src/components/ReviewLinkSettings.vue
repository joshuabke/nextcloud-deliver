<script setup>
import { inject, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcCheckboxRadioSwitch from '@nextcloud/vue/components/NcCheckboxRadioSwitch'
import NcPasswordField from '@nextcloud/vue/components/NcPasswordField'
import NcTextArea from '@nextcloud/vue/components/NcTextArea'
import LinkRights from './LinkRights.vue'
import { linkApi } from '../api.js'
import { useBusy } from '../composables/busy.js'
import { t } from '../lib/l10n.js'
import { linkState } from '../lib/linkSummary.js'

// A Review Link's own settings, on the Settings tab of its dialog: on or paused, password, expiry, rights and description
const props = defineProps({
	/** A Review Link as the server lists it */
	link: { type: Object, required: true },
})

const emit = defineEmits(['update'])

const { busy, error, run } = useBusy()
/** In a sheet on a phone the switches are rows of groups (#343) */
const inSheet = inject('deliverSheet', false)
/** A password or expiry being given to a link that has none yet */
const settingPassword = ref(false)
const settingExpiry = ref(false)
const password = ref('')

/**
 * @param {boolean} on - the password switch
 */
function togglePassword(on) {
	settingPassword.value = on
	password.value = ''
	if (!on && props.link.hasPassword) {
		setFlags({ password: '' })
	}
}

/** Nextcloud's password policy decides; its refusal shows below the settings */
async function savePassword() {
	await setFlags({ password: password.value })
	if (!error.value) {
		password.value = ''
		settingPassword.value = false
	}
}

/**
 * @param {boolean} on - the expiry switch
 */
function toggleExpiry(on) {
	settingExpiry.value = on
	if (!on && props.link.expireDate) {
		setFlags({ expireDate: '' })
	}
}

/**
 * @param {object} flags - what to change: review, canComment, allowOlder, watermark, description; password and expireDate, empty to remove
 */
function setFlags(flags) {
	return run(async () => emit('update', await linkApi(props.link).update(flags)))
}

/** What Reviewers read above the Assets (story 123) */
const description = ref(props.link.description ?? '')
watch(() => props.link.description, (value) => {
	description.value = value ?? ''
})
</script>

<template>
	<div class="deliver-link" :class="{ 'deliver-link--sheet': inSheet }">
		<!-- A link pauses and goes live again with its Reviewers (story 122) -->
		<NcCheckboxRadioSwitch
			type="switch"
			:class="{ 'deliver-sheet__group': inSheet }"
			:modelValue="linkState(link) === 'live'"
			:disabled="busy || linkState(link) === 'expired'"
			@update:modelValue="setFlags({ review: $event })">
			{{ t('deliver', 'Link is live') }}
		</NcCheckboxRadioSwitch>
		<p v-if="linkState(link) === 'expired'" class="deliver-link__hint">
			{{ t('deliver', 'Expired: the link shows nothing until you change or remove its expiry date.') }}
		</p>
		<p v-else-if="linkState(link) === 'paused'" class="deliver-link__hint">
			{{ t('deliver', 'Paused: the link shows nothing until you switch it on again.') }}
		</p>

		<div class="deliver-link__flags" :class="{ 'deliver-sheet__group': inSheet }">
			<NcCheckboxRadioSwitch
				type="switch"
				:modelValue="link.hasPassword || settingPassword"
				:disabled="busy"
				@update:modelValue="togglePassword">
				{{ t('deliver', 'Password') }}
			</NcCheckboxRadioSwitch>
			<form v-if="link.hasPassword || settingPassword" class="deliver-link__field" @submit.prevent="savePassword">
				<NcPasswordField
					v-model="password"
					:label="link.hasPassword ? t('deliver', 'New password') : t('deliver', 'Password')"
					autocomplete="new-password" />
				<NcButton type="submit" :disabled="busy || !password">
					{{ t('deliver', 'Save') }}
				</NcButton>
			</form>
			<NcCheckboxRadioSwitch
				type="switch"
				:modelValue="Boolean(link.expireDate) || settingExpiry"
				:disabled="busy"
				@update:modelValue="toggleExpiry">
				{{ t('deliver', 'Expiry date') }}
			</NcCheckboxRadioSwitch>
			<input
				v-if="link.expireDate || settingExpiry"
				class="deliver-link__date"
				type="date"
				:value="link.expireDate ?? ''"
				:disabled="busy"
				:aria-label="t('deliver', 'Expiry date')"
				@change="$event.target.value && setFlags({ expireDate: $event.target.value })">
		</div>

		<template v-if="link.review">
			<p v-if="!link.hasPassword" class="deliver-link__hint">
				{{ t('deliver', 'This link has no password. Anyone it reaches can review.') }}
			</p>
			<div class="deliver-link__flags">
				<LinkRights :flags="link" :disabled="busy" @change="setFlags" />
				<NcTextArea
					v-model="description"
					class="deliver-link__description"
					:label="t('deliver', 'Description for Reviewers')"
					:disabled="busy"
					resize="vertical"
					@blur="description !== (link.description ?? '') && setFlags({ description })" />
			</div>
		</template>

		<p v-if="error" class="deliver-link__error">
			{{ error }}
		</p>
	</div>
</template>

<style scoped>
.deliver-link {
	display: flex;
	flex-direction: column;
	gap: var(--default-grid-baseline);
	overflow-wrap: anywhere;
}

.deliver-link__flags {
	padding-inline-start: calc(var(--default-grid-baseline) * 4);
}

.deliver-link__field {
	display: flex;
	align-items: flex-end;
	gap: var(--default-grid-baseline);
	/* Under the label, past the switch */
	padding-inline-start: calc(var(--default-grid-baseline) * 12);
}

.deliver-link__field > :first-child {
	flex: 1;
	min-width: 0;
}

.deliver-link__field > :last-child {
	flex: none;
}

.deliver-link__description {
	margin-top: var(--default-grid-baseline);
}

.deliver-link__date {
	min-width: 11em;
	margin-inline-start: calc(var(--default-grid-baseline) * 12);
}

/* In a sheet the groups reach the sheet's edges, their rows padded as the sheet's, apart as the menu sheet's groups */
.deliver-link--sheet {
	gap: calc(3 * var(--default-grid-baseline));
}

.deliver-link--sheet .deliver-link__flags {
	padding-inline-start: 0;
}

.deliver-link__hint {
	color: var(--color-text-maxcontrast);
}

.deliver-link__error {
	color: var(--color-error-text);
}
</style>
