# Review Links

A **Review Link** shows a Project, or the Assets you pick of it, to people outside your Nextcloud: they review in their browser, without an account. It is the only link Deliver reviews on. A Share Link made in Files stays an ordinary Nextcloud link, without Comments or Reviewers, so a cut can go to an audience in Files and to a client on a Review Link at the same time.

![A Review Link with the Project's Branding: logo, background, description and the Assets with their Versions](../screenshots/link.png "A Review Link as Reviewers see it, with the Project's Branding.")

## Creating a Review Link

**Create Review Link** makes one: with the plus next to **Links** in the Project's navigation, in the **Share** dialog of the Review view, and in the Deliver tab of the Files sidebar. It takes the switch **Share** in the Project, which Deliver offers only where Files lets you reshare.

- A link shows the whole Project, growing as Assets join, or only the Assets you pick (**What the link shows**). An Asset on it opens its newest Version, with the older ones in the version picker unless the link shows only the newest.
- A link with several Assets opens on its folders and Assets, folders first as in Files; a link with one Asset opens straight in the player.
- A **Description for Reviewers** stands above its Assets.
- It shows only the files you may share in Files; the others stay in the Project but off your links ([Files you may not share](./files.md#files-you-may-not-share)).
- Made on No Project, a link is yours alone and shows only the Assets of No Project you pick, at least one; an Asset leaves it once it joins a Project.

Every Member with Share sees and manages all Review Links of the Project, each saying who made it, so a colleague's link can be paused or handed out again while they are away.

## Password, expiry and pause

- A link takes a **Password** and an **Expiry date**; both guard the review and everything behind it. A link without a password says so: anyone it reaches can review.
- An expired link shows nothing until you change or remove its expiry date.
- **Link is live** pauses a link and switches it on again; its Reviewers stay. Deleting a link, or replacing it with another, leaves every Comment as it was.
- A Deleted or Archived Project closes its Review Links. A Project taken out of the archive keeps them paused until someone with Share switches them on.

## What Reviewers may do

Each link sets its rights:

- **Reviewers may comment**, and **Also on older Versions**. Reviewers whose link lets them comment approve a Version or request changes as well. They touch only their own Comments and never resolve anything.
- **Only the newest Version** of each Asset, or every Version.
- **Watermark with the Reviewer's name**: their name and the date, repeated across the picture. It is shown over the picture in the browser to deter copies, not burned into the file.
- **Reviewers may download the original**: one by one, or the newest Versions of all or of the picked Assets as one ZIP. Switched off, the download buttons are gone; files the browser plays without a Proxy still stream as the original, so this makes copies harder but does not prevent them.

[Internal Comments](./internal-comments.md) never reach a Review Link.

## Reviewers

A **Reviewer** is anyone who reviews through a Review Link instead of Files.

- Opening a link, a Reviewer gives their name once (never a Member's). With an email address, Deliver mails them their **Personal Link**; without one, it is shown to bookmark. The same browser knows them again without it.
- A Personal Link opens the link as that Reviewer, forever and on any device. Give each one to its person only.
- A Nextcloud user who is no Member of the Project is a Reviewer there too, with their display name filled in.
- An email address is one Reviewer per Project; two Reviewers may share a name and are told apart by the colour of their avatar. A Reviewer belongs to the Project, whoever invited them, and the same person on another Project is another Reviewer there.
- The menu under their avatar changes their name and address and what Deliver mails them, switches the page and the mails between German and English, copies their Personal Link and ends their session on a shared computer. A Reviewer on several links asks whoever invited them to change their name or address.

## Inviting a Reviewer

**Invite a Reviewer**, with the plus next to **Reviewers** in the Project's navigation or at a link, puts one person on a Review Link of their own: their name, suggested from your address books, an optional address, and the whole Project or the Assets you pick (always picked on No Project). Their Personal Link goes out by mail under your message, or you copy it.

- An address that reviews the Project already gets the new link added to them.
- Each Reviewer can have rights of their own on each link they are on, which win over the link's: whether they may comment, whether also on older Versions, and whether a Watermark shows their name. Each is **From the Review Link**, Yes or No; set them from the gear at the link, in their dialog or in the link's settings. From there they are put on another link of the Project or taken off one.
- **New Personal Links** replaces the Personal Links of a Reviewer: the old ones stop working, and their Comments stay theirs.
- **Save to Contacts** in a Reviewer's menu puts someone who named themselves into your address book.

## Who watched what

**Activity** at a link lists who opened it, which Versions they watched and what they downloaded, and when.

## Branding

A Member with **Manage** gives a Project's Review Links its own look in the Project's settings, beside the Review Link page itself as it changes: light or dark, an accent colour, a background of one to three colours with its strength and grain, and a logo (PNG, JPEG or WebP up to 1 MB, never SVG). It is kept only on **Save**, and applies to every Review Link of the Project, a Member's preview included, never to Deliver for Members.

## Mail to Reviewers

Reviewers with an address choose in their menu what Deliver mails them (every new Comment, Replies to their Comments, new Versions) and how often: at once, hourly or daily. Hourly and daily bundle everything since the last mail into one **Digest**. A new Version is told once it can be reviewed, with its derived media made. A link's settings say when the instance sends no email at all; when Digests go out is under [Mail to Reviewers](../admin.md#mail-to-reviewers) for admins.

## Previewing a link

A Member who opens a Review Link sees what Reviewers see, read only, with a way into Deliver: you comment and approve there.
