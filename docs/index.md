---
title: Deliver
pageClass: readme
titleTemplate: Documentation
---

<script setup>
const features = [
  {
    title: 'Works on your Files',
    text: 'Deliver reviews the media in your Nextcloud right where it lives — without copying or moving files. Files with Comments are locked automatically so nothing overwrites them by accident.',
    image: 'guide/files-sidebar.png',
    caption: 'Deliver tab in Nextcloud Files',
    link: '/guide/files',
    linkText: 'Deliver and Files',
  },
  {
    title: 'Video review & aspect ratio Guides',
    text: 'Show your cuts in a frame-accurate player with sliding Guides for cinema, social or vertical aspect ratios, safe margins, and single-frame PNG downloads.',
    image: 'guide/anim-guides.gif',
    caption: 'Sliding a 9:16 Guide with safe margins',
    link: '/guide/guides',
    linkText: 'Aspect ratio Guides',
  },
  {
    title: 'Audio review with zoomable Waveform',
    text: 'Navigate mixes and voiceovers on a scrolling Waveform. Click any Comment circle to preview feedback and reply right in place.',
    image: 'guide/anim-audio-wave.gif',
    caption: 'Zooming the audio Waveform and opening a Comment',
    link: '/guide/audio',
    linkText: 'Reviewing audio',
  },
  {
    title: 'Comments, Drawings & Internal notes',
    text: 'Anchor feedback to an exact Frame, a Range, or the whole Asset — with freehand Drawings, Replies, Reactions, Mentions, Attachments, and Internal Comments hidden from clients.',
    image: 'guide/anim-drawing.gif',
    caption: 'Drawing directly on a video Frame',
    link: '/guide/reviewing',
    linkText: 'Reviewing & exporting',
  },
  {
    title: 'Versions & side-by-side Compare',
    text: 'Stack new cuts automatically by filename or by hand. Compare two Versions side by side, under a wipe, or A/B with looped Ranges and LUFS Loudness.',
    image: 'guide/anim-compare-wipe.gif',
    caption: 'Wipe comparison between v1 and v2',
    link: '/guide/compare',
    linkText: 'Comparing Versions',
  },
  {
    title: 'Approvals & Due Dates',
    text: 'Approve a Version or request changes in one click, and set Due Dates so team Members receive reminders automatically.',
    image: 'guide/approval-menu.png',
    caption: 'Approval menu in the Review view',
    link: '/guide/reviewing#approvals-and-due-dates',
    linkText: 'Approvals & Due Dates',
  },
  {
    title: 'Background uploads & Auto-Transcode',
    text: 'Uploads resume after interruptions and run in the background. Even without ffmpeg on the server, your browser creates Proxies, Thumbnail Strips and Waveforms during upload.',
    image: 'uploads.png',
    caption: 'Background uploads with processing status',
    link: '/guide/files#derived-media-from-your-browser',
    linkText: 'Derived media from your browser',
  },
  {
    title: 'Review Links & live Branding',
    text: 'Share cuts with clients who have no Nextcloud account — with password, expiry, Watermark, download control, activity log, and your own Branding edited live.',
    image: 'guide/anim-branding.gif',
    caption: 'Editing Review Link Branding live',
    link: '/guide/review-links',
    linkText: 'Review Links',
  },
  {
    title: 'Search, archive & restore',
    text: 'Search across every Project — including Comment text. Archive finished Projects to keep feedback forever, and restore deleted Projects or Assets within the retention window.',
    image: 'guide/global-search.png',
    caption: 'Global search across Projects and Comments',
    link: '/guide/deleting',
    linkText: 'Deleting and archiving',
  },
  {
    title: 'Back into the edit',
    text: 'Export Comments as markers for DaVinci Resolve, Premiere Pro, Final Cut Pro, REAPER, Ableton Live, MIDI, WAV or CSV — or print a Review Record with a picture of every Frame.',
    image: 'guide/export-menu.png',
    caption: 'Marker export formats for editing software',
    link: '/guide/reviewing#exporting-markers-to-your-edit',
    linkText: 'Exporting markers',
  },
  {
    title: 'Ready for phones & tablets',
    text: 'Review on the go in any mobile browser or installed as a web app on iOS and Android, with push notifications through the official Nextcloud app.',
    image: 'phone.png',
    caption: 'Deliver on a phone',
    link: '/guide/phone',
    linkText: 'On a phone',
  },
]
</script>

# Deliver

English | [Deutsch](/de/)

**Multimedia review tool for creatives.** A free, self-hosted alternative to Frame.io that runs inside your Nextcloud.

> [!NOTE]
> Deliver is approaching v1.0 and will still have some bugs. Please help by [creating an issue](https://github.com/joshuabke/nextcloud-deliver/issues/new) for everything you find!

[![Review view with Comments, Drawing and Waveform](docs/screenshots/review.png)](https://apps.nextcloud.com/apps/deliver)

## What it does

<FeatureGallery :items="features" gallery-label="Open screenshot gallery" />

<!--@include: ../README.md{31,}-->
