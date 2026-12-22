<script setup>
import contactIcon from '@mdi/svg/svg/account-plus-outline.svg?raw'
import settingsIcon from '@mdi/svg/svg/cog-outline.svg?raw'
import copyIcon from '@mdi/svg/svg/content-copy.svg?raw'
import folderIcon from '@mdi/svg/svg/folder-outline.svg?raw'
import allIcon from '@mdi/svg/svg/folder-play-outline.svg?raw'
import keyboardIcon from '@mdi/svg/svg/keyboard-outline.svg?raw'
import projectWideIcon from '@mdi/svg/svg/link-box-variant-outline.svg?raw'
import pausedIcon from '@mdi/svg/svg/link-variant-off.svg?raw'
import pickedIcon from '@mdi/svg/svg/playlist-check.svg?raw'
import addIcon from '@mdi/svg/svg/plus.svg?raw'
import { getCurrentUser } from '@nextcloud/auth'
import { showError, showSuccess } from '@nextcloud/dialogs'
import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import NcAppNavigation from '@nextcloud/vue/components/NcAppNavigation'
import NcAppNavigationCaption from '@nextcloud/vue/components/NcAppNavigationCaption'
import NcAppNavigationItem from '@nextcloud/vue/components/NcAppNavigationItem'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import InviteDialog from '../components/InviteDialog.vue'
import PersonalLinkRightsDialog from '../components/PersonalLinkRightsDialog.vue'
import PersonAvatar from '../components/PersonAvatar.vue'
import ReviewerDialog from '../components/ReviewerDialog.vue'
import ReviewLinkDialog from '../components/ReviewLinkDialog.vue'
import SettingsDialog from '../components/SettingsDialog.vue'
import { createReviewLink, errorMessage, removeReviewer, saveReviewerContact } from '../api.js'
import { copyLink } from '../clipboard.js'
import { shortcutsOpen } from '../composables/hotkeys.js'
import { confirmReviewerRemoval } from '../confirm.js'
import { folderTree } from '../lib/folders.js'
import { t } from '../lib/l10n.js'
import { useProjectsStore } from '../store/projects.js'

const props = defineProps({
	id: { type: Number, required: true },
})

const store = useProjectsStore()
const route = useRoute()
const router = useRouter()
/** What the store read of this Project's links, which the menus of its Assets change too (#310) */
const shared = computed(() => store.links[props.id])
/** The Review Links on this Project, whoever made them, paused ones too */
const links = computed(() => shared.value?.links ?? [])
/** The Project's Reviewers, whoever invited them, on any of these links, each once, with their Personal Link and own rights through each link they are on */
const reviewers = computed(() => shared.value?.reviewers ?? [])
/** The link whose settings are open */
const editing = ref(null)
/** The Reviewer whose settings are open */
const person = ref(null)
/** A Reviewer's own rights on one link, opened from under that link: {reviewerId, link} */
const openRights = ref(null)
/** The Reviewer and their place on that link, looked up afresh, so that a reload never leaves the dialog on a stale copy */
const openPersonal = computed(() => {
	const reviewer = openRights.value && reviewers.value.find((each) => each.id === openRights.value.reviewerId)
	const place = reviewer && personalLinkOn(reviewer, openRights.value.link)
	return place ? { reviewer, place } : null
})
// Once a reload takes the Reviewer off that link, the dialog stays closed, also when they come back on it
watch(openPersonal, (open) => {
	if (open === null) {
		openRights.value = null
	}
})
/** Whether the Deliver settings are open */
const settingsOpen = ref(false)
/** A phone has no keyboard to need the Keyboard shortcuts */
const isMobile = useIsMobile()
/** Whether the dialog that invites someone on a link of their own is open (story 145) */
const invitingOpen = ref(false)
/** Whether this Nextcloud sends mail, for invitations */
const canMail = computed(() => shared.value?.canMail ?? false)

const project = computed(() => store.details[props.id])
/** Whether this Member manages the Project's links and Reviewers: Share (ADR 0016) */
const canShare = computed(() => project.value?.access?.share ?? false)
/** Whose links are not marked as made by someone else */
const me = getCurrentUser()?.uid
const folders = computed(() => folderTree(project.value?.assets ?? []))
const current = computed(() => route.query.folder ?? '')
const byId = computed(() => new Map(reviewers.value.map((reviewer) => [reviewer.id, reviewer])))

/**
 * @param {number} id - the Project
 */
async function load(id = props.id) {
	await store.fetchLinks(id)
	if (props.id === id) {
		person.value = person.value && (byId.value.get(person.value.id) ?? null)
	}
}

/**
 * @param {object} link - a Review Link
 * @return {string} whether it is paused or shows all or picked Assets
 */
function iconOf(link) {
	return !link.live ? pausedIcon : link.assetIds === null ? projectWideIcon : pickedIcon
}

// Read once the Project says the Member has Share, and again when that changes, as out of the archive
watch(() => [props.id, canShare.value], ([id]) => {
	load(id)
}, { immediate: true })

