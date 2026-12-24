/**
 * Zerlegt Text in überlappende Fenster für die Modellinferenz.
 *
 * Beide Ränder liegen auf Wortgrenzen, damit kein Name zerschnitten wird.
 * Der Overlap ist nicht optional: ohne ihn zerfällt jede Entität, die genau
 * auf eine Fenstergrenze fällt, in zwei unbrauchbare Hälften.
 */

/**
 * @param {string} text
 * @param {{maxChars?:number, overlapChars?:number}} [opts]
 * @returns {Array<{start:number,end:number,text:string}>}
 */
export function chunkText(text, opts = {}) {  if (!text || !text.trim()) return [];

  const maxChars = Math.max(16, Math.floor(opts.maxChars ?? 1200));
  const requestedOverlap = Math.max(0, Math.floor(opts.overlapChars ?? 200));
  const overlap = Math.min(requestedOverlap, Math.floor(maxChars / 2));

  /** @type {Array<{start:number,end:number,text:string}>} */
  const chunks = [];
  let start = 0;

  const alignForward = (pos, limit) => {
    if (pos <= 0) return pos;
    if (text[pos] === ' ') return pos + 1;
    if (text[pos - 1] === ' ' || text[pos - 1] === '\n') return pos;
    const space = text.indexOf(' ', pos);
    if (space !== -1 && space < limit) return space + 1;
    return pos;
  };

  while (start < text.length) {
    let end = Math.min(start + maxChars, text.length);
    if (end < text.length) {
      const space = text.lastIndexOf(' ', end);
      if (space > start + Math.floor(maxChars * 0.5)) end = space;
    }
    if (end <= start) end = Math.min(start + maxChars, text.length);

    const chunkStart = start === 0 ? 0 : alignForward(start, end);
    const body = text.slice(chunkStart, end);
    if (body.trim()) chunks.push({ start: chunkStart, end, text: body });

    if (end >= text.length) break;

    const next = end - overlap;
    start = next > start ? next : end;
  }

  return chunks;
}

/**
 * Zerlegt Text in *Sätze und Zeilen* statt in Zeichenfenster.
 *
 * Warum das messbar besser ist: GLiNER bewertet einen Namen im Kontext eines
 * langen Dokuments deutlich niedriger als im Satz. Gemessen am Demo-Anschreiben
 * (scripts/probe-labels.mjs): ganzer Text → "Mario Rossi" wird nicht gefunden;
 * satzweise → PERSON 0.43. Der Satz ist die natürliche Einheit einer Entität.
 *
 * Zu lange Segmente (keine Satzzeichen) werden über chunkText weiter zerlegt.
 *
 * @param {string} text
 * @param {{maxChars?:number, overlapChars?:number}} [opts]
 * @returns {Array<{start:number,end:number,text:string}>}
 */
export function segmentText(text, opts = {}) {
  if (!text || !text.trim()) return [];
  const maxChars = Math.max(80, Math.floor(opts.maxChars ?? 400));
  const overlapChars = Math.max(0, Math.floor(opts.overlapChars ?? 40));

  /** @type {Array<{start:number,end:number,text:string}>} */
  const raw = [];
  let start = 0;

  const flush = (end) => {
    if (end <= start) return;
    const slice = text.slice(start, end);
    if (slice.trim()) raw.push({ start, end, text: slice });
    start = end;
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\n') {
      flush(i + 1);
      continue;
    }
    if (ch === '.' || ch === '!' || ch === '?') {
      const next = text[i + 1];
      if (next === undefined || /\s/.test(next)) flush(i + 1);
    }
  }
  flush(text.length);

  const out = [];
  for (const part of raw) {
    if (part.text.length <= maxChars) {
      out.push(part);
      continue;
    }
    for (const c of chunkText(part.text, { maxChars, overlapChars })) {
      out.push({ start: part.start + c.start, end: part.start + c.end, text: c.text });
    }
  }
  return out;
}
