# LocalPrivacy

Lokale Pseudonymisierung vertraulicher Texte vor der Übergabe an ein KI-Chatsystem —
mit zwei unabhängigen Detektoren, deterministischem Merge und reversibler
Wiederherstellung. Kein Text, kein Name und kein Etikett verlässt das Gerät.

MIT · Node ≥ 22.12 · Oberfläche: KoliBri · Verteilung über GitHub

Repository: <https://github.com/FBR65/localprivacy>

> Kein npm-Publish. Das Projekt wird aus dem Repository gebaut oder geklont und
> lokal gestartet; `bin/localprivacy.mjs` steht nach `npm link` als `localprivacy`
> zur Verfügung.

Das Werkzeug ist für den Fall gebaut, in dem man ein Dokument an ein Sprachmodell
geben will, es aber nicht darf: Verträge, Personalvorgänge, Mandantenkorrespondenz.
Statt ein Modell zum Entfernen der Daten an ein Modell zu schicken, laufen beide
Erkennungsschichten im Browser — Lauf 1 als Regelwerk mit Prüfsummen, Lauf 2 als
GLiNER-NER über ONNX. Was beide finden, wird zusammengeführt; was keiner findet,
markiert der Mensch nach.

```
                    ┌──────────────────────────────┐
  Originaltext  ───►│ Lauf 1 · Regeln + Prüfsummen │──┐
  (.txt/.pdf/.docx) │ (deterministisch, lokal)     │  │
                    └──────────────────────────────┘  │   ┌────────┐   ┌────────┐
                    ┌──────────────────────────────┐  ├──►│ Merge  │──►│ Review │
                 ───►│ Lauf 2 · GLiNER (ONNX/WASM)  │──┘   └────────┘   └───┬────┘
                    │ (Zero-Shot-NER, lokal)       │                        │
                    └──────────────────────────────┘                        ▼
                                                              [PERSON_01] … [IBAN_01]
                                                                          │
                              Antwort der KI ───────────────────────────► Restore
```

---

## Inhaltsverzeichnis

