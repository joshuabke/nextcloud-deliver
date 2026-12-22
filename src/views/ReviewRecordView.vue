<script setup>
import backIcon from '@mdi/svg/svg/arrow-left.svg?raw'
import internalIcon from '@mdi/svg/svg/lock-outline.svg?raw'
import printIcon from '@mdi/svg/svg/printer-outline.svg?raw'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcEmptyContent from '@nextcloud/vue/components/NcEmptyContent'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcLoadingIcon from '@nextcloud/vue/components/NcLoadingIcon'
import NcNoteCard from '@nextcloud/vue/components/NcNoteCard'
import { errorMessage, getVersion, listComments } from '../api.js'
import { useRecordStills } from '../composables/recordStills.js'
import { dayAndTime } from '../lib/day.js'
import { shapePath } from '../lib/drawing.js'
import { clipped } from '../lib/excerpts.js'
import { n, t } from '../lib/l10n.js'
import { splitMentions } from '../lib/mentions.js'
import { pictureSource, placeOf, recordClock, recordThreads, stillFrames, stripReason } from '../lib/reviewRecord.js'

const props = defineProps({
	id: { type: Number, required: true },
})

const router = useRouter()
const context = ref(null)
const comments = ref([])
/** When the Version's file was overwritten under its Comments (ADR 0018), or null */
const overwrittenAt = ref(null)
const approvals = ref([])
const error = ref(null)
const { stills, taken, total, done, failed, take, stop } = useRecordStills()
// Nextcloud's header steps aside, as for the Review view
onMounted(() => document.body.classList.add('deliver-record-open'))
onBeforeUnmount(() => {
	document.body.classList.remove('deliver-record-open')
	stop()
})

const version = computed(() => context.value?.versions.find((each) => each.id === props.id) ?? null)
const projectName = computed(() => context.value?.project.none ? t('deliver', 'No Project') : context.value?.project.name)
const clock = computed(() => version.value && recordClock(version.value, context.value.project.fps ?? { num: 25, den: 1 }))
/** The Comments of its Source or Excerpts shown on it go in too, cut to its ends (ADR 0026) */
const threads = computed(() => recordThreads(comments.value.map((comment) => clipped(comment, version.value?.durationFrames ?? null)), overwrittenAt.value))
const resolved = computed(() => threads.value.filter((thread) => thread.resolved).length)
const source = computed(() => version.value && pictureSource(version.value))
const fromStrip = computed(() => version.value && stripReason(version.value, source.value))
const printed = dayAndTime(Date.now() / 1000)

const DECISIONS = {
	approved: t('deliver', 'Approved'),
	changes: t('deliver', 'Changes requested'),
}

watch(() => props.id, async (id) => {
	error.value = null
	try {
		const [loaded, answer] = await Promise.all([getVersion(id), listComments(id, true)])
		context.value = loaded
		comments.value = answer.comments
		overwrittenAt.value = answer.overwrittenAt ?? null
		approvals.value = [...answer.approvals].sort((a, b) => a.updatedAt - b.updatedAt)
		const shown = loaded.versions.find((each) => each.id === id)
		take(pictureSource(shown), stillFrames(recordThreads(answer.comments.map((comment) => clipped(comment, shown.durationFrames ?? null)))), shown.fps)
	} catch (e) {
		error.value = errorMessage(e)
	}
}, { immediate: true })

/**
 * @param {{author: {type: string, name: string}}} comment - a Comment or Reply
 * @return {string} who wrote it, a Reviewer said to be one
 */
function authorOf(comment) {
	return comment.author.type === 'reviewer'
		? t('deliver', '{name} (Reviewer)', { name: comment.author.name })
		: comment.author.name
}

/**
 * @param {{body: string, mentions: object}} comment - a Comment or Reply
 * @return {string} its text with the names of those it mentions
 */
function textOf(comment) {
	return splitMentions(comment.body, comment.mentions ?? {}).map((piece) => piece.text).join('')
}

/**
 * @param {{width: number, height: number}} still - a picture
 * @param {Array} annotation - a Comment's Drawing
 * @return {Array<{d: string, color: string}>} its shapes on that picture
 */
function shapesOn(still, annotation) {
	return (annotation ?? []).map((shape) => ({ d: shapePath(shape, still.width, still.height), color: shape.color }))
}

