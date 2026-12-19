# Comparing Versions

Play two Versions in lockstep — **Side by side** or under a **Wipe** — switch sound seamlessly between A and B, and shift one Version by Frames if the start was trimmed.

![Comparing two audio Versions](../screenshots/compare.png "Comparing two audio Versions")

## Side-by-side and Wipe modes

1. Click **Compare with another Version** in the Review view (or **Compare with the Version before** in an Asset's **⋯** menu).
2. Switch layout between **Side by side** and **Wipe** (video only), or use **Swap sides** to flip A and B.
3. If one Version starts earlier or later, adjust **Offset in Frames** to line them up.

![Wipe comparison between two video Versions](../screenshots/guide/anim-compare-wipe.gif "Wipe comparison between v1 and v2")

## Switching audio (A/B)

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

![A/B switch, Loudness and Range controls](../screenshots/guide/compare-controls.png "A/B switch, Loudness and Range controls")

> [!WARNING]
> A Range shorter than 0.1 seconds plays straight through instead of looping.

## Loudness

When measured, each Version displays its integrated **Loudness** (LUFS), true peak (dBTP), and the difference between A and B.

> [!NOTE]
> Deliver only displays Loudness and never changes playback — a louder mix plays louder.
