#!/usr/bin/env node
/**
 * Echte Ausführung im Browser (Playwright + Chromium).
 *
 * Prüft, was Unit-Tests nicht prüfen können: Dokumentimport (PDF/DOCX), die drei
 * Läufe, Merge, Pseudonymisierung, manuelles Nachmarkieren, Restore — und dass
 * während des Scans keine fremde Origin kontaktiert wird.
 *
 *   node scripts/verify-browser.mjs [--url=http://localhost:4173] [--headful]
 */
import { chromium } from 'playwright';
import { resolve } from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')),
);
const BASE = args.url || 'http://localhost:4173';
const TIMEOUT = Number(args.timeout || 240_000);
const DOCX = resolve('tests/fixtures/kuendigung.docx');
const PDF = resolve('tests/fixtures/kuendigung.pdf');
const TXT = resolve('tests/fixtures/zahlendreher.txt');

const browser = await chromium.launch({
  headless: !('headful' in args),
  args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan'],
});
const page = await browser.newPage();

const consoleErrors = [];
const pageErrors = [];
const foreign = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text());
});
page.on('pageerror', (e) => pageErrors.push(String(e)));
page.on('request', (r) => {
  const u = new URL(r.url());
  if (u.protocol === 'data:' || u.protocol === 'blob:') return;
  if (u.host !== new URL(BASE).host) foreign.push(r.url());
});

const report = { url: BASE, steps: [] };
const step = (name, data = {}) => {
  report.steps.push({ name, ...data });
  console.log(`• ${name}${data.detail ? ' — ' + data.detail : ''}`);
};
const value = (id) => page.evaluate((i) => document.getElementById(i)?._value ?? '', id);
const textOfSource = () => value('source');

