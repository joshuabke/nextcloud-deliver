import { getCurrentUser } from '@nextcloud/auth'
import axios from '@nextcloud/axios'
import { loadState } from '@nextcloud/initial-state'
import { getLanguage } from '@nextcloud/l10n'
import { generateOcsUrl, generateRemoteUrl, generateUrl } from '@nextcloud/router'
import { t } from './lib/l10n.js'
import { baseLanguage } from './lib/language.js'
import { afterPicks } from './lib/linkPicks.js'
import { fileIdAt } from './lib/upload.js'
import { wavLoudness } from './lib/wav.js'
import { decodeWaveform, toBase64 } from './lib/waveform.js'

/** Set on the public review page; Members leave it null and use the OCS API */
let publicBase = null

/**
 * Sends every following call through a Review Link instead of the OCS API.
 *
 * @param {string} token - the link's token
 */
export function usePublicApi(token) {
	publicBase = generateUrl('/apps/deliver/s/{token}/api', { token })
}

const url = (path) => publicBase === null ? generateOcsUrl('apps/deliver/api/v1' + path) : publicBase + path
const data = (response) => response.data?.ocs?.data ?? response.data

/**
 * The server's largest chunk (files.chunked_upload.max_size), at least the
 * 5 MiB an S3 multipart upload needs, at most 10000 chunks per file; 0 when
 * the admin switched chunking off.
 *
 * @param {number} size - the file's size
 * @return {number} the chunk size for it
 */
export function chunkSizeFor(size) {
	const max = loadState('core', 'capabilities', {})?.files?.chunked_upload?.max_size ?? 10 * 1024 * 1024
	return max > 0 ? Math.max(max, 5 * 1024 * 1024, Math.ceil(size / 10000)) : 0
}

export const listProjects = () => axios.get(url('/projects')).then(data)
export const searchAll = (q) => axios.get(url('/search'), { params: { q } }).then(data)
export const getProject = (id) => axios.get(url(`/projects/${id}`)).then(data)
export const getProjectForFolder = (folderId) => axios.get(url(`/folders/${folderId}/project`)).then(data)
// Whether the browser makes the Proxies of what the Files app uploads into a folder, and to which settings (ADR 0019)
export const getIntake = (folderId) => axios.get(url(`/folders/${folderId}/intake`)).then(data)
export const createProject = (folderId, autoIntake = true) => axios.post(url('/projects'), { folderId, autoIntake }).then(data)
// A Project by name, which collects files from anywhere (ADR 0009)
export const createNamedProject = (name) => axios.post(url('/projects'), { name }).then(data)
export const updateProject = (id, settings) => axios.put(url(`/projects/${id}`), settings).then(data)
// ffmpeg makes the Project's Outdated Proxies anew, or stops (ADR 0020); without ffmpeg this browser does (store/uploads.js)
export const remakeOutdated = (id) => axios.post(url(`/projects/${id}/outdated-proxies`)).then(data)
export const stopRemaking = (id) => axios.delete(url(`/projects/${id}/outdated-proxies`)).then(data)
/**
 * @param {number} id - the Project
 * @return {Promise<{trash: boolean, count: number, size: number, kept: string[], unseen: number}>} what sending its files to the trash would take
 */
/**
 * @param {number} id - the Project
 * @param {File} file - a PNG, JPEG or WebP picture
 * @return {Promise<object>} the Project, with the logo of its Review Links (story 199)
 */
export function uploadProjectLogo(id, file) {
	const form = new FormData()
	form.append('file', file)
	return axios.post(url(`/projects/${id}/logo`), form).then(data)
}
export const removeProjectLogo = (id) => axios.delete(url(`/projects/${id}/logo`)).then(data)
export const getProjectFiles = (id) => axios.get(url(`/projects/${id}/files`)).then(data)
/**
 * @param {number} id - the Project
 * @param {{trashFiles: boolean}} options - whether its files go to the trash of Files too
 * @return {Promise<{kept: string[]}>} the files that were to go and did not
 */
