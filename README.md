# Deliver

English | [Deutsch](README_de.md)

**Multimedia review tool for creatives.** A free, self-hosted alternative to Frame.io that runs inside your Nextcloud.

> [!NOTE]
> Deliver is approaching v1.0 and will still have some bugs. Please help by [creating an issue](https://github.com/joshuabke/nextcloud-deliver/issues/new) for everything you find!

[![The Review view: an Internal Comment, a Comment on a Range with a Drawing, a Reply and a Reaction, the Waveform in the bar under the video](docs/screenshots/review.png)](https://apps.nextcloud.com/apps/deliver)

## What it does

- 📂 **Works on your Files**: Deliver reviews the files in your Nextcloud where they are, without copying or moving them. Without ffmpeg on the server, upload through Deliver so that derived media is made.
- 🎥 **Video Review**: show your clients your videos in a player made for feedback, with Guides for other aspect ratios that slide across the picture, zoom and drag on a desktop, any Frame as a PNG at full size or as the video's Poster Frame, and keyboard shortcuts like Frame.io's, listed by `?`
- 🎧 **Audio Review** with a zoomable Waveform for easy navigation
- 🎯 **Comments on a Frame, a Range or the whole Asset** with Drawings (every one on the Frame at once), Replies, Reactions, Mentions and Attachments; Internal Comments only Members see, which an export can leave out, a link to each Comment, filters and sorting
- 🗂️ **Versions** stack by filename or manually (`…_v1`, `…_v2`); compare two side by side, under a wipe or A/B, looping a Range, with the Loudness of both in LUFS and true peak
- ✂️ **Excerpts**: link a piece to the longer recording it was cut from, and Members see the Comments of both, each at its place on the other
- ✅ **Approvals** with Due Dates and reminders
- ⚡ **Auto-Transcode**: Even on installations without ffmpeg, Deliver will create Proxies and derived media during upload if needed.
- 🔗 **Review Links for clients**: password, expiry, Watermark, downloads, who watched what, and your own Branding: logo, colours and background, edited live
- 🔔 **Notifications** once a new Version is ready for review; Reviewers get their mails at once or as an hourly or daily Digest
- ⬆️ **Uploads in Deliver** resume after an interruption, run in the background and show the processing until it is done
- 🔎 **Search** all Projects, Comment text included; archive finished Projects, restore deleted Projects and Assets with their Comments
- 🎬 **Back into the edit**: print the Comments with a picture of each Frame or save them as PDF, and export them as markers for
  - Video: DaVinci Resolve (EDL), Premiere Pro (FCP7 XML), Final Cut Pro (FCPXML), CSV
  - Audio: WAV markers, MIDI, REAPER regions, Ableton Live Set
- 📱 **Fully mobile ready**: use it as a web app on iOS and Android and get notifications through the official Nextcloud app


## Supported files

Without ffmpeg on the server, the browser that uploads a file makes a Proxy of it when the file does not play. A file that plays directly needs no Proxy, unless its bitrate is above the admin's threshold (20 Mbit/s by default). The uploading browser must decode the codec for this.

**Plays directly**

- H.264, 8-bit 4:2:0 (Baseline, Main, High), in MP4, MOV and MKV, with AAC or MP3 audio
- VP8 and VP9 in WebM and MKV, with Opus or Vorbis audio
- Audio: MP3, AAC, FLAC, Ogg (Vorbis, Opus, FLAC), WAV (PCM)

**Proxy made on upload**

- H.264, 10-bit or 4:2:2 (High 10, High 4:2:2, High 4:4:4), and H.264 in WebM
- H.265, 8-bit and 10-bit (most browser-hardware combinations support it)
- VP8 and VP9 in MP4 and MOV
- AV1
- ProRes (on CPU)
- AC-3, E-AC-3 and other audio in video files

**Needs ffmpeg**

- DNxHD
- MXF, AVI, MPEG-TS
- Audio-only files in other formats

- Captions: SRT and WebVTT, one file per language
- Images: JPEG, PNG, WebP, GIF, AVIF

## Roadmap

- **1.1 – Takes**: compare the Takes of a recording session on one timeline, jump between them at the same position and comment on the one that works

## Installation

Install **Deliver** from the Nextcloud App Store: *Apps → Multimedia → Deliver*. It needs Nextcloud 33 to 35 and PHP 8.2 or newer. How it fares on hosted Nextcloud is [below](#hosted-nextcloud).

Everything else is optional:

- **ffmpeg and ffprobe** on the server, for Proxies, Thumbnail Strips, Scrub Proxies and hardware encoding ([Derived media](docs/admin.md#derived-media)). Shared hosting without them works too: over https the uploading browser makes what it can decode, and the formats under *Needs ffmpeg* above stay out.
- **The Movie preview provider**, so that lists show a still of each video instead of an icon.
- **[notify_push](https://github.com/nextcloud/notify_push)**, so that new Comments reach open Review views at once instead of within seconds.

The details are in [docs/admin.md](docs/admin.md); a Compose setup for a server of your own is in [deploy/](deploy/README.md).

## Hosted Nextcloud

Deliver runs without ffmpeg and without a shell, so a managed Nextcloud can run it. These two are the recommended providers; [docs/admin.md](docs/admin.md#hosted-nextcloud) compares many more, with when each was checked.

| Provider | Installable | ffmpeg | Shell / `occ` | Verified | Comment |
| --- | --- | --- | --- | --- | --- |
| wolkesicher.de (Managed Standard) | ✅ | ✅ | ❌ | 2026-11 | `ffmpeg` included on standard managed plans; no SSH/`occ` without upgrading |
| Hetzner Storage Share | ✅ | ❌ | ❌ | 2026-10 | Managed SaaS (distinct from Hetzner Cloud VPS); `ffmpeg` is on their roadmap |

## Documentation

- [Using Deliver](docs/guide/index.md): how Deliver works with Files, Deleted and Archived Projects, the phone, audio, Compare, Guides, Internal Comments and Captions
- [Running Deliver](docs/admin.md): requirements, the derived-media pipeline, hardware encoders, live updates, mail to Reviewers, troubleshooting, hosted Nextcloud
- [Developing Deliver](docs/development.md): the dev instance, tests, packaging and releases
- [API](docs/api.md): the OCS API and the Reviewer's surface
- [FAQ](docs/guide/faq.md): short answers to the questions that come up most
- [Security](SECURITY.md): how to report a vulnerability
- [Glossary](CONTEXT.md), [decisions](docs/adr/) and the [spec](docs/spec-v2.md)
- [Changelog](CHANGELOG.md)

## License

AGPL-3.0-or-later. The footage in the screenshots is from *Tears of Steel*, (CC) Blender Foundation | [mango.blender.org](https://mango.blender.org), CC BY 3.0.
