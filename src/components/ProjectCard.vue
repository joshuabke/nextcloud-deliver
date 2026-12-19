<script setup>
import changesIcon from '@mdi/svg/svg/alert-circle-outline.svg?raw'
import commentIcon from '@mdi/svg/svg/comment-outline.svg?raw'
import moreIcon from '@mdi/svg/svg/dots-horizontal.svg?raw'
import folderProjectIcon from '@mdi/svg/svg/folder-play-outline.svg?raw'
import noProjectIcon from '@mdi/svg/svg/inbox-outline.svg?raw'
import projectIcon from '@mdi/svg/svg/play-box-multiple-outline.svg?raw'
import { computed, ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcDateTime from '@nextcloud/vue/components/NcDateTime'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import DueDate from './DueDate.vue'
import NameText from './NameText.vue'
import { useLongPress } from '../composables/longpress.js'
import { n, t } from '../lib/l10n.js'
import { previewUrl } from '../lib/preview.js'
import { stillSource } from '../lib/still.js'

const props = defineProps({
	/** A Project with its activity, as the Project list has it */
	project: { type: Object, required: true },
	/** One compact row instead of a card, its facts beside the name */
	list: { type: Boolean, default: false },
	/** How the card's still fits its frame in grid mode: 'contain' or 'cover' */
	fit: { type: String, default: 'contain' },
	/** How many lines the name takes on a card in grid mode (1 or 2) */
	titleLines: { type: Number, default: 2 },
	/** Whether to hide the line(s) under the name on a card in grid mode */
	hideInfo: { type: Boolean, default: false },
})

const emit = defineEmits(['menu'])

/** The menu opens from a button on every screen, by a right click, and by a long press on a phone (stories 109 and 129) */
const { press, fromButton } = useLongPress((where) => emit('menu', where))

/** The stills that failed to load, by URL; once both have, the icon stands in */
const failed = ref(new Set())
/** The tile's Version's Poster Frame, else Nextcloud's preview of it, whichever loads (#391); null for the icon */
const still = computed(() => props.project.activity.still
	? stillSource([props.project.activity.poster, previewUrl(props.project.activity.still, 480)], failed.value)
	: null)
/** What is new for me, and what waits on someone */
const badges = computed(() => {
	const { unseenComments, changes } = props.project.activity
	return [
		{ kind: 'unseen', icon: commentIcon, count: unseenComments, text: n('deliver', '%n Unseen Comment', '%n Unseen Comments', unseenComments) },
		{ kind: 'changes', icon: changesIcon, count: changes, text: n('deliver', '%n Asset with changes requested', '%n Assets with changes requested', changes) },
	].filter((badge) => badge.count > 0)
})
</script>

<template>
	<li class="deliver-project-card deliver-card__menu-host" :class="{ 'deliver-card--row': list }" v-on="press">
		<RouterLink class="deliver-card__link" :to="`/projects/${project.id}`">
			<div class="deliver-card__still">
				<img
					v-if="still"
					:src="still"
					:style="{ objectFit: list ? 'contain' : fit }"
					alt=""
					@error="failed = new Set(failed).add(still)">
				<NcIconSvgWrapper v-else :svg="project.none ? noProjectIcon : project.folderId ? folderProjectIcon : projectIcon" :size="list ? 32 : 48" />
				<div v-if="badges.length && !list" class="deliver-project-card__badges">
					<span
						v-for="badge in badges"
						:key="badge.text"
						class="deliver-project-card__badge"
						:class="`deliver-project-card__badge--${badge.kind}`"
						:title="badge.text"
						:aria-label="badge.text">
						<NcIconSvgWrapper :svg="badge.icon" :size="14" inline />
						{{ badge.count }}
					</span>
				</div>
			</div>
			<NameText
				class="deliver-card__name"
				:name="project.name"
				:lines="list ? 2 : titleLines"
				:title="project.name" />
			<!-- The row keeps its facts, its badges and its Due Date in one line beside the still, which is too small for the badges -->
			<div v-if="list" class="deliver-card__facts">
				<span>
					<NcDateTime :timestamp="project.activity.lastActivity * 1000" />
					· {{ n('deliver', '%n Asset', '%n Assets', project.activity.assets) }}
				</span>
				<span
					v-for="badge in badges"
					:key="badge.text"
					class="deliver-project-card__badge"
					:class="`deliver-project-card__badge--${badge.kind}`"
					:title="badge.text"
					:aria-label="badge.text">
					<NcIconSvgWrapper :svg="badge.icon" :size="14" inline />
					{{ badge.count }}
				</span>
				<DueDate v-if="project.activity.nextDue" :modelValue="project.activity.nextDue" />
			</div>
			<template v-else-if="!hideInfo">
				<div class="deliver-card__meta">
					<NcDateTime :timestamp="project.activity.lastActivity * 1000" />
					· {{ n('deliver', '%n Asset', '%n Assets', project.activity.assets) }}
				</div>
				<DueDate v-if="project.activity.nextDue" class="deliver-card__due" :modelValue="project.activity.nextDue" />
			</template>
		</RouterLink>
		<NcButton
			class="deliver-card__more"
			variant="tertiary"
			:aria-label="t('deliver', 'Actions for {name}', { name: project.name })"
			@click="fromButton">
			<template #icon>
				<NcIconSvgWrapper :svg="moreIcon" />
			</template>
		</NcButton>
	</li>
</template>

<style scoped src="./card.css"></style>

<style scoped>
.deliver-project-card {
	display: flex;
	flex-direction: column;
	min-width: 0;
}

/* Stacked where a small still has no room for them side by side */
.deliver-project-card__badges {
	position: absolute;
	top: 6px;
	inset-inline-start: 6px;
	display: flex;
	flex-wrap: wrap;
	gap: 4px;
	max-width: calc(100% - 12px);
}

.deliver-project-card__badge {
	display: inline-flex;
	align-items: center;
	gap: 3px;
	padding: 1px 6px;
	border-radius: var(--border-radius);
	color: #fff;
	font-size: 12px;
	font-weight: bold;
}

.deliver-project-card__badge--unseen {
	background: var(--color-primary-element);
	color: var(--color-primary-element-text);
}

.deliver-project-card__badge--changes {
	background: #c77800;
}
</style>
