import { describe, it, expect } from 'vitest';
import { scanDeterministic } from '../src/core/rules.js';
import { ibanValid, deVatIdValid } from '../src/core/checksums.js';

const values = (hits) => hits.map((h) => h.value);
const types = (hits) => hits.map((h) => h.type);

describe('checksums', () => {
  it('akzeptiert eine gültige IBAN und verwirft eine falsche Prüfsumme', () => {
    expect(ibanValid('DE89370400440532013000')).toBe(true);
    expect(ibanValid('DE89 3704 0044 0532 0130 00')).toBe(true);
    expect(ibanValid('DE89370400440532013001')).toBe(false);
  });

  it('prüft die deutsche USt-IdNr. nach ISO 7064 MOD 11,10', () => {
    expect(deVatIdValid('136695976')).toBe(true);
    expect(deVatIdValid('136695977')).toBe(false);
  });
});

describe('scanDeterministic — strukturierte Identifikatoren', () => {
  it('erkennt eine IBAN nur mit gültiger Prüfsumme', () => {
    const ok = scanDeterministic('Konto: DE89 3704 0044 0532 0130 00 (Sparkasse)');
    expect(types(ok)).toContain('IBAN');
    expect(values(ok)).toContain('DE89 3704 0044 0532 0130 00');

    const bad = scanDeterministic('Konto: DE89 3704 0044 0532 0130 01 (Sparkasse)');
    expect(types(bad)).not.toContain('IBAN');
  });

  it('zerschneidet eine IBAN mit falscher Prüfsumme nicht in Fragmente', () => {
    // Regression: vor der Reservierung IBAN-förmiger Zeichenketten griff TELEFON
    // in "DE89 3704 0044 0532 0130 01" und ließ "DE89 3704" im Klartext stehen.
    const text = 'Konto DE89 3704 0044 0532 0130 01 und DE89 3704 0044 0532 0130 00.';
    const hits = scanDeterministic(text);
    expect(hits.map((h) => h.type)).toEqual(['IBAN']);
    expect(hits[0].value).toBe('DE89 3704 0044 0532 0130 00');
  });

  it('erkennt E-Mail-Adressen', () => {
    expect(values(scanDeterministic('Mail an mario.rossi@example.org bitte'))).toContain(
      'mario.rossi@example.org',
    );
  });

  it('erkennt deutsche und internationale Telefonnummern', () => {
    expect(types(scanDeterministic('Ruf mich an: +49 30 1234567'))).toContain('TELEFON');
    expect(types(scanDeterministic('Tel. (030) 1234567'))).toContain('TELEFON');
  });

  it('erkennt Beträge in beiden Schreibweisen', () => {
    const a = values(scanDeterministic('Gehalt 2.500,00 € monatlich'));
    expect(a.some((v) => v.includes('2.500,00'))).toBe(true);
    const b = values(scanDeterministic('Der Rabatt beträgt 45 euro netto'));
    expect(b.some((v) => v.toLowerCase().includes('45 euro'))).toBe(true);
  });

  it('erkennt Aktenzeichen und Katalognummern', () => {
    expect(types(scanDeterministic('Az. 12 C 345/26 beim Gericht'))).toContain('AKTENZEICHEN');
    expect(types(scanDeterministic('siehe Ref-2026-0042 im Vorgang'))).toContain('AKTENZEICHEN');
    expect(values(scanDeterministic('Kundennummer: K-88231'))).toContain('K-88231');
  });

  it('beendet ein Aktenzeichen am Ende des Werts, nicht am Satzende', () => {
    // Regression: mit dem i-Flag wurde "12 C 345/26 und betrifft die" erfasst.
    const text = 'Der Vorgang läuft unter Az. 12 C 345/26 und betrifft die Muster GmbH.';
    const az = scanDeterministic(text).find((h) => h.type === 'AKTENZEICHEN');
    expect(az.value).toBe('12 C 345/26');
  });

  it('erkennt auch kleingeschriebene Anker', () => {
    expect(types(scanDeterministic('siehe az. 12 C 345/26'))).toContain('AKTENZEICHEN');
    expect(values(scanDeterministic('ref. 2026-0042'))).toContain('2026-0042');
  });

  it('erkennt Straßenadressen mit Hausnummer und PLZ', () => {
    const hits = scanDeterministic('Lieferung an die Musterstraße 12, 10115 Berlin.');
    expect(types(hits)).toContain('ADRESSE');
    const addr = hits.find((h) => h.type === 'ADRESSE');
    expect(addr.value).toMatch(/Musterstraße 12/);
    expect(addr.value).toMatch(/10115 Berlin/);
  });

  it('erkennt Firmen über ihre Rechtsform', () => {
    expect(values(scanDeterministic('Die Muster GmbH zahlt'))).toContain('Muster GmbH');
    expect(values(scanDeterministic('Die Rossi S.r.l. zahlt'))).toContain('Rossi S.r.l.');
  });

  it('nimmt den Satzpunkt nicht in die Firmierung auf', () => {
    const text = 'Die Muster GmbH. Die Rossi S.r.l.';
    const firmen = scanDeterministic(text).filter((h) => h.type === 'FIRMA');
    expect(firmen.map((h) => h.value)).toEqual(['Muster GmbH', 'Rossi S.r.l.']);
  });

  it('lässt eine Firmenbezeichnung nicht über Zeilenumbrüche laufen', () => {
    const text = 'Mit freundlichen Grüßen\nMario Rossi\nRossi Immobiliare S.r.l.';
    expect(values(scanDeterministic(text))).toContain('Rossi Immobiliare S.r.l.');
  });

  it('verlangt bei Katalognummern eine Ziffer im Wert', () => {
    const hits = scanDeterministic('Unsere Kundennummer lautet K-88231.');
    expect(values(hits)).toContain('K-88231');
    expect(values(hits)).not.toContain('lautet');
  });
});

