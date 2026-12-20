---
title: Deliver
pageClass: readme
titleTemplate: Dokumentation
---

<script setup>
const features = [
  {
    title: 'Video-Review, Kommentare & Zeichnungen',
    text: 'Prüfen Sie Videos Frame für Frame, zoomen und verschieben Sie das Bild am Desktop und nutzen Sie Tastaturkürzel wie bei Frame.io (? zeigt alle). Kommentieren Sie auf einen exakten Frame, einen Bereich oder das ganze Asset — mit Zeichnungen direkt im Bild (alle eines Frames zugleich), Antworten, Reaktionen, Erwähnungen, Anhängen und internen Kommentaren nur fürs Team.',
    image: 'guide/anim-drawing.gif',
    caption: 'Direkt auf einen Video-Frame zeichnen',
    link: '/guide/reviewing',
    linkText: 'Reviewing & exporting (Englisch)',
  },
  {
    title: 'Video-Versionen & A/B-Wischvergleich',
    text: 'Neue Versionen stapeln sich automatisch über den Dateinamen oder von Hand. Vergleichen Sie zwei Video-Versionen nebeneinander oder per Wischen, bei Bedarf mit Frame-Versatz.',
    image: 'guide/anim-compare-wipe.gif',
    caption: 'Wisch-Vergleich zwischen Version 1 und 2',
    link: '/guide/compare',
    linkText: 'Comparing Versions (Englisch)',
  },
  {
    title: 'Audio-Review mit zoombarer Wellenform',
    text: 'Navigieren Sie Mischungen und Sprachaufnahmen über eine scrollende Wellenform. Ein Klick auf einen Kommentar-Kreis zeigt die Vorschau und öffnet direkt die Antwort.',
    image: 'guide/anim-audio-wave.gif',
    caption: 'Audio-Wellenform zoomen und Kommentar öffnen',
    link: '/guide/audio',
    linkText: 'Reviewing audio (Englisch)',
  },
  {
    title: 'Audio A/B-Vergleich & Lautheit',
    text: 'Schalten Sie nahtlos zwischen zwei Mischungen auf einer Zeitleiste um — mit gestapelten Wellenformen, Bereichs-Schleife, wechselndem A/B und Lautheit in LUFS & True Peak (dBTP).',
    image: 'compare.png',
    caption: 'Audio A/B-Vergleich mit Wellenformen und Lautheit',
    link: '/guide/compare',
    linkText: 'Comparing Versions (Englisch)',
  },
  {
    title: 'Formatrahmen, Einzelbild-PNG & Vorschaubild',
    text: 'Prüfen Sie den Bildausschnitt für Kino, Social Media oder Hochformat mit verschiebbaren Formatrahmen (2.39:1 bis 9:16), Safe Areas, PNG-Export einzelner Frames in voller Größe und jedem Frame als Vorschaubild des Videos.',
    image: 'guide/anim-guides.gif',
    caption: '9:16-Formatrahmen mit Safe Areas verschieben',
    link: '/guide/guides',
    linkText: 'Guides (Englisch)',
  },
  {
    title: 'Abnahmen & Fälligkeitsdaten',
    text: 'Versionen mit einem Klick abnehmen oder Änderungen anfordern. Fälligkeitsdaten erinnern Mitglieder automatisch am Vortag und am Tag selbst.',
    image: 'guide/approval-menu.png',
    caption: 'Abnahme-Menü in der Review-Ansicht',
    link: '/guide/reviewing#approvals-and-due-dates',
    linkText: 'Approvals & Due Dates (Englisch)',
  },
  {
    title: 'Review-Links & Live-Branding',
    text: 'Teilen Sie Projekte mit Kunden ganz ohne Nextcloud-Konto — mit Passwort, Ablaufdatum, Wasserzeichen, Download-Schalter, Aktivitätsprotokoll und eigenem Branding live bearbeitet. Ein Dialog mit Einstellungen, Reviewern und Aktivität, aus der Navigation, dem Asset-Menü, der Review-Ansicht oder Dateien.',
    image: 'guide/anim-branding.gif',
    caption: 'Review-Link in drei verschiedenen Brandings',
    link: '/guide/review-links',
    linkText: 'Review Links (Englisch)',
  },
  {
    title: 'Zurück in den Schnitt',
    text: 'Exportieren Sie Kommentare als Marker für DaVinci Resolve, Premiere Pro, Final Cut Pro, REAPER, Ableton Live, MIDI, WAV oder CSV, mit oder ohne interne Kommentare — oder drucken Sie das Review-Protokoll mit Standbild je Frame.',
    image: 'guide/export-menu.png',
    caption: 'Marker-Export für Schnitt- und Audiosoftware',
    link: '/guide/reviewing#exporting-markers-to-your-edit',
    linkText: 'Exporting markers (Englisch)',
  },
  {
    title: 'Arbeitet direkt mit Ihren Dateien',
    text: 'Deliver prüft Medien in Ihrer Nextcloud genau dort, wo sie liegen — ohne Kopieren oder Verschieben. Dateien mit Kommentaren werden automatisch gesperrt, damit sie nicht versehentlich überschrieben werden; die Seitenleiste in Dateien teilt sie per Review-Link.',
    image: 'guide/files-sidebar.png',
    caption: 'Deliver-Tab in Nextcloud Dateien',
    link: '/guide/files',
    linkText: 'Deliver and Files (Englisch)',
  },
  {
    title: 'Hintergrund-Uploads & Auto-Transcode',
    text: 'Uploads setzen sich nach Unterbrechungen fort und laufen im Hintergrund. Auch ohne ffmpeg auf dem Server erzeugt Ihr Browser beim Upload Proxies, Vorschauleisten und Wellenformen.',
    image: 'uploads.png',
    caption: 'Uploads im Hintergrund mit Verarbeitungsstand',
    link: '/guide/files#browser-processing-without-ffmpeg',
    linkText: 'Browser processing (Englisch)',
  },
  {
    title: 'Suche, Archivieren & Wiederherstellen',
    text: 'Durchsuchen Sie alle Projekte samt Kommentartexten. Fertige Projekte lassen sich archivieren, gelöschte Projekte und Assets mitsamt Kommentaren wiederherstellen.',
    image: 'guide/global-search.png',
    caption: 'Suche über alle Projekte und Kommentare',
    link: '/guide/deleting',
    linkText: 'Deleting and archiving (Englisch)',
  },
  {
    title: 'Voll mobiltauglich',
    text: 'Unterwegs im Browser oder als Web-App auf iOS und Android nutzbar, mit Push-Benachrichtigungen über die offizielle Nextcloud-App.',
    image: 'phone.png',
    caption: 'Deliver auf dem Smartphone',
    link: '/guide/phone',
    linkText: 'On a phone (Englisch)',
  },
]

