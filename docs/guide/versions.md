# Versions

An Asset keeps every file you deliver for it as a **Version**. Together they form its **Version Stack**, the highest Version Number on top. Comments and Approvals belong to one Version and stay with it when the next one arrives.

A Version Stack holds one kind of media: video, audio or stills. The file format may change from one Version to the next, for example from MOV to MP4.

## Adding a Version

You need **Manage** on the Asset and write access to the file or folder in Files.

| Where the new file is | What to do |
| --- | --- |
| On your computer | Open the Asset's menu (**⋯**) and click **Upload a new Version**. It is saved next to the newest Version and gets the next Version Number |
| On your computer, several uploads or a sync client | Name the file `…_v2`, `…_v3` and so on, and Deliver [stacks it by its name](#stacking-by-name) |
| In the Project's folder, listed under **Not up for review** | Open its menu (**⋯**), click **Add as a new Version of…** and pick the Asset |

On a desktop you can also drop a file into the **Manage Versions** dialog.

## Stacking by name

A new file whose name ends in a Version Number joins the Asset with the same name: `cut_v3.mp4` becomes Version 3 of `cut`. `cut-v3`, `cut v03` and `cutV3` work as well. This happens when a file is uploaded in Deliver, added for review or picked up by **Auto Intake**, and only if:

- both files are in the same folder and the same Project,
- both are the same kind of media, and
- exactly one Asset there has that name.

If the Version Number is taken, the file gets the next free one. Renaming a file later never changes a Version Stack.

**To check an automatic stack:** The card says **Stacked automatically, going by its name**. Click **Manage Versions**, then **Keep** if it is right, or **Undo** to make the file an Asset of its own.

![Asset card that says Stacked automatically, going by its name](../screenshots/guide/stacked-automatically.png "Version 3 joined this Asset by its name")

**When Deliver leaves the choice to you:** If more than one Asset fits, the new file becomes an Asset of its own, and its card offers **Stack as a Version of:** with the Assets it could join. Click one to stack it there. The card offers the same after **Undo**; ignore it if the file is to stay an Asset of its own.

![Asset card with Stack as a Version of and two Assets to choose from](../screenshots/guide/stack-as-version-of.png "Two Assets have the name, so the new file asks which one it belongs to")

## Managing the Version Stack

Open an Asset's menu (**⋯**) and click **Manage Versions**. Click a Version to open it, or use its own **⋯** menu:

- **Version Number:** Type a whole number from 1 up and press <kbd>Enter</kbd>. Each number exists once in a Version Stack. The highest one is the newest Version, so a new number can change which Version the Project shows on the card.
- **Unstack into its own Asset:** Takes the Version out of the Version Stack. Its file, Comments and Approvals stay with it.
- **Regenerate derived media:** Deletes its Proxy (an uploaded one too), Thumbnail Strip and Waveform and makes them again. On a server without ffmpeg your browser has to make them: click **Make missing derived media in this browser** in the same menu afterwards.

![Manage Versions dialog with the menu of a Version open](../screenshots/guide/manage-versions.png "The Version Stack in Manage Versions, with the menu of Version 2")

A Version marked **Missing** has its file in the trash of Files. Its Comments are still there; see [Deleting files in Nextcloud Files](./deleting.md#deleting-files-in-nextcloud-files).

## Older Versions in the Review view

- **Switch:** Pick another Version in the Version picker above the player.
- **Compare:** Click **Compare with another Version** to play two of them in step, see [Comparing Versions](./compare.md).
- **Comment on older Versions:** Members can while **Members may comment on older Versions** is on in the Project settings. For Reviewers, each Review Link has [its own setting](./review-links.md#link-permissions).

![Version picker in the Review view](../screenshots/guide/version-picker.png "The Version picker in the Review view")
