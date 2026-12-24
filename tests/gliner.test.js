import { describe, it, expect } from 'vitest';
import { shiftHits, dedupeOverlap, hasWebGPU, MODEL_RANK } from '../src/core/gliner.js';

describe('shiftHits', () => {
  const text = 'Lorem ipsum dolor sit amet, Mario Rossi wohnt hier.';
  const at = text.indexOf('Mario Rossi');

  it('verschiebt fensterrelative Offsets in Originaltext-Koordinaten', () => {
    const hits = shiftHits([{ type: 'PERSON', value: 'Mario Rossi', start: 0, end: 11, score: 0.9 }], at, text);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ start: at, end: at + 11, source: 'gliner', rank: MODEL_RANK });
    expect(text.slice(hits[0].start, hits[0].end)).toBe('Mario Rossi');
  });

  it('setzt den Typ aus dem Label, wenn kein Typ geliefert wird', () => {
    const hits = shiftHits([{ label: 'person', value: 'Mario Rossi', start: 0, end: 11 }], at, text);
    expect(hits[0].type).toBe('PERSON');
  });

  it('vertraut dem Span, nicht dem gemeldeten Text', () => {
    const hits = shiftHits([{ type: 'PERSON', value: 'Mario', start: 0, end: 11 }], at, text);
    expect(hits[0].value).toBe('Mario Rossi');
  });

  it('verwirft leere oder invertierte Treffer', () => {
    expect(shiftHits([{ type: 'PERSON', value: '' }], 0, text)).toEqual([]);
    expect(shiftHits([{ type: 'PERSON', value: 'x', start: 10, end: 10 }], 0, text)).toEqual([]);
    expect(shiftHits(null, 0, text)).toEqual([]);
  });

  it('schneidet den Wert am Textrand nicht über die Länge hinaus', () => {
    const hits = shiftHits([{ type: 'PERSON', value: 'hier.', start: 46, end: 51 }], 0, text);
    expect(hits[0].value).toBe(text.slice(46, 51));
  });
});

describe('dedupeOverlap', () => {
  it('führt denselben Treffer aus zwei überlappenden Fenstern zusammen', () => {
    const hits = [
      { type: 'PERSON', value: 'Mario Rossi', start: 10, end: 21, score: 0.4 },
      { type: 'PERSON', value: 'Mario Rossi', start: 10, end: 21, score: 0.8 },
    ];
    const out = dedupeOverlap(hits);
    expect(out).toHaveLength(1);
    expect(out[0].score).toBe(0.8);
  });

  it('hält verschiedene Typen an derselben Stelle getrennt', () => {
    const hits = [
      { type: 'PERSON', value: 'Mario Rossi', start: 0, end: 11, score: 0.4 },
      { type: 'FIRMA', value: 'Rossi GmbH', start: 6, end: 16, score: 0.5 },
    ];
    expect(dedupeOverlap(hits)).toHaveLength(2);
  });

  it('erweitert den Span bei überlappendem, gleichartigem Treffer', () => {
    const out = dedupeOverlap([
      { type: 'ORT', value: 'Berlin', start: 0, end: 6, score: 0.3 },
      { type: 'ORT', value: 'Berlin Mitte', start: 0, end: 12, score: 0.9 },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].end).toBe(12);
  });
});

describe('hasWebGPU', () => {
  it('meldet ohne navigator.gpu false statt zu werfen', async () => {
    await expect(hasWebGPU()).resolves.toBe(false);
  });
});
