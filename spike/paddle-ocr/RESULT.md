# Spike: PaddleOCR gegen ein gerastertes deutsches PDF

**Zweck:** messen, ob OCR das PDF-Problem von LocalPrivacy löst — ohne etwas zu
integrieren. Es wurde nichts in `src/` geändert und keine Abhängigkeit des
Hauptprojekts angefasst (`ppu-paddle-ocr` verlangt ONNX Runtime ≥ 1.23.2,
`gliner` pinnt 1.19.2 → der Spike hat ein eigenes `package.json`).

**Aufbau**

```
spike/paddle-ocr/
├── index.html        Messseite
├── src/spike.js      PDF rastern (PDF.js), Varianten erzeugen, OCR ausführen
├── public/kuendigung.pdf   dieselbe Testdatei wie die Import-Tests
└── result.json       Rohdaten des letzten Laufs
scripts/spike-ocr.mjs Treiber: Playwright, CER, Recall über src/core/rules.js
```

**Durchführung**

1. Seite 1 des Test-PDFs mit PDF.js auf Canvas rastern (Skalierung 2× ≈ 144 dpi).
2. Varianten:
   - `clean @2x` — reiner Render
   - `scan @2x` — grau, Kontrast 0,85, gaußsches Rauschen (±9), 1,2° gedreht,
     Weichzeichnen 0,6 px, vergilbter Hintergrund
   - `niedrig @1x` — 72 dpi, wie ein schlecht exportiertes PDF
3. OCR mit `ppu-paddle-ocr/web` (WASM, Chromium headless), zwei Modell-Sätze:
   `V6_TINY_MODEL` (multilingual, ~6 MB) und `V5_LATIN_MOBILE_MODEL` (~18 MB,
   laut Modellkatalog für Deutsch).
4. Auswertung in Node: Zeichenfehlerrate (Levenshtein) gegen die Textebene des
   PDFs; anschließend `scanDeterministic()` aus dem echten Projekt auf den OCR-Text
   — die Frage ist nicht „ähnelt der Text", sondern „findet Lauf 1 die Daten noch".

## Ergebnis

| Modell | Variante | ms/Seite | CER | Treffer | Recall | fehlend |
|---|---|---:|---:|---:|---:|---|
| v6-tiny (6 MB) | clean @2x | 942 | 1,0 % | 7/8 | 88 % | `FIRMA:Rossi Immobiliare S.r.l.` |
| v6-tiny (6 MB) | **scan @2x** | 768 | 2,3 % | 8/8 | 88 % | `IBAN:DE89 3704 0044 0532 0130 00` |
| v6-tiny (6 MB) | niedrig @1x | 644 | 0,7 % | 7/8 | 88 % | `FIRMA:Rossi Immobiliare S.r.l.` |
| v5-latin (18 MB) | clean @2x | 2323 | **20,8 %** | 7/8 | 88 % | `FIRMA:Rossi Immobiliare S.r.l.` |
| v5-latin (18 MB) | scan @2x | 1824 | 17,8 % | 4/8 | **50 %** | Betrag, IBAN, Datum, Firma |
| v5-latin (18 MB) | niedrig @1x | 2015 | 23,1 % | 5/8 | 63 % | Person, Betrag, Firma |

Modell-Init: ~2 s (v6-tiny), ~5 s (v5-latin). Gesamtlauf inkl. sechs Erkennungen:
13,3 s. Referenzumfang: 303 Zeichen, 8 Treffer des deterministischen Laufs.

### Überraschung 1: das „deutsche" Modell ist schlechter

