# FAQ

Short answers to the questions that come up most; each links to the whole story.

## Does Deliver need ffmpeg?

No. Without it, browser-native files play as they are, and the browser that uploads a video makes its Proxy, Thumbnail Strip, Waveform and Scrub Proxy where it can decode it. Some formats, such as DNxHD, MXF and AVI, need ffmpeg on the server. See [supported files](../../README.md#supported-files) and [derived media](../admin.md#derived-media).

## Does Deliver move or copy my files?

No. Your media stays where it is in Files; Deliver changes a file only when you ask it to in Deliver, such as by uploading, renaming or deleting an Asset. See [what Deliver does to your files](./files.md#what-deliver-does-to-your-files).

## Why can I not overwrite or rename a file in Files?

Deliver locks the file of every Version with Comments or Approvals, so that nothing outside Deliver puts another cut under them. Replacing, renaming and deleting through Deliver still work; the file's owner can lift the lock in Files, and a Member with Manage can switch it off for a Project. See [locked files](./files.md#locked-files).

## A video has no Thumbnail Strip or Proxy. What now?

Without ffmpeg on the server, a video that did not come through Deliver's upload, from a sync client for instance, lacks them. A Member with Manage uses **Make missing derived media in this browser** in its Asset card's menu. See [derived media from your browser](./files.md#derived-media-from-your-browser).

## Why does a list show an icon instead of a still of each video?

Nextcloud's Movie preview provider makes those stills, and an admin has to enable it. See [requirements](../admin.md#requirements).

## Why is a file not on my Review Link?

A Review Link shows only the files whoever made it may share in Files. A file shared with you without resharing, or one on an external storage without "Enable sharing", stays off the link, and its Asset card says **Not on your Review Links**. See [files you may not share](./files.md#files-you-may-not-share) and [external storage](../admin.md#external-storage).

## Can Reviewers see Internal Comments?

No: not in the list, not on the bar, not in the count of Comments, and no mail tells them of one. See [Internal Comments](./internal-comments.md).

## Do Reviewers need an account?

No. They open the Review Link in their browser and give their name; with an email address they get their Personal Link by mail. See [Reviewers](./review-links.md#reviewers).

## What happens to the Comments when a file is deleted?

In the trash of Files, its Version is Missing. Its Comments stay, and restoring the file brings the Version back. Deleted for good, the Version goes with its Comments, except in a Deleted or Archived Project and for a Deleted Asset. See [deleting and archiving](./deleting.md).

## Does deleting a Project delete its files?

Not unless you switch that on in the question before; then the files of its Versions go to the trash of Files. A Deleted Project can be restored for 30 days, or as many as your admin set. See [Deleted Projects](./deleting.md#deleted-projects).

## Large uploads fail. What can I do?

Behind a proxy that limits request bodies, such as Cloudflare at 100 MB, an admin lowers the chunk size Nextcloud announces. See [troubleshooting](../admin.md#troubleshooting).

## Derived media are slow to appear, and reminders come late.

Background jobs should run by Cron: with AJAX, Deliver makes media only while someone has a page open, and Due Date reminders and Reviewers' Digests come late. The Overview in the administration settings checks this. See [troubleshooting](../admin.md#troubleshooting).

## New Comments take a few seconds to show up.

The Review view asks for changes every five seconds. With the [notify_push](https://github.com/nextcloud/notify_push) app on the server, Comments reach Members' open Review views at once. See [live updates](../admin.md#live-updates).

## Does a Nextcloud backup cover Deliver?

Yes. Deliver's data lives in Nextcloud's database and its derived media in app data. See [troubleshooting](../admin.md#troubleshooting).

## How do I report a bug?

[Open an issue](https://github.com/joshuabke/nextcloud-deliver/issues/new). Deliver's admin settings download a support report with the versions and settings that help; read it before you attach it, as ffmpeg's output can carry file paths. Security issues go privately: see [Security](../../SECURITY.md).
