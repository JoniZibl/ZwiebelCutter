# Roadmap

Jede Phase wird erst nach einem Testlauf durch dich freigegeben, bevor die nächste startet.

## ✅ Phase 1 – Grundgerüst (fertig)

Oberfläche mit Arbeitsbereichen, Ladebildschirm, Import, Media Pool, mehrspurige Timeline, Wiedergabe mit Ton, Playhead, Schneiden, Trimmen, Verschieben, Audio, funktionierender Export.
Zusätzlich bereits enthalten: Inspector mit Keyframes, Texte, Übergänge, Undo/Redo, Autosave/Projektdateien, Mixer, Scopes, modernes Design.

## ✅ Phase 2 – Bearbeiten komfortabler (fertig)

- ✅ Grafischer Keyframe-/Kurveneditor mit Bezier-Griffen („Eigene Kurve“)
- ✅ Verschachtelte Sequenzen (Compound Clips): Strg+Alt+G, Doppelklick öffnet, Strg+Shift+↑ zurück, Auflösen
- ✅ Proxy-Erzeugung (Rechtsklick im Media Pool), gespeichert im Browser (OPFS), Schalter „Proxy“ im Viewer; Export nutzt immer die Originale
- ✅ Audio für Rückwärts-Clips, Tonhöhenkorrektur (WSOLA) bei Tempoänderung – in Vorschau und Export identisch
- ✅ Schritt-für-Schritt-Hilfe bei leerer Timeline (Importieren → Auf Timeline ziehen → Exportieren)
- ✅ Format-Abfrage beim ersten Video (z. B. Hochformat übernehmen)
- ⏭ Verschoben: Wiedergabe-Engine in einen Worker (OffscreenCanvas) – kommt zusammen mit dem WebGPU-Compositor in Phase 4, da beide denselben Umbau brauchen

## ✅ Phase 3 – Texte & Grafik (fertig)

- ✅ Ein-/Ausblend-Animationen für alle Bild-Clips: Blende, Schieben (4 Richtungen), Pop, Zoom, Unschärfe; für Texte zusätzlich Schreibmaschine und Wort für Wort
- ✅ Formen: Rechteck (mit Eckenradius), Ellipse, Dreieck, Stern, Linie, Pfeil – Füllung, Kontur, Größe
- ✅ Bauchbinden-Vorlagen (Klassisch, Modern, Band, Pille) als gruppierte, frei bearbeitbare Ebenen; Texte mit kleinerer zweiter Zeile, Bezugspunkt links/rechts, abgerundetem Hintergrund
- ✅ Untertitel: SRT/VTT-Import (Knopf oder Drag & Drop), eigene Untertitelspur, Liste mit Bearbeitung, neue Untertitel am Playhead, Stil auf alle übertragen, SRT-Export (lokale Version)
- ✅ Bild-im-Bild-Layouts: vier Ecken, Mitte, Vollbild, geteilter Bildschirm links/rechts

## ✅ Phase 4 – Farbe, Effekte & Audio (fertig, bereit zum Testen)

- ✅ Farbräder (Lift/Gamma/Gain) mit Master-Regler, Kurven (Y/R/G/B), 3D-LUT-Import (.cube) mit Stärke, Vorher/Nachher-Teiler im Viewer, Korrektur auf ausgewählte Clips übertragen
- ✅ Effekte: Schärfen, Glühen, Filmkorn, Chromatische Aberration, Verpixeln, Objektivverzerrung, Schlagschatten, Bewegungsunschärfe (echte Zwischenbilder), Chromakey (Grün/Blau/eigene Farbe, Spill-Unterdrückung), Masken (Rechteck/Ellipse, weiche Kante, umkehren), Übergang „Unschärfe“
- ✅ Audio-Effekte je Spur und für den Master: Noise Gate, 6-Band-EQ mit Kurve, Kompressor, Limiter (Vorausschau) – Vorschau (AudioWorklet) und Export rechnen mit demselben Code
- ✅ Lautheitsmessung nach EBU R128 (Momentary, Short-term, Integrated, Peak) am Master, Normalisieren von Clips auf −14/−16/−23 LUFS
- ⏭ Verschoben nach Phase 5: Node-Kette (mehrere Korrekturen hintereinander), Stabilisierung (braucht Bewegungsanalyse), WebGPU-Compositor + Wiedergabe im Worker (WebGL2 reicht für alle aktuellen Effekte; Umbau zusammen mit den Profi-Funktionen)

