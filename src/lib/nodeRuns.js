/**
 * Requests for whatever a list is about now, such as the file or folder the
 * Files sidebar is open for: once it moves on, an answer or error that comes
 * for what it showed before changes nothing, also when it comes back to it.
 *
 * @param {{busy: (on: boolean) => void, error: (message: ?string) => void, message: (error: unknown) => string}} show - how the list shows that it waits and what went wrong
 * @return {{moveOn: () => void, run: (action: (current: () => boolean) => Promise<unknown>) => Promise<void>}} moveOn: the list is about something else now; run: an action, told whether the list is still about the same, which it asks before it changes the list
 */
export function nodeRuns(show) {
	let now = 0

	return {
		moveOn() {
			now++
			show.busy(false)
			show.error(null)
		},
		async run(action) {
			const mine = now
			const current = () => mine === now
			show.busy(true)
			show.error(null)
			try {
				await action(current)
			} catch (e) {
				if (current()) {
					show.error(show.message(e))
				}
			} finally {
				if (current()) {
					show.busy(false)
				}
			}
		},
	}
}
