---
status: accepted
---

# An Archived Project is read only, and its review outlasts its files

A finished job stayed in the Project list, could be changed for good, and its review depended on its files: a file deleted for good takes its Version and Comments along (ADR 0002), so freeing the space of a job's footage lost what was said and approved about it. Deleting the Project (ADR 0015) keeps it for a while only.

Whoever may delete a Project may archive it, and unarchive it again. Unarchiving asks first, and the Project's Review Links stay paused until a Member with Share switches them on, so that no client finds an old link open again unasked. An Archived Project is listed under Archived Projects and only read: whoever sees it has View in it and nothing more, its owner too, whatever Files or the Project's Members give them. Its Review Links are closed, its files stay locked (ADR 0018) but for those sent to the trash with it, nothing about it is notified and Auto Intake takes nothing in; it still holds its files, so no other Project takes them.

The Member archiving it may send the files of its Versions to the trash of Files with it, as when deleting it. While a Project is archived, a Version whose file is deleted for good stays, Missing, with its Comments and Approvals; once the Project is unarchived it stays still, until a Member removes it. That is the exception to ADR 0002, the same ADR 0015 makes for a Deleted Project.

Its Proxies and Scrub Proxies are deleted 30 days after it was archived, so that archiving by mistake costs none, and made again when it is unarchived, or, where a file only comes back from the trash later, then. The Thumbnail Strips and Waveforms stay: they are small, and once the files are gone they are all there is to look at. The Review view then shows the strip's nearest picture on the stage.

## Considered Options

- Keeping the Proxies as well, so that an Archived Project still plays without its files: what archiving frees would be mostly kept.
- Versions outlasting their files in every Project: every file deleted on purpose would leave a Missing Version behind to remove by hand.
- A level of its own in each Member's Access instead of one cap over all: many more places to keep right, and an owner has no entry to lower.

## Consequences

- Once its files are gone, an Archived Project is seen by whoever reaches its folder, its owner (ADR 0016; not whoever made it any more, changed 2026-12-22), whoever archived it, and, once its folder is gone too, whoever reached it in Files as it was archived and has Manage by an entry of their own or their group's (noted then, but for those who no longer reached it in Files while its folder or a file of it was there, as for a Deleted Project, ADR 0015, added 2026-12-22); a Member who saw it by one of its files alone no longer does. While its folder or any of its files is there, Files decides as for any Project, so access taken away in Files stays taken away, and an entry kept for someone who no longer reached it brings nothing back. Having archived it lets them read it, no more: who takes it out of the archive or deletes it manages it and reaches its folder or one of its files in Files, or is its owner, or, once its folder and its files are all gone, one of those noted. (Added 2026-12-22.)
- Files shows a locked file as locked by Deliver and no more, so the Deliver tab of its sidebar says why: the Version has Comments or Approvals, in an Archived Project or not.
- Without ffmpeg the Proxies a browser made are gone after the 30 days, and a browser has to make them again (ADR 0019).
- Exports take Manage, so a Project is unarchived first for one.
- An Archived Project can be deleted; restored, it is archived as before. Deleted for good, all of it goes.
- One whose folder nobody owned, as in a group folder, has no owner once that is gone, unless one is found among its files (ADR 0016, added 2026-12-22): it stays as a record, read by whom the first consequence names, and nobody can unarchive or delete it.