/** Back where the Member came from, or to the Version */
function back() {
	if (window.history.state?.back) {
		router.back()
	} else {
		router.push(`/versions/${props.id}`)
	}
}

/** The browser's print dialog, which also saves as PDF */
function print() {
	window.print()
}
</script>

<template>
	<!-- Off the body as the Review view is, so that printing can leave out everything else on the page -->
	<Teleport to="body">
		<div class="deliver-record">
			<div class="deliver-record__toolbar">
				<NcButton
					variant="tertiary"
					:aria-label="t('deliver', 'Back')"
					:title="t('deliver', 'Back')"
					@click="back">
					<template #icon>
						<NcIconSvgWrapper :svg="backIcon" />
					</template>
				</NcButton>
				<span class="deliver-record__progress" role="status">
					<template v-if="context && !done">
						{{ t('deliver', 'Taking pictures… {taken} of {total}', { taken, total }) }}
					</template>
				</span>
				<NcButton variant="primary" :disabled="!context || !done" @click="print">
					<template #icon>
						<NcIconSvgWrapper :svg="printIcon" />
					</template>
					{{ t('deliver', 'Print or save as PDF') }}
				</NcButton>
			</div>

			<NcNoteCard v-if="error" type="error" class="deliver-record__sheet">
				{{ error }}
			</NcNoteCard>
			<NcEmptyContent v-else-if="!context || !version" :name="t('deliver', 'Loading Version…')">
				<template #icon>
					<NcLoadingIcon />
				</template>
			</NcEmptyContent>
			<article v-else class="deliver-record__sheet">
				<div class="deliver-record__head">
					<p class="deliver-record__over">
						{{ t('deliver', 'Review Record') }} · {{ projectName }}
					</p>
					<h1 class="deliver-record__title">
						{{ context.asset.name }}
					</h1>
					<dl class="deliver-record__facts">
						<dt>{{ t('deliver', 'Version') }}</dt>
						<dd>{{ t('deliver', 'Version {number}', { number: version.number }) }} · {{ version.name }}</dd>
						<dt>{{ t('deliver', 'Delivered') }}</dt>
						<dd>
							{{ dayAndTime(version.createdAt) }}<template v-if="version.deliveredBy">
								· {{ version.deliveredBy.name }}
							</template>
						</dd>
						<dt>{{ t('deliver', 'Approval') }}</dt>
						<dd>
							<ul v-if="approvals.length" class="deliver-record__decisions">
								<li v-for="approval in approvals" :key="approval.author.type + approval.author.id" :class="`deliver-record__decision--${approval.status}`">
									{{ DECISIONS[approval.status] }}: {{ authorOf(approval) }}, {{ dayAndTime(approval.updatedAt) }}
								</li>
							</ul>
							<template v-else>
								{{ t('deliver', 'No decision yet') }}
							</template>
						</dd>
						<dt>{{ t('deliver', 'Comments') }}</dt>
						<dd>
							{{ n('deliver', '%n Comment', '%n Comments', threads.length) }}<template v-if="resolved">
								· {{ n('deliver', '%n resolved', '%n resolved', resolved) }}
							</template>
						</dd>
						<dt>{{ t('deliver', 'Printed') }}</dt>
						<dd>{{ printed }}</dd>
					</dl>
					<p v-if="fromStrip === 'gone'" class="deliver-record__note">
						{{ t('deliver', 'The file of this Version is gone: the pictures are the nearest of its Thumbnail Strip.') }}
					</p>
					<p v-else-if="fromStrip === 'unplayable'" class="deliver-record__note">
						{{ t('deliver', 'No browser plays the file of this Version: the pictures are the nearest of its Thumbnail Strip.') }}
					</p>
					<p v-if="failed" class="deliver-record__note">
						{{ t('deliver', 'Some pictures could not be taken.') }}
					</p>
				</div>

				<p v-if="!threads.length" class="deliver-record__none">
					{{ t('deliver', 'No Comments yet.') }}
				</p>
				<ol v-else class="deliver-record__list">
					<li
						v-for="thread in threads"
						:key="thread.id"
						class="deliver-record__comment"
						:class="{ 'deliver-record__comment--resolved': thread.resolved }">
						<div v-if="stills.get(thread.inFrame)" class="deliver-record__picture">
							<img :src="stills.get(thread.inFrame).url" alt="">
							<svg
								v-if="thread.annotation?.length"
								class="deliver-record__drawing"
								:viewBox="`0 0 ${stills.get(thread.inFrame).width} ${stills.get(thread.inFrame).height}`"
								preserveAspectRatio="none"
								aria-hidden="true">
								<path
									v-for="(shape, index) in shapesOn(stills.get(thread.inFrame), thread.annotation)"
									:key="index"
									:d="shape.d"
									fill="none"
									:stroke="shape.color"
									stroke-width="3"
									stroke-linecap="round"
									stroke-linejoin="round"
									vector-effect="non-scaling-stroke" />
							</svg>
						</div>
						<div class="deliver-record__text">
							<p class="deliver-record__meta">
								<span v-if="thread.number" class="deliver-record__number">#{{ thread.number }}</span>
								<span v-if="placeOf(thread, version, clock)" class="deliver-record__place">{{ placeOf(thread, version, clock) }}</span>
								<span
									v-if="thread.internal"
									class="deliver-record__internal"
									:title="t('deliver', 'Only Members see it, never Reviewers on a Review Link')">
									<NcIconSvgWrapper :svg="internalIcon" :size="14" inline />
									{{ t('deliver', 'Internal') }}
								</span>
								<span v-if="thread.resolved" class="deliver-record__resolved">{{ t('deliver', 'Resolved') }}</span>
								<span v-if="thread.from" class="deliver-record__from">{{ t('deliver', 'From {name}', { name: `${thread.from.assetName} v${thread.from.number}` }) }}</span>
							</p>
							<p class="deliver-record__by">
								{{ authorOf(thread) }} · {{ dayAndTime(thread.createdAt) }}
							</p>
							<p v-if="thread.overwrittenAt !== null" class="deliver-record__overwritten">
								{{ t('deliver', 'The file was overwritten after this Comment was made') }} ({{ dayAndTime(thread.overwrittenAt) }})
							</p>
							<!-- eslint-disable-next-line vue/singleline-html-element-content-newline -- kept whole: its line breaks show -->
							<p class="deliver-record__body">{{ textOf(thread) }}</p>
							<p v-if="thread.attachments?.length" class="deliver-record__files">
								{{ t('deliver', 'Attachments: {names}', { names: thread.attachments.map((file) => file.name).join(', ') }) }}
							</p>
							<ol v-if="thread.replies.length" class="deliver-record__replies">
								<li v-for="reply in thread.replies" :key="reply.id" class="deliver-record__reply">
									<p class="deliver-record__by">
										{{ authorOf(reply) }} · {{ dayAndTime(reply.createdAt) }}
									</p>
									<!-- eslint-disable-next-line vue/singleline-html-element-content-newline -- kept whole: its line breaks show -->
									<p class="deliver-record__body">{{ textOf(reply) }}</p>
									<p v-if="reply.attachments?.length" class="deliver-record__files">
										{{ t('deliver', 'Attachments: {names}', { names: reply.attachments.map((file) => file.name).join(', ') }) }}
									</p>
								</li>
							</ol>
						</div>
					</li>
				</ol>
			</article>
		</div>
	</Teleport>
