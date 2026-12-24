import { defineConfig } from 'vite';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, DATA_MOUNTS, mimeOf, resolveTarget } from './src/core/paths.js';

/**
 * Liefert die großen Artefakte aus `data/` unter /models/, /ort/, /pdfjs/ aus —
 * im Dev-Server und in `vite preview`. So bleibt `dist/` klein und publizierbar,
 * während der Browser dieselben Pfade sieht wie im Betrieb.
 */
function dataAssets() {
  const mounts = DATA_MOUNTS.map((m) => ({ prefix: m.prefix, root: path.join(DATA_DIR, m.sub) }));

  const handle = async (req, res, next) => {
    if (!mounts.some((m) => (req.url || '').startsWith(m.prefix))) return next();

    const route = resolveTarget(req.url, { dist: DATA_DIR, mounts });
    if (!route.ok) {
      res.statusCode = route.reason === 'forbidden' ? 403 : 400;
      res.end(route.reason === 'forbidden' ? 'verboten' : 'ungültige Anfrage');
      return;
    }
    const { file, mount } = route;

    try {
      const info = await stat(file);
      if (!info.isFile()) throw new Error('kein File');
      res.setHeader('Content-Type', mimeOf(file));
      res.setHeader('Content-Length', info.size);
      res.setHeader('Cache-Control', 'no-cache');
      createReadStream(file).pipe(res);
    } catch {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end(`Nicht gefunden: ${req.url}\nFühre "localprivacy setup" aus.`);
    }
  };

  return {
    name: 'localprivacy-data-assets',
    configureServer(server) {
      server.middlewares.use(handle);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handle);
    },
  };
}

export default defineConfig({
  server: { port: 5180, strictPort: false },
  preview: { port: 4173 },
  // `public/` wird nicht mehr gebraucht: alle Binärdateien liegen in `data/`.
  publicDir: false,
  plugins: [dataAssets()],
  build: {
    target: 'es2022',
    // ONNX Runtime Web ist absichtlich groß; die Warnung ist hier Rauschen.
    chunkSizeWarningLimit: 12000,
  },
  resolve: {
    alias: [
      // `gliner` importiert onnxruntime-web/webgpu (die "bundle"-Variante), die
      // die WASM-Binaries als Assets einbettet. Wir liefern sie selbst unter
      // /ort/ aus (gesetzt über wasmPaths), deshalb hier auf die schlanke
      // Variante zeigen — das spart ~32 MB im Build.
      {
        find: /^onnxruntime-web\/webgpu$/,
        replacement: path.resolve('node_modules/onnxruntime-web/dist/ort.webgpu.min.mjs'),
      },
    ],
  },
  optimizeDeps: {
    // Diese Pakete müssen voroptimiert werden: `@xenova/transformers` erwartet
    // beim Import eine fertig initialisierte onnxruntime-Instanz. Ohne
    // Pre-Bundling bleibt `env.backends.onnx` undefiniert und der Tokenizer
    // scheitert mit "Cannot read properties of undefined (reading
    // 'registerBackend')" — im Dev-Server, nicht im Build.
    include: ['gliner', 'onnxruntime-web', '@xenova/transformers'],
  },
});
