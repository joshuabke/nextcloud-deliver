<script setup>
import linkIcon from '@mdi/svg/svg/link-variant.svg?raw'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import { t } from '../lib/l10n.js'

// The Source and Excerpts of the Version shown, to open, and for a Member
// with Manage to link and unlink (ADR 0026, story 209); a phone has the same
// entries in the Review view's menu

defineProps({
	/** [{ label, icon, action }] */
	items: { type: Array, required: true },
})
</script>

<template>
	<NcActions
		class="deliver-excerpts"
		variant="tertiary"
		:forceMenu="true"
		:aria-label="t('deliver', 'Source and Excerpts')"
		:title="t('deliver', 'Source and Excerpts')">
		<template #icon>
			<NcIconSvgWrapper :svg="linkIcon" />
		</template>
		<NcActionButton
			v-for="item in items"
			:key="item.label"
			closeAfterClick
			@click="item.action">
			<template #icon>
				<NcIconSvgWrapper :svg="item.icon" />
			</template>
			{{ item.label }}
		</NcActionButton>
	</NcActions>
</template>
