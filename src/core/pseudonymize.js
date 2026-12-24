/**
 * Lauf 4: Pseudonymisierung.
 *
 * Ersetzt jeden erkannten Wert durch ein Etikett [TYP_NN] und ersetzt dabei
 * *alle* Vorkommen dieses Werts, nicht nur den erkannten Span. Das ist der
 * Unterschied zwischen "der Name wurde einmal gefunden" und "der Name steht
 * nicht mehr im Text".
 */

const RANK = (h) => (typeof h.rank === 'number' ? h.rank : 1);
const TAG_IN_TEXT = /\[[A-ZÄÖÜ][A-ZÄÖÜ_]*_\d{2,3}\]/g;

function escapeRe(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Alle Vorkommen eines Werts, wortgrenzenbewusst. */
function occurrences(text, value) {
  const rx = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRe(value)}(?![\\p{L}\\p{N}_])`, 'gu');
  const found = [];
  for (const m of text.matchAll(rx)) found.push({ start: m.index, end: m.index + value.length });
  return found;
}

function overlaps(a, b) {
  return a.start < b.end && b.start < a.end;
}

/**
 * @param {string} text
 * @param {Array<any>} hits
 * @returns {{text:string, mapping:Map<string,{value:string,type:string}>, entries:Array<any>}}
 */
export function pseudonymize(text, hits) {
  /** @type {Map<string,{value:string,type:string,rank:number}>} */
  const mapping = new Map();
  const usedTags = new Set(text.match(TAG_IN_TEXT) || []);

  const candidates = (hits || [])
    .filter((h) => h && typeof h.value === 'string' && h.value.trim() && h.end > h.start)
    .sort(
      (a, b) =>
        RANK(b) - RANK(a) || b.end - b.start - (a.end - a.start) || a.start - b.start,
    );

  /** @type {any[]} */
  const accepted = [];
  const seenValues = new Set();
  for (const h of candidates) {
    if (accepted.some((a) => overlaps(a, h))) continue;
    if (seenValues.has(h.value)) continue;
    seenValues.add(h.value);
    accepted.push(h);
  }
  accepted.sort((a, b) => a.start - b.start);

  /** @type {Array<{start:number,end:number,tag:string}>} */
  const ranges = [];
  const counters = new Map();
  /** @type {any[]} */
  const entries = [];

  for (const h of accepted) {
    let n = counters.get(h.type) || 0;
    let tag;
    do {
      n += 1;
      tag = `[${h.type}_${String(n).padStart(2, '0')}]`;
    } while (usedTags.has(tag));
    counters.set(h.type, n);
    usedTags.add(tag);

    mapping.set(tag.slice(1, -1), { value: h.value, type: h.type });
    const found = occurrences(text, h.value);
    const occ = found.length || 1;
    if (!found.length) found.push({ start: h.start, end: h.end });
    for (const r of found) ranges.push({ ...r, tag });
    entries.push({ tag, type: h.type, value: h.value, rank: RANK(h), occurrences: occ });
  }

  ranges.sort((a, b) => a.start - b.start || b.end - a.end);
  const kept = [];
  for (const r of ranges) {
    if (kept.some((k) => overlaps(k, r))) continue;
    kept.push(r);
  }

  let out = '';
  let cursor = 0;
  for (const r of kept) {
    out += text.slice(cursor, r.start) + r.tag;
    cursor = r.end;
  }
  out += text.slice(cursor);

  return { text: out, mapping, entries };
}
