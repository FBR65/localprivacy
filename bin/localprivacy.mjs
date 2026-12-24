#!/usr/bin/env node
/**
 * LocalPrivacy CLI
 *
 *   localprivacy                 Oberfläche lokal ausliefern und Browser öffnen
 *   localprivacy serve           dasselbe, explizit
 *   localprivacy setup           Modell, ONNX-WASM und PDF.js-Worker nach data/ holen
 *   localprivacy model:fetch     nur die Modellgewichte
 *   localprivacy doctor          Installation prüfen
 *   localprivacy build           Oberfläche bauen (nur im Quellbaum)
 *
 * Alle Binärdateien liegen in `data/` (Standard) oder unter $LOCALPRIVACY_DATA.
 * Sie werden nicht mit dem Paket ausgeliefert.
 */
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat, mkdir, readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, DATA_MOUNTS, mimeOf, resolveTarget } from '../src/core/paths.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const hit = args.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  return hit.includes('=') ? hit.split('=').slice(1).join('=') : true;
};
const has = (name) => args.includes(`--${name}`);

async function version() {
  const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
  return pkg.version;
}

function usage() {
  return `
LocalPrivacy — vertrauliche Texte vor der KI schützen

  localprivacy [serve] [Optionen]   Oberfläche lokal starten
  localprivacy setup                Modell + Laufzeit-Assets nach data/ holen
  localprivacy model:fetch          nur die Modellgewichte
  localprivacy doctor               Installation prüfen
  localprivacy build                Oberfläche bauen (Quellbaum)
  localprivacy --version | --help

Optionen für serve
  --port=<n>        Port (Standard 4173, belegt → nächster freier)
  --host=<addr>     Adresse (Standard 127.0.0.1; nur bewusst ändern)
  --no-open         Browser nicht öffnen
  --data=<pfad>     Datenverzeichnis (sonst $LOCALPRIVACY_DATA oder ./data)

Datenverzeichnis: ${DATA_DIR}
`.trim();
}

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

function openBrowser(url) {
  const cmd =
    process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const cmdArgs = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    spawn(cmd, cmdArgs, { stdio: 'ignore', detached: true }).unref();
  } catch {
    /* Browser öffnen ist Komfort, kein Muss */
  }
}

async function runScript(rel, extraArgs = []) {
  const file = path.join(ROOT, rel);
  if (!(await exists(file))) {
    console.error(`Nicht im Paket enthalten: ${rel}`);
    process.exitCode = 1;
    return false;
  }
  return await new Promise((resolve) => {
    const child = spawn(process.execPath, [file, ...extraArgs], { stdio: 'inherit', cwd: ROOT });
    child.on('exit', (code) => resolve(code === 0));
  });
}

async function serve() {
  if (!(await exists(path.join(DIST, 'index.html')))) {
    console.error(
      'Kein Build gefunden (dist/index.html fehlt).\n' +
        'Im Quellbaum: npm install && npm run build\n' +
        'Als Paket:    npm rebuild @frankreis/localprivacy',
    );
    process.exitCode = 1;
    return;
  }

  const dataDir = flag('data') === true ? undefined : flag('data');
  const mounts = DATA_MOUNTS.map((m) => ({
    ...m,
    root: path.join(dataDir ? path.resolve(dataDir) : DATA_DIR, m.sub),
  }));

  const host = String(flag('host', '127.0.0.1'));
  const wanted = Number(flag('port', 4173));

  const handler = async (req, res) => {
    // Gemeinsame Grenze mit dem Vite-Plugin: siehe resolveTarget().
    const route = resolveTarget(req.url, { dist: DIST, mounts });
    if (!route.ok) {
      res.writeHead(route.reason === 'forbidden' ? 403 : 400, {
        'Content-Type': 'text/plain; charset=utf-8',
      });
      res.end(route.reason === 'forbidden' ? 'verboten' : 'ungültige Anfrage');
      return;
    }
    const { file: target, mount } = route;

    try {
      const info = await stat(target);
      if (!info.isFile()) throw new Error('kein File');
      res.writeHead(200, {
        'Content-Type': mimeOf(target),
        'Content-Length': info.size,
        // Der Build ist inhaltsgehashst; nur der Einstieg darf nicht cachen.
        'Cache-Control': target.endsWith('index.html') ? 'no-cache' : 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      });
      createReadStream(target).pipe(res);
    } catch {
      if (mount) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`Nicht gefunden. Führe "localprivacy setup" aus.\n`);
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Nicht gefunden');
    }
  };

  const server = createServer((req, res) => {
    handler(req, res).catch(() => {
      res.writeHead(500).end('interner Fehler');
    });
  });

  const listen = (port) =>
    new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => resolve(port));
    });

  let port = wanted;
  for (let i = 0; i < 20; i++) {
    try {
      port = await listen(port + i);
      break;
    } catch (err) {
      if (err.code !== 'EADDRINUSE' || i === 19) {
        console.error(`Start fehlgeschlagen: ${err.message}`);
        process.exitCode = 1;
        return;
      }
    }
  }

  const url = `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}/`;
  const modelIndex = path.join(mounts.find((m) => m.prefix === '/models/').root, 'index.json');
  const hasModel = await exists(modelIndex);

  console.log(`LocalPrivacy läuft auf ${url}`);
  console.log(`Daten: ${dataDir ? path.resolve(dataDir) : DATA_DIR}`);
  if (!hasModel) {
    console.log('Hinweis: kein Modell gefunden — Lauf 2 bleibt aus.');
    console.log('         Nachholen mit: localprivacy setup');
  }
  console.log('Beenden mit Strg+C.');

  if (!has('no-open')) openBrowser(url);

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

