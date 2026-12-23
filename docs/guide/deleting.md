# Deleting and archiving

What happens to your media files, Comments, Approvals and Review Links when you remove, delete or archive in Deliver — or delete files in Nextcloud Files.

## At a glance

| Action | Files in Nextcloud | Comments & Approvals | Review Links | Reversible? |
| --- | --- | --- | --- | --- |
| **Remove from Project** *(or **Remove from Deliver**)* | Untouched | Deleted immediately | Asset removed | No |
| **Delete** an Asset | Moved to Files trash | Kept in **Deleted Assets** (30 days*) | Asset hidden | Yes, until purged |
| **Delete Project** | Untouched *(or moved to Files trash if switched on)* | Kept in **Deleted Projects** (30 days*) | Closed | Yes, until purged |
| **Archive Project** | Untouched *(or moved to Files trash if switched on)* | Kept read-only (even if files are later deleted) | Closed | Yes, anytime |
| Move file to Files trash | In Files trash | Kept; Version marked **Missing** | Version marked Missing | Yes, restore file in Files |
| Delete file from Files trash | Gone permanently | Deleted *(except in Deleted/Archived Projects or Deleted Assets)* | Version removed | No |

*\*Default retention is 30 days; admins can configure 1–365 days.*

In an Asset's **⋯** menu, the last group spells out the difference:

| Entry | Line under it |
| --- | --- |
| **Remove from Project** *(or **Remove from Deliver**)* | *Deletes the Comments, keeps the files* |
| **Delete** | *Moves the files to the trash; restore from Deleted Assets* |

The same two entries, with the same lines, act on all ticked Assets in the selection menu.

## Deleting files in Nextcloud Files

- **In the Files trash:** The Version becomes **Missing**, while its Comments stay intact. Restoring the file in Files brings the Version right back.
- **Permanently deleted from Files:** Removes the Version and its Comments — **except** inside a Deleted Project, Archived Project, or Deleted Asset, where the Version stays **Missing** with its Comments preserved.
- **Folder deleted permanently:** A Folder Project keeps its remaining Assets, turning into a regular Project without a folder or Auto Intake. In a Team folder or on external storage it had no owner. Within the hour the first person who was given **Manage** in the Project's Members and still opens one of its files becomes the owner, or whoever owns all the files left in it. Until there is one, everyone who opens the files can still read and comment, but nobody has **Manage** or **Share** and its Review Links do not open. Only a Project with nothing left in it is deleted.
- **Storage offline:** An external storage that is only offline deletes nothing: until it is back, its Versions cannot be opened and show as **Missing** or not at all, and a Folder Project on it can be missing from the Project list. The Project keeps its folder, Auto Intake, Comments and Members.
- **Folder moved into someone else's files:** The Project goes with it if they have **Manage** in it. Otherwise it stays with its owner, or, from a Team folder or external storage, is without one as if the folder were deleted. Once the folder is back where it was before it was first moved, the Project belongs to the folder's owner again and everyone has the level they had before. If someone with **Manage** had moved it, someone with **Manage** has to move it back; then it is the owner's even if a level below **Manage** was set for them meanwhile, and that setting is removed. The one exception: In a Team folder or on external storage, someone below **Manage** who has a file of the Project among their own files by then keeps that level for all its files; **Reset** in the Project's Members undoes that. If you move it without having **Manage** yourself, you and the person it goes to each keep your level, whatever Files allows.

## Deleted Projects

### How to delete or restore a Project

1. Open the Project menu (or settings) and click **Delete Project**.
2. Optional: turn on the switch to also move its Version files to the Files trash (off by default; unrelated folder files and files you may not delete stay untouched).
3. To restore or purge early, open **Deleted Projects** at the bottom of the Project list (visible to its owner and to Members with **Manage** who still open its folder or one of its files; with all of them in the trash or gone, to its owner and to those a Member gave **Manage** who could open them until then).

![Delete Project confirmation dialog](../screenshots/guide/delete-project-dialog.png "Delete Project confirmation dialog")

What to know while a Project is deleted:

- **Locks & links:** File locks are lifted so files can be trashed, Review Links are closed, and notifications stop. Restoring re-enables locks and restores Review Links as they were.
- **Files stay reserved:** No other Project or Auto Intake can pick up its files while it sits in Deleted Projects. Enabling one of its files prompts you to restore or permanently delete the old Project.
- **Blocked deletes:** You cannot delete a Project while it holds an Asset you may not change — move or remove those Assets first.
- **Restoring files:** Restoring a Project does not restore trashed files automatically; restore them from the Files trash. Comments survive even if Files already purged those files.
- **Permanent deletion:** Removes all Assets, Versions, Comments, Approvals, Drawings, attachments, Proxies, Review Links and Reviewers. Your files in Files stay untouched. *(Save external Reviewers to Contacts first if you want to keep their addresses.)*

## Deleted Assets

- **Delete vs. Remove:** **Delete** moves the Asset's files to the Files trash and puts the Asset with its review data into **Deleted Assets** (at the bottom of the Project's Asset list or via the Project menu). **Remove from Project** (or **Remove from Deliver** in No Project) drops the Asset and its review immediately without touching Files.
- **When Delete is refused:** Delete only moves files to the Files trash. If one of the Asset's files cannot go there — you may not delete it, it was shared with you on its own, someone else has locked it, it is too large for the trash, or it lies on external storage and does not fit into the free space of its owner's account — nothing is deleted and Deliver names the file. Have it unlocked or make room, or use **Remove from Project**, which keeps the files. *(Files empties its trash on its own schedule, as for any other file.)* Where Files has no trash at all, only **Remove from Project** is left.
- **Restoring:** Members with **Manage** (or whoever enabled it in No Project) can restore it with all Comments, Drawings, Approvals and its files from their Files trash. Files in someone else's trash return when that person restores them; permanently gone files stay **Missing** with their Comments.
- **Restoring a file manually in Files:** Wait until you also restore the Asset under **Deleted Assets** so it reappears in the Project.
- **Inside Deleted or Archived Projects:** A Deleted Project takes its Deleted Assets along when purged. In an Archived Project, Deleted Assets can only be restored after unarchiving, though their retention timer keeps running.

## Archived Projects

Archive finished Projects to keep a permanent read-only record of Comments and Approvals — even if you later free up disk space by deleting the video files.

1. Open the Project menu or settings and click **Archive Project**.
2. Optional: switch on moving its Version files to the Files trash.
3. Find archived work under **Archived Projects** below the Project list.

![Archived Projects below the Project list](../screenshots/guide/archived-projects.png "Archived Projects")

While a Project is archived:

- **Read-only:** Everyone with access can open and read it, but nobody can comment, approve, upload or edit. Review Links are closed and notifications stop.
- **File locks stay on:** Archived files remain locked, except any moved to the Files trash.
- **Outlasts deleted files:** Comments, Approvals, Thumbnail Strips and Waveforms stay even after the media files are deleted permanently — the Review view shows the strip's still at each Comment.
- **Proxies:** Deleted automatically after 30 days to save space and regenerated if you unarchive.
- **Unarchiving:** Anyone allowed to delete the Project can unarchive it. Afterwards everything works as before, except Review Links stay paused until someone with **Share** turns them back on.

## Deleted user accounts

- **Folder Projects** created by that account transfer to the folder's owner. If the folder was moved to someone else before, that is the person a Member with **Manage** moved it to, unless they were set below **Manage** in the Project. In a Team folder or on external storage they stay with their Members.
- **Other Projects** created by that account are deleted permanently right away.
- **Comments, Approvals and Reactions** in other Projects remain, attributed to a Deleted user.
