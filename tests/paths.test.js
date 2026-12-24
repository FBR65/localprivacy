import { describe, it, expect } from 'vitest';
import { resolveTarget, mimeOf, DATA_MOUNTS } from '../src/core/paths.js';

const opts = {
  dist: '/app/dist',
  mounts: [
    { prefix: '/models/', root: '/app/data/models' },
    { prefix: '/ort/', root: '/app/data/ort' },
    { prefix: '/pdfjs/', root: '/app/data/pdfjs' },
  ],
};

describe('resolveTarget', () => {
  it('liefert index.html für die Wurzel', () => {
    expect(resolveTarget('/', opts)).toMatchObject({ ok: true, file: '/app/dist/index.html' });
  });

  it('liefert Build-Dateien aus dist', () => {
    expect(resolveTarget('/assets/app.js', opts)).toMatchObject({
      ok: true,
      file: '/app/dist/assets/app.js',
      mount: null,
    });
  });

  it('bildet die Datenverzeichnisse unter ihren Präfixen ab', () => {
    expect(resolveTarget('/models/index.json', opts)).toMatchObject({
      ok: true,
      file: '/app/data/models/index.json',
    });
    expect(resolveTarget('/ort/ort-wasm.wasm', opts)).toMatchObject({
      ok: true,
      file: '/app/data/ort/ort-wasm.wasm',
    });
  });

  it('ignoriert Query und Fragment', () => {
    expect(resolveTarget('/models/index.json?v=2', opts)).toMatchObject({
      file: '/app/data/models/index.json',
    });
  });

  it('weist Pfad-Ausbrüche ab', () => {
    for (const url of [
      '/../etc/passwd',
      '/../../../../etc/passwd',
      '/models/../../etc/passwd',
      '/models/%2e%2e%2f%2e%2e%2fetc/passwd',
      '/assets/../../../etc/shadow',
    ]) {
      expect(resolveTarget(url, opts)).toMatchObject({ ok: false, reason: 'forbidden' });
    }
  });

  it('weist Backslashes und kaputte Kodierung ab', () => {
    expect(resolveTarget('/models/..%5C..%5Cetc', opts).ok).toBe(false);
    expect(resolveTarget('/%zz', opts).ok).toBe(false);
  });

  it('lässt Punkte im Dateinamen zu', () => {
    expect(resolveTarget('/assets/app.min.js.map', opts)).toMatchObject({ ok: true });
  });
});

describe('mimeOf', () => {
  it('liefert WASM als application/wasm (nötig für Streaming-Compile)', () => {
    expect(mimeOf('/x/ort.wasm')).toBe('application/wasm');
  });

  it('kennt die ausgelieferten Typen', () => {
    expect(mimeOf('a.html')).toMatch(/text\/html/);
    expect(mimeOf('a.mjs')).toMatch(/javascript/);
    expect(mimeOf('a.onnx')).toBe('application/octet-stream');
    expect(mimeOf('a.unbekannt')).toBe('application/octet-stream');
  });
});

describe('DATA_MOUNTS', () => {
  it('enthält die drei Präfixe, die die Oberfläche erwartet', () => {
    expect(DATA_MOUNTS.map((m) => m.prefix)).toEqual(['/models/', '/ort/', '/pdfjs/']);
  });
});