async function setup() {
  const dataDir = flag('data');
  if (dataDir && dataDir !== true) process.env.LOCALPRIVACY_DATA = path.resolve(dataDir);
  await mkdir(DATA_DIR, { recursive: true });

  console.log('1/2  Laufzeit-Assets (ONNX-WASM, PDF.js-Worker, Standardfonts)');
  if (!(await runScript('scripts/copy-assets.mjs'))) return;

  console.log('\n2/2  Modellgewichte');
  const model = flag('model');
  const extra = model && model !== true ? [`--model=${model}`] : [];
  if (!(await runScript('scripts/fetch-model.mjs', extra))) return;

  console.log('\nFertig. Starten mit: localprivacy');
}

async function doctor() {
  const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
  const checks = [];
  const add = (name, ok, hint) => checks.push({ name, ok, hint });

  add('Node >= 22.12', process.versions.node >= '22.12', `gefunden: ${process.versions.node}`);
  add('dist/index.html', await exists(path.join(DIST, 'index.html')), 'npm run build');
  add('Datenverzeichnis', await exists(DATA_DIR), `localprivacy setup (${DATA_DIR})`);

  const modelsDir = path.join(DATA_DIR, 'models');
  add('models/index.json', await exists(path.join(modelsDir, 'index.json')), 'localprivacy model:fetch');
  add('ort/ (ONNX-WASM)', await exists(path.join(DATA_DIR, 'ort')), 'localprivacy setup');
  add('pdfjs/ (Worker)', await exists(path.join(DATA_DIR, 'pdfjs')), 'localprivacy setup');

  console.log(`LocalPrivacy ${pkg.version}\n`);
  let problems = 0;
  for (const c of checks) {
    console.log(` ${c.ok ? '✓' : '✗'} ${c.name}${c.ok ? '' : `   → ${c.hint}`}`);
    if (!c.ok) problems += 1;
  }
  if (problems) {
    console.log(`\n${problems} Punkt(e) offen.`);
    process.exitCode = 1;
  } else {
    console.log('\nAlles bereit.');
  }
}

const command = args.find((a) => !a.startsWith('-')) || 'serve';

if (has('help')) {
  console.log(usage());
} else if (has('version')) {
  console.log(await version());
} else {
  switch (command) {
    case 'serve':
      await serve();
      break;
    case 'setup':
      await setup();
      break;
    case 'model:fetch': {
      const model = flag('model');
      await runScript('scripts/fetch-model.mjs', model && model !== true ? [`--model=${model}`] : []);
      break;
    }
    case 'doctor':
      await doctor();
      break;
    case 'build':
      await runScript('scripts/build.mjs');
      break;
    case 'help':
      console.log(usage());
      break;
    case 'version':
      console.log(await version());
      break;
    default:
      console.error(`Unbekannter Befehl: ${command}\n`);
      console.error(usage());
      process.exitCode = 1;
  }
}
