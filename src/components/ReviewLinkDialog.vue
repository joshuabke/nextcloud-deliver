<script setup>
import { computed, ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import AssetPicker from './AssetPicker.vue'
import DeliverDialog from './DeliverDialog.vue'
import LinkActivityDialog from './LinkActivityDialog.vue'
import ReviewLinkItem from './ReviewLinkItem.vue'
import { errorMessage, linkApi } from '../api.js'
import { t } from '../lib/l10n.js'
import { linkTitle } from '../lib/linkTitle.js'

const props = defineProps({
	/** A Review Link as the Project's navigation lists it */
	link: { type: Object, required: true },
	/** The Project's Assets, or those of No Project, to pick from */
	assets: { type: Array, default: () => [] },
	/** Whether this Nextcloud sends mail */
	canMail: { type: Boolean, default: false },
	/** The Project's Reviewers, for inviting on this link */
	people: { type: Array, required: true },
})

const emit = defineEmits(['update', 'close', 'deleted'])

const item = ref(null)
/** A link on No Project shows picked Assets only, never all of it */
const onNoProject = computed(() => props.link.projectId === 0)
const pickError = ref(null)
const showActivity = ref(false)

/**
 * The whole Project, or only the Assets picked (story 120); a link on No Project keeps at least one
 *
 * @param {number[]|null} assetIds - the picked Assets, null for the whole Project
 */
async function pick(assetIds) {
	pickError.value = null
	try {
		emit('update', await linkApi(props.link).update({ assetIds }))
	} catch (e) {
		pickError.value = errorMessage(e)
	}
}

</script>

<template>
	<DeliverDialog
		:name="link.title ?? linkTitle(link)"
		size="normal"
		sheet
		@closing="emit('close')">
		<ReviewLinkItem
			ref="item"
			:link="link"
			:people="people"
			:canMail="canMail"
			inDialog
			@update="emit('update', $event)"
			@deleted="emit('deleted')" />
		<section class="deliver-link-dialog__section">
			<h3>{{ t('deliver', 'What the link shows') }}</h3>
			<AssetPicker
				:modelValue="link.assetIds"
				:assets="assets"
				:onNoProject="onNoProject"
				name="deliver-link-content"
				@update:modelValue="pick" />
			<p v-if="pickError" class="deliver-link-dialog__error">
				{{ pickError }}
			</p>
		</section>
		<template #actions>
			<NcButton @click="showActivity = true">
				{{ t('deliver', 'Activity') }}
			</NcButton>
			<NcButton
				v-if="link.review && !item?.inviting"
				class="deliver-link-dialog__invite"
				@click="item.startInvite()">
				{{ t('deliver', 'Invite a Reviewer') }}
			</NcButton>
		</template>
		<LinkActivityDialog v-if="showActivity" :link="link" @close="showActivity = false" />
	</DeliverDialog>
</template>

<style scoped>
.deliver-link-dialog__section {
	margin-top: calc(3 * var(--default-grid-baseline));
}

.deliver-link-dialog__section h3 {
	margin: 0 0 var(--default-grid-baseline);
	font-size: 16px;
}

.deliver-link-dialog__error {
	color: var(--color-error-text);
}

.deliver-link-dialog__hint {
	color: var(--color-text-maxcontrast);
}

/* Left in the row of dialog buttons, apart from the one that leaves for Files */
.deliver-link-dialog__invite {
	margin-inline-end: auto;
}
</style>
