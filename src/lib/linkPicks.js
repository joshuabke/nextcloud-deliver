import { shallowRef } from 'vue'

/**
 * What this page picked for a Review Link and saved, by link id, until a list
 * of links read after the save has come: until then every link the page has is
 * older, also one opened again after its dialog was closed on a running save.
 */
const newer = new Map()

/**
 * The Assets picked for a link: shown at once and what the next pick starts
 * from, while they are saved. Whoever opens the link again gets the same.
 *
 * @param {{id: number, projectId: number, assetIds: ?number[]}} link - a Review Link, as the page has it
 * @return {{picked: import('vue').ShallowRef<number[]|null>, error: import('vue').ShallowRef<unknown>, pick: (assetIds: number[]|null, save: (assetIds: number[]|null) => Promise<number[]|null>) => Promise<void>|undefined, follow: (assetIds: number[]|null) => void}} picked: null for the whole Project; error: why the last save failed, null once one went through; pick: saves one selection at a time, what is picked while one runs going out after it as it stands by then, so that no answer overtakes another, and answers the call that started it once all of it is done; follow: takes over what the page read, unless this is newer
 */
export function linkPicks(link) {
	if (newer.has(link.id)) {
		return newer.get(link.id)
	}
	const picked = shallowRef(link.assetIds)
	const error = shallowRef(null)
	let saved = link.assetIds

	/**
	 * @param {(assetIds: number[]|null) => Promise<number[]|null>} save - sends a selection, answered with what the link shows then
	 */
	async function saveAll(save) {
		let sent
		do {
			sent = picked.value
			error.value = null
			try {
				saved = await save(sent)
			} catch (e) {
				error.value = e
			}
		} while (picked.value !== sent)
		picked.value = saved
	}

	const picks = {
		projectId: link.projectId,
		picked,
		error,
		/** The running saves, null for none */
		saving: null,
		/** How often saving started */
		runs: 0,
		pick(assetIds, save) {
			picked.value = assetIds
			if (picks.saving) {
				return undefined
			}
			newer.set(link.id, picks)
			picks.runs++
			picks.saving = saveAll(save).then(() => {
				picks.saving = null
			})
			return picks.saving
		},
		follow(assetIds) {
			if (newer.get(link.id) !== picks) {
				picked.value = saved = assetIds
			}
		},
	}
	return picks
}

/**
 * Reads a Project's Review Links once what is picked for them is saved, so
 * that the list is never older than the page's own changes.
 *
 * @template T
 * @param {number} projectId - the Project, 0 for No Project
 * @param {() => Promise<T>} read - reads the list
 * @return {Promise<T>} the list
 */
export async function afterPicks(projectId, read) {
	const known = () => [...newer].filter(([, picks]) => picks.projectId === projectId)
	await Promise.all(known().map(([, picks]) => picks.saving))
	const settled = known().filter(([, picks]) => !picks.saving).map(([id, picks]) => [id, picks, picks.runs])
	const list = await read()
	for (const [id, picks, runs] of settled) {
		if (picks.runs === runs) {
			newer.delete(id)
		}
	}
	return list
}
