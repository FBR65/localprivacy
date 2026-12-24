import { segmentText } from './chunk.js';
import { PROMPT_TO_TYPE } from './labels.js';
import { filterNoiseHits } from './postfilter.js';

/**
 * Lauf 2: GLiNER (Zero-Shot-NER) auf dem Originaltext.
 *
 * Wichtig: die Inferenz läuft auf Fenstern des Originaltexts, die Offsets werden
 * anschließend um den Fensterstart zurückverschoben. Es gibt keine Kette
 * ("Modell auf Regex-Ergebnis"), beide Läufe sehen denselben Text.
 */

export const MODEL_RANK = 2;

/**
 * Verschiebt fensterrelative Treffer in Originaltext-Koordinaten.
 * @param {Array<any>} hits
 * @param {number} offset
 * @param {string} [text] Originaltext (für die Span-Invariante)
 * @returns {Array<any>}
 */
export function shiftHits(hits, offset, text = null) {
  const out = [];
  for (const h of hits || []) {
    const value = String(h.value ?? h.spanText ?? h.text ?? '');
    if (!value) continue;
    const relStart = typeof h.start === 'number' ? h.start : 0;
    const start = relStart + offset;
    const end =
      typeof h.end === 'number' ? h.end + offset : start + value.length;
    if (end <= start) continue;
    const hit = {
      type: h.type || PROMPT_TO_TYPE.get(h.label) || h.label || 'SONSTIGES',
      value: text ? text.slice(start, end) : value,
      start,
      end,
      source: 'gliner',
      rank: MODEL_RANK,
      score: typeof h.score === 'number' ? h.score : 0,
      modelLabel: h.label || null,
    };
    if (text && hit.value !== value) {
      // Der Span weicht vom gemeldeten Text ab: dem Span trauen, nicht dem Label.
      hit.value = text.slice(start, end);
    }
    out.push(hit);
  }
  return out;
}

/** Prüft, ob WebGPU im Browser tatsächlich nutzbar ist (nicht nur vorhanden). */
export async function hasWebGPU() {
  if (typeof navigator === 'undefined' || !navigator.gpu) return false;
  try {
    const adapter = await navigator.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

/**
 * Baut den GLiNER-Detektor. Modellgewichte kommen ausschließlich von der
 * eigenen Origin (/models/...), nie von einem CDN.
 *
 * @param {object} [opts]
 * @param {string} [opts.modelId]
 * @param {string} [opts.onnxFile]
 * @param {'auto'|'webgpu'|'wasm'} [opts.provider]
 * @param {string} [opts.wasmPaths]
 * @param {number} [opts.maxChars]
 * @param {number} [opts.overlapChars]
 * @param {(stage:string, detail?:any)=>void} [opts.onProgress]
 */
export async function createModelDetector(opts = {}) {
  const {
    modelId = 'gliner_multi_pii-v1',
    onnxFile = 'model_int8.onnx',
    provider = 'auto',
    wasmPaths = '/ort/',
    maxChars = 400,
    overlapChars = 40,
    batchSize = 6,
    onProgress = () => {},
  } = opts;

  const { Gliner } = await import('gliner');
  const { env } = await import('@xenova/transformers');

  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = '/models/';
  env.useBrowserCache = true;

  const requested =
    provider === 'auto' ? ((await hasWebGPU()) ? 'webgpu' : 'wasm') : provider;

  onProgress('loading', { provider: requested, modelId, onnxFile });

  let gliner;
  let usedProvider = requested;
  const init = async (executionProvider) => {
    const instance = new Gliner({
      tokenizerPath: modelId,
      onnxSettings: {
        modelPath: `/models/${modelId}/${onnxFile}`,
        executionProvider,
        wasmPaths,
      },
      transformersSettings: { allowLocalModels: true, useBrowserCache: true },
      maxWidth: 12,
      modelType: 'span-level',
    });
    await instance.initialize();
    return instance;
  };

  try {
    gliner = await init(requested);
  } catch (err) {
    if (requested === 'wasm') throw err;
    onProgress('fallback', { from: requested, to: 'wasm', reason: String(err?.message || err) });
    usedProvider = 'wasm';
    gliner = await init('wasm');
  }

  onProgress('ready', { provider: usedProvider });

  return {
    provider: usedProvider,
    modelId,
    onnxFile,
    info: { provider: usedProvider, modelId, onnxFile },

    /**
     * @param {string} text
     * @param {string[]} entities Prompts (siehe ENTITY_PROMPTS)
     * @returns {Promise<Array<any>>} Treffer in Originaltext-Koordinaten
     */
    async detect(text, entities, { threshold = 0.25 } = {}) {
      const prompts = entities?.length ? entities : ['person', 'company', 'city'];
      // Satzweise statt Fenster: siehe Begründung in segmentText().
      const segments = segmentText(text, { maxChars, overlapChars });
      const all = [];
      for (let i = 0; i < segments.length; i += batchSize) {
        const batch = segments.slice(i, i + batchSize);
        const results = await gliner.inference({
          texts: batch.map((b) => b.text),
          entities: prompts,
          threshold,
          flatNer: true,
        });
        batch.forEach((segment, k) => {
          const hits = Array.isArray(results?.[k]) ? results[k] : [];
          for (const hit of shiftHits(hits, segment.start, text)) {
            if (hit.end <= text.length) all.push(hit);
          }
        });
      }
      // Titel/Anreden ohne Namen sind Modellrauschen, keine Entitäten.
      return filterNoiseHits(dedupeOverlap(all));
    },

    async dispose() {
      gliner = null;
    },
  };
}

/** Entfernt Duplikate aus überlappenden Fenstern (gleicher Span, gleicher Typ). */
export function dedupeOverlap(hits) {
  const sorted = [...hits].sort(
    (a, b) => a.start - b.start || b.end - a.end || b.score - a.score,
  );
  const out = [];
  for (const h of sorted) {
    const dup = out.find(
      (k) => k.type === h.type && k.start < h.end && h.start < k.end,
    );
    if (dup) {
      if (h.score > dup.score) Object.assign(dup, h, { start: Math.min(dup.start, h.start), end: Math.max(dup.end, h.end) });
      else {
        dup.start = Math.min(dup.start, h.start);
        dup.end = Math.max(dup.end, h.end);
      }
      continue;
    }
    out.push({ ...h });
  }
  return out;
}
