import { spawnDialog } from '@nextcloud/vue/functions/dialog'
import ConfirmDialog from './components/ConfirmDialog.vue'
import ProjectFilesDialog from './components/ProjectFilesDialog.vue'
import { getProjectFiles } from './api.js'
import { t } from './lib/l10n.js'

/**
 * Asks before something is deleted.
 *
 * @param {string} title - dialog title
 * @param {string} text - what gets deleted
 * @param {string} confirm - label of the destructive button
 * @return {Promise<boolean>} whether the person confirmed
 */
export function confirmRemoval(title, text, confirm) {
	return spawnDialog(ConfirmDialog, { name: title, message: text, confirm })
}

/**
 * Asks whether a file picked on this computer is a Version's original, where it is as large but dated otherwise.
 *
 * @return {Promise<boolean>} whether the person says it is
 */
export function confirmOtherDate() {
	return spawnDialog(ConfirmDialog, {
		name: t('deliver', 'Is this the same file?'),
		message: t('deliver', 'It is as large as the original of this Version, but its date differs. That is usual for files uploaded with an older Deliver. Made from another file, the derived media would not match the original.'),
		confirm: t('deliver', 'Use this file'),
		variant: 'primary',
	})
}

/** Whether a question about a Project's files is being asked: a second click meanwhile asks no other */
let asking = false

/**
 * @param {number} id - the Project
 * @param {object} question - the dialog's name, message and button
 * @return {Promise<?{trashFiles: boolean}>} whether its files go too; null when the person cancelled
 */
async function askWithFiles(id, question) {
	if (asking) {
		return null
	}
	asking = true
	try {
		// The question does not depend on what it offers on top
		return await spawnDialog(ProjectFilesDialog, { ...question, files: await getProjectFiles(id).catch(() => null) })
	} finally {
		asking = false
	}
}

/**
 * Asks before a Project is deleted, which goes to Deleted Projects first (story 9, ADR 0015), and whether its files go to the trash.
 *
 * @param {{id: number, name: string}} project - the Project
 * @return {Promise<?{trashFiles: boolean}>} whether its files go too; null when the person cancelled
 */
export function confirmProjectRemoval(project) {
	return askWithFiles(project.id, {
		name: t('deliver', 'Delete Project?'),
		message: t('deliver', '"{project}" goes to Deleted Projects at the end of the Project list, where it can be restored until it is deleted for good.', { project: project.name }),
		confirm: t('deliver', 'Delete Project'),
	})
}

/**
 * Asks before a Project is archived (ADR 0024), and whether its files go to the trash.
 *
 * @param {{id: number, name: string}} project - the Project
 * @return {Promise<?{trashFiles: boolean}>} whether its files go too; null when the person cancelled
 */
export function confirmArchive(project) {
	return askWithFiles(project.id, {
		name: t('deliver', 'Archive Project?'),
		message: t('deliver', '"{project}" moves to the archived Projects under the Project list, to look at and to unarchive at any time. Its Review Links are closed meanwhile.', { project: project.name }),
		confirm: t('deliver', 'Archive Project'),
		variant: 'primary',
		kept: t('deliver', 'Comments, Approvals, preview pictures and Waveforms stay.'),
	})
}

/**
 * Asks before a Project is taken out of the archive: its Review Links stay paused (ADR 0024).
 *
 * @param {object} project - the Project, with its name
 * @return {Promise<boolean>} whether the person confirmed
 */
export function confirmUnarchive(project) {
	return spawnDialog(ConfirmDialog, {
		name: t('deliver', 'Unarchive Project?'),
		message: t('deliver', '"{project}" can be changed again and gets its Proxies back. Its Review Links stay paused until someone with Share switches them on.', { project: project.name }),
		confirm: t('deliver', 'Unarchive'),
		variant: 'primary',
	})
}

/**
 * Asks before a Deleted Project goes for good (story 150).
 *
 * @param {string} name - the Project's name
 * @return {Promise<boolean>} whether the person confirmed
 */
export function confirmDeleteForGood(name) {
	return confirmRemoval(
		t('deliver', 'Delete "{project}" for good?', { project: name }),
		t('deliver', 'Its Assets, Comments, Approvals, Review Links and Reviewers are deleted and cannot be restored. The files stay untouched.'),
		t('deliver', 'Delete for good'),
	)
}

/**
 * Asks before a Deleted Asset goes for good (story 202).
 *
 * @param {string} name - the Asset's name
 * @return {Promise<boolean>} whether the person confirmed
 */
export function confirmDeleteAssetForGood(name) {
	return confirmRemoval(
		t('deliver', 'Delete "{asset}" for good?', { asset: name }),
		t('deliver', 'Its Versions, Comments, Drawings and Approvals are deleted and cannot be restored. Its files stay where they are, in the trash of Files too.'),
		t('deliver', 'Delete for good'),
	)
}

/**
 * Offers a Deleted Project back when its folder or one of its files is wanted in review again (story 149).
 *
 * @param {string} name - the Deleted Project's name
 * @return {Promise<?string>} 'restore', 'afresh' to delete it for good first, or null when the person cancelled
 */
export async function offerDeletedProject(name) {
	const answer = await spawnDialog(ConfirmDialog, {
		name: t('deliver', 'This belongs to a deleted Project'),
		message: t('deliver', '"{project}" is under Deleted Projects. Restore it with everything it had, or delete it for good and start afresh. The files stay untouched.', { project: name }),
		confirm: t('deliver', 'Delete for good and start afresh'),
		other: t('deliver', 'Restore'),
	})
	if (answer === true) {
		return 'afresh'
	}
	return answer === 'other' ? 'restore' : null
}

/**
 * Asks before a Review Link is deleted.
 *
 * @return {Promise<boolean>} whether the person confirmed
 */
export function confirmLinkDeletion() {
	return confirmRemoval(
		t('deliver', 'Delete this link?'),
		t('deliver', 'It stops working for everyone who has it, Personal Links through it too. Comments stay.'),
		t('deliver', 'Delete link'),
	)
}

/**
 * Asks before a Reviewer is removed.
 *
 * @param {string} name - the Reviewer's name
 * @return {Promise<boolean>} whether the person confirmed
 */
export function confirmReviewerRemoval(name) {
	return confirmRemoval(
		t('deliver', 'Remove {name}?', { name }),
		t('deliver', 'Their Personal Links stop working and they leave the list. Their Comments stay theirs.'),
		t('deliver', 'Remove Reviewer'),
	)
}

/**
 * Asks before a Reviewer is taken off one link.
 *
 * @param {string} name - the Reviewer's name
 * @return {Promise<boolean>} whether the person confirmed
 */
export function confirmTakeOff(name) {
	return confirmRemoval(
		t('deliver', 'Take {name} off this link?', { name }),
		t('deliver', 'Their Personal Link through it stops working. They stay on their other links, and their Comments stay theirs.'),
		t('deliver', 'Take off'),
	)
}
