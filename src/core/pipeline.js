import { scanDeterministic } from './rules.js';
import { mergeHits } from './merge.js';
import { ENTITY_PROMPTS } from './labels.js';

/**
 * Orchestrierung der drei geforderten Läufe:
 *
 *   1. deterministische Erkennung auf dem Originaltext
 *   2. GLiNER-Erkennung auf dem Originaltext
 *   3. Zusammenführen beider Ergebnislisten
 *
 * Fällt Lauf 2 aus (kein WebGPU, Modell nicht geladen), bleibt Lauf 1 gültig und
 * der Grund landet in `errors` — das Tool degradiert, statt zu blockieren.
 */

/**
 * @param {string} text
 * @param {object} [opts]
 * @param {any} [opts.model] Detektor mit detect(text, entities) -> hits
 * @param {string[]} [opts.entities] GLiNER-Prompts
 * @param {number} [opts.threshold]
 * @param {(event:string, payload?:any)=>void} [opts.onEvent]
 */
export async function runPipeline(text, opts = {}) {
  const {
    model = null,
    entities = ENTITY_PROMPTS.map((e) => e.prompt),
    threshold = 0.35,
    onEvent = () => {},
  } = opts;

  onEvent('layer1:start');
  const regexHits = scanDeterministic(text);
  onEvent('layer1:done', { count: regexHits.length });

  let modelHits = [];
  /** @type {string[]} */
  const errors = [];

  if (model) {
    onEvent('layer2:start', { entities: entities.length });
    try {
      modelHits = await model.detect(text, entities, { threshold });
      onEvent('layer2:done', { count: modelHits.length });
    } catch (err) {
      errors.push(String(err?.message || err));
      onEvent('layer2:error', { message: errors[errors.length - 1] });
    }
  } else {
    onEvent('layer2:skipped');
  }

  const merged = mergeHits(
    [
      { name: 'regex', hits: regexHits },
      { name: 'gliner', hits: modelHits },
    ],
    text,
  );

  const onlyRegex = merged.filter((h) => h.sources.length === 1 && h.sources[0] === 'regex');
  const onlyModel = merged.filter((h) => h.sources.length === 1 && h.sources[0] === 'gliner');
  const both = merged.filter((h) => h.sources.length > 1);

  const stats = {
    regex: regexHits.length,
    model: modelHits.length,
    merged: merged.length,
    onlyRegex: onlyRegex.length,
    onlyModel: onlyModel.length,
    both: both.length,
  };

  onEvent('merge:done', stats);

  return { regexHits, modelHits, merged, stats, errors };
}
