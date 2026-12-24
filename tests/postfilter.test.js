import { describe, it, expect } from 'vitest';
import { isNoiseSpan, filterNoiseHits } from '../src/core/postfilter.js';

const hit = (value) => ({ type: 'PERSON', value, start: 0, end: value.length, score: 0.4 });

describe('isNoiseSpan', () => {
  it('verwirft Anrede und Titel ohne Namen', () => {
    expect(isNoiseSpan('Frau Dr.')).toBe(true);
    expect(isNoiseSpan('Herr')).toBe(true);
    expect(isNoiseSpan('Sehr geehrte')).toBe(true);
    expect(isNoiseSpan('Mit freundlichen Grüßen')).toBe(true);
    expect(isNoiseSpan('Dr.')).toBe(true);
  });

  it('behält echte Entitäten', () => {
    expect(isNoiseSpan('Mario Rossi')).toBe(false);
    expect(isNoiseSpan('Anna Schmidt')).toBe(false);
    expect(isNoiseSpan('Dr. Anna Schmidt')).toBe(false);
    expect(isNoiseSpan('Muster GmbH')).toBe(false);
    expect(isNoiseSpan('Müller')).toBe(false);
  });

  it('verwirft leere oder rein symbolische Spans', () => {
    expect(isNoiseSpan('')).toBe(true);
    expect(isNoiseSpan('  ')).toBe(true);
    expect(isNoiseSpan('---')).toBe(true);
    // Ein einzelnes Zahlwort ist keine Entität; Beträge/Zahlen erkennt Lauf 1
    // präziser als das Modell.
    expect(isNoiseSpan('12')).toBe(true);
    expect(isNoiseSpan('1.234,56 €')).toBe(false);
  });

  it('prüft nur den ganzen Span, nicht einzelne Wörter', () => {
    // "und" ist ein Stoppwort, der Span ist trotzdem eine Firma.
    expect(isNoiseSpan('Schmidt und Partner')).toBe(false);
  });
});

describe('filterNoiseHits', () => {
  it('filtert aus einer Trefferliste nur die Rausch-Spans', () => {
    const kept = filterNoiseHits([
      hit('Frau Dr.'),
      hit('Mario Rossi'),
      hit('Sehr geehrte'),
      hit('Müller'),
    ]);
    expect(kept.map((h) => h.value)).toEqual(['Mario Rossi', 'Müller']);
  });

  it('kommt mit leerer Eingabe zurecht', () => {
    expect(filterNoiseHits([])).toEqual([]);
    expect(filterNoiseHits(null)).toEqual([]);
  });
});
