# Deliver and Files

Your media stays in Nextcloud Files. Deliver stores only the review layer around it — Comments, Drawings, Approvals, Review Links and playback Proxies.

## What Deliver does to your files

| Action in Deliver | Effect in Nextcloud Files |
| --- | --- |
| Create a Project, enable a file, remove an Asset | Nothing — files are never moved, copied or deleted |
| Upload a new file or Version | Writes the file into Files; existing files are never overwritten |
| Rename a file | Renames the file in Files |
| **Delete** an Asset | Moves its files to the Files trash |
| **Delete** or **Archive** a Project | Leaves files untouched unless you switch on moving them to the Files trash |

- **Name clashes:** Uploading a new Version never overwrites an existing file (`mix.mp3` becomes `mix_v2.mp3`). Other uploads with a taken name ask you to adjust the name and click **Rename and upload**.
- **Normal Files actions:** Moving, renaming or sharing a file in Files works as usual — Deliver follows automatically.
- **Temporary hidden files:** Proxies, Scrub Proxies and Captions uploaded from your browser pass briefly through hidden files (`.deliver-proxy-…`, `.deliver-scrub-…`, `.deliver-captions-…`) that Deliver imports and removes right away.

## Locked files

Deliver **locks** any file that has Comments or Approvals so nothing outside Deliver (including sync clients) overwrites, renames or deletes it by accident.

- **In Files:** The file appears as locked by Deliver; the file's owner can lift the lock there at any time.
- **In Deliver:** Replacing, renaming and deleting through Deliver continue to work normally.
- **Turning locks off:** A Member with **Manage** can disable file locking in the Project's settings.
- **If overwritten anyway:** Without a lock, existing Comments stay attached, are marked as made before the overwrite, and Project Members are notified.

![Locked file in Nextcloud Files sidebar](../screenshots/guide/files-sidebar.png "Locked file in the Files sidebar")

## Derived media from your browser

![Uploads in Deliver](../screenshots/uploads.png "Background uploads and processing")

When the server has no ffmpeg, your browser generates playback media over **HTTPS** instead.

### When uploading a video

1. Upload the video in Deliver (or in Files into a Folder Project with Auto Intake).
2. Keep the browser tab open until processing finishes: your browser creates the Thumbnail Strip, Waveform, Scrub Proxy, and (if needed) a Proxy in one pass.

### When a video arrived another way (e.g. sync client)

1. Open the Asset card's menu (**⋯**) as a Member with **Manage**.
2. Click **Make missing derived media in this browser** and keep the tab open until it finishes.
3. Once everything is generated, the menu entry disappears. If your browser cannot decode or encode what is missing, the entry explains why (if only the Scrub Proxy is missing and cannot be made, the entry is hidden).

## A Proxy of your own

If you already rendered a Proxy in your editing software, a Member with **Manage** can upload it instead of waiting for Deliver or the browser to make one.

1. Open the Asset card's menu (**⋯**) and click **Upload Proxy…**.
2. Pick your rendered MP4 file. Without ffmpeg on the server, keep the tab open a moment longer so your browser can generate the Thumbnail Strip, Waveform and Scrub Proxy from it.
3. To remove it later, click **Remove Proxy** in the same menu (**Regenerate derived media** or overwriting the file drops it too).

![Asset menu](../screenshots/guide/asset-menu.png "Asset menu")

**Requirements for custom Proxies:**

- Browser-playable H.264/AAC MP4 (with audio if the original has audio).
- Exact same Frames and frame rate as the original.
- At or below the admin's Proxy resolution and Proxy bitrate threshold.
- Only needed for videos that require a Proxy (files that play directly take none).
- Stored in Deliver's app data, not your folder — naming a file `cut.proxy.mp4` has no special effect.

## Files you may not share

A Review Link only shows files its creator is allowed to share in Files.

- Files shared with you **without resharing**, or on external storage without **Enable sharing**, stay visible in your Project but do not appear on your Review Links.
- Affected Assets display **Not on your Review Links**, and the Project shows a count of them.

## One file, one Version, one Project

- **No duplicates:** A file is at most one **Version** in one Project (or in **No Project**) — never in two Projects at once.
- **Moves & renames:** Moving or renaming a file in Files keeps its Version, Project and Comments intact.
- **Membership:** Anyone who can open a file in Files is automatically a **Member** of its Project.
- **Delivered by:** Each Version records who uploaded, synced or enabled it (informational only; grants no extra rights).
- **Auto Intake:** A **Folder Project** automatically picks up every media file in its folder, except files held by another Project or manually removed from review there.

## Access levels

What a Member can do in a Project is controlled by their **Access level** plus two optional switches. Defaults come from Files permissions, and a Member with **Manage** can adjust them in the Project's settings.

| Level / Switch | Default from Files | What it allows |
| --- | --- | --- |
| **None** | — | Hides the Project completely (no listing, notifications or mentions) |
| **View** | — | Watch Versions and read Comments |
| **Comment** | Read access | View, plus write Comments, Replies and Reactions |
| **Manage** | Write access | Comment, plus stack/number Versions, resolve/delete any Comment, export, and change Project settings & Members |
| **Share** *(switch)* | Project owner only | Create and manage Review Links and Reviewers (requires reshare permission in Files) |
| **Approve** *(switch)* | Manage only | Approve Versions or request changes (available from Comment up) |

- Changing or deleting an actual file always requires **write access in Files**, even with **Manage**.
- On a Project without a folder, Project settings and Members are managed by its creator and anyone granted **Manage**; write access to a specific file still lets a Member manage that Asset.

![Project members and access levels](../screenshots/guide/access-levels.png "Project members and access levels")
