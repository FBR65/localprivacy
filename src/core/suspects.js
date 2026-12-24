import { ibanValid, deVatIdValid, dateValid } from './checksums.js';

/**
 * Verdachtsbasierte Zweitprüfung.
 *
 * Lauf 1 wertet nur, was eine Prüfung besteht: eine IBAN mit falscher Prüfsumme
 * ist kein Treffer, ein 31.02.2026 kein Datum. Genau diese Fälle sind aber die
 * gefährlichen — sie sehen aus wie personenbezogene Daten, fallen durch das
 * Raster und bleiben im Text stehen, der an die KI geht.
 *
 * Diese Schicht ersetzt nichts. Sie meldet: „hier steht etwas, das wie X
 * aussieht, die Prüfung aber nicht besteht" — mit Grund. Der Mensch entscheidet.
 *
 * Warum keine automatische Ersetzung: Ein Verdacht ist per Definition
 * unbestätigt. Automatisch schwärzen würde bei jedem Zahlendreher im Fließtext
 * falsche Löcher erzeugen und die Trefferliste entwerten.
 */

/**
 * @typedef {{type:string, value:string, start:number, end:number, reason:string}} Suspect
 */

/**
 * Regeln für knapp-verfehlte Muster. `when` liefert true, wenn der Treffer die
 * Prüfung NICHT besteht — nur dann ist er ein Verdacht.
 */
const SUSPECT_RULES = [
  {
    type: 'IBAN',
    // Dieselbe Form wie in rules.js, damit ein gültiger Treffer hier nie als
    // Verdacht auftaucht: er wird durch `when` und die Treffer-Sperre entfernt.
    re: /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]){11,30}\b/gd,
    reason: 'sieht wie eine IBAN aus, Prüfsumme (mod-97) stimmt nicht',
    when: (value) => !ibanValid(value),
  },
  {
    type: 'USTID',
    re: /\bDE[ ]?\d{9}\b/gd,
    reason: 'sieht wie eine USt-IdNr. aus, Prüfziffer (ISO 7064) stimmt nicht',
    when: (value) => !deVatIdValid(value),
  },
  {
    type: 'DATUM',
    re: /\b(0?[1-9]|[12]\d|3[01])[./-](0?[1-9]|1[0-2])[./-]((?:19|20)\d{2})\b/gd,
    reason: 'sieht wie ein Datum aus, existiert aber nicht',
    when: (_value, m) => !dateValid(m[1], m[2], m[3]),
  },
];

/**
 * Ein Verdacht gilt nur dann als erledigt, wenn ihn ein Treffer **vollständig**
 * abdeckt. Teilweise Überlappung reicht nicht: genau dort bleibt ein Rest im
 * Klartext stehen (siehe Test „zerschneidet eine ungültige IBAN nicht").
 */
const covered = (suspect, hit) => hit.start <= suspect.start && hit.end >= suspect.end;

/**
 * @param {string} text
 * @param {Array<{start:number,end:number}>} [hits] bereits erkannte Treffer,
 *   deren Bereiche nicht als Verdacht gemeldet werden.
 * @returns {Suspect[]} sortiert, überlappungsfrei
 */
export function scanSuspects(text, hits = []) {
  if (!text || !text.trim()) return [];

  /** @type {Suspect[]} */
  const out = [];
  // `taken` dient nur der Deduplizierung zwischen den Verdachtsregeln (z. B.
  // USt-IdNr. innerhalb einer IBAN-Form). Treffer aus Lauf 1 werden NICHT
  // vorab maskiert: teilweise überlappende Treffer dürfen einen Verdacht nicht
  // verschlucken, sonst bleibt genau dort ein Rest im Klartext stehen.
  const taken = new Uint8Array(text.length);
  const known = (hits || []).filter(
    (h) => typeof h?.start === 'number' && typeof h?.end === 'number',
  );

  for (const rule of SUSPECT_RULES) {
    const re = new RegExp(rule.re.source, rule.re.flags);
    for (const m of text.matchAll(re)) {
      const value = m[0];
      const [start, end] = m.indices[0];
      if (rule.when && !rule.when(value, m)) continue; // Prüfung bestanden → kein Verdacht
      let blocked = false;
      for (let i = start; i < end; i++) {
        if (taken[i]) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      taken.fill(1, start, end);
      const suspect = { type: rule.type, value, start, end, reason: rule.reason };
      if (known.some((h) => covered(suspect, h))) continue;
      out.push(suspect);
    }
  }

  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

/** Nur für Tests und Anzeige: die Regeln sind sonst gekapselt. */
export const SUSPECT_TYPES = SUSPECT_RULES.map((r) => r.type);
