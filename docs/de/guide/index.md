# Erste Schritte

Deliver prüft Video, Audio und Bilder in Ihrer Nextcloud dort, wo sie in Dateien liegen. Diese Schritte führen einen Schnitt von Dateien bis zur Abnahme durch Ihren Kunden.

Die fett gesetzten Begriffe sind die aus der Oberfläche von Deliver; das übrige Handbuch gibt es nur auf Englisch.

![Ein Projekt in Deliver: seine Assets als Karten mit Versionen, Kommentaren und Fälligkeitsdaten](../../screenshots/project.png "Ein Projekt: Jede Karte ist ein Asset, mit seiner neuesten Version.")

## Ein Projekt anlegen

Ein **Projekt** fasst die Assets zusammen, die gemeinsam geprüft werden. In der Projektliste von Deliver legt **Neues Projekt** eines mit Namen an, samt eigenem Ordner in Dateien, solange Sie das nicht abschalten; **Projekt aus einem Ordner** macht einen vorhandenen Ordner zum **Ordnerprojekt**. In Dateien bietet der Deliver-Tab in der Seitenleiste eines Ordners ebenfalls **Diesen Ordner zum Projekt machen** an. Ein Ordnerprojekt nimmt jede Mediendatei in seinem Ordner auf, auch spätere (**Automatische Aufnahme**).

## Schnitte hochladen

Legen Sie Dateien in Deliver auf dem Projekt ab, oder wählen Sie **Hochladen**. Eine Datei, die schon in Dateien liegt, kommt über die automatische Aufnahme dazu oder über den Deliver-Tab ihrer Seitenleiste. Ohne ffmpeg auf dem Server laden Sie am besten über Deliver hoch: Dann erzeugt Ihr Browser, was der Server nicht kann ([Derived media from your browser](../../guide/files.md#derived-media-from-your-browser), Englisch).

## Versionen stapeln

Ein neuer Schnitt desselben Stücks ist eine neue **Version** seines Assets. Dateien mit `…_v1`, `…_v2` im Namen stapeln sich von selbst; **Neue Version hochladen** im Menü eines Assets stapelt eine von Hand. [Vergleichen](../../guide/compare.md) (Englisch) spielt zwei Versionen nebeneinander ab.

## Kommentieren

Öffnen Sie ein Asset, um es zu prüfen. Halten Sie auf einem Frame an und schreiben Sie in **Kommentar schreiben …**: <kbd>C</kbd> kommentiert den Frame, <kbd>I</kbd> und <kbd>O</kbd> setzen einen Bereich, und eine Zeichnung auf dem Bild zeigt, was Sie meinen. Mitglieder werden über neue Kommentare und Antworten benachrichtigt. Mit **Intern** bleibt ein Kommentar unter den Mitgliedern ([Internal Comments](../../guide/internal-comments.md), Englisch).

## Mit Kunden teilen

**Review-Link erstellen** legt einen [Review-Link](../../guide/review-links.md) (Englisch) an: für das ganze Projekt oder die Assets, die Sie auswählen, mit Passwort, Ablaufdatum, Wasserzeichen und Downloads nach Ihrer Wahl. Reviewer öffnen ihn im Browser, ohne Konto. **Reviewer einladen** gibt einer Person einen eigenen persönlichen Link.

## Abnehmen und zurück in den Schnitt

Mitglieder mit **Abnehmen** und Reviewer, deren Link Kommentare erlaubt, nehmen eine Version ab oder fordern Änderungen an. Ein **Fälligkeitsdatum** erinnert die Mitglieder am Vortag und am Tag selbst. **Exportieren** bringt die Kommentare als Marker in Ihre Schnitt- oder Audiosoftware, und **Review-Protokoll drucken** druckt sie mit einem Bild jedes Frames. Ein fertiges Projekt lässt sich [archivieren](../../guide/deleting.md#archived-projects) (Englisch).
