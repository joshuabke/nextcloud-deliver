---
status: accepted
---

# Deleting an Asset keeps it as a Deleted Asset, then deletes it for good

Deleting an Asset (story 141) sent its files to the trash of Files and deleted its Comments, Drawings and Approvals at once. A file in review is locked (ADR 0018), so Deliver's Delete is the usual way to delete one, and it was the one without a way back, while a deleted Project waits (ADR 0015). Deleting an Asset now keeps it, with its review data, as a Deleted Asset under Deleted Assets of its Project for as long as the admin keeps Deleted Projects (30 days unless changed); whoever manages the Project, in No Project whoever enabled it, restores it or deletes it for good, and when the time is up it goes for good on its own (decided 2026-12-16, Joshua). Restoring brings its files back from the restoring Member's own trash of Files while they are there, and the Asset back to its Project as it was.

Like a Deleted Project, a Deleted Asset still holds its files: nobody opens it, no Review Link shows it, nothing about it is notified, its files are not locked, and a file of it restored by hand in Files waits for its Asset instead of joining another. Its Comments and Approvals outlast its files: a Version whose file is deleted for good from the trash stays, Missing, and stays so once the Asset is restored. That is the exception to ADR 0002 that ADR 0015 makes for a Deleted Project.

## Considered Options

- Deleting at once after the confirmation, as before: one slip loses an Asset's whole review, and the trash of Files brings back only its files.
- The Version following its file restored by hand, as for a Deleted Project, with no list of Deleted Assets: a Member finds nothing to restore in Deliver, and the decision wants the files back with the Asset.
- Restoring from every trash a file lies in: Files restores a trash item only for the account whose trash it is, so a file of somebody else's that a Member deleted comes back when its owner restores it.

## Consequences

- Remove (story 4), which takes an Asset out of Deliver and leaves its files where they are, still deletes its review data at once.
- A Deleted Project keeps its Deleted Assets with their own time; restored, they are still deleted, and deleted for good it takes them along. An Archived Project's Deleted Assets can be restored only once it is unarchived, but their time runs on in the archive: when it is up they go for good, though nobody could restore them meanwhile (decided 2026-12-17, Joshua).
- The admin's setting of how long Deleted Projects are kept counts for Deleted Assets too.
- Open notifications about a Deleted Asset are dismissed when it is deleted and do not come back with a restore.
