# EVIDENCE — LocalPrivacy

**Spec-Freigabe: nicht eingeholt (autonomer Lauf).** Die Anforderungen kamen
schrittweise als Nutzerauftrag (drei Detektor-Läufe; danach
„beide Dokumente + KoliBri“). Ich habe sie in `SPEC.md` ausformuliert und danach
implementiert. Damit fehlt die Korrelation, die den Kreis bricht — der Mensch hat
die Spec nicht vor dem Code gesehen. `SPEC.md` (inkl. zwei Nachträgen) und dieser
Bericht sind die Artefakte, die nachträglich zu prüfen sind.

## Ausgangszustand

- Verzeichnis war leer, kein Git-Repository. Reproduzierbarkeit über
  Source-Tree-Hash (unten), nicht über Commits.
- Node v24.18.1, npm 11.16.0. Neu: `vite`, `vitest`, `@vitest/coverage-v8`,
  `jsdom` (nur Tests), `playwright` (nur Verifikation) sowie die in `SPEC.md`
  begründeten Laufzeit-Abhängigkeiten `gliner`, `onnxruntime-web`,
  `@xenova/transformers`, `pdfjs-dist`, `@public-ui/components`,
  `@public-ui/theme-default`.

## Ergebnis in einem Satz

`npm run verify:browser` fährt den gebauten Stand in Chromium: DOCX importiert
(über Läufe verteilter Text korrekt zusammengefügt), gescannt, pseudonymisiert,
manuell nachmarkiert, Antwort simuliert, zurückgesetzt, PDF importiert (alte
Treffer dabei verworfen) — 9 Etiketten, 0 Reste, 0 fremde Requests, 0 Errors,
`ok: true`.

## Spec → Test

| Anforderung / Szenario | Nachweis |
|---|---|
| **1** deterministisch auf dem Originaltext | `tests/rules.test.js` (19 Tests) |
| **2** GLiNER auf dem Originaltext | `tests/gliner.test.js` (9), `tests/segment.test.js` (6) |
| **3** Merge beider Läufe | `tests/merge.test.js` (12), `tests/pipeline.test.js` (4); echter Lauf: Zeile `G Person 'Mario Rossi'` |
| Rauschfilter für Modell-Spans („Frau Dr.“) | `tests/postfilter.test.js` (6) |
| S1 Span-Invariante `slice(start,end) === value` | `tests/rules.test.js`, `tests/merge.test.js` |
| S1 Prüfsummen entscheiden | `tests/rules.test.js`; `checksums.js` 98 % Coverage |
| S2 Modellausfall degradiert | `tests/pipeline.test.js` |
| S2 keine fremden Origins | `verify:browser.mjs`: `foreignRequests: []` |
| S4 alle Vorkommen / Wortgrenzen / Metazeichen / Etikett-Kollision | `tests/pseudonymize.test.js` (13) |
| S5 Roundtrip, unbekannte und verstümmelte Etiketten | `tests/restore.test.js` (4) |
| Dokumentimport DOCX (ZIP, Läufe zusammenfügen, DTD-Schutz, Methoden-Prüfung) | `tests/extract.test.js` (13) |
| Dokumentimport PDF (echter Lauf) | `verify:browser.mjs` › `import:pdf` |
| Pfad-Ausbruchsschutz des Servers | `tests/paths.test.js` (10), zusätzlich `curl --path-as-is` → 403 |
| CLI-Befehle (`--version`, `--help`, `doctor`) | manuell geprüft, siehe unten |
| Import verwirft alte Treffer | `verify:browser.mjs` › `importInvalidatesHits: true` |
| KoliBri-Controls korrekt initialisiert | `verify:browser.mjs` › `controls:ready` (Select mit 12 Optionen, Provider `wasm`, Schwelle 0,25) |
| Negative: keine Persistenz | kein `localStorage`/`indexedDB`/`sessionStorage` im Quellbaum |

## Gauntlet — letzter frischer Lauf

