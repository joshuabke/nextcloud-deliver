# Erste Schritte

Deliver prüft Video, Audio und Standbilder direkt dort, wo sie in Nextcloud Dateien liegen. Mit diesen fünf Schritten bringen Sie Medien vom Upload bis zur Kunden-Abnahme und zurück in Ihre Schnitt- oder Audiosoftware.

Fett gesetzte Begriffe entsprechen der Oberfläche von Deliver. Die weiterführenden Seiten sind auf Englisch.

![Projektübersicht](../../screenshots/guide/project-clean.png "Projektübersicht")

## 1. Projekt anlegen

Ein **Projekt** bündelt die Assets, die Sie gemeinsam prüfen. Zwei Wege führen dorthin:

1. **Neues leeres Projekt:** Öffnen Sie Deliver und klicken Sie auf **Neues Projekt**. Vergeben Sie einen Namen — Deliver legt automatisch einen passenden Ordner in Dateien an, sofern Sie das nicht abschalten.
2. **Vorhandener Ordner:** Klicken Sie in Deliver auf **Projekt aus einem Ordner**, oder öffnen Sie in Dateien die Seitenleiste des Ordners → Tab **Deliver** → **Diesen Ordner zum Projekt machen**.

![Schaltflächen für neues Projekt und Ordnerprojekt](../../screenshots/guide/new-project.png "Neues Projekt anlegen")

> [!TIP]
> Ein **Ordnerprojekt** aktiviert standardmäßig die **Automatische Aufnahme**: Jede Mediendatei in diesem Ordner — auch später hinzugefügte — wird automatisch zum Asset.

## 2. Dateien und Versionen hochladen

1. Ziehen Sie Mediendateien in Deliver auf Ihr Projekt, oder klicken Sie auf **Hochladen**.
2. Für eine neue **Version** desselben Assets haben Sie zwei Möglichkeiten:
   - Dateien als `…_v1`, `…_v2` benennen — Deliver stapelt sie automatisch als Versionen.
   - Im Menü (**⋯**) eines Assets **Neue Version hochladen** wählen.

![Asset-Menü mit neuer Version](../../screenshots/guide/asset-menu.png "Asset-Menü")