## ✅ Phase 5 – Profi-Funktionen & Formate (fertig, bereit zum Testen)

- ✅ FFmpeg.wasm (bei Bedarf geladen) wandelt beim Import, was WebCodecs nicht kann – ProRes, DNxHD, AC-3, DTS, MPEG-2, WMV, AVI, MXF … – in H.264/AAC bzw. WAV; das Ergebnis bleibt im Browser-Speicher (OPFS), die Clips behalten ihre Verweise
- ✅ Mehrkamera-Schnitt: automatische Synchronisation über den Ton, Rasteransicht im Viewer, Umschalten per Klick oder Taste 1–9 (auch während der Wiedergabe), Ton folgt dem Bild oder einem festen Winkel
- ✅ Spurgruppen (Sperren, Stumm/Ausblenden, Solo, relative Lautstärke)
- ✅ Render-Warteschlange: mehrere Exporte vormerken und nacheinander im Hintergrund rendern, mit eingefrorenem Projektstand
- ✅ Leistungsprofile und Speicherverwaltung (Dekoder-Obergrenze, Vorauspuffer, Filmstreifen-Zwischenspeicher mit Nachladen, Speicherübersicht, dauerhafter Speicher)
- ✅ Node-Kette für die Farbkorrektur (bis 4 Nodes) mit HSL-Qualifier und Pipette
- ✅ Bildstabilisierung (Bewegungsanalyse im Worker, Glätten/Stativ, Auto-Zoom)
- ⏭ Zurückgestellt: WebGPU-Compositor und Wiedergabe-Engine im Worker. WebGL2 deckt alle Effekte ab und läuft in mehr Browsern; der Umbau lohnt sich erst, wenn Effekte kommen, die WebGL2 nicht schafft.
- ⏭ Nicht geplant: Export in ProRes/DNxHD (FFmpeg.wasm wäre dafür mit einem Kern zu langsam)

## ✅ Phase 6 – Live-Zusammenarbeit (fertig, bereit zum Testen)

- ✅ „Live teilen“ oben rechts → Einladungslink; wer ihn öffnet, arbeitet ohne Anmeldung im selben Projekt mit
- ✅ Gleichzeitiges Bearbeiten ohne Konflikte (Yjs-CRDT), Verbindung direkt von Browser zu Browser (WebRTC, Ende-zu-Ende verschlüsselt); zum gegenseitigen Finden dienen öffentliche Nostr-Relays – kein eigener Server
- ✅ Mauszeiger der anderen mit Name und Farbe (in der Timeline genau auf Bild und Spur), ihre Auswahl als farbiger Rahmen, ihr Playhead als gestrichelte Linie, Arbeitsbereich in der Teilnehmerliste
- ✅ Rückgängig/Wiederholen nimmt nur die eigenen Änderungen zurück
- ✅ Fehlende Medien auf Wunsch direkt von einem Mitarbeiter laden (mit Fortschritt) oder selbst importieren – gleiche Datei (Name + Größe) wird automatisch verknüpft
- ✅ Nach Neuladen verbindet die Seite sich von selbst wieder

## ✅ Phase 7 – KI-Werkzeuge, lokal im Browser (fertig, bereit zum Testen)

Alles läuft auf dem eigenen Rechner – kein Konto, keine Bezahl-API, Ton und Bild verlassen den Browser nicht.

- ✅ Pausen entfernen: findet stille Stellen in der Tonspur (Schwelle, Mindestlänge, Polster einstellbar, Vorschau „x Pausen – y s kürzer“) und schneidet sie mit geschlossenen Lücken heraus
- ✅ Szenenerkennung: findet harte Schnitte im Material (Farb-Histogramme im Worker) und teilt den Clip dort
- ✅ Rauschen entfernen: RNNoise (neuronales Netz, WebAssembly) erzeugt eine bereinigte Tonfassung; Rückgängig stellt das Original wieder her
- ✅ Hintergrund entfernen: Personen-Freistellung mit MediaPipe → Maskenvideo, das mit dem Clip gespeichert wird; Schwelle, weiche Kante, umkehren
- ✅ Automatisch zuschneiden (z. B. 16:9 → 9:16): Gesichtserkennung, geglättete Kamerafahrt als Positions-Keyframes
- ✅ Untertitel automatisch: Whisper (tiny/base/small) über transformers.js, mit WebGPU wenn vorhanden, sonst CPU; Ergebnis landet als bearbeitbare Untertitelspur
- ⏭ Nicht enthalten: Übersetzen, Objekte freistellen (nur Personen)

