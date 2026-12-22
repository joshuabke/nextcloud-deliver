# Reviewing and exporting

Play video and audio frame by frame, leave frame-accurate feedback with Drawings and Approvals, and bring Comments straight back into your editing or audio software.

![Review view](../screenshots/review.png "Review view")

## Keyboard shortcuts

Shortcuts work whenever the cursor is not in a text field. They follow Frame.io's. Press <kbd>?</kbd> (or the keyboard button above the Comment list) to see the ones for the view you are in.

![Keyboard shortcuts dialog](../screenshots/guide/shortcuts-dialog.png "Press ? for every shortcut")

**Playback**

| Key | Action |
| --- | --- |
| <kbd>Space</kbd> / <kbd>K</kbd> | Play or pause |
| <kbd>J</kbd> / <kbd>L</kbd> | Play backwards / forwards, faster with every press |
| <kbd>←</kbd> / <kbd>→</kbd> (or <kbd>,</kbd> / <kbd>.</kbd>) | One Frame back / forward |
| <kbd>Shift</kbd>+<kbd>←</kbd> / <kbd>Shift</kbd>+<kbd>→</kbd> | 10 Frames back / forward (10 seconds on audio) |
| <kbd>Home</kbd> / <kbd>End</kbd> | To the start / end |
| <kbd>↑</kbd> / <kbd>↓</kbd> | Volume up / down |
| <kbd>M</kbd> | Mute or sound on |
| <kbd>R</kbd> | Loop on or off |
| <kbd>F</kbd> | Fullscreen on or off |
| <kbd>+</kbd> / <kbd>-</kbd> | Zoom the picture (on audio: the Waveform) in / out |
| <kbd>0</kbd> / <kbd>T</kbd> | Fit the picture, or show the whole Waveform |

**Comments and Drawings**

| Key | Action |
| --- | --- |
| <kbd>C</kbd> | Comment on the current Frame |
| <kbd>I</kbd> / <kbd>O</kbd> | Start / end of a Range |
| <kbd>Esc</kbd> | Clear the Range, stop drawing or close a card |
| <kbd>P</kbd> | Draw on the picture |
| <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Shift</kbd>+<kbd>Ctrl</kbd>+<kbd>Z</kbd> (<kbd>⌘</kbd> on a Mac) | Undo / redo a stroke while drawing |
| <kbd>Shift</kbd>+<kbd>R</kbd> | Reply to the selected Comment |
| <kbd>Shift</kbd>+<kbd>↑</kbd> / <kbd>Shift</kbd>+<kbd>↓</kbd> | Previous / next Comment in the list |

**Guides, Frames and navigation**

| Key | Action |
| --- | --- |
| <kbd>G</kbd> | Show or hide [Guides](./guides.md) |
| <kbd>Alt</kbd>+arrows (<kbd>Option</kbd> on a Mac) | Move the Guide's frame |
| <kbd>Shift</kbd>+<kbd>S</kbd> | Download the Frame as PNG |
| <kbd>[</kbd> / <kbd>]</kbd> (or <kbd>Alt</kbd>+<kbd>PgUp</kbd> / <kbd>Alt</kbd>+<kbd>PgDn</kbd>) | Previous / next Asset |
| <kbd>/</kbd> | Search |
| <kbd>?</kbd> | Show or hide all shortcuts |

