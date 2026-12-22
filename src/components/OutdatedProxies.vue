<script setup>
import { computed, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcNoteCard from '@nextcloud/vue/components/NcNoteCard'
import { errorMessage, remakeOutdated, stopRemaking } from '../api.js'
import { n, t } from '../lib/l10n.js'
import { proxyLine, waitFor } from '../lib/uploadStatus.js'
import { useProjectsStore } from '../store/projects.js'
import { ffmpegQueue, hasFfmpeg, useUploadsStore } from '../store/uploads.js'

/**
 * Asks who manages a Project whether its Outdated Proxies (ADR 0020) are to be
 * made again, and shows how far that has got. Nothing is made or deleted
 * before they said so.
 */
const props = defineProps({
	/** The Project as the Project view has it, with its Assets */
	project: { type: Object, required: true },
})

const emit = defineEmits(['error'])

const projects = useProjectsStore()
const uploads = useUploadsStore()

/** Of the whole Version Stack: an older Version is compared and opened too */
const affected = computed(() => props.project.assets.filter((asset) => props.project.manages && asset.manages).flatMap((asset) => asset.versions).filter((version) => version.outdated.length))
/** What ffmpeg makes again right now, whoever asked for it */
const onServer = computed(() => affected.value.filter((version) => version.remaking))
/** What this tab makes again right now */
const here = computed(() => uploads.remaking[props.project.id] ?? null)
const asks = computed(() => !props.project.keepOutdated && affected.value.length > 0)
/** A click is on its way to the server */
const busy = ref(false)
/** Whether ffmpeg was asked from here, so that what it leaves is told */
let asked = false

const progress = computed(() => here.value
	? [
			t('deliver', '{done} of {total} done', { done: here.value.done, total: here.value.total }),
			proxyLine(uploads.passFor(here.value.versionId)),
		].filter(Boolean).join(' · ')
	: [
			n('deliver', '%n video to go', '%n videos to go', onServer.value.length),
			!onServer.value.some((version) => version.processing?.running) && waitFor(ffmpegQueue),
		].filter(Boolean).join(' · '))

watch(() => onServer.value.length, (left) => {
	if (asked && left === 0) {
		asked = false
		if (affected.value.length) {
			emit('error', t('deliver', 'The server could not make some of the Proxies again. The old ones are still there, and an administrator finds the reason in the administration settings.'))
		}
	}
})

/**
 * @param {() => Promise<unknown>} call - what a button asks of the server, after which the Project is read again
 */
async function ask(call) {
	busy.value = true
	emit('error', null)
	try {
		await call()
		await projects.fetch(props.project.id)
	} catch (e) {
		emit('error', errorMessage(e))
	} finally {
		busy.value = false
	}
}

/** Makes them again: ffmpeg where the server has it, else this browser */
async function start() {
	if (hasFfmpeg) {
		await ask(() => remakeOutdated(props.project.id))
		asked = onServer.value.length > 0
		return
	}
	emit('error', null)
	emit('error', await uploads.remakeOutdated(props.project.id, affected.value.map((version) => version.id)))
}

/** Leaves what is not made yet as it is */
async function stop() {
	if (here.value) {
		here.value.controller.abort()
		return
	}
	asked = false
	await ask(() => stopRemaking(props.project.id))
}
</script>

<template>
	<NcNoteCard
		v-if="here || onServer.length"
		class="deliver-outdated"
		type="info"
		:heading="t('deliver', 'Making the Proxies again')">
		<p aria-live="polite">
			{{ progress }}
		</p>
		<p>
			{{ here
				? t('deliver', 'Keep this tab open until it is done. Each old Proxy stays until its new one is there.')
				: t('deliver', 'You can leave this page. Each old Proxy stays until its new one is there.') }}
		</p>
		<div class="deliver-outdated__buttons">
			<NcButton :disabled="busy" @click="stop">
				{{ t('deliver', 'Stop') }}
			</NcButton>
		</div>
	</NcNoteCard>
	<NcNoteCard
		v-else-if="asks"
		class="deliver-outdated"
		type="warning"
		:heading="n('deliver', '%n video may show the wrong picture', '%n videos may show the wrong picture', affected.length)">
		<p>
			{{ t('deliver', 'An earlier version of Deliver made Proxies for them in a browser, the lighter copies they play from. Those can show the next picture on some Frames, so a Comment may point one Frame too early. Deliver cannot tell which of them are wrong.') }}
		</p>
		<p>
			{{ hasFfmpeg
				? t('deliver', 'The server can make them again from the original files. Nothing is deleted first: each old Proxy stays until its new one is there, and you can stop at any time.')
				: t('deliver', 'This browser can make them again from the original files, one after the other, while this tab stays open. Nothing is deleted first: each old Proxy stays until its new one is there, and you can stop at any time.') }}
		</p>
		<p class="deliver-outdated__later">
			{{ t('deliver', 'If you leave them, nobody is asked again in this Project. You can still do it later from its menu in the Project list.') }}
		</p>
		<div class="deliver-outdated__buttons">
			<NcButton variant="primary" :disabled="busy" @click="start">
				{{ t('deliver', 'Make them again') }}
			</NcButton>
			<NcButton :disabled="busy" @click="ask(() => projects.save(project.id, { keepOutdated: true }))">
				{{ t('deliver', 'Leave them as they are') }}
			</NcButton>
		</div>
	</NcNoteCard>
</template>

<style scoped>
.deliver-outdated p + p {
	margin-top: calc(2 * var(--default-grid-baseline));
}

.deliver-outdated__later {
	color: var(--color-text-maxcontrast);
}

.deliver-outdated__buttons {
	display: flex;
	flex-wrap: wrap;
	gap: calc(2 * var(--default-grid-baseline));
	margin-top: calc(3 * var(--default-grid-baseline));
}
</style>
