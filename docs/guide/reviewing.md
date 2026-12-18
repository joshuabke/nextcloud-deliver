# Reviewing and exporting

Play cuts frame by frame, leave frame-accurate feedback with Drawings and Approvals, and bring Comments straight back into your editing or audio software.

![The Review view: an Internal Comment, a Comment on a Range with a Drawing, a Reply and a Reaction, and the Waveform under the video](../screenshots/review.png "The Review view with Comments, Drawings, Replies, Reactions and the Waveform.")

## Keyboard shortcuts

Shortcuts work whenever the cursor is not in a text field.

| Key | Action |
| --- | --- |
| <kbd>Space</kbd> / <kbd>K</kbd> | Play or pause |
| <kbd>J</kbd> / <kbd>L</kbd> | Shuttle backward / forward |
| <kbd>←</kbd> / <kbd>,</kbd> and <kbd>→</kbd> / <kbd>.</kbd> | Step one Frame back / forward |
| <kbd>Shift</kbd>+<kbd>←</kbd> / <kbd>Shift</kbd>+<kbd>→</kbd> | Skip 10 seconds back / forward |
| <kbd>C</kbd> | Comment on the current Frame |
| <kbd>I</kbd> / <kbd>O</kbd> | Set start (in) / end (out) of a Range |
| <kbd>Esc</kbd> | Clear the current Range |
| <kbd>G</kbd> | Show or hide aspect ratio [Guides](./guides.md) |
| <kbd>Alt</kbd>+arrow (<kbd>Option</kbd>+arrow on macOS) | Slide the active Guide |
| <kbd>Shift</kbd>+<kbd>S</kbd> | Download the current Frame as a PNG |

## Leaving Comments and Drawings

1. Scrub or step to the exact **Frame**, or mark a **Range** with <kbd>I</kbd> and <kbd>O</kbd> (or click **About the whole Asset** for general Comments without a Frame).
2. Optional: click **Draw on the picture** to draw with pen, arrow or box directly on the Frame.
3. Optional: click **Attach files** to add up to 5 files (20 MB per person and Version by default).
4. Optional: type `@` to **Mention** a team Member, or switch on **[Internal](./internal-comments.md)** to keep the Comment hidden from Reviewers.
5. Type your Comment in **Leave a Comment…** and press <kbd>Enter</kbd> to send.

Working with existing feedback:

- **Reply & React:** Reply under any Comment or add a quick Reaction emoji.
- **Resolve:** Members with **Manage** click **Mark as resolved** once a Comment is handled.
- **Direct link:** Open a Comment's **⋯** menu and click **Copy link** to link straight to that Comment and its Frame.
- **Filter & search:** Filter by unresolved, internal or author, or search across all Projects including Comment text.

## Approvals and Due Dates

1. Click **Approve** in the Review view.
2. Choose **Approve this Version**, **Request changes**, or **Take my decision back**.

- **Who can approve:** Members with **Approve**, and Reviewers whose Review Link allows comments.
- **Due Dates:** A Member with **Manage** can set a **Due Date** on an Asset. Members receive automatic reminders the day before and on the day, unless the newest Version is approved with nobody requesting changes.

## Saving a Frame as PNG

When you have download permission, press <kbd>Shift</kbd>+<kbd>S</kbd> or click **Download the Frame as PNG** in the player controls:

- Deliver saves the Frame at **full original resolution** — cut by server `ffmpeg` on local, unencrypted storage, or read directly from a browser-playable original.
- Only when neither the server nor the browser can read the original does Deliver fall back to the size of the Proxy currently playing.

## Exporting markers to your edit

Members with **Manage** can export a Version's Comments as timeline markers:

1. Click **Export** in the Review view.
2. Optional: tick **Unresolved only** and/or **Timecode from 00:00:00:00**.
3. Pick your target format:

| Media | Format | Works with |
| --- | --- | --- |
| Video | **EDL** | DaVinci Resolve |
| Video | **FCPXML** | Final Cut Pro |
| Video | **FCP7 XML** | Premiere Pro |
| Video, Audio, Still | **CSV** | Spreadsheets, Nuendo |
| Audio (WAV source) | **WAV with markers** | Logic, Cubase, Nuendo, Sequoia, Pyramix |
| Audio | **MIDI markers** | Pro Tools, Cubase, REAPER, Logic |
| Audio | **REAPER marker list** | REAPER (Region/Marker Manager CSV) |
| Audio | **Ableton Live** | Upload a `.als` Live Set; Deliver returns it with Comments as locators |

> [!NOTE]
> Comments marked **About the whole Asset** have no Frame and are skipped by marker exports. Export includes [Internal Comments](./internal-comments.md) because exports are for Members only.

## Printing a Review Record

![A Review Record: Comments, Replies, Approvals and a picture of each Frame ready to print or save as PDF](../screenshots/record.png "A Review Record ready to print or save as PDF.")

1. Click **Print Review Record** in the Review view (or in an Asset's menu).
2. Click **Print or save as PDF**.

- Includes Comments, Replies, Approvals and a Frame still with any Drawings.
- Available to Members only; generated live in your browser and never stored on the server.