export const removeProject = (id, options) => axios.delete(url(`/projects/${id}`), { params: options }).then(data)
/**
 * @param {number} id - the Project to archive (ADR 0024)
 * @param {{trashFiles: boolean}} options - whether its files go to the trash of Files too
 * @return {Promise<{kept: string[]}>} the files that were to go and did not
 */
export const archiveProject = (id, options) => axios.post(url(`/projects/${id}/archive`), options).then(data)
export const unarchiveProject = (id) => axios.delete(url(`/projects/${id}/archive`)).then(data)
export const listDeletedProjects = () => axios.get(url('/deleted-projects')).then(data)
export const restoreProject = (id) => axios.post(url(`/deleted-projects/${id}/restore`))
export const deleteProjectForGood = (id) => axios.delete(url(`/deleted-projects/${id}`))
/**
 * The Deleted Assets of a Project (story 202)
 *
 * @param {number} projectId - the Project's id, 0 for No Project
 */
export const listDeletedAssets = (projectId) => axios.get(url(`/projects/${projectId}/deleted-assets`)).then(data)
export const restoreAsset = (id) => axios.post(url(`/deleted-assets/${id}/restore`))
export const deleteAssetForGood = (id) => axios.delete(url(`/deleted-assets/${id}`))
// Who can be @mentioned on a Version: whoever can open its file
export const listMembers = (versionId) => axios.get(url(`/versions/${versionId}/members`)).then(data)
export const updateReviewerAsMember = (id, fields) => axios.put(url(`/reviewers/${id}`), fields).then(data)
// Puts a Reviewer on another link of the Project with a Personal Link of its own, or takes them off one (story 55, ADR 0014)
export const putReviewerOn = (id, token) => axios.post(url(`/reviewers/${id}/links`), { token }).then(data)
export const takeReviewerOff = (id, token) => axios.delete(url(`/reviewers/${id}/links/${token}`)).then(data)
// A Reviewer's own rights on one link they are on, null each to leave it to the link (ADR 0014)
export const setReviewerRights = (id, token, rights) => axios.put(url(`/reviewers/${id}/rights`), { token, rights }).then(data)
export const renewReviewerKey = (id) => axios.post(url(`/reviewers/${id}/key`)).then(data)
export const removeReviewer = (id) => axios.delete(url(`/reviewers/${id}`)).then(data)
// Whether the Reviewer went into the Member's Contacts or was there already (#66)
export const saveReviewerContact = (id) => axios.post(url(`/reviewers/${id}/contact`)).then(data)
// One person on a Review Link of their own: {name, email, sendMail, message, assetIds} and the link's rights (story 145)
export const inviteToProject = (projectId, fields) => axios.post(url(`/projects/${projectId}/invitations`), fields).then(data)
export const searchContacts = (search) => axios.get(url('/contacts'), { params: { search } }).then(data)
export const getSettings = () => axios.get(url('/settings')).then(data)
export const updateSettings = (settings) => axios.put(url('/settings'), settings).then(data)
export const setBrowserPassMail = (enabled) => axios.put(url('/settings/browser-pass-mail'), { enabled }).then(data)
export const listProjectMembers = (id) => axios.get(url(`/projects/${id}/members`)).then(data)
export const setProjectMember = (id, member) => axios.put(url(`/projects/${id}/members`), member).then(data)
export const resetProjectMember = (id, type, principal) => axios.delete(url(`/projects/${id}/members`), { params: { type, principal } }).then(data)
export const muteProject = (id, muted) => axios.put(url(`/projects/${id}/mute`), { muted }).then(data)

