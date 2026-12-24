import { describe, it, expect } from 'vitest';
import { pseudonymize } from '../src/core/pseudonymize.js';

const hit = (type, value, start, source = 'regex', rank = 3, score = 1) => ({
  type,
  value,
  start,
  end: start + value.length,
  source,
  rank,
  score,
});

describe('pseudonymize', () => {
  it('ersetzt Treffer durch fortlaufende Etiketten', () => {
    const text = 'Mario Rossi wohnt in Verona. Mario Rossi zahlt 45 €.';
    const hits = [hit('PERSON', 'Mario Rossi', 0), hit('BETRAG', '45 €', text.indexOf('45 €'))];
    const out = pseudonymize(text, hits);
    expect(out.text).toBe('[PERSON_01] wohnt in Verona. [PERSON_01] zahlt [BETRAG_01].');
    expect(out.mapping.get('PERSON_01').value).toBe('Mario Rossi');
    expect(out.mapping.get('BETRAG_01').value).toBe('45 €');
  });

  it('vergibt Etiketten in Textreihenfolge und zählt pro Typ', () => {
    const text = 'Herr Müller und Frau Meier, dann Herr Schmidt.';
    const hits = [
      hit('PERSON', 'Müller', text.indexOf('Müller')),
      hit('PERSON', 'Meier', text.indexOf('Meier')),
      hit('PERSON', 'Schmidt', text.indexOf('Schmidt')),
    ];
    const out = pseudonymize(text, hits);
    expect(out.text).toBe('Herr [PERSON_01] und Frau [PERSON_02], dann Herr [PERSON_03].');
  });

  it('ersetzt alle Vorkommen eines Werts, nicht nur den erkannten Span', () => {
    const text = 'Ruf Müller an. Müller hat zugesagt.';
    const out = pseudonymize(text, [hit('PERSON', 'Müller', text.indexOf('Müller'))]);
    expect(out.text).not.toContain('Müller');
    expect(out.text.match(/\[PERSON_01\]/g)).toHaveLength(2);
  });

  it('vergibt für denselben Wert nur ein Etikett, auch bei mehreren Treffern', () => {
    const text = 'Müller klagt. Später ruft Müller erneut an.';
    const hits = [
      hit('PERSON', 'Müller', 0),
      hit('PERSON', 'Müller', text.indexOf('Müller', 5)),
    ];
    const out = pseudonymize(text, hits);
    expect(out.text).toBe('[PERSON_01] klagt. Später ruft [PERSON_01] erneut an.');
    expect(out.mapping.size).toBe(1);
    expect(out.entries).toHaveLength(1);
  });

  it('vermeidet Kollisionen mit bereits vorhandenen Etiketten', () => {
    const text = 'Siehe [PERSON_01] im Anhang. Herr Müller klagt.';
    const out = pseudonymize(text, [hit('PERSON', 'Müller', text.indexOf('Müller'))]);
    expect(out.text).toBe('Siehe [PERSON_01] im Anhang. Herr [PERSON_02] klagt.');
    expect(out.mapping.has('PERSON_01')).toBe(false);
  });

  it('respektiert Wortgrenzen bei einsymboligen Werten', () => {
    const text = 'Das Projekt RosaBlu gehört Rosa.';
    const out = pseudonymize(text, [hit('DATO', 'Rosa', text.indexOf('Rosa.') )]);
    expect(out.text).toContain('RosaBlu');
    expect(out.text).toContain('[DATO_01]');
  });

  it('behandelt Regex-Metazeichen im Wert korrekt', () => {
    const text = 'Die Muster & Co. GmbH (Muster & Co. GmbH) zahlt.';
    const out = pseudonymize(text, [hit('FIRMA', 'Muster & Co. GmbH', text.indexOf('Muster'))]);
    expect(out.text).toBe('Die [FIRMA_01] ([FIRMA_01]) zahlt.');
  });

  it('verschluckt sich nicht an Werten mit Klammern und Punkten', () => {
    const text = 'Nr. (2026) 0042/AB-1 ist offen.';
    const out = pseudonymize(text, [hit('AKTENZEICHEN', '(2026) 0042/AB-1', text.indexOf('('))]);
    expect(out.text).toBe('Nr. [AKTENZEICHEN_01] ist offen.');
  });

  it('liefert für ein gegebenes Mapping die Anzahl der Ersetzungen', () => {
    const text = 'Müller, Müller, Müller';
    const out = pseudonymize(text, [hit('PERSON', 'Müller', 0)]);
    expect(out.text).toBe('[PERSON_01], [PERSON_01], [PERSON_01]');
    expect(out.entries[0].occurrences).toBe(3);
  });

  it('verarbeitet überlappende Treffer defensiv (höchster Rang zuerst)', () => {
    const text = 'Konto DE89 3704 0044 0532 0130 00';
    const hits = [
      hit('BETRAG', '3704 0044 0532 0130 00', text.indexOf('3704'), 'gliner', 1, 0.4),
      hit('IBAN', 'DE89 3704 0044 0532 0130 00', text.indexOf('DE89'), 'regex', 3),
    ];
    const out = pseudonymize(text, hits);
    expect(out.text).toBe('Konto [IBAN_01]');
  });

  it('lässt Text ohne Treffer unverändert', () => {
    const text = 'Nichts zu schützen.';
    const out = pseudonymize(text, []);
    expect(out.text).toBe(text);
    expect(out.mapping.size).toBe(0);
  });
});
