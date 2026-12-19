<script setup>
import { nextTick, ref } from 'vue'
import { tabAfterKey } from '../lib/tabs.js'

/** The chosen tab's id */
const value = defineModel({ type: String, required: true })

const props = defineProps({
	/** [{ id, label, count? }]: count, if there is one, stands small after the label */
	tabs: { type: Array, required: true },
	/** What the tabs are about, for a screen reader */
	label: { type: String, required: true },
	/** Makes each tab's id and its panel's: `${idBase}-tab-${id}`, `${idBase}-panel-${id}` */
	idBase: { type: String, required: true },
})

const buttons = ref([])

/**
 * The arrows, Home and End move between the tabs and choose the one they reach;
 * Tab leaves the row for the chosen tab's panel (WAI-ARIA tabs, automatic activation)
 *
 * @param {KeyboardEvent} event - a key on a tab
 * @param {number} index - that tab
 */
async function onKey(event, index) {
	const rtl = getComputedStyle(event.currentTarget).direction === 'rtl'
	const next = tabAfterKey(event.key, index, props.tabs.length, rtl)
	if (next === null) {
		return
	}
	// The tabs' own: in the Review view the arrows would step the video under the dialog too
	event.preventDefault()
	event.stopPropagation()
	value.value = props.tabs[next].id
	await nextTick()
	buttons.value[next]?.focus()
}
</script>

<template>
	<div class="deliver-tabs" role="tablist" :aria-label="label">
		<button
			v-for="(tab, index) in tabs"
			:id="`${idBase}-tab-${tab.id}`"
			:key="tab.id"
			ref="buttons"
			type="button"
			role="tab"
			class="deliver-tabs__tab"
			:aria-selected="tab.id === value"
			:aria-controls="`${idBase}-panel-${tab.id}`"
			:tabindex="tab.id === value ? 0 : -1"
			@click="value = tab.id"
			@keydown="onKey($event, index)">
			{{ tab.label }}
			<span v-if="tab.count != null" class="deliver-tabs__count">{{ tab.count }}</span>
		</button>
	</div>
</template>

<style scoped>
/* A row of tabs, the chosen one underlined in the primary colour; the resets keep Nextcloud's button style away */
.deliver-tabs {
	display: flex;
	border-bottom: 1px solid var(--color-border);
}

.deliver-tabs__tab {
	display: inline-flex;
	flex: 1 1 0;
	align-items: center;
	justify-content: center;
	gap: var(--default-grid-baseline);
	min-width: 0;
	min-height: var(--default-clickable-area);
	margin: 0 0 -1px;
	padding: var(--default-grid-baseline) calc(3 * var(--default-grid-baseline));
	border: none;
	border-bottom: 2px solid transparent;
	border-radius: var(--border-radius-element) var(--border-radius-element) 0 0;
	background: none;
	color: var(--color-text-maxcontrast);
	font-size: var(--default-font-size);
	font-weight: normal;
	white-space: nowrap;
	cursor: pointer;
}

/* Nextcloud's global button style tints a focused or pressed button; a tab only lights up under the pointer */
.deliver-tabs__tab:is(:focus, :active) {
	background: none;
}

.deliver-tabs__tab:hover {
	background: var(--color-background-hover);
	color: var(--color-main-text);
}

.deliver-tabs__tab:focus-visible {
	outline: 2px solid var(--color-main-text);
	outline-offset: -2px;
}

.deliver-tabs__tab[aria-selected='true'] {
	border-bottom-color: var(--color-primary-element);
	color: var(--color-main-text);
	font-weight: bold;
}

.deliver-tabs__count {
	min-width: 1.5em;
	padding: 0 6px;
	border-radius: var(--border-radius-pill);
	background: var(--color-background-dark);
	color: var(--color-text-maxcontrast);
	font-size: var(--font-size-small, 13px);
	font-weight: normal;
	line-height: 1.6;
}
</style>
