# Running Deliver

For admins: what Deliver needs, what it does in the background, and how to tune it. The words are those of [CONTEXT.md](../CONTEXT.md).

## Requirements

- Nextcloud 33 to 35 (the Files sidebar tab API this app uses shipped with 33)
- PHP 8.2 or newer
- ffmpeg/ffprobe are optional and only needed for derived media (Proxies, Thumbnail Strips, Waveforms, Scrub Proxies)
- For the still that identifies an Asset in a list, Nextcloud's own Movie preview provider has to be enabled by an admin (`occ config:system:set enabledPreviewProviders N --value 'OC\Preview\Movie'`); without it the list falls back to an icon

## File locks

Deliver locks the file of every Version with Comments or Approvals through Nextcloud's file locking app `files_lock` (shipped, enabled by default; ADR 0018). Without it, or with a Project's switch off, nothing is locked and an overwrite is marked and notified instead. The lock shows in Files as held by Deliver; the file's owner lifts it there, and `occ files:lock --unlock <file id>` lifts it from the command line. A lifted lock comes back with the next Comment or Approval on that Version, or when the Project's setting is switched off and on. If you set a lock timeout in `files_lock`, Deliver's locks expire with it.

## External storage

Files on an external storage (the `files_external` app) are on Review Links like any other file, as far as the Member who made the link may share them in Files (ADR 0010). Two settings of the storage decide that:

- **Enable sharing**, in the storage's options, is off for a new storage. Without it Nextcloud lets nobody share its files, so they show in a Project but never on a Review Link, and the Project marks them as not on the Member's Review Links. Switch it on in the admin settings under External storage, or with `occ files_external:option <mount id> enable_sharing true`.
- **Authentication**: a Review Link opens the files of the Member who made it while nobody is logged in. A storage that authenticates with the login credentials kept in the session cannot be opened then, so its files stay off the link. Save the login credentials in the database instead, or give the storage credentials of its own.

A storage you add or make applicable to someone reaches Deliver, the Project page and their Review Links only with their next full setup of the filesystem: Nextcloud caches each user's mounts for up to 5 minutes (`fs_mount_cache_duration`). Opening their root folder in Files sets them up again at once.

## Derived media

`ffprobe` reads the frame rate as a fraction, the start timecode and the duration in Frames; `ffmpeg` makes a Proxy for anything a browser will not play and for originals above the Proxy bitrate threshold, a WebP Thumbnail Strip for the timeline, a Waveform for the audio and, for every video Version, a Scrub Proxy that hover previews on the timeline and on Asset cards scrub through: H.264 at 320 pixels wide, a keyframe a second, about 250 kbit/s and no sound, so about 1.9 MB of app data per minute of video. Waveforms have 50 peaks a second (ADR 0021); those made before count as missing and are made again one at a time whenever the queue has nothing else to do, and right away for a Version someone opens. Versions from before Deliver made Scrub Proxies get one from the hourly job, ten at a time once the last ten are done, the newest first; Scrub Proxies run after all other jobs and never hold them up, as other jobs start beside them even where Scrub Proxies fill `max_jobs`; without ffmpeg the server makes none, and hover previews scrub through the Proxy or the original as before. Everything lands in app data, never in a user folder, and is served with byte ranges so the player can seek.

```sh
occ deliver:worker --once              # work through the queue and stop
occ deliver:worker                     # keep working as jobs arrive
occ deliver:regenerate --project-id=1  # delete and rebuild; also --version-id, or neither for everything
```

