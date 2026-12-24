# SPEC — LocalPrivacy

Status: autonomous run, Spec nicht vorab vom Menschen freigegeben (siehe EVIDENCE).

## Zweck

Lokales Browser-Tool, das vertrauliche Texte vor dem Einfügen in eine KI-Chat-Anwendung
pseudonymisiert und die Antwort danach wieder herstellt. Zwei **unabhängige** Detektoren
laufen auf dem **Originaltext**, ihre Treffer werden zusammengeführt.

## Anforderungen (vom Nutzer vorgegeben)

1. **Lauf 1 – deterministisch auf dem Originaltext.** Regelwerk (Regex + Prüfsummen),
   keine Netzwerkzugriffe, keine Modellinferenz. Liefert Treffer in
   Originaltext-Koordinaten.
2. **Lauf 2 – GLiNER auf dem Originaltext.** Zero-Shot-NER via ONNX (WebGPU, Fallback
   WASM), mit frei definierbaren Entitätslabels. Liefert Treffer ebenfalls in
   Originaltext-Koordinaten. Läuft **nicht** auf dem Ergebnis von Lauf 1.
3. **Zusammenführen der Ergebnisse.** Die Vereinigung beider Läufe ist das Ergebnis,
   damit Treffer, die ein Einzellauf übersieht, erhalten bleiben. Überlappungen werden
   nach Rang aufgelöst; die Herkunft (regex / gliner / beide) bleibt erhalten und wird
   in der UI angezeigt.

## Szenarien (ausführbare Akzeptanzkriterien)

### S1 – Deterministische Erkennung
- `scanDeterministic(text)` erkennt: E-Mail, IBAN (nur mit gültiger Prüfsumme),
  USt-IdNr. DE (ISO 7064 MOD 11,10), Telefon DE/IT, Beträge, Datum (nur plausible
  Tage/Monate), Aktenzeichen, Straßenadresse mit Hausnummer, Firma mit Rechtsform,
  Name nach Anrede/Titel, Katalognummern (Kunden-/Personal-/Vertragsnummer).
- **Invariante:** für jeden Treffer gilt `text.slice(start, end) === value`.
- **Invariante:** Treffer sind aufsteigend sortiert und überlappen sich nicht.
- Ungültige Prüfsummen (IBAN) und unplausible Daten (32.12.) erzeugen **keinen** Treffer.
- Text ohne personenbezogene Daten erzeugt 0 Treffer.

### S2 – GLiNER-Erkennung
- `detectWithModel(text, entities)` chunkt den Text an Wortgrenzen mit Overlap,
  inferiert pro Fenster und verschiebt die Offsets zurück in Originaltext-Koordinaten.
- **Invariante:** jeder Modelltreffer erfüllt `text.slice(start, end) === value`.
- Fällt das Modell aus (kein WebGPU, kein Download, Ladefehler), läuft der Pipeline-Lauf
  weiter: `errors` enthält den Grund, das Ergebnis ist die deterministische Schicht.
- Modellgewichte werden ausschließlich von derselben Origin geladen (kein CDN).

### S3 – Merge
- Treffer, die nur ein Lauf findet, sind im Merge-Ergebnis enthalten.
- Bei Überlappung: höherer Rang gewinnt, bei Gleichstand der längere Span. Die
  Labels beider Läufe bleiben als `labels` erhalten, `sources` nennt beide Quellen.
- **Invariante:** Merge-Ergebnis ist sortiert und überlappungsfrei.

### S4 – Pseudonymisierung
- Etiketten `[TYP_NN]`, pro Typ fortlaufend, stabil in Textreihenfolge.
- Bereits im Text vorhandene Etiketten werden nicht wiederverwendet.
- **Invariante:** alle Vorkommen eines Werts werden ersetzt, nicht nur der erkannte Span.
- Wortgrenzen: einsymbolige Werte werden nicht innerhalb größerer Wörter ersetzt
  (`Rosa` nicht in `RosaBlu`).
- Sonderzeichen im Wert (Regex-Metazeichen) brechen die Ersetzung nicht.

### S5 – Restore
- `restore(pseudonymized, mapping)` stellt den Originaltext exakt wieder her (Roundtrip).
- Unbekannte Etiketten bleiben stehen und werden gezählt.
- Verstümmelte Etiketten (`[PERSONA 01]`, `(PERSONA_01)`, `[persona_01]`) werden
  repariert, sofern das kanonische Etikett im Mapping existiert.

## Negative Constraints (müssen erhalten bleiben)

- Kein Text, kein Name, kein Etikett und keine Datei verlässt das Gerät. Kein `fetch`
  auf fremde Origins außer beim expliziten Modell-Download durch `npm run model:fetch`.