## ✅ Phase 8 – Kreativ & Social (fertig, bereit zum Testen)

- ✅ Beat-Erkennung (Spektralfluss + Tempo-Schätzung + Beat-Tracking im Worker), Marker auf Schläge, Clips im Takt anordnen
- ✅ Auto-Ducking: Musik unter Sprache absenken (Lautstärke-Keyframes)
- ✅ Bewegung verfolgen: Vorlagenabgleich (NCC) im Worker, Text/Grafik folgt dem Objekt
- ✅ Karaoke-Untertitel: Whisper mit Wortzeiten, Hervorhebung des gesprochenen Worts
- ✅ Projektvorlagen für Reels/Shorts/Story/Intro mit Platzhaltern und „In Vorlage einsetzen“
- ⏭ Nicht enthalten: Verfolgung von Drehung/Zoom, eigene Vorlagen speichern, Musikbibliothek

## ✅ Phase 9 – Handy & App (fertig, bereit zum Testen)

- ✅ Eigene Handy-Oberfläche für Hoch- und Querformat: Vorschau, Timeline, Werkzeugleiste, Fenster von unten bzw. rechts
- ✅ Werkzeuge passend zur Auswahl (Clip-Werkzeuge öffnen den richtigen Abschnitt) – alle Funktionen der Desktop-Version erreichbar
- ✅ Touch: wischen, zwei Finger zoomen, lange drücken zum Verschieben, Griffe zum Trimmen, zwei Finger in der Vorschau skalieren/drehen
- ✅ Installierbare Web-App (PWA): offline, Vollbild, Teilen-Menü auf Android
- ✅ Android-APK über Capacitor, automatisch gebaut; Exporte in „Dokumente“, Zurück-Taste schließt Fenster
- ⏭ Nicht enthalten: iOS-App, Play-Store-Version (Signatur), Teilen-Menü in der APK

## ✅ Design 2 – „Schicht für Schicht“ (fertig, bereit zum Testen)

- Eigene Designsprache rund um den Zwiebel-Querschnitt: Ringe hinter der Vorschau, am Abspielkopf, an der Auswahl
- Material „Zwiebelhaut“ für Panels, feines Korn, Licht von oben
- Bricolage Grotesque für Marke und Überschriften, neues Markenzeichen (aufgeschnittene Zwiebel)
- Federnde Knöpfe, weich einblendende Dialoge, Fenster und Meldungen; Lichtschnitt-Animation beim Schneiden
- Leere Vorschau als Startbühne mit Drag & Drop; schlanker Wegweiser in der Timeline
- Handy: Timeline und Fenster als übereinanderliegende Schichten, Werkzeuge als „Kiesel“

## ✅ Phase 10 – Flow (fertig, bereit zum Testen)

- ✅ Befehlssuche (Strg+K) mit deutschen Suchwörtern, Tastenkürzeln und „zuletzt benutzt“
- ✅ Minileiste am ausgewählten Clip: Teilen, Tempo, Lautstärke, Duplizieren, Löschen, Mehr
- ✅ Fokus-Modus (Tab) blendet die Seitenleisten aus
- ✅ Clips gleiten bei jeder Positionsänderung (auch Rückgängig und Live-Zusammenarbeit)
- ✅ Einfach-Modus: magnetisches Verschieben auf der Hauptspur – Lücke öffnet sich, alte Stelle schließt sich
- ✅ Überfliegen: Vorschau folgt der Maus über der Timeline (S zum Ein/Aus)
- ✅ „Rückgängig“ direkt in Lösch-Meldungen
- ✅ Export-Moment: Zwiebel-Fortschritt, schwebende Fortschrittskarte, Abschluss mit Video, Teilen, erneut speichern
- ⏭ Nicht enthalten: Klänge, anpassbarer Inspector, Minileiste auf dem Handy (dort gibt es die Werkzeugleiste)

## ✅ Startbildschirm & Teilen (fertig, bereit zum Testen)

