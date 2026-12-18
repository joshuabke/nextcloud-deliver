# Using Deliver

How Deliver behaves for the Members who review with it. The words in bold are the ones Deliver uses in its interface; the [glossary](../CONTEXT.md) defines them.

## Deliver and Files

Your media stays in Files. Deliver keeps the review around it: Comments, Drawings, Approvals, Review Links and the Proxies it makes for playback.

### What Deliver does to your files

- Making a **Project**, enabling a file for review, deleting a Project or removing an **Asset** never moves, copies or deletes a file, unless you switch on that a deleted Project's files go to the trash too.
- Deliver changes a file only when you ask it to in Deliver: uploading puts new files into Files, renaming a file renames it there, and **Delete** on an Asset moves its files to the trash of Files.
- A new Version uploaded in Deliver never overwrites a file: where its name is taken, it gets its Version Number, `mix.mp3` becoming `mix_v2.mp3`, or the next number whose name is free. Any other upload whose name is taken is refused, and you rename it right there: in the Uploads dialog or the card in the corner, change the suggested name if you like and press **Rename and upload**.
- When your browser makes a Proxy, or you upload one of your own, it goes up as a hidden file `.deliver-proxy-…` next to the video, which Deliver takes in and removes; a Scrub Proxy from your browser as `.deliver-scrub-…`. Captions go up the same way, as `.deliver-captions-…`.
- Whatever you do in Files works as always: sharing, moving, renaming, deleting. Deliver follows.
- Except for a file with Comments or Approvals: Deliver **locks** it, so that nobody overwrites, renames or deletes it outside Deliver by accident, a sync client included. Files shows it as locked by Deliver. Replacing, renaming and deleting through Deliver still work, and whoever owns the file can lift the lock in Files. A Member with **Manage** can switch the lock off for a Project.
- Where a file in review is overwritten anyway, without the lock, its Comments stay and are marked as made before the overwrite, and the Project's Members are notified.

### Derived media from your browser

- Where the server has no ffmpeg, the browser that uploads a video makes its Thumbnail Strip, its Waveform and its Scrub Proxy while it uploads, and its Proxy where it needs one, in Deliver and in the Files app into a Folder Project with Auto Intake. Keep the tab open until it is done.
- A video that came another way, from a sync client for instance, lacks them. A Member with **Manage** finds **Make missing derived media in this browser** in its Asset card's menu: the browser makes everything the Version lacks in one go, from its Proxy where it has one, else from the original. Where your browser cannot, the entry says why; where only the Scrub Proxy is missing and your browser cannot make one, the entry is left out. Once nothing is missing, it is gone.

### A Proxy of your own

- A video that browsers do not play, or one above the Proxy bitrate threshold, gets a **Proxy** to play from. If you rendered one yourself in your editing software, a Member with **Manage** can use it instead: **Upload Proxy…** in the Asset card's menu.
- It has to fit the Version: an H.264/AAC MP4 that browsers play, with sound where the original has it, the same Frames at the same frame rate, at most the Proxy resolution and below the Proxy bitrate threshold. Deliver says why when it does not take it. A video that plays as it is takes none.
- Your Proxy replaces one Deliver made, and Deliver makes none while yours is there. It plays as **Proxy** in the player's quality menu.
- Without ffmpeg on the server, your browser makes the Thumbnail Strip, the Waveform and the Scrub Proxy from your Proxy right after it is taken, so keep the tab open a moment longer.
- **Remove Proxy** in the same menu takes it away; then Deliver makes one again, or, without ffmpeg on the server, offers **Make missing derived media in this browser**. **Regenerate** and a file written again drop it too.
- The Proxy is kept with Deliver's other Proxies, not in your folder, so naming a file `cut.proxy.mp4` makes it nothing special.

### Files you may not share

A Review Link shows only the files whoever made it may share in Files. A file shared with you without resharing, or one on an external storage whose admin has not switched on "Enable sharing", stays in your Project but off your Review Links: its Asset card says **Not on your Review Links**, and the Project says how many such Assets it has.

### One file, one Version, one Project

