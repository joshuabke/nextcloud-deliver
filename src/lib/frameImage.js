import { formatAt } from './timecode.js'

/**
 * The name of a Frame downloaded as a picture (#396): the file's name without
 * its extension and the SMPTE timecode of that Frame, from the Version's start
 * timecode whatever the player shows, with dashes for the colons and the
 * drop-frame semicolon, which file systems refuse.
 *
 * @param {string} fileName - the Version's file name
 * @param {number} frame - the Frame, zero-based
 * @param {object} clock - as for formatAt
 * @return {string} the PNG's file name
 */
export function frameFileName(fileName, frame, clock) {
	const stem = fileName.replace(/(.)\.[^.]*$/, '$1')
	const timecode = formatAt(frame, { ...clock, mode: 'smpte' }).replace(/[:;]/g, '-')
	return `${stem}_${timecode}.png`
}