Alles unten stammt aus Läufen **nach** der letzten Code-Änderung.
Source-State: Tree-Hash `1107865d88be3d9756cab1cdedb53748261f378a1b09285afdf300800ab7f45c`
(sha256 über `sha256sum` aller Dateien in `src/ scripts/ tests/ bin/ index.html
package.json vite.config.js Dockerfile docker-compose.yml`). Umgebung: Node v24.18.1, npm 11.16.0,
Chromium 161.0.8219.4 (Playwright 1.66.1), Linux Mint.

| Layer | Kommando | Ergebnis |
|---|---|---|
| Testsuite | `npx vitest run` | **12 Dateien, 112 Tests, 112 passed** |
| Coverage `src/core` | `npx vitest run --coverage` | **87,26 % Statements**, 81,81 % Branches, 92,15 % Functions; gesamt 73,79 % |
| Mutation (handgeschrieben) | `node scripts/mutate.mjs` | **14/14 getötet** |
| Build | `npm run build` | erfolgreich, ~3,3 s; `dist/` **16 MB** (vorher 416 MB) |
| Echte Ausführung (Browser, gegen **CLI-Server**) | `node scripts/verify-browser.mjs --url=http://127.0.0.1:4199` | **`ok: true`**, 12 Schritte, Screenshots `artifacts/browser-result.png`, `artifacts/browser.png` |
| Fremde Origins während Import + Scan | im Browserlauf mitgemessen | **0** |
| Page-Errors / Console-Errors | im Browserlauf mitgemessen | **0 / 0** |
| Suite-Health | `npx vitest run` mehrfach | deterministisch, keine Flakes beobachtet |

### Paket (Variante B umgesetzt, Verteilung über GitHub statt npm)

```
npm pack --dry-run
  name:          localprivacy@0.1.0
  package size:  3,9 MB   ·  unpacked: 15,6 MB  ·  190 Dateien
```

Enthalten: `dist/` (vorgebaut), `bin/`, `src/`, `scripts/`, `License`,
`THIRD_PARTY-NOTICES.md`, Doku. **Nicht** enthalten: `data/` (Modell 349 MB,
ORT-WASM 35 MB, PDF.js 2 MB) — das holt `localprivacy setup` beim Nutzer.

Geprüft gegen den ausgelieferten Weg (nicht gegen den Dev-Server):

```
localprivacy --version        → 0.1.0
localprivacy doctor           → prüft Node, dist/, data/, models, ort, pdfjs
localprivacy serve --no-open  → 127.0.0.1:4199
  /                               200
  /models/index.json              200
  /ort/ort-wasm-…jsep.wasm        200
  /pdfjs/pdf.worker.min.mjs       200
  --path-as-is /models/../../etc/passwd   403 "verboten"
  --path-as-is /models/..%2f..%2fetc/passwd 403
```

### Container (Dockerfile)

Gebaut und ausgeführt mit Podman 4.9.3 (Docker-CLI-Emulation):

| Prüfung | Ergebnis |
|---|---|
| `docker build` (Multi-Stage: build → assets → runtime) | erfolgreich, ~32 s (Cache warm) |
| Image mit gebackenem Modell | **586 MB** (Node-Alpine 55 MB + dist 16 MB + data 385 MB) |
| Image ohne Modell (`--build-arg BAKE_MODEL=false`) | **221 MB** |
| `docker run -p 127.0.0.1:4173:4173` | `/`, `/models/index.json`, `/ort/…jsep.wasm`, `/pdfjs/…` → je 200 |
| Browserlauf gegen den Container | `ok: true`, 9 Treffer, Lauf 2: 2, 0 fremde Requests |
| Browserlauf gegen das Slim-Image mit Volume | `ok: true`, 9 Treffer, `models: 1` |
| `model:fetch` im Container in ein Volume | 349 MB, Dateien bleiben dem Host-Benutzer zugeordnet (`--userns=keep-id`) |
| Laufzeit-Abhängigkeiten im Image | **keine** — der Server nutzt nur `node:`-Module |

