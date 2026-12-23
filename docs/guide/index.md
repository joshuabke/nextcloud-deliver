# Getting started

Deliver reviews the video, audio and stills in your Nextcloud right where they live in Files. Follow these five steps to take media from upload to client Approval and back into your editing or audio software.

Bold words match the Deliver interface (defined in the [glossary](../../CONTEXT.md)).

![Project overview](../screenshots/guide/project-clean.png "Project overview")

## 1. Create a Project

A **Project** groups the Assets you review together. Pick one of two ways to start:

1. **New empty Project:** Open Deliver and click **New Project**. Give it a name — Deliver creates a matching folder in Files unless you turn that off.
2. **Existing folder:** Click **Project from a folder** in Deliver, or open a folder's sidebar in Files → **Deliver** tab → **Make this folder a Project**.

![New Project and Project from a folder buttons](../screenshots/guide/new-project.png "Creating a new Project")

> [!TIP]
> A **Folder Project** turns on **Auto Intake** by default: every media file already in that folder — or added later — becomes an Asset automatically.

## 2. Upload files and Versions

1. Drag media files onto your Project in Deliver, or click **Upload**.
2. To add a new **Version** of the same Asset, either:
   - Name files `…_v1`, `…_v2` so Deliver stacks them as Versions automatically, or
   - Open an Asset's menu (**⋯**) and click **Upload a new Version**.

See [Versions](./versions.md) for stacking, renumbering and undoing.

![Asset menu with Upload a new Version](../screenshots/guide/asset-menu.png "Asset menu")

> [!NOTE]
> If your server has no ffmpeg, upload through Deliver rather than a sync client. Your browser then creates the Proxy, Thumbnail Strip, Waveform and Scrub Proxy during upload ([browser processing without ffmpeg](./files.md#browser-processing-without-ffmpeg)).

## 3. Review and comment

Open an Asset to enter the Review view:

1. Play with <kbd>Space</kbd> (or <kbd>J</kbd>/<kbd>K</kbd>/<kbd>L</kbd>) and step Frame by Frame with <kbd>←</kbd> / <kbd>→</kbd>.
2. Press <kbd>C</kbd> to comment on the current Frame, or <kbd>I</kbd> and <kbd>O</kbd> to mark a **Range**.
3. Click the pencil icon (**Draw on the picture**) to draw directly on the Frame.
4. Type `@` to mention a team Member, or switch on **Internal** for Comments clients should not see.
5. Press <kbd>?</kbd> for every keyboard shortcut; <kbd>+</kbd> and <kbd>-</kbd> zoom into the picture.

See [Reviewing & exporting](./reviewing.md) for all shortcuts, filters and Drawings.

![Drawing on a video Frame](../screenshots/guide/anim-drawing.gif "Drawing directly on a Frame")

## 4. Share with a client

Clients review in their browser — no Nextcloud account needed:

1. Click **+** (**Create Review Link**) next to **Links** in the Project navigation, **New Review Link** in an Asset's **⋯** menu, or **Share** → **Create Review Link** in the Review view.
2. On the **Settings** tab, choose whether to share the whole Project or only selected Assets.
3. Optional: set a **Password**, **Expiry date**, **Watermark** or download toggle.
4. Click **Copy link** — or open the **Reviewers** tab and **Invite a Reviewer** to send one person their own **Personal Link** by email.

See [Review Links](./review-links.md) for Branding, permissions and activity tracking.

![Review Link settings](../screenshots/guide/link-settings.png "Review Link settings")

## 5. Approve and export to your edit

1. **Approve:** Members with **Approve** — and Reviewers on a link that allows comments — open **Approve** and choose **Approve this Version** or **Request changes**.
2. **Export markers:** Click **Export** in the Review view to download markers for DaVinci Resolve, Premiere Pro, Final Cut Pro, REAPER, Ableton Live, MIDI, WAV or CSV (tick **Without Internal Comments** for a file you pass on).
3. **Print or save PDF:** Click **Print Review Record** for a printable summary with a still of every commented Frame.
4. **Wrap up:** Set a **Due Date** for automatic reminders while an Asset is in review, and [archive the Project](./deleting.md#archived-projects) once it is done.

![Marker export menu](../screenshots/guide/export-menu.png "Exporting Comments as timeline markers")

## Where to go next

| What you want to do | Read |
| --- | --- |
| Learn shortcuts, zoom, Drawings, Poster Frames, Approvals and NLE exports | [Reviewing & exporting](./reviewing.md) |
| Link a piece to the recording it was cut from | [Excerpts and their Source](./reviewing.md#excerpts-and-their-source) |
| Understand file locks and browser Proxies | [Deliver and Files](./files.md) |
| Manage team Access levels, Share and Approve rights | [Permissions & team access](./permissions.md) |
| Customize client links, Branding and email Digests | [Review Links](./review-links.md) |
| Send clients a one-page guide | [For Reviewers](./for-reviewers.md) |
| Stack, renumber or unstack Versions | [Versions](./versions.md) |
| Compare two Versions side by side, by wipe or A/B | [Comparing Versions](./compare.md) |
| See what Deliver notifies you about, mute a Project, find Unseen Comments | [Notifications and Unseen Comments](./notifications.md) |
| Navigate audio Waveforms | [Reviewing audio](./audio.md) |
| Check quick answers to common questions | [FAQ](./faq.md) |
