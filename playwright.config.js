import { defineConfig } from '@playwright/test'

/**
 * Browser tests run against the dev container (see docs/development.md). They need no
 * local Chrome: they attach to a headless one over CDP, which dev/e2e.sh starts.
 */
export default defineConfig({
	testDir: './tests/e2e',
	globalSetup: './tests/e2e/fixtures.js',
	// The tests of one instance run one at a time: a describe block of review.spec.js sets the instance up for its own
	// tests (the ffmpeg path, say), and in parallel mode two workers would take two blocks at once
	workers: 1,
	timeout: 60000,
	expect: { timeout: 10000 },
	reporter: process.env.CI ? [['github'], ['list']] : 'list',
})