- A file is one **Version** at most, and it belongs to one Project at most, or to **No Project**. The same file cannot be reviewed in two Projects.
- A file keeps its Version and its Project wherever you move it and whatever you rename it to, so reorganising folders loses nothing.
- Who sees a Version's review follows the file: whoever can open the file in Files is a **Member** of its Project.
- What a Member may do there is their **Access level** in the Project: **None** (does not see the Project), **View**, **Comment** or **Manage**, with the switches **Share** (Review Links and Reviewers) and **Approve**. It starts from Files, read access giving Comment and write access giving Manage, and a Member with Manage can set it higher or lower in the Project's settings. Changing a file itself still needs write access in Files. On a Project without a folder, the Project's own settings and Members stay with whoever made it and with those a Member with Manage set, while write access to a file still lets a Member manage that Asset.
- Each Version shows who **delivered** it: who uploaded or synced the file, or enabled it for review. Delivering gives no rights; in a shared folder every file belongs to the folder's owner, whoever brought it.
- **Auto Intake** of a **Folder Project** takes in every media file in its folder, except files another Project holds and files a Member removed from review there.

### When files go to the trash or are deleted for good

- A file in the trash of Files makes its Version **Missing**. Its Comments stay, and restoring the file in Files brings the Version back.
- A file deleted for good, from the trash or by emptying it, takes its Version and all of its Comments along. This holds in every Project but a deleted or archived one, and for every Asset but a deleted one: there the Version stays, Missing, with its Comments, and so it stays once the Project or Asset is restored or taken out of the archive.
- A Folder Project whose folder is deleted for good keeps its Assets, without a folder and without Auto Intake.

### Deleted Projects

- Deleting a Project moves it to **Deleted Projects**, at the end of the Project list. It stays there for 30 days, or as many as your admin set. Its locks are lifted meanwhile, so that its files can go to the trash; restoring it locks them again.
- A switch in the question before sends the files of its Versions to the trash of Files with it; it is off at first. What else lies in its folder stays, and so do files you may not delete, which it names. Restoring the Project does not bring the files back: restore them from the trash of Files. Should Files delete them from its trash first, their Comments stay all the same.
- Whoever may change the Project sees it there: its Members with Manage. Once its folder is out of reach, as in the trash of Files, whoever deleted it. From there it is restored with all of its review, Versions whose files are gone as Missing, its Review Links as they were, or deleted for good at once.
- A Project cannot be deleted while it holds an Asset you may not change; Deliver names those you can open and counts the others. Move them to another Project or remove them first, or ask whoever can.
- While deleted, a Project still holds its files: no other Project and no Auto Intake takes them. Its Review Links are closed, and nobody is notified about it. Making its folder a Project again, or enabling one of its files, offers whoever may change the Project to restore it, or to delete it for good and start afresh.
- Deleted for good, when its time is up or by hand, everything of the Project goes: Assets, Versions, Comments, Approvals, Drawings, attachments, Proxies, Review Links and its Reviewers. The files stay where they are in Files. A Reviewer whose Comments live on in another Project, on an Asset moved there, keeps their name there. To keep the people you worked with, save them to your address book from their menu.

### Deleted Assets

- **Delete** on an Asset moves its files to the trash of Files and the Asset with its Comments, Drawings and Approvals to **Deleted Assets** of its Project, reached at the end of the Project's Assets, right where you deleted it, and from the Project's menu in the Project list. It stays there as long as Deleted Projects do. **Remove** takes an Asset out of Deliver without touching its files, and deletes its review at once.
- Whoever manages the Project restores it there, in No Project whoever enabled it: it comes back to its Project with all of its review, and its files come back from your trash of Files while they are still there. A Version whose file is gone for good stays Missing with its Comments; a file that went to somebody else's trash comes back when they restore it.
- Meanwhile nothing shows the Asset or tells of it, not even its Review Links. A file of it you restore by hand in Files waits for its Asset: restore the Asset under Deleted Assets.
- Deleted for good, by hand or when its time is up, its review goes; its files stay where they are. A Deleted Project keeps its Deleted Assets, and takes them along when it goes for good. An Archived Project's Deleted Assets are restored only once it is unarchived, but their time runs on in the archive.

