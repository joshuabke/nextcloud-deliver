<script setup>
import archiveIcon from '@mdi/svg/svg/archive-outline.svg?raw'
import folderIcon from '@mdi/svg/svg/folder-play-outline.svg?raw'
import imageIcon from '@mdi/svg/svg/image-outline.svg?raw'
import internalIcon from '@mdi/svg/svg/lock-outline.svg?raw'
import searchIcon from '@mdi/svg/svg/magnify.svg?raw'
import videoIcon from '@mdi/svg/svg/movie-outline.svg?raw'
import audioIcon from '@mdi/svg/svg/music-note-outline.svg?raw'
import projectIcon from '@mdi/svg/svg/play-box-multiple-outline.svg?raw'
import { computed } from 'vue'
import NcEmptyContent from '@nextcloud/vue/components/NcEmptyContent'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcLoadingIcon from '@nextcloud/vue/components/NcLoadingIcon'
import MediaStill from './MediaStill.vue'
import PersonAvatar from './PersonAvatar.vue'
import { t } from '../lib/l10n.js'
import { mediaKind } from '../lib/media.js'
import { hitPlace, hitRoute, snippet } from '../lib/search.js'

// The hits of the search across all Projects, by kind (story 198)
const props = defineProps({
	/** { projects, assets, comments } as the server sends them; null before the first answer */
	results: { type: Object, default: null },
	/** Whether an answer for the latest text is awaited */
	searching: { type: Boolean, default: false },
	/** What was searched for, to mark in the hits */
	text: { type: String, required: true },
})

const groups = computed(() => props.results === null
	? []
	: [
			{ kind: 'projects', label: t('deliver', 'Projects'), hits: props.results.projects },
			{ kind: 'assets', label: t('deliver', 'Assets'), hits: props.results.assets },
			{ kind: 'comments', label: t('deliver', 'Comments'), hits: props.results.comments },
		].filter((group) => group.hits.length))

const KIND_ICONS = { image: imageIcon, audio: audioIcon }

/**
 * @param {{name: string, none: boolean}} project - a hit's Project
 * @return {string} its name, No Project in the reader's language
 */
const projectName = (project) => project.none ? t('deliver', 'No Project') : project.name

/**
 * @param {string} name - a name to show whole
 * @return {{before: string, match: string, after: string}} it, with what was searched for marked
 */
const marked = (name) => snippet(name, props.text, Infinity)
</script>

<template>
	<div class="deliver-search" :aria-busy="searching">
		<NcEmptyContent v-if="searching && results === null" :name="t('deliver', 'Searching…')">
			<template #icon>
				<NcLoadingIcon />
			</template>
		</NcEmptyContent>
		<NcEmptyContent
			v-else-if="results !== null && !groups.length"
			:name="t('deliver', 'Nothing found')"
			:description="t('deliver', 'Projects, Assets and Comments in all your Projects are searched.')">
			<template #icon>
				<NcIconSvgWrapper :svg="searchIcon" />
			</template>
		</NcEmptyContent>
		<section
			v-for="group in groups"
			:key="group.kind"
			class="deliver-search__group"
			:data-kind="group.kind">
			<h3 class="deliver-search__heading">
				{{ group.label }}
			</h3>
			<ul>
				<li v-for="hit in group.hits" :key="hit.id">
					<RouterLink class="deliver-search__hit" :to="hitRoute(group.kind, hit)">
						<template v-if="group.kind === 'projects'">
							<span class="deliver-search__icon">
								<NcIconSvgWrapper :svg="hit.archived ? archiveIcon : hit.folder ? folderIcon : projectIcon" />
							</span>
							<span class="deliver-search__text">
								<span class="deliver-search__title">{{ marked(hit.name).before }}<mark>{{ marked(hit.name).match }}</mark>{{ marked(hit.name).after }}</span>
								<span v-if="hit.archived" class="deliver-search__where">{{ t('deliver', 'Archived Project') }}</span>
							</span>
						</template>
						<template v-else-if="group.kind === 'assets'">
							<span class="deliver-search__still">
								<NcIconSvgWrapper :svg="KIND_ICONS[mediaKind(hit.mimeType)] ?? videoIcon" />
								<MediaStill v-if="mediaKind(hit.mimeType) !== 'audio'" :fileId="hit.fileId" />
							</span>
							<span class="deliver-search__text">
								<span class="deliver-search__title">{{ marked(hit.name).before }}<mark>{{ marked(hit.name).match }}</mark>{{ marked(hit.name).after }}</span>
								<span class="deliver-search__where">{{ t('deliver', '{project} · V{number}', { project: projectName(hit.project), number: hit.number }) }}</span>
							</span>
						</template>
						<template v-else>
							<span class="deliver-search__icon">
								<PersonAvatar :author="hit.author" :size="32" />
							</span>
							<span class="deliver-search__text">
								<span class="deliver-search__who">
									<strong>{{ hit.author.name }}</strong>
									<span v-if="hitPlace(hit)" class="deliver-search__time">{{ hitPlace(hit) }}</span>
									<span
										v-if="hit.internal"
										class="deliver-search__internal"
										:title="t('deliver', 'Only Members see it, never Reviewers on a Review Link')">
										<NcIconSvgWrapper :svg="internalIcon" :size="14" inline />
										{{ t('deliver', 'Internal') }}
									</span>
									<span v-if="hit.resolved" class="deliver-search__resolved">{{ t('deliver', 'Resolved') }}</span>
								</span>
								<span class="deliver-search__body">{{ snippet(hit.body, text).before }}<mark>{{ snippet(hit.body, text).match }}</mark>{{ snippet(hit.body, text).after }}</span>
								<span class="deliver-search__where">{{ t('deliver', '{asset} · V{number} · {project}', { asset: hit.asset.name, number: hit.number, project: projectName(hit.project) }) }}</span>
							</span>
						</template>
					</RouterLink>
				</li>
			</ul>
		</section>
	</div>
