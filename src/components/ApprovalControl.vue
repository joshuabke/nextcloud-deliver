<script setup>
import changesIcon from '@mdi/svg/svg/alert-circle-outline.svg?raw'
import approvedIcon from '@mdi/svg/svg/check-decagram.svg?raw'
import { showError } from '@nextcloud/dialogs'
import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import { computed, ref } from 'vue'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import ContextMenu from './ContextMenu.vue'
import PersonAvatar from './PersonAvatar.vue'
import { errorMessage } from '../api.js'
import { t } from '../lib/l10n.js'
import { useCommentsStore } from '../store/comments.js'

const store = useCommentsStore()
/** On a phone the bar has room for the button only, without its label and the faces */
const isMobile = useIsMobile()

const LABELS = {
	approved: t('deliver', 'Approved'),
	changes: t('deliver', 'Changes requested'),
}

/** Only a Member with Approve, or a Reviewer who may comment, decides; everyone sees the decisions (story 88) */
const canDecide = computed(() => store.canApprove === true && store.me?.type !== 'unnamed')
const label = computed(() => LABELS[store.myDecision] ?? t('deliver', 'Approve'))

/** On a phone the choices open as a sheet from below (#343) */
const open = ref(false)
const items = computed(() => [
	{ label: t('deliver', 'Approve this Version'), icon: approvedIcon, checked: store.myDecision === 'approved', action: () => decide('approved') },
	{ label: t('deliver', 'Request changes'), icon: changesIcon, checked: store.myDecision === 'changes', action: () => decide('changes') },
	store.myDecision && { label: t('deliver', 'Take my decision back'), group: 'back', action: () => decide(null) },
].filter(Boolean))

/**
 * @param {string|null} status - approved, changes, or null to take the decision back
 */
async function decide(status) {
	try {
		await store.decide(status)
	} catch (e) {
		showError(errorMessage(e))
	}
}
</script>

<template>
	<div class="deliver-approval">
		<ul v-if="store.approvals.length && !isMobile" class="deliver-approval__people">
			<li
				v-for="approval in store.approvals"
				:key="approval.author.type + approval.author.id"
				:class="`deliver-approval__person--${approval.status}`"
				:title="approval.author.name + ': ' + LABELS[approval.status]">
				<PersonAvatar :author="approval.author" :size="24" />
			</li>
		</ul>
		<template v-if="canDecide && isMobile">
			<NcButton
				class="deliver-approval__menu"
				:class="store.myDecision && `deliver-approval__menu--${store.myDecision}`"
				:variant="store.myDecision ? 'primary' : 'secondary'"
				:aria-label="label"
				aria-haspopup="dialog"
				@click="open = true">
				<template #icon>
					<NcIconSvgWrapper :svg="store.myDecision === 'changes' ? changesIcon : approvedIcon" />
				</template>
			</NcButton>
			<ContextMenu
				v-if="open"
				:x="0"
				:y="0"
				:title="t('deliver', 'Approval')"
				:items="items"
				@close="open = false" />
		</template>
		<NcActions
			v-else-if="canDecide"
			class="deliver-approval__menu"
			:class="store.myDecision && `deliver-approval__menu--${store.myDecision}`"
			:variant="store.myDecision ? 'primary' : 'secondary'"
			:menuName="isMobile ? undefined : label"
			:forceName="!isMobile"
			:aria-label="isMobile ? label : t('deliver', 'Approval')">
			<template #icon>
				<NcIconSvgWrapper :svg="store.myDecision === 'changes' ? changesIcon : approvedIcon" />
			</template>
			<NcActionButton
				:modelValue="store.myDecision === 'approved'"
				type="radio"
				closeAfterClick
				@click="decide('approved')">
				<template #icon>
					<NcIconSvgWrapper :svg="approvedIcon" />
				</template>
				{{ t('deliver', 'Approve this Version') }}
			</NcActionButton>
			<NcActionButton
				:modelValue="store.myDecision === 'changes'"
				type="radio"
				closeAfterClick
				@click="decide('changes')">
				<template #icon>
					<NcIconSvgWrapper :svg="changesIcon" />
				</template>
				{{ t('deliver', 'Request changes') }}
			</NcActionButton>
			<NcActionButton v-if="store.myDecision" closeAfterClick @click="decide(null)">
				{{ t('deliver', 'Take my decision back') }}
			</NcActionButton>
		</NcActions>
	</div>
</template>

<style scoped>
.deliver-approval {
	display: flex;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
}

/* Overlapping avatars, each ringed in the colour of its decision */
.deliver-approval__people {
	display: flex;
}

.deliver-approval__people li {
	display: flex;
	margin-inline-start: -6px;
	border: 2px solid #2e7d32;
	border-radius: 50%;
}

.deliver-approval__people li.deliver-approval__person--changes {
	border-color: #c77800;
}

.deliver-approval__menu--approved :deep(.button-vue),
.button-vue.deliver-approval__menu--approved {
	background: #2e7d32;
	color: #fff;
}

.deliver-approval__menu--changes :deep(.button-vue),
.button-vue.deliver-approval__menu--changes {
	background: #c77800;
	color: #fff;
}
</style>