`V5_LATIN_MOBILE_MODEL` bricht die Seite nach Zeile 5 ab — die letzten drei Zeilen
(„Mit freundlichen Gruessen", „Mario Rossi", „Rossi Immobiliare S.r.l.") fehlen
komplett. Das ist ein Fehler der **Erkennung von Textboxen**, nicht der
Zeichenerkennung, und er trifft ausgerechnet den Namen der Person. Das
6-MB-Modell (v6-tiny) ist auf diesem Dokument in jeder Hinsicht besser: schnellere
Erkennung, 20-fach niedrigere Zeichenfehlerrate, vollständiger Text.

### Überraschung 2: die Trefferzahl lügt

`scan @2x` mit v6-tiny meldet **8/8 Treffern bei 88 % Recall**. Beides ist
technisch richtig und praktisch irreführend. Der OCR-Text dieser Zeile:

```
Soll:  DE89 3704 0044 0532 0130 00 bis zum 31.03.2027 zurueckgezahlt.
Ist:   DE89 3704 0044 053201300 is zum 31.03.2027 urueckgezahit
```

Eine Ziffer der IBAN ist verloren gegangen (10 → 9 Stellen der Kontonummer),
`bis` wurde zu `is`. Damit:

- Die IBAN fällt durch die **Prüfsumme** (mod-97) → **kein Treffer** → sie bleibt
  im Text und geht an die KI.
- Stattdessen greift die Telefon-Regel und erzeugt einen **Falschtreffer**
  `0044 053201300`. Die Trefferzahl bleibt gleich, der Fehler ist darin
  unsichtbar.

Und das Entscheidende: die **Konfidenz lag bei 0,95**, keine Zeile unter 0,8, keine
Warnung. Das Modell war sich sicher und falsch.

### Was die CER nicht zeigt

`clean @2x` hat 1,0 % Zeichenfehlerrate und verliert trotzdem die Firma:
`Rossi lmmobiliare S.r..` — ein `l` wurde zu `I`, das abschließende `l.` zu `.`.
Die Regel `(?:S\.\s?r\.\s?l\.)` matcht nicht mehr. Ein Prozent Zeichenfehler
genügt, um eine Entität vollständig zu verlieren, wenn der Fehler im entscheidenden
Merkmal sitzt (Prüfsumme, Rechtsform-Suffix, Ziffer).

## Bewertung

**Technisch trägt OCR.** 6 MB Modell, 0,6–0,9 s pro Seite, ~1–2 % Zeichenfehler auf
einem sauberen Render — das ist für ein Browser-Werkzeug gut. Für einen 10-Seiten-
Scan wären das ~10 s Rechenzeit und 6 MB Download. Kein Vergleich zu den 349 MB
von GLiNER.

**Fachlich ist es gefährlicher als das Problem, das es löst.** Der bisherige
Zustand ist ehrlich:

```
heute:    Seite nicht lesbar      → Warnung        → Mensch entscheidet
mit OCR:  Seite „gelesen"         → keine Warnung  → stille Unter-Redaktion
```

Für ein Werkzeug, das Vertraulichkeit zusagt, ist eine unsichtbare Lücke teurer als
eine sichtbare. Eine halb erkannte IBAN ist schlimmer als eine ungelesene Seite,
weil niemand mehr nachsieht.

## Wenn OCR trotzdem kommen soll: vier Bedingungen

1. **Kennzeichnung.** OCR-Text wird als solcher markiert (Zeilenherkunft), nicht
   stillschweigend mit echtem Text vermischt.
2. **Review-Sperre.** Solange OCR-Anteil im Text ist, lässt sich nicht ohne
   ausdrückliche Bestätigung kopieren.
3. **Konfidenz sichtbar.** Zeilen unter einem Schwellwert werden hervorgehoben —
   auch wenn sie im Test alle hoch lagen: das ist keine Garantie, sondern nur ein
   Signal.
4. **Prüfung ohne Prüfsummen-Zwang.** Ein zweiter Durchlauf mit „IBAN-ähnlich"-,
   „Betrag-ähnlich"- und „Datumsähnlich"-Mustern, der auch **ungültige**
   Prüfsummen als *verdächtig* meldet. Genau der Fall oben (`9 statt 10 Stellen`)
   wäre damit aufgefallen. Das ist unabhängig von OCR auch für kopierten Text
   nützlich.

## Empfehlung

Nicht als stiller Fallback integrieren. Wenn, dann als **ausdrücklich eingeschalteter
Modus** („Scan-Seiten erkennen") mit den vier Bedingungen und mit `v6-tiny`, nicht
mit dem Latin-Modell. Der Modelltausch ist ohnehin billig: 6 MB statt 349 MB.

Der Spike ist reproduzierbar:

```bash
cd spike/paddle-ocr && npm install && npm run dev &
cd ../.. && node scripts/spike-ocr.mjs
```

Rohdaten inklusive aller OCR-Texte: [`result.json`](result.json).

**Grenzen dieser Messung:** ein Dokument, eine Seite, ein Render pro Variante, kein
echter Papierscan (kein Moiré, keine Falze, keine Handschrift), keine
Mehrspalten-Layouts, keine Tabellen. Die Aussage „v6-tiny ist besser als v5-latin"
gilt für dieses Dokument — für eine Produktentscheidung wäre ein Korpus nötig.