/** A new Review Link showing the whole Project, live, its settings open (stories 45, 120) */
async function createLink() {
	try {
		const created = await createReviewLink(props.id)
		await load()
		editing.value = links.value.find((link) => link.token === created.token) ?? null
	} catch (e) {
		showError(errorMessage(e))
	}
}

/**
 * @param {object} updated - the link as the server returned it after a change
 */
function replace(updated) {
	editing.value = { ...editing.value, ...updated }
}

/**
 * From the Reviewer's dialog
 *
 * @param {object} reviewer - a Reviewer of the list
 */
async function dropReviewer(reviewer) {
	if (await confirmReviewerRemoval(reviewer.name)) {
		try {
			await removeReviewer(reviewer.id)
			person.value = null
			await load()
		} catch (e) {
			showError(errorMessage(e))
		}
	}
}

/**
 * Saves the Reviewer to the Member's address book, or says they are in one already (story 143)
 *
 * @param {object} reviewer - a Reviewer with an address
 */
async function saveContact(reviewer) {
	try {
		const { saved } = await saveReviewerContact(reviewer.id)
		showSuccess(saved
			? t('deliver', '{name} saved to Contacts', { name: reviewer.name })
			: t('deliver', '{name} is already in your contacts', { name: reviewer.name }))
		await load()
	} catch (e) {
		showError(errorMessage(e))
	}
}

/**
 * @param {string} folder - a folder of the Project, '' for all of it
 */
function open(folder) {
	router.replace({ query: { ...route.query, folder: folder || undefined } })
}

/** Invitations and switches made in the dialog show up in the list */
function closeEditing() {
	editing.value = null
	load()
}

/**
 * @param {object} reviewer - a Reviewer
 * @param {object} link - a link they are on
 * @return {object|undefined} their place on it: their own rights there and their Personal Link through it, null while it is paused or expired
 */
function personalLinkOn(reviewer, link) {
	return reviewer.links.find((each) => each.token === link.token)
}

/**
 * @param {object} reviewer - a Reviewer
 * @return {string|undefined} their Personal Link through the first of their links that is live
 */
function personalLink(reviewer) {
	return reviewer.links.find((each) => each.url)?.url
}
</script>

