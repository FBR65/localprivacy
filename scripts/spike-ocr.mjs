#!/usr/bin/env node
/**
 * Treiber für den PaddleOCR-Spike: startet den Spike-Server nicht selbst,
 * sondern erwartet ihn unter --url (Standard http://localhost:5199).
 *
 * Misst pro Modell und Seitenvariante:
 *   - Dauer der Erkennung, Konfidenz, Zeilenzahl
 *   - Zeichenfehlerrate gegen die Textebene des PDFs (Levenshtein)
 *   - ob der deterministische Lauf (src/core/rules.js) die Daten noch findet
 *
 * Schreibt spike/paddle-ocr/result.json und gibt eine Tabelle aus.
 *
 *   cd spike/paddle-ocr && npm install && npm run dev &
 *   node scripts/spike-ocr.mjs
 */
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { scanDeterministic } from '../src/core/rules.js';

const arg = (n, d) => {
  const hit = process.argv.find((a) => a.startsWith(`--${n}=`));
  return hit ? hit.split('=').slice(1).join('=') : d;
};
const URL_ = arg('url', 'http://localhost:5199');
const OUT_DIR = 'spike/paddle-ocr';

/* --------------------------------------------------------------- Textmetriken */

const norm = (s) =>
  s
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .replace(/[|]/g, 'I') // typische OCR-Verwechslung, nur für die Zeichenmessung
    .trim()
    .toLowerCase();

function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  let cur = new Array(n + 1);
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    [prev, cur] = [cur, prev];
  }
  return prev[n];
}

const cer = (ref, hyp) => levenshtein(norm(ref), norm(hyp)) / Math.max(1, norm(ref).length);

/* ------------------------------------------------------------------------ Lauf */

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
page.on('console', (m) => {
  if (m.text().startsWith('[spike]')) console.log('  ' + m.text().replace('[spike] ', ''));
});
page.on('pageerror', (e) => console.error('[pageerror]', String(e).slice(0, 300)));

await page.goto(URL_, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => typeof window.__runSpike === 'function', null, { timeout: 60_000 });

const reference = await page.evaluate(() => window.__referenceText());
console.log(`Referenztext: ${reference.length} Zeichen\n`);

const t0 = Date.now();
const runs = await page.evaluate(() => window.__runSpike());
const wallMs = Date.now() - t0;
await browser.close();

/* ------------------------------------------------------------------ Auswertung */

// Referenz: was der deterministische Lauf im echten PDF-Text findet.
const refHits = scanDeterministic(reference);
const key = (h) => `${h.type}:${h.value}`;

const rows = runs.map((r) => {
  const hits = scanDeterministic(r.text);
  const found = new Set(hits.map(key));
  const missing = refHits.filter((h) => !found.has(key(h))).map(key);
  const refKeys = new Set(refHits.map(key));
  const extra = hits.filter((h) => !refKeys.has(key(h))).map(key);
  return {
    model: r.model,
    variant: r.variant,
    ms: r.ms,
    initMs: r.initMs,
    chars: r.characters,
    lines: r.lines,
    confidence: r.avgConfidence,
    lowConfidenceLines: r.lowConfidenceLines,
    cer: Number(cer(reference, r.text).toFixed(4)),
    hits: hits.length,
    refHits: refHits.length,
    recall: refHits.length ? (refHits.length - missing.length) / refHits.length : 1,
    missing,
    extra,
    text: r.text,
  };
});

const pct = (v) => `${(v * 100).toFixed(0)} %`;
console.log('| Modell | Variante | ms | CER | Treffer | Recall | fehlend |');
console.log('|---|---|---:|---:|---:|---:|---|');
for (const r of rows) {
  console.log(
    `| ${r.model} | ${r.variant} | ${r.ms} | ${(r.cer * 100).toFixed(1)} % | ` +
      `${r.hits}/${r.refHits} | ${pct(r.recall)} | ${r.missing.join(', ') || '—'} |`,
  );
}
console.log(`\nReferenz-Treffer (aus der PDF-Textebene): ${refHits.map(key).join(' · ')}`);
console.log(`Gesamtdauer inkl. Modell-Init: ${(wallMs / 1000).toFixed(1)} s`);

await mkdir(OUT_DIR, { recursive: true });
await writeFile(
  `${OUT_DIR}/result.json`,
  JSON.stringify({ reference, refHits: refHits.map(key), rows, wallMs }, null, 2),
);
console.log(`\nDetails: ${OUT_DIR}/result.json`);