Drei Fehler, die erst der Container zeigte:

1. **Assets-Stufe brach ab**: `copy-assets.mjs` liest aus `node_modules`, das in
   dieser Stufe nicht existierte. Fix: `onnxruntime-web` und `pdfjs-dist` gezielt
   aus der Build-Stufe kopieren statt des ganzen 1,1-GB-Baums.
2. **`localprivacy setup` im Container nicht nutzbar**: Es ruft `copy-assets`
   auf, das `node_modules` braucht. Fix: ORT-WASM und PDF.js werden immer
   gebacken (37 MB, versionstreu), `copy-assets` ist jetzt idempotent und bricht
   ohne `node_modules` nicht mehr ab. Nur das Modell ist optional.
3. **Volume auf `/app/data` verdeckte die gebackenen Assets** → 404 auf den
   ONNX-Worker, `wasm streaming compile failed`, PDF-Import lief in einen
   Timeout. Fix: nur `data/models` einhängen; in Dockerfile, README und
   compose-Datei entsprechend dokumentiert.

### Browserlauf im Detail (`artifacts/browser-report.json`)

```
controls:ready    {"manualType":"PERSON","provider":"wasm","threshold":0.25,
                    "manualOptions":12,"models":1}
import:docx       kuendigung.docx · DOCX · 295 Zeichen (7 Zeilen, Läufe zusammengefügt)
scan:done         9 Bereiche · Lauf 1: 8 · Lauf 2: 2 · nur im Merge: 8 · 5,7 s
pseudonymize      272 Zeichen, 9 Etiketten
manual:mark       "Mario Rossi" markiert -> im pseudonymisierten Text entfernt
restore           9 Etiketten zurückgesetzt, 0 verbleibend
import:pdf        kuendigung.pdf · PDF · 303 Zeichen, alter Trefferstand verworfen
summary           { provider:"wasm", merged:9, tags:9, docxRunsJoined:true,
                    pdfTextExtracted:true, importInvalidatesHits:true,
                    manualNameRemoved:true, leakedTags:0,
                    foreignRequests:[], pageErrors:[] }
```

Trefferliste des Laufs (Quelle: `R` = nur Regeln, `R+G` = beide, `G` = nur GLiNER):

```
R    Aktenzeichen 12 C 345/26
R+G  Person       Anna Schmidt
R    Betrag       2.500,00 €
R    IBAN         DE89 3704 0044 0532 0130 00
R    Datum        31.03.2027
R    Person       Müller
R    Telefon      +49 30 1234567
G    Person       Mario Rossi          ← nur GLiNER; ohne Merge verloren
R    Firma        Rossi Immobiliare S.r.l.
```

## Was unterwegs schiefging (und wie es gelöst wurde)

1. **8 von 48 Tests rot im ersten Lauf** (JS-Module): fehlendes `d`-Flag bei zwei
   Regeln (`m.indices` undefiniert), E-Mail-Regex mit zwei Pflichtpunkten,
   `\b` hinter `€` (nie eine Wortgrenze), Mapping mit Klammern als Schlüssel.
2. **Drei Testfehler, die ich selbst verursacht hatte**: falsch gerechnete
   Erwartungswerte und ein Fake-Detektor mit falscher Signatur. Korrigiert wurden
   die Erwartungen, nicht die Implementierung; die Assertions sind danach
   strenger, nicht lockerer.
3. **Zwei echte Regel-Bugs, die erst der Browserlauf zeigte**: `KUNDENNUMMER:
   "lautet"` und eine Firmen-Regel, die über Zeilenumbrüche hinweg Text fraß.
   Beide zuerst als Regressionstest (rot), dann behoben.
4. **Eine Hypothese wurde durch Messung widerlegt**: „wenige Labels sind besser“
   war falsch — `["person","company"]` liefert 0 Treffer, das breite PII-Set
   dieselbe Person mit 0,43.
