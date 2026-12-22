# Deliver

[English](README.md) | Deutsch

**Multimedia-Review-Tool für Kreative.** Eine kostenlose, selbst gehostete Alternative zu Frame.io, direkt in Ihrer Nextcloud.

> [!NOTE]
> Deliver steht kurz vor v1.0 und hat noch einige Fehler. Bitte helfen Sie mit und [legen Sie ein Issue an](https://github.com/joshuabke/nextcloud-deliver/issues/new) für alles, was Ihnen auffällt!

[![Die Review-Ansicht: ein interner Kommentar, ein Kommentar auf einen Bereich mit Zeichnung, Antwort und Reaktion, die Wellenform in der Leiste unter dem Video](docs/screenshots/review.png)](https://apps.nextcloud.com/apps/deliver)

## Was es kann

- 📂 **Arbeitet mit Ihren Dateien:** Deliver prüft die Dateien in Ihrer Nextcloud dort, wo sie liegen, ohne sie zu kopieren oder zu verschieben. Ohne ffmpeg auf dem Server laden Sie am besten über Deliver hoch, damit abgeleitete Medien erzeugt werden.
- 🎥 **Video-Review:** Zeigen Sie Ihren Kunden Ihre Videos in einem Player für Feedback, mit Formatrahmen für andere Seitenverhältnisse, die sich über das Bild schieben lassen, Zoomen und Verschieben des Bildes am Desktop, jedem Frame als PNG in voller Größe oder als Vorschaubild des Videos und Tastaturkürzeln wie in Frame.io, aufgelistet mit `?`
- 🎧 **Audio-Review** mit einer zoombaren Wellenform zur einfachen Navigation
- 🎯 **Kommentare auf einen Frame, einen Bereich oder zum ganzen Asset** mit Zeichnungen (alle eines Frames zugleich), Antworten, Reaktionen, Erwähnungen und Anhängen; interne Kommentare nur für Mitglieder, die sich aus Exporten weglassen lassen, ein Link zu jedem Kommentar, Filter und Sortierung
- 🗂️ **Versionen** stapeln sich nach Dateiname oder manuell (`…_v1`, `…_v2`); zwei davon nebeneinander, per Wischen oder A/B vergleichen, auch einen Bereich in Schleife, mit der Lautheit beider in LUFS und True Peak
- ✂️ **Auszüge:** ein Stück mit der längeren Aufnahme verknüpfen, aus der es geschnitten ist; Mitglieder sehen die Kommentare beider, jeweils an der passenden Stelle
- ✅ **Abnahmen** mit Fälligkeitsdaten und Erinnerungen
- ⚡ **Auto-Transcode:** Auch auf Installationen ohne ffmpeg erzeugt Deliver beim Upload bei Bedarf Proxies und abgeleitete Medien.
- 🔗 **Review-Links für Kunden:** Passwort, Ablaufdatum, Wasserzeichen, Downloads, wer was angesehen hat, und Ihr eigenes Branding: Logo, Farben und Hintergrund, live bearbeitet
- 🔔 **Benachrichtigungen**, sobald eine neue Version zum Review bereit ist; Reviewer erhalten ihre Mails sofort oder als stündliche oder tägliche Sammelmail
- ⬆️ **Uploads in Deliver** setzen sich nach einer Unterbrechung fort, laufen im Hintergrund und zeigen die Verarbeitung bis zum Ende
- 🔎 **Suche** über alle Projekte, auch im Text der Kommentare; fertige Projekte archivieren, gelöschte Projekte und Assets mit ihren Kommentaren wiederherstellen
- 🎬 **Zurück in den Schnitt:** Kommentare mit einem Bild jedes Frames drucken oder als PDF sichern und als Marker exportieren für
  - Video: DaVinci Resolve (EDL), Premiere Pro (FCP7 XML), Final Cut Pro (FCPXML), CSV
  - Audio: WAV-Marker, MIDI, REAPER-Regionen, Ableton Live Set
- 📱 **Voll mobiltauglich:** als Web-App auf iOS und Android, Benachrichtigungen über die offizielle Nextcloud-App


## Unterstützte Dateien

Ohne ffmpeg auf dem Server erzeugt der Browser, der eine Datei hochlädt, einen Proxy davon, wenn die Datei nicht abspielbar ist. Eine direkt abspielbare Datei braucht keinen Proxy, außer ihre Bitrate liegt über der Proxy-Bitratengrenze des Admins (standardmäßig 20 Mbit/s). Der hochladende Browser muss den Codec dafür dekodieren können.

**Direkt abspielbar**

- H.264, 8 Bit 4:2:0 (Baseline, Main, High), in MP4, MOV und MKV, mit AAC- oder MP3-Ton
- VP8 und VP9 in WebM und MKV, mit Opus- oder Vorbis-Ton
- Audio: MP3, AAC, FLAC, Ogg (Vorbis, Opus, FLAC), WAV (PCM)

**Proxy beim Upload erzeugt**

- H.264 mit 10 Bit oder 4:2:2 (High 10, High 4:2:2, High 4:4:4) und H.264 in WebM
- H.265, 8 und 10 Bit (die meisten Kombinationen aus Browser und Hardware unterstützen ihn)
- VP8 und VP9 in MP4 und MOV
- AV1
- ProRes (auf der CPU)
- AC-3, E-AC-3 und anderer Ton in Videodateien

**Braucht ffmpeg**

- DNxHD
- MXF, AVI, MPEG-TS
- Audiodateien ohne Video in anderen Formaten

- Untertitel: SRT und WebVTT, eine Datei je Sprache
- Bilder: JPEG, PNG, WebP, GIF, AVIF

## Roadmap

- **1.1 – Takes:** die Takes einer Aufnahmesitzung auf einer Zeitleiste vergleichen, an derselben Stelle zwischen ihnen springen und den passenden kommentieren

## Installation

Installieren Sie **Deliver** aus dem Nextcloud App Store: *Apps → Multimedia → Deliver*. Es braucht Nextcloud 33 bis 35 und PHP 8.2 oder neuer. Wie es mit gehosteter Nextcloud zurechtkommt, steht [unten](#gehostete-nextcloud).

Alles andere ist optional:

- **ffmpeg und ffprobe** auf dem Server, für Proxies, Vorschauleisten, Scrub-Proxies und Hardware-Encoding ([Derived media](docs/admin.md#derived-media)). Shared Hosting ohne sie funktioniert auch: Über https erzeugt der hochladende Browser, was er dekodieren kann, und die Formate unter *Braucht ffmpeg* oben bleiben außen vor.
- **Der Movie-Vorschau-Provider**, damit Listen von jedem Video ein Standbild statt eines Symbols zeigen.
- **[notify_push](https://github.com/nextcloud/notify_push)**, damit neue Kommentare offene Review-Ansichten sofort erreichen statt nach einigen Sekunden.

Die Einzelheiten stehen in [docs/admin.md](docs/admin.md) (Englisch); ein Compose-Setup für einen eigenen Server liegt in [deploy/](deploy/README.md).

## Gehostete Nextcloud

Deliver läuft ohne ffmpeg und ohne Shell, also auch auf einer Managed Nextcloud. Diese beiden Anbieter empfehlen wir; [docs/admin.md](docs/admin.md#hosted-nextcloud) (Englisch) vergleicht viele weitere, mit dem Datum der Prüfung.

| Anbieter | Installierbar | ffmpeg | Shell / `occ` | Geprüft | Anmerkung |
| --- | --- | --- | --- | --- | --- |
| wolkesicher.de (Managed Standard) | ✅ | ✅ | ❌ | 2026-11 | `ffmpeg` in den Managed-Standardtarifen enthalten; SSH/`occ` nur mit Upgrade |
| Hetzner Storage Share | ✅ | ❌ | ❌ | 2026-10 | Managed SaaS (nicht Hetzner Cloud VPS); `ffmpeg` steht auf der Roadmap des Anbieters |

## Dokumentation

- [Erste Schritte](docs/de/guide/index.md): vom Projekt über Kommentare und Review-Links bis zur Abnahme

Die übrige Dokumentation ist auf Englisch:

- [Using Deliver](docs/guide/index.md): wie Deliver mit Dateien arbeitet, gelöschte und archivierte Projekte, das Smartphone, Audio, Vergleichen, Formatrahmen, interne Kommentare und Untertitel
- [Running Deliver](docs/admin.md): Anforderungen, die Erzeugung abgeleiteter Medien, Hardware-Encoder, Live-Updates, Mails an Reviewer, Fehlersuche, gehostete Nextcloud
- [Developing Deliver](docs/development.md): die Entwicklungsinstanz, Tests, Pakete und Releases
- [API](docs/api.md): die OCS-API und was Reviewer erreichen
- [FAQ](docs/guide/faq.md): kurze Antworten auf die häufigsten Fragen
- [Security](SECURITY.md): wie Sie eine Sicherheitslücke melden
- [Glossar](CONTEXT.md), [Entscheidungen](docs/adr/) und die [Spezifikation](docs/spec-v2.md)
- [Changelog](CHANGELOG.md)

## Lizenz

AGPL-3.0-or-later. Das Filmmaterial in den Screenshots stammt aus *Tears of Steel*, (CC) Blender Foundation | [mango.blender.org](https://mango.blender.org), CC BY 3.0.
