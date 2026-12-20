# ZwiebelCutter – Claude-Steuerung (MCP)

Ein kleiner [MCP](https://modelcontextprotocol.io)-Server, mit dem Claude den ZwiebelCutter im Browser bedient.
Eine Datei, keine Abhängigkeiten, Node.js 18 oder neuer.

```
Claude ⇄ stdio ⇄ Helfer (server/index.mjs) ⇄ WebSocket 127.0.0.1:47821 ⇄ ZwiebelCutter-Tab
```

- Der Helfer sucht sich einen freien Port von 47821 bis 47824. Der Tab probiert alle vier, so können mehrere Claude-Programme gleichzeitig verbunden sein.
- Er nimmt nur Verbindungen von `https://jonizibl.github.io` und von `localhost` bzw. `127.0.0.1` (Entwicklung) an. Weitere Herkünfte: `ZWIEBEL_ORIGINS=https://example.org`.
- `import_files` liest Dateien von der Festplatte und schickt sie an den Tab. `export_video` rendert im Tab und speichert die MP4 unter `~/Videos/ZwiebelCutter` (macOS: `~/Movies/ZwiebelCutter`) oder an `path`. Vorhandene Dateien werden nie überschrieben.
- Dauert ein Aufruf länger als 50 s (`ZWIEBEL_WAIT_MS`), antwortet der Helfer mit einer `task_id`; das Werkzeug `wait` holt das Ergebnis ab. Fortschritt kommt zusätzlich als `notifications/progress`, wenn der Client ein `progressToken` schickt.

## Einrichten

Claude Desktop: `zwiebelcutter.mcpb` von https://jonizibl.github.io/ZwiebelCutter/claude/zwiebelcutter.mcpb herunterladen und doppelt anklicken.

Claude Code:

```bash
curl -fsSL https://jonizibl.github.io/ZwiebelCutter/claude/zwiebelcutter-mcp.mjs -o ~/.zwiebelcutter-mcp.mjs
```

```bash
claude mcp add zwiebelcutter -- node ~/.zwiebelcutter-mcp.mjs
```

Andere Clients (JSON-Konfiguration):

```json
{ "mcpServers": { "zwiebelcutter": { "command": "node", "args": ["/pfad/zu/zwiebelcutter-mcp.mjs"] } } }
```

Danach im ZwiebelCutter unter Hilfe → „Claude-Steuerung …“ einschalten.

## Bauen

`npm run claude` (läuft auch bei `npm run build`) erzeugt `public/claude/zwiebelcutter.mcpb`, `zwiebelcutter-mcp.mjs` und `manifest.json`.
Die Werkzeuge beschreibt `server/index.mjs` (`TOOLS`); ausgeführt werden sie im Tab von `src/mcp/tools.ts`. Ein Test prüft, dass beide Listen zusammenpassen.
