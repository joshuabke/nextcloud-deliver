# Running Deliver

Administrator guide: installation checklist, derived-media pipeline, permissions, live updates, troubleshooting and hosted Nextcloud providers. Terms follow the [glossary](../CONTEXT.md).

## Quick setup

1. **Install Deliver** from *Apps → Multimedia → Deliver* (Nextcloud 33–35, PHP 8.2+).
2. **Use Cron for background jobs** (*Administration → Basic settings → Background jobs → Cron*) so media jobs, Due Date reminders and Reviewer Digests run reliably.
3. **Optional — server media tools:** Install `ffmpeg` and `ffprobe` for server-side Proxies, Thumbnail Strips, Waveforms and Scrub Proxies, then check *Administration → Deliver → Status*.
4. **Optional — polish:** Enable Nextcloud's Movie preview provider for video stills in lists, and install [notify_push](https://github.com/nextcloud/notify_push) for instant Comment updates.

## Requirements

| Component | Required? | Notes |
| --- | --- | --- |
| Nextcloud 33 to 35 | Required | Uses the Files sidebar tab API introduced in Nextcloud 33 |
| PHP 8.2 or newer | Required | — |
| `ffmpeg` & `ffprobe` | Optional | Server-side Proxies, Thumbnail Strips, Waveforms, Scrub Proxies and full-resolution Frame PNGs; without them, uploading browsers over HTTPS handle browser-decodable formats |
| Movie preview provider | Optional | Renders video stills in lists (`occ config:system:set enabledPreviewProviders N --value 'OC\Preview\Movie'`); falls back to an icon without it |
| `notify_push` | Optional | Pushes Comment and Approval updates to Members immediately instead of 5-second polling |

## Derived media

### What Deliver generates

All derived media is stored in Nextcloud app data (never inside user folders) and served with HTTP byte ranges for seeking.

| Media | Purpose | Details |
| --- | --- | --- |
| **Proxy** | Smooth playback for non-browser codecs or heavy originals | Created when browsers cannot play the original, or when its bitrate exceeds the **Proxy bitrate threshold** (20 Mbit/s default); capped at the configured height and bitrate |
| **Thumbnail Strip** | Hover previews along the timeline | WebP frame grid (JPEG when uploaded from Safari) |
| **Waveform** | Audio navigation & Loudness display | 50 peaks/second (earlier Waveforms are rebuilt automatically when idle or on open) |
| **Scrub Proxy** | Smooth hover scrubbing on timeline and Asset cards | Video only: H.264, 320 px wide, 1 keyframe/s, ~250 kbit/s, no audio (~1.9 MB/min); runs at lowest priority so it never delays other jobs |

### Running jobs (Cron vs. dedicated worker)

- **Cron (default):** Processes the queue every 5 minutes (up to 4 minutes per run) in priority order: probes → Waveforms → Proxies & Thumbnail Strips → Scrub Proxies.
- **Dedicated worker:** For faster turnaround on busy servers, run the worker continuously, under something that starts it again when it ends (systemd with `Restart=always` and `RestartSec=30`, or a Compose service with `restart: unless-stopped`). Keep the 30 seconds: in maintenance mode `occ` does not know the command, and systemd gives up for good on a unit that ends five times within ten seconds.

```sh
occ deliver:worker                     # keep running as jobs arrive
occ deliver:worker --once              # drain the queue once and exit
occ deliver:regenerate --project-id=1  # rebuild derived media (or --version-id=N, or omit for all)
```

- **After updating from 0.25.0 or earlier, restart a running worker once** (`systemctl restart …`, `docker compose --profile worker restart worker`), before the next upload if possible: it still runs the old code. From 0.26.0 on a worker notices an update of Deliver by itself before its next job.
- **A worker that keeps running** starts itself anew after each job under the same process id, so it takes files, settings and storage as they are now. In maintenance mode, and while an upgrade is due, it starts no job and goes on afterwards. Starting anew needs PHP's `pcntl` extension on the command line, which most distributions and the official Nextcloud image include; without it, restart the worker regularly, above all where files lie on external, S3 or encrypted storage.
- **Instant audio uploads:** With `ffmpeg`, a single audio upload up to 30 minutes and 256 MB on local storage is probed and gets its Waveform inside the upload request (within seconds). Bulk uploads (e.g. sync clients) and larger files go to the queue. At most `max_jobs` in-request jobs run concurrently alongside queued jobs (up to `2 × max_jobs` ffmpeg processes total).
- **Concurrency & recovery:** `max_jobs` (default `1`) caps concurrent ffmpeg processes across Cron and workers (other jobs still start beside Scrub Proxies). A job whose worker died goes on as soon as a worker starts again on the same machine or in the same container, else after 2 hours.
- **Waiting status:** Uploads, Asset cards and the Review view tell users what a queued job is waiting for (active worker, AJAX page load, Webcron, or estimated next Cron run — and warn if Cron appears stopped).
- **Hourly scan:** Runs alongside file event listeners to catch permanent trash deletions and convert Folder Projects whose folder was permanently deleted into regular Projects. A folder on an external storage that is only out of reach stays with its Project. It also backfills missing Scrub Proxies (10 newest Versions at a time).

