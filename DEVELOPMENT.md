# Entwicklung – Architektur & Stand

## Befehle

| Befehl | Zweck |
|---|---|
| `npm run dev` | Dev-Server (http://localhost:5173, setzt COOP/COEP-Header) |
| `npm run build` | Typecheck + Produktions-Build nach `dist/` |
| `npm run preview` | Build lokal ausliefern (Port 4173) |
| `npm test` | Unit-Tests (Vitest) für die Timeline-Logik |

Testmedien (nicht im Repo, per ffmpeg erzeugbar) liegen in `test-media/`:

```bash
ffmpeg -f lavfi -i testsrc2=size=1920x1080:rate=30 -f lavfi -i sine=frequency=440 -t 12 -c:v libx264 -pix_fmt yuv420p -c:a aac test-media/clip_h264.mp4
```

```bash
ffmpeg -f lavfi -i mandelbrot=size=1280x720:rate=25 -f lavfi -i sine=frequency=660 -t 8 -c:v libvpx-vp9 -c:a libopus test-media/clip_vp9.webm
```

## Grundprinzipien

1. **Render-Engine getrennt von React.** `src/engine/*` kennt kein React. Die UI liest Zustände aus Zustand-Stores; die Engine abonniert die Stores direkt.
2. **Keine großen Daten im React-State.** Videoframes, Thumbnails, Waveforms, Blobs liegen in Caches/Registries (`src/media/*`), nicht in Stores.
3. **Timeline-Einheit = ganze Frames** in Projekt-FPS. `sourceIn` (Startpunkt im Quellmaterial) ist in Sekunden, damit Medien mit anderer FPS sauber funktionieren.
4. **Reine Timeline-Operationen** (`src/core/timelineOps.ts`): alle Bearbeitungen sind pure Funktionen `Timeline → Timeline`. Dadurch: Live-Vorschau beim Ziehen und genau ein Undo-Schritt pro Geste (`beginGesture` / `live` / `endGesture` im `projectStore`).
5. **Gleiche Engine für Vorschau und Export.** `renderFrame()` (`src/engine/frameRenderer.ts`) wird von der Vorschau und vom Export-Worker benutzt.

## Ordnerstruktur

```
src/
  core/        Datentypen, Defaults, Zeit/Timecode, Keyframes, Timeline-Operationen (+ Tests)
  state/       Zustand-Stores (Projekt+Undo, UI, Wiedergabe, Medien), Aktionen, Befehle, Shortcuts, Effekt-Bibliothek
  media/       Import/Probe, Medienquellen (mediabunny-Inputs), Registry (Datei-Handles), Thumbnails, Waveforms
  engine/      VideoStream (Dekodierpuffer), RenderGraph (Ebenen/Übergänge), Compositor (WebGL2/Canvas2D), Text, Audio, Wiedergabe
  export/      Export-Worker, Offline-Audiomixer, Exporter (UI-Seite), Presets
  project/     IndexedDB, Autosave, Projektdateien (.zcproj)
  i18n/        Deutsch (Standard) & Englisch
  ui/          React-Komponenten: layout, timeline (Canvas-Timeline), viewer, inspector, mediaPool, pages, dialogs, common
```

## Wichtige Bausteine

- **`VideoStream`**: sequenzieller Dekodierpuffer (6 Frames Vorlauf) pro Clip-Instanz; springt nur neu, wenn rückwärts oder > 2,5 s vorwärts gesucht wird. Frames werden sofort geschlossen, wenn sie nicht mehr gebraucht werden.
  *Fehler-Lektion:* `pump()` darf seinen Promise erst zuweisen, bevor der async-Körper fertig sein kann (sonst bleibt der Stream dauerhaft „beschäftigt“ → schwarzes Bild). Siehe Kommentar im Code.
- **`PlaybackEngine`**: Audio-Uhr (AudioContext) ist Master; Video folgt. Rendert nur, wenn der vorige Frame fertig ist (sonst wird verworfen = adaptive Wiedergabe). Misst FPS und senkt im Auto-Modus die Vorschauauflösung.
- **`AudioEngine`**: streamt dekodierte Audioblöcke als `AudioBufferSourceNode`s mit 2 s Vorlauf, Busse pro Spur (Gain/Pan/Analyser), Master-Analyser für Pegel.
- **`WebGLCompositor`**: ein Shader pro Ebene (Farbe, Blur, Vignette, Blenden, Wischblende, Mischmodi), vormultipliziertes Alpha. Fallback auf Canvas 2D.
- **Export-Worker**: schreibt per `FileSystemFileHandle.createWritable()` direkt in die Zieldatei, sonst in OPFS, sonst in den Speicher. Audio wird offline gemischt (`OfflineMixer`), da `OfflineAudioContext` in Workern nicht verfügbar ist.
- **Verschachtelte Sequenzen**: Clip-Art `compound` mit `timelineId`. Bild: `frameRenderer` baut rekursiv einen Plan und rendert jede Sequenz in einen transparenten Zwischen-Compositor (`NestedPool`, OffscreenCanvas), max. Tiefe 4. Ton: `flattenAudioClips()` rechnet verschachtelte Audio-Clips auf die Haupt-Timeline um (zugeschnitten, Lautstärken multipliziert). Navigation (`state/compound.ts`) ändert nur `activeTimelineId` – nicht Teil von Undo. Exporte nutzen immer `mainTimelineId`.
- **Proxies** (`media/proxies.ts`, `media/proxyWorker.ts`): mediabunny-`Conversion` im Worker → H.264 960 px, Keyframe alle 1 s, ohne Ton → OPFS `zc-proxies/<mediaId>.mp4`. `MediaSources.previewVideoTrack()` liefert im Proxy-Modus die Proxy-Spur; nur der `StreamPool` der Vorschau (`preview = true`) nutzt sie. Das Seitenverhältnis bleibt gleich, daher stimmt die Einpassung im Compositor ohne Änderungen.
- **Audio-DSP** (`engine/audioDsp.ts`, `engine/clipAudio.ts`): Rückwärts und Tonhöhenerhalt werden blockweise (0,5 s) berechnet – in der Vorschau (`ClipStreamer.runDsp`) und im Export (`OfflineMixer.mixDsp`) mit derselben Blockeinteilung. WSOLA setzt die Ausrichtung alle 32 Blöcke an festen Positionen zurück, damit unabhängig berechnete Blöcke exakt aneinanderpassen (Unit-Test). Clips ohne Tempo/Rückwärts laufen weiter über den schnellen Direktpfad.
- **Animationen** (`core/clipAnim.ts`): rein rechnerisch; `resolveLayers()` wendet sie auf die Eigenschaften an (Deckkraft, Position, Skalierung, Unschärfe) und liefert für Texte `visibleChars`. `renderText()` zeichnet bei teilweiser Anzeige zeichenweise im fertigen Layout (kein Springen). Beim Teilen bekommt der linke Teil nur die Ein-, der rechte nur die Ausblendung.
- **Formen** (`kind: 'shape'`, `textRenderer.renderShape`): wie Texte als Fläche in Projektgröße gerendert und gecacht. `textBounds()` liefert den Umriss für den Auswahlrahmen (`layerGeometry(..., box)`).
- **Vorlagen** (`state/templates.ts`, `actions.insertLayers`): Bauchbinden = gruppierte Text-/Form-Clips. Einfügen auf freien Spuren über dem Material, immer unterhalb der Untertitelspur.
- **Untertitel** (`core/subtitles.ts` Parser/SRT, `state/subtitles.ts`): normale Textclips auf einer Spur mit `subtitle: true`. Überlappende Cues werden beim Import gekürzt.
- **Medien-Wiederfinden**: `FileSystemFileHandle`s werden in IndexedDB gespeichert; nach dem Neuladen werden sie (nach Berechtigung) automatisch wieder verbunden.

## Design-System

**Farbthemen** stehen als CSS-Variablen (`--zc-*`) in `src/index.css`: „Rote Zwiebel“ (Standard: pflaumendunkle Neutraltöne, Akzent Zwiebelrot `#b8468a`, Schalengold `#ecb655` für Abspielkopf/Keyframes/Marker, Lauchgrün für Ton) und „Graphit“ (die frühere kühle Variante). `@theme inline` macht daraus Tailwind-Farben (`bg-bg1`, `text-accenthi` …). Die Canvas-Timeline liest dieselben Variablen (`readColors()` in `timelineView.ts`) und lädt sie beim Themenwechsel neu – neue Farben also nur in `index.css` eintragen. `text-accenthi` ist die hellere Akzentvariante für Text/Icons auf dunklem Grund; `bg-accent` mit weißer Schrift erfüllt 4,5:1.

**Skalierung**: Alle Maße sind in Designpixeln bei 12,5 px Grundschrift entworfen und stehen als `rem` im Code. `src/ui/scale.ts` setzt die Grundschrift je nach Einstellung „Anzeigegröße“ (Auto: nach Fensterbreite 12,5–15 px). Inline-Maße in TSX immer über `rem(px)`; Zeigerkoordinaten in der Timeline werden durch `uiScale()` geteilt (die Timeline rechnet intern in Designpixeln).

**Schriften** werden mitgeliefert (`@fontsource-variable/figtree` für die Oberfläche, `jetbrains-mono` für Timecodes) – keine Abrufe von fremden Servern. Panels sind schwebende Karten (`.zc-card`).

## Getestet (Phase 3)

- Bauchbinde, Stern, Titel mit Schreibmaschine, SRT-Import (3 Cues, inkl. Emoji und Zweizeiler), Bild-im-Bild oben rechts – Vorschau-Screenshots und Export (MP4) Bild für Bild geprüft; im Export erscheint z. B. 0,1 s nach Beginn der Schreibmaschine nur „D“.
- Untertitel-Liste: Bearbeiten per Doppelklick, Stil übertragen, SRT-Export → Datei inhaltlich geprüft.
- Unit-Tests: SRT/VTT-Parser (CRLF, BOM, Tags, VTT-Einstellungen, kaputte Blöcke), Animationen, Wortgrenzen, Bild-im-Bild-Geometrie.
- Regression Phase 2: Sequenzen, Kurveneditor, Proxies.

## Getestet (Phase 2)

- Kurveneditor: Kurve wird gezeichnet, Keyframe auswählen zeigt Griffe, Ziehen eines Griffs setzt „Eigene Kurve“ (Bezier).
- Sequenzen: Zusammenfassen, Darstellung im Viewer, Öffnen per Doppelklick, Zurück, Wiedergabe, Undo.
- Proxies: Erzeugung (1080p-Testclip → 960×540 in ~4 s), Ablage im OPFS, Vorschau liest Proxy (960 px), Original weiterhin 1920 px.
- Audio: Testdatei mit 440 Hz → 880 Hz. Export per FFT geprüft: rückwärts 100 % (880 → 440), rückwärts 200 % mit Tonhöhe (880 → 440, 2 s), 200 % mit Tonhöhe (440 → 880), 200 % ohne Tonhöhe (880 → 1760). Vorschau über den Master-Analyser mit denselben Ergebnissen.
- Regression: Export aus Phase 1 unverändert (565 Frames, gleicher Pegel), `vitest` (inkl. WSOLA-Tests).

## Getestet (Phase 1)

Automatisiert mit Playwright/Chromium (headless) gegen echte Testdateien:
Ladebildschirm, Import (Dateiauswahl + Drag & Drop), echte Thumbnails, Ablegen in der Timeline, Wiedergabe (H.264 und VP9), Pause/Einzelbild, Schneiden (Strg+B), Löschen/Undo/Redo, alle Arbeitsbereiche, Sprachwechsel, Neuladen (Wiederherstellung + Offline-Erkennung), Export (MP4 H.264 + Opus, 1080p30, 18,8 s – mit ffprobe/ffmpeg verifiziert: richtige Länge, Bilder und Ton).

Noch **nicht** automatisiert getestet: Ordner-Drop, Datei-Handle-Wiederverbindung (headless ohne Dateidialog), H.265/AV1-Export, sehr lange Projekte.

## Bekannte offene Punkte

Siehe „Ehrliche Grenzen“ in der README und die [ROADMAP.md](ROADMAP.md).
