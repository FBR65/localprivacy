#!/usr/bin/env node
/**
 * Sanity-Check der Modellgewichte: erkennt das Modell überhaupt Entitäten,
 * wenn man es mit dem Text füttert, für den es trainiert wurde?
 *
 * Trennt "Modell ist kaputt/quantisierungsdefekt" von "Modell ist auf Deutsch
 * nur schwach".
 *
 *   node scripts/probe-sanity.mjs [--model=gliner_multi-v2.1]
 */
import { chromium } from 'playwright';

const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split('=')[1] : fallback;
};
const BASE = arg('url', 'http://localhost:4173');
const MODEL = arg('model', 'gliner_multi_pii-v1');

const CASES = [
  {
    name: 'EN · Standardbeispiel',
    text: 'My name is Sarah and I live in London. I work at Acme Corporation.',
    labels: ['person', 'location', 'organization'],
  },
  {
    name: 'DE · Name im Satz',
    text: 'Der Zeuge Mario Rossi hat den Vorfall in Verona beobachtet.',
    labels: ['person', 'location'],
  },
  {
    name: 'DE · nur Name',
    text: 'Mario Rossi',
    labels: ['person'],
  },
  {
    name: 'EN · nur Name',
    text: 'Sarah Connor',
    labels: ['person'],
  },
];

const browser = await chromium.launch({
  headless: true,
  args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan'],
});
const page = await browser.newPage();
await page.goto(BASE, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__localprivacy != null, null, { timeout: 60_000 });
await page.evaluate(({ model }) => {
  document.getElementById('modelbox').open = true;
  document.getElementById('provider').value = 'wasm';
  document.getElementById('model').value = model;
}, { model: MODEL });
await page.click('#loadmodel');
await page.waitForFunction(() => window.__localprivacy.state.detector != null, null, {
  timeout: 300_000,
});
const info = await page.evaluate(() => window.__localprivacy.state.detector.info);
console.log(`Modell: ${info.modelId} · ${info.onnxFile} · ${info.provider}\n`);

for (const c of CASES) {
  const hits = await page.evaluate(
    async ({ text, labels }) => {
      const det = window.__localprivacy.state.detector;
      const out = await det.detect(text, labels, { threshold: 0.05 });
      return out.map((h) => `${h.type}:${h.value}(${h.score.toFixed(2)})`);
    },
    { text: c.text, labels: c.labels },
  );
  console.log(`${c.name}`);
  console.log(`  ${hits.length ? hits.join(' | ') : '— nichts —'}`);
}

await browser.close();