### Without ffmpeg (browser processing)

Deliver remains usable on shared hosting without `ffmpeg`, or where the PHP settings forbid starting it (`disable_functions` with `proc_open`):

- **Browser pass on upload (HTTPS):** Uploading a video in Deliver (or in Files into a Folder Project with Auto Intake) lets the browser generate the Thumbnail Strip, Waveform, Scrub Proxy and (where decodable, including ProRes) Proxy in one pass. Open-source Chromium without an H.264 encoder still produces Thumbnail Strips and Waveforms for directly playable videos.
- **Sync-client fallback:** Videos uploaded outside a browser can be processed afterwards by a Member with **Manage** via **Make missing derived media in this browser** (over HTTPS; keep the tab open).
- **Notifications:** Members and Reviewers are notified of a new Version once derived media finishes (or after 2 minutes without a browser pass reporting, checked by Nextcloud's Cron). Managers of a video still needing a Proxy are notified once no browser reports within 2 minutes.
- **Audio without ffmpeg:** WAV Waveforms are read from PCM on the server; other audio is decoded by the uploading browser (or by the first Member who opens it). Plain HTTP (non-localhost) decodes the whole file at once because WebCodecs requires HTTPS. **WAV with markers** export is offered only for WAV sources.
- **Container metadata without ffprobe:** Deliver parses frame rate, duration and start timecode directly from MOV/MP4 (including drop-frame), Broadcast WAV time reference, WebM/MKV, and MP3/FLAC/M4A tags. Unsupported containers (e.g. MXF, AVI) fall back to the Project's frame rate and start at 0; formats the uploading browser can neither play nor convert (such as DNxHR) are refused before upload.

### Pipeline settings

Configure under *Administration → Deliver* or via `occ config:app:set deliver <key> --value=<val>`:

![Deliver administration settings](./screenshots/guide/admin-settings.png "Deliver administration settings")

| Setting | `occ` key | Default | Range / Notes |
| --- | --- | --- | --- |
| Path to ffmpeg | `ffmpeg_path` | *(empty)* | Empty uses `ffmpeg` on `PATH` |
| Path to ffprobe | `ffprobe_path` | *(empty)* | Empty uses `ffprobe` on `PATH` |
| Jobs running at the same time | `max_jobs` | `1` | `1–16` |
| Proxy resolution (short side) | `max_height` | `1080` | `720–2160` px |
| Proxy bitrate threshold | `max_bitrate` | `20` | `2–200` Mbit/s; browser-native originals above this also get a Proxy, and no Proxy exceeds it |
| Maximum pictures per Thumbnail Strip | `thumb_cap` | `600` | `10–5000` frames |
| Hardware encoder | `hw_encoder` | `none` | `none` (`libx264`), `vaapi`, `nvenc`, `videotoolbox` |
| VAAPI device | `hw_device` | `/dev/dri/renderD128` | Used when `hw_encoder` is `vaapi` |
| Extra ffmpeg arguments for Proxies | `extra_args` | *(empty)* | Inserted before the output file (e.g. `-threads 4`) |
| Default place for Project folders | `project_folder` | `/Deliver` | Path in each user's Files |
| Attachments per person and Version | `attachment_mb` | `20` | `1–1024` MB (applies to Members and Reviewers) |
| Keep deleted Projects and Assets | `deleted_days` | `30` | `1–365` days before permanent deletion |

### Hardware encoding (VAAPI, NVENC, VideoToolbox)

1. Choose **VAAPI**, **NVENC**, or **VideoToolbox** under *Administration → Deliver* and click **Save**.
2. Deliver immediately runs a 1-second test encode. If it fails, the encoder stays saved but unused and Deliver falls back to software (`libx264`).
3. Any individual Proxy that fails on hardware — or exceeds the Proxy bitrate threshold — is automatically re-encoded with `libx264`.

> [!TIP]
> **VAAPI in Docker:** Pass `/dev/dri` into the container **and** add the web server user (`www-data`) to the group owning `/dev/dri/renderD128` in the image (`RENDER_GID` in `deploy/Dockerfile`). Compose's `group_add` does not survive Apache switching to `www-data`.

### Browser Proxy benchmarks

Measured on a MacBook Pro M4 Max (64 GB, macOS 26.5) converting synthetic ProRes 422 HQ 25 fps masters (1080p @ 194 Mbit/s for 60 s; 2160p @ 773 Mbit/s for 30 s) at the default 20 Mbit/s threshold, including Thumbnail Strip, Waveform and verification. Times are **seconds per minute of master · Frames per second** (Safari RAM growth was measured on a running browser and is only a rough comparison):

| Browser | Isolated (COOP/COEP) | 1080p → 1080p | 2160p → 1080p | 2160p → 2160p | Memory | Thumbnail Strip |
| --- | --- | --- | --- | --- | --- | --- |
| Chrome 156 | no | 4.0 s · 371 fps | 8.2 s · 184 fps | 14.9 s · 100 fps | 2.3–3.9 GB | WebP |
| Chrome 156 | yes | 3.8 s · 393 fps | 7.2 s · 207 fps | 14.7 s · 102 fps | 1.5–2.1 GB | WebP |
| Firefox 156.0.1 | no | 6.8 s · 222 fps | 19.4 s · 77 fps | 30.3 s · 50 fps | 4.9–6.0 GB | WebP |
| Firefox 156.0.1 | yes | 6.7 s · 223 fps | 20.4 s · 73 fps | 28.1 s · 53 fps | 3.0–4.5 GB | WebP |
| Safari 26.5 | no | 3.6 s · 414 fps | 60 s · 25 fps | 14.1 s · 107 fps | 1.3–3.4 GB | JPEG *(not in times)* |
| Safari 26.5 | yes | 3.7 s · 411 fps | 59 s · 25 fps | 14.0 s · 107 fps | 1.5–2.4 GB | JPEG *(not in times)* |

**Takeaways for a 10-minute master:**

- **1080p (15 GB):** Converts in under 90 seconds in all three browsers — faster than uploading over a 1 Gbit/s connection (~2 min).
- **4K → 1080p (58 GB):** ~1¼ min in Chrome, ~3 min in Firefox, ~10 min in Safari (scaling is Safari's bottleneck; unscaled 4K takes ~2½ min in Safari/Chrome and ~5 min in Firefox).
- **Hardware & RAM:** ProRes decodes on CPU while H.264 uses the hardware encoder (slower without hardware encoding). Plan for several GB of free RAM for 4K, especially in Firefox (an 8 GB laptop is tight).
- **Audio & isolation:** Firefox and Linux Chrome use Deliver's bundled AAC encoder; macOS Chrome and Safari use the system encoder. Deliver's page is not cross-origin isolated (`Isolated = no`).

## File locks

Deliver locks the file of every Version with Comments or Approvals using Nextcloud's built-in `files_lock` app.

- **Unlocking:** File owners can unlock in Files; admins can unlock via CLI with `occ files:lock --unlock <file id> <user>`, where the user is one who has the file in Files.
- **Relocking:** A lifted lock returns on the next Comment or Approval, when the Project's lock setting is toggled off and back on, when the file comes back after it was Missing, as from the trash (in an Archived Project once it is unarchived), or with the first hourly scan after Deliver was disabled and enabled again.
- **Disabling / missing `files_lock`:** Without locking, overwrites are allowed, Comments are marked as made before the overwrite, and Project Members are notified.
- **Lock timeouts:** Any timeout configured in `files_lock` also applies to Deliver's locks.

## External storage

Files on Nextcloud External Storage (`files_external`) appear on Review Links only when two storage settings allow it:

1. **Enable sharing** *(off by default on new mounts)*: Turn it on under *Administration → External storage*, or run:
   ```sh
   occ files_external:option <mount id> enable_sharing true
   ```
   Without it, files stay visible inside Projects but never appear on Review Links.
2. **Authentication:** Review Links serve files while nobody is logged in. Storages using *Log-in credentials, save in session* cannot be opened on a Review Link — use **save in database** or dedicated storage credentials instead.

> [!NOTE]
> Nextcloud caches external mounts per user for up to 5 minutes (`fs_mount_cache_duration`). Opening the user's root folder in Files refreshes mounts immediately.
>
> **Update to 0.26:** Projects on external storage no longer have an owner. Whoever made a Review Link in one and still has **Manage** gets **Share** from the next Cron run. If the storage does not answer then, Cron tries again every day for a month. It cannot do this for a storage whose login is only saved in the session; there a Member with **Manage** switches **Share** on in the Project settings to see or close the links.

## Live updates

- **Default:** The Review view polls for changes every 5 seconds (30 seconds in a hidden tab).
- **Instant push for Members:** Install Nextcloud's [notify_push](https://github.com/nextcloud/notify_push) app so new Comments, Reactions and Approvals appear immediately in Members' open Review views.
- **Reviewers:** Keep polling because Review Links have no Nextcloud account to push to.

## Mail to Reviewers

- **Address in the links:** Set `overwrite.cli.url` to the address people reach Nextcloud under, with the subfolder if it runs in one; links in mails lead there. Cron and the worker have nothing else to go by, and a Docker instance installed from environment variables starts with `http://localhost`:
  ```sh
  occ config:system:set overwrite.cli.url --value https://cloud.example.com
  ```
  With the Nextcloud Docker image, set the environment variable `OVERWRITECLIURL` instead, for every container; a volume from before the end of 2021 keeps its old `reverse-proxy.config.php`, which does not read it, so use `occ` there.
- **Frequency:** Reviewers choose *at once*, *hourly Digest*, or *daily Digest* in their avatar menu.
- **Schedule:** Hourly Digests go out with every hourly run, daily Digests with the first run from **08:00**. Due Date reminders for Members go out with the first hourly run of the day before and of the day itself, usually shortly after midnight. Days and hours follow Nextcloud's `default_timezone` (UTC if unset). Failed Digests retry on the next run.
- **Members:** Receive standard Nextcloud notifications and Nextcloud's own notification email summaries.

## Troubleshooting

Every check below works through the web UI without SSH access (including on hosted Nextcloud):

| Symptom / Need | Where to look | What to do |
| --- | --- | --- |
| Slow derived media or late reminders/Digests | *Administration → Overview* | Switch background jobs from AJAX to **Cron** |
| Failed media jobs | *Administration → Deliver → Status* | Inspect the last job's `ffmpeg` output, fix the cause, and click **Retry failed jobs** |
| Large uploads fail behind a proxy (e.g. Cloudflare 100 MB cap) | Nextcloud system config | Lower chunk size: `occ config:system:set files.chunked_upload.max_size --value 52428800 --type integer` |
| Links in mails lead to `localhost` or a wrong address | Nextcloud system config | Set `overwrite.cli.url` (see [Mail to Reviewers](#mail-to-reviewers)) |
| Missing Reviewer emails or job errors | *Administration → Logging* | Filter log entries under app `deliver` |
| Reporting a bug | *Administration → Deliver → Troubleshooting* | Click **Download support report** (JSON with versions, settings, queue and last 10 errors; check ffmpeg output for file paths before sharing) |

**Backups:** Deliver stores all data in Nextcloud's database (`oc_deliver_*` tables) and derived media in app data, so a standard Nextcloud backup covers everything. Deliver intentionally has no separate table dump (tables include Reviewer emails and link password hashes).

## Removing Deliver

Disabling Deliver keeps all of its data for when it is enabled again. It only lifts its file locks, which nothing would release while it is off; the first hourly scan after it is back locks every file in review again, also one whose lock its owner had lifted in Files. Nextcloud runs an app's uninstall steps on every disable, which is why disabling never deletes anything.

Some locks stay while Deliver is off: on files it cannot reach, as on an external storage that does not answer, and on all of them when a Nextcloud upgrade disables Deliver as incompatible. An admin can [unlock](#file-locks) those files.

`occ app:remove deliver` deletes the code and nothing else. To take everything out, Projects, Comments, Review Links, Reviewers with their addresses, derived media, file locks, background jobs and settings, purge first:

```sh
occ deliver:purge        # asks before it deletes; --yes for scripts
occ app:remove deliver
```

The purge leaves Deliver disabled; `occ app:enable deliver` instead starts it afresh, with empty tables. The files in review stay where they are, untouched.

- **Before:** Purge while nobody works in Deliver: the web server follows a few seconds after it is disabled, and what is still being saved then may leave a lock behind. Stop a running `occ deliver:worker` and the service that starts it again (systemd, Docker Compose), which would go on trying while Deliver is gone. Have external storages connected and `files_lock` enabled, or their locks cannot be lifted.
- **Locks that stay:** The purge lists every file it could not reach to lift its lock, with the command that does it once the file is back. Keep that list: after the purge nothing else knows which files they are.
- **If it stops halfway:** Deliver is disabled then, and `occ` no longer knows `deliver:purge`. Run `occ app:enable deliver` and `occ deliver:purge` again; until that is done, Deliver's pages may fail.

## Deployment

`deploy/` contains a ready-to-use Docker Compose setup for self-hosting: Nextcloud with `ffmpeg` and VAAPI drivers, PostgreSQL, Redis, a Cron container and an optional derived-media worker. See [deploy/README.md](../deploy/README.md).

## Hosted Nextcloud

Deliver runs without `ffmpeg` and without shell access, so many managed Nextcloud hosts work out of the box.

- Dates marked *(docs)* were checked in provider documentation rather than on a live account.
- ❓ means documentation leaves support unclear.
- Additions or corrections are welcome via GitHub issue or pull request.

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
