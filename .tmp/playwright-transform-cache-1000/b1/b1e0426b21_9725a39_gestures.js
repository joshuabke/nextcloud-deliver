// 9ad04c6295ef5a1527f7b953208c77d0590ce287
/** How far a finger may wander and still tap, in px */
export const TAP_SLOP = 10;
/** How long a finger rests before a hold starts, in ms */
export const HOLD_MS = 450;
/** How soon a second tap makes a double tap, in ms */
export const DOUBLE_TAP_MS = 280;

/**
 * A quick, mostly horizontal stroke across the picture (story 104).
 *
 * @param {number} dx - horizontal travel, in px
 * @param {number} dy - vertical travel, in px
 * @param {number} ms - how long the stroke took
 * @return {number} 1 for the next Asset (a stroke to the left), -1 for the previous one, 0 for no swipe
 */
export function swipeStep(dx, dy, ms) {
  if (Math.abs(dx) < 60 || Math.abs(dx) < 2 * Math.abs(dy) || ms > 600) {
    return 0;
  }
  return dx < 0 ? 1 : -1;
}

/**
 * @param {number} x - where the tap was, from the picture's left edge
 * @param {number} width - the picture's width
 * @return {number} -1 on the left third, 1 on the right third, 0 in the middle
 */
export function tapSide(x, width) {
  if (x < width / 3) {
    return -1;
  }
  return x > width * 2 / 3 ? 1 : 0;
}

/**
 * What a tap or a mouse click on the scrolling Waveform does. A circle opens; where it seeks (a mouse in the strip
 * under the wave), it seeks every time, an open card closing too. Elsewhere it never seeks: an open card,
 * a menu or an empty Comment field it just closed is all it closes, one that follows a plain one within DOUBLE_TAP_MS skips to
 * the side it hit (0 in the middle), and a plain one that no second one follows plays or pauses.
 *
 * @param {{circle: boolean, card: boolean, seeks?: boolean, field?: boolean, since: number|null, x: number, width: number}} tap - what it hit, an open card, whether it seeks there, ms since the last plain tap (null if none), where
 * @return {{action: 'open'|'close'|'seek'|'skip'|'first', side: number}} 'first' waits for a second tap, and plays or pauses without one
 */
export function waveTap({
  circle,
  card,
  seeks = false,
  field = false,
  since,
  x,
  width
}) {
  if (circle) {
    return {
      action: 'open',
      side: 0
    };
  }
  if (seeks) {
    return {
      action: 'seek',
      side: 0
    };
  }
  if (card || field) {
    return {
      action: 'close',
      side: 0
    };
  }
  if (since !== null && since < DOUBLE_TAP_MS) {
    return {
      action: 'skip',
      side: tapSide(x, width)
    };
  }
  return {
    action: 'first',
    side: 0
  };
}

/**
 * Keeps a zoomed picture covering its frame: never smaller than itself,
 * never pulled so far that an edge shows inside.
 *
 * @param {{scale: number, x: number, y: number}} zoom - the wanted zoom and offset, in px
 * @param {number} width - the frame's width
 * @param {number} height - the frame's height
 * @return {{scale: number, x: number, y: number}} the zoom as it may be
 */