export const getVersion = (id) => axios.get(url(`/versions/${id}`)).then(data)
export const updateVersion = (id, fields) => axios.put(url(`/versions/${id}`), fields).then(data)
export const stackVersion = (id, assetId, number = null) => axios.post(url(`/versions/${id}/stack`), { assetId, number }).then(data)
export const unstackVersion = (id) => axios.post(url(`/versions/${id}/unstack`)).then(data)
// Makes a Version an Excerpt of another Asset's Version, or no longer (ADR 0026); both answer as getVersion
export const setSource = (id, versionId) => axios.put(url(`/versions/${id}/source`), { versionId }).then(data)
export const removeSource = (id) => axios.delete(url(`/versions/${id}/source`)).then(data)
export const regenerateVersion = (id) => axios.post(url(`/versions/${id}/regenerate`)).then(data)

export const getAssetForFile = (fileId) => axios.get(url(`/files/${fileId}/asset`)).then(data)
/**
 * @param {number} fileId - a media file
 * @param {?number} projectId - its Project, 0 for No Project; without one it joins the Folder Project above it, else No Project
 * @param {?number} assetId - the Asset it becomes the next Version of, instead of an Asset of its own
 * @return {Promise<object>} the Asset as the Files sidebar shows it
 */
export const enableFile = (fileId, projectId = null, assetId = null) => axios.post(url('/assets'), { fileId, projectId, assetId }).then(data)
// Puts an Asset into a Project, or into No Project for 0; no file moves
export const assignAsset = (id, projectId) => axios.put(url(`/assets/${id}/project`), { projectId }).then(data)
export const updateAsset = (id, fields) => axios.put(url(`/assets/${id}`), fields).then(data)
export const disableAsset = (id) => axios.delete(url(`/assets/${id}`))
/**
 * The Asset's files go to the trash of Files, the Asset with its review data at once (story 141)
 *
 * @param {number} id - the Asset
 * @return {Promise<object>} the server's answer
 */
export const deleteAsset = (id) => axios.delete(url(`/assets/${id}/files`))

// With `across` also the Comments of its Source and Excerpts where they overlap, for a Member (ADR 0026); a Review Link has its own alone
export const listComments = (versionId, across = false) => axios.get(url(`/versions/${versionId}/comments`), { params: across ? { across: 1 } : {} }).then(data)
export const commentChanges = (versionId, since, across = false) => axios.get(url(`/versions/${versionId}/changes`), { params: { since, ...(across ? { across: 1 } : {}) } }).then(data)
export const createComment = (versionId, fields) => axios.post(url(`/versions/${versionId}/comments`), fields).then(data)
export const updateComment = (id, body) => axios.put(url(`/comments/${id}`), { body }).then(data)
export const deleteComment = (id) => axios.delete(url(`/comments/${id}`))
export const reactComment = (id, emoji, on, versionId) => axios.put(url(`/comments/${id}/reactions`), { emoji, on, versionId }).then(data)
/**
 * @param {number} id - the Comment
 * @param {File} file - the file to attach
 * @return {Promise<object>} the Comment with its attachments
 */
export function attachFile(id, file) {
	const form = new FormData()
	form.append('file', file)
	return axios.post(url(`/comments/${id}/attachments`), form).then(data)
}

/**
 * @param {number} id - an attachment
 * @return {string} where the browser gets it, through the Review Link on the public page
 */
export function attachmentUrl(id) {
	return publicBase === null
		? generateUrl('/apps/deliver/attachments/{id}', { id })
		: publicBase.replace(/\/api$/, '') + `/attachments/${id}`
}

// On the Asset of the Version it is shown on (ADR 0026)
export const resolveComment = (id, resolved, versionId) => axios.put(url(`/comments/${id}/resolved`), { resolved, versionId }).then(data)
export const decideVersion = (versionId, status) => axios.put(url(`/versions/${versionId}/approval`), { status }).then(data)
/**
 * Hands in a Waveform this browser decoded (ADR 0021)
 *
 * @param {number} versionId - the Version
 * @param {{rate: number, peaks: Uint8Array, loudness?: ?object}} waveform - its peaks a second, the peaks and, where measured, its loudness (A5)
 * @param {number} durationFrames - its length in Frames of the Version, milliseconds before the probe ran
 * @param {?string} etag - the ETag of the uploaded content it was decoded from, where the uploading browser knows it: refused once the file changed
 * @return {Promise<object>} the server's answer
 */
