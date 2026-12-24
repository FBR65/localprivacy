/**
 * Wo liegen die großen, nicht mitgelieferten Artefakte?
 *
 * `data/` ist bewusst nicht Teil des Quellbaums und nicht Teil des npm-Pakets:
 * Modellgewichte (~365 MB), ONNX-Runtime-WASM (~35 MB) und PDF.js-Worker werden
 * beim Nutzer mit `localprivacy setup` bezogen. Der Browser sieht sie trotzdem
 * unter denselben Pfaden wie im Entwicklungsbetrieb:
 *
 *   /models/*  ->  <data>/models/*
 *   /ort/*     ->  <data>/ort/*
 *   /pdfjs/*   ->  <data>/pdfjs/*
 *
 * Auflösung: `LOCALPRIVACY_DATA` (falls gesetzt), sonst `<cwd>/data`.
 */
import path from 'node:path';

export const DATA_DIR = path.resolve(process.env.LOCALPRIVACY_DATA || 'data');

/** Pfade, die aus dem Datenverzeichnis ausgeliefert werden. */
export const DATA_MOUNTS = [
  { prefix: '/models/', sub: 'models' },
  { prefix: '/ort/', sub: 'ort' },
  { prefix: '/pdfjs/', sub: 'pdfjs' },
];

export const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

export function mimeOf(file) {
  return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
}

/**
 * Bildet eine Anfrage auf eine Datei ab — mit Ausbruchsschutz.
 *
 * Wird von der Vite-Middleware (Entwicklung, Vorschau) und vom CLI-Server
 * (Auslieferung) gemeinsam genutzt, damit beide dieselbe Grenze ziehen.
 *
 * @param {string} url Anforderungspfad, z. B. `/models/index.json`
 * @param {{dist:string, mounts:Array<{prefix:string,root:string}>}} opts
 * @returns {{ok:true, file:string, base:string, mount:null|object} | {ok:false, reason:'forbidden'|'bad-request'}}
 */
export function resolveTarget(url, { dist, mounts }) {
  let clean;
  try {
    clean = decodeURIComponent(String(url || '/').split('?')[0].split('#')[0]);
  } catch {
    return { ok: false, reason: 'bad-request' };
  }
  // Nullbytes und Backslashes sind in URLs nie legitim.
  if (clean.includes('\0') || clean.includes('\\')) return { ok: false, reason: 'bad-request' };
  if (!clean.startsWith('/')) clean = '/' + clean;

  const mount = (mounts || []).find((m) => clean.startsWith(m.prefix));
  const base = mount ? mount.root : dist;
  const rel = mount ? clean.slice(mount.prefix.length) : clean === '/' ? 'index.html' : clean.slice(1);
  const file = path.resolve(base, rel);
  const root = path.resolve(base);

  if (file !== root && !file.startsWith(root + path.sep)) {
    return { ok: false, reason: 'forbidden' };
  }
  return { ok: true, file, base: root, mount: mount || null };
}
