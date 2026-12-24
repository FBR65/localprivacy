import { ibanValid, deVatIdValid, dateValid } from './checksums.js';

/**
 * Deterministische Schicht (Lauf 1).
 *
 * Design-Entscheidungen, die Precision erkaufen:
 *  - Wo eine Prüfsumme existiert (IBAN, USt-IdNr.), entscheidet sie, nicht das Muster.
 *  - Namen werden nur mit Anker erkannt (Anrede/Titel). Ein generisches
 *    "zwei großgeschriebene Wörter" würde jeden Satzanfang schwärzen.
 *  - Reihenfolge der Regeln = Priorität bei überlappenden Kandidaten
 *    (spezifisch vor generisch). Ein Treffer reserviert seine Zeichen.
 */

const STOPWORDS =
  'Die|Der|Das|Den|Dem|Ein|Eine|Einer|Eines|Für|Von|Vom|Bei|Mit|Und|Oder|Im|In|Am|An|Zur|Zum|Aus|Auf|Als|Nach|Über|Unter';

/** @typedef {{type:string, rank?:number, re:RegExp, capture?:number, reserve?:boolean, validate?:(value:string, m:RegExpMatchArray)=>boolean}} Rule */

/** @type {Rule[]} */
export const RULES = [
  {
    type: 'IBAN',
    rank: 3,
    re: /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]){11,30}\b/gd,
    validate: (v) => ibanValid(v),
  },
  {
    // Kein Treffer, nur Reservierung: Eine IBAN-förmige Zeichenkette gehört
    // keiner anderen Regel. Sonst zerschneidet z. B. TELEFON eine IBAN mit
    // falscher Prüfsumme in "DE89 3704" + Nummernfragment, und weder die
    // Zweitprüfung noch der Mensch sieht den Zusammenhang.
    type: 'IBAN',
    reserve: true,
    re: /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]){11,30}\b/gd,
  },
  {
    type: 'EMAIL',
    rank: 3,
    re: /\b[\w.%+-]{1,64}@(?:[\w-]{1,63}\.)+[A-Za-z]{2,24}\b/gd,
  },
  {
    type: 'ADRESSE',
    rank: 3,
    re: /\b(?:[A-ZÄÖÜ][a-zäöüß.'-]{1,30}(?:straße|strasse|str|weg|gasse|platz|allee|ring|damm|ufer|steig|hof|berg)|Via|Viale|Piazza|Corso|Strada|Largo)[\s.]+(?:[A-ZÄÖÜ][\p{L}'.-]+\s+)?\d{1,4}[a-zA-Z]?(?:[, ]+\d{5}\s+[A-ZÄÖÜ][\p{L}-]+(?:[ -][A-ZÄÖÜ][\p{L}-]+)?)?/gdu,
  },
  {
    type: 'AKTENZEICHEN',
    rank: 3,
    // Bewusst ohne `i`-Flag: sonst frisst der Wert Kleinschreibung
    // ("Az. 12 C 345/26 und betrifft die"). Nur der Anker ist case-tolerant.
    re: /\b(?:[Aa]z\.?|[Aa]ktenzeichen|[Gg]eschäftszeichen|[Gg]esch\.?-?[Zz]\.?|[Rr]ef\.?|[Rr]if\.?|[Pp]ratica|[Tt]icket|[Vv]organg)[\s:.-]+([A-Z0-9][A-Z0-9./-]*(?:[ ][A-Z0-9][A-Z0-9./-]*){0,5})/gd,
    capture: 1,
  },
  {
    type: 'KUNDENNUMMER',
    rank: 3,
    // Ebenfalls ohne `i`: der Wert ist eine Nummer, kein Wort.
    re: /\b(?:[Kk]unden(?:nummer|-?[Nn]r\.?)?|[Kk]d\.?-?[Nn]r\.?|[Pp]ersonal(?:nummer|-?[Nn]r\.?)?|[Vv]ertrags(?:nummer|-?[Nn]r\.?)?|[Vv]ersicherungs(?:nummer|-?[Nn]r\.?)?|[Mm]andanten(?:nummer|-?[Nn]r\.?)?|[Mm]itglieds(?:nummer|-?[Nn]r\.?)?)(?:\s*(?:lautet|ist))?\s*[:#=]?\s*([A-Z0-9][A-Z0-9./-]*[A-Z0-9])/gd,
    capture: 1,
    // "Kundennummer lautet Müller" ist keine Nummer: eine Ziffer muss drin sein.
    validate: (v) => /\d/.test(v),
  },
  {
    type: 'USTID',
    rank: 3,
    re: /\bDE[ ]?\d{9}\b/gd,
    validate: (v) => deVatIdValid(v),
  },
  {
    type: 'TELEFON',
    rank: 3,
    re: /(?<![\d+])(?:(?:\+|00)\d{2}[\s/-]?(?:\d[\s/-]?){6,13}\d|(?:\(0[1-9]\d{0,4}\)|0[1-9]\d{0,4})[\s/-]?\d{3,}(?:[\s/-]?\d{2,}){0,3})(?!\d)/gd,
  },
  {
    type: 'DATUM',
    rank: 3,
    re: /\b(0?[1-9]|[12]\d|3[01])[./-](0?[1-9]|1[0-2])[./-]((?:19|20)\d{2})\b/gd,
    validate: (_v, m) => dateValid(m[1], m[2], m[3]),
  },
  {
    type: 'BETRAG',
    rank: 3,
    re: /(?:€|Euro|EUR)\s?\d{1,3}(?:[.\s]\d{3})*(?:,\d{1,2})?|(?<![\d.,])\d{1,3}(?:[.\s]\d{3})*(?:,\d{1,2})?\s?(?:€|Euro|EUR)/gdi,
  },
  {
    type: 'FIRMA',
    rank: 2,
    re: new RegExp(
      `(?!\\b(?:${STOPWORDS})\\b)\\b[A-ZÄÖÜ][\\p{L}0-9&'’-]*` +
        // Zwischentokens ohne Punkt: sonst läuft die Firmierung über das
        // Satzende hinweg ("Muster GmbH. Die Rossi S.r.l.").
        `(?:[ \\t]+(?:[A-ZÄÖÜ][\\p{L}0-9&'’-]*|&|Co\\.|und)){0,4}` +
        // Kein abschließendes `\\.?`: der Satzpunkt gehört nicht zur Firmierung.
        // Rechtsformen mit Punkt (S.r.l., S.p.A.) bringen ihn selbst mit.
        `[ \\t]+(?:GmbH|mbH|AG|KG|OHG|GbR|UG|SE|e\\.\\s?V\\.|S\\.\\s?r\\.\\s?l\\.|S\\.\\s?p\\.\\s?A\\.|SRL|SAS|Ltd\\.?|Inc\\.?)`,
      'gu',
    ),
  },
  {
    type: 'PLZ',
    rank: 2,
    re: /\b\d{5}\s[A-ZÄÖÜ][a-zäöüß]+(?:[- ][A-ZÄÖÜ][a-zäöüß]+)?\b/gd,
  },
  {
    type: 'PERSON',
    rank: 2,
    re: /(?:\b(?:Herr|Frau|Herrn|Sig\.|Sig\.ra|Dott\.|Dott\.ssa|Avv\.|Ing\.)\s+(?:(?:Dr|Prof|Dipl\.-Ing|Mag)\.\s*)*)(?!Dr\b|Prof\b|Dipl\b|Mag\b|Ing\b|Herr\b|Frau\b|Herrn\b)([A-ZÄÖÜ][\p{L}'’-]{1,30}(?:(?:\s+(?:von|van|de|di|da|del|della|zu))?\s+[A-ZÄÖÜ][\p{L}'’-]{1,30}){0,2})/gu,
    capture: 1,
  },
];

