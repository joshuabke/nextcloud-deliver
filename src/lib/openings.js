/**
 * Tells an answer about what is open from a late one, about something left since. The id alone does not tell:
 * open one, another and the first again, and the first answer still names what is open.
 *
 * @return {{end: () => void, still: () => (() => boolean)}} `end` leaves what is open, for something else or for good; `still` gives back whether that has not happened since, to ask once an answer is there
 */
export function openings() {
	let ended = 0
	return {
		end: () => {
			ended++
		},
		still: () => {
			const before = ended
			return () => before === ended
		},
	}
}
