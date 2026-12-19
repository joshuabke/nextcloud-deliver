<script setup>
import { computed, ref } from 'vue'
import { previewUrl } from '../lib/preview.js'
import { stillSource } from '../lib/still.js'

// The still of an Asset: its Poster Frame, else Nextcloud's preview, else a frame of its Scrub Proxy; a mouse over it scrubs through the Scrub Proxy, as on Frame.io.
// Never the original or the Proxy: a card is not worth their bitrate.
const props = defineProps({
	/** The file Nextcloud renders a still of */
	fileId: { type: Number, required: true },
	/** The Scrub Proxy to take a frame from and scrub through, once it is ready (#169); null for none */
	scrubUrl: { type: String, default: null },
	/** The Poster Frame a Member with Manage picked (#391), in place of Nextcloud's preview; null for none */
	posterUrl: { type: String, default: null },
	/** How the picture fills the box: cover or contain */
	fit: { type: String, default: 'cover' },
})

/** The pictures that failed to load, by URL: a Poster Frame set later still gets its try */
const failedStills = ref(new Set())
/** The Poster Frame, else Nextcloud's preview, whichever loads */
const still = computed(() => stillSource([props.posterUrl, previewUrl(props.fileId, 400)], failedStills.value))
/** Neither loads (no ffmpeg on the server, no Poster Frame): the Scrub Proxy or the parent's icon stands in */
const noStill = computed(() => still.value === null)

/** A picture that failed gives way to the next */
function stillFailed() {
	failedStills.value = new Set(failedStills.value).add(still.value)
}
/** The Scrub Proxy could not be read (no H.264 decoder); the still or the parent's icon shows through */
const noVideo = ref(false)
/** The mouse is over it, so the video shows once it has a frame */
const scrubbing = ref(false)
/** The mouse came by once: the video stays loaded, so the next hover does not start over */
const hovered = ref(false)
/** The video has a frame to show in place of the still */
const ready = ref(false)
/** Where the mouse is, 0 to 1 */
const at = ref(0)
const video = ref(null)

/**
 * Seeks to where the mouse is; seeks pile up on a slow line, so only the latest one counts
 *
 * @param {MouseEvent} event - the move over the still
 */
function scrub(event) {
	if (!props.scrubUrl || noVideo.value) {
		return
	}
	const box = event.currentTarget.getBoundingClientRect()
	at.value = Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1)
	scrubbing.value = true
	hovered.value = true
	const element = video.value
	if (element && Number.isFinite(element.duration) && !element.seeking) {
		element.currentTime = at.value * element.duration
	}
}

/** Once the video can seek, or finished a seek, it follows the mouse to where it is now */
function catchUp() {
	const element = video.value
	if (scrubbing.value && element && Number.isFinite(element.duration) && Math.abs(element.currentTime - at.value * element.duration) > 0.05) {
		element.currentTime = at.value * element.duration
	}
}

/** The video has a frame now, so it can stand in for the still */
function shown() {
	ready.value = true
	catchUp()
}

/** The Scrub Proxy cannot be read: the still stays, or the parent's icon shows through */
function failed() {
	noVideo.value = true
	scrubbing.value = false
}

/** Back to the still, or to the first second where the video is the still */
function leave() {
	scrubbing.value = false
	if (video.value && noStill.value && Number.isFinite(video.value.duration)) {
		video.value.currentTime = Math.min(1, video.value.duration)
	}
}
</script>

<template>
	<span
		class="deliver-still"
		:class="`deliver-still--${fit}`"
		@mousemove="scrub"
		@mouseleave="leave">
		<img
			v-if="!noStill"
			v-show="!scrubbing || !ready"
			:src="still"
			alt=""
			loading="lazy"
			@error="stillFailed">
		<video
			v-if="scrubUrl && !noVideo && (noStill || hovered)"
			v-show="noStill || (scrubbing && ready)"
			ref="video"
			:src="scrubUrl + '#t=1'"
			preload="metadata"
			muted
			playsinline
			tabindex="-1"
			@loadedmetadata="catchUp"
			@loadeddata="shown"
			@seeked="shown"
			@error="failed" />
		<span v-if="scrubbing" class="deliver-still__at" :style="{ width: `${at * 100}%` }" />
	</span>
</template>

<style scoped>
.deliver-still {
	position: absolute;
	inset: 0;
}

.deliver-still img,
.deliver-still video {
	position: absolute;
	inset: 0;
	width: 100%;
	height: 100%;
	pointer-events: none;
}

.deliver-still--cover img,
.deliver-still--cover video {
	object-fit: cover;
}

.deliver-still--contain img,
.deliver-still--contain video {
	object-fit: contain;
}

/* How far into the video the mouse is */
.deliver-still__at {
	position: absolute;
	bottom: 0;
	inset-inline-start: 0;
	height: 3px;
	background: var(--color-primary-element);
}
</style>
