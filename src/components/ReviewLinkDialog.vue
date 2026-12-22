<script setup>
import copyIcon from '@mdi/svg/svg/content-copy.svg?raw'
import deleteIcon from '@mdi/svg/svg/trash-can-outline.svg?raw'
import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import { computed, ref, shallowRef, useId, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import AssetPicker from './AssetPicker.vue'
import DeliverDialog from './DeliverDialog.vue'
import LinkActivity from './LinkActivity.vue'
import ReviewLinkReviewers from './ReviewLinkReviewers.vue'
import ReviewLinkSettings from './ReviewLinkSettings.vue'
import TabBar from './TabBar.vue'
import { errorMessage, linkApi } from '../api.js'
import { copyLink } from '../clipboard.js'
import { useBusy } from '../composables/busy.js'
import { confirmLinkDeletion } from '../confirm.js'
import { t } from '../lib/l10n.js'
import { linkTitle } from '../lib/linkTitle.js'

// One Review Link, wherever it opens (the Project's navigation, an Asset's menu, Share in the Review view, the Files sidebar): its settings, its Reviewers and its Activity on tabs (story 206)
const props = defineProps({
	/** A Review Link as the server lists it */
	link: { type: Object, required: true },
	/** The Project's Assets, or those of No Project, to pick from; none leaves out what the link shows */
	assets: { type: Array, default: () => [] },
	/** Whether this Nextcloud sends mail */
	canMail: { type: Boolean, default: false },
	/** The Project's Reviewers, for inviting on this link */
	people: { type: Array, required: true },
})

const emit = defineEmits(['update', 'close', 'deleted'])

const { busy, error, run } = useBusy()
/** A link on No Project shows picked Assets only, never all of it */
const onNoProject = computed(() => props.link.projectId === 0)
/** What is picked in the dialog: shown at once and what the next click starts from, while the server saves it */
const picked = shallowRef(props.link.assetIds)
/** Whether a save of it is on its way */
let saving = false
const pickError = ref(null)
// The link was read again meanwhile, such as once the list it was opened from has loaded
watch(() => props.link.assetIds, (assetIds) => {
	if (!saving) {
		picked.value = assetIds
	}
})
/** On a phone the dialog is a sheet: its name on top, copying and deleting as rows of the Settings tab (#343) */
const isMobile = useIsMobile()
const reviewersTab = ref(null)

const tab = ref('settings')
const idBase = 'deliver-link-dialog-' + useId()
/** How many Reviewers the Reviewers tab lists, once it has loaded them */
const reviewerCount = ref(null)
/** The Activity loads when its tab is first opened, and stays */
const activitySeen = ref(false)
watch(tab, (id) => {
	activitySeen.value ||= id === 'activity'
})
const tabs = computed(() => [
	{ id: 'settings', label: t('deliver', 'Settings') },
	{ id: 'reviewers', label: t('deliver', 'Reviewers'), count: reviewerCount.value },
	{ id: 'activity', label: t('deliver', 'Activity') },
])

/**
 * @param {string} id - a tab
 * @return {object} the attributes of its panel
 */
const panel = (id) => ({ id: `${idBase}-panel-${id}`, role: 'tabpanel', 'aria-labelledby': `${idBase}-tab-${id}`, tabindex: 0 })

/**
 * The whole Project, or only the Assets picked (story 120). One save at a time: what is picked
 * while one runs goes out after it, as it stands by then, so that no answer overtakes another
 *
 * @param {number[]|null} assetIds - the picked Assets, null for the whole Project
 */
async function pick(assetIds) {
	picked.value = assetIds
	if (saving) {
		return
	}
	saving = true
	const api = linkApi(props.link)
	let saved = props.link.assetIds
	let sent
	do {
		sent = picked.value
		pickError.value = null
		try {
			const updated = await api.update({ assetIds: sent })
			saved = updated.assetIds
			emit('update', updated)
		} catch (e) {
			pickError.value = errorMessage(e)
		}
	} while (picked.value !== sent)
	picked.value = saved
	saving = false
}

/** Deletes the link: it stops working for everyone, Personal Links through it too */
async function remove() {
	if (await confirmLinkDeletion()) {
		await run(async () => {
			await linkApi(props.link).remove()
			emit('deleted', props.link.id)
		})
	}
}
</script>

<template>
	<DeliverDialog
		:name="link.title ?? linkTitle(link)"
		size="normal"
		sheet
		@closing="emit('close')">
		<div class="deliver-link-dialog">
			<TabBar
				v-model="tab"
				class="deliver-link-dialog__tabs"
				:tabs="tabs"
				:label="t('deliver', 'Review Link')"
				:idBase="idBase" />
			<div v-show="tab === 'settings'" class="deliver-link-dialog__panel" v-bind="panel('settings')">
				<div v-if="isMobile" class="deliver-sheet__group">
					<button type="button" class="deliver-sheet__item" @click="copyLink(link.url, t('deliver', 'Link copied'))">
						<NcIconSvgWrapper :svg="copyIcon" :size="24" />
						<span class="deliver-sheet__label">{{ t('deliver', 'Copy link') }}</span>
					</button>
				</div>
				<ReviewLinkSettings :link="link" @update="emit('update', $event)" />
				<section v-if="assets.length > 0" class="deliver-link-dialog__section">
					<h3>{{ t('deliver', 'What the link shows') }}</h3>
					<AssetPicker
						:modelValue="picked"
						:assets="assets"
						:onNoProject="onNoProject"
						:name="`${idBase}-content`"
						@update:modelValue="pick" />
					<p v-if="pickError" class="deliver-link-dialog__error">
						{{ pickError }}
					</p>
				</section>
				<p v-if="error" class="deliver-link-dialog__error">
					{{ error }}
				</p>
				<div v-if="isMobile" class="deliver-sheet__group deliver-link-dialog__delete">
					<button
						type="button"
						class="deliver-sheet__item deliver-sheet__item--danger"
						:disabled="busy"
						@click="remove">
						<NcIconSvgWrapper :svg="deleteIcon" :size="24" />
						<span class="deliver-sheet__label">{{ t('deliver', 'Delete link') }}</span>
					</button>
				</div>
			</div>
			<div v-show="tab === 'reviewers'" class="deliver-link-dialog__panel" v-bind="panel('reviewers')">
				<ReviewLinkReviewers
					ref="reviewersTab"
					:link="link"
					:people="people"
					:canMail="canMail"
					@count="reviewerCount = $event" />
			</div>
			<div v-show="tab === 'activity'" class="deliver-link-dialog__panel" v-bind="panel('activity')">
				<LinkActivity v-if="activitySeen" :link="link" />
			</div>
		</div>
		<!-- On a desktop the link is copied and deleted at the foot of its settings; inviting sits at the foot of its Reviewers -->
		<template v-if="tab === 'settings' && !isMobile" #actions>
			<NcButton
				class="deliver-link-dialog__start"
				variant="error"
				:disabled="busy"
				@click="remove">
				{{ t('deliver', 'Delete link') }}
			</NcButton>
			<NcButton variant="primary" @click="copyLink(link.url, t('deliver', 'Link copied'))">
				<template #icon>
					<NcIconSvgWrapper :svg="copyIcon" />
				</template>
				{{ t('deliver', 'Copy link') }}
			</NcButton>
		</template>
		<template v-else-if="tab === 'reviewers' && link.review && reviewersTab && !reviewersTab.inviting" #actions>
			<NcButton @click="reviewersTab.startInvite()">
				{{ t('deliver', 'Invite a Reviewer') }}
			</NcButton>
		</template>
	</DeliverDialog>
</template>

<style scoped>
.deliver-link-dialog {
	display: flex;
	flex-direction: column;
	gap: calc(2 * var(--default-grid-baseline));
	padding-bottom: calc(2 * var(--default-grid-baseline));
}

/* The tabs stay in sight while a long panel scrolls under them */
.deliver-link-dialog__tabs {
	position: sticky;
	top: 0;
	z-index: 1;
	background: var(--color-main-background);
}

.deliver-link-dialog__panel {
	display: flex;
	flex-direction: column;
	gap: calc(2 * var(--default-grid-baseline));
	border-radius: var(--border-radius-element);
}

.deliver-link-dialog__panel:focus-visible {
	outline: 2px solid var(--color-main-text);
	outline-offset: 2px;
}

.deliver-link-dialog__section h3 {
	margin: 0 0 var(--default-grid-baseline);
	font-size: 16px;
}

.deliver-link-dialog__delete {
	margin-top: calc(2 * var(--default-grid-baseline));
}

.deliver-link-dialog__error {
	color: var(--color-error-text);
}

/* Delete stands apart from Copy, at the start of the row of dialog buttons */
.deliver-link-dialog__start {
	margin-inline-end: auto;
}
</style>