1. [Projektstatus](#projektstatus)
2. [Problem](#problem)
3. [Funktionsweise](#funktionsweise)
4. [Schnellstart](#schnellstart) · [Repository](#aus-dem-repository) · [Entwicklung](#entwicklung) · [Docker](#mit-docker) · [Kommandos](#kommandos)
5. [Bedienung](#bedienung)
6. [Architektur](#architektur)
7. [Erkennung im Detail](#erkennung-im-detail)
8. [Merge-Semantik](#merge-semantik)
9. [Etiketten und Wiederherstellung](#etiketten-und-wiederherstellung)
10. [Dokumentimport](#dokumentimport)
11. [Datenschutz- und Sicherheitsmodell](#datenschutz--und-sicherheitsmodell)
12. [Messwerte](#messwerte)
13. [Grenzen](#grenzen)
14. [Tests und Qualitätssicherung](#tests-und-qualitätssicherung)
15. [Projektstruktur](#projektstruktur)
16. [Skripte](#skripte)
17. [Fehlerbehebung](#fehlerbehebung)
18. [Abhängigkeiten und Lizenzen](#abhängigkeiten-und-lizenzen)
19. [Mitwirken](#mitwirken)
20. [Offene Punkte](#offene-punkte)
21. [Danksagung / Note of Thanks](#danksagung--note-of-thanks)

---

## Projektstatus

Experimenteller Prototyp, funktional vollständig und im echten Browser verifiziert
(siehe [`EVIDENCE.md`](EVIDENCE.md)). Nicht produktionshart:

- keine Barrierefreiheitsprüfung der Gesamtseite (nur WCAG-konforme Einzelkomponenten),
- kein Linter, keine statischen Typen,
- Lizenzhinweise der Drittanbieter gepflegt, aber nicht anwaltlich geprüft
  (siehe [Lizenzen](#abhängigkeiten-und-lizenzen)).

Die Anforderungen liegen in [`SPEC.md`](SPEC.md), die Nachweise in
[`EVIDENCE.md`](EVIDENCE.md), die Verpackung in [`PACKAGING.md`](PACKAGING.md).

Das Projekt wird über das Repository verteilt, nicht über npm. `npm pack` erzeugt
trotzdem ein installierbares Tarball (3,9 MB) mit vorgebautem `dist/` und Quelltext,
aber **ohne** Modellgewichte und Laufzeit-Assets — die holt `localprivacy setup`.

---

## Problem

Wer ein Dokument an ein Chat-Interface gibt, gibt es an einen Dritten. Die übliche
Lösung — „schick es vorher an ein Modell, das die Namen entfernt“ — verschiebt das
Problem nur: dieselbe Datenklasse, dieselbe Instanz, dieselbe Frage nach
Auftragsverarbeitung und Löschzusage.

Zwei Beobachtungen bestimmen den Entwurf:

1. **Ein großer Teil der kritischen Daten ist strukturell erkennbar.** Eine IBAN hat
   eine Prüfsumme, ein Datum eine Kalenderlogik, eine USt-IdNr. ein Prüfverfahren.
   Wo eine Prüfsumme existiert, ist ein Treffer beweisbar richtig — kein Modell
   kann das besser.
2. **Für den Rest ist ein kleines Modell ausreichend.** Personennamen und Firmen im
   Fließtext brauchen Kontextverständnis, aber keine Generative AI. Ein
   Zero-Shot-NER mit 350 MB Gewichten, lokal ausgeführt, reicht dafür.

Deshalb zwei Schichten, nicht eine: Präzision wo möglich, Recall wo nötig.

---

## Funktionsweise

| Lauf | Verfahren | Ausgabe | Netzwerk |
|---|---|---|---|
| **1** | Regelwerk (12 Regeln) + Prüfsummenverfahren (IBAN mod-97, USt-IdNr. ISO 7064, Kalenderprüfung) | Treffer mit exakten Zeichen-Offsets | keins |
| **2** | GLiNER `gliner_multi_pii-v1` (mDeBERTa-v3-base, int8-ONNX) über `onnxruntime-web`, satzweise Inferenz | Treffer mit exakten Zeichen-Offsets | keins (Gewichte lokal) |
| **3** | Merge: Vereinigung beider Listen, Überlappungen nach Rang und Länge aufgelöst | Liste mit Herkunft `R`/`G`/`R+G`/`M` | keins |
| **4** | Verdachtsprüfung: was wie PII aussieht, die Prüfung aber nicht besteht | separate Liste, **nicht** ersetzt | keins |

Beide Läufe sehen **denselben Originaltext**. Sie werden nicht verkettet — das ist
der entscheidende Punkt: ein Lauf auf dem Ergebnis des anderen würde Fehler des
ersten fortschreiben und die Offsets verschieben.

Danach: Review durch den Menschen, Ersetzung durch Etiketten `[TYP_NN]`, Kopieren in
die Chat-Anwendung, und nach der Antwort der Rückweg über das im Speicher gehaltene
Mapping.

---

## Schnellstart

### Aus dem Repository

```bash
git clone https://github.com/FBR65/localprivacy.git
cd localprivacy
npm install
npm run setup        # einmalig: Modell + Laufzeit-Assets nach ./data (~385 MB)
npm run build        # dist/ (~16 MB)
npm start            # Oberfläche starten, Browser öffnet sich
```

`npm start` entspricht `node bin/localprivacy.mjs`. Wer den Befehl ohne Pfad
möchte:

```bash
npm link             # danach global: localprivacy
```

`setup` ist der **einzige** Schritt mit Netzwerkzugriff auf eine fremde Origin
(Hugging Face für die Gewichte, npm für die Laufzeit-Assets). Er schreibt Größe und
SHA-256 jedes Downloads nach `data/models/*/manifest.json`.

Alle Binärdateien liegen in `data/` (oder `$LOCALPRIVACY_DATA`), nicht im Repo:

| Pfad | Inhalt | Größe |
|---|---|---|
| `data/models/` | GLiNER-Gewichte + Tokenizer | ~349 MB |
| `data/ort/` | ONNX-Runtime-WASM | ~35 MB |
| `data/pdfjs/` | PDF.js-Worker + Standardfonts | ~2 MB |

Der mitgelieferte Server liefert sie unter `/models/`, `/ort/`, `/pdfjs/` aus — der
Browser sieht dieselben Pfade wie im Entwicklungsbetrieb, und `dist/` bleibt klein.

> **Wichtig:** `dist/` allein ist nicht lauffähig. Wer das Verzeichnis mit einem
> beliebigen statischen Server ausliefert (`python -m http.server`, `npx serve`),
> bekommt „kein Modell gefunden“, weil dann niemand `/models`, `/ort` und `/pdfjs`
> einblendet. Immer `localprivacy` / `npm start` verwenden.

### Entwicklung

```bash
npm run dev             # http://localhost:5180 (Modell-Assets über den Dev-Server)
npm run preview         # dist/ auf 4173, ebenfalls mit Asset-Mount
```

### Mit Docker

```bash
docker build -t localprivacy .
docker run --rm -p 127.0.0.1:4173:4173 localprivacy
# oder
docker compose up -d
```

Image: **586 MB**, davon 349 MB Modellgewichte. `dist/`, ONNX-WASM und PDF.js
liegen im Image; der Container braucht keine Laufzeit-Abhängigkeiten (nur Node).

Schlanke Variante ohne Modell (**221 MB**), Modell als Volume:

```bash
docker build --build-arg BAKE_MODEL=false -t localprivacy:slim .
mkdir -p data/models
docker run --rm --userns=keep-id \
  -v "$PWD/data/models:/app/data/models" localprivacy:slim model:fetch
docker run -p 127.0.0.1:4173:4173 --userns=keep-id \
  -v "$PWD/data/models:/app/data/models" localprivacy:slim
```

Vier Punkte, die man beim Container leicht falsch macht:

- **Nur `data/models` einhängen**, nie `/app/data`. Ein Mount auf das ganze
  Verzeichnis verdeckt `data/ort` und `data/pdfjs`; dann liefert der Server 404
  für den ONNX-Worker und der PDF-Import schlägt fehl.
- **Port auf `127.0.0.1` veröffentlichen.** Im Container läuft der Server mit
  `--host=0.0.0.0` (sonst ist er nicht erreichbar); `-p 4173:4173` würde ihn im
  Netz freigeben.
- Podman rootless braucht `--userns=keep-id`, sonst darf der Container nicht in
  das Volume schreiben. `:U` am Mount funktioniert auch, chownt das Verzeichnis
  aber auf die Sub-UID — danach kommt nur noch `podman unshare` heran.
- `--init` (bzw. `init: true` in Compose) sorgt für saubere Signalweitergabe.

Der Container ändert die Datenschutz-Eigenschaft nicht: Er liefert nur statische
Dateien aus. Die Erkennung läuft im Browser des Nutzers, kein Text wird an den
Container geschickt oder dort gespeichert.

### Kommandos

| Kommando | Zweck |
|---|---|
| `localprivacy` / `localprivacy serve` | Oberfläche lokal ausliefern, Browser öffnen |
| `localprivacy setup` | Modell + Laufzeit-Assets nach `data/` |
| `localprivacy model:fetch [--model=…]` | nur die Modellgewichte |
| `localprivacy doctor` | Installation prüfen (Node, dist, data) |
| `localprivacy build` | Oberfläche bauen (nur im Quellbaum) |
| `--port`, `--host`, `--no-open`, `--data` | Optionen für `serve` |

`localprivacy serve` bindet standardmäßig auf `127.0.0.1`. Ein anderer `--host` ist
möglich, gibt die Oberfläche aber im Netzwerk frei — die Datenschutz-Eigenschaft
(„alles lokal") gilt dann nur noch für das Gerät, nicht für das Netz.

## Bedienung

1. **Text einfügen** oder ein Dokument öffnen (`.txt`, `.pdf`, `.docx`, max. 10 MB).
2. **Scannen** — Lauf 1 startet sofort, Lauf 2 lädt beim ersten Mal das Modell
   (einmalig, danach im Speicher) und arbeitet satzweise.
3. **Ergebnis prüfen.** Jede Zeile zeigt Typ, Wert, Herkunft und (bei Modelltreffern)
   den Score. Abwählen lässt einen Treffer im Klartext stehen; Abwählen ist die
   Ausnahme, nicht der Normalfall.
4. **Nachmarkieren.** Was kein Detektor findet — indirekte Identifikatoren, kuriose
   Namen, interne Projektnamen — im Originaltext markieren, Typ wählen, übernehmen.
   Manuelle Treffer haben den höchsten Rang und überschreiben alles andere.
   Derselbe Weg steht für **Verdachtsstellen** bereit („trotzdem schützen"): dort
   steht etwas, das wie eine IBAN aussieht, die Prüfsumme aber nicht besteht.
5. **Kopieren** und in die Chat-Anwendung einfügen. Dort ergänzen:

   > Behalte alle Platzhalter der Form `[TYP_NN]` unverändert bei, auch die
   > eckigen Klammern.

6. **Antwort zurückkopieren** und „Daten zurücksetzen“ wählen. Unbekannte Etiketten
   werden gemeldet, nicht stillschweigend ignoriert.

Die Registerkarte muss dabei offen bleiben: Das Mapping liegt ausschließlich im
Arbeitsspeicher. Ein Neuladen der Seite macht die Wiederherstellung unmöglich — das
ist Absicht, weil Persistenz ein zweites Leck wäre.

---

## Architektur

Die Anwendung ist in eine plattformneutrale Kernschicht und eine Browser-Schicht
getrennt. Alle Core-Module importieren ohne DOM und laufen unverändert in Node
(geprüft: alle 11 Module).

| Modul | Zeilen | Verantwortung |
|---|---:|---|
| `src/core/rules.js` | 139 | Lauf 1: Regeln, Priorisierung, Überlappungssperre |
| `src/core/checksums.js` | 60 | IBAN mod-97, USt-IdNr. ISO 7064 MOD 11,10, Kalenderprüfung |
| `src/core/gliner.js` | 191 | Lauf 2: Modell-Laden, satzweise Inferenz, Offset-Rückrechnung, Backend-Wahl |
| `src/core/chunk.js` | 108 | Satzsegmentierung (+ Zeichenfenster als Fallback für überlange Sätze) |
| `src/core/postfilter.js` | 51 | Rauschfilter für Modell-Spans (Anreden, Titel, Füllwörter) |
| `src/core/merge.js` | 86 | Lauf 3: Vereinigung, Rang- und Längenauflösung, Provenienz |
| `src/core/pipeline.js` | 77 | Orchestrierung der drei Läufe, Statistik, Fehlerdegradation |
| `src/core/pseudonymize.js` | 97 | Etikettenvergabe, globales Ersetzen, Wortgrenzen |
| `src/core/restore.js` | 76 | Rückweg, Reparatur verstümmelter Etiketten, Aliastabelle |
| `src/core/extract.js` | 246 | TXT/DOCX/PDF-Import mit Härtung |
| `src/core/labels.js` | 56 | Entitäts-Prompts für GLiNER, Typanzeigenamen |
| `src/ui/app.js` | 699 | KoliBri-Oberfläche, Zustand, Interaktion |
| `src/main.js` | 14 | KoliBri-Registrierung, dann Start des UI-Moduls |

**Invarianten**, die im Code und in Tests erzwungen werden:

- Für jeden Treffer gilt `text.slice(start, end) === value`.
- Treffer sind aufsteigend sortiert und überlappungsfrei — nach jedem Lauf und nach
  dem Merge.
- Etiketten sind pro Typ fortlaufend, stabil in Textreihenfolge und kollidieren nicht
  mit bereits im Text vorhandenen Etiketten.
- Das Mapping wird ausschließlich im Speicher gehalten.

---

## Erkennung im Detail

### Lauf 1 — deterministisch

Reihenfolge = Priorität. Ein Treffer reserviert seine Zeichen, spätere Regeln können
sie nicht mehr belegen. Das verhindert, dass eine Telefonnummer Teile einer IBAN
abräumt.

| Typ | Muster / Verfahren | Prüfung |
|---|---|---|
| IBAN | `[A-Z]{2}\d{2}…`, Leerzeichen erlaubt | **mod-97 = 1** |
| E-Mail | lokaler Teil `@` Domäne mit mindestens einem Punkt | — |
| Adresse | Straßenname mit Endung (`-straße`, `-weg`, `-platz` …) + Hausnummer, optional PLZ/Ort; italienische Formen (`Via`, `Piazza`, …) | — |
| Aktenzeichen | Anker (`Az.`, `Aktenzeichen`, `Ref`, `Rif`, `Pratica`, `Ticket`) + Zeichenkette | — |
| Kundennummer | Anker (`Kundennummer`, `Personalnr.`, `Vertragsnr.` …) + Wert | **muss eine Ziffer enthalten** |
| USt-IdNr. | `DE` + 9 Ziffern | **ISO 7064 MOD 11,10** |
| Telefon | international (`+49…`) und national (`0…`), auch in Klammern | — |
| Datum | `TT.MM.JJJJ`, `TT/MM/JJJJ`, `TT-MM-JJJJ` | **Tag existiert im Monat, inkl. Schaltjahr** |
| Betrag | `1.234,56 €`, `45 Euro`, `EUR 12` | — |
| Firma | Name + Rechtsform (`GmbH`, `AG`, `KG`, `UG`, `S.r.l.`, `S.p.A.` …) | keine einleitende Artikel |
| PLZ | 5 Ziffern + Ortsname | — |
| Person | **nur** nach Anrede/Titel (`Herr`, `Frau`, `Dr.`, `Prof.`, `Sig.ra`, `Avv.` …) | Titel selbst ist kein Name |

Bewusste Entscheidung: Es gibt **keine** Regel „zwei großgeschriebene Wörter =
Person“. Sie würde jeden Satzanfang schwärzen. Namen ohne Anker sind die
ausdrückliche Aufgabe von Lauf 2 und des Review-Schritts.

### Lauf 2 — GLiNER

`gliner_multi_pii-v1` (mDeBERTa-v3-base, auf synthetischen PII-Daten feinjustiert),
int8-quantisiert als ONNX, ausgeführt über `onnxruntime-web`.

| Prompt | Zieltyp |
|---|---|
| `person` | PERSON |
| `company` | FIRMA |
| `full address` | ADRESSE |
| `city` | ORT |
| `customer number` | KUNDENNUMMER |
| `case number` | AKTENZEICHEN |
| `date` | DATUM |
| `monetary amount` | BETRAG |
| `email` | EMAIL |
| `phone number` | TELEFON |
| `iban` | IBAN |

Drei Eigenschaften sind gemessen, nicht angenommen (Methodik in
[`EVIDENCE.md`](EVIDENCE.md)):

- **Satzweise ist besser als dokumentweise.** Im Testdokument findet das Modell
  „Mario Rossi“ über den Gesamttext nicht, im Satz mit Score 0,43.
- **Ein breites Label-Set ist besser als ein schmales.** Mit nur `person` und
  `company` liefert dasselbe Modell auf demselben Text null Treffer.
- **WASM ist hier schneller als WebGPU.** 1,3–1,8 s gegen 7,7–10,7 s pro Dokument,
  weil ONNX Runtime 1.19 bei DeBERTa viele Operationen an die CPU abgibt. WebGPU
  bleibt wählbar.

Die Inferenz läuft in Batches über Sätze; die Offsets werden anschließend um den
Satzanfang zurückverschoben. Treffer, die nur aus Anrede, Titel oder Füllwort
bestehen („Frau Dr.“, „Sehr geehrte“), verwirft der Rauschfilter — ein Modell
kennt keine Ankerregel.

### Verdachtsbasierte Zweitprüfung

Lauf 1 wertet nur, was eine Prüfung besteht — und genau darin liegt eine Lücke:
Eine IBAN mit einer falschen Ziffer ist **kein Treffer** und bleibt im Text
stehen, der an die KI geht. Dasselbe gilt für eine USt-IdNr. mit falscher
Prüfziffer und für ein Datum, das es nicht gibt.

Die Zweitprüfung meldet diese Fälle getrennt, mit Grund:

| Typ | Meldung |
|---|---|
| IBAN | „sieht wie eine IBAN aus, Prüfsumme (mod-97) stimmt nicht" |
| USt-IdNr. | „sieht wie eine USt-IdNr. aus, Prüfziffer (ISO 7064) stimmt nicht" |
| Datum | „sieht wie ein Datum aus, existiert aber nicht" |

Sie ersetzt **nichts**. Ein Verdacht ist per Definition unbestätigt; automatisch
zu schwärzen würde bei jedem Zahlendreher im Fließtext falsche Löcher erzeugen und
die Trefferliste entwerten. Stattdessen: eigener Block in der Oberfläche mit
einem Klick „trotzdem schützen" (wird zum manuellen Treffer mit höchstem Rang),
und ein Warnhinweis, wenn nach der Pseudonymisierung noch Verdachtsstellen im
Text stehen.

Zwei Regeln, die dabei zählen:

- Ein Verdacht gilt als erledigt, wenn ein Treffer ihn **vollständig** abdeckt.
  Teilweise Überlappung reicht nicht — dort bleibt ein Rest sichtbar.
- IBAN-förmige Zeichenketten werden vor allen anderen Regeln reserviert, damit
  keine Regel sie zerschneidet. Ohne diese Reservierung griff die Telefon-Regel
  in `DE89 3704 0044 0532 0130 01` und ließ `DE89 3704` im Klartext stehen.

### Nachbearbeitung

- **Rest-Redundanzprüfung:** Nach dem Ersetzen läuft Lauf 1 erneut über das Ergebnis.
  Bleibt etwas übrig, wird gewarnt.
- **Provenienz:** Jeder Treffer behält, welche Schicht ihn gefunden hat — das ist die
  einzige Möglichkeit, dem Ergebnis anzusehen, ob es belastbar ist.

---

## Merge-Semantik

Eingabe sind zwei bis drei Trefferlisten; Ausgabe ist eine überlappungsfreie Liste.

1. Alle Treffer werden nach Startposition sortiert.
2. Überlappen sich zwei Treffer, entsteht ein **Vereinigungs-Span**.
3. Der Typ des Ergebnisses kommt vom Gewinner nach dieser Rangfolge:
   1. höherer Rang (`manuell` 4 > Regel 2–3 > Modell 2),
   2. bei gleichem Rang: der längere Span,
   3. bei Gleichstand: der höhere Score.
4. `sources` sammelt beide Herkünfte, `labels` beide Typen — nichts geht verloren.
5. Der Wert des Vereinigungs-Spans wird aus dem Originaltext geschnitten, damit die
   Ersetzung keine Lücke zwischen zwei Teil-Treffern lässt.

Beispiel: Regeln finden `Rossi GmbH` (Rang 3), das Modell `Mario Rossi` (Rang 2),
die Spans überlappen um „Rossi“. Ergebnis: ein Span `Mario Rossi … Rossi GmbH`,
Typ FIRMA, Quellen `R+G`. Ohne Vereinigung bliebe `Mario` im Klartext stehen.

---

## Etiketten und Wiederherstellung

Format: `[TYP_NN]`, pro Typ ab `01` fortlaufend, vergeben in Textreihenfolge.

```text
Herr Müller von der Muster GmbH zahlt 2.500,00 € auf DE89 3704 0044 0532 0130 00.
→ Herr [PERSON_01] von der [FIRMA_01] zahlt [BETRAG_01] auf [IBAN_01].
```

Eigenschaften der Ersetzung:

- **Alle Vorkommen eines Werts** werden ersetzt, nicht nur der erkannte Span.
  Sonst bliebe der zweite Namensauftritt offen.
- **Wortgrenzen** verhindern, dass `Rosa` innerhalb von `RosaBlu` ersetzt wird.
- **Regex-Metazeichen** in Werten (`&`, `(`, `+`) brechen die Ersetzung nicht.
- **Kollisionen** mit bereits im Text vorhandenen Etiketten werden übersprungen.

Der Rückweg ist der fragilste Teil, weil das Sprachmodell die Etiketten verändern
kann. Deshalb:

- Unbekannte Etiketten bleiben stehen und werden **gezählt und gemeldet**.
- Formatvarianten (`[PERSONA 01]`, `(person_01)`, `[ person-01 ]`) und übersetzte
  Typnamen (`PERSONA` → `PERSON`, `IMPORTO` → `BETRAG`, `LUOGO` → `ORT`) werden
  repariert — aber nur, wenn das kanonische Etikett im Mapping existiert.
- Der Anteil der Reparaturen wird angezeigt, damit stille Fehlzuordnungen auffallen.

---

## Dokumentimport

| Format | Weg | Grenzen |
|---|---|---|
| `.txt` | `File.text()` | — |
| `.docx` | ZIP-Zentralverzeichnis rückwärts lesen → `word/document.xml` → `DecompressionStream('deflate-raw')` → `DOMParser` | nur Haupttext; keine Kopf-/Fußzeilen, Kommentare, Revisionsmarkierungen |
| `.pdf` | PDF.js, Worker und Standardfonts aus `data/pdfjs/` | kein OCR; Seiten mit kaum Text werden gemeldet |

Härtung (jede Zeile ist eine bewusste Entscheidung):

- 10 MB Dateigröße **vor** dem Parsen, 100.000 Zeichen Ausgabe, 300 PDF-Seiten.
- DOCX: nur `store` und `deflate`, 5 MB je Eintrag, max. 2000 Einträge,
  `<!DOCTYPE` und `<!ENTITY` werden abgewiesen (XXE/Billion Laughs).
- PDF.js: `isEvalSupported: false`, keine fremde Origin für Worker oder Fonts.
- Ein neuer Text — Import oder Tippen — **verwirft** alte Treffer und das Mapping.
  Andernfalls würden Etiketten auf Offsets eines anderen Dokuments angewendet.
- Läufe eines Absatzes werden zusammengefügt. Ohne das zerfällt
  `Az. 12 C 345/26` beim DOCX-Import in Fragmente.

---

## Datenschutz- und Sicherheitsmodell

**Was das Werkzeug zusichert**

- Kein Text, kein Name, kein Etikett und keine Datei verlässt das Gerät. Die
  Verifikation misst während Import und Scan alle Requests: null fremde Origins.
- Keine Persistenz: kein `localStorage`, kein `indexedDB`, kein `sessionStorage`,
  keine Cookies. Mapping und Text leben in einer `Map` im Modulzustand.
- Modellgewichte, ONNX-WASM, PDF.js-Worker und Standardfonts kommen von der eigenen
  Origin. Der Download ist ein expliziter Kommandozeilenschritt mit SHA-256-Protokoll.
- Content-Security-Policy im Dokument: `default-src 'none'`,
  `script-src 'self' 'wasm-unsafe-eval' blob:`, `worker-src 'self' blob:`,
  `connect-src 'self' blob: data:` (plus `ws://localhost` für den
  Entwicklungsserver), `base-uri 'none'`, `form-action 'none'`.
  Es gibt keinen `connect-src`-Eintrag für eine fremde Origin.

**Was das Werkzeug nicht zusichert**

- **Keine Anonymisierung.** Das Verfahren ist pseudonymisierend und beabsichtigt
  umkehrbar. Das Mapping ist ein Schlüssel; wer es hat, hat die Originaldaten.
- **Keine Vollständigkeit.** Indirekte Identifikatoren („der einzige Lieferant in
  Südtirol“), Kontext-Anaphern, freie Umschreibungen und Bilder erkennt kein
  Detektor. Der Review-Schritt ist Teil des Verfahrens, keine Höflichkeit.
- **Keine Sicherheit gegen kompromittierte Abhängigkeiten.** Wer `npm install`
  ausführt, vertraut der Lieferkette; wer Modelldateien austauscht, vertraut deren
  Herkunft. Die Manifeste machen das prüfbar, nicht unmöglich.
- **Kein Schutz gegen den Browser selbst.** Das Werkzeug kann nicht verhindern, dass
  eine Erweiterung oder ein Keylogger im selben Browser mitliest.

---

## Messwerte

Alle Zahlen mit `scripts/probe-labels.mjs` und `scripts/probe-sanity.mjs` gegen
`gliner_multi_pii-v1` int8, deutsches Anschreiben, ~300 Zeichen, Schwelle 0,25.

| Frage | Ergebnis |
|---|---|
| Laufzeit pro Dokument, WASM | 1,3–1,8 s |
| Laufzeit pro Dokument, WebGPU | 7,7–10,7 s |
| Modell-Initialisierung (einmalig) | ~8–13 s inkl. Gewichte von der eigenen Origin |
| Ganzer Text vs. satzweise | „Mario Rossi“: über den Gesamttext nicht gefunden, im Satz 0,43 |
| Labels `person` + `company` | 0 Treffer |
| Volles PII-Set | Person 0,43, Firma 0,61, Ort 0,52 |
| Schwelle 0,2 | zusätzliche Treffer, aber falsche Spans (Telefonnummer als „address“) |

Einordnung: Der Recall der Modellschicht auf deutschen Personennamen ist
mittelmäßig. Im Referenzdokument liefert Lauf 2 genau einen exklusiven Treffer
(`Mario Rossi` unter der Grußformel). Das ist ehrlich wenig — und der Grund, warum
der Merge, der Rauschfilter und der manuelle Pfad existieren, statt sich auf das
Modell zu verlassen.

---

## Grenzen

- **Kein OCR.** Gescannte PDFs werden erkannt und gemeldet, nicht gelesen.
- **DOCX nur Haupttext.** Kopf-/Fußzeilen, Textboxen, Kommentare und
  Änderungsverfolgung bleiben ungelesen.
- **Over-Redaction bei Mehrfachbedeutung.** `pseudonymize` ersetzt global per Wert:
  Kommt derselbe Wert in anderer Bedeutung vor („Rosa“ als Name und als Farbe),
  wird beides ersetzt. Das ist die sichere Richtung.
- **Deutsch/Italienisch.** Die Regeln sind auf deutsche und italienische Formate
  ausgelegt. Andere Rechtsräume brauchen andere Prüfsummen und Formate.
- **Ein Dokument pro Durchgang.** Kein Stapelbetrieb, keine Ordnerverarbeitung.
- **Kein Linter, keine statischen Typen.** Siehe [`EVIDENCE.md`](EVIDENCE.md).

---

## Tests und Qualitätssicherung

```bash
npm test                # 112 Unit-Tests, 12 Dateien
npm run test:coverage   # Coverage (src/core: 85 % Statements, 81 % Branches)
npm run mutate          # 12 handgeschriebene Mutanten — alle müssen sterben
npm run fixtures        # Testdateien (PDF/DOCX) reproduzierbar neu erzeugen
npm run verify:browser  # echter Chromium-Lauf gegen den Build (Playwright)
npm run probe:labels    # Prompt-/Schwellwert-Messung
npm run probe:sanity    # Modell-Sanity-Check (erkennt es überhaupt Entitäten?)
```

Was die Ebenen abdecken:

| Ebene | Prüft |
|---|---|
| Unit-Tests | Regeln inkl. Prüfsummen, Merge-Semantik, Etiketten, Restore, Satzsegmentierung, Import-Härtung, Rauschfilter |
| Mutationstests | ob die Tests überhaupt etwas feststellen (Rangfolge, Wortgrenzen, DTD-Schutz, Kompressionsprüfung …) |
| Browserlauf | Import (PDF/DOCX), drei Läufe, manuelles Nachmarkieren, Restore, Null-Netzwerk, UI-Controls |
| Messskripte | Prompt-Set, Schwelle, Backend-Wahl — die Grundlage der Defaults |

Der Browserlauf funktioniert gegen jede Auslieferungsart — Quellbaum, CLI und
Container:

```bash
npm run verify:browser                                        # preview, Port 4173
npm run verify:browser -- --url=http://127.0.0.1:5180         # Dev-Server
npm run verify:browser -- --url=http://127.0.0.1:4173         # laufender Container
```

`npm run verify:browser` erwartet einen laufenden Server:

```bash
npm run build && npm run preview &
npm run verify:browser
```

Ergebnisse und die nicht gefahrenen Ebenen: [`EVIDENCE.md`](EVIDENCE.md).

---

## Projektstruktur

```
LocalPrivacy/
├── bin/localprivacy.mjs       CLI: serve, setup, doctor, build
├── Dockerfile  docker-compose.yml  .dockerignore
├── index.html                 KoliBri-Oberfläche (Markup, CSP)
├── vite.config.js
├── src/
│   ├── main.js                KoliBri registrieren, dann UI starten
│   ├── style.css              Layout + eigene Elemente (Tabelle, Kacheln, Pillen)
│   ├── core/                  plattformneutral, ohne DOM-Abhängigkeit
│   │   ├── rules.js  checksums.js  suspects.js   Lauf 1 + Zweitprüfung
│   │   ├── gliner.js chunk.js postfilter.js labels.js   Lauf 2
│   │   ├── merge.js pipeline.js        Lauf 3
│   │   ├── pseudonymize.js restore.js  Etiketten und Rückweg
│   │   ├── extract.js                  Dokumentimport
│   │   ├── suspects.js                 Verdachtsbasierte Zweitprüfung
│   │   └── paths.js                    Pfad-Auflösung + Ausbruchsschutz (Server)
│   └── ui/app.js              Zustand und Interaktion
├── .github/workflows/ci.yml   Tests, Build, Größenprüfung für dist/
├── spike/paddle-ocr/          Mess-Spike OCR (eigenes package.json, nicht Teil der App)
├── tests/                     112 Tests + Fixtures (PDF/DOCX/TXT)
├── scripts/
│   ├── fetch-model.mjs        Gewichte + Tokenizer, mit SHA-256-Manifest
│   ├── copy-assets.mjs        ONNX-WASM, PDF.js-Worker, Standardfonts
│   ├── make-fixtures.mjs      Testdateien erzeugen (ohne Fremdwerkzeug)
│   ├── verify-browser.mjs     echter Browserlauf
│   ├── probe-labels.mjs       Prompt-/Schwellwert-Messung
│   ├── probe-sanity.mjs       Modell-Sanity-Check
│   └── mutate.mjs             Mutationsprüfung
├── data/                      generiert: models/, ort/, pdfjs/ (nicht im Repo/Paket)
├── artifacts/                 Screenshots und Bericht des letzten Browserlaufs
├── License  THIRD_PARTY-NOTICES.md
├── SPEC.md  EVIDENCE.md  README.md
```

---

## Skripte

| Kommando | Zweck |
|---|---|
| `npm run dev` | Entwicklungsserver auf Port 5180 |
| `npm run build` | statischer Build nach `dist/` |
| `npm run preview` | Build lokal ausliefern, Port 4173 |
| `npm start` | CLI-Server starten (wie `localprivacy`) |
| `npm run setup` | Assets + Modell herunterladen (einziger Netzwerkzugriff auf fremde Origins) |
| `npm run doctor` | Installation prüfen |
| `npm run setup:local` | dasselbe wie `npm run setup` (Quellbaum-Name) |
| `npm pack` | Tarball bauen (`prepack` baut `dist/`); ~4 MB |
| `npm run assets:copy` | ONNX-WASM, PDF.js-Worker, Standardfonts nach `data/` |
| `npm run model:fetch` | GLiNER-Gewichte nach `data/models/` |
| `npm test` | Unit-Tests |
| `npm run test:coverage` | Tests mit Coverage |
| `npm run mutate` | Mutationsprüfung |
| `npm run verify` | Tests + Build |
| `npm run verify:browser` | Browser-Verifikation (Server muss laufen) |
| `npm run fixtures` | PDF/DOCX-Testdateien neu erzeugen |
| `npm run probe:labels` | Prompt-Sets und Schwellen messen |
| `npm run probe:sanity` | prüfen, ob das Modell überhaupt Entitäten liefert |

---

## Fehlerbehebung

| Symptom | Ursache / Lösung |
|---|---|
| „kein Modell gefunden“ / „Kein lokales Modell“ | `localprivacy setup` (bzw. `npm run model:fetch`). Lauf 1 funktioniert auch ohne Modell. |
| „Import fehlgeschlagen: … worker“ | `localprivacy setup` bzw. `npm run assets:copy` ausführen. PDF.js-Worker und Bibliothek müssen dieselbe Version haben (`data/pdfjs/version.json`). |
| Scan dauert sehr lange | Backend in „Modell & Laufzeit“ auf WASM stellen. WebGPU ist bei diesem Modell langsamer. |
| Modell findet kaum Namen | Schwelle senken (0,2), Modell prüfen mit `npm run probe:sanity`, oder bewusst manuell nachmarkieren. |
| „Kein Text gefunden“ beim PDF | Das PDF ist ein Scan; OCR ist nicht eingebaut. |
| Restore setzt nichts zurück | Mapping existiert nur im aktuellen Tab. Nach Neuladen muss neu gescannt werden. |
| Etiketten werden nicht erkannt | Die KI hat sie verändert. `canonicalizeTags` repariert Format und einige Aliase; der Rest wird als „unbekannt“ gemeldet. |
| Änderungen an `index.html` wirken nicht | KoliBri-Properties müssen über `_`-Präfixe gesetzt werden; `<option>`-Kinder ignoriert `kol-select`. |
| Im Container „kein Modell gefunden“ | Bei `BAKE_MODEL=false` nur `data/models` einhängen und zuvor `model:fetch` ausführen. |
| Im Container 404 auf Worker/WASM, PDF-Import hängt | Ein Volume auf `/app/data` verdeckt die gebackenen Assets `ort/` und `pdfjs/`. Nur `data/models` mounten. |
| Container darf nicht in das Volume schreiben | Podman rootless: `--userns=keep-id` (Dateien bleiben dem eigenen Konto zugeordnet), nicht `:U`. |

---

## Abhängigkeiten und Lizenzen

Dieses Projekt steht unter der **MIT-Lizenz** (siehe [`License`](License)).

| Paket | Version | Lizenz | Rolle |
|---|---|---|---|
| `@public-ui/components` | 5.0.0 | EUPL-1.2 | KoliBri-Komponenten |
| `@public-ui/theme-default` | 5.0.0 | EUPL-1.2 | KoliBri-Theme |
| `gliner` | 0.0.19 | MIT | GLiNER-Inferenz (Browser) |
| `onnxruntime-web` | 1.19.2 | MIT | ONNX-Ausführung |
| `@xenova/transformers` | 2.17.2 | Apache-2.0 | Tokenizer für GLiNER |
| `pdfjs-dist` | 6.5.438 | Apache-2.0 | PDF-Textextraktion |
| `vite` / `vitest` / `jsdom` / `playwright` | — | MIT / Apache-2.0 | nur Entwicklung und Verifikation |

Modelle: `gliner_multi_pii-v1` (Basis `microsoft/mdeberta-v3-base`) — Bedingungen
der Modellkarte beachten. Die Gewichte werden nicht mitgeliefert, sondern mit
`npm run model:fetch` bezogen.

**KoliBri und die EUPL.** Die KoliBri-Pakete werden unverändert eingebunden (kein
Patch, kein Fork) und lediglich über den Loader registriert. Damit entsteht kein
abgeleitetes Werk im Sinne der EUPL — dieses Projekt bleibt MIT, und die EUPL ist
mit MIT kombinierbar. Was bei einer Weitergabe des gebauten `dist/` bleibt, sind
die Pflichten aus der Weitergabe fremden Codes: Urheber- und Lizenzhinweise
unverändert lassen, den Lizenztext beilegen oder darauf verweisen, und den
Quelltext der einbezogenen Komponenten zugänglich halten (hier: Verweis auf das
unveränderte Upstream-Repository).

Alle Hinweise dazu stehen in [`THIRD_PARTY-NOTICES.md`](THIRD_PARTY-NOTICES.md).
Das ist eine technische Zuordnung, keine Rechtsberatung.

## Mitwirken

- Neue Erkennungsregeln gehören in `src/core/rules.js` **mit** Test in
  `tests/rules.test.js` — inklusive eines Negativfalls, sonst ist die Regel nicht
  belegt.
- Prüfsummenverfahren in `checksums.js` mit einem bekannten gültigen und einem
  ungültigen Beispiel testen.
- Änderungen an der Merge-Logik brauchen einen Test, der die Rangfolge *und* die
  Provenienz prüft.
- Nach Änderungen an `src/core` immer `npm run mutate` laufen lassen: überlebt ein
  Mutant, fehlt ein Test.
- Defaults für Prompts, Schwellwert und Backend nur mit Messung ändern
  (`npm run probe:labels`), nicht nach Gefühl.

---

## Offene Punkte

- Linter und statische Typprüfung einrichten (ESLint + JSDoc-Check oder Migration
  auf TypeScript).
- Barrierefreiheits-Audit der Gesamtseite (axe/Lighthouse), nicht nur der
  Einzelkomponenten.
- OCR-Pfad für gescannte PDFs: gemessen (6-MB-Modell, ~1 % Zeichenfehler), aber
  bewusst nicht integriert — OCR macht Erkennungsfehler unsichtbar, siehe
  [`spike/paddle-ocr/RESULT.md`](spike/paddle-ocr/RESULT.md).
- Zweiter Modell-Slot (z. B. ein auf deutsche Rechts- und HR-Texte feinjustiertes
  GLiNER) mit Vergleichsmessung.
- Evaluationskorpus aus echten Dokumenten, um Recall/Precision pro Entitätstyp
  belastbar zu berichten statt an einem Beispiel.
- PWA-Manifest und Service Worker, damit das Werkzeug nach dem ersten Laden
  vollständig offline startet.
- Verpackung als npm-Paket (`@localprivacy/core` + `localprivacy`-CLI): der Kern
  ist plattformneutral und bereits als ESM-Bibliothek baubar (68 KB, in Node
  lauffähig). Details in [`PACKAGING.md`](PACKAGING.md).

---

## Danksagung / Note of Thanks

Dieses Werkzeug wäre nicht entstanden, ohne einen Artikel, der eine unbequeme
Frage stellt: **Warum schickt man vertrauliche Daten an ein Modell, damit es sie
entfernt — also an genau die Instanz, der man nicht traut?**

**Andrea Belvedere**, *I Built a Privacy Tool for AI Without Using AI* (Medium,
Dezember 2026) — <https://andreabelvedere.medium.com/i-built-a-privacy-tool-for-ai-without-using-ai-56d40d8d9823>

Der Artikel beschreibt mit **NodeAI Privacy Shield**
(<https://www.nodeai.it/privacy-shield/>) ein Werkzeug, das ohne jede
Modellinferenz auskommt: deterministische Mustererkennung, Pseudonymisierung mit
Etiketten, das Mapping bleibt im Browserspeicher, der Rückweg stellt die Antwort
wieder her. Der Kerngedanke — „manchmal reichen ein paar hundert Zeilen
deterministischer Code" — ist die Grundlage von Lauf 1 und des Restore-Pfads hier.

Übernommen habe ich die Architektur der reversiblen Pseudonymisierung, die
Etiketten-Konvention `[TYP_NN]`, die Idee der Rest-Redundanzprüfung und den
Review-Schritt vor dem Kopieren. Ergänzt habe ich das, was mir für deutsche
Dokumente fehlte: Prüfsummenverfahren (IBAN mod-97, USt-IdNr. nach ISO 7064),
einen zweiten, unabhängigen Detektor (GLiNER als ONNX), satzweise Inferenz, den
Merge mit Provenienz statt einer einzelnen Regelliste, PDF/DOCX-Import und die
Verpackung als CLI bzw. Container.

Danke für das Teilen des Ansatzes — und für die Ehrlichkeit, die Grenzen
deterministischer Erkennung im selben Text zu benennen.

Ebenso Dank an die Projekte, auf denen die Laufzeit steht: **KoliBri** (Public UI /
ITZBund) für die barrierefreie Oberfläche, **ONNX Runtime** und
**GLiNER** für die lokale Erkennung, **PDF.js** für die Textextraktion.
Lizenzhinweise: [`THIRD_PARTY-NOTICES.md`](THIRD_PARTY-NOTICES.md).