> [!NOTE]
> Wenn auf Ihrem Server kein ffmpeg läuft, laden Sie Videos am besten über Deliver hoch statt über einen Sync-Client. Ihr Browser erzeugt Proxy, Vorschauleiste, Wellenform und Scrub-Proxy dann direkt beim Upload ([Browser processing without ffmpeg](../../guide/files.md#browser-processing-without-ffmpeg), Englisch).

## 3. Prüfen und kommentieren

Öffnen Sie ein Asset für die Review-Ansicht:

1. Mit <kbd>Leertaste</kbd> (oder <kbd>J</kbd>/<kbd>K</kbd>/<kbd>L</kbd>) abspielen, mit <kbd>←</kbd> / <kbd>→</kbd> Frame für Frame springen.
2. <kbd>C</kbd> kommentiert den aktuellen Frame, <kbd>I</kbd> und <kbd>O</kbd> setzen einen **Bereich**.
3. Über das Stift-Symbol (**Aufs Bild zeichnen**) markieren Sie Stellen direkt im Bild.
4. Mit `@` erwähnen Sie Mitglieder; mit **Intern** bleibt ein Kommentar für Kunden unsichtbar.
5. <kbd>?</kbd> zeigt alle **Tastaturkürzel**; mit <kbd>+</kbd> und <kbd>-</kbd> zoomen Sie ins Bild.

> [!TIP]
> Ist ein Stück aus einer längeren Aufnahme geschnitten, etwa aus einem Konzert, verknüpfen Sie beide: in der Review-Ansicht des Stücks über das Ketten-Symbol (**Quelle und Auszüge**) → **Auszug aus einem anderen Asset …** → **Als Quelle nehmen**. Mitglieder sehen dann die Kommentare beider an der passenden Stelle, sofern beide Dateien ihre Startzeit aus derselben Aufnahme tragen. Reviewer sehen weiterhin nur die Kommentare des jeweiligen Assets ([Excerpts and their Source](../../guide/reviewing.md#excerpts-and-their-source), Englisch).

Alle Tastaturkürzel, Zeichnungen und Export-Formate stehen unter [Reviewing & exporting](../../guide/reviewing.md) (Englisch).

![Direkt auf einen Video-Frame zeichnen](../../screenshots/guide/anim-drawing.gif "Direkt auf einen Frame zeichnen")

## 4. Mit Kunden teilen

Kunden prüfen im Browser — ganz ohne Nextcloud-Konto:

1. Klicken Sie in der Projektnavigation auf **+** (**Review-Link erstellen**) neben **Links**, im Menü (**⋯**) eines Assets auf **Neuer Review-Link**, oder in der Review-Ansicht auf **Teilen** → **Review-Link erstellen**.
2. Wählen Sie im Tab **Einstellungen** das ganze Projekt oder einzelne Assets aus.
3. Optional: **Passwort**, **Ablaufdatum**, **Wasserzeichen** oder Download-Erlaubnis setzen.
4. **Link kopieren** — oder im Tab **Reviewer** über **Reviewer einladen** einer Person direkt ihren eigenen **Persönlichen Link** per E-Mail senden.

> [!TIP]
> Für Ihre Kunden gibt es eine kurze Anleitung auf Deutsch: [Für Reviewer](./for-reviewers.md).

Mehr zu Branding, Rechten und Aktivitätsprotokoll unter [Review Links](../../guide/review-links.md) (Englisch).

![Einstellungen eines Review-Links](../../screenshots/guide/link-settings.png "Review-Link-Einstellungen")

## 5. Abnehmen und zurück in den Schnitt

1. **Abnehmen:** Mitglieder mit **Abnehmen** sowie Reviewer auf einem Link mit Kommentarrecht öffnen **Abnehmen** und wählen **Diese Version abnehmen** oder **Änderungen anfordern**.
2. **Marker exportieren:** Klicken Sie in der Review-Ansicht auf **Exportieren**, um Kommentare als Marker für DaVinci Resolve, Premiere Pro, Final Cut Pro, REAPER, Ableton Live, MIDI, WAV oder CSV herunterzuladen (mit **Ohne interne Kommentare** für Dateien, die Sie weitergeben).
3. **Drucken oder als PDF sichern:** Über **Review-Protokoll drucken** erhalten Sie eine Übersicht mit Standbild zu jedem kommentierten Frame.
4. **Abschließen:** Ein **Fälligkeitsdatum** erinnert automatisch vor dem Termin; fertige Projekte lassen sich [archivieren](../../guide/deleting.md#archived-projects) (Englisch).

![Export-Menü für Marker](../../screenshots/guide/export-menu.png "Kommentare als Marker exportieren")

## Weiterlesen (Englisch)

| Thema | Seite |
| --- | --- |
| Tastaturkürzel, Zoom, Zeichnungen, Vorschaubild, Abnahmen & Export | [Reviewing & exporting](../../guide/reviewing.md) |
| Dateisperren & Browser-Proxies | [Deliver and Files](../../guide/files.md) |
| Berechtigungen, Zugriffsstufen & Team-Zugriff | [Permissions & team access](../../guide/permissions.md) |
| Review-Links, Branding & Sammelmails | [Review Links](../../guide/review-links.md) |
| Versionen stapeln, umnummerieren, abtrennen | [Versions](../../guide/versions.md) |
| Zwei Versionen vergleichen (Wischen, A/B) | [Comparing Versions](../../guide/compare.md) |
| Benachrichtigungen, Stummschalten, ungesehene Kommentare | [Notifications and Unseen Comments](../../guide/notifications.md) |
| Audio-Wellenform bedienen | [Reviewing audio](../../guide/audio.md) |
| Schnelle Antworten auf häufige Fragen | [FAQ](../../guide/faq.md) |
