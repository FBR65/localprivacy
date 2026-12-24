/**
 * Lauf 3: Zusammenführen der Treffer aus Lauf 1 (deterministisch) und
 * Lauf 2 (GLiNER), beide auf dem Originaltext.
 *
 * Auflösungsregeln bei Überlappung:
 *   1. höherer Rang gewinnt (Prüfsumme/Regel > Modell)
 *   2. bei gleichem Rang gewinnt der längere Span
 *   3. bei Gleichstand gewinnt der höhere Score
 * Der Span wird zur Vereinigung beider Treffer; Herkunft und Labels bleiben
 * erhalten, damit die UI zeigen kann, welcher Lauf was gefunden hat.
 */

const DEFAULT_RANK = 1;

const rankOf = (h) => (typeof h.rank === 'number' ? h.rank : DEFAULT_RANK);
const scoreOf = (h) => (typeof h.score === 'number' ? h.score : 0);

function better(a, b) {
  const ra = rankOf(a);
  const rb = rankOf(b);
  if (ra !== rb) return ra > rb ? a : b;
  const la = a.end - a.start;
  const lb = b.end - b.start;
  if (la !== lb) return la > lb ? a : b;
  return scoreOf(a) >= scoreOf(b) ? a : b;
}

/**
 * @param {Array<{name:string, hits:Array<any>}>} layers
 * @param {string} [text] Originaltext; wenn gesetzt, wird der Span-Text der
 *   Vereinigung übernommen (statt nur der Wert des Gewinners).
 * @returns {Array<any>}
 */
export function mergeHits(layers, text = null) {
  /** @type {Array<any>} */
  const flat = [];
  for (const layer of layers || []) {
    for (const h of layer?.hits || []) {
      if (!h || typeof h.start !== 'number' || typeof h.end !== 'number') continue;
      if (h.end <= h.start) continue;
      flat.push({ ...h, _layer: layer.name });
    }
  }
  if (!flat.length) return [];

  flat.sort((a, b) => a.start - b.start || b.end - a.end || rankOf(b) - rankOf(a));

  /** @type {Array<any>} */
  const out = [];
  for (const h of flat) {
    const last = out[out.length - 1];
    if (!last || h.start >= last.end) {
      out.push({
        ...h,
        sources: [h._layer],
        labels: [h.type],
        merged: false,
      });
      continue;
    }

    // Überlappung: Vereinigung bilden.
    const winner = better(last, h);
    last.start = Math.min(last.start, h.start);
    last.end = Math.max(last.end, h.end);
    if (!last.sources.includes(h._layer)) last.sources.push(h._layer);
    if (!last.labels.includes(h.type)) last.labels.push(h.type);
    last.score = Math.max(scoreOf(last), scoreOf(h));
    last.type = winner.type;
    last.value = winner.value;
    last.rank = Math.max(rankOf(last), rankOf(h));
    last.merged = true;
    delete last._layer;
  }

  if (typeof text === 'string') {
    for (const h of out) {
      // Nach der Vereinigung beschreibt nur der Span den tatsächlich
      // abzudeckenden Bereich (z. B. "Mario Rossi" + "Rossi GmbH").
      h.value = text.slice(h.start, h.end);
    }
  }

  for (const h of out) delete h._layer;
  return out.sort((a, b) => a.start - b.start);
}
