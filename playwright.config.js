import { defineConfig } from '@playwright/test'

/**
 * Browser tests run against the dev container (see docs/development.md). They need no
 * local Chrome: they attach to a headless one over CDP, which dev/e2e.sh starts.
 */
export default defineConfig({
	testDir: './tests/e2e',
	globalSetup: './tests/e2e/fixtures.js',
	timeout: 60000,
	expect: { timeout: 10000 },
	reporter: process.env.CI ? [['github'], ['list']] : 'list',
})