export function clampZoom({
  scale,
  x,
  y
}, width, height) {
  const s = Math.min(4, Math.max(1, scale));
  const maxX = width * (s - 1) / 2;
  const maxY = height * (s - 1) / 2;
  return {
    scale: s,
    x: Math.min(maxX, Math.max(-maxX, x)),
    y: Math.min(maxY, Math.max(-maxY, y))
  };
}
//# sourceMappingURL=data:application/json;charset=utf-8;base64,eyJ2ZXJzaW9uIjozLCJuYW1lcyI6WyJUQVBfU0xPUCIsIkhPTERfTVMiLCJET1VCTEVfVEFQX01TIiwic3dpcGVTdGVwIiwiZHgiLCJkeSIsIm1zIiwiTWF0aCIsImFicyIsInRhcFNpZGUiLCJ4Iiwid2lkdGgiLCJ3YXZlVGFwIiwiY2lyY2xlIiwiY2FyZCIsInNlZWtzIiwiZmllbGQiLCJzaW5jZSIsImFjdGlvbiIsInNpZGUiLCJjbGFtcFpvb20iLCJzY2FsZSIsInkiLCJoZWlnaHQiLCJzIiwibWluIiwibWF4IiwibWF4WCIsIm1heFkiXSwic291cmNlcyI6WyJnZXN0dXJlcy5qcyJdLCJzb3VyY2VzQ29udGVudCI6WyIvKiogSG93IGZhciBhIGZpbmdlciBtYXkgd2FuZGVyIGFuZCBzdGlsbCB0YXAsIGluIHB4ICovXG5leHBvcnQgY29uc3QgVEFQX1NMT1AgPSAxMFxuLyoqIEhvdyBsb25nIGEgZmluZ2VyIHJlc3RzIGJlZm9yZSBhIGhvbGQgc3RhcnRzLCBpbiBtcyAqL1xuZXhwb3J0IGNvbnN0IEhPTERfTVMgPSA0NTBcbi8qKiBIb3cgc29vbiBhIHNlY29uZCB0YXAgbWFrZXMgYSBkb3VibGUgdGFwLCBpbiBtcyAqL1xuZXhwb3J0IGNvbnN0IERPVUJMRV9UQVBfTVMgPSAyODBcblxuLyoqXG4gKiBBIHF1aWNrLCBtb3N0bHkgaG9yaXpvbnRhbCBzdHJva2UgYWNyb3NzIHRoZSBwaWN0dXJlIChzdG9yeSAxMDQpLlxuICpcbiAqIEBwYXJhbSB7bnVtYmVyfSBkeCAtIGhvcml6b250YWwgdHJhdmVsLCBpbiBweFxuICogQHBhcmFtIHtudW1iZXJ9IGR5IC0gdmVydGljYWwgdHJhdmVsLCBpbiBweFxuICogQHBhcmFtIHtudW1iZXJ9IG1zIC0gaG93IGxvbmcgdGhlIHN0cm9rZSB0b29rXG4gKiBAcmV0dXJuIHtudW1iZXJ9IDEgZm9yIHRoZSBuZXh0IEFzc2V0IChhIHN0cm9rZSB0byB0aGUgbGVmdCksIC0xIGZvciB0aGUgcHJldmlvdXMgb25lLCAwIGZvciBubyBzd2lwZVxuICovXG5leHBvcnQgZnVuY3Rpb24gc3dpcGVTdGVwKGR4LCBkeSwgbXMpIHtcblx0aWYgKE1hdGguYWJzKGR4KSA8IDYwIHx8IE1hdGguYWJzKGR4KSA8IDIgKiBNYXRoLmFicyhkeSkgfHwgbXMgPiA2MDApIHtcblx0XHRyZXR1cm4gMFxuXHR9XG5cdHJldHVybiBkeCA8IDAgPyAxIDogLTFcbn1cblxuLyoqXG4gKiBAcGFyYW0ge251bWJlcn0geCAtIHdoZXJlIHRoZSB0YXAgd2FzLCBmcm9tIHRoZSBwaWN0dXJlJ3MgbGVmdCBlZGdlXG4gKiBAcGFyYW0ge251bWJlcn0gd2lkdGggLSB0aGUgcGljdHVyZSdzIHdpZHRoXG4gKiBAcmV0dXJuIHtudW1iZXJ9IC0xIG9uIHRoZSBsZWZ0IHRoaXJkLCAxIG9uIHRoZSByaWdodCB0aGlyZCwgMCBpbiB0aGUgbWlkZGxlXG4gKi9cbmV4cG9ydCBmdW5jdGlvbiB0YXBTaWRlKHgsIHdpZHRoKSB7XG5cdGlmICh4IDwgd2lkdGggLyAzKSB7XG5cdFx0cmV0dXJuIC0xXG5cdH1cblx0cmV0dXJuIHggPiAod2lkdGggKiAyKSAvIDMgPyAxIDogMFxufVxuXG4vKipcbiAqIFdoYXQgYSB0YXAgb3IgYSBtb3VzZSBjbGljayBvbiB0aGUgc2Nyb2xsaW5nIFdhdmVmb3JtIGRvZXMuIEEgY2lyY2xlIG9wZW5zOyB3aGVyZSBpdCBzZWVrcyAoYSBtb3VzZSBpbiB0aGUgc3RyaXBcbiAqIHVuZGVyIHRoZSB3YXZlKSwgaXQgc2Vla3MgZXZlcnkgdGltZSwgYW4gb3BlbiBjYXJkIGNsb3NpbmcgdG9vLiBFbHNld2hlcmUgaXQgbmV2ZXIgc2Vla3M6IGFuIG9wZW4gY2FyZCxcbiAqIGEgbWVudSBvciBhbiBlbXB0eSBDb21tZW50IGZpZWxkIGl0IGp1c3QgY2xvc2VkIGlzIGFsbCBpdCBjbG9zZXMsIG9uZSB0aGF0IGZvbGxvd3MgYSBwbGFpbiBvbmUgd2l0aGluIERPVUJMRV9UQVBfTVMgc2tpcHMgdG9cbiAqIHRoZSBzaWRlIGl0IGhpdCAoMCBpbiB0aGUgbWlkZGxlKSwgYW5kIGEgcGxhaW4gb25lIHRoYXQgbm8gc2Vjb25kIG9uZSBmb2xsb3dzIHBsYXlzIG9yIHBhdXNlcy5cbiAqXG4gKiBAcGFyYW0ge3tjaXJjbGU6IGJvb2xlYW4sIGNhcmQ6IGJvb2xlYW4sIHNlZWtzPzogYm9vbGVhbiwgZmllbGQ/OiBib29sZWFuLCBzaW5jZTogbnVtYmVyfG51bGwsIHg6IG51bWJlciwgd2lkdGg6IG51bWJlcn19IHRhcCAtIHdoYXQgaXQgaGl0LCBhbiBvcGVuIGNhcmQsIHdoZXRoZXIgaXQgc2Vla3MgdGhlcmUsIG1zIHNpbmNlIHRoZSBsYXN0IHBsYWluIHRhcCAobnVsbCBpZiBub25lKSwgd2hlcmVcbiAqIEByZXR1cm4ge3thY3Rpb246ICdvcGVuJ3wnY2xvc2UnfCdzZWVrJ3wnc2tpcCd8J2ZpcnN0Jywgc2lkZTogbnVtYmVyfX0gJ2ZpcnN0JyB3YWl0cyBmb3IgYSBzZWNvbmQgdGFwLCBhbmQgcGxheXMgb3IgcGF1c2VzIHdpdGhvdXQgb25lXG4gKi9cbmV4cG9ydCBmdW5jdGlvbiB3YXZlVGFwKHsgY2lyY2xlLCBjYXJkLCBzZWVrcyA9IGZhbHNlLCBmaWVsZCA9IGZhbHNlLCBzaW5jZSwgeCwgd2lkdGggfSkge1xuXHRpZiAoY2lyY2xlKSB7XG5cdFx0cmV0dXJuIHsgYWN0aW9uOiAnb3BlbicsIHNpZGU6IDAgfVxuXHR9XG5cdGlmIChzZWVrcykge1xuXHRcdHJldHVybiB7IGFjdGlvbjogJ3NlZWsnLCBzaWRlOiAwIH1cblx0fVxuXHRpZiAoY2FyZCB8fCBmaWVsZCkge1xuXHRcdHJldHVybiB7IGFjdGlvbjogJ2Nsb3NlJywgc2lkZTogMCB9XG5cdH1cblx0aWYgKHNpbmNlICE9PSBudWxsICYmIHNpbmNlIDwgRE9VQkxFX1RBUF9NUykge1xuXHRcdHJldHVybiB7IGFjdGlvbjogJ3NraXAnLCBzaWRlOiB0YXBTaWRlKHgsIHdpZHRoKSB9XG5cdH1cblx0cmV0dXJuIHsgYWN0aW9uOiAnZmlyc3QnLCBzaWRlOiAwIH1cbn1cblxuLyoqXG4gKiBLZWVwcyBhIHpvb21lZCBwaWN0dXJlIGNvdmVyaW5nIGl0cyBmcmFtZTogbmV2ZXIgc21hbGxlciB0aGFuIGl0c2VsZixcbiAqIG5ldmVyIHB1bGxlZCBzbyBmYXIgdGhhdCBhbiBlZGdlIHNob3dzIGluc2lkZS5cbiAqXG4gKiBAcGFyYW0ge3tzY2FsZTogbnVtYmVyLCB4OiBudW1iZXIsIHk6IG51bWJlcn19IHpvb20gLSB0aGUgd2FudGVkIHpvb20gYW5kIG9mZnNldCwgaW4gcHhcbiAqIEBwYXJhbSB7bnVtYmVyfSB3aWR0aCAtIHRoZSBmcmFtZSdzIHdpZHRoXG4gKiBAcGFyYW0ge251bWJlcn0gaGVpZ2h0IC0gdGhlIGZyYW1lJ3MgaGVpZ2h0XG4gKiBAcmV0dXJuIHt7c2NhbGU6IG51bWJlciwgeDogbnVtYmVyLCB5OiBudW1iZXJ9fSB0aGUgem9vbSBhcyBpdCBtYXkgYmVcbiAqL1xuZXhwb3J0IGZ1bmN0aW9uIGNsYW1wWm9vbSh7IHNjYWxlLCB4LCB5IH0sIHdpZHRoLCBoZWlnaHQpIHtcblx0Y29uc3QgcyA9IE1hdGgubWluKDQsIE1hdGgubWF4KDEsIHNjYWxlKSlcblx0Y29uc3QgbWF4WCA9ICh3aWR0aCAqIChzIC0gMSkpIC8gMlxuXHRjb25zdCBtYXhZID0gKGhlaWdodCAqIChzIC0gMSkpIC8gMlxuXHRyZXR1cm4geyBzY2FsZTogcywgeDogTWF0aC5taW4obWF4WCwgTWF0aC5tYXgoLW1heFgsIHgpKSwgeTogTWF0aC5taW4obWF4WSwgTWF0aC5tYXgoLW1heFksIHkpKSB9XG59XG4iXSwibWFwcGluZ3MiOiJBQUFBO0FBQ0EsT0FBTyxNQUFNQSxRQUFRLEdBQUcsRUFBRTtBQUMxQjtBQUNBLE9BQU8sTUFBTUMsT0FBTyxHQUFHLEdBQUc7QUFDMUI7QUFDQSxPQUFPLE1BQU1DLGFBQWEsR0FBRyxHQUFHOztBQUVoQztBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0EsT0FBTyxTQUFTQyxTQUFTQSxDQUFDQyxFQUFFLEVBQUVDLEVBQUUsRUFBRUMsRUFBRSxFQUFFO0VBQ3JDLElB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