export const giveWaveform = (versionId, { rate, peaks, loudness }, durationFrames, etag = null) => axios.post(url(`/versions/${versionId}/waveform`), { peaks: toBase64(peaks), rate, durationFrames, ...(loudness ? { loudness } : {}), ...(etag ? { etag } : {}) }).then(data)
/**
 * Hands in the Thumbnail Strip the browser made with a Proxy (ADR 0019)
 *
 * @param {number} versionId - the Version
 * @param {Blob} image - the WebP or JPEG grid
 * @param {number} every - seconds between two pictures
 * @param {number} count - how many pictures
 */
export async function giveThumbs(versionId, image, every, count) {
	const base64 = await new Promise((resolve, reject) => {
		const reader = new FileReader()
		reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1))
		reader.onerror = () => reject(reader.error)
		reader.readAsDataURL(image)
	})
	return axios.post(url(`/versions/${versionId}/thumbs`), { image: base64, every, count }).then(data)
}
/** @return {string} WebDAV URL of the user's upload folders */
export const uploadsUrl = () => generateRemoteUrl('dav') + '/uploads/' + encodeURIComponent(getCurrentUser()?.uid ?? '')

let decoding = Promise.resolve()
/**
 * Decodes a file's Waveform after the ones before it, one at a time, so a
 * batch of long mixes is not in memory at once.
 *
 * @param {Blob} file - an audio file
 * @param {(percent: number) => void} onProgress - how far it is
 * @return {Promise<{rate: number, peaks: Uint8Array, seconds: number}>} its Waveform
 */
export function decodeInTurn(file, onProgress) {
	const turn = decoding.then(() => decodeWaveform(file, onProgress))
	decoding = turn.catch(() => {})
	return turn
}

/**
 * @param {number} versionId - an audio Version
 * @param {{rate: number, peaks: Uint8Array, seconds: number}} decoded - its Waveform; audio counts in milliseconds (ADR 0007), also before the probe ran
 * @param {?string} etag - the ETag of the uploaded content it was decoded from
 * @return {Promise<object>} the server's answer
 */
export const giveAudioWaveform = (versionId, decoded, etag = null) => giveWaveform(versionId, decoded, Math.max(1, Math.round(decoded.seconds * 1000)), etag)

/**
 * Measures a WAV's loudness after the files decoded before it, one at a
 * time, reading it piece by piece (A9)
 *
 * @param {Blob} file - a WAV
 * @param {AbortSignal} [signal] - stops the reading, as for a cancelled upload
 * @return {Promise<?object>} its loudness; null for a WAV of another kind or nonsense
 */
export function measureWavInTurn(file, signal) {
	const turn = decoding.then(() => wavLoudness(file, signal))
	decoding = turn.catch(() => {})
	return turn
}

/**
 * Hands in the loudness of a WAV the server read the Waveform of (A9)
 *
 * @param {number} versionId - the Version
 * @param {{integrated: ?number, peak: ?number}} loudness - as wavLoudness measured it
 * @param {string} etag - the ETag of the content it was measured from
 * @return {Promise<object>} the server's answer
 */
export const giveLoudness = (versionId, loudness, etag) => axios.post(url(`/versions/${versionId}/waveform`), { loudness, etag }).then(data)

/**
 * Where the server has no ffmpeg, the browser that uploaded an audio file
 * decodes its Waveform from the file it still holds, so nobody downloads it
 * for that (spec: Media metadata and derived media). Fire and forget: without
 * it, the first Member to open the Version decodes it.
 *
 * @param {Blob} file - what was uploaded
 * @param {{versionId: number, waveformFromBrowser: boolean, loudnessFromBrowser: boolean}} asset - its Asset, as getAssetForFile or enableFile give it
 * @param {?string} etag - the ETag of the content the upload left, to which the loudness is bound
 */
