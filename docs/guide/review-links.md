# Review Links

Share a Project — or selected Assets — with clients outside Nextcloud. Reviewers open the link in their browser without an account. Ordinary Nextcloud Share Links made in Files stay plain file shares without Comments or Reviewers.

![Branded Review Link](../screenshots/link.png "Branded Review Link")

| Share method | Best for | How the client enters |
| --- | --- | --- |
| **Review Link** | Sending one URL to a team or client group | Opens the link and enters their name (and optional email) once |
| **Invite a Reviewer** | Sending one person direct access by email | Opens their **Personal Link** — already signed in on any device |

> [!TIP]
> Want to send clients a short guide? Share [For Reviewers](./for-reviewers.md) ([German](../de/guide/for-reviewers.md)).

## Creating and managing links

You need the **Share** switch in the Project (available where Files allows resharing; see [Permissions and team access](./permissions.md)).

Every Review Link opens the same dialog with three tabs: **Settings**, **Reviewers** (with their count) and **Activity**. Reach it from wherever you are:

| Where | Create a link | Open an existing link |
| --- | --- | --- |
| Project navigation | **+** (**Create Review Link**) next to **Links** | Click the link |
| An Asset's **⋯** menu | **New Review Link** (shows that Asset alone) | **Add to a Review Link…** picks a link the Asset is not on yet |
| Review view | **Share** → **Create Review Link** | **Share** lists the links in short rows; click one, or **Add** the Asset to it |
| **Deliver** tab of the Files sidebar | **Create Review Link** | Same short list, with **Add** for links that don't show the file yet |

1. Create the link: it opens straight on **Settings**.
2. Under **What the link shows**, keep the whole Project (grows automatically as Assets join) or pick specific Assets, at least one.
3. Optional: add a **Description for Reviewers**, set a **Password** or **Expiry date** and adjust the permissions below.
4. Click **Copy link** at the foot of the dialog.

![Review Link settings](../screenshots/guide/link-settings.png "One dialog for every Review Link: Settings, Reviewers and Activity")

- **Layout:** A link with one Asset opens directly in the player; a link with multiple Assets opens a grid (folders first, matching Files).
- **Pause, expire or delete:** Toggle **Link is live** to pause/resume a link without losing its Reviewers; an expired link stays closed until you extend or clear the date. Deleting a link never removes Comments.
- **Preview as a Reviewer:** Opening a Review Link while signed in as a Member shows the exact read-only Reviewer view, with a button to jump back into Deliver.
- **Team management:** Every Member with **Share** sees and manages all Review Links of the Project. Links made on No Project belong only to you and require at least one picked Asset.
- **Shared files only:** Files you are not allowed to share in Files stay off your links ([file writes and sharing limits](./permissions.md#file-writes-and-sharing-limits)).

## Link permissions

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

## Inviting and managing Reviewers

Give one person their own dedicated Review Link and **Personal Link** in one step:

1. Click **+** (**Invite a Reviewer**) next to **Reviewers** in the Project navigation, or open a link's **Reviewers** tab and click **Invite a Reviewer**.
2. Enter their name (with autocomplete from your address books) and optional email, then pick the whole Project or specific Assets.
3. Send the invitation email with a custom message, or copy their Personal Link manually.

![Reviewers tab of a Review Link](../screenshots/guide/invite-reviewer.png "Inviting a Reviewer on the Reviewers tab")

How Reviewers and Personal Links work:

- **Self-registration:** Anyone opening a shared Review Link enters their name once (cannot match a Member's name). With an email address, Deliver mails them their **Personal Link**; without one, they can bookmark it. Logged-in Nextcloud users who are not Project Members join as Reviewers with their display name prefilled.
- **One Reviewer per email:** One email address represents one Reviewer per Project across all its links. Inviting an address the Project already knows adds the new link to the same Reviewer.
- **Reviewers tab:** Lists everyone on the link with **Copy Personal Link**, their rights on this link, and a button to take them off it.
- **Per-link overrides:** Set individual rights for a Reviewer on any link (**From the Review Link**, **Yes**, or **No**) for commenting, older Versions, and Watermark. Individual overrides win over the link's settings.
- **Revoking & Contacts:** Click **New Personal Links** to invalidate a Reviewer's old Personal Links while keeping their Comments. Click **Save to Contacts** to store a self-registered Reviewer in Nextcloud Contacts.
- **Reviewer menu (avatar):** Lets Reviewers change their email notifications, switch EN/DE, copy their Personal Link, update their name/email (unless on multiple links), or end their session on a shared computer.

## Activity log

Open a Review Link's **Activity** tab to see who opened it, which Versions they watched, what they downloaded, and when.

![Review Link activity log](../screenshots/guide/link-activity.png "Review Link activity log")

## Branding

Members with **Manage** can customize how every Review Link of a Project looks (never affects the internal Deliver view for Members):

1. Open **Project settings** → **Branding** tab → **Edit the look…**.
2. Edit live alongside a preview of the Review Link page:
   - **Appearance:** Light or dark
   - **Accent colour**
   - **Background:** 1–3 colours, **Strength** and **Grain**
   - **Logo:** PNG, JPEG or WebP up to 1 MB (no SVG)
3. Click **Save** to apply it to all Review Links of the Project (including Member previews).

![Review Link in three different Brandings](../screenshots/guide/anim-branding.gif "Review Link in three different Brandings")

## Email notifications and Digests

Reviewers with an email address choose in their avatar menu:

- **What to receive:** Every new Comment, Replies to their Comments, and new Versions (sent once derived media finishes processing).
- **How often:** At once, hourly **Digest**, or daily **Digest**.

If the Nextcloud instance cannot send email, the link settings show a warning. Admins configure Digest timing under [Mail to Reviewers](../admin.md#mail-to-reviewers).
