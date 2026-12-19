---
title: Deliver
pageClass: readme
titleTemplate: Dokumentation
---

<script setup>
const features = [
  {
    title: 'Arbeitet direkt mit Ihren Dateien',
    text: 'Deliver prüft Medien in Ihrer Nextcloud genau dort, wo sie liegen — ohne Kopieren oder Verschieben. Dateien mit Kommentaren werden automatisch gesperrt, damit sie nicht versehentlich überschrieben werden.',
    image: 'guide/files-sidebar.png',
    caption: 'Deliver-Tab in Nextcloud Dateien',
    link: '/guide/files',
    linkText: 'Deliver and Files (Englisch)',
  },
  {
    title: 'Video-Review & Formatrahmen',
    text: 'Zeigen Sie Schnitte in einem frame-genauen Player mit verschiebbaren Formatrahmen für Kino, Social Media oder Hochformat, Safe Areas und PNG-Export einzelner Frames.',
    image: 'guide/anim-guides.gif',
    caption: '9:16-Formatrahmen mit Safe Areas verschieben',
    link: '/guide/guides',
    linkText: 'Guides (Englisch)',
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
    title: 'Kommentare, Zeichnungen & interne Notizen',
    text: 'Kommentieren Sie auf einen Frame, einen Bereich oder das ganze Asset — mit Zeichnungen direkt im Bild, Antworten, Reaktionen, Erwähnungen, Anhängen und internen Kommentaren nur fürs Team.',
    image: 'guide/anim-drawing.gif',
    caption: 'Direkt auf einen Video-Frame zeichnen',
    link: '/guide/reviewing',
    linkText: 'Reviewing & exporting (Englisch)',
  },
  {
    title: 'Versionen & direkter Vergleich',
    text: 'Neue Schnitte stapeln sich automatisch über den Dateinamen oder von Hand. Vergleichen Sie zwei Versionen nebeneinander, per Wischen oder A/B — inklusive Schleife und LUFS-Lautheit.',
    image: 'guide/anim-compare-wipe.gif',
    caption: 'Wisch-Vergleich zwischen Version 1 und 2',
    link: '/guide/compare',
    linkText: 'Comparing Versions (Englisch)',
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
    title: 'Hintergrund-Uploads & Auto-Transcode',
    text: 'Uploads setzen sich nach Unterbrechungen fort und laufen im Hintergrund. Auch ohne ffmpeg auf dem Server erzeugt Ihr Browser beim Upload Proxies, Vorschauleisten und Wellenformen.',
    image: 'uploads.png',
    caption: 'Uploads im Hintergrund mit Verarbeitungsstand',
    link: '/guide/files#derived-media-from-your-browser',
    linkText: 'Derived media (Englisch)',
  },
  {
    title: 'Review-Links & Live-Branding',
    text: 'Teilen Sie Projekte mit Kunden ganz ohne Nextcloud-Konto — mit Passwort, Ablaufdatum, Wasserzeichen, Download-Schalter, Aktivitätsprotokoll und eigenem Branding live bearbeitet.',
    image: 'guide/anim-branding.gif',
    caption: 'Review-Link-Branding live anpassen',
    link: '/guide/review-links',
    linkText: 'Review Links (Englisch)',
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
    title: 'Zurück in den Schnitt',
    text: 'Exportieren Sie Kommentare als Marker für DaVinci Resolve, Premiere Pro, Final Cut Pro, REAPER, Ableton Live, MIDI, WAV oder CSV — oder drucken Sie das Review-Protokoll mit Standbild je Frame.',
    image: 'guide/export-menu.png',
    caption: 'Marker-Export für Schnitt- und Audiosoftware',
    link: '/guide/reviewing#exporting-markers-to-your-edit',
    linkText: 'Exporting markers (Englisch)',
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
</script>

# Deliver

[English](/) | Deutsch

**Multimedia-Review-Tool für Kreative.** Eine kostenlose, selbst gehostete Alternative zu Frame.io, direkt in Ihrer Nextcloud.

> [!NOTE]
> Deliver steht kurz vor v1.0 und hat noch einige Fehler. Bitte helfen Sie mit und [legen Sie ein Issue an](https://github.com/joshuabke/nextcloud-deliver/issues/new) für alles, was Ihnen auffällt!

[![Review-Ansicht mit Kommentaren, Zeichnung und Wellenform](docs/screenshots/review.png)](https://apps.nextcloud.com/apps/deliver)

## Was es kann

<FeatureGallery
  :items="features"
  gallery-label="Alle Screenshots als Galerie öffnen"
  close-label="Schließen"
  prev-label="Zurück"
  next-label="Weiter"
/>

<!--@include: ../../README_de.md{31,}-->
