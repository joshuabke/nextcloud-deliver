# Notifications and Unseen Comments

Deliver tells you what is new in two ways: Nextcloud notifications while you are elsewhere, and **Unseen** badges once you open Deliver.

This page is for Members. Reviewers get emails instead, see [Email notifications and Digests](./review-links.md#email-notifications-and-digests).

## What Members are notified about

You are notified about every Project you have access to, but not about your own Comments, decisions and deliveries.

| What happened | Who is notified |
| --- | --- |
| A new Comment or Reply | Every Member |
| Someone **mentions** you with `@` in a new Comment or Reply | You, even if you muted the Project |
| A new Version, or a file stacked automatically by its name | Every Member, once its derived media are ready |
| Someone approves a Version or requests changes | Every Member |
| An Asset is due tomorrow or today | Every Member, unless its newest Version is approved and nobody requests changes |
| A Version's file was moved to the trash in Files (**Missing**) | Every Member |
| A file was overwritten under its Comments | Every Member |
| Derived media of a new Version could not be made | Members with **Manage** |
| A video needs its Proxy made in a browser (server without ffmpeg) | Members with **Manage**, by email too |

- **Your own uploads:** The last two rows also reach you for files you uploaded yourself.
- **Files already in the folder:** Make a Project from a folder, and its files are notified as new Versions to you as well, even those you uploaded yourself.
- **Opens at the right place:** The notification of a Comment, Reply or Mention opens the Review view at that Comment.
- **Not notified:** Reactions, edited Comments, resolved Comments and decisions taken back.
- **Team folders:** Members who reach a Project only through a Team folder are mostly not notified, and others cannot mention them with `@`. Unseen badges still count for them. To have them notified and mentioned, share the Project's folder with them in Files as well.
- **Quiet Projects:** Nothing is notified about Deleted or Archived Projects or Deleted Assets, nor to Members whose Access level is **None**.

## Where notifications arrive

- **In the browser:** Behind the bell in Nextcloud's top bar.
- **On a phone:** As push notifications in the [Nextcloud app](./phone.md).
- **By email:** Nextcloud can mail you notifications you have not dealt with. Choose how often in your personal Nextcloud settings under **Notifications**.
- **Emails about Proxies:** Deliver sends these itself. Turn them off under **Deliver settings** → **Mail me when a video needs its Proxy made in a browser**.

## Muting a Project

1. Open the Project's menu (**⋯**) in the Project list.
2. Click **Mute notifications**. **Notify me again** in the same menu turns them back on.

The switch is also in the **Project settings** under **General**. It applies to you alone: other Members and Reviewers still hear of everything. Mentions reach you even in a muted Project, and Unseen badges keep counting.

## Unseen Comments

A Comment or Reply by someone else is **Unseen** until you have had its Version open. Deliver keeps track for each person and each Version.

- **In the Project list and on Asset cards:** A coloured badge counts them. On a card it covers all Versions of the Asset; without Unseen Comments the card shows, without the colour, how many Comments the newest Version has.
- **To find them:** Choose the **Unseen** filter in the Project list or in a Project.
- **In the Review view:** The Comment list shows how many there are and marks each one **Unseen**. The marks stay while you read and are gone the next time you open the Version. To clear them at once, open the Comment list's filter and click **Mark all as seen**.
- **On older Versions:** If a badge remains, open the older Version with the Unseen Comments as well.

Reviewers see the same marks in the Review view of their Review Link. Deliver remembers what they have seen only once they have given their name; until then every Comment is marked.