describe('scanDeterministic — Namen nur mit Anker', () => {
  it('erkennt Namen nach Anrede und Titel', () => {
    expect(values(scanDeterministic('Herr Müller hat angerufen'))).toContain('Müller');
    const hits = scanDeterministic('Frau Dr. Anna Schmidt war da');
    expect(values(hits)).toContain('Anna Schmidt');
  });

  it('erkennt einen Titel nicht als Namen, wenn kein Name folgt', () => {
    expect(types(scanDeterministic('Sehr geehrte Frau Dr.'))).not.toContain('PERSON');
    expect(types(scanDeterministic('Sehr geehrter Herr Prof.'))).not.toContain('PERSON');
    expect(types(scanDeterministic('Frau Dr. [PERSON_01] sagte'))).not.toContain('PERSON');
  });

  it('rät keine Namen ohne Anker (kein False Positive bei Großschreibung)', () => {
    const hits = scanDeterministic('Der Vertrag wurde gestern in Berlin geschlossen.');
    expect(types(hits)).not.toContain('PERSON');
  });
});

describe('scanDeterministic — Plausibilität und Invarianten', () => {
  it('akzeptiert plausible Daten und verwirft unplausible', () => {
    expect(types(scanDeterministic('am 24.12.2026 unterschrieben'))).toContain('DATUM');
    expect(types(scanDeterministic('am 32.12.2026 unterschrieben'))).not.toContain('DATUM');
    expect(types(scanDeterministic('am 31.02.2026 unterschrieben'))).not.toContain('DATUM');
  });

  it('liefert für jeden Treffer exakte Offsets', () => {
    const text =
      'Herr Müller, Muster GmbH, Musterstraße 12, 10115 Berlin, mario.rossi@example.org, ' +
      'Konto DE89 3704 0044 0532 0130 00, Az. 12 C 345/26, Betrag 2.500,00 €, am 24.12.2026.';
    const hits = scanDeterministic(text);
    expect(hits.length).toBeGreaterThan(5);
    for (const h of hits) {
      expect(text.slice(h.start, h.end)).toBe(h.value);
      expect(h.source).toBe('regex');
      expect(typeof h.rank).toBe('number');
    }
  });

  it('liefert sortierte, überlappungsfreie Treffer', () => {
    const text =
      'Frau Dr. Anna Schmidt von der Muster GmbH, Musterstraße 12, 10115 Berlin, ' +
      'erreichbar unter +49 30 1234567, Az. 12 C 345/26.';
    const hits = scanDeterministic(text);
    for (let i = 1; i < hits.length; i++) {
      expect(hits[i].start).toBeGreaterThanOrEqual(hits[i - 1].end);
    }
  });

  it('erzeugt für unkritischen Text keine Treffer', () => {
    expect(scanDeterministic('Der Vertrag wurde gestern geschlossen.')).toEqual([]);
    expect(scanDeterministic('')).toEqual([]);
  });
});