5. **WebGPU ist hier langsamer als WASM** (7,7–10,7 s gegen 1,3–1,8 s). Default
   deshalb WASM.
6. **Ganzer Text vs. Satz**: der Ganzttext-Pass fand „Mario Rossi“ nicht,
   satzweise mit 0,43 → `segmentText` statt Zeichenfenster. Ohne diese Änderung
   hätte Lauf 2 im Demo-Dokument nichts beigetragen.
7. **Fehlalarm „Dr“** in der Rest-Prüfung: die Titel-Gruppe backtrackte auf null
   und erfasste den Titel als Namen. Regressionstest → Negativ-Lookahead.
8. **KoliBri-Umstellung: vier echte Fehler, alle erst im Browser sichtbar.**
   - `kol-select` ignoriert `<option>`-Kinder; `_options` muss eine Objektliste
     sein (Screenshot zeigte ein leeres Feld).
   - `kol-input-file` liefert im `onChange` eine **FileList**, kein `File` →
     Import schlug mit „Nur .txt, .docx und .pdf“ fehl.
   - KoliBri v5 nutzt **offenes Shadow DOM**: `element.querySelector('textarea')`
     findet nichts, die manuelle Markierung brach.
   - `kol-badge._color` erwartet `{backgroundColor, foregroundColor}`; ein
     einzelner Hex-Wert macht die Schrift unsichtbar. Einbuchstabige Labels waren
     im Screenshot nicht lesbar → die Quelle ist jetzt eine eigene Pille, KoliBri
     bleibt für Buttons, Felder, Karten, Alerts, Details, Select.
9. **PDF-Import scheiterte zweimal, aus zwei verschiedenen Gründen.**
   - `new URL('pdfjs-dist/build/pdf.worker.mjs', import.meta.url)` — Vite löst
     Bare-Specifier dort nicht auf, der Worker-URL war ungültig. Fix: Worker und
     Standardfonts liegen in `public/pdfjs/` (eigene Origin, CSP-konform).
   - `PDFDocumentProxy.destroy()` existiert in PDF.js v6 nicht mehr
     (`o.destroy is not a function`). Fix: Aufräumen über den Loading-Task,
     beide Varianten abgedeckt.
10. **Ein Merge-Fehlalarm**: GLiNER lieferte `PERSON "Frau Dr."`. Ein höherer
    Schwellwert hätte echte Namen mitgekostet, deshalb ein deterministischer
    Rauschfilter (`postfilter.js`) nur für Modell-Spans.
11. **Ein Mutant überlebte** („ZIP-Kompressionsprüfung entfernt“) → Testlücke
    geschlossen (ZIP mit Methode 12 muss abgelehnt werden), danach 12/12.
12. **`dist/` war mit 416 MB nicht publizierbar**, weil `vite build` das gesamte
    `public/` (inklusive 349 MB Modellgewichte) mitkopierte. Ursache war die
    Vermischung von statischen Assets und Nutzerdaten. Behoben durch ein
    separates `data/`-Verzeichnis mit drei Mounts (`/models`, `/ort`, `/pdfjs`),
    gemeinsam genutzt von Vite-Middleware und CLI-Server (`resolveTarget` in
    `paths.js`). `dist/` jetzt 16 MB, Paket 3,9 MB.
13. **`dist/` enthielt zusätzlich 32 MB ungenutzte ORT-WASM-Dateien**, weil
    `gliner` die „bundle“-Variante von `onnxruntime-web/webgpu` importiert. Der
    Alias auf die schlanke Variante plus eigenes Ausliefern unter `/ort/` hat das
    entfernt.
