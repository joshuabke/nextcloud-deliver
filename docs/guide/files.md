# Deliver and Files

Your media stays in Nextcloud Files. Deliver stores only the review layer around it — Comments, Drawings, Approvals, Review Links and playback Proxies.

## How Deliver works with Nextcloud Files

| Action in Deliver | Effect in Nextcloud Files |
| --- | --- |
| Create a Project, enable a file, remove an Asset | Nothing — files are never moved, copied or deleted |
| Upload a new file or Version | Writes the file into Files; existing files are never overwritten |
| Rename a file | Renames the file in Files |
| **Delete** an Asset | Moves its files to the Files trash |
| **Delete Project** or **Archive Project** | Leaves files untouched unless you switch on moving them to the Files trash |

- **Name clashes:** Uploading a new Version never overwrites an existing file (`mix.mp3` becomes `mix_v2.mp3`). Other uploads with a taken name ask you to adjust the name and click **Rename and upload**.
- **Normal Files actions:** Moving, renaming or sharing a file in Files works as usual — Deliver follows automatically.
- **Temporary hidden files:** Proxies, Scrub Proxies and Captions uploaded from your browser pass briefly through hidden files (`.deliver-proxy-…`, `.deliver-scrub-…`, `.deliver-captions-…`) that Deliver imports and removes right away.

## File locks

Deliver **locks** any file that has Comments or Approvals so nothing outside Deliver (including sync clients) overwrites, renames or deletes it by accident.

- **In Files:** The file appears as locked by Deliver; the file's owner can lift the lock there at any time.
- **In Deliver:** Replacing, renaming and deleting through Deliver continue to work normally.
- **Turning locks off:** A Member with **Manage** can disable file locking in **Project settings**.
- **If overwritten anyway:** Without a lock, existing Comments stay attached, are marked as made before the overwrite, and Project Members are notified.

![Deliver tab in the Files sidebar](../screenshots/guide/files-sidebar.png "The Deliver tab in the Files sidebar, with the file's Review Links")

## The Deliver tab in Files

Open a file's or folder's sidebar in Files and pick the **Deliver** tab:

- **Enable & open:** switch **Review in Deliver** on or off for a file, assign it to a Project (or **Make this folder a Project** for a folder), and jump straight in with **Open in Deliver**.
- **Review Links:** the Project's links in short rows (live, paused or expired, what it shows, Reviewers, **Copy link**). Click a row for the [Review Link dialog](./review-links.md#creating-and-managing-links), **Create Review Link** for a new one, or **Add** the file to an existing link.

## Browser processing without ffmpeg

![Uploads in Deliver](../screenshots/uploads.png "Background uploads and processing")

When the server has no ffmpeg, your browser generates playback media over **HTTPS** instead.

### When uploading a video

1. Upload the video in Deliver (or in Files into a Folder Project with Auto Intake).
2. Keep the browser tab open until processing finishes: your browser creates the Thumbnail Strip, Waveform, Scrub Proxy, and (if needed) a Proxy in one pass.

### When a video arrived another way (e.g. sync client)

1. Open the Asset card's menu (**⋯**) as a Member with **Manage**.
2. Click **Make missing derived media in this browser** and keep the tab open until it finishes.
3. For an older Version, click **Manage Versions** instead and use the same entry in that Version's **⋯** menu.
4. For several Assets at once, tick them and use the same entry in the menu of one of them. While your browser is still checking which it can convert, the entry says so; if you click before all are checked, those it leaves out stay ticked.
5. Once everything is generated, the menu entry disappears. If your browser cannot decode or encode what is missing, the entry explains why (if only the Scrub Proxy is missing and cannot be made, the entry is hidden).

### Proxies from before Deliver 0.26

Proxies a browser made with an earlier version of Deliver can show the next picture on some Frames, so a Comment may point one Frame too early. Deliver cannot tell which of them are wrong. A Member with **Manage** who opens a Project with such Proxies sees how many videos are affected and decides:

- **Make them again**: with ffmpeg the server does it in the background; without it your browser does, one video after the other, while the tab stays open. Each old Proxy plays until its new one is there. **Stop** at any time leaves the rest as they are.
- **Leave them as they are**: nobody is asked again in this Project. To do it later, open the Project's menu in the Project list and click **Make old Proxies again…**.

## Uploading your own Proxy

If you already rendered a Proxy in your editing software, a Member with **Manage** can upload it instead of waiting for Deliver or the browser to make one.

1. Open the Asset card's menu (**⋯**) and click **Upload Proxy…** (under the Versions and media group).
2. Pick your rendered MP4 file. Without ffmpeg on the server, keep the tab open a moment longer so your browser can generate the Thumbnail Strip, Waveform and Scrub Proxy from it.
3. To remove it later, click **Remove Proxy** in the same menu (**Regenerate derived media** or overwriting the file drops it too).

## The Asset menu

Each Asset's **⋯** menu (a sheet on a phone) is grouped, with a line between groups:

| Group | Entries |
| --- | --- |
| Open | **Open**, **Compare with the Version before** |
| Review and share | **New Review Link**, **Add to a Review Link…**, **Set a Due Date**, **Print Review Record** |
| Versions and media | **Upload a new Version**, [**Manage Versions**](./versions.md#managing-the-version-stack), **Upload Proxy…** / **Remove Proxy**, **Add Captions…**, making missing derived media |
| File | **Download**, **Rename…**, **Show in Files**, **Move to Project…**, **Select** |
| Remove or delete | **Remove from Project** — *Deletes the Comments, keeps the files*; **Delete** — *Moves the files to the trash; restore from Deleted Assets* |

Entries show only where they apply and you have the rights. See [Deleting and archiving](./deleting.md) for what Remove and Delete do.

![Asset menu](../screenshots/guide/asset-menu.png "The grouped Asset menu")

**Requirements for custom Proxies:**

- Browser-playable H.264/AAC MP4 (with audio if the original has audio).
- Exact same Frames and frame rate as the original.
- At or below the admin's Proxy resolution and Proxy bitrate threshold.
- Only needed for videos that require a Proxy (files that play directly take none).
- Stored in Deliver's app data, not your folder — naming a file `cut.proxy.mp4` has no special effect.

## Projects, Assets and Versions

- **One file, one Project:** A file is at most one **Version** in one Project (or in **No Project**) — never in two Projects at once.
- **Moves & renames:** Moving or renaming a file in Files keeps its Version, Project and Comments intact.
- **Delivered by:** Each Version records who uploaded, synced or enabled it (informational only; grants no extra rights).
- **Auto Intake:** A **Folder Project** automatically picks up every media file in its folder, except files held by another Project or manually removed from review there.

For team access, Access levels and external sharing rules, see [Permissions and team access](./permissions.md).