</template>

<style scoped>
/* A sheet of paper on screen too, light in any theme, as it prints */
.deliver-record {
	position: fixed;
	inset: 0;
	z-index: 1000;
	overflow: auto;
	background: #e8e8e8;
	color: #1a1a1a;
	color-scheme: light;
}

.deliver-record__toolbar {
	position: sticky;
	top: 0;
	z-index: 1;
	display: flex;
	align-items: center;
	gap: calc(2 * var(--default-grid-baseline));
	padding: calc(2 * var(--default-grid-baseline));
	background: #fff;
	box-shadow: 0 1px 4px rgb(0 0 0 / 15%);
}

.deliver-record__progress {
	flex: 1;
	color: #555;
}

.deliver-record__sheet {
	box-sizing: border-box;
	max-width: 210mm;
	margin: 24px auto;
	padding: 15mm;
	background: #fff;
	box-shadow: 0 1px 6px rgb(0 0 0 / 20%);
}

.deliver-record__over {
	color: #555;
	font-size: 13px;
}

.deliver-record__title {
	margin: 4px 0 12px;
	font-size: 22px;
	font-weight: bold;
	overflow-wrap: anywhere;
}

.deliver-record__facts {
	display: grid;
	grid-template-columns: max-content 1fr;
	gap: 4px 16px;
	font-size: 13px;
}

