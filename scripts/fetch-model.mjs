#!/usr/bin/env node
/**
 * Lädt GLiNER-Gewichte und Tokenizer von Hugging Face nach data/models/<id>/.
 *
 * Dieser Download ist der EINZIGE Netzwerkzugriff des Projekts auf eine fremde
 * Origin — und er passiert hier, explizit, von Hand, nicht zur Laufzeit im
 * Browser. Das Skript schreibt eine .manifest.json mit Größen und SHA-256,
 * damit die ausgelieferten Dateien prüfbar sind.
 *
 *   node scripts/fetch-model.mjs                              (Default-Modell)
 *   node scripts/fetch-model.mjs --model=gliner_small-v2.1
 *   node scripts/fetch-model.mjs --model=gliner_multi_pii-v1 --file=model_int8.onnx
 */
import { createHash } from 'node:crypto';
import { mkdir, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? true];
  }),
);

const MODEL = args.model || 'gliner_multi_pii-v1';
const ONNX = args.file || 'model_int8.onnx';
const AUTHORS = ['onnx-community'];
const DATA = path.resolve(process.env.LOCALPRIVACY_DATA || 'data');
const OUT = path.join(DATA, 'models', MODEL);

const SIDECAR = [
  'tokenizer.json',
  'tokenizer_config.json',
  'special_tokens_map.json',
  'added_tokens.json',
  'config.json',
  'gliner_config.json',
];

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

async function download(file) {
  const errors = [];
  for (const author of AUTHORS) {
    const url = `https://huggingface.co/${author}/${MODEL}/resolve/main/${file.startsWith('model') ? 'onnx/' + file : file}`;
    process.stdout.write(`  ${file} … `);
    const res = await fetch(url, { redirect: 'follow' });
    if (!res.ok) {
      errors.push(`${url} -> HTTP ${res.status}`);
      process.stdout.write('nicht gefunden\n');
      continue;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    await writeFile(path.join(OUT, file), buf);
    console.log(`${(buf.length / 1e6).toFixed(1)} MB`);
    return { file, bytes: buf.length, sha256: sha256(buf) };
  }
  if (file.startsWith('model')) throw new Error(`Modell nicht gefunden:\n${errors.join('\n')}`);
  console.log('übersprungen (optional)');
  return null;
}

await mkdir(OUT, { recursive: true });
console.log(`Modell: ${MODEL}`);
console.log(`Ziel:   ${path.relative(process.cwd(), OUT)}  (Datenverzeichnis, nicht im Paket)`);

const manifest = { model: MODEL, fetchedAt: new Date().toISOString(), files: [] };
const onnx = await download(ONNX);
manifest.onnx = ONNX;
manifest.files.push(onnx);
for (const f of SIDECAR) {
  const entry = await download(f);
  if (entry) manifest.files.push(entry);
}

const glinerConfig = JSON.parse(
  await import('node:fs/promises').then((fs) => fs.readFile(path.join(OUT, 'gliner_config.json'), 'utf8')).catch(() => '{}'),
);
manifest.maxWidth = glinerConfig.max_width ?? 12;
manifest.totalBytes = manifest.files.reduce((n, f) => n + f.bytes, 0);

await writeFile(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));

// Index für die UI: welche Modelle liegen lokal?
const indexPath = path.join(DATA, 'models', 'index.json');
let index = { models: [] };
try {
  index = JSON.parse(await import('node:fs/promises').then((fs) => fs.readFile(indexPath, 'utf8')));
} catch {
  /* erster Lauf */
}
const summary = {
  id: MODEL,
  onnx: ONNX,
  maxWidth: manifest.maxWidth,
  totalBytes: manifest.totalBytes,
  fetchedAt: manifest.fetchedAt,
};
index.models = [...(index.models || []).filter((m) => m.id !== MODEL), summary];
await writeFile(indexPath, JSON.stringify(index, null, 2));

const total = manifest.totalBytes / 1e6;
console.log(`\nFertig: ${total.toFixed(1)} MB in ${path.relative(process.cwd(), OUT)}/`);
console.log(`max_width: ${manifest.maxWidth}`);
for (const f of manifest.files) console.log(`  ${f.sha256.slice(0, 16)}…  ${f.bytes.toString().padStart(9)}  ${f.file}`);
void stat;
