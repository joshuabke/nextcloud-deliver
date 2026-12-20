---
title: Deliver
pageClass: readme
titleTemplate: Documentation
---

<script setup>
const features = [
  {
    title: 'Video review, Comments & Drawings',
    text: 'Review videos frame by frame, zoom in and drag on a desktop, and use keyboard shortcuts like Frame.io\'s (press ? for all of them). Leave Comments on an exact Frame, a Range, or the whole Asset — with freehand Drawings (every one on the Frame at once), Replies, Reactions, Mentions, Attachments, and Internal Comments hidden from clients.',
    image: 'guide/anim-drawing.gif',
    caption: 'Drawing directly on a video Frame',
    link: '/guide/reviewing',
    linkText: 'Reviewing & exporting',
  },
  {
    title: 'Video Versions & A/B Wipe Compare',
    text: 'Stack new Versions automatically by filename or by hand. Compare two video Versions side by side or under a wipe, with a Frame offset if the start was trimmed.',
    image: 'guide/anim-compare-wipe.gif',
    caption: 'Wipe comparison between v1 and v2',
    link: '/guide/compare',
    linkText: 'Comparing Versions',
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
    title: 'Audio A/B Compare & Loudness',
    text: 'Switch seamlessly between two mixes on one timeline with stacked Waveforms, looped Ranges, Alternate A/B playback, and integrated Loudness (LUFS) & true peak (dBTP).',
    image: 'compare.png',
    caption: 'Audio A/B comparison with stacked Waveforms and Loudness',
    link: '/guide/compare',
    linkText: 'Comparing Versions',
  },
  {
    title: 'Aspect ratio Guides, Frame PNGs & Poster Frames',
    text: 'Check how a video frames for cinema, social or vertical screens with sliding Guides (2.39:1 to 9:16), safe margins, full-size Frame PNG downloads, and any Frame as the video\'s Poster Frame.',
    image: 'guide/anim-guides.gif',
    caption: 'Sliding a 9:16 Guide with safe margins',
    link: '/guide/guides',
    linkText: 'Aspect ratio Guides',
  },
  {
    title: 'Approvals & Due Dates',
    text: 'Approve a Version or request changes in one click, and set Due Dates so team Members receive automatic reminders.',
    image: 'guide/approval-menu.png',
    caption: 'Approval menu in the Review view',
    link: '/guide/reviewing#approvals-and-due-dates',
    linkText: 'Approvals & Due Dates',
  },
  {
    title: 'Review Links & live Branding',
    text: 'Share Projects or selected Assets with clients who have no Nextcloud account — with password, expiry, Watermark, download control, activity log, and your own Branding edited live. One dialog with Settings, Reviewers and Activity, from the navigation, an Asset\'s menu, the Review view or Files.',
    image: 'guide/anim-branding.gif',
    caption: 'Review Link in three different Brandings',
    link: '/guide/review-links',
    linkText: 'Review Links',
  },
  {
    title: 'Back into the edit',
    text: 'Export Comments as markers for DaVinci Resolve, Premiere Pro, Final Cut Pro, REAPER, Ableton Live, MIDI, WAV or CSV, with or without Internal Comments — or print a Review Record with a picture of every Frame.',
    image: 'guide/export-menu.png',
    caption: 'Marker export formats for editing software',
    link: '/guide/reviewing#exporting-markers-to-your-edit',
    linkText: 'Exporting markers',
  },
  {
    title: 'Works on your Files',
    text: 'Deliver reviews the media in your Nextcloud right where it lives — without copying or moving files. Files with Comments are locked automatically so nothing overwrites them by accident, and the Files sidebar shares them on Review Links.',
    image: 'guide/files-sidebar.png',
    caption: 'Deliver tab in Nextcloud Files',
    link: '/guide/files',
    linkText: 'Deliver and Files',
  },
  {
    title: 'Background uploads & Auto-Transcode',
    text: 'Uploads resume after interruptions and run in the background. Even without ffmpeg on the server, your browser creates Proxies, Thumbnail Strips and Waveforms during upload.',
    image: 'uploads.png',
    caption: 'Background uploads with processing status',
    link: '/guide/files#browser-processing-without-ffmpeg',
    linkText: 'Browser processing without ffmpeg',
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
    title: 'Ready for phones & tablets',
    text: 'Review on the go in any mobile browser or installed as a web app on iOS and Android, with push notifications through the official Nextcloud app.',
    image: 'phone.png',
    caption: 'Deliver on a phone',
    link: '/guide/phone',
    linkText: 'On a phone',
  },
]

const formatTiers = [
  {
    badge: 'Plays directly',
    tone: 'direct',
    hint: 'No Proxy needed unless above the Proxy bitrate threshold (20 Mbit/s default).',
    items: [
      { name: 'H.264 (8-bit 4:2:0)', detail: 'Baseline, Main, High · MP4, MOV, MKV with AAC or MP3' },
      { name: 'VP8 & VP9', detail: 'WebM, MKV with Opus or Vorbis' },
      { name: 'Audio', detail: 'MP3, AAC, FLAC, Ogg (Vorbis, Opus, FLAC), WAV (PCM)' },
    ],
  },
  {
    badge: 'Proxy on upload',
    tone: 'proxy',
    hint: 'Without server ffmpeg, your uploading browser converts these automatically (if it decodes the codec).',
    items: [
      { name: 'H.264 10-bit / 4:2:2', detail: 'High 10, 4:2:2, 4:4:4 · H.264 in WebM' },
      { name: 'H.265 / HEVC', detail: '8-bit & 10-bit (hardware-supported browsers)' },
      { name: 'ProRes & AV1', detail: 'ProRes on CPU · VP8/VP9 in MP4 & MOV' },
      { name: 'AC-3 / E-AC-3', detail: 'Other audio tracks inside video files' },
    ],
  },
  {
    badge: 'Needs server ffmpeg',
    tone: 'ffmpeg',
    hint: 'Requires ffmpeg on your Nextcloud server to generate a browser-playable Proxy.',
    items: [
      { name: 'DNxHD', detail: 'Broadcast / editing codecs' },
      { name: 'MXF, AVI, MPEG-TS', detail: 'Non-browser container formats' },
      { name: 'Other audio formats', detail: 'Audio-only files outside the direct list' },
    ],
  },
]

const formatExtras = [
  {
    title: 'Captions (no ffmpeg needed)',
    items: [
      { name: 'SRT', detail: 'one per language' },
      { name: 'WebVTT', detail: 'one per language' },
    ],
  },
  {
    title: 'Stills (no ffmpeg needed)',
    items: [
      { name: 'JPEG' },
      { name: 'PNG' },
      { name: 'WebP' },
      { name: 'GIF' },
      { name: 'AVIF' },
    ],
  },
]
</script>

# Deliver

English | [Deutsch](/de/)

**Multimedia review tool for creatives.** A free, self-hosted alternative to Frame.io that runs inside your Nextcloud.

<p class="pre-release">Deliver is approaching v1.0 and may still have bugs — please <a href="https://github.com/joshuabke/nextcloud-deliver/issues/new">report issues on GitHub</a>.</p>

[![Review view with Comments, Drawing and Waveform](docs/screenshots/review.png)](https://apps.nextcloud.com/apps/deliver)

<FeatureGallery :items="features" />

## Supported files

<SupportedFormats
  intro="Deliver plays browser-native media directly and creates lightweight Proxies automatically when needed — either with ffmpeg on the server or right inside your browser during upload."
  :tiers="formatTiers"
  :extras="formatExtras"
/>

<!--@include: ../README.md{59,}-->