const formatTiers = [
  {
    badge: 'Direkt abspielbar',
    tone: 'direct',
    hint: 'Kein Proxy nötig, solange die Datei unter der Proxy-Bitratengrenze liegt (Standard: 20 Mbit/s).',
    items: [
      { name: 'H.264 (8 Bit 4:2:0)', detail: 'Baseline, Main, High · MP4, MOV, MKV mit AAC oder MP3' },
      { name: 'VP8 & VP9', detail: 'WebM, MKV mit Opus oder Vorbis' },
      { name: 'Audio', detail: 'MP3, AAC, FLAC, Ogg (Vorbis, Opus, FLAC), WAV (PCM)' },
    ],
  },
  {
    badge: 'Proxy beim Upload',
    tone: 'proxy',
    hint: 'Ohne ffmpeg auf dem Server wandelt Ihr Browser diese Formate direkt beim Upload um (sofern er den Codec dekodiert).',
    items: [
      { name: 'H.264 10 Bit / 4:2:2', detail: 'High 10, 4:2:2, 4:4:4 · H.264 in WebM' },
      { name: 'H.265 / HEVC', detail: '8 und 10 Bit (bei passender Browser-/Hardware-Unterstützung)' },
      { name: 'ProRes & AV1', detail: 'ProRes auf CPU · VP8/VP9 in MP4 & MOV' },
      { name: 'AC-3 / E-AC-3', detail: 'Weitere Tonspuren in Videodateien' },
    ],
  },
  {
    badge: 'Braucht ffmpeg auf dem Server',
    tone: 'ffmpeg',
    hint: 'Erfordert ffmpeg auf Ihrem Nextcloud-Server für einen abspielbaren Proxy.',
    items: [
      { name: 'DNxHD', detail: 'Broadcast- / Schnitt-Codecs' },
      { name: 'MXF, AVI, MPEG-TS', detail: 'Nicht browserfähige Container' },
      { name: 'Weitere Audioformate', detail: 'Reine Audiodateien außerhalb der Direkt-Liste' },
    ],
  },
]

const formatExtras = [
  {
    title: 'Untertitel (ohne ffmpeg)',
    items: [
      { name: 'SRT', detail: 'eine Datei je Sprache' },
      { name: 'WebVTT', detail: 'eine Datei je Sprache' },
    ],
  },
  {
    title: 'Standbilder (ohne ffmpeg)',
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

[English](/) | Deutsch

**Multimedia-Review-Tool für Kreative.** Eine kostenlose, selbst gehostete Alternative zu Frame.io, direkt in Ihrer Nextcloud.

<p class="pre-release">Deliver steht kurz vor v1.0 und kann noch Fehler enthalten — bitte <a href="https://github.com/joshuabke/nextcloud-deliver/issues/new">melden Sie Auffälligkeiten auf GitHub</a>.</p>

[![Review-Ansicht mit Kommentaren, Zeichnung und Wellenform](docs/screenshots/review.png)](https://apps.nextcloud.com/apps/deliver)

<FeatureGallery
  :items="features"
  close-label="Schließen"
  prev-label="Zurück"
  next-label="Weiter"
/>

## Unterstützte Dateien

<SupportedFormats
  intro="Deliver spielt browserfähige Medien direkt ab und erzeugt bei Bedarf automatisch Proxies — entweder mit ffmpeg auf dem Server oder direkt im Browser während des Uploads."
  :tiers="formatTiers"
  :extras="formatExtras"
/>

<!--@include: ../../README_de.md{59,}-->
