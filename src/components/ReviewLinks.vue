<script setup>
import copyIcon from '@mdi/svg/svg/content-copy.svg?raw'
import projectWideIcon from '@mdi/svg/svg/link-box-variant-outline.svg?raw'
import pausedIcon from '@mdi/svg/svg/link-variant-off.svg?raw'
import pickedIcon from '@mdi/svg/svg/link-variant.svg?raw'
import addIcon from '@mdi/svg/svg/plus.svg?raw'
import { showSuccess } from '@nextcloud/dialogs'
import { computed, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import ReviewLinkDialog from './ReviewLinkDialog.vue'
import { addToLink } from '../addToLink.js'
import { createReviewLink, errorMessage, getProject, listReviewLinks } from '../api.js'
import { copyLink } from '../clipboard.js'
import { t } from '../lib/l10n.js'
import { linkChoices } from '../lib/linkChoices.js'
import { linkFacts } from '../lib/linkSummary.js'
import { linkTitle } from '../lib/linkTitle.js'
import { nodeRuns } from '../lib/nodeRuns.js'

// The Review Links that show a Project or one of its Assets, in a short list, in the Files sidebar and in the Review view's Share;
// each opens in the same dialog as in the Project's navigation (story 206)
const props = defineProps({
	/** The Project, 0 for No Project */
	projectId: { type: Number, required: true },
	/** One Asset of it; null for the whole Project */
	assetId: { type: Number, default: null },
	/** The Project's Assets, for what a link shows; read here when not given */
	assets: { type: Array, default: null },
})

/** A link was made, changed, deleted, or the Asset added to one: whoever keeps the Project's links reads them again */
const emit = defineEmits(['changed'])

/** Every link of the Project, those that do not show the Asset too */
const all = ref([])
/** The Project's Reviewers, for inviting on a link */
const reviewers = ref([])
const canMail = ref(false)
/** The Project's Assets, read here when none were given, once a link opens; null until then */
const readAssets = ref(null)
/** The link whose dialog is open, by id, so that it follows each change */
const openId = ref(null)
const busy = ref(false)
const error = ref(null)
/** What comes for the node the Files sidebar showed before changes nothing here */
const runs = nodeRuns({
	busy: (on) => {
		busy.value = on
	},
	error: (message) => {
		error.value = message
	},
	message: errorMessage,
})

/**
 * @param {object} link - a Review Link
 * @return {object} the same, titled as the Project's navigation titles it (story 145)
 */
const titled = (link) => ({ ...link, title: linkTitle(link) })

/** The links that show the Asset, or all of them for the whole Project */
const links = computed(() => props.assetId === null ? all.value : linkChoices(all.value, props.assetId).filter((choice) => !choice.adds).map((choice) => choice.link))
/** The links that do not show the Asset yet, to add it to (#310) */
const others = computed(() => props.assetId === null ? [] : linkChoices(all.value, props.assetId).filter((choice) => choice.adds).map((choice) => choice.link))
const open = computed(() => all.value.find((link) => link.id === openId.value) ?? null)
const assetsOf = computed(() => props.assets ?? readAssets.value ?? [])

/**
 * @param {object} link - a Review Link
 * @return {string} its icon: paused or expired, the whole Project, or picked Assets
 */
const iconOf = (link) => !link.live ? pausedIcon : link.assetIds === null ? projectWideIcon : pickedIcon

/**
 * @param {object} link - one of the links that do not show the Asset
 * @return {string} what its Add button does
 */
const addLabel = (link) => t('deliver', 'Add to "{link}"', { link: link.title })

/**
 * Reads the Project's links again
 *
 * @param {() => boolean} current - whether the list is still about the same node
 */
async function load(current) {
	const found = await listReviewLinks(props.projectId)
	if (current()) {
		all.value = found.links.map(titled)
		reviewers.value = found.reviewers
		canMail.value = found.canMail
	}
}

watch(() => [props.projectId, props.assetId], () => {
	runs.moveOn()
	all.value = []
	reviewers.value = []
	canMail.value = false
	readAssets.value = null
	openId.value = null
	runs.run(load)
}, { immediate: true })

/**
 * Opens a link's dialog; where no Assets were given, the Project's are read for what it shows,
 * once a link opens rather than with every file the Files sidebar shows
 *
 * @param {number} id - the link
 */
function openLink(id) {
	openId.value = id
	if (props.assets === null && readAssets.value === null) {
		readAssets.value = []
		runs.run(async (current) => {
			const project = await getProject(props.projectId).catch(() => null)
			if (current() && project) {
				readAssets.value = project.assets
			}
		})
	}
}

/** A new link, live, on the Asset alone or on the whole Project, its dialog open at once (stories 45, 120) */
function addLink() {
	return runs.run(async (current) => {
		const created = await createReviewLink(props.projectId, props.assetId === null ? null : [props.assetId])
		emit('changed')
		await load(current)
		if (current()) {
			openLink(created.id)
		}
	})
}

/**
 * Puts the Asset onto a link that shows other Assets picked (#310)
 *
 * @param {object} link - one of the links that do not show it
 */
function addTo(link) {
	return runs.run(async (current) => {
		const updated = await addToLink(props.projectId, link, props.assetId)
		showSuccess(t('deliver', 'Added to "{link}"', { link: link.title }))
		emit('changed')
		if (current()) {
			replace(updated)
		}
	})
}

/**
 * @param {object} updated - the link as the server returned it
 */
function replace(updated) {
	all.value = all.value.map((each) => each.id === updated.id ? titled({ ...each, ...updated }) : each)
}

/** A link deleted from its dialog leaves the list */
function drop() {
	all.value = all.value.filter((each) => each.id !== openId.value)
	openId.value = null
	emit('changed')
}

/** Its settings or Reviewers may have changed in the dialog, so the list and whoever keeps the Project's links read them again */
function close() {
	openId.value = null
	emit('changed')
	runs.run(load)
}
</script>

<template>
	<div class="deliver-links">
		<p v-if="links.length === 0 && !busy" class="deliver-links__hint">
			{{ t('deliver', 'No link yet.') }}
		</p>
		<ul v-if="links.length > 0" class="deliver-links__list">
			<li v-for="link in links" :key="link.id" class="deliver-links__row">
				<button type="button" class="deliver-links__open" @click="openLink(link.id)">
					<NcIconSvgWrapper :svg="iconOf(link)" />
					<span class="deliver-links__text">
						<span class="deliver-links__title">{{ link.title }}</span>
						<span class="deliver-links__facts">{{ linkFacts(link, assetId).join(' · ') }}</span>
					</span>
				</button>
				<NcButton
					variant="tertiary"
					:aria-label="t('deliver', 'Copy link')"
					:title="t('deliver', 'Copy link')"
					@click="copyLink(link.url, t('deliver', 'Link copied'))">
					<template #icon>
						<NcIconSvgWrapper :svg="copyIcon" />
					</template>
				</NcButton>
			</li>
		</ul>
		<p v-if="error" class="deliver-links__error">
			{{ error }}
		</p>
		<NcButton :disabled="busy" variant="secondary" @click="addLink">
			{{ t('deliver', 'Create Review Link') }}
		</NcButton>

		<!-- The Project's other links, which show other Assets picked: the Asset joins one with a click (#310) -->
		<section v-if="others.length > 0" class="deliver-links__others">
			<h4>{{ t('deliver', 'Add to a Review Link') }}</h4>
			<ul class="deliver-links__list">
				<li v-for="link in others" :key="link.id" class="deliver-links__row">
					<span class="deliver-links__open deliver-links__open--static">
						<NcIconSvgWrapper :svg="iconOf(link)" />
						<span class="deliver-links__text">
							<span class="deliver-links__title">{{ link.title }}</span>
							<span class="deliver-links__facts">{{ linkFacts(link, assetId).join(' · ') }}</span>
						</span>
					</span>
					<NcButton
						variant="tertiary"
						:disabled="busy"
						:aria-label="addLabel(link)"
						@click="addTo(link)">
						<template #icon>
							<NcIconSvgWrapper :svg="addIcon" />
						</template>
						{{ t('deliver', 'Add') }}
					</NcButton>
				</li>
			</ul>
		</section>

		<ReviewLinkDialog
			v-if="open"
			:link="open"
			:assets="assetsOf"
			:people="reviewers"
			:canMail="canMail"
			@update="replace"
			@deleted="drop"
			@close="close" />
	</div>
</template>

<style scoped>
.deliver-links {
	display: flex;
	flex-direction: column;
	align-items: flex-start;
	gap: calc(2 * var(--default-grid-baseline));
	width: 100%;
}

.deliver-links__list {
	display: flex;
	flex-direction: column;
	width: 100%;
	margin: 0;
	padding: 0;
	list-style: none;
}

.deliver-links__row {
	display: flex;
	align-items: center;
	gap: var(--default-grid-baseline);
	min-width: 0;
	border-radius: var(--border-radius-element);
}

.deliver-links__row:hover {
	background: var(--color-background-hover);
}

/* The whole row opens the link; Nextcloud's button style kept away */
.deliver-links__open {
	display: flex;
	flex: 1;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
	min-width: 0;
	min-height: var(--default-clickable-area);
	margin: 0;
	padding: var(--default-grid-baseline) calc(2 * var(--default-grid-baseline));
	border: none;
	border-radius: var(--border-radius-element);
	background: none;
	color: var(--color-main-text);
	font-weight: normal;
	text-align: start;
	cursor: pointer;
}

.deliver-links__open--static {
	cursor: default;
}

.deliver-links__open:is(:focus, :active) {
	background: none;
}

.deliver-links__open:focus-visible {
	outline: 2px solid var(--color-main-text);
	outline-offset: -2px;
}

.deliver-links__text {
	display: flex;
	flex-direction: column;
	min-width: 0;
	line-height: 1.3;
}

.deliver-links__title {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-weight: bold;
}

.deliver-links__facts {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	color: var(--color-text-maxcontrast);
	font-size: var(--font-size-small, 13px);
}

.deliver-links__others {
	width: 100%;
	padding-top: calc(2 * var(--default-grid-baseline));
	border-top: 1px solid var(--color-border);
}

.deliver-links__others h4 {
	margin: 0 0 var(--default-grid-baseline);
	font-size: var(--default-font-size);
}

.deliver-links__hint {
	color: var(--color-text-maxcontrast);
}

.deliver-links__error {
	color: var(--color-error-text);
}
</style>
