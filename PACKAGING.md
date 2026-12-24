# Verpackung als installierbares Paket

Stand: **Variante B ist umgesetzt** (`bin/localprivacy.mjs`). Dieses Dokument hält
die Entscheidung, die Messungen und den Stand fest.

## Umgesetzt (Variante B)

- `bin`-Eintrag `localprivacy`, `engines.node >= 22.12`, `files`-Feld dokumentiert die
  Paketgrenzen. **Kein npm-Publish vorgesehen** — Verteilung über GitHub.
- `localprivacy` mit den Unterbefehlen `serve` (Standard), `setup`, `model:fetch`,
  `doctor`, `build`.
- Binärdateien getrennt: alles Große liegt in `data/` (oder `$LOCALPRIVACY_DATA`),
  nicht im Paket. `dist/` schrumpfte dadurch von 416 MB auf 16 MB.
- Aliasing in `vite.config.js` auf die schlanke ORT-Variante spart weitere 32 MB.
- Server: bindet auf `127.0.0.1`, prüft auf Pfad-Ausbrüche, setzt `nosniff`,
  liefert WASM mit `application/wasm`.
- Gemessen: `npm pack` → **3,9 MB Paket, 15,6 MB entpackt, 190 Dateien**.
- Verifiziert: der komplette Browserlauf (`verify:browser`) läuft gegen den
  CLI-Server (`--url=http://127.0.0.1:4199`) mit `ok: true`.

## Noch offen (Variante A, Kern-Bibliothek)

## Ausgangslage

Der Kern (`src/core`, 11 Module, ~950 Zeilen) ist plattformneutral:

- **keine** DOM-, `window`-, `localStorage`- oder `indexedDB`-Zugriffe,
- nur interne Imports, keine Laufzeit-Abhängigkeiten,
- die einzigen Umgebungsgriffe sind `navigator.gpu` (in `gliner.js`, abgesichert)
  und `DOMParser` (in `extract.js`, nur beim DOCX-Aufruf).

Geprüft: alle 11 Module importieren in reinem Node (jetzt 12 mit `paths.js`).

## Gemessener Probelauf: ESM-Bibliothek

`vite build --lib` mit 11 Einstiegspunkten, `pdfjs-dist`, `gliner`,
`@xenova/transformers`, `onnxruntime-web` als externals:

```
checksums 1,4 kB · merge 1,4 kB · pseudonymize 1,8 kB · chunk 1,8 kB
rules 3,8 kB · gliner 3,8 kB · extract 5,1 kB      → zusammen 68 KB ESM
```

Das Ergebnis wurde in Node importiert und mit einem Roundtrip geprüft
(`scanDeterministic` → `pseudonymize` → `restore` → Originaltext identisch).

## Optionen (zur Einordnung)

| Variante | Ergebnis | Aufwand | offene Punkte |
|---|---|---|---|
| **A · `@localprivacy/core`** | npm-Bibliothek, reine Funktionen | 2–4 h | `exports`-Map, `.d.ts` (aus JSDoc), `License` ✓; DOCX braucht injizierten XML-Parser statt hartem `DOMParser` |
| **B · CLI `localprivacy`** | `localprivacy` liefert `dist/` lokal aus und öffnet den Browser; optional `localprivacy pseudonymize <datei>` headless | 4–8 h (Serve) / 1–2 Tage (headless) | headless: PDF über `pdfjs-dist/legacy`, GLiNER über `gliner/node` + `onnxruntime-node` (npm blockiert dessen Install-Skripte → `--ignore-scripts`-Dokumentation nötig) |
| **C · PWA** | installierbar aus dem Browser, offline nach dem ersten Laden | 4–6 h | 365 MB Modell nicht precachen; „cache on demand“ |
| **D · Desktop (Tauri/Electron)** | eigenständige App | 2–3 Tage | ONNX als Sidecar oder WebView-GPU; viel Verpackung für wenig Gewinn |

## Empfehlung

**B in der leichten Form**: die Oberfläche ist bereits ein statischer Build, ein
Serve-Befehl braucht kein Backend und ändert die Datenschutz-Eigenschaft nicht.
Danach **A**, weil der Kern ohne UI auch ohne KoliBri weitergebbar ist.

## Was für A konkret fehlt

1. `package.json` mit `exports`-Map und `"type": "module"` (ESM only; CJS nur, wenn
   gefordert).
2. Typen: `tsc --allowJs --declaration --emitDeclarationOnly` über `src/core`,
   oder handgeschriebene `.d.ts` für die sieben öffentlichen Funktionen.
3. `docxXmlToText(xml, parse = (s) => new DOMParser().parseFromString(s, 'application/xml'))`
   — dann läuft der DOCX-Pfad in Node ohne jsdom.
4. Ein Stub-Interface für den Detektor (`{ detect(text, entities, opts) }`), damit
   Aufrufer ein eigenes Modell einsetzen können — existiert bereits als
   `runPipeline(text, { model })`.
5. Veröffentlichtes Paket **ohne** `public/` (Gewichte bleiben Nutzer-Download).

## Was für B konkret fehlt

1. `bin/localprivacy.mjs`: Argumente parsen, `dist/` über einen minimalen
   HTTP-Server ausliefern (`node:http`, kein Framework), Browser öffnen.
2. `localprivacy model:fetch [--model=…]`: existiert als Skript, muss nur als
   Unterbefehl erreichbar sein.
3. Headless-Modus: Node-Portierung von `extract.js` (PDF legacy build, DOCX-XML)
   und des Detektors (`gliner/node`).

## Nicht in ein Paket gehören

- `public/models/` und `public/ort/` (fremde Binärdateien, mehrere hundert MB),
- `artifacts/`, `coverage/`, `dist/`,
- `tests/fixtures/` nur, wenn Tests mit ausgeliefert werden sollen (winzig, aber
  nicht nötig).

## Lizenzlage beim Verpacken

Das Projekt ist MIT. Ein Kern-Paket enthält keine EUPL-Komponenten. Ein Paket, das
die Oberfläche mitliefert, enthält KoliBri (EUPL-1.2) — dann gehören `License` und
`THIRD_PARTY-NOTICES.md` ins Paket. Details:
[`THIRD_PARTY-NOTICES.md`](THIRD_PARTY-NOTICES.md).
