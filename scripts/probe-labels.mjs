#!/usr/bin/env node
/**
 * Messwerkzeug: welches Prompt-Set und welche Schwelle liefert bei GLiNER
 * brauchbare Treffer? Läuft im echten Browser gegen das lokale Modell.
 *
 * Ergebnis ist eine Tabelle Recall-Kandidaten pro Label-Set — Grundlage für die
 * Entscheidung, welche Prompts das Tool verwendet.
 *
 *   node scripts/probe-labels.mjs
 */
import { chromium } from 'playwright';

const BASE = process.argv.includes('--url')
  ? process.argv[process.argv.indexOf('--url') + 1]
  : 'http://localhost:4173';

const TEXT = `Betreff: Kündigung Mietvertrag – Az. 12 C 345/26

Sehr geehrte Frau Dr. Anna Schmidt,

hiermit kündigen wir das Mietverhältnis für die Wohnung in der Musterstraße 12, 10115 Berlin,
zum 31.03.2027. Die Mietsicherheit beträgt 2.500,00 € und wird auf das Konto
DE89 3704 0044 0532 0130 00 zurückgezahlt.

Rückfragen bitte an Herrn Müller unter +49 30 1234567 oder mario.rossi@example.org.
Unsere Kundennummer lautet K-88231, die USt-IdNr. des Vermieters ist DE136695976.

Mit freundlichen Grüßen
Mario Rossi
Rossi Immobiliare S.r.l.`;

const SETS = {
  'fokus (Tool-Default)': ['person', 'company', 'full address', 'city', 'case number'],
  'breit (11 Labels)': [
    'person', 'company', 'full address', 'city', 'customer number',
    'case number', 'date', 'monetary amount', 'email', 'phone number', 'iban',
  ],
  'modell-nativ (englisch)': [
    'person', 'company', 'full address', 'city', 'postal code',
    'registration number', 'date', 'email', 'phone number', 'iban',
    'tax identification number',
  ],
  'kurz': ['person', 'company', 'address', 'email', 'phone number'],
  'deutsch': ['Person', 'Firma', 'Adresse', 'Ort', 'Datum', 'Betrag', 'E-Mail', 'Telefon'],
  'A person+company': ['person', 'company'],
  'B +org/location': ['person', 'company', 'organization', 'location'],
  'C kurz (Rolle)': ['person', 'company', 'address', 'email', 'phone number'],
  'D PII-nah': ['person', 'organization', 'full address', 'city', 'email', 'phone number'],
};

const browser = await chromium.launch({
  headless: true,
  args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan'],
});
const page = await browser.newPage();
await page.goto(BASE, { waitUntil: 'domcontentloaded' });
// init() setzt die Modellliste asynchron — erst danach darf die Auswahl gesetzt werden.
await page.waitForFunction(() => window.__localprivacy != null, null, { timeout: 60_000 });

// Modell über die UI laden (gleicher Pfad wie im Betrieb).
await page.evaluate(({ prov, model }) => {
  document.getElementById('modelbox').open = true;
  if (prov) document.getElementById('provider').value = prov;
  if (model) document.getElementById('model').value = model;
}, { prov: process.env.PROVIDER || '', model: process.env.MODEL || '' });
await page.click('#loadmodel');
await page.waitForFunction(
  () => window.__localprivacy?.state?.detector != null,
  null,
  { timeout: 300_000 },
);
const provider = await page.evaluate(() => window.__localprivacy.state.detector.provider);
const loaded = await page.evaluate(() => window.__localprivacy.state.detector.info);
console.log(`Provider: ${provider} · Modell: ${loaded.modelId} · Datei: ${loaded.onnxFile}\n`);

for (const threshold of (process.env.THRESHOLDS || '0.5,0.35,0.2').split(',').map(Number)) {
  console.log(`### Schwelle ${threshold}`);
  for (const [name, labels] of Object.entries(SETS)) {
    const out = await page.evaluate(
      async ({ text, labels, threshold }) => {
        const det = window.__localprivacy.state.detector;
        const t0 = performance.now();
        const hits = await det.detect(text, labels, { threshold });
        return {
          ms: Math.round(performance.now() - t0),
          hits: hits.map((h) => `${h.type}:${h.value}(${h.score.toFixed(2)})`),
        };
      },
      { text: TEXT, labels, threshold },
    );
    const warm = await page.evaluate(
      async ({ text, labels, threshold }) => {
        const t0 = performance.now();
        await window.__localprivacy.state.detector.detect(text, labels, { threshold });
        return Math.round(performance.now() - t0);
      },
      { text: TEXT, labels, threshold },
    );
    console.log(`  ${name.padEnd(38)} ${String(out.hits.length).padStart(2)} Treffer ${out.ms} ms (warm ${warm} ms)`);
    console.log(`     ${out.hits.join(' | ')}`);
  }
  console.log();
}

await browser.close();
