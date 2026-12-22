<script setup>
import { computed, onBeforeUnmount, onMounted } from 'vue'
import DeliverDialog from './DeliverDialog.vue'
import { leaveFullscreen } from '../composables/fullscreen.js'
import { shortcutsOpen } from '../composables/hotkeys.js'
import { isMac, keyCaps, shortcutGroups, togglesHelp } from '../lib/hotkeys.js'
import { t } from '../lib/l10n.js'

const props = defineProps({
	/** Which view is open, as viewOf names it: only its shortcuts show */
	view: { type: String, required: true },
})

const mac = isMac(globalThis.navigator?.userAgentData?.platform ?? globalThis.navigator?.platform ?? '')
const groups = computed(() => shortcutGroups(props.view))

/**
 * ? opens the dialog, and closes it again from inside; behind another dialog or a menu it opens nothing. Fullscreen ends, as it would cover the dialog
 *
 * @param {KeyboardEvent} event - a key anywhere on the page
 */
async function onKey(event) {
	if (togglesHelp(event, shortcutsOpen.value)) {
		event.preventDefault()
		await leaveFullscreen()
		shortcutsOpen.value = !shortcutsOpen.value
	}
}

onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => {
	window.removeEventListener('keydown', onKey)
	shortcutsOpen.value = false
})
</script>

<template>
	<DeliverDialog
		v-if="shortcutsOpen"
		:name="t('deliver', 'Keyboard shortcuts')"
		size="normal"
		@closing="shortcutsOpen = false">
		<div class="deliver-shortcuts">
			<section v-for="group in groups" :key="group.id" class="deliver-shortcuts__group">
				<h3>{{ group.title }}</h3>
				<dl>
					<div v-for="item in group.items" :key="item.label" class="deliver-shortcuts__row">
						<dt>
							<template v-for="(combo, index) in item.keys" :key="combo">
								<span v-if="index > 0" class="deliver-shortcuts__or">/</span>
								<span class="deliver-shortcuts__combo">
									<kbd v-for="cap in keyCaps(combo, mac)" :key="cap">{{ cap }}</kbd>
								</span>
							</template>
						</dt>
						<dd>{{ item.label }}</dd>
					</div>
				</dl>
			</section>
		</div>
	</DeliverDialog>
</template>

<style scoped>
.deliver-shortcuts {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
	gap: 8px 32px;
	padding-bottom: 12px;
}

.deliver-shortcuts__group h3 {
	margin: 12px 0 4px;
	font-size: 1em;
	font-weight: bold;
}

.deliver-shortcuts dl {
	margin: 0;
}

.deliver-shortcuts__row {
	display: grid;
	grid-template-columns: minmax(0, 11em) minmax(0, 1fr);
	align-items: baseline;
	gap: 12px;
	padding: 4px 0;
	border-bottom: 1px solid var(--color-border);
}

.deliver-shortcuts__row dt {
	display: flex;
	flex-wrap: wrap;
	align-items: baseline;
	gap: 4px;
}

.deliver-shortcuts__row dd {
	margin: 0;
	color: var(--color-main-text);
}

.deliver-shortcuts__combo {
	display: inline-flex;
	gap: 2px;
	white-space: nowrap;
}

.deliver-shortcuts__or {
	color: var(--color-text-maxcontrast);
}

.deliver-shortcuts kbd {
	display: inline-block;
	min-width: 1.6em;
	padding: 1px 6px;
	border: 1px solid var(--color-border-dark);
	border-bottom-width: 2px;
	border-radius: var(--border-radius);
	background: var(--color-background-hover);
	font-family: inherit;
	font-size: 0.9em;
	text-align: center;
}
</style>
