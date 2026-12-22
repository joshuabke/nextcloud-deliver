/**
 * Counts what a view opens, so it can drop an answer that comes after something else was opened. The id
 * alone does not tell: open one, another and the first again, and the first answer still names what is open.
 *
 * @return {{begin: () => (() => boolean), still: () => (() => boolean)}} `begin` opens the next one and `still` asks more about the one open; both give back whether that one is still open, to ask once the answer is there
 */
export function openings() {
	let count = 0
	const still = () => {
		const mine = count
		return () => mine === count
	}
	return {
		begin: () => {
			count++
			return still()
		},
		still,
	}
}
