<script setup>
import { formatFileSize } from '@nextcloud/files'
import { computed, ref } from 'vue'
import NcCheckboxRadioSwitch from '@nextcloud/vue/components/NcCheckboxRadioSwitch'
import DeliverDialog from './DeliverDialog.vue'
import { n, t } from '../lib/l10n.js'

/** Asks before a Project leaves the list, and whether its files go to the trash of Files with it */
const props = defineProps({
	name: { type: String, required: true },
	/** What becomes of the Project, whatever becomes of its files */
	message: { type: String, required: true },
	/** Label of the button that goes on */
	confirm: { type: String, required: true },
	/** Its look: 'error' where it deletes something */
	variant: { type: String, default: 'error' },
	/** What stays when the files go */
	kept: { type: String, default: null },
	/** What the server would send to the trash (getProjectFiles); null offers nothing */
	files: { type: Object, default: null },
})

const emit = defineEmits(['close'])

const trashFiles = ref(false)
/** Not without a trash, where Files would delete them for good, nor with nothing to send there */
const offered = computed(() => props.files?.trash === true && props.files.count > 0)
const stay = computed(() => [
	props.kept,
	props.files.kept.length > 0 && t('deliver', 'These stay, as they cannot go to the trash: {files}', { files: props.files.kept.join(', ') }),
	props.files.unseen > 0 && n('deliver', '%n file you cannot open stays.', '%n files you cannot open stay.', props.files.unseen),
].filter(Boolean))

const buttons = [
	{ label: t('deliver', 'Cancel') },
	{ label: props.confirm, variant: props.variant, callback: () => true },
]
</script>

<template>
	<DeliverDialog
		class="deliver-confirm"
		:name="name"
		:buttons="buttons"
		@closing="emit('close', $event === true ? { trashFiles } : null)">
		<p class="dialog__text">
			{{ message }}
		</p>
		<template v-if="offered">
			<NcCheckboxRadioSwitch v-model="trashFiles" class="deliver-project-files__switch" type="switch">
				{{ n('deliver', 'Move its file to the trash ({size})', 'Move its %n files to the trash ({size})', files.count, { size: formatFileSize(files.size) }) }}
			</NcCheckboxRadioSwitch>
			<div class="deliver-project-files__hint">
				<p v-if="!trashFiles">
					{{ t('deliver', 'The files stay untouched.') }}
				</p>
				<template v-else>
					<p>{{ t('deliver', 'Only the files of its Versions; anything else in its folder stays.') }}</p>
					<p v-for="line in stay" :key="line">
						{{ line }}
					</p>
				</template>
			</div>
		</template>
		<p v-else>
			{{ t('deliver', 'The files stay untouched.') }}
		</p>
	</DeliverDialog>
</template>

<style scoped>
.deliver-project-files__switch {
	margin-block: calc(2 * var(--default-grid-baseline)) var(--default-grid-baseline);
}

.deliver-project-files__hint {
	/* As the text of a confirmation, which grows with its heading alone */
	width: 0;
	min-width: 100%;
	color: var(--color-text-maxcontrast);
	overflow-wrap: anywhere;
}
</style>
