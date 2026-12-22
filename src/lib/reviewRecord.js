import { t } from './l10n.js'
import { isStill } from './media.js'
import { aboutWholeAsset } from './merge.js'
import { formatRange } from './timecode.js'

/**
 * The Review Record of one Version (story 197): its Comments as a page to
 * print, each with a picture of its Frame. Pure, so the view only draws it.
 */

/**
 * @param {{createdAt: number, id: number}} a - a Comment
 * @param {{createdAt: number, id: number}} b - another
 * @return {number} which was written first
 */
const byWriting = (a, b) => a.createdAt - b.createdAt || a.id - b.id

/**
 * The numbers count only the Comments everyone on the Version sees, so the
 * #4 a Member names in a Reply is the Reviewer's #4 too (#409). An Internal
 * Comment (story 196) has none: its lock and "Internal" mark it, and a
 * number of its own would be a second count to tell apart. Nor has one of
 * the Version's Source or Excerpts shown here (ADR 0026), which names where
 * it is from instead.
 *
 * @param {Array<{id: number, createdAt: number, internal?: boolean, from?: ?object}>} threads - top-level Comments
 * @return {Map<number, number>} Comment id → its place among those not internal, in the order they were written, as the list, the cards and the record number them
 */
export function numbersOf(threads) {
	return new Map(threads.filter((thread) => thread.internal !== true && !thread.from).sort(byWriting).map((thread, index) => [thread.id, index + 1]))
}

/**
 * Every Comment the Member sees goes in, resolved ones too, and Internal
 * ones (story 196), as only Members open the record: marked where shown,
 * their Replies with them in the thread.
 *
 * @param {Array<object>} comments - the Comments and Replies of a Version, as the API lists them
 * @param {?number} overwrittenAt - when the Version's file was overwritten under its Comments, or null
 * @return {Array<object>} its top-level Comments in timeline order, those about the whole Asset first (story 195), each with its number (none for an Internal one), its Replies as written and whether it was made before the overwrite, so perhaps about another picture than the one beside it (ADR 0018; the same second counts, as the Review view has it)
 */
export function recordThreads(comments, overwrittenAt = null) {
	const threads = comments.filter((comment) => comment.parentId === null)
	const numbers = numbersOf(threads)
	return threads
		.map((thread) => ({
			...thread,
			number: numbers.get(thread.id),
			beforeOverwrite: overwrittenAt !== null && thread.createdAt <= overwrittenAt,
			internal: thread.internal === true,
			replies: comments.filter((reply) => reply.parentId === thread.id).sort(byWriting),
		}))
		.sort((a, b) => Number(!aboutWholeAsset(a)) - Number(!aboutWholeAsset(b)) || (a.inFrame ?? 0) - (b.inFrame ?? 0) || byWriting(a, b))
}

/**
 * How the record writes a place: SMPTE timecode from the Version's start
 * timecode, whatever the Project shows, as an editor finds it in the
 * timeline; audio as the Review view first shows it, in milliseconds from
 * its start (ADR 0007).
 *
 * @param {object} version - the Version, as the API describes it
 * @param {{num: number, den: number}} projectFps - the Project's frame rate, at which audio is read as timecode
 * @return {object} a clock for formatAt
 */
export function recordClock(version, projectFps) {
	const audio = version.audioOnly === true
	return {
		fps: version.fps ?? { num: 25, den: 1 },
		displayFps: audio ? projectFps : undefined,
		mode: audio ? 'ms' : 'smpte',
		startFrame: version.startFrame ?? 0,
		dropFrame: version.dropFrame ?? false,
	}
}

/**
 * @param {{inFrame: ?number, outFrame: ?number}} thread - a Comment
 * @param {object} version - its Version
 * @param {object} clock - as recordClock makes it
 * @return {string|null} its Frame or Range as text, "Whole Asset" for one without a Frame (story 195); none on a Still, which has no time
 */
export function placeOf(thread, version, clock) {
	if (isStill(version)) {
		return null
	}
	return aboutWholeAsset(thread) ? t('deliver', 'Whole Asset') : formatRange(thread, clock)
}

/**
 * Where the pictures of the Comments come from: the picture itself for a
 * Still, for a video what plays, the Proxy before the original as it is
 * lighter to seek in, and where nothing plays any more the Thumbnail Strip
 * (ADR 0024). Audio has none.
 *
 * @param {object} version - the Version, as the API describes it
 * @return {{kind: 'image'|'video', url: string}|{kind: 'strip', thumbs: object}|null} the source, or null
 */
export function pictureSource(version) {
	if (isStill(version)) {
		return version.url ? { kind: 'image', url: version.url } : null
	}
	if (version.audioOnly) {
		return null
	}
	const played = version.derived?.proxy?.url ?? (version.playable === false ? null : version.url) ?? null
	if (played) {
		return { kind: 'video', url: played }
	}
	return version.derived?.thumbs?.state === 'ready' ? { kind: 'strip', thumbs: version.derived.thumbs } : null
}

/**
 * @param {object} version - the Version
 * @param {object|null} source - as pictureSource gives it for the Version
 * @return {'gone'|'unplayable'|null} why its pictures come from the Thumbnail Strip: its file is gone, or no browser plays the file and there is no Proxy; null where they do not
 */
export function stripReason(version, source) {
	if (source?.kind !== 'strip') {
		return null
	}
	return version.url ? 'unplayable' : 'gone'
}

/**
 * @param {Array<{inFrame: ?number}>} threads - the Comments
 * @return {number[]} the Frames to take a picture of, each once, in order, so a video is sought forwards only; one about the whole Asset has none
 */
export function stillFrames(threads) {
	return [...new Set(threads.filter((thread) => !aboutWholeAsset(thread)).map((thread) => thread.inFrame))].sort((a, b) => a - b)
}

/**
 * @param {number} frame - a Frame
 * @param {{num: number, den: number}} fps - the Version's frame rate
 * @param {{count: number, every: number, columns: number}} strip - the Thumbnail Strip's index
 * @return {{column: number, row: number}} where the strip has the picture nearest to it
 */
export function stripTile(frame, fps, strip) {
	const index = Math.max(0, Math.min(strip.count - 1, Math.floor(frame * fps.den / fps.num / strip.every)))
	return { column: index % strip.columns, row: Math.floor(index / strip.columns) }
}

/**
 * @param {number} width - a picture's own width
 * @param {number} height - its height
 * @param {number} most - the widest a picture is kept, in pixels: enough for print, small enough for many
 * @return {{width: number, height: number}} its size, scaled down to that width
 */
export function stillSize(width, height, most = 1280) {
	const scale = Math.min(1, most / width)
	return { width: Math.round(width * scale), height: Math.round(height * scale) }
}
