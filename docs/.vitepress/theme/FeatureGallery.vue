<script setup lang="ts">
import { withBase } from 'vitepress'
import { computed, onMounted, onUnmounted, ref } from 'vue'

export interface FeatureItem {
	title: string
	text: string
	/** Path relative to docs/screenshots/, e.g. "review.png" or "guide/anim-guides.gif" */
	image: string
	caption: string
	link?: string
	linkText?: string
}

const props = defineProps<{
	items: FeatureItem[]
	galleryLabel?: string
	closeLabel?: string
	prevLabel?: string
	nextLabel?: string
}>()

// Bundle every screenshot and GIF under docs/screenshots/ through Vite
const assets = import.meta.glob('../../screenshots/**/*.{png,gif,webp}', {
	eager: true,
	import: 'default',
}) as Record<string, string>

function resolveImage(rel: string): string {
	const key = '../../screenshots/' + rel
	if (!(key in assets)) {
		throw new Error(`FeatureGallery: missing image docs/screenshots/${rel}`)
	}
	return assets[key]
}

const resolved = computed(() =>
	props.items.map((item) => ({
		...item,
		src: resolveImage(item.image),
		isGif: item.image.toLowerCase().endsWith('.gif'),
		href: item.link ? withBase(item.link) : undefined,
	})),
)

const activeIndex = ref<number | null>(null)
const current = computed(() => (activeIndex.value === null ? null : resolved.value[activeIndex.value]))

function open(index: number) {
	activeIndex.value = index
}

function close() {
	activeIndex.value = null
}

function step(delta: number) {
	if (activeIndex.value === null) return
	const total = resolved.value.length
	activeIndex.value = (activeIndex.value + delta + total) % total
}

