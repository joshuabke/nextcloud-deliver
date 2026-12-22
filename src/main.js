import { generateUrl } from '@nextcloud/router'
import { createPinia } from 'pinia'
import { createApp } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import CompareView from './views/CompareView.vue'
import ProjectListView from './views/ProjectListView.vue'
import ProjectNavigation from './views/ProjectNavigation.vue'
import ProjectView from './views/ProjectView.vue'
import ReviewRecordView from './views/ReviewRecordView.vue'
import ReviewView from './views/ReviewView.vue'

import '@nextcloud/dialogs/style.css'

// The app's own address as the page was opened: with index.php or without, whichever generateUrl would write. Links
// from cron, in Nextcloud's notification mails say, hold index.php also where the web server leaves it out
const base = window.location.pathname.match(/^.*?\/apps\/deliver(?=\/|$)/)?.[0] ?? generateUrl('/apps/deliver')

const router = createRouter({
	history: createWebHistory(base),
	routes: [
		{ path: '/', component: ProjectListView },
		{
			path: '/projects/:id',
			// Only the Project view has an app navigation: its folders and Review Links
			components: { default: ProjectView, navigation: ProjectNavigation },
			props: { default: (route) => ({ id: Number(route.params.id) }), navigation: (route) => ({ id: Number(route.params.id) }) },
		},
		{ path: '/compare/:a/:b', component: CompareView, props: (route) => ({ a: Number(route.params.a), b: Number(route.params.b) }) },
		{ path: '/versions/:id', component: ReviewView, props: (route) => ({ id: Number(route.params.id) }) },
		{ path: '/versions/:id/record', component: ReviewRecordView, props: (route) => ({ id: Number(route.params.id) }) },
	],
})

createApp(App)
	.use(createPinia())
	.use(router)
	.mount('#deliver')
