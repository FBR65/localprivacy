import { describe, it, expect } from 'vitest';
import { mergeHits } from '../src/core/merge.js';

const hit = (type, value, start, source = 'regex', rank = 3, score = 1) => ({
  type,
  value,
  start,
  end: start + value.length,
  source,
  rank,
  score,
});

describe('mergeHits — Vereinigung (Anforderung 3)', () => {
  it('behält Treffer, die nur ein Lauf findet', () => {
    const regex = [hit('EMAIL', 'a@b.de', 0, 'regex')];
    const model = [hit('PERSON', 'Anna Schmidt', 20, 'gliner', 2, 0.91)];
    const merged = mergeHits([
      { name: 'regex', hits: regex },
      { name: 'gliner', hits: model },
    ]);
    expect(merged).toHaveLength(2);
    expect(merged.map((m) => m.type)).toEqual(['EMAIL', 'PERSON']);
    expect(merged[0].sources).toEqual(['regex']);
    expect(merged[1].sources).toEqual(['gliner']);
  });

  it('erkennt den Mehrwert beider Läufe: gleiche Stelle, unterschiedliche Treffer', () => {
    const text = 'Mario Rossi, Rossi Immobiliare S.r.l.';
    const regex = [hit('FIRMA', 'Rossi Immobiliare S.r.l.', 13, 'regex')];
    const model = [hit('PERSON', 'Mario Rossi', 0, 'gliner', 2, 0.93)];
    const merged = mergeHits([
      { name: 'regex', hits: regex },
      { name: 'gliner', hits: model },
    ]);
    expect(merged.map((m) => m.value)).toEqual(['Mario Rossi', 'Rossi Immobiliare S.r.l.']);
  });
});

describe('mergeHits — Überlappungsauflösung', () => {
  it('verschmilzt verschachtelte Treffer und bevorzugt den höheren Rang', () => {
    const regex = [hit('EMAIL', 'mario.rossi@example.org', 10, 'regex', 3)];
    const model = [hit('PERSON', 'mario rossi', 10, 'gliner', 2, 0.8)];
    const merged = mergeHits([
      { name: 'regex', hits: regex },
      { name: 'gliner', hits: model },
    ]);
    expect(merged).toHaveLength(1);
    const m = merged[0];
    expect(m.type).toBe('EMAIL');
    expect([m.start, m.end]).toEqual([10, 33]);
    expect(m.sources.sort()).toEqual(['gliner', 'regex']);
    expect(m.labels.sort()).toEqual(['EMAIL', 'PERSON']);
  });

  it('verschmilzt teilweise überlappende Treffer zu einem Span', () => {
    const a = [hit('PERSON', 'Mario Rossi', 0, 'gliner', 2, 0.7)];
    const b = [hit('FIRMA', 'Rossi GmbH', 6, 'regex', 3)];
    const merged = mergeHits([
      { name: 'gliner', hits: a },
      { name: 'regex', hits: b },
    ]);
    expect(merged).toHaveLength(1);
    expect([merged[0].start, merged[0].end]).toEqual([0, 16]);
    expect(merged[0].labels.sort()).toEqual(['FIRMA', 'PERSON']);
    expect(merged[0].sources.sort()).toEqual(['gliner', 'regex']);
  });

  it('bevorzugt bei gleichem Rang den längeren Span', () => {
    const a = [hit('PERSON', 'Rossi', 6, 'gliner', 2, 0.6)];
    const b = [hit('PERSON', 'Mario Rossi', 0, 'gliner', 2, 0.9)];
    const merged = mergeHits([
      { name: 'gliner', hits: a },
      { name: 'gliner', hits: b },
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0].value).toBe('Mario Rossi');
    expect(merged[0].score).toBeCloseTo(0.9);
  });

  it('bevorzugt bei gleichem Rang den längeren Span, auch wenn er später beginnt', () => {
    const kurz = [hit('PERSON', 'Anna', 0, 'gliner', 2, 0.9)];
    const lang = [hit('FIRMA', 'Anna Schmidt GmbH', 2, 'gliner', 2, 0.4)];
    const merged = mergeHits([
      { name: 'gliner', hits: kurz },
      { name: 'gliner', hits: lang },
    ]);
    expect(merged).toHaveLength(1);
    // Der längere Span bestimmt den Typ, nicht der zuerst sortierte.
    expect(merged[0].type).toBe('FIRMA');
    expect([merged[0].start, merged[0].end]).toEqual([0, 19]);
  });

  it('hält benachbarte, nicht überlappende Treffer getrennt', () => {
    const a = [hit('PERSON', 'Anna', 0, 'gliner', 2)];
    const b = [hit('PERSON', 'Bert', 5, 'gliner', 2)];
    const merged = mergeHits([
      { name: 'a', hits: a },
      { name: 'b', hits: b },
    ]);
    expect(merged).toHaveLength(2);
  });

  it('liefert immer sortierte und überlappungsfreie Treffer', () => {
    const text = 'Anna Schmidt von der Muster GmbH in Musterstraße 12, 10115 Berlin';
    const at = (v) => text.indexOf(v);
    const layers = [
      {
        name: 'regex',
        hits: [
          hit('FIRMA', 'Muster GmbH', at('Muster GmbH'), 'regex'),
          hit('ADRESSE', 'Musterstraße 12', at('Musterstraße 12'), 'regex'),
        ],
      },
      {
        name: 'gliner',
        hits: [
          hit('PERSON', 'Anna Schmidt', at('Anna Schmidt'), 'gliner', 2, 0.95),
          hit('LUOGO', 'Berlin', at('Berlin'), 'gliner', 2, 0.8),
        ],
      },
    ];
    const merged = mergeHits(layers);
    for (let i = 1; i < merged.length; i++) {
      expect(merged[i].start).toBeGreaterThanOrEqual(merged[i - 1].end);
    }
    for (const m of merged) expect(text.slice(m.start, m.end)).toBe(m.value);
  });

  it('kommt mit leeren Lagen zurecht', () => {
    expect(mergeHits([])).toEqual([]);
    expect(mergeHits([{ name: 'regex', hits: [] }])).toEqual([]);
  });
});
