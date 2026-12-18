# Comparing Versions

Play two Versions in lockstep — **Side by side** or under a **Wipe** — switch sound seamlessly between A and B, and shift one cut by Frames if the head was trimmed.

![Compare with two audio Versions: their Waveforms one above the other under one playhead, the A/B switch below](../screenshots/compare.png "Two audio Versions under one playhead. The audible one is shown in colour.")

## Open Compare

1. Click **Compare with another Version** in the Review view (or **Compare with the Version before** in an Asset's **⋯** menu).
2. Switch layout between **Side by side** and **Wipe** (video only), or use **Swap sides** to flip A and B.
3. If one Version starts earlier or later, adjust **Offset in Frames** to line them up.

## Hear A or B

Both Versions always play in sync while you listen to one of them. Switching is instant and seamless, with no gap or jump. Click either half of the **A/B switch** below the timeline, or use the keyboard:

| Key | Action |
| --- | --- |
| <kbd>1</kbd> / <kbd>2</kbd> | Listen to Version A or Version B |
| <kbd>Tab</kbd> | Toggle between A and B (once you clicked into the player) |
| <kbd>Space</kbd> | Play or pause |
| <kbd>←</kbd> / <kbd>→</kbd> | Step one Frame back or forward |
| <kbd>I</kbd> / <kbd>O</kbd> | Set start and end of a Range |
| <kbd>Esc</kbd> | Clear the Range |

> [!TIP]
> Keyboard navigation with <kbd>Tab</kbd> still works normally across the page — <kbd>Tab</kbd> switches A/B only after you click or tap into the player.

## Waveforms

- **Audio:** Shows both Waveforms stacked under one playhead (the audible lane is coloured); click a lane's label to hear it, and use the Frame offset to shift the lower lane against the upper.
- **Video:** Toggle **Waveforms** in the player controls to show the same two audio lanes beneath the video.

## Ranges and Loop

1. Set a Range with <kbd>I</kbd> and <kbd>O</kbd> (or the Range button).
2. Enable **Loop** to repeat the Range continuously.
3. Optional: enable **Alternate A/B** to switch sound automatically on every pass (`A → B → A → B`).

> [!WARNING]
> A Range shorter than 0.1 seconds plays straight through instead of looping.

## Loudness

When measured, each Version displays its integrated **Loudness** (LUFS), true peak (dBTP), and the difference between A and B.

> [!NOTE]
> Deliver only displays Loudness and never changes playback — a louder mix plays louder.