/**
 * @param {string} text
 * @returns {Array<{type:string,value:string,start:number,end:number,source:'regex',rank:number,score:number}>}
 */
export function scanDeterministic(text) {
  if (!text || !text.trim()) return [];
  const taken = new Uint8Array(text.length);
  /** @type {any[]} */
  const hits = [];

  for (const rule of RULES) {
    // Frische RegExp pro Lauf: lastIndex-Zustand darf nie zwischen Aufrufen lecken.
    // 'd' garantiert Index-Zugriff auch bei Regeln, die es nicht selbst setzen.
    const flags = rule.re.flags.includes('d') ? rule.re.flags : rule.re.flags + 'd';
    const re = new RegExp(rule.re.source, flags);
    for (const m of text.matchAll(re)) {
      const group = rule.capture ?? 0;
      const value = m[group];
      if (!value) continue;
      const [start, end] = m.indices[group];
      if (rule.validate && !rule.validate(value, m)) continue;
      let blocked = false;
      for (let i = start; i < end; i++) {
        if (taken[i]) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      taken.fill(1, start, end);
      if (rule.reserve) continue; // nur Bereich schützen, keinen Treffer melden
      hits.push({
        type: rule.type,
        value,
        start,
        end,
        source: 'regex',
        rank: rule.rank,
        score: 1,
      });
    }
  }

  return hits.sort((a, b) => a.start - b.start || a.end - b.end);
}
