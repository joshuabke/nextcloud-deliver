# Deliver

Video review inside Nextcloud: editors put cuts in Files, team members and external reviewers leave frame-accurate comments, and the editor takes those comments back into the NLE.

## Language

### Content

**Project**:
A named collection of Assets in Deliver, carrying the settings they share. Its files can lie anywhere in Files and are never moved into it (ADR 0009).
_Avoid_: Library, workspace, space, collection (in the UI)

**Folder Project**:
A Project bound to a folder, named after it, whose settings follow write access to that folder. Only a Folder Project has Auto Intake.
_Avoid_: Project folder (for the Project itself)

**No Project**:
Where the Assets that belong to no Project wait, listed for the Member who enabled them.
_Avoid_: Inbox, unsorted, loose files

**Deleted Project**:
A Project a Member deleted, kept under Deleted Projects for a time the admin sets (30 days unless changed), from where whoever may change it restores it with everything it had or deletes it for good. Meanwhile it still holds its files, but its Review Links are closed and nothing about it is notified.
_Avoid_: Trashed Project, Project trash (the trash is Files')

**Archived Project**:
A Project a Member archived once its job was done: anyone who sees it only reads it, its Review Links are closed, and its Comments and Approvals stay even when its files are deleted for good. Unarchived, it is as before, but its Review Links stay paused until switched on.
_Avoid_: Closed Project, finished Project

**Auto Intake**:
A Folder Project setting that makes every media file in the folder an Asset, including files that arrive later, unless another Project already holds it or a Member removed it from review while it lay in the folder. On when a folder becomes a Project.
_Avoid_: Watch mode, auto scan, sync

**Asset**:
A video, audio or picture file that has been enabled for review, by a Member or by Auto Intake, in a Project or in No Project. A single Asset may have several Versions. A Take is not an Asset.
_Avoid_: Video, clip, item, media

**Deleted Asset**:
An Asset a Member deleted with its files, kept under Deleted Assets of its Project as long as Deleted Projects are, from where whoever manages the Project restores it with its review and its files from the trash of Files, or deletes it for good. Meanwhile it still holds its files, but nothing shows it or tells of it.
_Avoid_: Trashed Asset, Recently Deleted

**Still**:
An Asset that is a picture (PNG, JPEG, WebP, GIF, AVIF). It has one Frame, so every Comment anchors to Frame 0 and Drawings do the pointing; no timecode, no derived media.
_Avoid_: Image asset, photo

**Version**:
One concrete file that represents one iteration of an Asset, carrying a Version Number chosen by a Member. Comments belong to a Version, never to the Asset as a whole; even one about the whole Asset is written on, and stays with, one Version.
_Avoid_: Revision, cut, upload

**Version Number**:
The integer a Member assigns to a Version, unique within its Version Stack. Suggested from the filename, never enforced by it.
_Avoid_: Revision number, iteration

**Version Stack**:
The ordered set of Versions belonging to one Asset, newest on top. It holds one kind of media, video, audio or stills, whatever the container of each Version.
_Avoid_: History

**Excerpt**:
A Version cut from a longer Version of another Asset, its Source, on the same session timeline, such as one piece of a concert. The delivering tool links it as it delivers, to the Source's newest Version then; a Member with Manage on both may too. Where the two overlap, Members see the Source's Comments on the Excerpt at their place, the same Comments rather than copies, and the Excerpt's on the Source; Reviewers see an Asset's own alone. The place follows from the start in each file, never stored (ADR 0026).
_Avoid_: Master (that is REAPER's master track), clip, cut-down, child

**Source**:
The Version an Excerpt was cut from. It may have many Excerpts, but is no Excerpt itself.
_Avoid_: Master, parent, original (that is a Version's file as delivered)

### Review

**Comment**:
A note anchored to a Frame or a Range on one Version, or about the whole Asset without either: such a Comment stores no Frame, stands at the top of the list, has no circle on the timeline and goes into no marker export. Has an author, may have Replies, and can be Resolved. One anchored on the timeline also shows, to Members, on the Excerpts or the Source of its Version where they overlap, and stays one Comment.
_Avoid_: Note, annotation, marker (marker is an export term)

**Frame**:
The exact picture a Comment points to, expressed as a frame index at the Version's frame rate. An audio-only Version counts in milliseconds, so there a Frame is a millisecond. Seconds are derived, never stored as the anchor.
_Avoid_: Timestamp, time, position

**Range**:
A Comment anchor spanning an in Frame and an out Frame, inclusive.
_Avoid_: Region, selection, span

**Reply**:
A Comment nested under another Comment. Replies share the parent's anchor and cannot be nested further.
_Avoid_: Thread, child comment

**Internal Comment**:
A Comment only Members see: a Member switches it on when writing; its Replies are internal too. Reviewers on a Review Link never see, count, reach or hear of it.
_Avoid_: Private comment, hidden comment, note

**Resolved**:
A state on a top-level Comment meaning the editor considers it handled. Replies are not resolved individually. Set on each Asset that shows the Comment apart, at a Version it remembers: shown on an Excerpt or Source of another Asset, the Comment is open there until resolved there too, and says `Resolved in <Asset> v<n>` to Members who may open that Version (ADR 0026).
_Avoid_: Done, closed, completed

**Drawing**:
Pen strokes, arrows and boxes on the Frame a Comment anchors to, in coordinates across the picture; shown whenever the player stands still on that Comment, together with the other Drawings on that Frame the Comment list shows.
_Avoid_: Annotation (in the UI), sketch, markup

**Mention**:
A Member of the Version named in a Comment with `@`, who is notified even from a muted Project. Reviewers can be read but not mentioned, as they have no account.
_Avoid_: Tag, ping

**Watermark**:
The Reviewer's name and the date, repeated across the picture on a Review Link that asks for it. An overlay in the player, not burned into the media.
_Avoid_: Stamp, overlay (alone)

**Guide**:
The frame of another aspect ratio (2.39:1, 1.85:1, 16:9, 4:5, 1:1, 9:16) drawn over the picture in the player and in Compare, the picture outside it dimmed; with the title and action safe margins inside it where someone turns them on. In the middle until someone slides it along the side where the picture has room for it. Chosen and placed in each browser for every Version alike, never stored on the server.
_Avoid_: Mask (alone), crop, overlay (alone)

**Captions**:
The timed text of a Version in one language, from an SRT or WebVTT file a Member with Manage adds; one file per language. Shown in the player for whoever turns them on, Reviewers included, never in Compare. They live in Deliver's app data, outlive regenerating and rewriting the Version's file, and go with the Version.
_Avoid_: Subtitles, subs, transcript

**Due Date**:
The calendar day an Asset should be through by. The Members of its newest Version are reminded the day before and on the day, unless its newest Version is approved with nobody asking for changes.
_Avoid_: Deadline

**Attachment**:
A file added to a Comment, up to five; one person's on one Version add up to 20 MB unless an admin sets another limit. It lives in Deliver's app data, not in Files, is never an Asset, and goes with its Comment.
_Avoid_: Upload, file (alone)

**Reaction**:
One person's emoji on a Comment or Reply, from a small fixed set; agreement without a Reply.
_Avoid_: Like, vote

**Approval**:
One person's decision on a Version: approved, or changes requested. Members with Approve, and Reviewers whose link lets them comment, decide; a decision can be changed or taken back.
_Avoid_: Sign-off, status, vote

**Locked**:
The state of the file of a Version with Comments or Approvals: Deliver holds a lock on it, so that nothing outside Deliver overwrites, renames or deletes it (ADR 0018). Files shows it as locked by Deliver; the Deliver tab of its sidebar says why. A Project setting switches it off.
_Avoid_: Frozen, protected, read-only

### People

**Member**:
A Nextcloud user who can open a Version's file through Files permissions; what they may do with its review is their Access level (ADR 0016). Never stored as a list, always derived from Files (ADR 0009).
_Avoid_: Owner (except for the file's actual owner), collaborator, team

**Project Member**:
A person or a group who can open one of a Project's files, as Files grants it, with the Access level and switches a Member with Manage set for them, or what Files gives. Listed in the Project's settings. The Project's owner (the folder's owner for a Folder Project, whoever made any other Project) always has Manage, Share and Approve; a Folder Project in a group folder or on an external storage has no owner, and whoever made one on a folder shared with them is a Project Member like any other. A person's own entry wins over their groups'; across several groups the highest level and every switch any of them has count.
_Avoid_: User, participant, collaborator

**Access level**:
What a Member may do in a Project: None (does not see the Project in Deliver: not listed, not notified, not mentioned), View (see the review), Comment (also comment and reply) or Manage (also run the review: enable, stack, number, resolve, delete any Comment, export, the Project's settings and Members). It defaults to what Files gives, read Comment and write Manage; whatever touches a file still takes Files' write access (ADR 0016).
_Avoid_: Role, permission, rights (a Reviewer's rights belong to a link)

**Share**:
A switch next to the Access level: manage the Project's Review Links and Reviewers. Offered only where Files lets the Member reshare, and on by default for the owner only; where a Project has no owner, a Member with Manage gives it, to themselves too.
_Avoid_: Invite, publish

**Approve**:
A switch from Comment up: approve a Version or request changes. On by default for Manage only.
_Avoid_: Sign off, vote

**Delivered by**:
The account that uploaded or synced a Version's file, or enabled it for review; whoever writes the file again takes it over, and nobody is named when only the periodic scan found it. Per Version, shown as a name next to the date, and grants nothing.
_Avoid_: Owner, Uploader

**Reviewer**:
Anyone who reaches a Version through a Review Link instead of Files permissions, identified by a self-given name (prefilled from their account if they happen to be logged in). A Reviewer belongs to the Project of the link they came by, whichever Member invited them, and every Member with Share manages them (ADR 0016, 0017); on No Project they belong to the Member. The same person on another Project is another Reviewer there. An email address is one Reviewer per Project (on No Project, per Member): inviting it again puts them on another link, each with rights of their own over the link's, each with a Personal Link that opens only that link (ADR 0014); on more than one link, only a Member changes their name and address; and naming oneself with it mails that Reviewer their Personal Link. Two Reviewers may share a name and are told apart by the colour of their avatar. Reviewers only ever touch their own Comments.
_Avoid_: Guest, anonymous user, client, external user

**Review Link**:
The only review link (ADR 0010, 0011): Deliver makes it for a Project and it shows the whole Project, growing as Assets join, or the Assets the Member picks, with its own password, expiry, pause switch and rights. Every Member with Share sees and manages all its links, each saying who made it (ADR 0016, 0017). Made on No Project, it is that Member's alone and shows only Assets of No Project that they pick, at least one; an Asset leaves it once it joins a Project. It shows only files the Member who made it may share, and goes with its Project.
_Avoid_: Project Link (it need not show the whole Project), Project share, collection link, Share Link (a Nextcloud link made in Files shows files and is never a review surface)

**Branding**:
How a Project's Review Links look to Reviewers, set by a Member with Manage in the Project's settings beside the page itself: light or dark, an accent colour, a background of one to three colours with its strength and grain, and a logo. It applies to every Review Link of the Project, a Member's preview included, never to Deliver for Members. The logo lives in Deliver's app data, not in Files, and goes with the Project.
_Avoid_: Theme (that is Nextcloud's), skin, white label

**Personal Link**:
A Review Link URL carrying the key of one Reviewer on that link, so that whoever opens it is that Reviewer there, forever, on any device. Each link a Reviewer is on has a Personal Link of its own (ADR 0014). Issued by a Member as an invitation, or mailed or shown to a Reviewer after they name themselves; copied from the Reviewer's menu whenever this browser knows them.
_Avoid_: Invite link, magic link, session (a browser remembering a Reviewer is their session, which they end from their menu; the Personal Link outlives it)

**Digest**:
One mail to a Reviewer with everything they asked to hear of since the last one, by Project and Asset, hourly or daily as they chose in their menu; at once, one mail each, is the default. Members have none of Deliver's: Nextcloud bundles its own notification mails.
_Avoid_: Newsletter, summary, batch mail

**Unseen**:
A Comment or Reply the current person has not yet had on screen since it was written. Tracked per person per Version.
_Avoid_: New, unread (unread is for notifications)

### Takes

**Take**:
One recorded pass over a passage of a work, delivered as a file inside a Take Folder. Not an Asset: it has Comments but no Versions, and opens only in the Take comparison. Its start timecode is its position on the recording session's timeline, so the same time on two Takes is the same musical point. Named after its recording pass.
_Avoid_: Recording, pass, REAPER take (an alternative inside a REAPER media item, unrelated)

**Take Folder**:
A folder inside a Project marked as holding the Takes of one work, over which Deliver offers the Take comparison. A Project may hold several, usually one per work.
_Avoid_: Take set, take list, session

**Session Time**:
A point on the recording session's timeline, shown as `m:ss.mmm`. A Take's start timecode is its Session Time, so equal Session Time on two Takes is the same musical place.
_Avoid_: Position, timestamp, "Stelle" (that is the place in the music, which Session Time only stands for)

### Derived Media

**Proxy**:
A browser-playable rendition of a Version generated by Deliver, without ffmpeg by the uploading browser, or rendered by hand and uploaded by a Member with Manage (ADR 0020), matching the source frame rate exactly so Frame anchors stay valid.
_Avoid_: Transcode, preview, rendition

**Outdated Proxy**:
A Proxy or Scrub Proxy that an earlier Deliver made in a browser and that may show the next picture on some Frames; which ones do cannot be told. It plays until a Member with Manage has it made again (ADR 0020). In the UI "old Proxy".
_Avoid_: broken Proxy, wrong Proxy

**Proxy bitrate threshold**:
The bitrate above which an original that browsers play also gets a Proxy, and which no Proxy goes above; an admin setting, 20 Mbit/s by default.
_Avoid_: bitrate limit

**Thumbnail Strip**:
A grid of small frames sampled along a Version, used for hover previews on the timeline.
_Avoid_: Sprite, scrubber, filmstrip

**Scrub Proxy**:
A tiny rendition of a video Version only for hover previews on the timeline and the Asset card, and the Asset card's still where Nextcloud renders none.
_Avoid_: preview video, hover video, thumbnail video

**Poster Frame**:
The picture of one Frame of a video Version, picked in the player by a Member with Manage and taken by their browser, that stands for the Version on its card, in lists, on its Project's tile and on Review Links in place of Nextcloud's preview. Kept in app data apart from the derived media, so making those again keeps it; it goes when its file is written again, as it shows what was there.
_Avoid_: Thumbnail (that is the Thumbnail Strip's), cover, still (that is a picture Asset)

**Waveform**:
Precomputed audio peaks of a Version at a fixed rate (50 a second, ADR 0021), drawn in the timeline; the primary visual for audio-only Assets.
_Avoid_: Peaks, audio graph

**Loudness**:
The integrated loudness (LUFS, ITU-R BS.1770 / EBU R 128) and the true peak (dBTP, never a sample peak) of a Version's sound, measured with its Waveform and stored with it. Shown, never applied to playback.
_Avoid_: Volume, level, LUFS value

**Processing**:
The time in which a Version's derived media is being made. The original plays meanwhile; a failed part can be made again. Members and Reviewers hear of a new Version once its Processing is done (story 201).
_Avoid_: Transcoding, rendering, conversion

**Missing**:
The state of a Version whose file has gone to trash. Comments stay until the file is permanently deleted or a Member removes the Version; while its Project is deleted or archived they outlast the file, and the Version stays Missing.
_Avoid_: Orphaned, broken, deleted

### Delivery

**Export**:
A file generated from a Version's Comments for import into an editing application, such as an EDL.
_Avoid_: Download, report

**Review Record**:
The Comments, Replies and Approvals of one Version as a page to print or save as PDF, each Comment with a picture of its Frame and its Drawing; for Members only. Made in the browser whenever it is opened, never stored.
_Avoid_: Report, Export (that goes into an editing application)

**Delivery**:
One run of an editing application's Deliver action that puts new Versions or Takes into a Project. Several works can go out in one Delivery.
_Avoid_: Publish, release, upload (and never Export, which is Comments going the other way)

## German

The German translation (`l10n/de` with "du", `l10n/de_DE` with "Sie") uses these terms. The trade words of post-production stay English.

| Term | German |
| --- | --- |
| Project, Folder Project, No Project | Projekt, Ordnerprojekt, Ohne Projekt |
| Archived Project, unarchive | Archiviertes Projekt, aus dem Archiv holen |
| Deleted Project, Deleted Asset | Gelöschtes Projekt, Gelöschtes Asset |
| Auto Intake | Automatische Aufnahme |
| Asset | Asset |
| Version, Version Number, Version Stack | Version, Versionsnummer, Versionsstapel |
| Excerpt, Source | Auszug, Quelle (`Aus <Asset> v<n>` on a Comment from the other side, `Erledigt in <Asset> v<n>`) |
| Comment, Reply | Kommentar, Antwort |
| About the whole Asset | Zum ganzen Asset |
| Internal Comment | Interner Kommentar (the switch: „Intern“) |
| Frame, Range | Frame, Bereich |
| Resolved (and its opposite) | Erledigt (Offen) |
| Member, Reviewer | Mitglied, Reviewer |
| Delivered by | Geliefert von (the filter: „Von mir geliefert“) |
| Review Link, Personal Link | Review-Link, Persönlicher Link |
| Branding (light or dark, accent colour, background, strength, grain, logo) | Branding (Darstellung hell oder dunkel, Akzentfarbe, Hintergrund, Stärke, Körnung, Logo) |
| Unseen | Ungesehen |
| Digest | Sammelmail |
| Proxy, Thumbnail Strip, Waveform | Proxy, Vorschauleiste, Wellenform |
| Outdated Proxy, in the UI "old Proxy" | Veralteter Proxy, in der Oberfläche „alter Proxy“ |
| Proxy bitrate threshold | Proxy-Bitratengrenze |
| Scrub Proxy | Scrub-Proxy |
| Poster Frame | Vorschaubild |
| Loudness | Lautheit |
| Processing | Verarbeitung (on cards „Wird verarbeitet“) |
| Missing | Fehlt |
| Locked | Gesperrt |
| Export | Export |
| Review Record | Review-Protokoll |
| Delivery | Delivery |
| Take, Take Folder, Session Time | Take, Take-Ordner, Session-Zeit (never „Aufnahme“, which is Auto Intake) |
| Drawing | Zeichnung |
| Reaction | Reaktion |
| Mention | Erwähnung |
| Attachment | Anhang |
| Due Date | Fälligkeitsdatum |
| Watermark | Wasserzeichen |
| Guide, safe margins | Formatrahmen, Safe Areas |
| Captions | Untertitel |
| Still | Standbild |
| Approval (approved, changes requested) | Abnahme (abgenommen, Änderungen gewünscht) |
| Project Member, Access level | Projektmitglied, Zugriffsstufe |
| None, View, Comment, Manage | Keine, Ansehen, Kommentieren, Verwalten |
| Share, Approve (the switches) | Teilen, Abnehmen |