- Keine Persistenz von Mapping oder Text (kein localStorage, kein IndexedDB).
- Kein Netzwerkaufruf im deterministischen Lauf.

## Setup-Plan

- Toolchain: Node 24 (vorhanden), `vite` (Build/Dev-Server), `vitest` (Tests).
- Neue Laufzeit-Abhängigkeiten, je mit Begründung:
  - `gliner@0.0.19` (MIT) — GLiNER-Inferenz inkl. Char-Offsets, WebGPU/WASM.
  - `onnxruntime-web@1.19.2` — von `gliner` benötigt, wird explizit gepinnt.
  - `@xenova/transformers@2.17.2` — Tokenizer für GLiNER (von `gliner` benötigt),
    wird direkt installiert, damit `env.localModelPath` gesetzt werden kann.
- Modellgewichte und ORT-WASM-Binaries werden per Skript nach `public/` geladen und
  von dort ausgeliefert (gleiche Origin), nicht zur Laufzeit von einem CDN.
- Kein `git init` (Verzeichnis liegt außerhalb eines Repos, nicht angefordert).

## Änderungen während der Umsetzung (angehängt, nicht stillschweigend)

1. **Entitäts-Prompts.** Ursprünglich 11 deutsche/englische Mischformen
   (`person name`, `street address` …). Messung zeigt: das modellnative Vokabular
   (`person`, `company`, `full address`, `city`, `email`, `phone number`, `iban`)
   trifft besser, und ein breites Set ist besser als ein schmales — mit nur
   `["person","company"]` liefert dasselbe Modell auf demselben Text 0 Treffer.
   `ENTITY_PROMPTS` folgt jetzt der Messung.
2. **Segmentierung statt Zeichenfenster.** Die Spec sagte „chunk an Wortgrenzen mit
   Overlap“. Gemessen ist satzweise Inferenz deutlich besser (Name im Satz 0,43,
   über den ganzen Text nicht gefunden). `segmentText` ersetzt `chunkText` im
   Modellpfad; `chunkText` bleibt als Fallback für überlange Sätze.
3. **Backend-Default.** Die Spec ließ WebGPU als präferiertes Backend offen.
   Gemessen ist WASM 5–6× schneller (1,3–1,8 s vs. 7,7–10,7 s), weil ONNX Runtime
   1.19 bei DeBERTa viele Operationen an die CPU abgibt. Default: WASM, WebGPU
   bleibt explizit wählbar.
4. **Manuelle Nachmarkierung** war in der Spec nur als „Review“ erwähnt, ist aber
   Voraussetzung für den Rückweg bei Nichterkennung (Rang `manuell` schlägt alle
   Detektoren). Als eigener Pfad in der UI umgesetzt und im Browserlauf geprüft.

## Nachtrag 2 (auf Nutzerwunsch: Dokumente + KoliBri)

5. **Dokumentimport.** Zusätzlich zu `.txt` werden `.pdf` (PDF.js) und `.docx`
   (ZIP + `DecompressionStream` + `DOMParser`) gelesen. Anforderungen:
   - Größenlimit 10 MB vor dem Parsen, 100.000 Zeichen Ausgabe, 300 PDF-Seiten.
   - DOCX: nur `word/document.xml`; kein DTD, kein ENTITY (`<!DOCTYPE`/`<!ENTITY`
     werden abgewiesen), Eintragsgröße begrenzt, Kompression nur `store`/`deflate`.
   - PDF: `isEvalSupported: false`, Worker und Standardfonts von der eigenen
     Origin (`public/pdfjs/`), keine fremde Verbindung.
   - Ein neuer Text (Import oder Tippen) **verwirft** alte Treffer und das Mapping.
     Sonst würden Etiketten auf Offsets eines anderen Dokuments angewendet.
6. **Oberfläche auf KoliBri** (`@public-ui/components` + `theme-default`, v5),
   barrierefreie Web Components der Bundesverwaltung. Registrierung über
   `register(DEFAULT, defineCustomElements)` vor dem UI-Start; Properties mit
   `_`-Präfix, Callbacks über `_on`.
   - KoliBri nutzt **offenes Shadow DOM**: interne Elemente (z. B. die native
     `<textarea>` für die Auswahl) müssen über `shadowRoot` gelesen werden.
   - `kol-select` benötigt `_options` als Objektliste; `<option>`-Kinder werden
     ignoriert.
   - `kol-input-file` liefert im `onChange` eine **FileList**, kein `File`.

## Nachtrag 3: OCR für gescannte PDFs — gemessen, verworfen (24.12.2026)

**Frage:** Löst PaddleOCR (`ppu-paddle-ocr`, ONNX) das Problem gescannter PDFs?