export function handInWaveform(file, asset, etag = null) {
	if (asset.waveformFromBrowser) {
		decodeInTurn(file).then((decoded) => giveAudioWaveform(asset.versionId, decoded, etag)).catch(() => {})
	}
	if (asset.loudnessFromBrowser && etag) {
		measureWavInTurn(file).then((loudness) => loudness && giveLoudness(asset.versionId, loudness, etag)).catch(() => {})
	}
}

// How far this browser has got with a Version's Proxy, and the Proxy itself, uploaded next to the Version's file, where the server has no ffmpeg (ADR 0019)
export const reportProxy = (versionId, percent) => axios.post(url(`/versions/${versionId}/proxy/progress`), { percent }).then(data)
// That a pass of this browser without a Proxy is still at the Version, so it is not told of before its Thumbnail Strip and Waveform come (story 201)
export const reportPass = (versionId) => axios.post(url(`/versions/${versionId}/pass/progress`)).then(data)
export const giveProxy = (versionId, fileId, converted = false) => axios.post(url(`/versions/${versionId}/proxy`), { fileId, converted }).then(data)
// The Scrub Proxy this browser made in the same pass, uploaded next to the Version's file (#169)
export const giveScrub = (versionId, fileId) => axios.post(url(`/versions/${versionId}/scrub`), { fileId }).then(data)
// A Proxy handed in is removed, so ffmpeg or a browser makes the next (ADR 0020)
export const removeProxy = (versionId) => axios.delete(url(`/versions/${versionId}/proxy`)).then(data)
export const giveCaptions = (versionId, fileId, language) => axios.post(url(`/versions/${versionId}/captions`), { fileId, language }).then(data)
/**
 * @param {number} versionId - a video Version
 * @param {Blob} picture - the Frame as the browser took it
 * @param {number} frame - which Frame it is
 * @return {Promise<object>} the Version, with its `poster` (#391)
 */
export function setPoster(versionId, picture, frame) {
	const form = new FormData()
	form.append('file', picture, 'poster.jpg')
	form.append('frame', String(frame))
	return axios.post(url(`/versions/${versionId}/poster`), form).then(data)
}
export const removePoster = (versionId) => axios.delete(url(`/versions/${versionId}/poster`)).then(data)
export const removeCaptions = (versionId, language) => axios.delete(url(`/versions/${versionId}/captions/${encodeURIComponent(language)}`)).then(data)
export const markSeen = (versionId, at) => axios.post(url(`/versions/${versionId}/seen`), { at }).then(data)

// Review Links (ADR 0010, 0011): a whole Project or picked Assets; on No Project (id 0) picked Assets of it
export const listReviewLinks = (projectId) => afterPicks(projectId, () => axios.get(url(`/projects/${projectId}/links`)).then(data))
export const createReviewLink = (projectId, assetIds = null) => axios.post(url(`/projects/${projectId}/links`), { assetIds }).then(data)

/**
 * What a link's settings, Reviewers and activity go through
 *
 * @param {{id: number}} link - a Review Link
 * @return {{update: (fields: object) => Promise<object>, remove: () => Promise<void>, reviewers: () => Promise<object[]>, invite: (name: string, email: ?string, letter: ?{message: string}) => Promise<object>, activity: () => Promise<object[]>}}
 */
export function linkApi(link) {
	const base = `/links/${link.id}`
	return {
		update: (fields) => axios.put(url(base), fields).then(data),
		remove: () => axios.delete(url(base)).then(data),
		reviewers: () => axios.get(url(`${base}/reviewers`)).then(data),
		invite: (name, email, letter) => axios.post(url(`${base}/reviewers`), { name, email, sendMail: Boolean(letter), message: letter?.message || null }).then(data),
		activity: () => axios.get(url(`${base}/activity`)).then(data),
	}
}

