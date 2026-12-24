# Drittanbieter-Hinweise

Dieses Projekt steht unter der MIT-Lizenz (siehe [`License`](License), Copyright (c) 2026 Frank Reis). Es bindet
fremde Komponenten ein, die unter eigenen Lizenzen stehen. Diese Datei bündelt die
Hinweise, die bei einer Weitergabe mitgeliefert werden müssen.

**Keine Rechtsberatung.** Die Zuordnung unten gibt den Stand der installierten
Pakete wieder (`npm ls --all`, `package.json` der Pakete). Vor einer
Veröffentlichung ist sie zu prüfen.

## Laufzeit-Abhängigkeiten (im ausgelieferten Bundle enthalten)

| Paket | Version | Lizenz | Quelle |
|---|---|---|---|
| `@public-ui/components` | 5.0.0 | EUPL-1.2 | <https://github.com/public-ui/kolibri> · <https://www.npmjs.com/package/@public-ui/components> |
| `@public-ui/theme-default` | 5.0.0 | EUPL-1.2 | <https://github.com/public-ui/kolibri> · <https://www.npmjs.com/package/@public-ui/theme-default> |
| `gliner` | 0.0.19 | MIT | <https://github.com/Ingvarstep/GLiNER.js> |
| `onnxruntime-web` | 1.19.2 | MIT | <https://github.com/microsoft/onnxruntime> |
| `@xenova/transformers` | 2.17.2 | Apache-2.0 | <https://github.com/huggingface/transformers.js> |
| `pdfjs-dist` | 6.5.438 | Apache-2.0 | <https://github.com/mozilla/pdf.js> |

## Nur für Entwicklung und Verifikation

`vite` (MIT), `vitest` (MIT), `@vitest/coverage-v8` (MIT), `jsdom` (MIT),
`playwright` (Apache-2.0). Diese Pakete werden nicht mit ausgeliefert, wenn nur
`dist/` weitergegeben wird.

## Modelle und Gewichte

| Artefakt | Herkunft | Lizenz |
|---|---|---|
| `gliner_multi_pii-v1` (ONNX, int8) | <https://huggingface.co/onnx-community/gliner_multi_pii-v1>, Basis `microsoft/mdeberta-v3-base` | siehe Modellkarte; Basis unter MIT |
| Tokenizer-Dateien | wie oben | wie oben |

Die Gewichte werden **nicht** mit diesem Repository verteilt, sondern mit
`npm run model:fetch` bezogen. Wer sie weitergibt, muss die Bedingungen der
Modellkarte einhalten.

## KoliBri (EUPL-1.2) — warum das dieses Projekt nicht zu einem EUPL-Projekt macht

Die KoliBri-Pakete werden unverändert eingebunden und über den Loader
registriert; es gibt keine Patches, Forks oder Änderungen an ihrem Quelltext. Damit
entsteht kein abgeleitetes Werk im Sinne der EUPL, und die MIT-Lizenz dieses
Projekts bleibt unberührt. Die EUPL ist mit permissiven Lizenzen wie MIT
kombinierbar.

Was bei einer Weitergabe des gebauten `dist/` bleibt, sind die Pflichten aus der
Weitergabe fremden Codes:

1. **Urheber- und Lizenzhinweise nicht entfernen.** Die Hinweise in den
   KoliBri-Dateien bleiben unverändert; dieses Dokument ergänzt sie.
2. **Lizenztext beilegen oder darauf verweisen.** EUPL-1.2:
   <https://eupl.eu/1.2/en> (deutsch: <https://eupl.eu/1.2/de>).
3. **Quelltext der einbezogenen Komponenten zugänglich halten** — hier erfüllt
   durch den Verweis auf das unveränderte Upstream-Repository und das
   npm-Paket (siehe Tabelle oben).

Wer die KoliBri-Komponenten selbst ändert, verändert diese Einschätzung: dann
entsteht ein abgeleitetes Werk mit EUPL-Pflichten für genau diese Änderungen.

## Wenn dieses Projekt als Paket weitergegeben wird

- `License` und `THIRD_PARTY-NOTICES.md` gehören in das Paket (`files`-Feld).
- `data/` gehört **nicht** in das Paket (fremde Binärdateien, mehrere hundert MB);
  es wird beim Nutzer über `localprivacy setup` bezogen.
- `dist/` ist im Paket enthalten (vorgebaut, ~16 MB), damit `npx` ohne Build
  funktioniert.
- Ein reines Kern-Paket (nur `src/core`, ohne UI) enthält keine EUPL-Komponenten.