.deliver-record__facts dt,
.deliver-record__facts dd {
	margin: 0;
	padding: 0;
}

.deliver-record__facts dt {
	color: #555;
}

.deliver-record__facts dd {
	overflow-wrap: anywhere;
}

.deliver-record__decision--approved {
	color: #1b5e20;
}

.deliver-record__decision--changes {
	color: #8a5300;
}

.deliver-record__note {
	margin-top: 12px;
	color: #555;
	font-size: 12px;
	font-style: italic;
}

.deliver-record__none {
	margin-top: 24px;
	color: #555;
}

.deliver-record__list,
.deliver-record__replies,
.deliver-record__decisions {
	padding: 0;
	list-style: none;
}

.deliver-record__list {
	margin-top: 16px;
	border-top: 2px solid #1a1a1a;
}

/* One Comment per block, never cut across two pages; a long one still flows on */
.deliver-record__comment {
	display: flex;
	gap: 16px;
	padding: 12px 0;
	border-bottom: 1px solid #ccc;
	break-inside: avoid;
}

.deliver-record__picture {
	position: relative;
	flex: none;
	align-self: flex-start;
	max-width: 45%;
	line-height: 0;
}

.deliver-record__picture img {
	max-width: 100%;
	max-height: 90mm;
	border: 1px solid #ccc;
}

.deliver-record__drawing {
	position: absolute;
	inset: 0;
	width: 100%;
	height: 100%;
}

.deliver-record__text {
	flex: 1;
	min-width: 0;
	font-size: 13px;
}

.deliver-record__meta {
	display: flex;
	flex-wrap: wrap;
	align-items: baseline;
	gap: 8px;
	font-weight: bold;
}

.deliver-record__place {
	font-variant-numeric: tabular-nums;
}

.deliver-record__from {
	color: #555;
}

.deliver-record__resolved {
	padding: 0 6px;
	border: 1px solid #1b5e20;
	border-radius: 4px;
	color: #1b5e20;
	font-size: 11px;
	font-weight: normal;
}

/* Only Members see it (story 196), as the list marks it */
.deliver-record__internal {
	display: inline-flex;
	align-items: center;
	gap: 2px;
	padding: 0 6px;
	border: 1px solid #8a5300;
	border-radius: 4px;
	color: #8a5300;
	font-size: 11px;
}

.deliver-record__comment--resolved .deliver-record__body {
	color: #555;
}

.deliver-record__overwritten {
	color: #8a5300;
	font-size: 12px;
	font-weight: bold;
}

.deliver-record__by {
	color: #555;
	font-size: 12px;
}

.deliver-record__body {
	margin-top: 4px;
	white-space: pre-wrap;
	overflow-wrap: anywhere;
}

.deliver-record__files {
	margin-top: 4px;
	color: #555;
	font-size: 12px;
}

.deliver-record__replies {
	margin-top: 8px;
	padding-inline-start: 12px !important;
	border-inline-start: 2px solid #ccc;
}

.deliver-record__reply + .deliver-record__reply {
	margin-top: 8px;
}
</style>

<style>
body.deliver-record-open #header {
	display: none !important;
}

/* Printing takes the record alone, only while it is open: Nextcloud's page stays out, and nothing scrolls or is fixed */
@media print {
	html:has(body.deliver-record-open),
	body.deliver-record-open {
		position: static !important;
		height: auto !important;
		overflow: visible !important;
		background: #fff !important;
	}

	body.deliver-record-open > :not(.deliver-record) {
		display: none !important;
	}

	body.deliver-record-open .deliver-record {
		position: static !important;
		overflow: visible !important;
		background: #fff !important;
	}

	body.deliver-record-open .deliver-record__toolbar {
		display: none !important;
	}

	body.deliver-record-open .deliver-record__sheet {
		max-width: none !important;
		margin: 0 !important;
		padding: 0 !important;
		box-shadow: none !important;
	}
}
</style>
