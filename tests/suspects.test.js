import { describe, it, expect } from 'vitest';
import { scanSuspects, SUSPECT_TYPES } from '../src/core/suspects.js';
import { scanDeterministic } from '../src/core/rules.js';
import { pseudonymize } from '../src/core/pseudonymize.js';

const values = (list) => list.map((s) => s.value);
const types = (list) => list.map((s) => s.type);

describe('scanSuspects — knapp verfehlte Prüfungen', () => {
  it('meldet eine IBAN mit falscher Prüfsumme als Verdacht', () => {
    const text = 'Konto DE89 3704 0044 0532 0130 01 bitte prüfen';
    const suspects = scanSuspects(text);
    expect(types(suspects)).toContain('IBAN');
    expect(values(suspects)).toContain('DE89 3704 0044 0532 0130 01');
    expect(suspects[0].reason).toMatch(/Prüfsumme/);
    expect(text.slice(suspects[0].start, suspects[0].end)).toBe(suspects[0].value);
  });

  it('erkennt den OCR-Fall: Ziffer verloren, Leerzeichen weg', () => {
    // Aus dem PaddleOCR-Spike: statt "0532 0130 00" kam "053201300" (9 statt 10 Stellen).
    const text = 'DE89 3704 0044 053201300 is zum 31.03.2027 zurueckgezahlt.';
    expect(values(scanSuspects(text))).toContain('DE89 3704 0044 053201300');
  });

  it('meldet eine USt-IdNr. mit falscher Prüfziffer', () => {
    const suspects = scanSuspects('USt-IdNr. DE136695977 des Vermieters');
    expect(types(suspects)).toContain('USTID');
    expect(suspects[0].reason).toMatch(/7064/);
  });

  it('meldet ein unmögliches Datum', () => {
    const suspects = scanSuspects('fällig am 31.02.2026');
    expect(types(suspects)).toContain('DATUM');
    expect(suspects[0].value).toBe('31.02.2026');
  });
});

describe('scanSuspects — kein Rauschen', () => {
  it('meldet nichts für gültige Daten', () => {
    expect(scanSuspects('Konto DE89 3704 0044 0532 0130 00 vom 24.12.2026')).toEqual([]);
  });

  it('meldet nichts für normalen Text mit Zahlen', () => {
    expect(scanSuspects('Der Vertrag kostet 2.500,00 € und läuft 3 Jahre.')).toEqual([]);
    expect(scanSuspects('')).toEqual([]);
    expect(scanSuspects('   ')).toEqual([]);
  });

  it('schweigt, wenn ein Treffer den Verdacht vollständig abdeckt', () => {
    const text = 'Konto DE89 3704 0044 0532 0130 01 Ende';
    const suspect = scanSuspects(text)[0];
    expect(suspect.value).toBe('DE89 3704 0044 0532 0130 01');

    // Vollständig abgedeckt → erledigt, kein Verdacht mehr.
    expect(scanSuspects(text, [{ start: suspect.start, end: suspect.end }])).toEqual([]);
    // Nur teilweise abgedeckt → weiterhin melden; dort bleibt ein Rest sichtbar.
    expect(
      scanSuspects(text, [{ start: suspect.start, end: suspect.start + 9 }]),
    ).toHaveLength(1);
  });

  it('meldet einen Verdacht nicht doppelt, auch wenn zwei Regeln passen', () => {
    const text = 'DE136695977';
    const suspects = scanSuspects(text);
    expect(suspects).toHaveLength(1);
  });

  it('liefert sortierte, überlappungsfreie Verdachtsstellen', () => {
    const text = 'DE89 3704 0044 0532 0130 01 dann 31.02.2026 und DE136695977';
    const suspects = scanSuspects(text);
    expect(suspects.length).toBe(3);
    for (let i = 1; i < suspects.length; i++) {
      expect(suspects[i].start).toBeGreaterThanOrEqual(suspects[i - 1].end);
      expect(text.slice(suspects[i].start, suspects[i].end)).toBe(suspects[i].value);
    }
  });
});

describe('scanSuspects — Zusammenspiel mit der Pseudonymisierung', () => {
  it('findet im pseudonymisierten Text, was durchgefallen ist', () => {
    const text = 'Konto DE89 3704 0044 0532 0130 01 und DE89 3704 0044 0532 0130 00.';
    const hits = scanDeterministic(text);
    expect(hits).toHaveLength(1); // nur die gültige IBAN, keine Telefon-Zerstückelung

    const pseudo = pseudonymize(text, hits);
    expect(pseudo.text).toContain('[IBAN_01]');
    // Die kaputte IBAN steht vollständig im Klartext — und genau das meldet die Zweitprüfung.
    expect(pseudo.text).toContain('DE89 3704 0044 0532 0130 01');
    const suspects = scanSuspects(pseudo.text);
    expect(values(suspects)).toContain('DE89 3704 0044 0532 0130 01');
  });
});

describe('SUSPECT_TYPES', () => {
  it('umfasst die Typen mit echter Prüfung', () => {
    expect(SUSPECT_TYPES).toEqual(['IBAN', 'USTID', 'DATUM']);
  });
});