14. **Dev-Server: Lauf 2 fiel stillschweigend aus.** Symptom: `Lauf 2: 0` in
    272 ms, keine Fehlermeldung. Ursache: `optimizeDeps.exclude` für
    `@xenova/transformers` — ohne Voroptimierung bleibt `env.backends.onnx`
    undefiniert und der Tokenizer scheitert mit „Cannot read properties of
    undefined (reading 'registerBackend')“. Im Build trat das nicht auf, deshalb
    fiel es erst beim Verifizieren gegen `npm run dev` auf. Fix: `include`
    statt `exclude`; der Browserlauf prüft jetzt zusätzlich `models > 0`.
15. **`dist/` allein ist nicht lauffähig.** Nach der Trennung von `dist/` und
    `data/` blendet nur noch der eigene Server `/models`, `/ort`, `/pdfjs` ein.
    Ein beliebiger statischer Server meldet daher „kein Modell gefunden“ — die
    Meldung im UI zeigte zusätzlich noch den alten Pfad `public/models/`. Beides
    korrigiert (Text nennt jetzt `localprivacy setup`), in README und
    Fehlerbehebung dokumentiert.
16. **`--version` startete den Server.** Die Flag-Prüfung lag hinter dem
    `switch`-Statement; `--version` fiel in den Default-Zweig `serve`. Reihenfolge
    korrigiert, `--help`/`--version` werden vor der Befehlsauswertung behandelt.

## Nicht gelaufene Layer (mit Grund)

- **Statische Typen**: kein TypeScript; reines ES-Module-JS mit JSDoc. Der Layer
  fehlt vollständig.
- **Linter/Formatter**: keiner eingerichtet (kein ESLint/Prettier). Bewusste
  Auslassung, um die Abhängigkeitsliste klein zu halten — eine Lücke.
- **Property-based Tests**: keine `fast-check`-Properties. Ersatz: die
  Span-Invariante wird in Regel-, Merge- und Browser-Tests über alle Treffer
  geprüft.
- **Supply-Chain-Audit**: `npm audit` nicht ausgewertet. Bekannt: `gliner@0.0.19`
  zieht `onnxruntime-web@1.19.2` und `@xenova/transformers@2.17.2` (gepinnt);
  `onnxruntime-node` und `sharp` liegen als Node-only-Abhängigkeiten im Tree,
  werden im Browser-Build nicht genutzt; npm blockiert deren Install-Skripte.
  Lizenzhinweise sind in `THIRD_PARTY-NOTICES.md` gepflegt (MIT-Projekt, KoliBri
  unverändert unter EUPL-1.2 einbezogen), aber nicht anwaltlich geprüft.
- **Git**: Repository initialisiert (`main`, ein Commit, 49 Dateien, 660 KB).
  Mutanten-Restores sind damit per `git diff` prüfbar. CI-Workflow
  (`.github/workflows/ci.yml`) führt Tests, Build und eine Größenprüfung für
  `dist/` aus; der Browserlauf läuft bewusst nicht in CI (braucht 385 MB `data/`).
- **Barrierefreiheits-Audit**: KoliBri liefert WCAG-konforme Komponenten, aber ich
  habe kein axe/Lighthouse-Audit der Gesamtseite gefahren. Die Treffer-Tabelle ist
  eine native Tabelle mit `<th scope>`; die Checkboxen haben Labels über
  `_label` + `_hideLabel`.

## Verdachtsbasierte Zweitprüfung (umgesetzt)

Anlass war die Lücke, die der OCR-Spike zeigte: `scanDeterministic` wertet nur, was
eine Prüfung besteht, also bleibt eine IBAN mit Zahlendreher unverändert im Text.
Seit Spec-Nachtrag 4 gibt es eine zweite Prüfung, die solche Stellen **meldet statt
ersetzt**.

