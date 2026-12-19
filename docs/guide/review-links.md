# Review Links

Share a Project — or selected Assets — with clients outside Nextcloud. Reviewers open the link in their browser without an account. Ordinary Nextcloud Share Links made in Files stay plain file shares without Comments or Reviewers.

![Branded Review Link](../screenshots/link.png "Branded Review Link")

| Share method | Best for | How the client enters |
| --- | --- | --- |
| **Review Link** | Sending one URL to a team or client group | Opens the link and enters their name (and optional email) once |
| **Invite a Reviewer** | Sending one person direct access by email | Opens their **Personal Link** — already signed in on any device |

## Creating a Review Link

You need the **Share** switch in the Project (available where Files allows resharing).

1. Click **+** (**Create Review Link**) next to **Links** in the Project navigation — or click **Create Review Link** under **Share** in the Review view or the **Deliver** tab of the Files sidebar.
2. Under **What the link shows**, pick the whole Project (grows automatically as Assets join) or select specific Assets.
3. Optional: add a **Description for Reviewers**, set link options below, and copy the URL.

![Review Link settings](../screenshots/guide/link-settings.png "Review Link settings")

- **Layout:** A link with one Asset opens directly in the player; a link with multiple Assets opens a grid (folders first, matching Files).
- **Team management:** Every Member with **Share** sees and manages all Review Links of the Project (each shows who created it).
- **Shared files only:** Files you are not allowed to share in Files stay off your link ([Files you may not share](./files.md#files-you-may-not-share)).
- **No Project:** Links created on No Project belong only to you, require at least one selected Asset, and drop an Asset once it joins a Project.

## Password, expiry and pause

- **Password:** Protects the link and all media behind it. Links without a password warn you that anyone with the URL can review.
- **Expiry date:** Closes the link automatically after that date until you extend or remove it.
- **Link is live:** Pauses or resumes a link at any time without losing its Reviewers.
- **Deleting a link:** Never deletes Comments left through it.
- **Deleted or Archived Projects:** Automatically close all Review Links. Unarchiving leaves them paused until someone with **Share** turns them back on.

## What Reviewers may do

Configure these switches per Review Link:

| Option | Effect |
| --- | --- |
| **Reviewers may comment** | Lets Reviewers comment, reply, approve Versions and request changes (they can only edit/delete their own Comments and cannot resolve) |
| **Also on older Versions** | Allows commenting on earlier Versions in a Stack, not just the newest |
| **Only the newest Version** | Hides older Versions in the version picker |
| **Watermark with the Reviewer's name** | Repeats the Reviewer's name and date over the video in the browser (overlay to deter copies, not burned into the file) |
| **Reviewers may download the original** | Enables single-file downloads and ZIP downloads of newest Versions. When off, download buttons are hidden (note: browser-native originals without a Proxy still stream directly) |

> [!NOTE]
> [Internal Comments](./internal-comments.md) are never shown on Review Links.

## Reviewers

A **Reviewer** is anyone accessing a Project through a Review Link.

- **First visit:** A Reviewer enters their name once (cannot match a Member's name). With an email address, Deliver mails them their **Personal Link**; without one, they can bookmark it. The same browser remembers them automatically.
- **Personal Link:** Opens the Review Link directly as that Reviewer on any device — share it only with that person.
- **One Reviewer per email:** One email address represents one Reviewer per Project (across all its links). Two Reviewers with the same name are distinguished by avatar colour.
- **Logged-in Nextcloud users:** Non-Members opening a Review Link join as Reviewers with their display name prefilled.
- **Reviewer menu (avatar):** Lets them update their name/email (unless on multiple links, where a Member updates it), change email preferences, switch EN/DE, copy their Personal Link, or end their session on a shared computer.

## Inviting a Reviewer

Give one person their own dedicated Review Link and Personal Link in one step:

1. Click **+** (**Invite a Reviewer**) next to **Reviewers** in the Project navigation, or invite directly from an existing link.
2. Enter their name (with autocomplete from your address books) and optional email, then pick the whole Project or specific Assets.
3. Send the invitation email with a custom message, or copy their Personal Link manually.

![Invite a Reviewer dialog](../screenshots/guide/invite-reviewer.png "Invite a Reviewer")

Managing invited Reviewers:

- **Per-link rights:** Override a Reviewer's rights on any link (**From the Review Link**, **Yes**, or **No**) for commenting, older Versions, and Watermark. Individual overrides win over the link's settings.
- **Multiple links:** Inviting an email already known to the Project adds the new link to the same Reviewer. You can add or remove links from their dialog or the link settings.
- **Revoke access:** Click **New Personal Links** to invalidate all old Personal Links for that Reviewer while keeping their Comments.
- **Address book:** Click **Save to Contacts** in a Reviewer's menu to store self-registered Reviewers in your Nextcloud Contacts.

## Who watched what

Open **Activity** on any Review Link to see who opened it, which Versions they watched, what they downloaded, and when.

![Review Link activity log](../screenshots/guide/link-activity.png "Review Link activity log")

## Branding

Members with **Manage** can customize how every Review Link of a Project looks (never affects the internal Deliver view for Members):

1. Open **Project settings** → **Review Links** → **Edit the look…**.
2. Edit live alongside a preview of the Review Link page:
   - **Appearance:** Light or dark
   - **Accent colour**
   - **Background:** 1–3 colours, **Strength** and **Grain**
   - **Logo:** PNG, JPEG or WebP up to 1 MB (no SVG)
3. Click **Save** to apply it to all Review Links of the Project (including Member previews).

![Review Link in three different Brandings](../screenshots/guide/anim-branding.gif "Review Link in three different Brandings")

## Mail to Reviewers

Reviewers with an email address choose in their avatar menu:

- **What to receive:** Every new Comment, Replies to their Comments, and new Versions (sent once derived media finishes processing).
- **How often:** At once, hourly **Digest**, or daily **Digest**.

If the Nextcloud instance cannot send email, the link settings show a warning. Admins configure Digest timing under [Mail to Reviewers](../admin.md#mail-to-reviewers).

## Previewing a link

Opening a Review Link while signed in as a Project Member shows the exact read-only Reviewer view, with a button to jump back into Deliver to comment or approve.
