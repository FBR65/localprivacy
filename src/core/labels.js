/**
 * Entitäts-Prompts für GLiNER.
 *
 * GLiNER ist zero-shot: die Labels sind frei wählbar. Die Auswahl hier ist
 * gemessen, nicht geraten (scripts/probe-labels.mjs, scripts/probe-sanity.mjs,
 * Schwelle 0.25, deutsches Anschreiben mit ~100 Wörtern):
 *
 *  - Das Vokabular des Modells schlägt eigene Formulierungen: "person",
 *    "company", "full address", "email" treffen, "person name"/"street address"
 *    treffen schlechter.
 *  - Ein breites Set ist BESSER als ein schmales: mit nur ["person","company"]
 *    liefert das Modell auf demselben Text 0 Treffer, mit dem vollen Set findet
 *    es dieselbe Person mit 0.43. Das Modell ist auf viele negative Labels
 *    trainiert; wenige Labels verschieben die Sigmoid-Kalibrierung.
 *  - Redundanz zu Lauf 1 ist gewollt: findet das Modell eine IBAN mit, kostet
 *    das nichts (der Merge nimmt den Rang der Regel), findet es sie falsch
 *    (falscher Typ), gewinnt trotzdem der Regel-Treffer.
 */
export const ENTITY_PROMPTS = [
  { type: 'PERSON', prompt: 'person' },
  { type: 'FIRMA', prompt: 'company' },
  { type: 'ADRESSE', prompt: 'full address' },
  { type: 'ORT', prompt: 'city' },
  { type: 'KUNDENNUMMER', prompt: 'customer number' },
  { type: 'AKTENZEICHEN', prompt: 'case number' },
  { type: 'DATUM', prompt: 'date' },
  { type: 'BETRAG', prompt: 'monetary amount' },
  { type: 'EMAIL', prompt: 'email' },
  { type: 'TELEFON', prompt: 'phone number' },
  { type: 'IBAN', prompt: 'iban' },
];

/** Prompt -> kanonischer Typ (auch für abweichende Modellantworten). */
export const PROMPT_TO_TYPE = new Map(
  ENTITY_PROMPTS.map(({ type, prompt }) => [prompt, type]),
);

/** Anzeigenamen für die UI. */
export const TYPE_LABELS = {
  PERSON: 'Person',
  FIRMA: 'Firma',
  ADRESSE: 'Adresse',
  ORT: 'Ort',
  PLZ: 'PLZ',
  BETRAG: 'Betrag',
  DATUM: 'Datum',
  TELEFON: 'Telefon',
  EMAIL: 'E-Mail',
  IBAN: 'IBAN',
  USTID: 'USt-IdNr.',
  AKTENZEICHEN: 'Aktenzeichen',
  KUNDENNUMMER: 'Kundennummer',
  SONSTIGES: 'Sonstiges',
};

export const typeLabel = (type) => TYPE_LABELS[type] || type;
