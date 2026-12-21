# ZwiebelCutter 🧅

Ein Videoeditor, der komplett im Browser läuft. Alle Medien werden lokal auf deinem Rechner verarbeitet – kein Upload, kein Server, keine Registrierung, kein Wasserzeichen, keine Exportlimits.

Funktional orientiert er sich an professionellen Schnittprogrammen (Arbeitsbereiche, Inspector, Keyframes, mehrspurige Timeline), soll aber so einfach zu bedienen sein wie ein Social-Media-Editor. Mit dem Schalter **Einfach / Profi** oben rechts blendest du fortgeschrittene Werkzeuge ein oder aus.

> **Stand: Phasen 1–9** (siehe [ROADMAP.md](ROADMAP.md)). Was noch fehlt, steht unten unter „Ehrliche Grenzen“.

## Schnellstart

Voraussetzung: [Node.js](https://nodejs.org) 20 oder neuer.

```bash
git clone https://github.com/JoniZibl/ZwiebelCutter.git
```

```bash
cd ZwiebelCutter
```

```bash
npm install
```

```bash
npm run dev
```

Danach **http://localhost:5173** in **Chrome oder Edge** (Version 120+) öffnen.

Produktions-Build (statische Dateien in `dist/`, auf jedem Webserver nutzbar):

```bash
npm run build
```

```bash
npm run preview
```

Tests der Timeline-Logik: `npm test`

## Öffentliche Webseite (GitHub Pages)

Der Workflow `.github/workflows/pages.yml` baut die App bei jedem Push und stellt sie auf GitHub Pages bereit – öffentlich, ohne Anmeldung. Einmalig einschalten: Repository → **Settings → Pages → Source: GitHub Actions**. Adresse danach: `https://jonizibl.github.io/ZwiebelCutter/`.

## Auf dem Handy

ZwiebelCutter erkennt Handys und kleine Tablets und zeigt dann eine eigene Oberfläche: Vorschau oben, Timeline darunter, Werkzeuge unten (im Querformat links). Ist ein Clip ausgewählt, zeigt die Leiste seine Werkzeuge (Teilen, Tempo, Animation, Position, Farbe, Effekte, Ton, Automatisch, Verfolgen, Keyframes …). Jedes Werkzeug öffnet ein Fenster mit genau diesem Abschnitt – es sind dieselben Funktionen wie am Rechner.

- **Timeline:** wischen = scrollen, zwei Finger = zoomen, antippen = Clip auswählen (auf leerer Fläche: Abspielposition setzen), **lange drücken und ziehen** = Clip verschieben, lange drücken und loslassen = Kontextmenü, die hellen Griffe am ausgewählten Clip = kürzen/verlängern
- **Vorschau:** ausgewählten Clip mit einem Finger verschieben, mit zwei Fingern skalieren und drehen (rastet bei 0°/90° ein)
- **Regler und Zahlen:** auf die Zahl oder den Regler drücken, kurz halten (oder gleich seitlich ziehen) und den Finger bewegen – über dem Finger erscheint der Wert groß. Antippen lässt nichts springen. Wer den Finger beim Ziehen nach oben oder unten vom Regler wegbewegt, regelt feiner. Senkrecht wischen scrollt weiter ganz normal. **Einmal antippen** öffnet bei Zahlen das ZwiebelCutter-Zahlenfeld (große Tasten, ±1/±10-Schritte, erlaubter Bereich) statt der Handy-Tastatur.
- **Medien:** Medien antippen (mehrere möglich), dann „Einfügen“ (an der Abspielposition) oder „Ans Ende“
- Umschalten zwischen Handy- und Desktop-Ansicht: Menü ☰ → „Desktop-Ansicht“ bzw. am Rechner Ansicht → „Handy-Ansicht“
- **Vollbild beim Antippen:** Im Browser wechselt die App beim ersten Tippen in den Vollbildmodus, ohne Adress- und Navigationsleiste. Verlässt man ihn (Zurück-Geste), holt das nächste Tippen ihn zurück. Abschaltbar im Menü ☰ → „Vollbild beim Antippen“. Ehrlich: Safari auf dem iPhone erlaubt Webseiten keinen Vollbildmodus. Dort startet die App ohne Leisten, wenn man sie über „Teilen → Zum Home-Bildschirm“ hinzufügt.

**Als App installieren (PWA):** In Chrome auf Android im Menü ☰ auf „App installieren“ tippen (oder Chrome-Menü → „Zum Startbildschirm hinzufügen“). Die App startet dann im Vollbild, funktioniert offline und erscheint im **Teilen-Menü**: Videos aus Galerie oder Messenger direkt an ZwiebelCutter teilen. Auf dem iPhone: in Safari „Teilen → Zum Home-Bildschirm“.

**Android-App (APK):** Der Workflow `.github/workflows/android.yml` verpackt die App bei jedem Push mit [Capacitor](https://capacitorjs.com) und stellt die APK unter Releases → „android-latest“ bereit: [ZwiebelCutter.apk](https://github.com/JoniZibl/ZwiebelCutter/releases/download/android-latest/ZwiebelCutter.apk). Zum Installieren die Datei auf dem Handy öffnen und „Aus unbekannten Quellen installieren“ erlauben. Exporte landen in **Dokumente/ZwiebelCutter**, danach öffnet sich das Teilen-Menü. Lokal bauen: Node 24, Java 21 und Android SDK, dann `npm run build` und `./scripts/android-prepare.sh`, anschließend `cd android && ./gradlew assembleDebug`.

## Design: „Schicht für Schicht“

Eine rote Zwiebel besteht aus Schichten – genau wie jeder Videoschnitt. Darauf baut die Oberfläche auf:

- **Fließende Farbverläufe:** Wo gerade nichts passiert (leere Vorschau, Startbildschirm), ziehen weiche Farbwolken und zwei langsame Wellen vorbei. Sobald Clips in der Vorschau liegen, steht der Hintergrund still. Die Zwiebelform steckt im Logo, im Abspielkopf und in der Auswahl (zwei Ringe: innen Perlmutt, außen Zwiebelrot).
- **Zwiebelhaut als Material:** Panels sind wie dünne Häute – oben vom Licht gestreift, mit hellem Rand an der Oberkante und feinem Papierkorn über allem.
- **Farben:** Schale (Aubergine-Schwarz) für den Hintergrund, Haut für Panels, Perlmutt für Text, Zwiebelrot für Hauptaktionen, Schalengold für Abspielkopf, Marker und Keyframes, Lauchgrün für Ton.
- **Schrift:** Bricolage Grotesque für Marke, Überschriften, Navigation und Knöpfe; Figtree für Fließtext; JetBrains Mono nur für Timecodes.
- **Gefühl:** Knöpfe geben beim Drücken federnd nach, Dialoge und Fenster gleiten weich herein, ein Schnitt fährt als Lichtschnitt durch die Timeline (auf dem Handy mit kurzem Vibrieren).
- **Leere Projekte:** Statt eines schwarzen Rechtecks zeigt die Vorschau den nächsten Schritt. Dateien kann man direkt dorthin ziehen.
- **Barrierearm:** Wer im System „Bewegung reduzieren“ eingestellt hat, bekommt keine Animationen. Das frühere, kühle Farbthema „Graphit“ gibt es weiter in den Einstellungen.

## Einführung beim ersten Start

Wer ZwiebelCutter zum ersten Mal öffnet, wird kurz begrüßt (jederzeit überspringbar):

1. **Willkommen** – was ZwiebelCutter verspricht (bleibt auf dem Gerät, kein Konto, kein Wasserzeichen) und die Sprache.
2. **Einfach oder Profi** – wie viel man am Anfang sehen will; später oben rechts umschaltbar.
3. **Womit anfangen?** – das **Beispielprojekt** (vier auf dem Gerät gezeichnete Landschaften mit Kamerafahrten, Überblendungen, Titeln und Musik aus der Bibliothek – alles frei bearbeitbar) oder gleich das eigene Video.

Danach zeigt ein **Rundgang** die wichtigsten Bereiche: Vorschau, Timeline, Medien, Eigenschaften, Arbeitsbereiche, Einfach/Profi, Befehlssuche und Export (am Handy: Vorschau, Timeline, Werkzeuge, Export). Pfeiltasten blättern, Esc beendet. Rundgang und Beispielprojekt gibt es jederzeit wieder unter „Hilfe“, im Handy-Menü, in der Befehlssuche und (Beispiel) auf dem Startbildschirm. Wer die App schon vorher benutzt hat, wird nicht unterbrochen.

## Startbildschirm und Teilen

Wer ein Projekt öffnet oder neu anlegt, bekommt den **Zwiebelregen**: Wie der Zeichenregen aus „Matrix“ fallen Spalten aus Zwiebeln über den Bildschirm, decken den Startbildschirm zu und geben beim Weiterfallen das Projekt frei (das lädt währenddessen schon). Bei „Bewegung reduzieren“ gibt es stattdessen eine schlichte Überblendung.

Beim Öffnen begrüßt dich ein ruhiger Startbildschirm mit nur drei Dingen:

- **Neues Projekt:** Querformat, Hochformat oder Quadrat – ein Klick, und das Projekt hat das richtige Format.
- **Weiter bearbeiten:** das zuletzt bearbeitete Projekt, groß mit Vorschaubild. Enter oder Esc bringt dich direkt hin.
- **Deine Projekte:** alle älteren Projekte als Karten mit Vorschaubild, Länge und Datum. Über „…“: Teilen, Umbenennen, Löschen (mit Rückgängig). Ab neun Projekten erscheint eine Suche.

Unten stehen leise: mit Vorlage starten, Datei öffnen, Live-Sitzung beitreten und „Beim Öffnen zeigen“. Videos, die man auf den Startbildschirm zieht, werden zu einem neuen Projekt. Erreichbar ist er jederzeit über das Logo oben links, das Datei-Menü oder die Befehlssuche.

**Projekte weitergeben (Projektpaket `.zwiebel`):** „Teilen“ packt ein Projekt samt aller Videos, Bilder und Töne in eine einzige Datei. Auf dem Handy öffnet sich das Teilen-Menü (WhatsApp, AirDrop, Mail …), am Computer wird die Datei gespeichert. Wer sie im ZwiebelCutter öffnet (Datei öffnen oder einfach auf den Startbildschirm ziehen), hat das komplette Projekt – es wird als eigene Kopie angelegt, nichts wird überschrieben.

Ehrlich: Eine öffentliche Online-Mediathek, in die man Projekte hochlädt, bräuchte einen eigenen Server – den hat der ZwiebelCutter bewusst nicht. Weitergeben geht deshalb über das Paket oder live über den Einladungslink. Medien, die gerade nicht verbunden sind (z. B. nach einem Neustart ohne Dateizugriff), können nicht ins Paket; das wird beim Teilen angezeigt. Im Claude-Fenster lassen sich keine Pakete speichern.

## Magie

Werkzeuge, die viel Arbeit auf einmal abnehmen. Alles läuft im Browser, nichts wird hochgeladen.

- **Erster Schnitt per Knopfdruck:** Videos, Fotos und ein Lied importieren, dann auf „Erster Schnitt“ (leere Bühne, Zauberstab in den Medien oder Befehlssuche). Der ZwiebelCutter sieht sich jede Aufnahme an und bewertet Schärfe, Belichtung, Kontrast und Bewegung. Dann nimmt er die besten Stellen jeder Aufnahme und schneidet sie im Takt der Musik zusammen. Wählbar sind die Länge (ganzes Lied, 15, 30 oder 60 s) und das Tempo (ruhig oder lebhaft). Ohne Musik wird in festen Abständen geschnitten, mit Originalton. Ein Klick auf „Rückgängig“ holt den alten Stand zurück.
- **Schneiden über Text:** Im Reiter „Text“ (links neben Audio) steht, was in den Clips gesagt wird. Ein Klick auf ein Wort springt dorthin, das gerade gesprochene Wort leuchtet mit. Wörter markieren (Klick, Shift-Klick oder ziehen) und Entf drücken: Bild und Ton werden an dieser Stelle herausgeschnitten, die Lücke schließt sich. „Füllwörter entfernen“ nimmt alle „äh“, „ähm“ und „hm“ heraus, „Pausen kürzen“ kürzt jede Pause über einer Sekunde auf eine kurze Atempause. Die Abschrift wird einmal erstellt und im Projekt gespeichert.
- **Zooms beim Sprechen:** Im Reiter „Text-Schnitt“ setzt „Zooms setzen“ an jedem neuen Satz einen Wechsel: abwechselnd normal und näher, bei Ausrufen noch näher. So wirkt ein Video, in dem jemand in die Kamera spricht, lebendig wie auf YouTube oder TikTok. Stärke (leicht, mittel, deutlich) und Art (harter Sprung oder kurzes Gleiten) sind wählbar. Mit „Auf Gesicht“ (Standard) wird das Gesicht gesucht und beim Zoomen an seiner Stelle gehalten, statt zur Bildmitte zu zoomen. „Entfernen“ nimmt die Zooms wieder heraus.
- **Musik an die Videolänge anpassen:** Musikclip wählen, dann unter „Automatisch“ auf „Musik an Videolänge anpassen“. Ist das Lied zu lang, werden ganze Takte aus der Mitte herausgenommen; ist es zu kurz, wird ein Mittelteil im Takt wiederholt. Anfang und Schluss des Lieds bleiben erhalten, und die Musik endet mit dem letzten Bild. Nur ein kleiner Rest (unter einem Takt) wird am Ende weich ausgeblendet.
- **Für alle Plattformen exportieren:** Ganz oben auf der Export-Seite wählt man die Formate 16:9 (YouTube, LinkedIn), 9:16 (Reels, TikTok, Shorts, Story), 4:5 (Instagram-Feed) und 1:1 (Quadrat). Ein Klick erstellt je Format eine MP4-Datei, nacheinander in der Warteschlange. Angezeigt wird, wie viel vom Bild abgeschnitten wird und für welche Plattform das Video zu lang ist. Mit „Ausschnitt folgt Gesichtern“ (Standard) wandert der Ausschnitt beim Beschneiden ruhig mit dem Gesicht mit, statt stur die Mitte zu zeigen.
- **Schichten in 3D:** Das Ebenen-Symbol unter der Vorschau fächert das aktuelle Bild in seine Spuren auf: unten das Video, darüber Bild-im-Bild, Titel und Untertitel. Mit der Maus dreht man die Ansicht, mit dem Mausrad fächert man weiter auf. Ein Klick auf eine Schicht wählt deren Clip. Esc schließt die Ansicht.

## Claude-Steuerung

Claude kann den ZwiebelCutter bedienen. Man schreibt zum Beispiel „Schneid alle Pausen und Ähs raus, mach Untertitel drauf und exportier ein Reel“, und Claude erledigt das im offenen Tab. Claude kann das Projekt lesen, über Text schneiden, Pausen, Füllwörter und Stille entfernen, Clips teilen, verschieben und ändern, Texte, Bauchbinden, Untertitel und Zooms setzen, Musik anpassen und im Takt schneiden, Dateien von der Festplatte importieren, sich das Bild ansehen und Videos als MP4 auf die Festplatte exportieren. Jede Änderung lässt sich mit Rückgängig zurücknehmen.

So funktioniert es: Ein kleiner Helfer läuft auf dem eigenen Computer. Claude startet ihn, und der ZwiebelCutter-Tab verbindet sich mit ihm über `127.0.0.1`. Es gibt keinen Server im Internet, und der Helfer nimmt nur Verbindungen der ZwiebelCutter-Seite an.

Einrichten, einmalig (im ZwiebelCutter unter Hilfe → „Claude-Steuerung …“ steht dieselbe Anleitung):

- **Claude Desktop:** [zwiebelcutter.mcpb](https://jonizibl.github.io/ZwiebelCutter/claude/zwiebelcutter.mcpb) herunterladen und doppelt anklicken. Claude Desktop fragt, ob die Erweiterung installiert werden soll. Danach im ZwiebelCutter die Claude-Steuerung einschalten.
- **Claude Code** (braucht Node.js 18 oder neuer):

  ```bash
  curl -fsSL https://jonizibl.github.io/ZwiebelCutter/claude/zwiebelcutter-mcp.mjs -o ~/.zwiebelcutter-mcp.mjs
  ```

  ```bash
  claude mcp add zwiebelcutter -- node ~/.zwiebelcutter-mcp.mjs
  ```

- **Andere MCP-Programme:** `node zwiebelcutter-mcp.mjs` als stdio-Server eintragen. Mehr dazu in [mcp/README.md](mcp/README.md).

## Wohlgefühl

Damit sich das Arbeiten ruhig und flüssig anfühlt:

- **Weiches Zoomen und Scrollen:** Mausrad mit Strg/⌘ zoomt kurz gleitend, und der Punkt unter der Maus bleibt stehen. Ein Mausrad mit Rasten scrollt gleitend, ein Trackpad folgt direkt. Die Zoom-Knöpfe und „Alles zeigen“ (Shift+Z) gleiten ebenfalls.
- **Flüssiger Abspielkopf:** Beim Abspielen läuft der Abspielkopf mit der Bildwiederholrate des Bildschirms, statt von Bild zu Bild zu hüpfen. Beim Seitenwechsel scrollt die Timeline weich mit.
- **Ton beim Scrubben:** Zieht man über das Lineal, hört man kurze Tonschnipsel an der Stelle, wie an einem Schnittplatz. Abschaltbar unter Ansicht.
- **Weiches Einblenden:** Vorschaubilder und Wellenformen blenden ein, statt plötzlich aufzutauchen.
- **Zeigen, was passiert ist:** Neue Clips leuchten kurz auf. Durch Schneiden entstandene Teile leuchten nicht, dort gibt es schon den Lichtschnitt. Neue Medien landen federnd in der Ablage. Beim Einrasten leuchtet die Linie kurz auf.
- **Leise Klänge:** Schneiden, Einrasten, Hinzufügen, Rückgängig und fertiger Export haben je einen sehr leisen Klang. Alles wird im Browser erzeugt, ohne Dateien. Abschaltbar unter Ansicht → „Leise Klänge“, auf dem Handy im Menü.
- **Weiche Seitenwechsel:** Beim Wechsel zwischen Medien, Schnitt, Edit, Farbe usw. gleitet der Inhalt kurz herein.
- **Keine Unterbrechung:** „Projektformat anpassen?“ ist jetzt eine kleine Karte unten rechts statt eines Fensters in der Mitte. Man kann weiterarbeiten und später entscheiden.
- **Ablagefläche überall:** Zieht man Dateien vom Desktop in die App, leuchtet der Rand auf. Loslassen importiert die Dateien, egal wo. Ist die Timeline leer, kommen sie direkt hinein.
- **Weicher Start:** Der Ladebildschirm löst sich auf, und die App gleitet herein.

Wer „Bewegung reduzieren“ im Betriebssystem eingestellt hat, bekommt alles ohne Animation.

## Bediengefühl: „Flow“

Kleine Dinge, damit sich Schneiden leicht anfühlt:

- **Befehlssuche (Strg+K / ⌘K):** Tippe, was du tun willst – „teilen“, „Farbe“, „Untertitel“, „langsamer“. Pfeile wählen, Enter führt aus. Zuletzt benutzte Befehle stehen oben, Tastenkürzel stehen daneben.
- **Minileiste am Clip:** Über dem ausgewählten Clip erscheinen Teilen, Tempo, Lautstärke, Duplizieren, Löschen und „Mehr“ (öffnet den Inspector).
- **Fokus-Modus (Tab):** Seitenleisten gleiten weg, nur Vorschau und Timeline bleiben. Tab holt sie zurück.
- **Clips gleiten:** Verschieben, Löschen, Rückgängig – Clips bewegen sich weich an ihren neuen Platz, statt zu springen.
- **Lücke öffnet sich (Einfach-Modus):** Zieht man einen Clip auf der Hauptspur, schließt sich seine alte Stelle und an der neuen öffnet sich Platz; die Nachbarn rücken zur Seite. Nichts wird überschrieben. Mit Strg gedrückt wird wie gewohnt überschrieben. Im Profi-Modus bleibt das Verhalten wie bisher (Strg = einfügen).
- **Überfliegen (S):** Die Vorschau zeigt das Bild unter der Maus, ohne den Abspielkopf zu bewegen. Nur mit Maus, nicht beim Abspielen.
- **Rückgängig in Meldungen:** Nach dem Löschen von Clips, Spuren oder Medien steht „Rückgängig“ direkt in der Meldung.
- **Export-Moment:** Der Fortschritt wächst als Zwiebel Schicht für Schicht (auch als kleine Karte, wenn man weiterschneidet). Danach: das fertige Video zum Anschauen, Teilen (wo der Browser das kann) und erneutes Speichern.

Ehrlich: Einen Ordner im Dateisystem öffnen kann eine Webseite nicht – deshalb steht im Export-Moment, wo die Datei liegt. „Teilen“ erscheint nur, wenn der Browser Dateien teilen kann (meist Android und Safari, selten am Desktop).

## Vorschau als eigenes Fenster (Desktop)

Knopf **⧉** unten rechts in der Vorschau, Ansicht → „Vorschau in eigenem Fenster“ oder **Umschalt+F**: Die Vorschau wandert in ein eigenes Browserfenster.

- Das Fenster lässt sich frei verschieben und groß ziehen – auch **auf einen zweiten Bildschirm**. Doppelklick oder **F** macht es dort zum Vollbild; die Leiste blendet sich im Vollbild aus und erscheint bei Mausbewegung.
- Hat der Rechner mehrere Bildschirme, schiebt „Auf den anderen Bildschirm“ das Fenster mit einem Klick hinüber und macht es bildschirmfüllend (Chrome/Edge fragen dafür einmal nach der Erlaubnis „Fenster verwalten“).
- Schnitt, Abspielkopf und Wiedergabe bleiben synchron. Tasten wie Leertaste, J/K/L, Pfeile und Rückgängig wirken auch im Vorschaufenster.
- „Zurück ins Hauptfenster“ (oder das Fenster einfach schließen) holt die Vorschau zurück.

## Bibliothek: Musik, Sounds, Sticker, Schriften

Linke Leiste → **Bibliothek** (Handy: Werkzeug „Bibliothek“). Alles ist frei nutzbar, auch kommerziell, ohne Namensnennung, und braucht keine Internetverbindung:

- **8 Musikstücke** (Pop, Lo-Fi, Dance, Werbung, Hip-Hop, Film, Akustik, Ambient), **16 Soundeffekte** (Wusch, Pop, Klick, Glocke, Treffer, Riser, Glitch, Auslöser, Tippen, Erfolg, Münze …). Sie werden **im Browser erzeugt** (Klangsynthese mit Web Audio), nicht heruntergeladen – deshalb gibt es keine fremden Rechte daran. ▶ spielt eine Vorschau, ＋ setzt ein: Musik an den Anfang auf eine freie Tonspur, Sounds an den Abspielkopf.
- **16 Sticker** (Pfeile, Kreis, „NEU!“, „WOW!“, Abonnieren, Herz, Feuer, Sprechblase, Haken, Kreuz …), Texte in der eingestellten Sprache. Kommen als Bild in eigener Größe an den Abspielkopf.
- **10 Schriften** (Anton, Bebas Neue, Bangers, Caveat, Lobster, Montserrat, Oswald, Pacifico, Permanent Marker, Playfair Display – SIL Open Font License). Antippen setzt einen Text in dieser Schrift ein oder ändert die Schrift ausgewählter Texte. Die Schriften stehen auch in der Schriftauswahl des Inspectors und funktionieren im Export.
- **Eigene Schriften:** Bibliothek → Schriften → **Schrift hinzufügen**, das **＋** neben der Schriftauswahl im Inspector oder einfach eine `.ttf`, `.otf`, `.woff` oder `.woff2` ins Fenster ziehen. Familie, Strichstärke und Kursiv werden aus der Schriftdatei gelesen; mehrere Schnitte einer Familie (z. B. Regular, Bold, Italic) erscheinen als **eine** Schrift, und „Fett“ oder „Kursiv“ im Inspector nimmt dann den echten Schnitt statt einer künstlich verbreiterten Schrift. Variable Schriften decken alle Strichstärken ab. Die Schrift bleibt auf diesem Gerät gespeichert (IndexedDB), steht mit ★ oben in der Schriftauswahl, funktioniert in Vorschau und Export, reist in **.zwiebel-Paketen** mit und wird über **Google Drive** auf andere Geräte gebracht, sobald ein Projekt sie verwendet. Bei **Live teilen** bekommen Mitarbeitende eine fehlende Schrift automatisch. Entfernen mit Rückgängig.

## Google Drive (freiwillig)

Wer sich mit Google anmeldet (Startbildschirm oben rechts → Wolke, Datei-Menü → „Google Drive …“, Handy-Menü), hat seine Projekte auf allen Geräten:

- Projekte und – wenn eingeschaltet – Medien landen im Ordner **ZwiebelCutter** im eigenen Google Drive. Kein eigener Server: Der Browser spricht direkt mit Google.
- ZwiebelCutter darf nur Dateien sehen, die es selbst angelegt hat (Berechtigung `drive.file`).
- Abgleich automatisch nach dem Speichern, beim Öffnen und wenn das Netz zurück ist. Neu importierte Dateien werden sofort hochgeladen (fortsetzbar, in Stücken) und auf einem anderen Gerät erst geladen, wenn man das Projekt öffnet. Im Google-Drive-Dialog öffnet ein Link den Ordner direkt in Drive.
- Beide Geräte geändert? Nichts geht verloren: Die andere Fassung bleibt als „… (Drive-Fassung)“ erhalten. Gelöschte Projekte liegen 30 Tage im Drive-Papierkorb.
- Die Anmeldung bleibt über Tabs und Neustarts des Browsers erhalten. Google gibt einer Web-App ohne eigenen Server den Zugang nur für etwa eine Stunde; ZwiebelCutter erneuert ihn deshalb beim nächsten Klick von selbst (Googles Fenster öffnet sich kurz und schließt sich sofort, ohne Rückfrage). Klappt das nicht – etwa weil der Zugriff in Google entzogen wurde –, zeigt die Wolke „neu verbinden“.
- Ohne Anmeldung ändert sich nichts. Einrichtung für Betreiber (Google-Client-ID): [docs/google-drive.md](docs/google-drive.md).

## Sicherung und Datenschutz

- **Sichern** (Datei → „Projekt sichern …“, Startseite → „Noch nicht gesichert“ / „Gesichert vor …“): speichert das Projekt **samt allen Medien** als `.zwiebel`-Datei. Damit lässt es sich auf jedem Gerät wieder öffnen. Auf dem Handy öffnet sich das Teilen-Menü (z. B. Google Drive).
- ZwiebelCutter erinnert höchstens einmal am Tag an eine Sicherung, wenn seit mindestens 2 Tagen und 45 Minuten Arbeit keine gemacht wurde.
- Nach dem ersten importierten Medium bittet die App den Browser um **dauerhaften Speicher**, damit er Projekte bei Platzmangel nicht von selbst löscht. Ist der Speicher fast voll, kommt eine Warnung.
- **Fehler melden / Idee vorschlagen** (Hilfe-Menü, Handy-Menü, Befehlssuche; nach einem unerwarteten Fehler auch direkt in der Meldung): füllt eine GitHub-Meldung vor – mit Version, Browser, Codecs, Bildschirm und den letzten Fehlermeldungen, aber ohne Dateinamen oder Inhalte. Abgeschickt wird erst auf GitHub, von dir selbst. Ohne GitHub-Konto: „Text kopieren“.
- **Rechtliches** (Hilfe-Menü, Startseite unten): Datenschutzerklärung, Lizenzen aller verwendeten Bibliotheken und Modelle, Impressum.

> **Impressum ausfüllen:** Name, Anschrift und E-Mail stehen in [`src/legal.ts`](src/legal.ts) (`IMPRINT`). Solange sie leer sind, zeigt der Impressum-Reiter einen Hinweis statt der Angaben.

## Tests

- `npm test` – Unit-Tests (Vitest)
- `npm run e2e:media` – erzeugt einmal die Testmedien (braucht `ffmpeg` und `espeak-ng`)
- `npm run e2e` – alle Browser-Tests (Playwright/Chromium; startet den Entwicklungsserver selbst). Einzelne Tests: `node e2e/run.mjs library legal`

Bei jedem Push laufen beide automatisch auf GitHub (Actions → „Tests“). Schlägt ein Browser-Test fehl, hängen Screenshots und Protokolle als Download am Lauf. Details: [e2e/README.md](e2e/README.md).

## Browser-Unterstützung

| Browser | Status |
|---|---|
| Chrome / Edge (Desktop) | ✅ empfohlen – volle Unterstützung inkl. Dateizugriff (Medien werden nach Neuladen automatisch wiedergefunden) |
| Firefox (130+) | ⚠️ grundsätzlich lauffähig (WebCodecs vorhanden), aber ohne File System Access API: nach dem Neuladen müssen Medien per „Neu verknüpfen“ wieder ausgewählt werden; Export landet im Download-Ordner |
| Safari | ⚠️ nicht getestet |
| Android (Chrome) | ✅ eigene Handy-Oberfläche, als App installierbar (PWA) oder als APK |
| Firefox auf Android | ❌ hat (Stand Ende 2026) kein WebCodecs – die Seite zeigt einen Hinweis mit Knopf „In Chrome öffnen“ und dem APK-Download |
| iPhone/iPad (Safari) | ⚠️ Handy-Oberfläche läuft, aber nicht auf echten Geräten getestet; Export hängt von Safaris WebCodecs ab |

Welche Codecs beim Export verfügbar sind, entscheidet dein Browser/Betriebssystem. Die Export-Seite prüft das live und bietet bei Bedarf automatisch eine funktionierende Alternative an (z. B. Opus statt AAC unter Linux).

## Was funktioniert

- **Ladebildschirm** mit Zwiebel-Animation und Fortschrittsbalken
- **Import** per Button, Menü, Strg+I oder Drag & Drop (auch ganze Ordner): MP4, MOV, WebM, MKV, MP3, WAV, AAC/M4A, OGG/Opus, FLAC, PNG, JPG, WebP, SVG, GIF (erstes Bild). Codecs werden beim Import geprüft; was der Browser nicht selbst lesen kann (z. B. ProRes, DNxHD, AC-3, DTS, MPEG-2, WMV, AVI, MXF), lässt sich per Rechtsklick → **„Umwandeln (FFmpeg)“** in eine lesbare Fassung umwandeln.
- **Media Pool**: Raster/Liste, echte Vorschaubilder (aus dem Video dekodiert), Hover-Scrubbing, Suche, Sortierung, Ordner, Favoriten, Metadaten, Erkennung fehlender Dateien und Neu-Verknüpfen
- **Timeline**: beliebig viele Video-/Audiospuren, Thumbnails & Waveforms, Verschieben (mit Spurwechsel), framegenaues Schneiden (Klinge, Strg+B), Trimmen (an einer Fuge zwischen zwei Clips entscheidet die Seite des Mauszeigers, welcher Clip gekürzt wird; die gegriffene Kante leuchtet vorher auf), Ripple-Trim, Roll (Alt+Ziehen an der Fuge), Slip, Slide, Ripple-Löschen, Lücken schließen, Snapping (N), Mehrfachauswahl/Rahmenauswahl, Gruppieren, Verknüpfen/Trennen von Bild+Ton, Kopieren/Einfügen/Duplizieren (Einfügen überschreibt nie etwas: Es sucht freie Spuren und legt notfalls neue an), Alt+Ziehen = Kopie, Strg+Ziehen = Einfügen, neue Spur durch Ziehen (Clip oder Medium über die oberste Videospur bzw. unter die unterste Audiospur ziehen; die Timeline scrollt am Rand mit), Marker, In/Out-Punkte, Geschwindigkeit, Rückwärts, Standbild, Spuren sperren/stumm/solo/ausblenden/Höhe ändern, Zoom, Auto-Scroll
- **Viewer**: Wiedergabe mit Audio-Uhr, J/K/L-Shuttle, Einzelbild-Schritte, editierbarer Timecode, Vorschauqualität 100/50/25/12,5 % + Auto-Modus (senkt die Auflösung bei zu niedriger FPS), Safe-Area & Drittel-Raster, Transformieren direkt im Bild, Vollbild, optionaler Quellmonitor mit In/Out
- **Inspector**: Position, Skalierung, Rotation, Anker, Deckkraft, Spiegeln, Mischmodus, Zuschneiden, Farbe (Belichtung, Kontrast, Sättigung, Temperatur, Tönung), Weichzeichner, Vignette, Lautstärke, Panorama, Ein-/Ausblenden – alles mit **Keyframes** und Easing
- **Texte** (Vorlagen, Schrift, Farbe, Kontur, Schatten, Hintergrund), Farbflächen
- **Übergänge**: Überblenden, über Schwarz/Weiß, Wischen, Schieben, Push, Zoom
- **Audio-Mixer** mit echten Pegelanzeigen, Spur-Lautstärke/Panorama/Mute/Solo
- **Scopes**: Waveform, RGB-Parade, Histogramm, Vektorskop
- **Export**: MP4 / WebM / MOV / MKV mit H.264, H.265, VP9, AV1 (je nach Browser), WAV, PNG-Sequenz; Vorlagen für YouTube, Reels, TikTok, Shorts, Story, LinkedIn; Auflösung, FPS, Qualität/Bitrate, Bereich (alles oder In/Out); Fortschritt, Restzeit, Abbrechen. Der Export nutzt **dieselbe Render-Engine** wie die Vorschau und läuft in einem Web Worker. Mit „Speicherort wählen“ wird direkt in die Datei geschrieben (spart RAM).
- **Projekte**: Autosave in IndexedDB, Wiederherstellung nach Absturz/Neuladen, Projektverwaltung, Speichern/Öffnen als `.zcproj`-Datei, Undo/Redo (Strg+Z / Strg+Shift+Z) mit Beschriftung
- **Kurveneditor** (Inspector → Keyframe-Editor): Keyframes als Kurve, Ziehen verschiebt Zeit und Wert (Shift = nur Wert, Alt = nur Zeit), Bezier-Griffe für eigene Verläufe
- **Verschachtelte Sequenzen**: Clips auswählen → Strg+Alt+G (oder Rechtsklick → „Verschachtelte Sequenz erstellen“). Doppelklick öffnet die Sequenz, die Leiste oben bzw. Strg+Shift+↑ führt zurück, „Sequenz auflösen“ legt die Clips wieder in die Timeline.
- **Proxies**: Rechtsklick auf ein Video im Media Pool → „Proxy erstellen“. Eine kleine H.264-Kopie (960 px, kurze Keyframe-Abstände) wird im Hintergrund erzeugt und im Browser-Speicher (OPFS) abgelegt; „P“ zeigt einen fertigen Proxy. Mit dem Schalter **Proxy** unter dem Viewer wählst du, ob die Vorschau sie nutzt. Der Export verwendet immer die Originale.
- **Texte & Grafik** (Tab „Titel“): Titel, Untertitel-Text, Farbflächen, **Bauchbinden** (Klassisch, Modern, Band, Pille) und **Formen** (Rechteck, Ellipse, Dreieck, Stern, Linie, Pfeil). Texte haben jetzt auch eine kleinere zweite Zeile, einen Bezugspunkt (linke/rechte Kante) und abgerundete Hintergründe. Der Auswahlrahmen im Viewer umschließt Text und Form genau.
- **Animationen** (Inspector → Animation): Einblenden/Ausblenden mit Blende, Schieben, Pop, Zoom, Unschärfe – bei Texten zusätzlich Schreibmaschine und Wort für Wort. Funktioniert auch bei Videos und Bildern.
- **Untertitel**: `.srt`/`.vtt` importieren (Knopf im Titel-Tab oder einfach in den Media Pool ziehen) → eigene Untertitelspur „UT“ ganz oben. Liste im Titel-Tab: Klick springt hin, Doppelklick bearbeitet. „Stil auf alle Untertitel der Spur“ im Inspector überträgt Schrift, Hintergrund und Position. Export als `.srt`.
- **Bild im Bild** (Inspector → Transformation): Ecken, Mitte, Vollbild und geteilter Bildschirm mit einem Klick.
- **Tempo & Ton**: Rückwärts-Clips haben Ton (rückwärts), bei Tempoänderung bleibt die Tonhöhe erhalten („Tonhöhe beibehalten“ im Inspector abschaltbar)
- **Farbe** (Arbeitsbereich „Farbe“): Farbräder Lift/Gamma/Gain mit Master-Regler, Kurven für Helligkeit und R/G/B (Klicken = Punkt, Doppelklick = entfernen), 3D-LUTs (`.cube`) importieren und mit Stärke mischen, **Vorher/Nachher**-Teiler im Viewer (verschiebbar), Korrektur auf alle ausgewählten Clips übertragen („Auf Auswahl übertragen“)
- **Effekte** (Inspector → Effekte oder Effekt-Bibliothek): Schärfen, Glühen, Filmkorn, Chromatische Aberration, Verpixeln, Objektivverzerrung, Schlagschatten, Bewegungsunschärfe (aus echten Zwischenbildern), **Chromakey** (Grün/Blau oder eigene Farbe, Toleranz, Weichheit, Spill), **Masken** (Rechteck/Ellipse, Größe, Drehung, weiche Kante, umkehren), Übergang „Unschärfe“
- **Audio-Effekte** (Arbeitsbereich „Audio“ → „FX“ an einer Spur oder am Master): Noise Gate, 6-Band-Equalizer mit ziehbarer Kurve, Kompressor mit Kennlinie und Pegelreduktions-Anzeige, Limiter mit 5 ms Vorausschau. Vorschau (AudioWorklet) und Export verwenden denselben Code.
- **Lautheit**: LUFS-Anzeige nach EBU R128 am Master (Momentary/Short-term/Integrated/Peak); **Normalisieren** im Inspector misst einen Clip und setzt die Lautstärke auf −14, −16 oder −23 LUFS (Spitzen bleiben unter −1 dBFS)
- **Live-Zusammenarbeit** („Live teilen“ oben rechts): Einladungslink an Mitarbeiter schicken – wer ihn öffnet, arbeitet sofort im selben Projekt mit, ohne Anmeldung. Ihr seht gegenseitig Mauszeiger (mit Name und Farbe), ausgewählte Clips und Playhead. Änderungen landen bei allen ohne Konflikte (Yjs), Rückgängig betrifft nur eigene Schritte. Fehlende Medien lassen sich direkt vom Mitarbeiter laden („Alle von Mitarbeitern laden“) oder selbst importieren – gleiche Dateien werden automatisch verknüpft.
- **Farb-Node-Kette** (Arbeitsbereich „Farbe“): bis zu 4 Korrekturen hintereinander, jede mit eigenen Rädern, Kurven, LUT, Sättigung, Mischung und An/Aus. **Qualifier** (HSL-Auswahl) pro Node: Farbe per Pipette im Viewer aufnehmen oder Farbton/Sättigung/Helligkeit von Hand eingrenzen, weiche Kante, umkehren, „Maske zeigen“
- **Bildstabilisierung** (Inspector → Bildstabilisierung): Bewegungsanalyse im Hintergrund (Worker), dann „Glätten“ (ruhige Kamerafahrt) oder „Stativ“ (feststehendes Bild), Stärke und Zoom (automatisch oder fest). Das Ergebnis wird mit dem Medium gespeichert.
- **Mehrkamera-Schnitt**: mehrere Videos im Media Pool auswählen → Rechtsklick → „Mehrkamera-Clip erstellen“. Synchronisiert automatisch über den Ton (oder über den Anfang). Im Viewer zeigt **Mehrkamera-Ansicht** alle Winkel nebeneinander; ein Klick auf einen Winkel oder die Tasten **1–9** schneiden an der Abspielposition um – auch während der Wiedergabe. Ton kann einem festen Winkel folgen.
- **Spurgruppen**: Rechtsklick auf einen Spurkopf → Gruppe 1–4. Sperren, Stumm/Ausblenden, Solo und Lautstärke (relativ) wirken dann auf alle Spuren der Gruppe.
- **Render-Warteschlange** (Export-Seite → „Zur Warteschlange“): mehrere Exporte mit unterschiedlichen Einstellungen vormerken und nacheinander im Hintergrund rendern. Jeder Auftrag merkt sich den Projektstand beim Hinzufügen – du kannst währenddessen weiter schneiden. Der Fortschritt steht oben im Export-Knopf.
- **Leistung & Speicher** (Datei → Leistung & Speicher): Profile Sparsam/Ausgewogen/Maximal/Automatisch für Dekoder, Vorausdekodierung und Zwischenspeicher, Live-Anzeige von Dekodern, Speicher und Browser-Speicher, „Speicher freigeben“, temporäre Exporte löschen, Speicher dauerhaft machen
- **KI-Werkzeuge** (Inspector → „Automatisch ✨“, alles lokal im Browser):
  - **Pausen entfernen** – stille Stellen finden (Vorschau zeigt, wie viel kürzer der Clip wird) und herausschneiden
  - **Rauschen entfernen** – RNNoise bereinigt Sprachaufnahmen (Lüfter, Brummen, Rauschen)
  - **Untertitel automatisch** – Spracherkennung mit Whisper, Modell Schnell/Ausgewogen/Genau, viele Sprachen; ergibt eine normale Untertitelspur zum Gegenlesen
  - **Szenen erkennen** – teilt fertige Videos an ihren Schnitten
  - **Hintergrund entfernen** – stellt Personen frei (darunterliegende Spuren werden sichtbar)
  - **Automatisch zuschneiden** – füllt ein anderes Format (z. B. 9:16 für Reels) und folgt dem Gesicht
- **Kreativ & Social**:
  - **Beat-Erkennung** (Musikclip auswählen → „Automatisch ✨“ → „Beats erkennen“): Tempo (BPM) und Schläge der Musik; Marker auf jeden Schlag setzen oder ausgewählte Clips **im Takt anordnen** (jeder, jeder 2. oder 4. Schlag)
  - **Musik automatisch absenken** (Ducking): Musik wird leiser, wo auf den anderen Spuren gesprochen wird – als normale Lautstärke-Keyframes, die du nachbearbeiten kannst
  - **Bewegung verfolgen** (Inspector → „Bewegung verfolgen“ an einem Text, einer Form oder einem Bild über einem Video): Rahmen auf das Objekt legen, starten – der Clip folgt dem Objekt per Positions-Keyframes
  - **Karaoke-Untertitel**: Auto-Untertitel mit Wortzeiten; das gerade gesprochene Wort wird farbig hervorgehoben (Farbe im Inspector änderbar)
  - **Projektvorlagen** (Datei → „Neu aus Vorlage …“): Schnelles Reel, Vorher/Nachher, Story, Sprecher mit Schlagzeile, YouTube-Intro – fertiger Schnitt mit Texten, Animationen und Übergängen. Medien importieren, auswählen und „In Vorlage einsetzen“: die Platzhalter werden der Reihe nach gefüllt (bildfüllend, zu kurze Videos werden verlangsamt)
- **Tastenkürzel** (frei belegbar unter Bearbeiten → Tastenkürzel), Oberfläche Deutsch/Englisch
- **Aussehen** (Projekteinstellungen): Farbthema „Rote Zwiebel“ oder „Graphit“, Anzeigegröße Auto/Kompakt/Normal/Groß – „Auto“ vergrößert alles auf großen Bildschirmen

## Ehrliche Grenzen (aktueller Stand)

- **Standbild-Clips sind stumm** (gewollt). Rückwärts abgespielte Clips laufen in der Vorschau deutlich langsamer (jeder Frame muss einzeln dekodiert werden) – Proxies helfen hier spürbar.
- **Verschachtelte Sequenzen mit Tempoänderung, Rückwärts oder Standbild sind stumm** (Bild funktioniert). Ohne diese Einstellungen wird der Ton der Sequenz normal gemischt.
- Die Tonhöhenkorrektur (WSOLA) ist auf Sprache und Musik in normalen Tempi (ca. 50–200 %) ausgelegt; bei extremen Werten klingt sie hörbar „gerührt“.
- Proxies werden automatisch gelöscht, sobald kein gespeichertes Projekt das Medium mehr enthält (eine Minute nach dem Entfernen, damit „Rückgängig“ den Proxy behält). In der eingebetteten Online-Version kann der Browser-Speicher (OPFS) gesperrt sein – Proxies bleiben dann nur bis zum Neuladen erhalten.
- Sehr hohe Auflösungen (4K+) oder viele Spuren gleichzeitig können ohne Proxies ruckeln. Der Auto-Qualitätsmodus reduziert dann die Vorschau-Auflösung; der Export ist davon nicht betroffen.
- Die Vorschau-Engine läuft im Haupt-Thread (WebGL2); Export, Proxies, Bewegungsanalyse und FFmpeg laufen in Workern. **Kein WebGPU-Compositor**: WebGL2 reicht für alle Effekte und läuft in mehr Browsern; der Umbau (samt Wiedergabe im Worker) ist zurückgestellt.
- Bewegungsunschärfe rendert jedes Bild 8-mal und kostet entsprechend Leistung (Vorschau ggf. auf 50 % stellen).
- Stabilisierung gleicht Verschiebung, Drehung und Zoom aus – keinen Rolling-Shutter („Wackelpudding“) und keine Perspektive. Sehr schnelle Schwenks mit Bewegungsunschärfe können die Analyse verwirren.
- Die Qualifier-Pipette nimmt die Farbe aus dem fertig korrigierten Bild; bei stark veränderten Bildern ggf. die Werte von Hand anpassen.
- Mehrkamera-Synchronisation über den Ton braucht gemeinsamen Umgebungston auf allen Kameras; ohne Ton nach „Anfang“ ausrichten und von Hand verschieben (Doppelklick öffnet die Mehrkamera-Sequenz). Ton-Versatz bis ca. ±10 ms genau.
- FFmpeg.wasm (ca. 31 MB, nur beim ersten Umwandeln geladen) arbeitet mit einem Prozessorkern: Umwandeln dauert ungefähr so lange wie der Clip, bei 4K deutlich länger. Ergebnis ist H.264/AAC (Video) bzw. WAV (nur Ton). Export in ProRes o. Ä. gibt es nicht.
- Die Render-Warteschlange kann keine PNG-Sequenzen (die brauchen beim Start einen Zielordner).
- Audio-Effekte der Spuren **innerhalb** einer verschachtelten Sequenz werden nicht angewendet (der Ton läuft über die Spur der übergeordneten Timeline und deren Effekte). Der Limiter verzögert seine Spur um 5 ms (in Vorschau und Export gleich).
- Die LUFS-Anzeige misst, was gerade abgespielt wird; „Zurücksetzen“ startet die integrierte Messung neu. Die Master-Lautstärke im Mixer ist nur die Abhörlautstärke und wirkt nicht auf den Export.
- **SRT-Export geht nur in der lokalen Version**: Der eingebettete claude.ai-Rahmen erlaubt keine `.srt`-Downloads. Der Import funktioniert überall.
- Untertitel-Formatierung (kursiv, Farben, Positionen aus der SRT/VTT-Datei) wird beim Import entfernt; Stil und Position legst du in ZwiebelCutter fest.
- Animationen haben feste Kurven; für eigene Bewegungen weiterhin Keyframes nutzen. Schreibmaschine/Wort für Wort zeigt einen Texthintergrund sofort in voller Größe.
- Sehr lange Projekte (> 1 h) wurden noch nicht ausgiebig getestet.
- **Live-Zusammenarbeit**: Die Browser verbinden sich direkt (WebRTC). Zum Finden werden öffentliche Nostr-Relays genutzt; sind die gerade schlecht erreichbar, dauert der Verbindungsaufbau länger. Es gibt keinen eigenen Weiterleitungs-Server (TURN) – in sehr strengen Firmen- oder Mobilfunknetzen kann die direkte Verbindung scheitern. Die geteilte Online-Version auf GitHub Pages ist dafür am besten geeignet; im eingebetteten claude.ai-Rahmen kann der Browser WebRTC blockieren.
- Medienübertragung zwischen Mitarbeitern hält die Datei während der Übertragung im Arbeitsspeicher; sehr große Videos (mehrere GB) besser von beiden Seiten selbst importieren. Wer den Link hat, kann beitreten – nur an vertraute Personen schicken.
- Projekteinstellungen wie Auflösung werden mit geteilt, die gerade geöffnete Timeline und die Ansicht nicht (jeder kann woanders arbeiten).

### KI-Werkzeuge

- **Untertitel**: Das Whisper-Modell wird beim ersten Mal von huggingface.co geladen (Schnell ≈ 41 MB, Ausgewogen ≈ 77 MB, Genau ≈ 249 MB) und danach im Browser-Cache behalten. Ohne WebGPU läuft die Erkennung auf der CPU (ein Kern) – etwa so lange wie der Clip (Ausgewogen), mit WebGPU deutlich schneller. Die Modelle liefern Wortzeiten; Untertitel werden daraus nach Pausen und Zeichenzahl gebildet. Wortzeiten sind Schätzungen des Modells (typisch ±0,1–0,3 s) – Karaoke-Hervorhebung kann leicht vor- oder nachlaufen. Fachbegriffe und Namen bitte gegenlesen. In der eingebetteten claude.ai-Version kann der Modell-Download blockiert sein – dann die GitHub-Pages-Version nutzen.
- **Pausen entfernen** arbeitet mit der Wellenform (Spitzenwerte), daher liegt die niedrigste Schwelle bei −42 dB; leises Grundrauschen über der Schwelle zählt als „nicht still“ – vorher „Rauschen entfernen“ hilft.
- **Rauschen entfernen** ist für Sprache gemacht: Musik und Gesang werden mit entfernt bzw. verfärbt; „Stärke“ mischt das Original wieder bei. Ergebnis ist eine 48-kHz-WAV im Browser-Speicher.
- **Hintergrund entfernen** erkennt nur Personen (keine Gegenstände). Die Maske hat höchstens 512 px Kantenlänge und wird weich hochskaliert; Haare, Finger und schnelle Bewegungen werden unscharf. In der Canvas-2D-Notlösung (ohne WebGL2) wird die Maske nicht angewendet.
- **Automatisch zuschneiden** folgt dem größten Gesicht (6 Messungen pro Sekunde, geglättet); ohne erkanntes Gesicht wird mittig zugeschnitten. Mehrere Personen im Wechsel werden nicht erkannt.
- Die Szenenerkennung findet harte Schnitte; weiche Überblendungen werden selten erkannt.
- **Erster Schnitt** bewertet nur das Bild (Schärfe, Licht, Kontrast, Bewegung, Wackeln) und erkennt keine Inhalte: lachende Gesichter oder schöne Motive kennt er nicht. Jede Aufnahme wird höchstens einmal je Stelle verwendet; reicht das Material nicht für das ganze Lied, wird der Schnitt kürzer (mit Hinweis). Die Analyse sieht etwa 4 Bilder pro Sekunde an, bei langen Videos höchstens 480.
- **Schneiden über Text** nutzt die Wortzeiten von Whisper (typisch ±0,1–0,3 s); an harten Stellen kann ein Silbenrest stehen bleiben, dann von Hand nachtrimmen. Erkannt werden Füllwörter auf Deutsch und Englisch. Clips mit Tempoänderung gehen, rückwärts laufende und Standbilder nicht.
- **Zooms beim Sprechen** suchen das Gesicht nur in Clips ohne eigene Positions-Keyframes; ohne erkanntes Gesicht wird zur Bildmitte gezoomt. Vorhandene Skalierungs-Keyframes der gesprochenen Clips werden ersetzt. Beim ersten Mal muss das Gesichtsmodell geladen werden.
- **Musik anpassen** braucht einen erkannten Takt; ohne Takt wird nur am Ende gekürzt bzw. das ganze Lied wiederholt. Taktwechsel und Tempoänderungen im Lied werden nicht erkannt. Lautstärke-Keyframes (z. B. vom automatischen Absenken) gehen dabei verloren; danach „Absenken“ erneut ausführen.
- **Für alle Plattformen** folgt dem größten Gesicht in bildfüllenden Clips (bei übereinanderliegenden Clips zählt der oberste). Bild-im-Bild-Einblendungen und animierte Position oder Größe werden dabei nicht berücksichtigt; ohne Gesicht bleibt der Ausschnitt mittig. Wer etwas anderes am Rand zeigen will, legt besser eine eigene Timeline im Zielformat an. Die Längengrenzen der Plattformen ändern sich immer wieder; angezeigt wird der Stand von 2025. Fehlt dem Browser der AAC-Encoder (z. B. Chromium unter Linux), wird der Ton als Opus gespeichert.
- **Schichten in 3D** zeigt höchstens 8 Videospuren und rendert in kleiner Auflösung (640 px breit). Beim Abspielen hinkt die Ansicht etwas hinterher.

### Claude-Steuerung

- Läuft nur am Computer (Windows, macOS, Linux), nicht auf dem Handy und nicht im Claude-Fenster (dort darf die Seite den Helfer nicht erreichen). Getestet wurde mit Chromium unter Linux und einem eigenen MCP-Testprogramm, noch nicht mit Claude Desktop selbst.
- Neuere Chrome-Versionen fragen, ob die Seite auf Geräte im lokalen Netzwerk zugreifen darf; das muss man einmal erlauben. Safari blockiert die Verbindung zu `127.0.0.1` von einer https-Seite, dort geht es nicht.
- Die Erweiterung ist nicht signiert; Claude Desktop zeigt deshalb beim Installieren einen Hinweis.
- Importierte Dateien werden in den Browser kopiert. Nach einem Neuladen der Seite müssen sie wie bei Drag & Drop neu verknüpft werden (der Browser bekommt keinen dauerhaften Dateizugriff).
- Lange Aufgaben (Abschrift, Untertitel, Export) melden sich nach etwa 50 Sekunden mit „läuft noch“; Claude fragt dann mit `wait` nach, bis sie fertig sind. Während eines Exports kann man den Tab nicht schließen.
- Claude sieht das Bild nur über Standbilder (`screenshot`), nicht als laufendes Video, und hört den Ton nicht; für Inhalte nutzt es die Abschrift.

### Handy und App

- Auf dem Handy ist die Rechenleistung deutlich kleiner: lange 4K-Videos ruckeln in der Vorschau, Export dauert länger. Proxies (Medien → lange drücken → „Proxy erstellen“) und Vorschau 50 % helfen. Whisper „Genau“ und Hintergrund entfernen brauchen viel Speicher.
- Die APK ist eine **Testversion mit Debug-Signatur** (nicht im Play Store). Android zeigt deshalb eine Warnung beim Installieren; Updates kommen nicht automatisch – neue APK installieren. Für den Play Store wäre ein eigener Signaturschlüssel nötig.
- Die APK ist groß (ca. 80 MB), weil FFmpeg, Spracherkennung und Bildanalyse fest eingebaut sind. Das Teilen-Menü („Teilen an ZwiebelCutter“) gibt es nur bei der installierten Web-App (PWA), nicht bei der APK.
- iPhone/iPad: Es gibt keine iOS-App. Die Web-Version läuft in Safari, wurde aber nicht auf echten Geräten getestet; manche Exportformate fehlen dort je nach iOS-Version.
- Getestet wurde mit einem emulierten Pixel 7 (Hoch- und Querformat, Touch-Gesten) – nicht auf echten Handys. Rückmeldungen zu echten Geräten sind willkommen.
- Offline funktionieren Schnitt, Effekte und Export. KI-Modelle (Whisper, MediaPipe) müssen einmal online geladen worden sein.

### Vorschaufenster

- Der Browser muss Pop-ups für die Seite erlauben (sonst erscheint ein Hinweis). Auf Handy und Tablet gibt es die Funktion nicht.
- Solange die Vorschau ausgelagert ist, gibt es im Bild keine Anfasser zum Verschieben/Skalieren, keine Pipette, keinen Vorher/Nachher-Vergleich und keine Hilfslinien – dafür kurz zurückholen oder Werte im Inspector ändern.
- Der Ton kommt weiterhin aus dem Hauptfenster. Ohne die Erlaubnis „Fenster verwalten“ (oder in Firefox) zieht man das Fenster von Hand auf den anderen Bildschirm.

### Bibliothek und Sicherung

- Musik und Sounds sind **synthetisch** (Synthesizer, Drumcomputer, Glocken, E-Piano): gut als Hintergrund, aber kein Ersatz für eingespielte Musik. Gesang gibt es nicht. Ein Stück wird beim ersten Anhören in wenigen Sekunden erzeugt und danach im Browser-Cache behalten.
- Sticker sind Bilder (PNG 1024 px) und nicht animiert; Bewegung über Animationen/Keyframes.
- Eigene Schriften: Für jede Datei gilt ihre eigene Lizenz – bitte nur Schriften verwenden, die du nutzen darfst. Bei WOFF2-Dateien (stark gepackt) werden Familie und Schnitt aus dem Dateinamen erraten („Roboto-BoldItalic.woff2“); bei TTF, OTF und WOFF stehen sie in der Datei. Entfernen geht nur für die ganze Familie. Bei **Live teilen** wird eine fehlende Schrift von jemandem geholt, der sie hat – ist niemand online, der sie hat, sieht man eine Ersatzschrift (der Inspector zeigt dann „Schrift fehlt auf diesem Gerät“). In älteren .zwiebel-Paketen sind keine Schriften enthalten.
- Die Sicherung erinnert nur, sie sichert nicht von selbst: Ein Browser darf ohne Klick keine Datei speichern. Ob der Browser dauerhaften Speicher gewährt, entscheidet er selbst (Chrome meist bei installierter App oder häufiger Nutzung, Firefox fragt nach).

### Kreativ-Werkzeuge

- **Beat-Erkennung** funktioniert am besten bei Musik mit klarem Rhythmus (Pop, Elektro, Hip-Hop). Bei freiem Tempo, Klassik oder sehr leisen Anfängen sind Schläge ungenau; Tempowechsel innerhalb eines Stücks werden nur grob verfolgt. Die Schläge liegen typisch auf ±20 ms.
- **Ducking** erkennt Sprache an der Wellenform (Spitzenwerte), nicht inhaltlich: laute Geräusche oder Musik auf anderen Spuren zählen ebenfalls als „Sprache“.
- **Bewegung verfolgen** folgt nur der Position (keine Drehung, kein Zoom, keine Perspektive), immer ab Clipanfang vorwärts. Wird das Objekt verdeckt, verlässt es das Bild oder ändert es stark sein Aussehen, bricht die Verfolgung ab und meldet die Stelle.
- **Projektvorlagen**: Nicht gefüllte Platzhalter erscheinen auch im Export als gestrichelte Fläche. Die Füllreihenfolge folgt der Reihenfolge im Media Pool (Sortierung beachten). Keine Musik enthalten.

## Technik

React 19 + TypeScript + Vite, Tailwind CSS v4, Zustand. Dekodieren/Enkodieren/Muxen über WebCodecs mit [mediabunny](https://mediabunny.dev) (MPL-2.0). Compositing per WebGL2-Shader (Fallback Canvas 2D), Audio über Web Audio API mit AudioWorklet-Effektkette (gleicher DSP-Code im Export-Worker). Speicherung in IndexedDB/OPFS, Dateizugriff über File System Access API. Details: [DEVELOPMENT.md](DEVELOPMENT.md).

## Lizenz

ZwiebelCutter © Jonathan Zibler, freie Software unter der **GNU General Public License v3.0 oder neuer** ([LICENSE](LICENSE)). Verwendete Bibliotheken, Schriften und KI-Modelle stehen unter ihren eigenen Lizenzen (u. a. MIT, MPL-2.0, Apache-2.0, OFL); die vollständige Liste erzeugt `npm run build` als `licenses.txt` und zeigt die App unter Hilfe → Lizenzen.