try {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__localprivacy != null, null, { timeout: 60_000 });
  step('page:loaded', { detail: await page.title() });

  const controls = await page.evaluate(() => ({
    manualType: document.getElementById('manualtype')._value,
    provider: document.getElementById('provider')._value,
    threshold: document.getElementById('threshold')._value,
    manualOptions: document.getElementById('manualtype').shadowRoot?.querySelectorAll('option').length ?? 0,
    models: window.__localprivacy.state.models.length,
    modelStatus: document.getElementById('modelstatus').textContent.trim(),
  }));
  step('controls:ready', { detail: JSON.stringify(controls) });

  const webgpu = await page.evaluate(async () => {
    if (!navigator.gpu) return 'kein navigator.gpu';
    const a = await navigator.gpu.requestAdapter().catch(() => null);
    return a ? 'Adapter vorhanden' : 'kein Adapter';
  });
  step('webgpu:probe', { detail: webgpu });

  /* ---------------------------------------------------------- DOCX-Import */

  await page.setInputFiles('#file input[type=file]', DOCX);
  await page.waitForFunction(
    () => (document.getElementById('source')._value || '').includes('Mario Rossi'),
    null,
    { timeout: 30_000 },
  );
  const docxText = await textOfSource();
  step('import:docx', {
    detail: `${docxText.length} Zeichen, ${docxText.split('\n').length} Zeilen`,
    joinedRuns: docxText.includes('12 C 345/26') && docxText.includes('Anna Schmidt,'),
  });
  const fileStatus = await page.textContent('#filestatus');
  step('import:docx-status', { detail: fileStatus.trim() });

  /* --------------------------------------------------------------- Scannen */

  await page.click('#scan button');
  await page.waitForFunction(() => !document.getElementById('step2').hidden, null, {
    timeout: TIMEOUT,
  });
  await page.waitForFunction(
    () => /Bereiche|Hinweis/.test(document.getElementById('scanstatus').textContent),
    null,
    { timeout: TIMEOUT },
  );

  const scanStatus = await page.textContent('#scanstatus');
  const stats = await page.evaluate(() =>
    [...document.querySelectorAll('#stats .stat')].map((n) => n.textContent.trim()),
  );
  const rows = await page.evaluate(() =>
    [...document.querySelectorAll('#merged tbody tr')].map((tr) => ({
      type: tr.children[1]?.textContent?.trim(),
      value: tr.children[2]?.textContent?.trim(),
      source: tr.children[3]?.textContent?.trim() ?? '',
      score: tr.children[4]?.textContent?.trim(),
    })),
  );
  step('scan:done', { detail: scanStatus.trim(), stats, rows: rows.length });
  await page.screenshot({ path: 'artifacts/browser-result.png', fullPage: true });

  await page.waitForFunction(
    () => (document.getElementById('pseudo')._value || '').includes('['),
    null,
    { timeout: 30_000 },
  );
  const pseudo = await value('pseudo');
  step('pseudonymize:done', {
    detail: `${pseudo.length} Zeichen, ${(pseudo.match(/\[[A-ZÄÖÜ]+_\d+\]/g) || []).length} Etiketten`,
    residual: (await page.textContent('#residual')).trim(),
  });

  /* ------------------------------------------------- Manuelle Nachmarkierung */

  const manual = await page.evaluate(() => {
    const src = document.getElementById('source');
    const inner = src.shadowRoot.querySelector('textarea');
    const needle = 'Mario Rossi';
    const at = src._value.indexOf(needle);
    inner.focus();
    inner.setSelectionRange(at, at + needle.length);
    document.getElementById('manualtype')._value = 'PERSON';
    document.getElementById('manualAdd').shadowRoot.querySelector('button').click();
    return {
      at,
      stillVisible: document.getElementById('pseudo')._value.includes(needle),
      tags: (document.getElementById('pseudo')._value.match(/\[[A-ZÄÖÜ]+_\d+\]/g) || []).length,
    };
  });
  await page.waitForTimeout(150);
  step('manual:mark', {
    detail: `„Mario Rossi“ markiert · im Text noch sichtbar: ${manual.stillVisible}`,
  });

  /* --------------------------------------------------------------- Restore */

  await page.evaluate(() => {
    const tags = [...window.__localprivacy.state.mapping.keys()].slice(0, 3);
    document.getElementById('reply')._value =
      `Bestätigt. Geprüft wurden ${tags.join(', ')}. Die Angaben sind vollständig.\n\n` +
      document.getElementById('pseudo')._value;
    document.getElementById('restoreBtn').shadowRoot.querySelector('button').click();
  });
  await page.waitForFunction(() => !document.getElementById('final').hidden, null, {
    timeout: 30_000,
  });
  const restored = await value('final');
  const restoreStats = (await page.textContent('#restorestats')).trim();
  const leakedTags = (restored.match(/\[[A-ZÄÖÜ]+_\d+\]/g) || []).length;
  step('restore:done', { detail: `${restoreStats} · verbleibende Etiketten: ${leakedTags}` });

  /* ------------------------------------------------------------- PDF-Import */

  await page.setInputFiles('#file input[type=file]', PDF);
  // Marker, den nur der PDF-Text hat (PDF ist ASCII-transliteriert).
  await page.waitForFunction(
    () => (document.getElementById('source')._value || '').includes('Rueckfragen'),
    null,
    { timeout: 60_000 },
  );
  const pdfText = await textOfSource();
  const invalidated = await page.evaluate(() => document.getElementById('step2').hidden);
  step('import:pdf', {
    detail:
      `${pdfText.length} Zeichen, IBAN ${pdfText.includes('DE89 3704 0044 0532 0130 00') ? 'ja' : 'nein'}` +
      `, anderer Text als DOCX: ${pdfText !== docxText}, alte Treffer verworfen: ${invalidated}`,
    snippet: pdfText.split('\n').slice(0, 3).join(' | '),
  });
  step('import:pdf-status', { detail: (await page.textContent('#filestatus')).trim() });

  /* ------------------------------------------- Verdachtsprüfung (Zahlendreher) */

  await page.setInputFiles('#file input[type=file]', TXT);
  await page.waitForFunction(
    () => (document.getElementById('source')._value || '').includes('0532 0130 01'),
    null,
    { timeout: 30_000 },
  );
  await page.click('#scan button');
  await page.waitForFunction(
    () => !document.getElementById('step2').hidden &&
      /Bereiche|Hinweis/.test(document.getElementById('scanstatus').textContent),
    null,
    { timeout: TIMEOUT },
  );

  const suspectState = await page.evaluate(() => {
    const list = document.getElementById('suspects-list');
    return {
      visible: !document.getElementById('suspects').hidden,
      items: [...list.querySelectorAll('li')].map((li) => ({
        value: li.querySelector('.val')?.textContent,
        why: li.querySelector('.why')?.textContent,
        action: li.querySelector('button')?.textContent,
      })),
      residual: document.getElementById('residual').textContent,
    };
  });
  step('suspects:listed', {
    detail: `${suspectState.items.length} Verdachtsstellen`,
    items: suspectState.items.map((i) => `${i.value} (${i.why})`),
  });

  // Erste Verdachtsstelle übernehmen
  const adopted = await page.evaluate(() => {
    document.querySelector('#suspects-list li button').click();
    const before = window.__localprivacy.state.suspects.length;
    return {
      remaining: before,
      pseudo: document.getElementById('pseudo')._value,
      residual: document.getElementById('residual').textContent,
    };
  });
  await page.waitForTimeout(150);
  step('suspects:adopted', {
    detail: `verbleibend: ${adopted.remaining} · im Text noch sichtbar: ${adopted.pseudo.includes('0532 0130 01')}`,
    residual: adopted.residual,
  });

  report.summary = {
    webgpu,
    provider: await page.evaluate(
      () => window.__localprivacy.state.detector?.provider || 'kein Modell',
    ),
    modelsFound: controls.models,
    docxRunsJoined: docxText.includes('12 C 345/26'),
    pdfTextExtracted: pdfText.includes('DE89 3704 0044 0532 0130 00'),
    importInvalidatesHits: invalidated,
    pdfDiffersFromDocx: pdfText !== docxText,
    pdfChars: pdfText.length,
    merged: rows.length,
    tags: (pseudo.match(/\[[A-ZÄÖÜ]+_\d+\]/g) || []).length,
    manualNameRemoved: !manual.stillVisible,
    restoredLooksOriginal: restored.includes('Mario Rossi') && restored.includes('2.500,00 €'),
    leakedTags,
    suspectsFound: suspectState.items.length,
    suspectTypes: suspectState.items.map((i) => i.why),
    suspectAdoptedRemoved: !adopted.pseudo.includes('0532 0130 01'),
    residualWarnsOnSuspects: /verdächtige Stellen/.test(adopted.residual),
  };
  report.pseudo = pseudo;
  report.restoredHead = restored.slice(0, 400);
  report.rows = rows;
  report.consoleErrors = consoleErrors;
  report.pageErrors = pageErrors;
  report.foreignRequests = foreign;

  await page.screenshot({ path: 'artifacts/browser.png', fullPage: true });
  step('screenshot', { detail: 'artifacts/browser.png' });

  report.ok =
    rows.length > 0 &&
    !pageErrors.length &&
    foreign.length === 0 &&
    restored.includes('Mario Rossi') &&
    !manual.stillVisible &&
    controls.models > 0 &&
    suspectState.items.length === 3 &&
    report.summary.suspectAdoptedRemoved &&
    report.summary.pdfTextExtracted &&
    report.summary.pdfDiffersFromDocx &&
    report.summary.importInvalidatesHits &&
    report.summary.docxRunsJoined;
} catch (err) {
  report.error = String(err);
  report.consoleErrors = consoleErrors;
  report.pageErrors = pageErrors;
  report.foreignRequests = foreign;
  try {
    await page.screenshot({ path: 'artifacts/browser-error.png', fullPage: true });
  } catch {
    /* egal */
  }
} finally {
  await browser.close();
}

console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);