### Archived Projects

- Archiving a Project, in its menu or its settings, moves it to **Archived Projects** under the Project list. Everyone who sees it can still open it, but nobody can comment, approve, upload or change anything there. Its Review Links are closed and nobody is notified about it. Its files stay locked, except those sent to the trash with it.
- Whoever may delete a Project may archive it and unarchive it. Unarchiving asks first; afterwards the Project is as before, but its Review Links stay paused until someone with Share switches them on.
- As when deleting, a switch sends the files of its Versions to the trash of Files. Comments and Approvals stay even when the files are deleted for good, and so do the Thumbnail Strip and the Waveform: the Review view then shows the strip's picture at each Comment.
- Its Proxies are deleted after 30 days and made again when it is unarchived.

### When an account is deleted

- A Folder Project the account made passes to whoever owns the folder.
- Any other Project it made is deleted for good at once, since nobody else could restore it.
- Its Comments, Approvals and Reactions elsewhere stay, by a Deleted user.

## On a phone

- For video and audio, Play stands under the bar beside the time and the length. Skipping ten seconds and single Frames are in the ⋯ menu in the same row; it stays open while you step.
- To find a place exactly, hold your finger still on the bar for a moment: a zoomed section of it opens above, a tenth of the piece and at most a minute, with its time at either end. Move your finger to go through it; let go to stay there. A quick drag still goes through the whole piece.

## Reviewing audio

