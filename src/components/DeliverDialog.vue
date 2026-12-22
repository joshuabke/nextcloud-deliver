<script setup>
import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import NcDialog from '@nextcloud/vue/components/NcDialog'
import BottomSheet from './BottomSheet.vue'
import { closesDialog } from '../lib/hotkeys.js'

defineOptions({ inheritAttrs: false })

const props = defineProps({
	name: { type: String, required: true },
	noClose: { type: Boolean, default: false },
	/** On a phone a sheet from below, with the name on top and the actions at its foot (#343) */
	sheet: { type: Boolean, default: false },
})

const emit = defineEmits(['closing'])

const isMobile = useIsMobile()

/**
 * NcModal's Escape hotkey ignores inputs, textareas and selects (#306).
 * Children that handle Escape themselves (NcSelect, ContactField, UploadRename)
 * stop propagation before the event reaches the dialog.
 *
 * @param {KeyboardEvent} event - a keydown bubbling to the modal mask
 */
function onKeydown(event) {
	if (!props.noClose && closesDialog(event)) {
		event.preventDefault()
		event.stopPropagation()
		// Leave the field first, so a field that saves on blur saves in every browser, as with the close button
		event.target.blur()
		emit('closing')
	}
}

/**
 * NcModal's focus trap hands the focus back in a timer, which a busy page runs only after keys pressed since: a field
 * entered meanwhile, by / say, keeps it
 *
 * @return {boolean} whether the focus goes back to where it was before the dialog
 */
function returnsFocus() {
	const focused = document.activeElement
	return !focused || focused === document.body || focused.closest('[aria-modal="true"]') !== null
}

/** The sheet's gesture or Escape: a field that saves on blur saves first, as in the dialog */
function sheetClose() {
	document.activeElement?.blur()
	emit('closing')
}
</script>

<template>
	<BottomSheet v-if="sheet && isMobile" :label="name" @close="sheetClose">
		<template #header>
			{{ name }}
		</template>
		<slot />
		<template v-if="$slots.actions" #footer>
			<slot name="actions" />
		</template>
	</BottomSheet>
	<NcDialog
		v-else
		v-bind="$attrs"
		:name="name"
		:noClose="noClose"
		:setReturnFocus="returnsFocus"
		@closing="emit('closing', $event)"
		@keydown="onKeydown">
		<template v-for="slot in Object.keys($slots)" :key="slot" #[slot]="slotProps">
			<slot :name="slot" v-bind="slotProps ?? {}" />
		</template>
	</NcDialog>
</template>