- ✅ Startbildschirm: Neues Projekt mit Format (Quer/Hoch/Quadrat), Weiter bearbeiten, Projektkarten mit Vorschaubild
- ✅ Projekte umbenennen, löschen (mit Rückgängig), Suche ab neun Projekten
- ✅ Projektpaket `.zwiebel`: Projekt samt Medien teilen und öffnen, Medien bleiben im Browser-Speicher
- ✅ Hintergrund: fließende Farbverläufe statt Kreise
- ⏭ Nicht möglich ohne Server: öffentliche Online-Mediathek

## ✅ Phase 11 – Wohlgefühl (fertig, bereit zum Testen)

- ✅ Butterweich: gleitender Zoom am Mauszeiger, gleitendes Mausrad-Scrollen, flüssiger Abspielkopf, weicher Seitenwechsel beim Abspielen
- ✅ Ton beim Scrubben (abschaltbar)
- ✅ Vorschaubilder und Wellenformen blenden weich ein
- ✅ Lebendig: neue Clips leuchten auf, Medien landen federnd, Einrast-Impuls, weiche Seitenwechsel
- ✅ Leise Klänge (Schneiden, Einrasten, Hinzufügen, Rückgängig, Export fertig), abschaltbar
- ✅ Handy: Vollbild beim Antippen (abschaltbar; nicht auf dem iPhone möglich)
- ✅ Entspannt: Formatvorschlag als Karte statt Dialog, Ablagefläche für die ganze App, weicher Übergang vom Ladebildschirm
- ⏭ Noch offen: seltene Knöpfe erst beim Darüberfahren zeigen (bewusst zurückgestellt, damit nichts gesucht werden muss)

## ✅ Phase 12 – Magie (fertig, bereit zum Testen)

- ✅ Erster Schnitt per Knopfdruck: beste Stellen jeder Aufnahme (Schärfe, Licht, Kontrast, Bewegung), im Takt der Musik geschnitten
- ✅ Schneiden über Text: Abschrift, Wörter markieren und löschen, Füllwörter entfernen, Pausen kürzen, mitlaufendes Wort
- ✅ Schichten in 3D: Spuren aufgefächert, drehbar, Klick wählt den Clip

## ✅ Phase 13 – Social-fertig (fertig, bereit zum Testen)

- ✅ Zooms beim Sprechen: an Satzwechseln abwechselnd näher (Sprung oder Gleiten, drei Stärken)
- ✅ Musik an Videolänge anpassen: im Takt kürzen oder verlängern, Anfang und Ende bleiben
- ✅ Für alle Plattformen: 16:9, 9:16, 4:5, 1:1 mit einem Klick, mit Hinweisen zu Zuschnitt und Länge

## ✅ Phase 14 – Claude-Steuerung (fertig, bereit zum Testen)

- ✅ Helfer als MCP-Server ohne Abhängigkeiten (stdio ↔ WebSocket auf 127.0.0.1, nur für die ZwiebelCutter-Seite)
- ✅ Erweiterung für Claude Desktop (.mcpb, Doppelklick) und Einzeiler für Claude Code
- ✅ 31 Werkzeuge: Projekt lesen, Abschrift, über Text schneiden, Pausen/Füllwörter/Stille, Bereiche schneiden, Clips ändern, Text, Bauchbinde, Untertitel, Zooms, Musik, Takt, Ducking, erster Schnitt, Bildschirmfoto, Rückgängig, Import und Export auf die Festplatte
- ✅ Im Editor: Schalter, Status, Anleitung, Anzeige „Claude arbeitet gerade …“ und Verlauf

## ✅ Fundament – Tests, Rechtliches, Sicherung, Bibliothek (fertig, bereit zum Testen)

- ✅ Browser-Tests im Repository (30 Abläufe) samt Testmedien-Generator; Unit- und Browser-Tests laufen bei jedem Push auf GitHub
- ✅ Lizenz GPL-3.0, Lizenzliste aller Bibliotheken/Modelle, Datenschutzerklärung (DE/EN), Impressum (Angaben in `src/legal.ts` eintragen)
- ✅ Sicherung als `.zwiebel` mit Medien, Sicherungsstatus auf der Startseite, tägliche Erinnerung, dauerhafter Browser-Speicher, Warnung bei vollem Speicher
- ✅ Bibliothek: 8 Musikstücke und 16 Sounds (im Browser erzeugt, frei nutzbar), 16 Sticker, 10 Schriften (OFL, auch im Export)
- ✅ Hinweis für Browser ohne WebCodecs (Firefox Android: „In Chrome öffnen“ + APK)

