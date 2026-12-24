import { describe, it, expect } from 'vitest';
import { runPipeline } from '../src/core/pipeline.js';
import { shiftHits } from '../src/core/gliner.js';

/** Fake-Detektor: findet die vorgegebenen Werte und liefert Originaltext-Offsets. */
function fakeDetector(findings) {
  return {
    async detect(text) {
      const out = [];
      for (const f of findings) {
        let i = text.indexOf(f.value);
        while (i !== -1) {
          out.push({ ...f, start: i, end: i + f.value.length, source: 'gliner', rank: 2 });
          i = text.indexOf(f.value, i + 1);
        }
      }
      return out;
    },
    async dispose() {},
  };
}

describe('runPipeline — beide Läufe auf dem Originaltext', () => {
  it('führt deterministische und Modell-Treffer zusammen', async () => {
    const text =
      'Mario Rossi wohnt in Verona und arbeitet bei der Muster GmbH, Musterstraße 12, 10115 Berlin.';
    const model = fakeDetector([
      { type: 'PERSON', value: 'Mario Rossi', score: 0.96 },
      { type: 'ORT', value: 'Verona', score: 0.88 },
    ]);
    const res = await runPipeline(text, { model, entities: ['person'], threshold: 0.5 });

    expect(res.regexHits.length).toBeGreaterThan(0);
    expect(res.modelHits.length).toBe(2);
    expect(res.merged.length).toBeGreaterThan(res.regexHits.length);

    // "Mario Rossi" und "Verona" findet nur das Modell
    const onlyModel = res.merged.filter((m) => m.sources.join() === 'gliner');
    expect(onlyModel.map((m) => m.value).sort()).toEqual(['Mario Rossi', 'Verona']);

    // "Muster GmbH" findet nur die Regel-Schicht
    const onlyRegex = res.merged.filter((m) => m.sources.join() === 'regex');
    expect(onlyRegex.map((m) => m.value)).toContain('Muster GmbH');

    for (const m of res.merged) expect(text.slice(m.start, m.end)).toBe(m.value);
  });

  it('verschiebt Fenster-Offsets korrekt in Originaltext-Koordinaten', () => {
    const hits = shiftHits(
      [{ type: 'PERSON', value: 'Müller', score: 0.9 }],
      40,
      'x'.repeat(40) + 'Müller',
    );
    expect(hits[0]).toMatchObject({ start: 40, end: 46, source: 'gliner' });
  });

  it('läuft weiter, wenn das Modell ausfällt', async () => {
    const text = 'Herr Müller, Muster GmbH.';
    const failing = {
      async detect() {
        throw new Error('WebGPU nicht verfügbar');
      },
      async dispose() {},
    };
    const res = await runPipeline(text, { model: failing, entities: ['person'] });
    expect(res.modelHits).toEqual([]);
    expect(res.errors.join(' ')).toMatch(/WebGPU/);
    expect(res.merged.length).toBe(res.regexHits.length);
    expect(res.merged.map((m) => m.type)).toContain('FIRMA');
  });

  it('meldet den Mehrwert beider Schichten als Statistik', async () => {
    const text = 'Mario Rossi arbeitet bei der Muster GmbH.';
    const model = fakeDetector([{ type: 'PERSON', value: 'Mario Rossi', score: 0.95 }]);
    const res = await runPipeline(text, { model, entities: ['person'] });
    expect(res.stats.regex).toBe(res.regexHits.length);
    expect(res.stats.model).toBe(1);
    expect(res.stats.merged).toBe(res.merged.length);
    expect(res.stats.onlyModel).toBe(1);
    expect(res.stats.onlyRegex).toBe(1);
    expect(res.stats.both).toBe(0);
  });
});
