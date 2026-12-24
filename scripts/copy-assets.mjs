#!/usr/bin/env node
/**
 * Kopiert Laufzeit-Assets nach data/, damit der Browser sie von der eigenen
 * Origin lädt (kein CDN, keine fremde Verbindung zur Laufzeit):
 *
 *   data/ort/      ONNX-Runtime-WASM
 *   data/pdfjs/    PDF.js-Worker + Standardfonts
 *
 * Nach einem Versions-Update von `onnxruntime-web` oder `pdfjs-dist` erneut
 * ausführen — Worker und Bibliothek müssen dieselbe Version haben.
 */
import { copyFile, mkdir, readdir, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const cwd = process.cwd();
const DATA = path.resolve(process.env.LOCALPRIVACY_DATA || 'data');
const copied = [];

const has = async (p) => {
  try {
    await (await import('node:fs/promises')).stat(p);
    return true;
  } catch {
    return false;
  }
};

// Idempotent und container-tauglich: In einem Image ohne node_modules (die
// Laufzeit-Stufe hat keine Abhängigkeiten) sind die Assets bereits vorhanden.
// Dann ist hier nichts zu tun, statt mit ENOENT abzubrechen.
const ortDstProbe = path.join(DATA, 'ort');
const pdfDstProbe = path.join(DATA, 'pdfjs');
const pkgsPresent = await has(path.join(cwd, 'node_modules', 'onnxruntime-web', 'dist'));
if (await has(ortDstProbe) && await has(pdfDstProbe)) {
  console.log('Laufzeit-Assets sind bereits in data/ vorhanden — übersprungen.');
  console.log('Zum Neuerzeugen data/ort und data/pdfjs entfernen und erneut ausführen.');
  process.exit(0);
}
if (!pkgsPresent) {
  console.error(
    'node_modules/onnxruntime-web fehlt — Assets lassen sich hier nicht erzeugen.\n' +
      'Im Container ist das normal: dort sind sie bereits gebacken.\n' +
      'Nur die Modellgewichte nachladen: localprivacy model:fetch',
  );
  process.exit(1);
}

/* ---------------------------------------------------------------- ONNX Runtime */

const ortSrc = path.join(cwd, 'node_modules', 'onnxruntime-web', 'dist');
const ortDst = path.join(DATA, 'ort');
await mkdir(ortDst, { recursive: true });
const ortFiles = (await readdir(ortSrc)).filter((f) => /^ort-wasm.*\.(wasm|mjs)$/.test(f));
for (const f of ortFiles) {
  await copyFile(path.join(ortSrc, f), path.join(ortDst, f));
  copied.push(`ort/${f}`);
}

/* --------------------------------------------------------------------- PDF.js */

const pdfPkg = JSON.parse(readFileSync(path.join(cwd, 'node_modules/pdfjs-dist/package.json'), 'utf8'));
const pdfSrc = path.join(cwd, 'node_modules', 'pdfjs-dist');
const pdfDst = path.join(DATA, 'pdfjs');
await mkdir(path.join(pdfDst, 'standard_fonts'), { recursive: true });

await copyFile(
  path.join(pdfSrc, 'build', 'pdf.worker.min.mjs'),
  path.join(pdfDst, 'pdf.worker.min.mjs'),
);
copied.push('pdfjs/pdf.worker.min.mjs');

const fonts = await readdir(path.join(pdfSrc, 'standard_fonts'));
for (const f of fonts) {
  await copyFile(
    path.join(pdfSrc, 'standard_fonts', f),
    path.join(pdfDst, 'standard_fonts', f),
  );
}
copied.push(`pdfjs/standard_fonts/ (${fonts.length} Dateien)`);

await writeFile(
  path.join(pdfDst, 'version.json'),
  JSON.stringify({ pdfjs: pdfPkg.version, copiedAt: new Date().toISOString() }, null, 2),
);

console.log(`assets: ${copied.length} Einträge`);
for (const c of copied) console.log('  ' + c);
console.log(`pdfjs ${pdfPkg.version}`);
