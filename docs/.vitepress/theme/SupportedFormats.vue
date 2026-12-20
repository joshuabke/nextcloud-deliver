<script setup lang="ts">
export interface FormatGroup {
	badge: string
	tone: 'direct' | 'proxy' | 'ffmpeg'
	hint: string
	items: { name: string; detail?: string }[]
}

export interface ExtraGroup {
	title: string
	items: { name: string; detail?: string }[]
}

defineProps<{
	intro: string
	tiers: FormatGroup[]
	extras: ExtraGroup[]
}>()
</script>

<template>
	<div class="sf">
		<p class="sf__intro">{{ intro }}</p>

		<div class="sf__tiers">
			<section v-for="tier in tiers" :key="tier.badge" class="sf__card" :class="'sf__card--' + tier.tone">
				<header class="sf__head">
					<span class="sf__dot" aria-hidden="true" />
					<strong class="sf__badge">{{ tier.badge }}</strong>
				</header>
				<p class="sf__hint">{{ tier.hint }}</p>
				<ul class="sf__list">
					<li v-for="item in tier.items" :key="item.name" class="sf__item">
						<span class="sf__codec">{{ item.name }}</span>
						<span v-if="item.detail" class="sf__detail">{{ item.detail }}</span>
					</li>
				</ul>
			</section>
		</div>

		<div class="sf__extras">
			<div v-for="group in extras" :key="group.title" class="sf__extra">
				<span class="sf__extra-title">{{ group.title }}</span>
				<div class="sf__chips">
					<span v-for="item in group.items" :key="item.name" class="sf__chip">
						<strong>{{ item.name }}</strong>
						<span v-if="item.detail" class="sf__chip-detail"> · {{ item.detail }}</span>
					</span>
				</div>
			</div>
		</div>
	</div>
</template>

<style scoped>
.sf {
	margin: 16px 0 28px;
}

.sf__intro {
	margin: 0 0 16px !important;
	font-size: 14.5px;
	line-height: 1.6;
	color: var(--vp-c-text-2);
}

.sf__tiers {
	display: grid;
	grid-template-columns: repeat(3, minmax(0, 1fr));
	gap: 14px;
}

.sf__card {
	display: flex;
	flex-direction: column;
	padding: 16px;
	border: 1px solid var(--vp-c-divider);
	border-radius: 10px;
	background: var(--vp-c-bg-soft);
}

.sf__head {
	display: flex;
	align-items: center;
	gap: 8px;
	margin-bottom: 4px;
}

.sf__dot {
	width: 9px;
	height: 9px;
	border-radius: 999px;
	flex: none;
}

.sf__card--direct .sf__dot {
	background: #22c55e;
}

.sf__card--proxy .sf__dot {
	background: var(--vp-c-brand-2);
}

.sf__card--ffmpeg .sf__dot {
	background: #f59e0b;
}

.sf__badge {
	font-size: 14px;
	font-weight: 600;
	color: var(--vp-c-text-1);
}

.sf__hint {
	margin: 0 0 12px !important;
	font-size: 12.5px;
	line-height: 1.45;
	color: var(--vp-c-text-3);
}

.sf__list {
	margin: 0 !important;
	padding: 0 !important;
	list-style: none !important;
	display: flex;
	flex-direction: column;
	gap: 8px;
}

.sf__item {
	margin: 0 !important;
	padding-top: 8px;
	border-top: 1px solid var(--vp-c-divider);
	display: flex;
	flex-direction: column;
	gap: 1px;
}

.sf__item:first-child {
	padding-top: 0;
	border-top: 0;
}

.sf__codec {
	font-size: 13.5px;
	font-weight: 600;
	line-height: 1.35;
	color: var(--vp-c-text-1);
}

.sf__detail {
	font-size: 12.5px;
	line-height: 1.4;
	color: var(--vp-c-text-3);
}

.sf__extras {
	margin-top: 14px;
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 14px;
}

.sf__extra {
	padding: 13px 16px;
	border: 1px solid var(--vp-c-divider);
	border-radius: 10px;
	background: var(--vp-c-bg-soft);
	display: flex;
	flex-direction: column;
	gap: 8px;
}

.sf__extra-title {
	font-size: 12px;
	font-weight: 600;
	letter-spacing: 0.06em;
	text-transform: uppercase;
	color: var(--vp-c-text-3);
}

.sf__chips {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
}

.sf__chip {
	padding: 3px 9px;
	border: 1px solid var(--vp-c-divider);
	border-radius: 6px;
	background: var(--vp-c-bg);
	font-size: 12.5px;
	color: var(--vp-c-text-2);
}

.sf__chip strong {
	font-weight: 600;
	color: var(--vp-c-text-1);
}

.sf__chip-detail {
	color: var(--vp-c-text-3);
}

@media (max-width: 767px) {
	.sf__tiers,
	.sf__extras {
		grid-template-columns: 1fr;
	}
}
</style>