## ✅ Vorschau als eigenes Fenster (fertig, bereit zum Testen)

- ✅ Vorschau in ein eigenes, frei verschiebbares Fenster auslagern (Knopf, Ansicht-Menü, Umschalt+F, Befehlssuche)
- ✅ Vollbild im Fenster (Doppelklick/F), Leiste blendet sich aus; „Auf den anderen Bildschirm“ bei mehreren Bildschirmen
- ✅ Tasten wirken im Fenster, Wiedergabe läuft weiter, wenn das Hauptfenster hinten liegt; Schließen holt die Vorschau zurück

## ✅ Einführung (fertig, bereit zum Testen)

- ✅ Willkommen beim ersten Start: Versprechen, Sprache, Einfach/Profi, Beispielprojekt oder eigenes Video
- ✅ Beispielprojekt ohne Downloads: gezeichnete Landschaften, Kamerafahrten, Überblendungen, Titel, Bibliotheksmusik
- ✅ Rundgang mit Hervorhebung (Desktop 8 Schritte, Handy 4), wiederholbar über Hilfe/Menü/Befehlssuche

## ✅ Rückmeldung (fertig, bereit zum Testen)

- ✅ „Fehler melden“ / „Idee vorschlagen“ mit vorausgefüllter GitHub-Meldung und Gerätedaten (abschaltbar, ohne Dateinamen)
- ✅ Nach einem unerwarteten Fehler bietet die App einmal an, ihn zu melden; Versionsnummer im „Über“-Fenster

## ✅ Google Drive (fertig – braucht noch die Google-Client-ID, siehe docs/google-drive.md)

- ✅ Freiwillige Anmeldung mit Google (Popup, nur `drive.file`, ohne eigenen Server und ohne Client-Secret)
- ✅ Projekte automatisch abgleichen; Medien im Hintergrund fortsetzbar hochladen, beim Öffnen auf anderem Gerät laden
- ✅ Konflikte ohne Datenverlust (zweite Fassung), Löschen über den Drive-Papierkorb, „neu verbinden“ nach Ablauf
- ⏳ Offen: Anmeldung in der Android-App (Google blockiert eingebettete Browser) – dort weiter .zwiebel-Pakete

## ✅ Eigene Schriften (fertig, bereit zum Testen)

- ✅ TTF/OTF/WOFF/WOFF2 hinzufügen (Knopf, Inspector-＋, Ablegen), Name aus der Datei, doppelte Dateien erkannt, kaputte abgelehnt
- ✅ Vorschau und Export (der Export-Worker lädt die Schrift selbst), Entfernen mit Rückgängig
- ✅ Reist in .zwiebel-Paketen und über Google Drive mit
- ✅ Schnitte (Regular/Bold/Italic, variable Schriften) werden zu Familien zusammengefasst; Fett/Kursiv nehmen den echten Schnitt
- ✅ Live teilen: fehlende Schriften kommen automatisch von Mitarbeitenden
- ✅ Live teilen: Wer zuerst im Raum ist, ist für Neue sofort sichtbar (vorher erst nach einer Mausbewegung)

## ✅ Gesichter statt Bildmitte (fertig, bereit zum Testen)

- ✅ Zooms beim Sprechen halten das Gesicht an seiner Stelle (abschaltbar)
- ✅ Für alle Plattformen: Der Ausschnitt folgt beim Beschneiden geglättet dem Gesicht, harte Schnitte springen mit
- ✅ Proxies ungenutzter Medien werden automatisch gelöscht
- ✅ Google Drive: Anmeldung bleibt über Tabs und Neustarts erhalten und erneuert sich beim nächsten Klick selbst; neue Dateien werden sofort hochgeladen; Link zum Drive-Ordner
- ✅ Timeline: neue Spur durch Ziehen über/unter die Spuren; Einfügen sucht freie Spuren statt zu überschreiben
- ✅ Timeline: an Fugen entscheidet die Zeigerseite, welcher Clip getrimmt wird; Roll nur mit Alt; gegriffene Kante leuchtet auf
- ✅ Export: Dateiname wird bereinigt und bekommt immer die richtige Endung und den richtigen Dateityp (nie mehr „Textdatei“ statt MP4)