export const getPipelineSettings = () => axios.get(url('/admin/settings')).then(data)
export const savePipelineSettings = (settings) => axios.put(url('/admin/settings'), settings).then(data)
export const getSupportReport = () => axios.get(url('/admin/report')).then(data)
export const retryFailedJobs = () => axios.post(url('/admin/jobs/retry')).then(data)

// Public review page only
export const getPublicContext = (params) => axios.get(url('/context'), { params }).then(data)
/**
 * @param {{replies: boolean, comments: boolean, versions: boolean, every?: string}} mail - what the Reviewer wants mailed, and how often: now, hour or day
 * @return {object} those wishes as the server takes them
 */
const mailFields = (mail) => ({ mailReplies: mail.replies, mailComments: mail.comments, mailVersions: mail.versions, mailEvery: mail.every })
/**
 * @param {string} name - how the Reviewer calls themselves
 * @param {string|null} email - where to mail them, if anywhere
 * @param {{replies: boolean, comments: boolean, versions: boolean}} mail - what to mail
 * @return {Promise<object>} the Reviewer, with their Personal Link, mailed in the page's language
 */
export const claimReviewer = (name, email, mail) => axios.post(url('/reviewer'), { name, email, ...mailFields(mail), language: baseLanguage(getLanguage()) }).then(data)
/**
 * @param {string|null} name - their new name, or null to keep it
 * @param {string|null} email - the address, or null for none
 * @param {{replies: boolean, comments: boolean, versions: boolean}} mail - what to mail
 * @param {string} language - the one to mail them in, the page's unless they pick another
 * @return {Promise<object>} the Reviewer as stored
 */
export const updateReviewer = (name, email, mail, language = baseLanguage(getLanguage())) => axios.put(url('/reviewer'), { name, email, ...mailFields(mail), language }).then(data)
/** Ends the Reviewer's session: this browser forgets who they are */
export const forgetReviewer = () => axios.delete(url('/reviewer'))
/** Every file behind the link that is an Asset: [{ fileId, versionId, assetId }], Versions of one Asset share its newest versionId */
export const listPublicAssets = () => axios.get(url('/assets')).then(data)

/**
 * Makes a folder in the Member's Files, for a new Project to upload into
 * (story 98), and the folders above it that are missing. One that is there
 * already by that name is taken as it is.
 *
 * @param {string} path - from the Member's home, such as /Clients/Spot
 * @return {Promise<number>} its file id
 */
export async function makeFolder(path) {
	const parts = path.split('/').filter(Boolean)
	// The browser would resolve . and .. in the URL, and the Project would get a folder above the one meant
	if (parts.some((part) => part === '.' || part === '..')) {
		throw new Error(t('deliver', 'A folder cannot be called . or ..'))
	}
	let dav = generateRemoteUrl('dav') + '/files/' + encodeURIComponent(getCurrentUser()?.uid ?? '')
	// The folders above it too, such as the default /Deliver on its first use
	for (const part of parts) {
		dav += '/' + encodeURIComponent(part)
		await axios.request({ method: 'MKCOL', url: dav }).catch((error) => {
			if (error.response?.status !== 405) {
				throw error
			}
		})
	}
	return await fileIdAt(axios.request, dav) ?? Promise.reject(new Error(t('deliver', 'The folder could not be made.')))
}

/**
 * Renames a file in its folder (story 131) through Deliver, since WebDAV cannot
 * pass the lock on a file in review (ADR 0018). It never replaces a file of the
 * same name.
 *
 * @param {number} fileId - the file
 * @param {string} name - its new name
 */
export const renameFile = (fileId, name) => axios.post(url(`/files/${fileId}/rename`), { name })

/**
 * @param {Error} error - an axios error
 * @return {string} the server's message, or the generic one
 */
export function errorMessage(error) {
	if (error?.response?.status === 412) {
		return t('deliver', 'A file with this name is already in the folder.')
	}
	return error?.response?.data?.ocs?.data?.message
		|| error?.response?.data?.message
		|| error?.response?.data?.ocs?.meta?.message
		|| error?.message
}
