/**
 * Nachfilter für Modell-Treffer.
 *
 * GLiNER ist zero-shot und liefert gelegentlich Spans, die nur aus Anrede und
 * Titel bestehen („Frau Dr.“) — der Modellpfad kennt keine Ankerregel. Ein
 * deterministischer Filter ist hier billiger und verlässlicher als ein höherer
 * Schwellwert, der echte Namen mitkosten würde.
 *
 * Der Filter wird nur auf Modell-Treffer angewendet, nie auf Regel-Treffer:
 * die Regel-Schicht ist bereits präzise, und ein Filter dort würde nur
 * Fehlerquellen addieren.
 */

/** Wörter, die für sich genommen keine Entität sind. */
const STOPWORDS = new Set([
  'herr', 'frau', 'herrn', 'dr', 'prof', 'dipl', 'ing', 'mag', 'sig', 'dott', 'avv',
  'sehr', 'geehrte', 'geehrter', 'geehrten', 'mit', 'freundlichen', 'freundlichem',
  'grüßen', 'gruessen', 'gruß', 'gruss', 'und', 'der', 'die', 'das', 'den', 'dem',
  'von', 'vom', 'bei', 'für', 'fuer', 'an', 'im', 'in', 'zu', 'zum', 'zur',
  'sehr', 'hiermit', 'bitte', 'danke', 'hallo', 'guten', 'tag',
]);

/** @param {string} value */
function tokens(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/u)
    .filter(Boolean);
}

/**
 * @param {string} value
 * @returns {boolean} true, wenn der Span als Entität unbrauchbar ist
 */
export function isNoiseSpan(value) {
  const clean = String(value || '').trim();
  if (clean.length < 3) return true;
  if (!/[\p{L}\p{N}]/u.test(clean)) return true;
  const parts = tokens(clean);
  if (!parts.length) return true;
  return parts.every((t) => STOPWORDS.has(t));
}

/**
 * @param {Array<{value:string}>} hits
 * @returns {Array<any>}
 */
export function filterNoiseHits(hits) {
  return (hits || []).filter((h) => !isNoiseSpan(h?.value));
}
