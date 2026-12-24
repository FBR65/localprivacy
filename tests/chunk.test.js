import { describe, it, expect } from 'vitest';
import { chunkText } from '../src/core/chunk.js';

describe('chunkText', () => {
  const text = Array.from({ length: 400 }, (_, i) => `Wort${i}`).join(' ');

  it('liefert bei kurzem Text genau einen Chunk', () => {
    const chunks = chunkText('Ein kurzer Satz.', { maxChars: 1000, overlapChars: 100 });
    expect(chunks).toHaveLength(1);
    expect(chunks[0].start).toBe(0);
    expect(chunks[0].text).toBe('Ein kurzer Satz.');
  });

  it('deckt den gesamten Text lückenlos ab', () => {
    const chunks = chunkText(text, { maxChars: 500, overlapChars: 100 });
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0].start).toBe(0);
    expect(chunks.at(-1).end).toBe(text.length);
    for (let i = 1; i < chunks.length; i++) {
      expect(chunks[i].start).toBeLessThanOrEqual(chunks[i - 1].end);
      expect(chunks[i].start).toBeGreaterThan(chunks[i - 1].start);
    }
  });

  it('hält die Maximallänge ein', () => {
    for (const c of chunkText(text, { maxChars: 300, overlapChars: 60 })) {
      expect(c.text.length).toBeLessThanOrEqual(300);
    }
  });

  it('schneidet nicht mitten im Wort', () => {
    for (const c of chunkText(text, { maxChars: 200, overlapChars: 40 })) {
      if (c.start > 0) expect(c.text.startsWith(' ')).toBe(false);
      expect(text.slice(c.start, c.end)).toBe(c.text);
    }
  });

  it('terminiert auch bei sehr kleinen Fenstern', () => {
    const short = 'a b c d e f g h i j k l';
    const chunks = chunkText(short, { maxChars: 5, overlapChars: 2 });
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.at(-1).end).toBe(short.length);
  });

  it('gibt für leeren Text nichts zurück', () => {
    expect(chunkText('', { maxChars: 100, overlapChars: 10 })).toEqual([]);
    expect(chunkText('   ', { maxChars: 100, overlapChars: 10 })).toEqual([]);
  });

  it('verhindert Endlosschleifen bei overlap >= maxChars', () => {
    const chunks = chunkText(text, { maxChars: 100, overlapChars: 500 });
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.at(-1).end).toBe(text.length);
  });
});
