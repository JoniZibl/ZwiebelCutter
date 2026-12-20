# Browser-Tests

Jeder Test in `specs/` ist ein eigenständiges Node-Skript, das ZwiebelCutter in Chromium
(Playwright) bedient: Medien importieren, schneiden, Effekte, Handy-Gesten, Export …
Sie laufen auf GitHub bei jedem Push automatisch (`.github/workflows/tests.yml`).

## Lokal ausführen

Einmalig: `ffmpeg`, `espeak-ng` und Playwright mit Chromium installieren
(`npm install --no-save playwright && npx playwright install chromium`).

```bash
node e2e/make-media.mjs
```

```bash
node e2e/run.mjs
```

Nur einzelne Tests: `node e2e/run.mjs scrub mob`. Der Runner startet bei Bedarf selbst
den Entwicklungsserver (Port 5173). Screenshots und eine Zusammenfassung landen in
`e2e/.out/`, die erzeugten Testmedien in `e2e/.media/` (beides nicht im Repository).

## Regeln

- Ein Test ist fehlgeschlagen, wenn das Skript mit Fehler endet, eine Zeile mit `FAIL`
  ausgibt oder die Seite einen unbehandelten Fehler (`[pageerror]`) wirft.
- Fehlgeschlagene Tests werden einmal wiederholt.
- Pfade kommen aus `env.cjs` (`MEDIA`, `OUT`, `ROOT`, `BASE`).
- Tests, die Modelle laden (Untertitel, Hintergrund), brauchen Internet
  (huggingface.co, storage.googleapis.com).
- Live teilen wird über einen kleinen eingebauten Nostr-Relay getestet (`relay.cjs`, ohne
  Abhängigkeiten): Die Testbrowser finden sich darüber und verbinden sich direkt (WebRTC).
