/**
 * Whether a local file is the Version's original, by size and modification
 * time: Nextcloud keeps no checksum the browser can compare (ADR 0019). Two
 * seconds of slack, as sync clients and file systems round the time differently.
 */

/** Seconds a file's time may differ from the Version's and still count as its */
const SLACK = 2

/**
 * The time an upload through Deliver hands in for its file (#357), in whole seconds; none outside
 * what the server keeps, 0 to the last of 32 bits (ProjectService::LOCAL_MODIFIED_MAX), which
 * a file dated before 1970 or after 2106 has, and which is then enabled without it
 *
 * @param {{lastModified: number}} file - the local file, lastModified in milliseconds
 * @return {?number} its modification time, null where the server would refuse it
 */
export function localModified(file) {
	const seconds = Math.floor(file.lastModified / 1000)
	// An unsigned 32-bit number is that range exactly
	return seconds >>> 0 === seconds ? seconds : null
}

/**
 * @param {{size: number, lastModified: number}} file - the local file, lastModified in milliseconds
 * @param {{fileSize: ?number, fileModified: ?number, localModified: ?number}} version - the Version's original, its times in seconds:
 *     the one it had on the computer it was uploaded from through Deliver, whose upload time Files shows (#357), else the one in Files
 * @return {boolean} whether the file is the original
 */
export function isOriginal(file, version) {
	const modified = version.localModified ?? version.fileModified
	if (typeof version.fileSize !== 'number' || typeof modified !== 'number') {
		return false
	}
	return file.size === version.fileSize && Math.abs(Math.floor(file.lastModified / 1000) - modified) <= SLACK
}