function onKeydown(e: KeyboardEvent) {
	if (activeIndex.value === null) return
	if (e.key === 'Escape') close()
	else if (e.key === 'ArrowRight') step(1)
	else if (e.key === 'ArrowLeft') step(-1)
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
	<div class="fg">
		<div class="fg__bar">
			<button type="button" class="fg__open-all" @click="open(0)">
				{{ galleryLabel ?? 'View all as gallery' }} ({{ resolved.length }})
			</button>
		</div>

		<div class="fg__list">
			<article
				v-for="(item, index) in resolved"
				:key="item.title"
				class="fg__row"
				:class="{ 'fg__row--flip': index % 2 === 1 }"
			>
				<button
					type="button"
					class="fg__media"
					:aria-label="item.caption"
					@click="open(index)"
				>
					<img :src="item.src" :alt="item.caption" loading="lazy" />
					<span v-if="item.isGif" class="fg__badge">GIF</span>
				</button>

				<div class="fg__body">
					<h3 class="fg__title">{{ item.title }}</h3>
					<p class="fg__text">{{ item.text }}</p>
					<a v-if="item.href" :href="item.href" class="fg__more">
						{{ item.linkText ?? 'Learn more' }} →
					</a>
				</div>
			</article>
		</div>

		<Teleport to="body">
			<div
				v-if="current !== null && activeIndex !== null"
				class="fg-lightbox"
				role="dialog"
				aria-modal="true"
				:aria-label="current.title"
				@click.self="close"
			>
				<div class="fg-lightbox__inner">
					<div class="fg-lightbox__head">
						<span class="fg-lightbox__count">{{ activeIndex + 1 }} / {{ resolved.length }}</span>
						<span class="fg-lightbox__title">{{ current.title }}</span>
						<button type="button" class="fg-lightbox__close" :aria-label="closeLabel ?? 'Close'" @click="close">
							✕
						</button>
					</div>

					<div class="fg-lightbox__stage">
						<button type="button" class="fg-lightbox__nav fg-lightbox__nav--prev" :aria-label="prevLabel ?? 'Previous'" @click="step(-1)">
							‹
						</button>
						<img :src="current.src" :alt="current.caption" class="fg-lightbox__img" />
						<button type="button" class="fg-lightbox__nav fg-lightbox__nav--next" :aria-label="nextLabel ?? 'Next'" @click="step(1)">
							›
						</button>
					</div>

					<p class="fg-lightbox__caption">{{ current.caption }}</p>

					<div class="fg-lightbox__strip">
						<button
							v-for="(thumb, i) in resolved"
							:key="thumb.title"
							type="button"
							class="fg-lightbox__thumb"
							:class="{ 'is-active': i === activeIndex }"
							:aria-label="thumb.title"
							@click="open(i)"
						>
							<img :src="thumb.src" :alt="thumb.title" />
						</button>
					</div>
				</div>
			</div>
		</Teleport>
	</div>
</template>

<style scoped>
.fg {
	margin: 20px 0 32px;
}

.fg__bar {
	display: flex;
	justify-content: flex-end;
	margin-bottom: 12px;
}

.fg__open-all {
	padding: 5px 12px;
	border: 1px solid var(--vp-c-divider);
	border-radius: 7px;
	background: var(--vp-c-bg-soft);
	color: var(--vp-c-text-2);
	font-size: 13px;
	font-weight: 500;
	cursor: pointer;
	transition: border-color 0.15s, color 0.15s;
}

.fg__open-all:hover {
	border-color: var(--vp-c-brand-1);
	color: var(--vp-c-text-1);
}

.fg__list {
	display: flex;
	flex-direction: column;
}

.fg__row {
	display: grid;
	grid-template-columns: minmax(0, 1.2fr) minmax(0, 0.85fr);
	gap: 28px;
	align-items: center;
	padding: 24px 0;
	border-top: 1px solid var(--vp-c-divider);
}

.fg__row:first-child {
	padding-top: 12px;
	border-top: 0;
}

.fg__row--flip .fg__media {
	order: 2;
}

.fg__row--flip .fg__body {
	order: 1;
}

.fg__media {
	position: relative;
	display: block;
	width: 100%;
	padding: 0;
	border: 0;
	background: transparent;
	cursor: zoom-in;
	text-align: left;
}

.fg__media img {
	display: block;
	width: 100%;
	height: auto;
	border: 1px solid var(--vp-c-divider);
	border-radius: 10px;
	transition: transform 0.18s ease, border-color 0.18s ease;
}

.fg__media:hover img {
	border-color: var(--vp-c-brand-1);
	transform: translateY(-1px);
}

.fg__badge {
	position: absolute;
	top: 10px;
	right: 10px;
	padding: 2px 7px;
	border-radius: 5px;
	background: rgba(12, 12, 14, 0.78);
	color: #fff;
	font-size: 11px;
	font-weight: 700;
	letter-spacing: 0.06em;
}

.fg__title {
	margin: 0 0 8px !important;
	padding: 0 !important;
	border: 0 !important;
	font-size: 18px !important;
	line-height: 1.3 !important;
	font-weight: 600 !important;
	color: var(--vp-c-text-1);
}

.fg__text {
	margin: 0 0 10px !important;
	font-size: 15px;
	line-height: 1.6;
	color: var(--vp-c-text-2);
}

.fg__more {
	display: inline-block;
	font-size: 14px;
	font-weight: 500;
	color: var(--vp-c-brand-1);
	text-decoration: none;
}

.fg__more:hover {
	text-decoration: underline;
}

@media (max-width: 767px) {
	.fg__row {
		grid-template-columns: 1fr;
		gap: 14px;
		padding: 20px 0;
	}

	.fg__row--flip .fg__media,
	.fg__row--flip .fg__body {
		order: unset;
	}
}

/* Lightbox */
.fg-lightbox {
	position: fixed;
	inset: 0;
	z-index: 200;
	display: flex;
	align-items: center;
	justify-content: center;
	padding: 20px;
	background: rgba(10, 10, 12, 0.86);
	backdrop-filter: blur(4px);
}

.fg-lightbox__inner {
	display: flex;
	flex-direction: column;
	gap: 12px;
	width: min(1120px, 100%);
	max-height: 92vh;
}

.fg-lightbox__head {
	display: flex;
	align-items: center;
	gap: 14px;
	color: #ececef;
	font-size: 14px;
}

.fg-lightbox__count {
	color: #9a9aa2;
	font-variant-numeric: tabular-nums;
}

.fg-lightbox__title {
	flex: 1;
	font-weight: 600;
}

.fg-lightbox__close {
	width: 34px;
	height: 34px;
	border: 1px solid #35353c;
	border-radius: 8px;
	background: #1c1c20;
	color: #ececef;
	font-size: 16px;
	cursor: pointer;
}

.fg-lightbox__close:hover {
	border-color: #6ea8ff;
}

.fg-lightbox__stage {
	position: relative;
	display: flex;
	align-items: center;
	justify-content: center;
	min-height: 0;
}

.fg-lightbox__img {
	max-width: 100%;
	max-height: 68vh;
	border: 1px solid #2e2e35;
	border-radius: 10px;
	background: #0c0c0e;
}

.fg-lightbox__nav {
	position: absolute;
	top: 50%;
	transform: translateY(-50%);
	width: 40px;
	height: 40px;
	border: 1px solid #35353c;
	border-radius: 999px;
	background: rgba(20, 20, 24, 0.85);
	color: #ececef;
	font-size: 24px;
	line-height: 1;
	cursor: pointer;
}

.fg-lightbox__nav:hover {
	border-color: #6ea8ff;
}

.fg-lightbox__nav--prev {
	left: 12px;
}

.fg-lightbox__nav--next {
	right: 12px;
}

.fg-lightbox__caption {
	margin: 0;
	text-align: center;
	font-size: 14px;
	color: #c9c9cf;
}

.fg-lightbox__strip {
	display: flex;
	gap: 8px;
	justify-content: center;
	overflow-x: auto;
	padding: 4px 0;
}

.fg-lightbox__thumb {
	flex: none;
	width: 72px;
	height: 44px;
	padding: 0;
	border: 2px solid transparent;
	border-radius: 6px;
	overflow: hidden;
	background: #151518;
	cursor: pointer;
	opacity: 0.6;
	transition: opacity 0.15s, border-color 0.15s;
}

.fg-lightbox__thumb:hover,
.fg-lightbox__thumb.is-active {
	opacity: 1;
}

.fg-lightbox__thumb.is-active {
	border-color: #f5c518;
}

.fg-lightbox__thumb img {
	width: 100%;
	height: 100%;
	object-fit: cover;
}
</style>
