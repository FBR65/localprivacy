/**
 * Lauf 5: Reversibilität.
 *
 * Der Rückweg ist der fragilste Teil des Verfahrens: das Modell muss die
 * Etiketten unverändert lassen. Deshalb wird hier großzügig repariert
 * (Formatierungsvarianten, übersetzte Typnamen), aber jede Reparatur gezählt
 * und jedes unbekannte Etikett gemeldet — statt still zu scheitern.
 */

const TAG = /\[[A-ZÄÖÜ][A-ZÄÖÜ_]*_\d{2,3}\]/g;

/** Etiketten, die ein Modell gern "übersetzt" oder umbenennt. */
export const TYPE_ALIASES = {
  PERSONA: 'PERSON',
  IMPORTO: 'BETRAG',
  LUOGO: 'ORT',
  AZIENDA: 'FIRMA',
  DATA: 'DATUM',
  INDIRIZZO: 'ADRESSE',
  TELEFONO: 'TELEFON',
  OGGETTO: 'SONSTIGES',
  NAME: 'PERSON',
  COMPANY: 'FIRMA',
  AMOUNT: 'BETRAG',
  DATE: 'DATUM',
  ADDRESS: 'ADRESSE',
  CITY: 'ORT',
};

/** Kandidaten für ein "irgendwie geartetes" Etikett: [TYP 01], (typ_1), [TYP-01]. */
const LOOSE_TAG = /[[(]\s*([A-Za-zÄÖÜäöü][A-Za-zÄÖÜäöü _-]{0,24}?)\s*[ _-]\s*(\d{1,3})\s*[\])]/g;

const entryOf = (mapping, key) =>
  typeof mapping?.get === 'function' ? mapping.get(key) : mapping?.[key];

/**
 * Repariert Formatierungsvarianten eines Etiketts, sofern das kanonische
 * Etikett im Mapping existiert.
 * @returns {{text:string, fixed:number}}
 */
export function canonicalizeTags(text, mapping) {
  let fixed = 0;
  const out = text.replace(LOOSE_TAG, (whole, rawType, rawNum) => {
    const type = rawType.trim().replace(/\s+/g, '_').toUpperCase();
    const canonicalType = TYPE_ALIASES[type] || type;
    const key = `${canonicalType}_${String(Number(rawNum)).padStart(2, '0')}`;
    if (!entryOf(mapping, key)) return whole;
    const canonical = `[${key}]`;
    if (whole === canonical) return whole;
    fixed += 1;
    return canonical;
  });
  return { text: out, fixed };
}

/**
 * @param {string} text pseudonymisierter Text (oder Modellantwort)
 * @param {Map<string,{value:string}>|Record<string,{value:string}>} mapping
 * @returns {{text:string, replaced:number, unknown:number, unknownTags:string[]}}
 */
export function restore(text, mapping) {
  let replaced = 0;
  let unknown = 0;
  const unknownTags = [];
  const out = String(text ?? '').replace(TAG, (tag) => {
    const entry = entryOf(mapping, tag.slice(1, -1));
    if (!entry) {
      unknown += 1;
      if (!unknownTags.includes(tag)) unknownTags.push(tag);
      return tag;
    }
    replaced += 1;
    return entry.value;
  });
  return { text: out, replaced, unknown, unknownTags };
}
