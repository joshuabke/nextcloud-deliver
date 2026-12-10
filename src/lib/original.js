/**
 * Whether a local file is the Version's original, by size and modification
 * time: Nextcloud keeps no checksum the browser can compare (ADR 0019). Two
 * seconds of slack, as sync clients and file systems round the time differently;
 * where only the time differs, the person picking it says.
 */

/** Seconds a file's time may differ from the Version's and still count as its */
const SLACK = 2

/** Nextcloud refuses an X-OC-Mtime of a day after 1970 or earlier (MtimeSanitizer), and fails the upload */
const DAY = 24 * 60 * 60

/**
 * The time an upload through Deliver gives its file in Files (X-OC-Mtime, #262), in whole seconds; none for a file
 * dated in the first day of 1970 or before, or after the last of 32 bits in 2106, which Files then gives the time it arrives
 *
 * @param {{lastModified: number}} file - the local file, lastModified in milliseconds
 * @return {?number} its modification time, null where it is out of that range
 */
export function localModified(file) {
	const seconds = Math.floor(file.lastModified / 1000)
	// An unsigned 32-bit number ends that range exactly
	return seconds >>> 0 === seconds && seconds > DAY ? seconds : null
}

/**
 * @param {{size: number, lastModified: number}} file - the local file, lastModified in milliseconds
 * @param {{fileSize: ?number, fileModified: ?number}} version - the Version's original, modified in seconds: the time in
 *     Files, which an upload through Deliver, a sync client and Nextcloud's own upload leave as the file had it, but which is when it arrived for one uploaded through Deliver before 0.22
 * @return {string} 'same' for the original, 'date' where only the time differs, so a person has to say, 'other' for another file
 */
export function matchOriginal(file, version) {
	if (typeof version.fileSize !== 'number' || typeof version.fileModified !== 'number' || file.size !== version.fileSize) {
		return 'other'
	}
	return Math.abs(Math.floor(file.lastModified / 1000) - version.fileModified) <= SLACK ? 'same' : 'date'
}
