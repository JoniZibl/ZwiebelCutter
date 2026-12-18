# Roadmap

Jede Phase wird erst nach einem Testlauf durch dich freigegeben, bevor die nächste startet.

## ✅ Phase 1 – Grundgerüst (fertig, bereit zum Testen)

Oberfläche mit Arbeitsbereichen, Ladebildschirm, Import, Media Pool, mehrspurige Timeline, Wiedergabe mit Ton, Playhead, Schneiden, Trimmen, Verschieben, Audio, funktionierender Export.
Zusätzlich bereits enthalten: Inspector mit Keyframes, Texte, Übergänge, Undo/Redo, Autosave/Projektdateien, Mixer, Scopes, modernes Design.

## Phase 2 – Bearbeiten komfortabler

- Grafischer Keyframe-/Kurveneditor (Bezier-Griffe)
- Verschachtelte Sequenzen (Compound Clips)
- Proxy-Erzeugung für flüssige 4K-Vorschau
- Audio für Rückwärts-/Standbild-Clips, Tonhöhenkorrektur bei Tempoänderung
- Wiedergabe-Engine in einen Worker (OffscreenCanvas) verlagern
- Easy-Modus: geführte Abläufe (z. B. „Clip hinzufügen → zuschneiden → exportieren“)

## Phase 3 – Texte & Grafik

- Textanimationen (Einblenden, Schreibmaschine, …)
- Formen, Bauchbinden-Vorlagen
- Untertitel: SRT-Import/-Export, Stile
- Bild-im-Bild-Vorlagen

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