**Entscheidung: nein, nicht integriert.**

Grundlage: [`spike/paddle-ocr/RESULT.md`](spike/paddle-ocr/RESULT.md). Gemessen
wurde mit einem gerasterten deutschen Anschreiben (clean, simulierter Scan, 72 dpi)
und zwei Modellsätzen; ausgewertet gegen die Textebene des PDFs **und** gegen
`scanDeterministic()`.

Ausschlaggebend war nicht die Erkennungsqualität — die trägt (6-MB-Modell, ~0,8 s
pro Seite, 1–2 % Zeichenfehler) — sondern die Fehlerrichtung:

- Im Scan-Lauf verliert die IBAN eine Ziffer. Die Prüfsumme schlägt fehl, es
  entsteht **kein Treffer**, stattdessen greift die Telefon-Regel
  (`0044 053201300`). Trefferzahl und Recall bleiben unauffällig.
- Die Konfidenz lag bei 0,95, keine Zeile unter 0,8 — **keine Warnung**.
- Damit ersetzt OCR den ehrlichen Zustand („Seite nicht lesbar → Warnung") durch
  einen unehrlichen („gelesen, aber still falsch"). Für ein Werkzeug, das
  Vertraulichkeit zusagt, ist das die teurere Richtung.

**Bedingungen für eine Neubewertung** (alle vier, nicht drei):

1. Evaluationskorpus mit echten Papierscans (Moiré, Falze, Mehrspaltigkeit) statt
   eines gerenderten PDFs.
2. Verdachtsbasierte Zweitprüfung, die auch **ungültige** Prüfsummen als
   verdächtig meldet — ohne sie ist der Fehler oben nicht sichtbar.
3. Kennzeichnung des OCR-Anteils im Text plus Review-Sperre vor dem Kopieren.
4. Sichtbare Zeilen-Konfidenz als Signal, nicht als Freispruch.

Der Spike bleibt im Repo (`spike/paddle-ocr/`, eigenes `package.json`), damit die
Messung wiederholbar ist, ohne die Abhängigkeiten des Hauptprojekts anzufassen.

## Nachtrag 4: Verdachtsbasierte Zweitprüfung (24.12.2026)

**Anlass.** Aus dem OCR-Spike (Nachtrag 3) und aus einem Testfall: `scanDeterministic`
wertet nur, was eine Prüfung besteht. Eine IBAN mit einem Zahlendreher, eine
USt-IdNr. mit falscher Prüfziffer, ein 31.02.2026 — alles **kein Treffer**, also
unverändert im Text, der an die KI geht. Der Fehler ist unsichtbar, weil die
Trefferzahl unauffällig bleibt.

**Anforderung.** Eine zweite Prüfung meldet solche Stellen getrennt von Treffern,
mit Grund, und ersetzt sie **nicht** automatisch.

| Aspekt | Festlegung |
|---|---|
| Typen | IBAN (mod-97), USt-IdNr. (ISO 7064), Datum (Kalender) — nur Typen mit echter Prüfung |
| Ausgabe | `{type, value, start, end, reason}`, sortiert, überlappungsfrei |
| Automatische Ersetzung | **nein.** Ein Verdacht ist unbestätigt; automatisches Schwärzen würde bei jedem Zahlendreher im Fließtext falsche Löcher erzeugen |
| Erledigt-Kriterium | ein Treffer muss den Verdacht **vollständig** abdecken — teilweise Überlappung reicht nicht |
| Oberfläche | eigener Block „Verdacht — nicht gewertet" mit Grund und Aktion „trotzdem schützen" (wird manueller Treffer, Rang 4) |
| Rest-Prüfung | nach der Pseudonymisierung wird erneut geprüft; verbleibende Verdachtsstellen werden im Warnhinweis genannt |

**Nebenbefund, der mitbehoben wurde.** Ohne Reservierung IBAN-förmiger
Zeichenketten zerschnitt die Telefon-Regel eine ungültige IBAN in
`DE89 3704` + Nummernfragment; der Rest war zu kurz, um als Verdacht erkannt zu
werden. Seitdem reserviert `scanDeterministic` IBAN-förmige Bereiche (Regel mit
`reserve: true`, kein Treffer), bevor andere Regeln laufen.

**Zwei weitere Regel-Fehler, die der neue Testfall aufdeckte.** Beide Regeln für
Aktenzeichen und Kundennummer hatten ein `i`-Flag, das auch den *Wert* case-
insensitiv machte (`AKTENZEICHEN: "12 C 345/26 und betrifft die"`). Und die
Firmen-Regel lief über das Satzende (`"Muster GmbH. Die Rossi S.r.l."`). Beide
sind mit Regressionstests behoben.
