# Deliver and Files

Your media stays in Files. Deliver keeps the review around it: Comments, Drawings, Approvals, Review Links and the Proxies it makes for playback.

## What Deliver does to your files

- Making a **Project**, enabling a file for review, deleting a Project or removing an **Asset** never moves, copies or deletes a file, unless you switch on that a deleted Project's files go to the trash too.
- Deliver changes a file only when you ask it to in Deliver: uploading puts new files into Files, renaming a file renames it there, and **Delete** on an Asset moves its files to the trash of Files.
- A new Version uploaded in Deliver never overwrites a file: where its name is taken, it gets its Version Number, `mix.mp3` becoming `mix_v2.mp3`, or the next number whose name is free. Any other upload whose name is taken is refused, and you rename it right there: in the Uploads dialog or the card in the corner, change the suggested name if you like and press **Rename and upload**.
- When your browser makes a Proxy, or you upload one of your own, it goes up as a hidden file `.deliver-proxy-…` next to the video, which Deliver takes in and removes; a Scrub Proxy from your browser as `.deliver-scrub-…`. Captions go up the same way, as `.deliver-captions-…`.
- Whatever you do in Files works as always: sharing, moving, renaming, deleting. Deliver follows.

## Locked files

A file with Comments or Approvals is the exception: Deliver **locks** it, so that nobody overwrites, renames or deletes it outside Deliver by accident, a sync client included. Files shows it as locked by Deliver. Replacing, renaming and deleting through Deliver still work, and whoever owns the file can lift the lock in Files. A Member with **Manage** can switch the lock off for a Project.

Where a file in review is overwritten anyway, without the lock, its Comments stay and are marked as made before the overwrite, and the Project's Members are notified.

## Derived media from your browser

![Uploads in Deliver: each file with its progress, and what the browser makes of it while it uploads](../screenshots/uploads.png "Uploads go on in the background and show what is still being made.")

Where the server has no ffmpeg, the browser that uploads a video makes its Thumbnail Strip, its Waveform and its Scrub Proxy while it uploads, and its Proxy where it needs one, in Deliver and in the Files app into a Folder Project with Auto Intake. Keep the tab open until it is done.

A video that came another way, from a sync client for instance, lacks them. A Member with **Manage** finds **Make missing derived media in this browser** in its Asset card's menu: the browser makes everything the Version lacks in one go, from its Proxy where it has one, else from the original. Where your browser cannot, the entry says why; where only the Scrub Proxy is missing and your browser cannot make one, the entry is left out. Once nothing is missing, it is gone.

## A Proxy of your own

- A video that browsers do not play, or one above the Proxy bitrate threshold, gets a **Proxy** to play from. If you rendered one yourself in your editing software, a Member with **Manage** can use it instead: **Upload Proxy…** in the Asset card's menu.
- It has to fit the Version: an H.264/AAC MP4 that browsers play, with sound where the original has it, the same Frames at the same frame rate, at most the Proxy resolution and below the Proxy bitrate threshold. Deliver says why when it does not take it. A video that plays as it is takes none.
- Your Proxy replaces one Deliver made, and Deliver makes none while yours is there. It plays as **Proxy** in the player's quality menu.
- Without ffmpeg on the server, your browser makes the Thumbnail Strip, the Waveform and the Scrub Proxy from your Proxy right after it is taken, so keep the tab open a moment longer.
- **Remove Proxy** in the same menu takes it away; then Deliver makes one again, or, without ffmpeg on the server, offers **Make missing derived media in this browser**. **Regenerate** and a file written again drop it too.
- The Proxy is kept with Deliver's other Proxies, not in your folder, so naming a file `cut.proxy.mp4` makes it nothing special.

## Files you may not share

A Review Link shows only the files whoever made it may share in Files. A file shared with you without resharing, or one on an external storage whose admin has not switched on "Enable sharing", stays in your Project but off your Review Links: its Asset card says **Not on your Review Links**, and the Project says how many such Assets it has.

## One file, one Version, one Project

- A file is one **Version** at most, and it belongs to one Project at most, or to **No Project**. The same file cannot be reviewed in two Projects.
- A file keeps its Version and its Project wherever you move it and whatever you rename it to, so reorganising folders loses nothing.
- Who sees a Version's review follows the file: whoever can open the file in Files is a **Member** of its Project.
- Each Version shows who **delivered** it: who uploaded or synced the file, or enabled it for review. Delivering gives no rights; in a shared folder every file belongs to the folder's owner, whoever brought it.
- **Auto Intake** of a **Folder Project** takes in every media file in its folder, except files another Project holds and files a Member removed from review there.

## Access levels

What a Member may do in a Project is their **Access level** there: **None** (does not see the Project), **View**, **Comment** or **Manage**, with the switches **Share** (Review Links and Reviewers) and **Approve**. It starts from Files, read access giving Comment and write access giving Manage, and a Member with Manage can set it higher or lower in the Project's settings. Changing a file itself still needs write access in Files.

On a Project without a folder, the Project's own settings and Members stay with whoever made it and with those a Member with Manage set, while write access to a file still lets a Member manage that Asset.
