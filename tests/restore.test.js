import { describe, it, expect } from 'vitest';
import { pseudonymize } from '../src/core/pseudonymize.js';
import { restore, canonicalizeTags } from '../src/core/restore.js';
import { scanDeterministic } from '../src/core/rules.js';

describe('restore', () => {
  it('stellt den Originaltext exakt wieder her (Roundtrip)', () => {
    const text =
      'Herr Müller von der Muster GmbH, Musterstraße 12, 10115 Berlin, ' +
      'mario.rossi@example.org, Konto DE89 3704 0044 0532 0130 00, 2.500,00 €, am 24.12.2026.';
    const hits = scanDeterministic(text);
    const pseudo = pseudonymize(text, hits);
    expect(pseudo.text).not.toBe(text);

    const back = restore(pseudo.text, pseudo.mapping);
    expect(back.text).toBe(text);
    expect(back.unknown).toBe(0);
  });

  it('lässt unbekannte Etiketten stehen und zählt sie', () => {
    const mapping = new Map([['PERSON_01', { value: 'Müller', type: 'PERSON' }]]);
    const out = restore('Hallo [PERSON_01], hier ist [PERSON_09].', mapping);
    expect(out.text).toBe('Hallo Müller, hier ist [PERSON_09].');
    expect(out.unknown).toBe(1);
    expect(out.replaced).toBe(1);
  });

  it('repariert verstümmelte Etiketten, wenn das Ziel im Mapping existiert', () => {
    const mapping = new Map([
      ['PERSON_01', { value: 'Müller', type: 'PERSON' }],
      ['BETRAG_01', { value: '45 €', type: 'BETRAG' }],
    ]);
    const repaired = canonicalizeTags(
      'Hallo [PERSON 01], (person_01) und [ person-01 ] sowie [PERSONA 01].',
      mapping,
    );
    expect(repaired.text).toBe(
      'Hallo [PERSON_01], [PERSON_01] und [PERSON_01] sowie [PERSON_01].',
    );
    expect(repaired.fixed).toBe(4);
    expect(restore(repaired.text, mapping).text).toBe(
      'Hallo Müller, Müller und Müller sowie Müller.',
    );
  });

  it('lässt nicht reparierbare Etiketten unangetastet', () => {
    const mapping = new Map([['PERSON_01', { value: 'Müller', type: 'PERSON' }]]);
    const repaired = canonicalizeTags('Bleibt [PERSON_99] und [FREMD_01].', mapping);
    expect(repaired.text).toBe('Bleibt [PERSON_99] und [FREMD_01].');
    expect(repaired.fixed).toBe(0);
  });
});
