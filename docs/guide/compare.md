# Comparing Versions

Play two Versions in lockstep — **Side by side** or under a **Wipe** — switch sound seamlessly between A and B, and shift one Version by Frames if the start was trimmed.

![Comparing two audio Versions](../screenshots/compare.png "Comparing two audio Versions")

## Side-by-side and Wipe modes

1. Click **Compare with another Version** in the Review view (or **Compare with the Version before** in an Asset's **⋯** menu).
2. Switch layout between **Side by side** and **Wipe** (video only, <kbd>W</kbd>), or use **Swap sides** (<kbd>X</kbd>) to flip A and B.
3. If one Version starts earlier or later, adjust **Offset in Frames** to line them up.

![Wipe comparison between two video Versions](../screenshots/guide/anim-compare-wipe.gif "Wipe comparison between v1 and v2")

## Switching audio (A/B)

Both Versions always play in sync while you listen to one of them. Switching is instant and seamless, with no gap or jump. Click either half of the **A/B switch** below the timeline, press <kbd>1</kbd> / <kbd>2</kbd>, or <kbd>Tab</kbd> once you clicked into the player.

> [!TIP]
> Keyboard navigation with <kbd>Tab</kbd> still works normally across the page — <kbd>Tab</kbd> switches A/B only after you click or tap into the player.

## Waveforms

- **Audio:** Shows both Waveforms stacked under one playhead (the audible lane is coloured); click a lane's label to hear it, and use the Frame offset to shift the lower lane against the upper.
- **Video:** Toggle **Waveforms** in the player controls to show the same two audio lanes beneath the video.

## Ranges and Loop

1. Set a Range with <kbd>I</kbd> and <kbd>O</kbd> (or the Range button).
2. Enable **Loop** (<kbd>R</kbd>) to repeat the Range continuously.
3. Optional: enable **Alternate A/B** (<kbd>A</kbd>) to switch sound automatically on every pass (`A → B → A → B`).

![A/B switch, Loudness and Range controls](../screenshots/guide/compare-controls.png "A/B switch, Loudness and Range controls")

> [!WARNING]
> A Range shorter than 0.1 seconds plays straight through instead of looping.

## Keyboard shortcuts

Press <kbd>?</kbd> in Compare to see them all.

| Key | Action |
| --- | --- |
| <kbd>1</kbd> / <kbd>2</kbd> | Hear Version A / B |
| <kbd>Tab</kbd> | Switch the sound (after a click into the player) |
| <kbd>Space</kbd> / <kbd>K</kbd> | Play or pause |
| <kbd>J</kbd> / <kbd>L</kbd> | Play backwards / forwards, faster with every press |
| <kbd>←</kbd> / <kbd>→</kbd> or <kbd>,</kbd> / <kbd>.</kbd> | One Frame back / forward |
| <kbd>Shift</kbd>+<kbd>←</kbd> / <kbd>Shift</kbd>+<kbd>→</kbd> | 10 Frames back / forward (10 seconds on audio) |
| <kbd>Home</kbd> / <kbd>End</kbd> | To the start / end |
| <kbd>↑</kbd> / <kbd>↓</kbd> | Volume up / down |
| <kbd>M</kbd> | Mute or sound on |
| <kbd>I</kbd> / <kbd>O</kbd> / <kbd>Esc</kbd> | Start / end / clear the Range |
| <kbd>R</kbd> | Loop on or off |
| <kbd>A</kbd> | Alternate A/B on every pass of the loop |
| <kbd>W</kbd> | Side by side or Wipe |
| <kbd>X</kbd> | Swap sides |
| <kbd>F</kbd> | Fullscreen on or off (video) |
| <kbd>+</kbd> / <kbd>-</kbd> / <kbd>0</kbd> / <kbd>T</kbd> | Zoom the Waveform lanes in / out / whole |
| <kbd>G</kbd> | Show or hide [Guides](./guides.md) (video) |
| <kbd>Alt</kbd>+arrows | Slide the Guide frame across the picture |

## Loudness

When measured, each Version displays its integrated **Loudness** (LUFS), true peak (dBTP), and the difference between A and B.

> [!NOTE]
> Deliver only displays Loudness and never changes playback — a louder mix plays louder.
