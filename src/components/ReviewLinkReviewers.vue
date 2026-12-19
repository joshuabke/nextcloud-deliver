<script setup>
import removeIcon from '@mdi/svg/svg/account-remove-outline.svg?raw'
import settingsIcon from '@mdi/svg/svg/cog-outline.svg?raw'
import { showError, showSuccess } from '@nextcloud/dialogs'
import { computed, inject, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcCheckboxRadioSwitch from '@nextcloud/vue/components/NcCheckboxRadioSwitch'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcTextArea from '@nextcloud/vue/components/NcTextArea'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import ContactField from './ContactField.vue'
import PersonalLinkRightsDialog from './PersonalLinkRightsDialog.vue'
import { linkApi, takeReviewerOff } from '../api.js'
import { copyLink } from '../clipboard.js'
import { useBusy } from '../composables/busy.js'
import { confirmTakeOff } from '../confirm.js'
import { t } from '../lib/l10n.js'
import { linkState } from '../lib/linkSummary.js'
import { linkTitle } from '../lib/linkTitle.js'
import { reviewerWithAddress } from '../lib/people.js'

// The Reviewers on one Review Link, on the Reviewers tab of its dialog: their Personal Links, their own rights, inviting one more (ADR 0014)
const props = defineProps({
	/** A Review Link as the server lists it */
	link: { type: Object, required: true },
	/** The Project's Reviewers, to suggest and to recognise by address when inviting */
	people: { type: Array, required: true },
	/** Whether this Nextcloud sends mail (story 66) */
	canMail: { type: Boolean, default: false },
})

const emit = defineEmits(['count'])

const { busy, error, run } = useBusy()
/** In a sheet on a phone the list and the form are rows of groups (#343) */
const inSheet = inject('deliverSheet', false)
/** The Reviewers on this link, each with their Personal Link through it and their own rights on it; null while loading */
const reviewers = ref(null)
/** The Reviewer whose own rights on this link are open */
const rightsOf = ref(null)
const inviting = ref(false)
const name = ref('')
const email = ref('')
const withAddress = computed(() => props.people.filter((reviewer) => reviewer.email))
/** The Reviewer the address belongs to: this link goes to them, under their name (ADR 0014) */
const known = computed(() => reviewerWithAddress(withAddress.value, email.value))
/** Whether that Reviewer is on this link already, so that inviting changes nothing */
const knownHere = computed(() => known.value && (reviewers.value ?? []).some((reviewer) => reviewer.id === known.value.id))
/** Whether the invited Reviewer gets their Personal Link by mail, under the Member's own message */
const sendMail = ref(false)
const message = ref('')

watch(reviewers, (list) => emit('count', list?.length ?? null))

// Paused or not, the link keeps its Reviewers; their Personal Links open only while it is live
watch(() => [props.link.token, props.link.live], () => {
	run(async () => {
		reviewers.value = await linkApi(props.link).reviewers()
	})
}, { immediate: true })

/**
 * Takes a Reviewer off this link only; they stay the Project's, on their other links
 *
 * @param {object} reviewer - one of the Reviewers listed
 */
async function takeOff(reviewer) {
	if (await confirmTakeOff(reviewer.name)) {
		await run(async () => {
			await takeReviewerOff(reviewer.id, props.link.token)
			reviewers.value = reviewers.value.filter((each) => each.id !== reviewer.id)
		})
	}
}

/** Opens the form to invite a Reviewer, for the dialog's button */
function startInvite() {
	inviting.value = true
}

defineExpose({ startInvite, inviting })

/** Invites a Reviewer by name and gets their Personal Link, mailed to them when asked (story 53) */
function invite() {
	return run(async () => {
		const letter = sendMail.value && email.value.trim() ? { message: message.value } : null
		const reviewer = await linkApi(props.link).invite(name.value, email.value || null, letter)
		// As the server lists them, with their rights here, and once even when they were on the link already
		reviewers.value = await linkApi(props.link).reviewers()
		if (letter && reviewer.mailed) {
			showSuccess(t('deliver', 'Personal Link mailed to {email}', { email: reviewer.email }))
		} else if (letter) {
			showError(t('deliver', 'The mail could not be sent. Copy the Personal Link instead.'))
		}
		name.value = ''
		email.value = ''
		sendMail.value = false
		message.value = ''
		inviting.value = false
	})
}
</script>

<template>
	<div class="deliver-link-reviewers" :class="{ 'deliver-link-reviewers--sheet': inSheet }">
		<!-- Why the Personal Links cannot be copied now -->
		<p v-if="linkState(link) === 'expired'" class="deliver-link-reviewers__hint">
			{{ t('deliver', 'Expired: the link shows nothing until you change or remove its expiry date.') }}
		</p>
		<p v-else-if="linkState(link) === 'paused'" class="deliver-link-reviewers__hint">
			{{ t('deliver', 'Paused: the link shows nothing until you switch it on again.') }}
		</p>
		<p v-if="reviewers?.length === 0" class="deliver-link-reviewers__hint">
			{{ t('deliver', 'No Reviewers yet.') }}
		</p>
		<ul v-else-if="reviewers" class="deliver-link-reviewers__list" :class="{ 'deliver-sheet__group': inSheet }">
			<li v-for="reviewer in reviewers" :key="reviewer.id" class="deliver-link__reviewer">
				<span class="deliver-link__name">{{ reviewer.name }}</span>
				<NcButton v-if="link.live" variant="tertiary" @click="copyLink(reviewer.link, t('deliver', 'Personal Link copied'))">
					{{ t('deliver', 'Copy Personal Link') }}
				</NcButton>
				<NcButton
					variant="tertiary"
					:aria-label="t('deliver', 'Take {name} off this link', { name: reviewer.name })"
					:title="t('deliver', 'Take {name} off this link', { name: reviewer.name })"
					@click="takeOff(reviewer)">
					<template #icon>
						<NcIconSvgWrapper :svg="removeIcon" />
					</template>
				</NcButton>
				<!-- Their own rights on this link (ADR 0014) -->
				<NcButton
					variant="tertiary"
					:aria-label="t('deliver', 'Rights of {name} on this link', { name: reviewer.name })"
					:title="t('deliver', 'Rights of {name} on this link', { name: reviewer.name })"
					@click="rightsOf = reviewer">
					<template #icon>
						<NcIconSvgWrapper :svg="settingsIcon" />
					</template>
				</NcButton>
			</li>
		</ul>
		<p v-if="reviewers?.length" class="deliver-link-reviewers__hint">
			{{ t('deliver', 'A Personal Link makes whoever opens it that Reviewer, forever. Give each one to its person only.') }}
		</p>
		<p v-if="link.review && !canMail" class="deliver-link-reviewers__hint">
			{{ t('deliver', 'This Nextcloud sends no email, so Reviewers are not mailed when someone replies to them.') }}
		</p>

		<form v-if="inviting && link.review" class="deliver-link__invite" @submit.prevent="invite">
			<div class="deliver-link__invite-row">
				<ContactField
					v-model="name"
					:label="t('deliver', 'Name')"
					:people="withAddress"
					@pick="(contact) => email = contact.email" />
				<NcTextField v-model="email" type="email" :label="t('deliver', 'Email (optional)')" />
				<NcButton type="submit" variant="primary" :disabled="busy || !name.trim()">
					{{ t('deliver', 'Invite') }}
				</NcButton>
			</div>
			<p v-if="knownHere" class="deliver-link-reviewers__hint">
				{{ t('deliver', '{name} is on this link already.', { name: known.name }) }}
			</p>
			<p v-else-if="known" class="deliver-link-reviewers__hint">
				{{ t('deliver', '{name} reviews this Project already and gets this link too.', { name: known.name }) }}
			</p>
			<template v-if="email.trim() && canMail">
				<NcCheckboxRadioSwitch v-model="sendMail" type="switch">
					{{ t('deliver', 'Mail them their Personal Link') }}
				</NcCheckboxRadioSwitch>
				<NcTextArea
					v-if="sendMail"
					v-model="message"
					:label="t('deliver', 'Your message (optional)')"
					resize="vertical" />
			</template>
		</form>

		<p v-if="error" class="deliver-link-reviewers__error">
			{{ error }}
		</p>
		<PersonalLinkRightsDialog
			v-if="rightsOf"
			v-model:rights="rightsOf.rights"
			:reviewer="rightsOf"
			:link="{ ...link, title: link.title ?? linkTitle(link) }"
			@close="rightsOf = null" />
	</div>
</template>

<style scoped>
.deliver-link-reviewers {
	display: flex;
	flex-direction: column;
	gap: var(--default-grid-baseline);
	overflow-wrap: anywhere;
}

.deliver-link-reviewers--sheet {
	gap: calc(3 * var(--default-grid-baseline));
}

.deliver-link-reviewers__list {
	margin: 0;
	padding: 0;
	list-style: none;
}

.deliver-link__reviewer {
	display: flex;
	align-items: center;
	gap: var(--default-grid-baseline);
}

.deliver-sheet__group > .deliver-link__reviewer {
	padding: var(--default-grid-baseline) var(--default-grid-baseline) var(--default-grid-baseline) calc(4 * var(--default-grid-baseline));
}

.deliver-link__name {
	flex: 1;
	min-width: 0;
}

.deliver-link__invite {
	display: flex;
	flex-direction: column;
	gap: var(--default-grid-baseline);
	margin-top: calc(2 * var(--default-grid-baseline));
}

.deliver-link__invite-row {
	display: flex;
	align-items: flex-end;
	gap: calc(2 * var(--default-grid-baseline));
}

.deliver-link__invite-row > :last-child {
	flex: none;
}

/* On a phone Name and Email stand one under the other, Invite under them */
.deliver-link-reviewers--sheet .deliver-link__invite-row {
	flex-direction: column;
	align-items: stretch;
}

.deliver-link-reviewers__hint {
	color: var(--color-text-maxcontrast);
}

.deliver-link-reviewers__error {
	color: var(--color-error-text);
}
</style>
