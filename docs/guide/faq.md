# FAQ

Quick answers to the most common questions, with links to the full articles.

## Files and media

### Does Deliver need ffmpeg?

No. Browser-native files play directly, and your browser creates Proxies, Thumbnail Strips, Waveforms and Scrub Proxies during upload for codecs it can decode. Only formats like DNxHD, MXF or AVI require ffmpeg on the server. See [supported files](../../README.md#supported-files) and [derived media](../admin.md#derived-media).

### Does Deliver move or copy my files?

No. Media stays where it is in Nextcloud Files. Deliver modifies files only when you explicitly upload, rename or delete an Asset inside Deliver. See [how Deliver works with Nextcloud Files](./files.md#how-deliver-works-with-nextcloud-files).

### Why can I not overwrite or rename a file in Files?

Deliver locks any file that has Comments or Approvals so nothing outside Deliver overwrites a file in review.

- Replacing, renaming and deleting still work inside Deliver.
- The file owner can lift the lock in Files, or a Member with **Manage** can disable locking in Project settings.

See [file locks](./files.md#file-locks).

### A video has no Thumbnail Strip or Proxy. What now?

Without ffmpeg on the server, videos that arrived outside Deliver (such as via a sync client) lack derived media. A Member with **Manage** can open the Asset card's **⋯** menu and click **Make missing derived media in this browser**. See [browser processing without ffmpeg](./files.md#browser-processing-without-ffmpeg).

### Why does a list show an icon instead of a video still?

An admin must enable Nextcloud's Movie preview provider. See [requirements](../admin.md#requirements).

## Reviewing and sharing

### Do Reviewers need a Nextcloud account?

No. They open the Review Link in their browser and enter their name once; if they add an email address, Deliver sends them their Personal Link. See [inviting and managing Reviewers](./review-links.md#inviting-and-managing-reviewers).

### Can Reviewers see Internal Comments?

No — not in the list, not on the timeline, not in Comment counts, and never in emails. See [Internal Comments](./internal-comments.md).

### Why is a file not on my Review Link?

A Review Link only includes files its creator is allowed to share in Files. Files shared without resharing — or on external storage without **Enable sharing** — show **Not on your Review Links** on their card. See [file writes and sharing limits](./permissions.md#file-writes-and-sharing-limits) and [external storage](../admin.md#external-storage).

### What happens to Comments when a file is deleted?

- **In the Files trash:** The Version is marked **Missing**; Comments stay, and restoring the file restores the Version.
- **Deleted permanently:** The Version and its Comments are removed — except inside a Deleted or Archived Project, or a Deleted Asset.

See [deleting and archiving](./deleting.md).

### Does deleting a Project delete its files?

No, unless you switch that option on in the confirmation dialog (which moves Version files to the Files trash). A Deleted Project can be restored for 30 days by default. See [Deleted Projects](./deleting.md#deleted-projects).

## Troubleshooting and support

### Large uploads fail. What can I do?

Behind a proxy with a body-size limit (such as Cloudflare's 100 MB cap), an admin should lower Nextcloud's `files.chunked_upload.max_size`. See [troubleshooting](../admin.md#troubleshooting).

### Derived media are slow to appear, and reminders come late.

Switch Nextcloud background jobs to **Cron**. In AJAX mode, media jobs, Due Date reminders and Reviewer Digests run only while someone keeps a page open. See [troubleshooting](../admin.md#troubleshooting).

### New Comments take a few seconds to show up.

By default the Review view polls every 5 seconds. Install [notify_push](https://github.com/nextcloud/notify_push) so new Comments reach Members' open Review views instantly. See [live updates](../admin.md#live-updates).

### Does a Nextcloud backup cover Deliver?

Yes. Deliver stores metadata in Nextcloud's database (`oc_deliver_*`) and derived media in Nextcloud app data. See [troubleshooting](../admin.md#troubleshooting).

### How do I report a bug?

1. Download the support report in *Administration → Deliver* (review it first — ffmpeg error output can include file paths).
2. [Open a GitHub issue](https://github.com/joshuabke/nextcloud-deliver/issues/new) with the details.
3. Report security vulnerabilities privately — see [Security](../../SECURITY.md).
