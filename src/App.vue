<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import NcAppContent from '@nextcloud/vue/components/NcAppContent'
import NcContent from '@nextcloud/vue/components/NcContent'
import ShortcutsDialog from './components/ShortcutsDialog.vue'
import UploadsPanel from './components/UploadsPanel.vue'
import { viewOf } from './lib/hotkeys.js'

const route = useRoute()
/** The Keyboard shortcuts show what applies to the view open */
const view = computed(() => viewOf(route.path))
</script>

<template>
	<NcContent appName="deliver">
		<RouterView name="navigation" />
		<NcAppContent>
			<RouterView />
		</NcAppContent>
		<!-- Off the body, as the Review view is, which would cover the card in the corner otherwise (#265) -->
		<Teleport to="body">
			<UploadsPanel />
		</Teleport>
		<ShortcutsDialog :view="view" />
	</NcContent>
</template>
