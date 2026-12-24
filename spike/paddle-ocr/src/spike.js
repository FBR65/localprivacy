/**
 * Mess-Spike: Wie gut erkennt PaddleOCR ein gerastertes deutsches PDF — und
 * überlebt der deterministische Lauf das Ergebnis?
 *
 * Kein Teil der Anwendung. Es wird nichts integriert, nichts gespeichert, keine
 * Brücke zum Hauptprojekt gebaut. Die Auswertung (Regeln, CER, Recall) macht
 * scripts/spike-ocr.mjs in Node.
 */
import * as pdfjs from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PaddleOcrService, V6_TINY_MODEL, V5_LATIN_MOBILE_MODEL } from 'ppu-paddle-ocr/web';

pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;

const status = (m) => {
  document.getElementById('status').textContent = m;
  console.log('[spike]', m);
};

/* ---------------------------------------------------------------- PDF rastern */

async function renderPage(scale) {
  const pdf = await pdfjs.getDocument({ url: '/kuendigung.pdf', isEvalSupported: false }).promise;
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  const text = (await page.getTextContent()).items
    .map((i) => i.str + (i.hasEOL ? '\n' : ' '))
    .join('')
    .replace(/[ \t]+/g, ' ')
    .trim();
  return { canvas, text };
}

/* -------------------------------------------------- "schlechter Scan" simulieren */

function degrade(canvas, { rotate = 1.2, noise = 18, blur = 0.6 } = {}) {
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext('2d');

  ctx.fillStyle = '#e8e6e0'; // leicht vergilbtes Papier
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((rotate * Math.PI) / 180);
  ctx.filter = `blur(${blur}px) grayscale(1) contrast(0.85)`;
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.filter = 'none';

  // Rauschen wie ein schlechter Scanner
  const img = ctx.getImageData(0, 0, out.width, out.height);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * noise;
    img.data[i] = Math.min(255, Math.max(0, img.data[i] + n));
    img.data[i + 1] = Math.min(255, Math.max(0, img.data[i + 1] + n));
    img.data[i + 2] = Math.min(255, Math.max(0, img.data[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

/* ------------------------------------------------------------------------ Lauf */

const MODELS = {
  'v6-tiny (multilingual, ~6 MB)': V6_TINY_MODEL,
  'v5-latin (mobil, ~18 MB)': V5_LATIN_MOBILE_MODEL,
};

const VARIANTS = [
  { name: 'clean @2x', scale: 2, degrade: null },
  { name: 'scan @2x (grau, Rauschen, 1,2°, blur)', scale: 2, degrade: {} },
  { name: 'niedrig @1x', scale: 1, degrade: null },
];

window.__runSpike = async () => {
  const results = [];
  const view = document.getElementById('view');

  // Referenztext aus der Textebene des PDFs
  const { text: reference } = await renderPage(2);

  for (const [modelName, model] of Object.entries(MODELS)) {
    status(`initialisiere ${modelName} …`);
    const service = new PaddleOcrService({ model });
    const tInit = performance.now();
    await service.initialize();
    const initMs = Math.round(performance.now() - tInit);

    for (const variant of VARIANTS) {
      status(`${modelName} · ${variant.name} …`);
      const { canvas } = await renderPage(variant.scale);
      const image = variant.degrade ? degrade(canvas) : canvas;
      if (variant.degrade) view.replaceWith(image), image.id = 'view';
      else view.replaceWith(canvas), canvas.id = 'view';

      const t0 = performance.now();
      const res = await service.recognize(image);
      const ms = Math.round(performance.now() - t0);

      const lines = (res.lines || []).map((line) => ({
        text: line.map((w) => w.text).join(' '),
        confidence: line.length
          ? line.reduce((s, w) => s + (w.confidence ?? 0), 0) / line.length
          : 0,
      }));

      results.push({
        model: modelName,
        variant: variant.name,
        width: image.width,
        height: image.height,
        initMs,
        ms,
        characters: (res.text || '').length,
        avgConfidence: res.confidence ?? null,
        lines: lines.length,
        lowConfidenceLines: lines.filter((l) => l.confidence < 0.8).length,
        text: res.text || '',
        lineDetails: lines,
      });

      document.getElementById('out').textContent = (res.text || '').slice(0, 1200);
    }
    await service.destroy?.();
  }

  status('fertig');
  return results;
};

window.__referenceText = async () => (await renderPage(2)).text;
status('bereit');
