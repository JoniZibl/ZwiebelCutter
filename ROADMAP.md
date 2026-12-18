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

## ✅ Phase 3 – Texte & Grafik (fertig, bereit zum Testen)

- ✅ Ein-/Ausblend-Animationen für alle Bild-Clips: Blende, Schieben (4 Richtungen), Pop, Zoom, Unschärfe; für Texte zusätzlich Schreibmaschine und Wort für Wort
- ✅ Formen: Rechteck (mit Eckenradius), Ellipse, Dreieck, Stern, Linie, Pfeil – Füllung, Kontur, Größe
- ✅ Bauchbinden-Vorlagen (Klassisch, Modern, Band, Pille) als gruppierte, frei bearbeitbare Ebenen; Texte mit kleinerer zweiter Zeile, Bezugspunkt links/rechts, abgerundetem Hintergrund
- ✅ Untertitel: SRT/VTT-Import (Knopf oder Drag & Drop), eigene Untertitelspur, Liste mit Bearbeitung, neue Untertitel am Playhead, Stil auf alle übertragen, SRT-Export (lokale Version)
- ✅ Bild-im-Bild-Layouts: vier Ecken, Mitte, Vollbild, geteilter Bildschirm links/rechts

## Phase 4 – Farbe, Effekte & Audio

- Farbräder (Lift/Gamma/Gain), Kurven, LUT-Import (.cube), Vorher/Nachher, einfache Node-Kette
- Weitere Effekte: Schärfen, Glühen, Filmkorn, Chromakey, Masken, Bewegungsunschärfe, Stabilisierung
- Audio: EQ, Kompressor, Limiter, Noise Gate, Normalisieren, Lautheitsmessung (LUFS)
- WebGPU-Compositor (mit WebGL2-Fallback)

## Phase 5 – Profi-Funktionen & Formate

- FFmpeg.wasm für Formate, die WebCodecs nicht kann (Import/Export), z. B. ProRes, AC-3
- Mehrkamera-Schnitt, Spurgruppen
- Renderwarteschlange, Hintergrund-Export mehrerer Formate
- Leistungsprofile und Speicherverwaltung für sehr lange Projekte
