import { expect, test } from '@playwright/test'
import { connect } from 'node:net'

const instance = new URL(process.env.DELIVER_TEST_URL ?? 'http://localhost:8080')

/**
 * Sends a request on a connection that was opened `idle` ms before
 *
 * @param {number} idle - how long the connection stays silent first, in ms
 * @return {Promise<number>} how long the answer took to start, in ms
 */
function answerAfter(idle) {
	return new Promise((resolve, reject) => {
		const socket = connect(Number(instance.port || 80), instance.hostname)
		let sent = 0
		socket.on('connect', () => setTimeout(() => {
			sent = Date.now()
			socket.write(`GET /status.php HTTP/1.1\r\nHost: ${instance.host}\r\nConnection: close\r\n\r\n`)
		}, idle))
		socket.once('data', () => {
			resolve(Date.now() - sent)
			socket.destroy()
		})
		socket.on('error', reject)
	})
}

// A browser opens connections ahead of need and may send its first request on one many seconds later. Docker's port
// proxy probes such a silent connection after 15 s, which a web server that accepts a connection only once data comes
// (TCP_DEFER_ACCEPT, Apache's default on Linux) takes badly: the request then waited about 13 s, long enough for a page
// to stay at "Loading Version…" (#406)
test('a connection that stays silent for a while before its first request is answered at once (#406)', async () => {
	expect(await answerAfter(17_000)).toBeLessThan(2_000)
})