<template>
	<NcAppNavigation :aria-label="t('deliver', 'Folders and links')">
		<template #list>
			<NcAppNavigationItem
				:name="t('deliver', 'All Assets')"
				:active="current === ''"
				@click="open('')">
				<template #icon>
					<NcIconSvgWrapper :svg="allIcon" />
				</template>
				<template #counter>
					{{ project?.assets.length }}
				</template>
			</NcAppNavigationItem>
			<NcAppNavigationItem
				v-for="folder in folders"
				:key="folder.path"
				:name="folder.name"
				:title="folder.path"
				:active="current === folder.path"
				:style="{ paddingInlineStart: `${folder.depth * 16}px` }"
				@click="open(folder.path)">
				<template #icon>
					<NcIconSvgWrapper :svg="folderIcon" />
				</template>
				<template #counter>
					{{ folder.count }}
				</template>
			</NcAppNavigationItem>

			<!-- Review Links and Reviewers are for Members with Share (ADR 0016) -->
			<template v-if="canShare">
				<NcAppNavigationCaption :name="t('deliver', 'Links')" :inline="1">
					<template v-if="project && !project.none" #actions>
						<NcActionButton :aria-label="t('deliver', 'Create Review Link')" @click="createLink">
							<template #icon>
								<NcIconSvgWrapper :svg="addIcon" />
							</template>
							{{ t('deliver', 'Create Review Link') }}
						</NcActionButton>
					</template>
				</NcAppNavigationCaption>
				<li v-if="links.length === 0" class="deliver-navigation__hint">
					{{ t('deliver', 'No link with review yet.') }}
				</li>
				<NcAppNavigationItem
					v-for="link in links"
					:key="link.token"
					:name="link.title"
					:allowCollapse="link.reviewerIds.length > 0"
					:open="true"
					:inlineActions="1"
					@click="editing = link">
					<template #icon>
						<NcIconSvgWrapper :svg="iconOf(link)" />
					</template>
					<template #actions>
						<NcActionButton :aria-label="t('deliver', 'Copy link')" @click="copyLink(link.url, t('deliver', 'Link copied'))">
							<template #icon>
								<NcIconSvgWrapper :svg="copyIcon" />
							</template>
							{{ t('deliver', 'Copy link') }}
						</NcActionButton>
					</template>
					<li v-if="link.madeBy.id !== me" class="deliver-navigation__made-by">
						{{ t('deliver', 'Made by {name}', { name: link.madeBy.name }) }}
					</li>
					<!-- Who is on this link; a click opens their rights on it, their Personal Link through it is one click away -->
					<NcAppNavigationItem
						v-for="reviewer in link.reviewerIds.map((id) => byId.get(id)).filter(Boolean)"
						:key="reviewer.id"
						:name="reviewer.name"
						:inlineActions="1"
						@click="openRights = { reviewerId: reviewer.id, link }">
						<template #icon>
							<PersonAvatar :author="{ type: 'reviewer', id: reviewer.id, name: reviewer.name }" :size="24" />
						</template>
						<template #actions>
							<NcActionButton
								v-if="personalLinkOn(reviewer, link)?.url"
								:aria-label="t('deliver', 'Copy Personal Link')"
								@click="copyLink(personalLinkOn(reviewer, link).url, t('deliver', 'Personal Link copied'))">
								<template #icon>
									<NcIconSvgWrapper :svg="copyIcon" />
								</template>
								{{ t('deliver', 'Copy Personal Link') }}
							</NcActionButton>
						</template>
					</NcAppNavigationItem>
				</NcAppNavigationItem>

				<NcAppNavigationCaption :name="t('deliver', 'Reviewers')" :inline="1">
					<template v-if="project" #actions>
						<NcActionButton :aria-label="t('deliver', 'Invite a Reviewer')" @click="invitingOpen = true">
							<template #icon>
								<NcIconSvgWrapper :svg="addIcon" />
							</template>
							{{ t('deliver', 'Invite a Reviewer') }}
						</NcActionButton>
					</template>
				</NcAppNavigationCaption>
				<li v-if="reviewers.length === 0" class="deliver-navigation__hint">
					{{ t('deliver', 'No Reviewers yet.') }}
				</li>
				<template v-else>
					<NcAppNavigationItem
						v-for="reviewer in reviewers"
						:key="reviewer.id"
						:name="reviewer.name"
						:title="reviewer.email ?? ''"
						:inlineActions="1"
						@click="person = reviewer">
						<template #icon>
							<PersonAvatar :author="{ type: 'reviewer', id: reviewer.id, name: reviewer.name }" :size="24" />
						</template>
						<template #actions>
							<NcActionButton v-if="personalLink(reviewer)" :aria-label="t('deliver', 'Copy Personal Link')" @click="copyLink(personalLink(reviewer), t('deliver', 'Personal Link copied'))">
								<template #icon>
									<NcIconSvgWrapper :svg="copyIcon" />
								</template>
								{{ t('deliver', 'Copy Personal Link') }}
							</NcActionButton>
							<NcActionButton v-if="reviewer.email" :disabled="reviewer.inContacts === true" @click="saveContact(reviewer)">
								<template #icon>
									<NcIconSvgWrapper :svg="contactIcon" />
								</template>
								{{ reviewer.inContacts ? t('deliver', 'In your contacts') : t('deliver', 'Save to Contacts') }}
							</NcActionButton>
						</template>
					</NcAppNavigationItem>
				</template>
			</template>
		</template>
		<template #footer>
			<ul class="deliver-navigation__footer">
				<NcAppNavigationItem v-if="!isMobile" :name="t('deliver', 'Keyboard shortcuts')" @click="shortcutsOpen = true">
					<template #icon>
						<NcIconSvgWrapper :svg="keyboardIcon" />
					</template>
				</NcAppNavigationItem>
				<NcAppNavigationItem :name="t('deliver', 'Deliver settings')" @click="settingsOpen = true">
					<template #icon>
						<NcIconSvgWrapper :svg="settingsIcon" />
					</template>
				</NcAppNavigationItem>
			</ul>
			<SettingsDialog v-if="settingsOpen" @close="settingsOpen = false" />
			<PersonalLinkRightsDialog
				v-if="openPersonal"
				v-model:rights="openPersonal.place.rights"
				:reviewer="openPersonal.reviewer"
				:link="openRights.link"
				@close="openRights = null" />
			<InviteDialog
				v-if="invitingOpen"
				:projectId="id"
				:assets="project?.assets ?? []"
				:canMail="canMail"
				:reviewers="reviewers"
				@invited="load()"
				@close="invitingOpen = false" />
			<!-- The dialogs render over the page; they only live here -->
			<ReviewLinkDialog
				v-if="editing"
				:link="editing"
				:assets="project?.assets ?? []"
				:people="reviewers"
				:canMail="canMail"
				@update="replace"
				@deleted="closeEditing"
				@close="closeEditing" />
			<ReviewerDialog
				v-if="person"
				:reviewer="person"
				:links="links"
				:canShare="canShare"
				@changed="load()"
				@remove="dropReviewer(person)"
				@close="person = null" />
		</template>
	</NcAppNavigation>
</template>

<style scoped>
.deliver-navigation__footer {
	padding: var(--default-grid-baseline);
}

.deliver-navigation__made-by {
	padding: 0 calc(3 * var(--default-grid-baseline)) var(--default-grid-baseline) calc(3 * var(--default-grid-baseline));
	font-size: var(--font-size-small, 13px);
	color: var(--color-text-maxcontrast);
}

.deliver-navigation__hint {
	padding: 0 calc(3 * var(--default-grid-baseline));
	color: var(--color-text-maxcontrast);
}
</style>
