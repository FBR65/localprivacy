import { describe, it, expect } from 'vitest';
import { segmentText } from '../src/core/chunk.js';

const text = `Betreff: Kündigung – Az. 12 C 345/26

Sehr geehrte Frau Dr. Anna Schmidt,

die Mietsicherheit beträgt 2.500,00 € und wird zum 31.03.2027 fällig.

Mit freundlichen Grüßen
Mario Rossi`;

describe('segmentText', () => {
  it('zerlegt an Satzenden und Zeilen', () => {
    const segs = segmentText(text);
    expect(segs.length).toBeGreaterThan(3);
    expect(segs.map((s) => s.text.trim())).toContain('Mario Rossi');
    expect(segs.some((s) => s.text.includes('31.03.2027'))).toBe(true);
  });

  it('liefert exakte Offsets und überlappt nicht', () => {
    const segs = segmentText(text);
    for (const s of segs) expect(text.slice(s.start, s.end)).toBe(s.text);
    for (let i = 1; i < segs.length; i++) {
      expect(segs[i].start).toBeGreaterThanOrEqual(segs[i - 1].end);
    }
  });

  it('verliert keinen sichtbaren Text', () => {
    const segs = segmentText(text);
    const covered = segs.map((s) => s.text).join('');
    const stripped = (s) => s.replace(/\s+/g, '');
    expect(stripped(covered)).toContain('MarioRossi');
    expect(stripped(covered)).toContain('2.500,00€');
    expect(stripped(covered).length).toBeGreaterThan(stripped(text).length - 5);
  });

  it('trennt nicht an Dezimalpunkten oder Tausendertrennern', () => {
    const segs = segmentText('Es kostet 2.500,00 € am 31.03.2027.');
    expect(segs).toHaveLength(1);
  });

  it('zerlegt einen überlangen Satz ohne Satzzeichen nach', () => {
    const long = Array.from({ length: 200 }, (_, i) => `Wort${i}`).join(' ');
    const segs = segmentText(long, { maxChars: 200 });
    expect(segs.length).toBeGreaterThan(1);
    for (const s of segs) expect(s.text.length).toBeLessThanOrEqual(200);
    expect(segs.at(-1).end).toBe(long.length);
  });

  it('gibt für leeren Text nichts zurück', () => {
    expect(segmentText('')).toEqual([]);
    expect(segmentText('   \n  ')).toEqual([]);
  });
});
