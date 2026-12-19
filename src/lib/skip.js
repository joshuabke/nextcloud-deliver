/** The skip buttons and Shift+arrow jump this far (spec: Playback) */
export const SKIP_SECONDS = 10

/**
 * Frames stay the anchor: the seconds become Frames at the Version's rate.
 *
 * @param {number} seconds - how far to jump; negative goes back
 * @param {number} rate - frames per second
 * @return {number} the Frames to move, negative going back
 */
export function skipFrames(seconds, rate) {
	return Math.round(seconds * rate)
}

/** Shift+arrow on a picture jumps this many Frames, as in Frame.io; the buttons and a double tap keep to SKIP_SECONDS */
export const SKIP_KEY_FRAMES = 10

/**
 * Shift+← and Shift+→: ten Frames on a picture, ten seconds on audio, whose Frames are too short to hear apart
 *
 * @param {number} direction - -1 back, 1 forward
 * @param {boolean} audioOnly - whether the Version is sound alone
 * @param {number} rate - frames per second
 * @return {number} the Frames to move, negative going back
 */
export function keySkipFrames(direction, audioOnly, rate) {
	return audioOnly ? skipFrames(direction * SKIP_SECONDS, rate) : direction * SKIP_KEY_FRAMES
}