Compare has a few keys of its own: see [Comparing Versions](./compare.md#keyboard-shortcuts).

## Zoom and pan

On a desktop, look closer at any video or still, in Deliver and on Review Links:

| Do this | To |
| --- | --- |
| <kbd>+</kbd> / <kbd>-</kbd> | Step through 100, 150, 200, 300 and 400 % |
| <kbd>0</kbd> or <kbd>T</kbd> | Fit the picture again |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + scroll wheel (or trackpad pinch) | Zoom smoothly around the pointer |
| Drag the zoomed picture | Move it around (a click without moving still plays or pauses) |
| Zoom bar in the picture's top corner | **−** / **+**, click the percentage to fit |

![Zoomed picture with the zoom bar](../screenshots/guide/zoom-pan.png "Zoomed in to 200 %, with the zoom bar top right")

- Drawings land exactly where you draw, also when zoomed in.
- On a phone, pinch to zoom.
- Compare does not zoom the picture.

## Leaving Comments and Drawings

1. Scrub or step to the exact **Frame**, or mark a **Range** with <kbd>I</kbd> and <kbd>O</kbd> (or click **About the whole Asset** for general Comments without a Frame).
2. Optional: click **Draw on the picture** to draw with pen, arrow or box directly on the Frame.
3. Optional: click **Attach files** to add up to 5 files (20 MB per person and Version by default).
4. Optional: type `@` to **Mention** a team Member, or switch on **[Internal](./internal-comments.md)** to keep the Comment hidden from Reviewers.
5. Type your Comment in **Leave a Comment…** and press <kbd>Enter</kbd> to send.

![Drawing on a Frame](../screenshots/guide/anim-drawing.gif "Drawing directly on a Frame")

### Every Drawing on the Frame

- The picture shows the Drawings of **every Comment on the current Frame** (or on a Range around it) together; on a still, those of every Comment.
- Select a Comment: its Drawing lies on top, the others step back to 45 % opacity.
- The picture follows the Comment list: what its filter or search hides stays off. Drawings of resolved Comments show only when selected, or with the list's **Resolved** filter.

### Working with existing feedback


- **Reply & React:** Reply under any Comment or add a quick Reaction emoji.
- **Resolve:** Members with **Manage** click **Mark as resolved** once a Comment is handled.
- **Direct link:** Open a Comment's **⋯** menu and click **Copy link** to link straight to that Comment and its Frame.
- **Filter & search:** Filter by unresolved, internal or author, or search across all Projects including Comment text.

## Excerpts and their Source

A concert is reviewed as one long Asset; later a single piece cut from the same recording is delivered on its own. Link the piece to the concert, and Members see the Comments of both, each at its place on the other. The piece is an **Excerpt**, the Version it was cut from its **Source**.

Both files have to carry their start on the same timeline, such as a Broadcast WAV's time reference or a video's start timecode. If one of them has none, the link stays, and a notice says that the other side's Comments have no place here. Stills cannot be linked.

**To link them** you need **Manage** on both Assets:

1. Open the piece in the Review view and click the chain icon (**Source and Excerpts**). On a phone held upright, the entries are in the **⋯** menu.
2. Click **Excerpt of another Asset…**, pick the Asset it was cut from and click **Take as Source**. Deliver takes that Asset's newest Version.

The same menu opens the Source or an Excerpt. **Remove the Source**, or **Remove the link to …** on the Source, takes the link away; **Manage** on the Asset you do it from is enough.

- **From the other side:** Such a Comment says **From … v2**, with the Asset and Version it belongs to; click that to open it there. Replies and Reactions go into the one thread, on whichever side you write them.
- **Resolved per Asset:** Resolving a Comment on the Excerpt leaves it open on the Source, where it says **Resolved in …**, and the other way round.
- **Members only:** You see only the Comments of Versions you may open. Reviewers on a Review Link see each Asset's own Comments alone.
- **New Versions:** The link belongs to one Version, so link a new Version of the Excerpt again.
- **Not shown across:** Comments **About the whole Asset** stay on their own side, and Compare shows a Version's own Comments alone.

## Approvals and Due Dates

1. Click **Approve** in the Review view.
2. Choose **Approve this Version**, **Request changes**, or **Take my decision back**.

![Approval menu](../screenshots/guide/approval-menu.png "Approval menu")

- **Who can approve:** Members with **Approve**, and Reviewers whose Review Link allows comments.
- **Due Dates:** A Member with **Manage** can set a **Due Date** on an Asset. Members receive automatic reminders the day before and on the day, unless the newest Version is approved with nobody requesting changes.

## Saving a Frame as PNG

When you have download permission, press <kbd>Shift</kbd>+<kbd>S</kbd> or click **Download the Frame as PNG** in the player controls:

- Deliver saves the Frame at **full original resolution** — taken by server `ffmpeg` on local, unencrypted storage, or read directly from a browser-playable original.
- Only when neither the server nor the browser can read the original does Deliver fall back to the size of the Proxy currently playing.

## Choosing the Poster Frame

A video that opens on black, a slate or a fade shows exactly that on its card. Members with **Manage** pick a better picture:

1. Step to the Frame you want.
2. Click the Poster Frame button next to **Download the Frame as PNG** (on a phone: the **⋯** menu → **Make the Frame the Poster Frame**).
3. Once set, clicking that button opens a menu with **Make the Frame the Poster Frame** (to replace it) and **Reset the Poster Frame** (to go back to Nextcloud's own preview).

- Shows on Asset cards, in the list view, the Version Stack, on the Project tile and on Review Links.
- Works without ffmpeg on the server: the browser takes the picture.
- Writing the file again drops the Poster Frame; making derived media again keeps it.

## Exporting markers to your edit

Members with **Manage** can export a Version's Comments as timeline markers:

1. Click **Export** in the Review view.
2. Optional: tick any of the switches:
   - **Unresolved only**
   - **Timecode from 00:00:00:00**
   - **Without Internal Comments** (off by default)
3. Pick your target format:

![Export menu](../screenshots/guide/export-menu.png "Export menu for video editing software")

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
> Comments marked **About the whole Asset** have no Frame and are skipped by marker exports. Exports include [Internal Comments](./internal-comments.md), as they are for Members only; tick **Without Internal Comments** for a file you pass on. On an [Excerpt or its Source](#excerpts-and-their-source), the other side's Comments shown there go in too, each naming the Asset and Version it is from.

## Printing a Review Record

![Printable Review Record](../screenshots/record.png "Printable Review Record")

1. Click **Print Review Record** in the Review view (or in an Asset's menu).
2. Click **Print or save as PDF**.

- Includes Comments, Replies, Approvals and a Frame still with any Drawings.
- On an Excerpt or its Source, includes the other side's Comments shown there, each marked with the Asset and Version it is from.
- Available to Members only; generated live in your browser and never stored on the server.
