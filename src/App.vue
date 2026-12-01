<script setup>
import NcAppContent from '@nextcloud/vue/components/NcAppContent'
import NcContent from '@nextcloud/vue/components/NcContent'
import UploadsPanel from './components/UploadsPanel.vue'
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
	</NcContent>
</template>