</template>

<style scoped>
.deliver-search {
	display: flex;
	flex-direction: column;
	gap: calc(4 * var(--default-grid-baseline));
}

.deliver-search__heading {
	margin: 0 0 var(--default-grid-baseline);
	font-size: 16px;
}

.deliver-search__hit {
	display: flex;
	align-items: center;
	gap: calc(3 * var(--default-grid-baseline));
	min-height: var(--default-clickable-area);
	padding: var(--default-grid-baseline) calc(2 * var(--default-grid-baseline));
	border-radius: var(--border-radius-element, var(--border-radius));
	color: var(--color-main-text);
}

.deliver-search__hit:hover,
.deliver-search__hit:focus-visible {
	background-color: var(--color-background-hover);
}

.deliver-search__icon {
	display: flex;
	flex: none;
	justify-content: center;
	width: 64px;
	color: var(--color-text-maxcontrast);
}

/* A small still, the icon of its kind under it where Nextcloud renders none */
.deliver-search__still {
	position: relative;
	display: flex;
	flex: none;
	align-items: center;
	justify-content: center;
	width: 64px;
	aspect-ratio: 16 / 9;
	overflow: hidden;
	border-radius: var(--border-radius);
	background-color: var(--color-background-dark);
	color: var(--color-text-maxcontrast);
}

.deliver-search__text {
	display: flex;
	flex-direction: column;
	min-width: 0;
}

.deliver-search__title,
.deliver-search__body {
	overflow-wrap: anywhere;
}

.deliver-search__who {
	display: flex;
	flex-wrap: wrap;
	column-gap: calc(2 * var(--default-grid-baseline));
}

.deliver-search__time {
	font-variant-numeric: tabular-nums;
}

.deliver-search__time,
.deliver-search__resolved,
.deliver-search__where {
	color: var(--color-text-maxcontrast);
}

.deliver-search__where {
	font-size: var(--font-size-small, 13px);
	overflow-wrap: anywhere;
}

/* Only Members see it, marked as in the Comment list (story 196) */
.deliver-search__internal {
	display: inline-flex;
	align-items: center;
	gap: 2px;
	padding: 0 6px;
	border-radius: var(--border-radius-pill);
	background: color-mix(in srgb, var(--color-warning) 22%, transparent);
	color: var(--color-warning-text);
	font-size: 11px;
	font-weight: bold;
}

.deliver-search mark {
	background-color: var(--color-primary-element-light);
	color: inherit;
	border-radius: 2px;
}
</style>
