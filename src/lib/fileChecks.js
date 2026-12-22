/**
 * Which of several ticked Assets this browser can make derived media for
 * (#168): their files are checked a few at once, and the menu says for how
 * many its action is. Free of Mediabunny and the page, so Vitest can check it.
 */

/**
 * Checks files a few at once, in the order they came. A browser sends a server only six requests at a time over
 * HTTP/1.1, and one that waits for its turn there looks like storage that does not answer: so a check waits here
 * instead, and its patience counts from its own start.
 *
 * @param {number} atOnce - how many run side by side, below six so that the page keeps connections of its own
 * @param {number} patience - milliseconds one may take
 * @return {{add: (key: string, check: (signal: AbortSignal) => Promise<object>) => Promise<?object>, first: (keys: string[]) => void, stop: () => void}}
 *   add() gives what the check found, null when it failed or was given up; first() has those of them that wait start
 *   before all others; stop() gives up all, running or waiting
 */
export function checkQueue(atOnce, patience) {
	let waiting = []
	const running = new Set()
	/** Starts the next one waiting, if there is room for it */
	async function next() {
		if (running.size === atOnce || waiting.length === 0) {
			return
		}
		const { check, done } = waiting.shift()
		const given = new AbortController()
		running.add(given)
		const timer = setTimeout(() => given.abort(), patience)
		const found = await check(given.signal).catch(() => null)
		clearTimeout(timer)
		running.delete(given)
		done(found)
		next()
	}
	return {
		add: (key, check) => new Promise((resolve) => {
			waiting.push({ key, check, done: resolve })
			next()
		}),
		first: (keys) => {
			const wanted = new Set(keys)
			waiting = [...waiting.filter(({ key }) => wanted.has(key)), ...waiting.filter(({ key }) => !wanted.has(key))]
		},
		stop: () => {
			waiting.forEach(({ done }) => done(null))
			waiting = []
			running.forEach((given) => given.abort())
		},
	}
}

/**
 * What the menu of several Assets says about making what they lack: that they are being checked until all are, but not
 * for longer than the menu waits once there is something to make; then for how many the action is and why not for more
 *
 * @param {Array<?{offered: ?string, unread: boolean}>} checks - what each came to, null while it waits or runs
 * @param {boolean} waited - whether the menu has waited long enough
 * @return {?{says: string, makes: number, checked: number, left: number, unread: number}} says is 'checking', 'make' or
 *   'unread' (nothing to make, and some could not be read); left are those not checked yet; null for no entry
 */
export function tally(checks, waited) {
	const count = (which) => checks.filter(which).length
	const left = count((check) => check === null)
	const makes = count((check) => check?.offered === 'make')
	const unread = count((check) => check?.unread)
	const says = left > 0 && !(waited && makes > 0)
		? 'checking'
		: makes > 0 ? 'make' : unread > 0 ? 'unread' : null
	return says && { says, makes, checked: checks.length - left, left, unread }
}
