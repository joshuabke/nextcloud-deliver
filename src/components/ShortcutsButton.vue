<script setup>
import keyboardIcon from '@mdi/svg/svg/keyboard-outline.svg?raw'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import { shortcutsOpen } from '../composables/hotkeys.js'
import { t } from '../lib/l10n.js'
</script>

<template>
	<!-- The Keyboard shortcuts, as ? opens them; a phone has no keyboard to need them -->
	<NcButton
		variant="tertiary"
		class="deliver-shortcuts-button"
		:aria-label="t('deliver', 'Keyboard shortcuts (?)')"
		:title="t('deliver', 'Keyboard shortcuts (?)')"
		@click="shortcutsOpen = true">
		<template #icon>
			<NcIconSvgWrapper :svg="keyboardIcon" />
		</template>
	</NcButton>
</template>