| Nachweis | Ergebnis |
|---|---|
| `tests/suspects.test.js` | 11 Tests: IBAN mit falscher Prüfsumme, OCR-Fall (verlorene Ziffer), USt-IdNr., unmögliches Datum, kein Rauschen bei gültigen Daten, Erledigt-Kriterium |
| Browserlauf (`suspects:listed`) | 3 Verdachtsstellen mit Grund, nicht in der Trefferliste |
| Browserlauf (`suspects:adopted`) | Übernahme entfernt die Stelle aus dem Text; 2 verbleiben |
| Browserlauf (`residualWarnsOnSuspects`) | Warnung nennt die verbleibenden Typen (USt-IdNr., Datum) |
| Mutation | 14/14 getötet, darunter „Zweitprüfung meldet auch Gültiges" und „IBAN-Form nicht reserviert" |

**Drei Fehler, die dieser Schritt aufdeckte** (alle mit Regressionstest behoben):

1. **Die Telefon-Regel zerschnitt ungültige IBANs.** Übrig blieb `DE89 3704` — zu
   kurz für die Zweitprüfung, also schwieg sie genau im Zielfall. Fix:
   IBAN-förmige Bereiche werden reserviert, bevor andere Regeln laufen.
2. **`AKTENZEICHEN` und `KUNDENNUMMER` hatten ein `i`-Flag auf dem Wert**, nicht nur
   auf dem Anker: `Az. 12 C 345/26 und betrifft die` wurde als Aktenzeichen erfasst.
3. **Die Firmen-Regel lief über das Satzende** (`Muster GmbH. Die Rossi S.r.l.`).

## Spike: PaddleOCR (gemessen, nicht integriert)

Frage war, ob OCR das PDF-Problem löst (gescannte Seiten). Aufbau und Rohdaten in
[`spike/paddle-ocr/`](spike/paddle-ocr/RESULT.md); eigenes `package.json`, weil
`ppu-paddle-ocr` ONNX Runtime ≥ 1.23.2 verlangt und `gliner` 1.19.2 pinnt.

| Modell | Variante | ms/Seite | CER | Recall (Lauf 1) |
|---|---|---:|---:|---:|
| v6-tiny (6 MB) | clean @2x | 942 | 1,0 % | 88 % |
| v6-tiny (6 MB) | simulierter Scan | 768 | 2,3 % | 88 % |
| v5-latin (18 MB) | clean @2x | 2323 | 20,8 % | 88 % |
| v5-latin (18 MB) | simulierter Scan | 1824 | 17,8 % | 50 % |

Zwei Befunde, die die Entscheidung tragen:

1. Das als „Deutsch/Latein" ausgewiesene Modell ist auf diesem Dokument deutlich
   schlechter (bricht die Seite nach Zeile 5 ab, verliert den Personennamen).
2. **OCR macht den Fehler unsichtbar.** Im Scan-Lauf verliert die IBAN eine Ziffer;
   die Prüfsumme schlägt fehl, es entsteht kein Treffer, stattdessen greift die
   Telefon-Regel (`0044 053201300`). Trefferzahl und Recall sehen unauffällig aus,
   die Konfidenz lag bei 0,95 — keine Warnung. Eine halb erkannte IBAN bleibt im
   Text und geht an die KI.

**Entscheidung: nicht integriert** (Spec-Nachtrag 3 in [`SPEC.md`](SPEC.md)); der
Spike bleibt als wiederholbare Messung im Repo. Bedingungen für eine Neubewertung
sind dort festgehalten. Grenzen der Messung: ein Dokument, eine Seite, kein echter
Papierscan.

## Bekannte Grenzen (bewusst offen)

- Kein OCR. Gescannte PDFs werden als „Seiten mit kaum Text“ gemeldet.
- DOCX: nur `word/document.xml` (keine Kopf-/Fußzeilen, Kommentare, Revisions).
- GLiNER-Recall auf deutschen Personennamen ist mittelmäßig; im Testdokument
  genau ein exklusiver Treffer. Modelltausch ist ohne Codeänderung möglich.
- `pseudonymize` ersetzt global per Wert: derselbe Wert in anderer Bedeutung wird
  mit ersetzt (Over-Redaction, die sichere Richtung).
- Mapping nur im Speicher: Reload macht die Wiederherstellung unmöglich (bewusst).
