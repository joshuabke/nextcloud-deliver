# Changelog

## 0.25.0 – 2026-12-18

### Added

- Filter Comments by person, attachments and Drawing, and sort them by author ([#404](https://github.com/joshuabke/nextcloud-deliver/pull/404)).
- Copy a link to a Comment ([#403](https://github.com/joshuabke/nextcloud-deliver/pull/403)).
- Download the Frame under the playhead as PNG ([#407](https://github.com/joshuabke/nextcloud-deliver/pull/407)).
- Internal Comments that Reviewers on a Review Link never see ([#408](https://github.com/joshuabke/nextcloud-deliver/pull/408)).
- Print a Version's Comments with a picture of each Frame ([#411](https://github.com/joshuabke/nextcloud-deliver/pull/411)).
- Aspect ratio guides with a mask over the picture ([#405](https://github.com/joshuabke/nextcloud-deliver/pull/405)).
- Search all Projects, Comment text included ([#412](https://github.com/joshuabke/nextcloud-deliver/pull/412)).
- Reviewers can get their mails hourly or daily ([#414](https://github.com/joshuabke/nextcloud-deliver/pull/414)).
- Branding for a Project's Review Links ([#416](https://github.com/joshuabke/nextcloud-deliver/pull/416)).
- Comments about the whole Asset, without a Frame ([#417](https://github.com/joshuabke/nextcloud-deliver/pull/417)).
- Tell of a new Version once it can be reviewed ([#420](https://github.com/joshuabke/nextcloud-deliver/pull/420)).
- Restore a deleted Asset with its Comments ([#430](https://github.com/joshuabke/nextcloud-deliver/pull/430)).
- Filter the Comment list by Internal and whole Asset, and fold its groups ([#432](https://github.com/joshuabke/nextcloud-deliver/pull/432)).
- Slide the Guide's frame across the picture ([#433](https://github.com/joshuabke/nextcloud-deliver/pull/433)).
- Edit a Project's Review Link look live, with a tinted gradient background ([#434](https://github.com/joshuabke/nextcloud-deliver/pull/434)).
- Download a Frame at the original's full size ([#435](https://github.com/joshuabke/nextcloud-deliver/pull/435)).

### Fixed

- Compare forgetting its Range while a side is still being processed ([#424](https://github.com/joshuabke/nextcloud-deliver/pull/424)).
- Range chip covering the timecode on a narrow player ([#427](https://github.com/joshuabke/nextcloud-deliver/pull/427)).
- Comment numbers differing between Members and Reviewers ([#428](https://github.com/joshuabke/nextcloud-deliver/pull/428)).
- Deleted Assets hard to find ([#431](https://github.com/joshuabke/nextcloud-deliver/pull/431)).
- "All Comments" staying ticked while the list is filtered ([#436](https://github.com/joshuabke/nextcloud-deliver/pull/436)).

## 0.24.1 – 2026-12-16

- Download all on a Review Link giving a TAR on a Mac ([#392](https://github.com/joshuabke/nextcloud-deliver/pull/392)).

## 0.24.0 – 2026-12-15

### Added

- Delete a Project together with its files ([#384](https://github.com/joshuabke/nextcloud-deliver/pull/384)).
- Archive finished Projects ([#385](https://github.com/joshuabke/nextcloud-deliver/pull/385)).
- Make missing derived media for several Assets at once ([#387](https://github.com/joshuabke/nextcloud-deliver/pull/387)).

### Fixed

- Review lost when the owner of a shared file moves it to the trash ([#383](https://github.com/joshuabke/nextcloud-deliver/pull/383)).

## 0.23.0 – 2026-12-11

### Added

- Waveform in the seek bar of audio ([#375](https://github.com/joshuabke/nextcloud-deliver/pull/375)).

### Fixed

- Click on a Waveform in Compare seeking instead of playing ([#373](https://github.com/joshuabke/nextcloud-deliver/pull/373)).
- Waveform missing in Compare ([#374](https://github.com/joshuabke/nextcloud-deliver/pull/374)).
- Range times covering the time display in Compare ([#376](https://github.com/joshuabke/nextcloud-deliver/pull/376)).
- No error shown when a local file makes no Proxy ([#377](https://github.com/joshuabke/nextcloud-deliver/pull/377)).
- Original on this computer refused for its date alone ([#378](https://github.com/joshuabke/nextcloud-deliver/pull/378)).
- Audio uploads waiting for the next background job ([#379](https://github.com/joshuabke/nextcloud-deliver/pull/379)).

## 0.22.0 – 2026-12-08

### Added

- Dialogs open as sheets from below on a phone ([#352](https://github.com/joshuabke/nextcloud-deliver/pull/352)).
- Display options on the Project list ([#354](https://github.com/joshuabke/nextcloud-deliver/pull/354)).
- Rename an Asset and set its Due Date from its menu on a phone ([#351](https://github.com/joshuabke/nextcloud-deliver/pull/351)).
- Review view menus open as sheets on a phone ([#356](https://github.com/joshuabke/nextcloud-deliver/pull/356)).
- Comment button in the player when the Comments are hidden ([#365](https://github.com/joshuabke/nextcloud-deliver/pull/365)).

### Changed

- Simpler Review bar on a phone: Compare and Share are in the ⋯ menu ([#365](https://github.com/joshuabke/nextcloud-deliver/pull/365)).
- Due Dates show just the date ([#365](https://github.com/joshuabke/nextcloud-deliver/pull/365)).
- Switches instead of checkboxes in dialogs ([#352](https://github.com/joshuabke/nextcloud-deliver/pull/352)).
- The formats list in the uploads window stays closed ([#346](https://github.com/joshuabke/nextcloud-deliver/pull/346)).

### Fixed

- Store screenshots not updating ([#364](https://github.com/joshuabke/nextcloud-deliver/pull/364)).
- Wrong modification time in Files after an upload through Deliver ([#363](https://github.com/joshuabke/nextcloud-deliver/pull/363)).
- An upload taking over another file of the same name after a lost connection ([#358](https://github.com/joshuabke/nextcloud-deliver/pull/358)).
- Missing Proxy reminder after a Proxy was dropped ([#350](https://github.com/joshuabke/nextcloud-deliver/pull/350)).
- "Process again" missing in the Review view after a failed Processing ([#349](https://github.com/joshuabke/nextcloud-deliver/pull/349)).
- Wrong reason in the mail asking for a Proxy ([#347](https://github.com/joshuabke/nextcloud-deliver/pull/347)).
- File names cut off in the uploads window on a phone ([#356](https://github.com/joshuabke/nextcloud-deliver/pull/356)).

## 0.21.1 – 2026-12-01

### Changed

- Show uploads in the Review view in its New Version button, and the uploads window as a sheet on a phone.

### Fixed

- Tell the Managers once per file content that a browser has to make its Proxy.
- Redraw nothing on a Comment poll that brings no change.

## 0.21.0 – 2026-12-01

### Added

- Say that missing derived media wait for the next ffmpeg run.
- Make the Thumbnail Strip and Waveform in the uploading browser also with ffmpeg.

### Fixed

- Leave no old derived media behind when regenerating during a store.

## 0.20.0 – 2026-11-29

### Added
- Play audio on a zoomed Waveform that scrolls under the playhead, with Comments as circles on it.
- Write a Comment at the audio Waveform while the Comment list is collapsed.
- Measure the loudness of a Version with its Waveform, true peak in the browser and WAV uploads without ffmpeg.
- Compare the sound of two Versions on an A/B switch and two Waveforms with a line between them.
- Add buttons and Shift+arrows to skip 10 seconds, and a double tap by finger or pen.
- Play or pause with a tap or click on the audio Waveform.
- Open a zoomed section of the bar on a finger held on it.
- Open a small card from a Comment's circle on the Waveform and the bar.
- Add a compact list to the Project view and Review Links.
- Choose the cards' size and look, and sort and filter in sheets on a phone.
- Select an Asset from its menu.
- Rename an upload whose name is taken.
- Number a new Version's file where its name is taken.

### Changed
- Show the Waveform in a taller seek bar under a video, with the Comments as circles on the bar.
- Open Projects and Review Links as a list by default.
- Show long names on two smaller lines, cut shortly before their end so the extension stays in sight.
- Open the menus of Assets and Projects as a sheet from below on a phone, with touch-sized rows.
- Fit the player's controls on a phone into one row, and show the menu's actions in the bar on a phone held sideways.
- Show the Comments of the side heard in Compare, without tabs.
- Stop playback on entering the Comment field.
- Make Waveforms at 50 peaks a second for every length.

### Fixed
- Keep playing after seeking on the timeline.
- Seek while the playhead is dragged.
- Have an audio upload's Waveform ready when the upload is.
- Ask for a Proxy only when no browser is making it.
- Only close the player's menu with a tap on the video.
- Keep the header bar on a phone held sideways, with Share in it.
- Bring the Reply field opened from the card above the keyboard on a phone, and keep the view in place.
- Pull Compare's Comment sheet up over its pictures on a phone.
- Offer Manage Versions on a phone.
- Close dialogs with Escape from their text field.

## 0.13.1 – 2026-11-17

- Load only the Scrub Proxy for a card's still.
- Clear the landing page's picks on another folder.

## 0.13.0 – 2026-11-13

### Added
- Show a Project's folders on its Review Links' landing page, folders first.
- Show a Project's folders in the Project view, folders first, with a flat view as an option.
- Let Reviewers pick folders for a Review Link's ZIP.
- Sort the Assets on a Review Link's landing page by name, newest first or Due Date.

### Changed
- Step through Assets folders first, in the Review view and on Review Links.
- Keep the folders in a Review Link's ZIP.
- Show stills on a Review Link's landing page uncropped.

## 0.12.2 – 2026-11-12

### Added
- Notify the Members who manage a video that needs its Proxy made in a browser, by Nextcloud notification and, optionally, by mail.
- Add a setting to turn that mail off.
- Make the derived media of a video that arrived without it from a copy of the original on this computer, checked by size and date, instead of downloading the original.

### Changed
- Show the label "Download" on the download button of the Review view, hidden below 1280 px.

## 0.12.1 – 2026-11-12

### Fixed
- Fix Safari showing `%20` for spaces in the file names of downloads from Review Links, exports and attachments.

## 0.12.0 – 2026-11-07

### Added
- Add Captions to a Version as SRT or WebVTT, one file per language, and show them in the player under a CC button.
- Add "Upload Proxy…" and "Remove Proxy" to the Asset card, and take a Proxy handed in with ffmpeg too.
- Make a Scrub Proxy of every video Version with ffmpeg, of older ones a few each hour, scrub through it on hover on the timeline and the Asset card, and take the Asset card's still from it where Nextcloud renders none; both fall back to the Proxy or the original where the browser cannot play it.
- Take a Scrub Proxy from the browser through `POST /versions/{id}/scrub` where the server has no ffmpeg.
- Add `POST /versions/{id}/captions`, `DELETE /versions/{id}/captions/{language}` and `DELETE /versions/{id}/proxy`.
- Show the time left next to the percentage while this browser encodes a Proxy.
- Mark the Assets your Review Links leave out because Files does not let you share their files, such as files on an external storage without "Enable sharing".

### Changed
- Make the Thumbnail Strip, Waveform and Scrub Proxy of every video in the uploading browser's pass where the server has no ffmpeg, also from a Proxy uploaded by hand.
- Replace "Make Proxy in this browser" on the Asset card with "Make missing derived media in this browser".

## 0.11.1 – 2026-11-05

### Changed
- Refuse a Proxy from the browser above the Proxy bitrate threshold, and make it again once at a lower bitrate when it comes out above.
- Report the progress of a Proxy from the browser every 5 seconds instead of 15.
- Say WebM with VP8 or VP9 plays as it is, in the list of files Deliver takes.
- Say that Proxies need https, instead of suggesting another browser, on a page over plain http.

### Fixed
- Bring an out-of-range Thumbnail Strip cap, Proxy resolution or Proxy bitrate threshold into range on the server as in the browser.
- Stop an upload cancelled while the browser checks the file, which went up anyway.

## 0.11.0 – 2026-11-03

### Added
- Make the Proxy of a video in the browser that uploads it in Deliver, where the server has no ffmpeg.
- Add "Make Proxy in this browser" on the Asset card for Versions without their Proxy, where the server has no ffmpeg.
- Make the Proxy of a video uploaded in the Files app into a Folder Project with Auto Intake in the uploading browser, where the server has no ffmpeg.
- Make the Thumbnail Strip and the Waveform in the same pass as a Proxy from the browser.
- Accept a JPEG Thumbnail Strip from the browser besides WebP, so Safari makes one with its Proxy.
- Add `POST /versions/{id}/proxy` and `POST /versions/{id}/proxy/progress` for Proxies made by the uploading browser where the server has no ffmpeg.
- Add `GET /folders/{folderId}/intake`.
- Add `POST /versions/{id}/thumbs`.

### Changed
- Give originals that browsers play a Proxy by the new Proxy bitrate threshold instead of their resolution, and keep every Proxy below it.
- Give AV1 a Proxy.
- Refuse uploads the browser can neither play nor convert, where the server has no ffmpeg.
- Name the phase of a Proxy, Encoding or Upload, and of a Waveform, Decoding, made in the browser next to it.
- Shorten the refusal of a file the browser cannot make a Proxy of, naming the codec and the browser, or ffmpeg where no browser helps.
- Say in the player that this Nextcloud lacks ffmpeg, where a file needs it to play.
- Allow WebAssembly and workers from `blob:` in the CSP of the pages Deliver's Files sidebar script runs on, for the Proxies made of uploads.

## 0.10.0 – 2026-10-31

### Added
- Show who delivered each Version, and filter by what you delivered.
- Lock files with Comments or Approvals against overwriting, renaming and deleting outside Deliver, with a Project setting.
- Mark Comments made before an overwrite of their file and notify the Members.
- Add `POST /versions/{id}/replace` for delivering tools to replace a Version's file, Comments kept.
- Show who made a Review Link in the navigation.
- Set what each Member may do in a Project: None, View, Comment or Manage, with Share and Approve, defaulting to what Files allows.
- Choose what someone newly given access in Files starts with: as in Files, View or None; it applies only to people who come after the change.
- Let someone new in a group start where the group stands in the Project.
- Treat someone who loses access to a Project and gets it back as a newcomer.
- List a Project's Members, people and groups, with `GET /projects/{id}/members`, and set them with `PUT` and `DELETE`.
- List the groups of a group folder as Members of its Project.

### Changed
- Rename files through Deliver instead of WebDAV, for Members with Manage and write access in Files.
- Let Members with Share see and manage all of a Project's Review Links and Reviewers, whoever made them.
- Make an email address one Reviewer per Project, whoever invited them; merge Reviewers invited twice.
- Stop a merged Reviewer's Personal Link on a link where the Reviewer they merged into was on it too.
- Check on every list whether a Reviewer is in the contacts of whoever looks, instead of once per Reviewer.
- Stop read access in Files from approving Versions, unless a Member with Manage allows it.
- Let only Members with Comment edit and delete their own Comments.
- Let Reviewers edit their own Comments only where their link lets them comment.
- Keep a Project, its Versions, notifications and Mentions from Members with None; say in the Files sidebar only that the file is in review.
- Treat a Member with None as a Reviewer on a Review Link.

## 0.9.7 – 2026-10-27

### Added
- Let `POST /assets` take `newAsset: true` to enable a file as an Asset of its own instead of stacking it by name.
- Copy a Reviewer's Personal Link from their menu.

### Changed
- Look up the Version files of the Project list folder by folder instead of one by one.

### Fixed
- Show names with & or ' as they are instead of as HTML entities.
- Check for ffmpeg on the admin page instead of on every page load.

## 0.9.6 – 2026-10-26

### Added
- Keep deleted Projects under Deleted Projects, to restore or delete for good; after 30 days, or as many as the admin sets, they go for good with all their data. The files stay.
- Offer a Deleted Project back when its folder or one of its files is wanted in review again.

### Changed
- Delete a Project instead of moving its Assets to No Project.
- Say in a Review Link's settings what hiding downloads and the Watermark do.
- Let ffmpeg and ffprobe read only local files in the formats Deliver takes.
- Leave playlists (M3U, PLS) out of review.
- Refuse Ableton Live Sets that unpack to more than 100 MB.
- Limit attachments to 20 MB per person and Version in all, adjustable in the admin settings.
- Improve code readability.

### Fixed
- Close a Version to Members who cannot open its file, also when they open another Version of its Stack.
- Keep Comments and Reviewer names from starting a spreadsheet formula in the CSV export.
- Refuse inviting or renaming a Reviewer to the name of a Reviewer who is on no link of the Project.
- Title a Review Link on one Asset by its name in the Files sidebar of a Folder Project.
- Show an expired Review Link as expired in its settings.
- Leave the Project view once the Project is deleted from its settings.
- Show dates for languages with a region, such as German (formal), instead of failing.
- Dismiss notifications about a Version once it is deleted.
- Keep files shared without downloads out of a Review Link's downloads and the WAV export, and off Review Links where Nextcloud hides their content.

## 0.9.5 – 2026-10-24

### Added
- Suggest the Project's Reviewers and the Member's contacts, with their pictures, when inviting a Reviewer.
- Add "Save to Contacts" to a Reviewer's menu.
- Add Deliver settings with the address book Reviewers are saved to.
- Add a plus next to "Reviewers" that invites one person on a Review Link of their own.
- Put a Reviewer on another Review Link, or take them off one.
- Show Reviewers with their initials in the navigation; under a link, open their rights on it.

### Changed
- Move "Create Review Link" to a plus next to "Links".
- Title Review Links by what they show.
- Make each email address one Reviewer per Project.
- Give each Personal Link a key of its own, which opens only its Review Link. Personal Links that 0.9.2 mailed for a link the Reviewer never opened stop working; put them on that link again.
- Move a Reviewer's own rights to each Review Link they are on.
- List every Reviewer of the Project, on a link or not.
- Leave name and address of a Reviewer on several links to the Member who invited them.
- Rename Project Links to Review Links.

### Fixed
- Say whether the name or the address is taken when a Reviewer names themselves.
- Treat expired Review Links as paused in the navigation.

## 0.9.2 – 2026-10-22

- Reviewers belong to the Project of the link they came by: a link's settings list only them, and their Personal Link and mails stay within that Project. Someone who already reviewed several Projects keeps the first; invite them again on the others.

## 0.9.1 – 2026-10-22

- Fix cron jobs being set as non-time-critical.
- Fix icon alignment on the minimised upload card.

## 0.9.0 – 2026-10-21

### Added
- Uploads dialog: one queue for every upload in Deliver, one file at a time, keeps running across views.
- "Continue in the background": the dialog shrinks to a card (a bar on phones).
- Chunked uploads: pause while offline, retry failed chunks, resume after a reload.
- Progress with speed and time left, then the state of Waveform, Proxy and Thumbnail Strip.
- Uploads show in every open tab and can be cancelled from any of them.
- Without ffmpeg, the uploading browser makes the Waveform during the upload.
- Formats list in the dialog: what plays directly, what needs ffmpeg.
- "Processing failed" on Asset cards; "Process again" in the Asset menu and the upload list.
- Select Asset cards: checkbox, Ctrl/Cmd-click, Shift-click, select all.
- Menu for selected Assets: Process again, Due Date, Move to Project, Remove, Delete.
- Delete an Asset: files of every Version go to the trash, the Asset goes with its review data. Missing Assets too.
- "New Project" creates a Project folder, under `/Deliver` or the place set in Administration → Deliver.
- API: `DELETE /assets/{id}/files`.

### Changed
- Click on a card selects it, double click opens the Review.
- Proxies are at least 720p.

### Fixed
- Phone: typing a Comment stops playback, and the anchor matches the Frame shown.

## 0.8.4 – 2026-10-13

- Every card has a "…" button beside its name, on every screen, that opens the same menu as a right click or a long press. A Project's settings moved from the gear into that menu.
- Asset cards show the Version, the Approval, the Comments and the runtime in the corners of their still, Missing or Processing in place of the runtime, when the newest Version arrived below the name, and the filename on hovering the name.
- Media files in a Folder Project that are not up for review have a menu of their own: add for review, add as a new Version of an Asset of the same kind, download, rename and show in Files. An Asset's menu can download and rename its newest Version's file too. Renaming keeps the extension, so a file never changes its kind.
- Removing an Asset keeps its files out of Auto Intake, also after a rename, a move inside the folder, an overwrite or switching Auto Intake off and on. They wait under "Not up for review" until someone adds them again. This works from the Files sidebar too, where "Review in Deliver" can now be switched off for a file in a folder on Auto Intake. "Take out of Deliver" is now "Remove from Project", or "Remove from Deliver" in No Project.
- A Project removed and made again from its folder gets its Assets back from No Project, with their Comments.
- Confirmations grow with their heading, so the German ones fit.
- API: `POST /assets` takes an `assetId` and adds the file as that Asset's next Version in one step.

## 0.8.3 – 2026-10-09

- Reviewers have their own menu under an avatar at the top of the review, as on Frame.io: change their name and address, choose what is mailed to them, switch between German and English, and end their session so the next person names themselves anew.
- Naming oneself with the name and address of an existing Reviewer mails that Reviewer their Personal Link, so they are back in the review from their mailbox. Two Reviewers may share a name; their avatars differ in colour. A Member's name stays taken, and invited or renamed Reviewers still need a name of their own.
- Mails to a Reviewer come in the language they review in.
- A new address given later gets the Personal Link by mail too.

## 0.8.2 – 2026-10-06

- A Reviewer who names themselves on a link with an email address gets their Personal Link by mail right away, instead of a notice to bookmark it.
- Inviting a Reviewer can mail them their Personal Link, under a message of your own; answers go to your address.
- Names in a review are unique: naming oneself, inviting and renaming refuse a name that a Member of the shared files or another Reviewer of the Project already has.
- Naming oneself on a link is rate limited, so that a link cannot be used to send mail to strangers in bulk.

## 0.8.1 – 2026-10-06

- Nextcloud 35 is supported.
- Deleting a Nextcloud account no longer leaves its Projects, links and Reviewers to the next account created under the same user id. A Folder Project passes to whoever owns the folder, other Projects are removed with their Assets kept in No Project, and the account's Comments and Approvals stay, under "Deleted user".
- The App Store page lists what Deliver does, in English and German.
- New screenshots, and a README with the features at a glance, a screenshot gallery and how Deliver fares with hosted Nextcloud providers.

## 0.8.0 – 2026-10-05

First release in the App Store, as a pre-release: try it on real projects, but keep your own backups and expect rough edges. Feedback goes to the GitHub issues.

- Enable a video, audio or image file for review from the Files sidebar, into a Project of your choice or none, or turn a whole folder into a Project that takes in every media file. Projects collect files from anywhere, and whoever can open a file sees its review. Files stays the source of truth: nothing is copied or moved, and a file written again in place keeps its Comments and is read again.
- Comments anchored to a Frame or a Range, with Replies, Drawings, Mentions, Reactions and Attachments, and Resolved once they are done.
- Version Stacks for the iterations of a cut, and two Versions side by side or under a wipe, playing in sync.
- Approvals: approve a Version or request changes, and everyone sees who decided what.
- Review for outsiders on Project Links, Deliver's own links for a whole Project or picked Assets, wherever the files lie, and for single files in No Project: password, expiry, pause, comments, download, only the newest Version, a description above a grid of the Assets with downloads one by one, as a ZIP of all or of those picked, and who opened, watched and downloaded what. Every Reviewer gets a Personal Link, their own rights and an optional Watermark with their name. A Member who opens a link sees a read-only preview of what Reviewers see, with the way into Deliver. Sharing in Files stays plain Nextcloud sharing.
- Due Dates with reminders, Unseen Comments, notifications and mail, and live updates without reloading.
- Export of the Comments as EDL, FCP7 XML, FCPXML or CSV, as markers for the editing application.
- Audio counts to the millisecond: shown as `m:ss.mmm`, switchable to timecode or frames at the Project's frame rate.
- Proxies, Thumbnail Strips and Waveforms when ffmpeg is installed; without it, browser-native files play as they are, MOV, MP4 and Broadcast WAV keep their frame rate and start timecode, an MP3, FLAC or M4A the start its delivering tool wrote into its tag, a FLAC its duration, WebM and MKV their frame rate, and audio still gets its Waveform.
- Scrub through a video by moving the mouse over its still, in Deliver and on a link's landing page; without ffmpeg on the server a frame of the video stands in for the still.
- Works on phones: the Review view, drawing with a finger and the Project list are made for small screens.
- Troubleshooting without a shell: setup checks on the admin overview, failed media jobs in the Nextcloud log and retried from Deliver's settings, and a support report to attach to an issue.
- English and German.