- An audio Version plays on its Waveform, at first zoomed to one minute, the wave scrolling under the playhead in the middle. Drag the wave sideways to go through time; with a mouse, click in the strip under the wave, where the Comments stand, to go to a place: a dashed line shows it before you click, and an open Comment closes. A click on the wave itself does not seek: it plays or pauses, or only closes an open Comment or menu; a double click on its left or right third skips ten seconds back or on. None of this stops playback: a drag holds it and lets it go on where you let go, except at the very end, where it stays.
- Zoom with the buttons at the top of the stage (15 s, 1 min, 5 min, Whole), with two fingers on a phone or tablet, or with Ctrl and the mouse wheel (a trackpad's pinch). The bar under the stage shows the whole piece and, in a bracket, the part on the stage; dragging the playhead along it, with the mouse or a finger, moves the wave live.
- Deliver remembers your zoom in this browser for the next audio Version.
- When you jump somewhere, the wave glides there in a fraction of a second; with reduced motion switched on in your system it jumps at once.
- On a phone the wave takes your fingers: a swipe goes through time, not to the next Asset, a tap does not seek (it plays or pauses, opens a circle, or only closes a card or a menu), a double tap on the left or right third of the wave skips ten seconds back or on, and resting a finger comments (see below) instead of playing faster; to go to a place, drag. The next Asset is in the ⋯ menu.
- Comments sit under the wave as circles with their authors' initials; resolved ones are paler, and a Range tints the wave from its start to its end. Close ones share one circle that shows their number: tap it to zoom in until they part. Click or tap a circle for a small card with its author, its place, the first two lines and how many Replies it has: the place goes there, Reply opens the Comment list at that Comment with its Reply field ready (on a phone the list comes up, or opens beside the picture when you hold it sideways). A click or tap anywhere else, Escape, or starting playback closes the card; a Reply you started stays in the list. Reply also clears a search or filter of the list that hides the Comment.
- The same circles stand on the bar, on video too, there for the whole length and translucent; only where the wave shows the whole piece does the bar leave them to the wave. A click or tap on one opens the same card, and Tab reaches them too (Enter opens the card). Beside a circle, and from a circle as soon as you drag, the bar seeks as anywhere; resting a finger on one opens the zoomed section there.
- Rest a finger on the wave to comment on that place; press Escape or tap elsewhere before typing to let go of the place again. C stops the audio and comments where it was when you press it; a long press on the wave, or entering the Comment field, stops it too. If it plays on while the field is open, a tap into the field or typing stops it again.
- With the Comment list hidden (on a phone: held sideways, the list closed), the field to write in opens right at the wave instead, and the list stays hidden. It is the same field as under the list: open the list mid-sentence and your text is there.

## Comparing Versions

- **Compare** in the Review view (or **Compare with the Version before** in an Asset's menu) plays two Versions in step, side by side or under a wipe, with an offset in Frames for a cut that was trimmed in front.
- Both always play; you hear one of them. The large **A/B switch** under the timeline says whose sound you hear: tap the other half, press **1** or **2**, or, after a click or tap in the player, **Tab**. Switching is instant and seamless: the sound you switch to goes on from the same moment, without a gap or a jump. (Moving through the page with Tab on the keyboard still works: Tab switches only once you clicked into the player.)
- Two audio Versions show their Waveforms one above the other under one playhead, the one you hear in colour. They scroll and zoom like the Review view's Waveform; the offset moves the lower one against the upper. Click a lane's name to hear it. For video, **Waveforms** shows the same two lanes under the pictures.
- Set a Range with **I** and **O** (or the Range button) and turn on **Loop** to hear it over and over (a Range shorter than a tenth of a second plays through instead). **Alternate A/B** plays the other Version on every pass: A, B, A, B …
- Where Deliver measured them, each Version shows its integrated loudness (LUFS) and peak, and the difference between the two. Deliver never changes the level of what you hear: a louder mix plays louder.

## Guides

**Guides** show how a cut looks in another aspect ratio: the frame button at the right end of the player's controls (on a phone in the **⋯** menu) lays a frame of 2.39:1, 1.85:1, 16:9, 4:5, 1:1 or 9:16 over the picture and dims what lies outside it. **Safe margins** adds the action safe (93 %) and title safe (90 %) margins inside the frame, or inside the whole picture without one. **G** hides them and brings them back.

A frame narrower than the picture, such as 9:16 over a 16:9 cut, slides sideways, and a wider one, such as 2.39:1, slides up and down: drag it with the mouse or a finger, or press **Alt** (**Option** on a Mac) and an arrow, to see which part a crop for that screen could keep. Dragging moves only the frame, never the playhead, and a click on it still plays and pauses. Each ratio keeps its own place; **Center the guide** in the Guides menu puts the frame back in the middle. In Compare both sides show the frame in the same place. While drawing, zoomed in, or in Compare's wipe, the frame stays where it is.

They show in Compare on both sides and on a Review Link too. Your browser remembers them for every video, and nobody else sees them: they are not saved on the server.

## Internal Comments

A Member can keep a Comment among the Members: switch on **Internal** beside the Comment field (on a phone in the field's **…** menu) before sending. It is off for every new Comment.

- An Internal Comment carries a lock and **Internal** in the list, and a lock on its card at the bar. Its Replies are internal too.
- Reviewers on a Review Link never see it: not in the list, not on the bar, not in the count of Comments, and no mail tells them of it. A Member previewing the link sees it as Reviewers do, without it.
- Exports are for Members, so they include it.

## Captions

A video can carry **Captions**, one SRT or WebVTT file per language.

- A Member with **Manage** adds them with **Add Captions…** in the menu of the Asset card: pick the `.srt` or `.vtt` file (at most 1 MB), and the language. A file named like `cut_v3.de.srt` or `cut_v3.en.vtt` brings its language along; otherwise pick it from the list.
- They belong to the newest Version, the one the card shows. Adding a file in a language the Version has already replaces the old one; the same dialog lists the languages and removes them.
- Captions timed against the timeline's start timecode, as an editing application exports them from a timeline at 01:00:00:00, line up with a Version that starts there: when no cue starts before the Version's start timecode, every cue moves back by it. The start timecode counts as Resolve and Premiere count it: at 23.976 fps, 01:00:00:00 lies 3603.6 seconds into the media.
- In the player, the **CC** button turns them on in one of their languages and off again. They start off. Members and Reviewers on a Review Link see them; Compare does not show them.
- Deliver only shows them: it does not edit them, burn them into the picture or export them. They stay through **Process again** and a new file under the same name, and go when the Version goes.
