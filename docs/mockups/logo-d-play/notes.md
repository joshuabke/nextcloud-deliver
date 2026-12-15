# Deliver: Logo mit D und Play

Wunsch von Joshua (15.12.2026): Das heutige Icon ist ein Play-Dreieck im Umriss (`img/app.svg`, `img/app-dark.svg`, `src/icon.svg`, 24 × 24, Strich 3, runde Ecken). Der Play-Gedanke bleibt; der Play-Button soll den Charakter eines D bekommen, des Anfangsbuchstabens von Deliver, und modern aussehen. Ein Entwurf, nichts an `img/` oder `src/` geändert.

`index.html` zeigt jede Variante weiß in einer nachgebauten Kopfleiste (20 px neben gefüllten Nachbar-Icons), weiß auf Blau und auf Schwarz, schwarz auf Weiß, je in 16/24/32/64 px, und als Kachel in 64/128/256 px, mit dem heutigen Icon zum Vergleich. Alle Größen sind echte Pixelgrößen.

## Dateien

Je Variante unter `variants/<variante>/`:

- `app.svg` weiß (wie `img/app.svg`), `app-dark.svg` schwarz (wie `img/app-dark.svg`), `icon.svg` mit `currentColor` (wie `src/icon.svg`), alle 24 × 24;
- `tile.svg` die farbige Kachel, 256 × 256, weiß auf #0082c9 mit Eckradius 56, wie die Kachel in `prototypes/drive-review/icons/` auf `explore-standalone-deliver-google-drive`. Die Glyphe ist das 24er-Raster mal 7, um 44 px eingerückt; PNGs in anderen Größen lassen sich daraus rendern.

## Varianten

- **A · Spitzbogen, Strich** (`a-spitzbogen-strich`): Das heutige Dreieck behält Rücken und Spitze, seine beiden Seiten wölben sich nach außen wie der Bauch eines D. Gleicher Strich wie heute (3, runde Ecken); der Winkel an der Spitze geht von 65° auf etwa 113°, so liest sich die Form als D mit Spitze.
- **B · Spitzbogen, Fläche** (`b-spitzbogen-flaeche`): A als Fläche, Ecken gerundet. Wiegt so viel wie die gefüllten Nachbar-Icons; bei 16 px wird sie zum Keil, das D tritt hinter die Spitze zurück.
- **C · Negativ-Play im D** (`c-negativ-play`): ein gefülltes D (gerader Rücken, Halbkreis-Bauch), aus dem ein gerundetes Play-Dreieck ausgestanzt ist. Am deutlichsten beides zugleich und auch bei 16 px klar (Dreieck etwa 5 × 6 px, Wände 3 px). Liest sich aber zuerst als D und dann als Play, also eher Buchstabe mit Play als Play-Button mit D.
- **D · D-Rahmen** (`d-d-rahmen`): die Strichfassung von C, ein D im Umriss mit gefülltem Play darin. Ab 32 px schön, bei 16 px läuft das kleine Dreieck im Rahmen zu.
- **E · Rundspitze** (`e-rundspitze`): ein Play-Dreieck mit sehr großem Radius an der Spitze (7 von 24), der Rücken bleibt gerade. Die schrägen Kanten wirken bei 16 px wie ein Etikett oder ein Lautsprecher, weder D noch Play ganz.
- **F · Halbbogen** (`f-halbbogen`): oben die gerade Kante des Dreiecks, unten der Viertelbogen eines D. Asymmetrisch und eigen; klein liest es sich fast wie das heutige Play, der D-Anteil zeigt sich erst ab 32 px.

Verworfen, nicht in der Seite: ein abgesetzter senkrechter Balken mit Spitzbogen daneben (D aus zwei Teilen). Es liest sich als Medientaste „zum Anfang“ bzw. „nächster Titel“, also als Bedienelement statt als Marke.

Alle Formen sind selbst gezeichnet (Geraden, Kreis- und Ellipsenbögen, Bézierkurven im 24er-Raster) und lehnen sich an keine fremde Marke an.

## Empfehlung

**A · Spitzbogen, Strich.** Sie ist die kleinste Änderung am heutigen Icon (gleicher Strich, gleiche Ecken, gleicher Rücken), bleibt also als Deliver wiedererkennbar, und zeigt trotzdem bei jeder Größe ab 16 px beide Lesarten: die Spitze als Play, den gewölbten Bauch als D. Sie braucht keine feinen Innenformen, die klein zulaufen, und trägt als Kachel bis 256 px.

Zweite Wahl ist **C**, falls das Icon in der Kopfleiste so viel Gewicht haben soll wie die gefüllten Nachbar-Icons: Sie ist die markanteste und bei 16 px schärfste Variante, betont aber den Buchstaben stärker als den Play-Button.

## Screenshots

- `overview.png`: alle Varianten nebeneinander (Kopfleiste und hell in 16 und 24 px, Kachel 128 px).
- `heute-und-a.png`: das heutige Icon und die Empfehlung A in allen Größen.
- `kopfleiste.png`: alle Varianten in der nachgebauten Kopfleiste.

Gerendert mit Chromium headless (Playwright chromium-1208) in 1:1-Pixeln.

## C mit großem Play (15.12., auf Wunsch)

- **C2** (`c2-negativ-play-gross`): das Play so groß, dass das D rundum mindestens 2,5 Einheiten breit bleibt (bei 16 px etwa 1,7 px). Dreieck etwa doppelt so hoch wie in C.
- **C3** (`c3-negativ-play-maximal`): dasselbe mit 2 Einheiten Wand (bei 16 px etwa 1,3 px), das Maximum, bevor das D bei 16 px zerfällt.
- Vergleich: `c-gross.html`, `c-gross.png`.

## Gewählt: C2, Play weiter rechts (15.12., Joshua)

`c2r-negativ-play-rechts`: wie C2, das Play beginnt eine Einheit weiter rechts (x 7,5 statt 6,5) und ist dafür etwas kleiner (halbe Höhe 6,3 statt 6,85), damit der Rand am Bauch 2,5 bleibt. Vergleich: `c2-rechts.html`, `c2-rechts.png`. Noch nicht in `img/` und `src/` eingebaut.