Cron takes jobs from the same queue every five minutes, for up to four minutes per run, probes first, then Waveforms, then the rest. While derived media wait in the queue, the upload, the Asset card and the Review view say what for (#328): a worker that checked in within the last two minutes (not `--once`), the next page load in AJAX mode, the webcron service, or the next cron run, timed from how far apart cron's last two turns at the queue were; after only one turn they name when it was, and once cron has not run for three intervals and at least a quarter of an hour (an hour without a known interval), with no job running, they say cron seems not to run. With ffmpeg, an audio upload of up to 30 minutes and 256 MB on local storage is read and gets its Waveform in the upload's own request, in seconds, so it is there when the upload is (ADR 0022); a request reads one such file at most (a sync client's bulk upload brings many), and anything else, also a whole folder taken in at once, goes on in the queue. Without ffmpeg it is read in that request too, whatever its length, a WAV's Waveform with it. At most `max_jobs` requests do so at once, counted apart from the queue's, so with ffmpeg up to twice `max_jobs` ffmpeg processes can run at the same time. The app setting `max_jobs` (default 1) caps how many ffmpeg processes run at once across cron and all workers; a job whose worker died is queued again after two hours. Without ffmpeg the app keeps working: browser-native files play as they are, and the browser that uploads a video, in Deliver or in the Files app into a Folder Project with Auto Intake, makes its Thumbnail Strip (Chrome and Firefox as WebP, Safari as JPEG), its Waveform and its Scrub Proxy while it uploads, in one pass that also makes the Proxy of a video that needs one, a ProRes master above all, where that browser decodes it (ADR 0019, #168). A browser without an H.264 encoder (open-source Chromium) still makes the Thumbnail Strip and the Waveform of a video that needs no Proxy. For a video from a sync client or a delivering tool, a Member with Manage starts the same pass from the Asset card with "Make missing derived media in this browser", which makes whatever the Version lacks from its Proxy where it has one, else from the original: over https only, as WebCodecs needs a secure page, and the tab has to stay open until it is handed in. Until then such a video has no Thumbnail Strip or Scrub Proxy, and hover previews come from the file itself. The Managers of a video that needs its Proxy hear of it by notification and mail (each may turn the mail off in Deliver's settings), so not while the browser that uploads it makes it: Nextcloud's cron tells them once no browser has reported for two minutes after the video was read. `occ deliver:worker` alone does not. Members and Reviewers hear of a new Version once its derived media are made (story 201): with ffmpeg as soon as the worker or cron's turn at the queue has made them, without ffmpeg once the browser's pass has handed them in, or no pass has reported for two minutes, which again only Nextcloud's cron finds (`AskBrowserPass`). The hourly scan looks at the Versions nobody was told of yet, so that one read before ffmpeg was installed, or before the Proxy bitrate threshold was lowered, gets what it lacks queued, or its Managers asked for a browser's Proxy. The uploads are hidden files `.deliver-proxy-…` and `.deliver-scrub-…` next to the master for a moment. What the uploading browser can neither play nor convert, DNxHR for instance, is refused before it goes up. A WAV's Waveform is read from its PCM on the server; other audio is decoded by the browser that uploads it in Deliver or in Files, while the file uploads, or else once by the browser of the first Member who opens it, which hands the Waveform and the duration to the server. Over https the browser reads the file piece by piece; a page served over plain http (other than localhost) has no WebCodecs, so there it decodes the whole file at once. The export "WAV with markers" is offered only for WAV sources. Deliver then reads what Frames rest on from the container itself: the frame rate, the duration and the start timecode of a MOV or MP4 (its timecode track, drop-frame included) and the time reference of a Broadcast WAV, so exported markers still land on an editing timeline that starts at 01:00:00:00. WebM and MKV keep their frame rate, size and duration. An MP3, FLAC or M4A keeps the start its delivering tool wrote into its tag, a FLAC its exact duration. MP3, AAC, FLAC and Ogg are recognised as audio, which counts in milliseconds anyway. Other containers (MXF, AVI) take the Project's frame rate and start at 0; the admin status names them as files Deliver cannot read without ffmpeg.

Admins configure the pipeline under *Administration → Deliver*: the paths to ffmpeg and ffprobe (empty means whatever is on the PATH), how many jobs run at once, the maximum Proxy height (720 to 2160 pixels on the short side; below 720p nobody reviews professionally), the Proxy bitrate threshold (20 Mbit/s unless changed: originals browsers play get a lighter Proxy only above it, and no Proxy goes above it; a hardware encoder that does is replaced by libx264 for that Proxy), the Thumbnail Strip cap, extra ffmpeg arguments for Proxies, the default place for the folders of new Projects in each user's Files (`/Deliver` unless changed), how much one person, a Reviewer too, may attach to the Comments on one Version (20 MB unless changed), and a hardware encoder (VAAPI with its device path, NVENC or VideoToolbox). Saving runs a one-second test encode; a hardware encoder that fails it stays configured but unused, and a Proxy it fails on later is made again with libx264. The same page shows the ffmpeg versions, the queue and the stderr of the last failed job. `max_jobs`, `max_height`, `max_bitrate` and friends are ordinary app config values, so `occ config:app:set deliver …` works as well.

For VAAPI in Docker, pass `/dev/dri` into the container **and** put the web server's user into the group that owns `/dev/dri/renderD128`: `group_add` in compose only reaches the container's first process, and Apache drops it when it switches to `www-data`. `deploy/Dockerfile` does this with the build argument `RENDER_GID`.

An hourly scan compares every Project with its folder, next to the file listener: it catches deletions from the trash, which fire no event Deliver can hear, and turns a Folder Project whose folder is gone for good into a plain Project.

### How long a Proxy from the browser takes

Measured on a MacBook Pro with an M4 Max (64 GB, macOS 26.5) in Google Chrome 156, Firefox 156.0.1 and Safari 26.5, from synthetic ProRes 422 HQ masters (test pattern with noise) at 25 fps with 24-bit PCM stereo: 1080p at 194 Mbit/s for 60 s, 2160p at 773 Mbit/s for 30 s; real footage decodes at other speeds. The Proxy used the default Proxy bitrate threshold; the time includes the Thumbnail Strip, the Waveform and the check of the finished Proxy. Seconds per minute of master and Frames per second; most cells are single runs, only Safari's 2160p → 1080p ran five times (57–62 s), and Safari's 4K runs varied once memory ran short (one 2160p → 2160p run took 99 s). Memory is what the browser's processes took on top while converting (resident size, summed over its processes, so an upper bound) in fresh Chrome and Firefox instances; Safari's was the growth of an already running Safari, process by process, so it is rough and not comparable. "Isolated" is a page with COOP/COEP (cross-origin isolation), which lets the ProRes decoder share memory between its threads; Deliver's page is not isolated. Safari's canvas encodes no WebP, so it hands in its Thumbnail Strip as JPEG; its times above were measured before it did.

| Browser | Isolated | 1080p → 1080p | 2160p → 1080p | 2160p → 2160p | Memory | Thumbnail Strip |
|---|---|---|---|---|---|---|
| Chrome | no | 4.0 s · 371 fps | 8.2 s · 184 fps | 14.9 s · 100 fps | 2.3–3.9 GB | yes |
| Chrome | yes | 3.8 s · 393 fps | 7.2 s · 207 fps | 14.7 s · 102 fps | 1.5–2.1 GB | yes |
| Firefox | no | 6.8 s · 222 fps | 19.4 s · 77 fps | 30.3 s · 50 fps | 4.9–6.0 GB | yes |
| Firefox | yes | 6.7 s · 223 fps | 20.4 s · 73 fps | 28.1 s · 53 fps | 3.0–4.5 GB | yes |
| Safari | no | 3.6 s · 414 fps | 60 s · 25 fps | 14.1 s · 107 fps | 1.3–3.4 GB | JPEG, not in the times |
| Safari | yes | 3.7 s · 411 fps | 59 s · 25 fps | 14.0 s · 107 fps | 1.5–2.4 GB | JPEG, not in the times |

Extrapolated to a 10-minute master: a 1080p one has its Proxy in well under a minute and a half in any of the three, faster than uploading its 15 GB over a gigabit line (about two minutes). A 4K one (58 GB) takes about 1¼ minutes to a 1080p Proxy in Chrome, just over 3 in Firefox and 10 in Safari, whose scaling is the slow part (its 2160p Proxy, unscaled, takes 2½ minutes, as in Chrome; Firefox 5). The ProRes decoder runs on the CPU, while the H.264 encoding ran in the M4 Max's hardware encoder, so a smaller machine takes correspondingly longer, more so without a hardware encoder. Give the browser a few GB of free memory, Firefox the most: a laptop with 8 GB is tight for 4K there. Firefox brings no AAC encoder, so Deliver loads its own, as it does for Chrome on Linux; on macOS Chrome and Safari use the system's. Cross-origin isolation made Chrome at most an eighth faster (2160p → 1080p) and Firefox and Safari no faster beyond the spread of single runs; Chrome took 0.8–1.8 GB less memory with it, Firefox about as much.

## Live updates

The Review view asks for changes every five seconds (thirty in a hidden tab). Where Nextcloud runs the [notify_push](https://github.com/nextcloud/notify_push) app, every new or changed Comment, Reaction or Approval is pushed to the Project's Members as well, and their open Review views update at once. Reviewers on a Review Link have no account to push to and keep polling.

## Mail to Reviewers

Reviewers with an address choose in their menu what Deliver mails them and how often: at once, hourly or daily. Hourly and daily bundle everything since the last mail into one Digest, which a background job sends: the hourly ones with each of its hourly runs, the daily ones with its first run from 8:00 on, in the instance's `default_timezone` (UTC unless set), as the Due Date reminders. A Digest that could not be sent is tried again with the next run. Members get Nextcloud's own notifications and the mails Nextcloud bundles from them.

## Troubleshooting

Everything here works without a shell, as on a hosted Nextcloud.

- **Overview** (Administration settings → Overview) carries two checks of Deliver's: background jobs should run by Cron, since with AJAX Deliver makes media only while someone has a page open and Due Date reminders and Reviewers' Digests come late; and failed media jobs, with a link to Deliver's settings.
- **Deliver's settings** show the queue and the last failure with ffmpeg's output, and retry all failed jobs once the cause is fixed.
- **Large uploads that fail**: Deliver uploads in chunks of the size Nextcloud announces (`files.chunked_upload.max_size`, 100 MiB by default), as the Files app does. Behind a proxy that limits request bodies, such as Cloudflare at 100 MB, lower it: `occ config:system:set files.chunked_upload.max_size --value 52428800 --type integer`.
- **The Nextcloud log** (the Logging app) has every failed media job and every mail that could not be sent, under the app `deliver`.
- **Support report**: Deliver's settings download a JSON file with the versions of Deliver, Nextcloud, PHP and the database, the background job mode, the media settings, the queue with its last ten failures and how many Projects, Versions, Comments and links there are. It holds no names, Comments or Reviewers, but ffmpeg's output can carry file paths: read it before you attach it to an issue.

Deliver's data lives in Nextcloud's database (`oc_deliver_*` tables) and derived media in app data, so a Nextcloud backup covers it. Deliver offers no export of its own tables: they hold Reviewers' addresses and link password hashes, which belong in a backup, not in a bug report.

## Deployment

`deploy/` has a Compose example for a server of your own: Nextcloud with ffmpeg and the VAAPI drivers, Postgres, Redis, a cron container and an optional derived-media worker. See [deploy/README.md](../deploy/README.md).

## Hosted Nextcloud

Deliver runs without ffmpeg and without a shell, so a managed Nextcloud can run it.
Here is a table of providers and when the info was verified.
Rows dated *(docs)* come from the provider's documentation and were not tried on an account; a ❓ means even the documentation leaves it open.
Additions or corrections are welcome as issues or pull requests!

| Provider | Installable | ffmpeg | Shell / `occ` | Verified | Comment |
| --- | --- | --- | --- | --- | --- |
| Own server ([deploy/](../deploy/README.md)) or VPS | ✅ | ✅ | ✅ | 2026-10 | Full root access |
| wolkesicher.de (Managed Standard) | ✅ | ✅ | ❌ | 2026-11 | `ffmpeg` included on standard managed plans; no SSH/`occ` without upgrading |
| Hetzner Storage Share | ✅ | ❌ | ❌ | 2026-10 | Managed SaaS (distinct from Hetzner Cloud VPS); `ffmpeg` is on their roadmap |
| Webo (Admin Shared) | ✅ | ❌ | ❌ | 2026-10 (docs) | Shared hosting tier with Nextcloud Admin & App Store |
| Tab.digital (Managed Nextcloud) | ✅ | ❌ | ❌ | 2026-10 (docs) | Managed `cloud.tab.digital` tiers (Standard/Premium) include App Store |
| Zaclys (Stratus, Alto, Cirrus) | ✅ | ❌ | ❌ | 2026-10 (docs) | Dedicated managed instances with Admin & App Store; server/SSH/`occ` via support |
| Cloud68 (Managed Dedicated) | ✅ | ❓ | ❌ | 2026-10 (docs) | Admin & App Store access (ticket recommended for untested apps); no SSH/`occ` provided |
| hosting.de Managed Nextcloud | 🟡 | ❌ | ❌ | 2026-10 | Managed SaaS (distinct from hosting.de VPS); whitelisted apps via support/panel only, no SSH/`occ` |
| Woelkli (own instance) | 🟡 | ❌ | ❌ | 2026-10 (docs) | Private multi-user plans (Levels C5–C7) allow selecting from a curated plugin catalog only; no SSH/`occ` |
| The Good Cloud | 🟡 | ❌ | ❌ | 2026-11 | No app store on free/personal tiers; pre-selected apps on Business plans; no shell/`occ` |
| Stackhero (Managed Nextcloud) | ❌ | ❌ | ❌ | 2026-10 (docs) | Currently stuck on NC 32; immutable container with no SSH/`occ` or `ffmpeg` |
| IONOS Managed Nextcloud | ❌ | ❌ | ❌ | 2026-11 | Currently stuck on NC 32; locked-down SaaS (distinct from IONOS Cloud/VPS), no SSH/`occ` |
| Murena Workspace | ❌ | ❌ | ❌ | 2026-10 (docs) | Fixed /e/OS cloud ecosystem; no custom apps, no `ffmpeg`, no shell/`occ` |
| Framaspace | ❌ | ❌ | ❌ | 2026-10 (docs) | Locked-down NGO/community instance with fixed app list; no App Store or CLI access |
| MagentaCLOUD | ❌ | ❌ | ❌ | 2026-10 (docs) | Proprietary Telekom Nextcloud fork; closed ecosystem, no App Store or shell |
