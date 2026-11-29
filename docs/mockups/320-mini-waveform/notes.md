# #320 Mini Waveform under a video: mockups

Question Q14 of #320: how does the mini Waveform come back under a video, drawn as its positive half only (an area rising from a baseline, not mirrored)? Open `index.html` for the shots side by side.

## Variants

- **Today** (since #253): the mirrored Waveform lies at 16 % white behind the 4 px bar (6 px on a phone) and is practically invisible; the Comments are circles on the bar.
- **A**: a 28 px Waveform row right over the bar, 2 px gap, no circles on it. The circles and the yellow Range of a Comment stay on the bar as today. Adds 30 px under the picture.
- **B**: as before #253 (README banner): the bar plain on top, the Waveform row under it, with the circles on the row instead of the bar. Adds 30 px.
- **C**: no extra row. The bar is twice as tall as its hit area today (desktop 32 px with a 24 px track, phone 48 px with a 36 px track) and shows the Waveform inside the track; the circles sit on it as today. Adds 16 px.
- **C2** (asked for after the first round): as C, but the bar has no lighter track box, it is as dark as A's row, and the played part, from the start to the playhead, lies on a lighter ground (20 % white) behind the Waveform, so the position reads even where the Waveform is thin or silent. Played Waveform in the primary colour, the rest grey, as in the others.
- **C3** (asked for after C2): as C2, but the played part is turned round: its ground is the primary colour (the colour of the played Waveform in C2) and the Waveform on it dark grey (#2e2e2e); the unplayed part stays as in C2, dark ground and grey Waveform. Circles and the Range tint unchanged.
- **C4** (asked for after C3, whose solid dark grey looked odd): as C3, but the played Waveform is black at 45 % over the primary colour, so the blue shows through it as a darker shade of itself. 35 % was tried as well and read too faint. Shot a second time at frame 330, where the Range of a Comment (300–360) is half played.

In every variant but C3 and C4 the Waveform's played part is in the primary colour and the rest 50 % white, so the shape doubles as the progress; the silence at 7 to 8.6 s shows as the bare baseline.

## How they were made

The real app (main at a08a2d9) on its own dev stack, a generated 20 s WebM (moving gradients, pink noise and a 220 Hz tone under a volume envelope with a silent gap) and six Comments from three people at frames 40, 150, 158, 300–360 (a Range), 420 and 428. Paused at frame 262. The Review view is always dark (`ReviewLayout.vue` sets its own colours), so the light theme of the account shows only outside it.

Each variant was injected into the live page with Playwright, nothing in the code changed:

- the positive half is the top edge of the real polygon `.deliver-player__waveform polygon` (`waveformPoints`), each point `x, 50 − h` turned into `x, 100 − 2h` and closed along the bottom, in an SVG `viewBox="0 0 100 100" preserveAspectRatio="none"` with a linear gradient split at the playhead;
- the faint Waveform behind the bar is hidden in all three;
- A: a `div` of 28 px with that SVG before `.deliver-player__timeline`;
- B: the same `div` after the timeline, and `.deliver-player__circles` moved into it;
- C2: as C, with `.deliver-player__track` transparent and `.deliver-player__progress` kept as a 20 % white ground under the SVG;
- C3: as C2, but `.deliver-player__progress` left as the app draws it (the primary colour) and the played part of the SVG's gradient dark grey;
- C4: as C3, with `rgba(0, 0, 0, 0.45)` for the played part of the gradient;
- C: `.deliver-player__timeline` 32 px (phone 48 px), `.deliver-player__track` 24 px (phone 36 px) with the SVG inside it and `.deliver-player__progress` hidden.

C2 was shot on a fresh stack with the same generated sound, Comments and frame; the gradient generator picks its colours at random, so the picture above the bar has other colours than in the first round.

C3 was shot on another fresh stack (own port, nothing of the previews touched) with the same Comments and frame. The earlier sound's generator command was not kept, so its envelope was made again (pink noise and a 220 Hz tone under `0.25 + 0.75·|sin(2πt/6)|`, silent at 7 to 8.6 s): the Waveform's shape differs from the other shots, the silence is in the same place. The desktop crop is shot at the scale that makes the player 1600 px wide, as the others. C4 was shot on a stack set up the same way again, with that same sound.

Desktop at 1440×900, phone at 393×852 (iPhone user agent, touch). Crops run from 130 px above the bar to the end of the controls.

## What showed

- A: the clearest Waveform, and circles never cover it; the circles still sit on a thin bar apart from the sound they refer to.
- B: the circles cover the Waveform where they stand (20 px circles on a 28 px row), and the Range of a Comment is on the bar, away from its circles.
- C: the circles stand in the middle of the track and cover the Waveform's peaks under them, and the yellow Range of a Comment tints the Waveform over its whole height; on a phone it takes 16 px more than today, A and B 30 px.
- C3: the played part reads as a solid primary block, stronger than C2's 20 % ground, and the silence at 7 to 8.6 s shows as bare primary; the dark grey Waveform on it reads clearly. The circles keep their dark fill and coloured ring, so they still stand out on the primary colour, though a ring in a cool colour has less contrast there than on the dark ground; the white playhead (and the phone's white knob) stays clear, and the edge between primary and dark marks the position even without it. The yellow Range sits in the unplayed part here as in the other shots, so it looks as in C2; once played it would lie over the primary colour.
- C4: the played Waveform reads as a darker blue rather than a foreign grey, so the played part looks of one piece; circles and playhead read as in C3. At frame 330 the yellow Range over the primary colour mixes into an olive green up to the playhead and stays yellow after it: the Range still reads as one band, but in two colours, and the olive is weaker than the yellow.
- C2: the played part reads at a glance, through the silence at 7 to 8.6 s as well; the circles still cover the peaks under them and the yellow Range still tints the Waveform over its whole height.
