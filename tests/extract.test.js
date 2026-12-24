// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { readFile } from 'node:fs/promises';
import {
  kindOf,
  readZipEntry,
  docxXmlToText,
  extractText,
  MAX_BYTES,
} from '../src/core/extract.js';

const DOCX = 'tests/fixtures/kuendigung.docx';

async function fileLike(path, name = path.split('/').pop(), sizeOverride) {
  const buf = await readFile(path);
  return {
    name,
    size: sizeOverride ?? buf.byteLength,
    arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    text: async () => buf.toString('utf8'),
  };
}

describe('kindOf', () => {
  it('erkennt die unterstützten Formate', () => {
    expect(kindOf('a.txt')).toBe('txt');
    expect(kindOf('a.DOCX')).toBe('docx');
    expect(kindOf('rechnung.pdf')).toBe('pdf');
    expect(kindOf('archiv.zip')).toBe(null);
    expect(kindOf('ohne-endung')).toBe(null);
  });
});

describe('readZipEntry', () => {
  it('liest word/document.xml aus einer DOCX-Datei', async () => {
    const buf = await readFile(DOCX);
    const xml = await readZipEntry(new Uint8Array(buf), 'word/document.xml');
    const text = new TextDecoder().decode(xml);
    expect(text).toContain('<w:document');
    expect(text).toContain('Mario Rossi');
  });

  it('wirft bei fehlendem Eintrag', async () => {
    const buf = await readFile(DOCX);
    await expect(readZipEntry(new Uint8Array(buf), 'word/styles.xml')).rejects.toThrow();
  });

  it('wirft bei fehlendem ZIP-Verzeichnis', async () => {
    await expect(readZipEntry(new Uint8Array([1, 2, 3, 4]), 'x')).rejects.toThrow();
  });
});

/** Minimaler ZIP-Builder für Negativtests (ein Eintrag, wählbare Methode). */
function zipWith({ name = 'word/document.xml', data = '<x/>', method = 0 } = {}) {
  const nameBuf = Buffer.from(name, 'utf8');
  const body = Buffer.from(data, 'utf8');
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(method, 8);
  local.writeUInt32LE(body.length, 18);
  local.writeUInt32LE(body.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  const entry = Buffer.concat([local, nameBuf, body]);

  const cd = Buffer.alloc(46);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(method, 10);
  cd.writeUInt32LE(body.length, 20);
  cd.writeUInt32LE(body.length, 24);
  cd.writeUInt16LE(nameBuf.length, 28);
  cd.writeUInt32LE(0, 42);
  const central = Buffer.concat([cd, nameBuf]);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length, 12);
  eocd.writeUInt32LE(entry.length, 16);

  return new Uint8Array(Buffer.concat([entry, central, eocd]));
}

describe('readZipEntry — Negativfälle', () => {
  it('lehnt nicht unterstützte Kompressionsverfahren ab', async () => {
    await expect(readZipEntry(zipWith({ method: 12 }), 'word/document.xml')).rejects.toThrow(
      /Kompression/,
    );
  });

  it('liest unkomprimierte Einträge (method 0)', async () => {
    const xml = new TextDecoder().decode(
      await readZipEntry(zipWith({ data: '<w:document/>' }), 'word/document.xml'),
    );
    expect(xml).toBe('<w:document/>');
  });
});

describe('docxXmlToText', () => {
  it('fügt Läufe eines Absatzes zusammen und trennt Absätze durch Zeilen', () => {
    const xml = `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
        <w:p><w:r><w:t>Anna </w:t></w:r><w:r><w:t>Schmidt</w:t></w:r></w:p>
        <w:p><w:r><w:t>Mario Rossi</w:t></w:r></w:p>
      </w:body></w:document>`;
    expect(docxXmlToText(xml)).toBe('Anna Schmidt\nMario Rossi');
  });

  it('verwirft DTDs (XXE-Vorsorge)', () => {
    const xml = '<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol">]><w:document/>';
    expect(() => docxXmlToText(xml)).toThrow(/DTD/);
  });

  it('verwirft nicht wohlgeformtes XML', () => {
    expect(() => docxXmlToText('<w:document><w:p>')).toThrow(/wohlgeformt/);
  });
});

describe('extractText', () => {
  it('liest DOCX vollständig, inklusive über Läufe verteilter Werte', async () => {
    const { text, kind, notes } = await extractText(await fileLike(DOCX));
    expect(kind).toBe('docx');
    expect(text).toContain('12 C 345/26');
    expect(text).toContain('Anna Schmidt,');
    expect(text).toContain('DE89 3704 0044 0532 0130 00');
    expect(text).toContain('Mario Rossi');
    expect(text.split('\n').length).toBeGreaterThan(5);
    expect(notes.join(' ')).toMatch(/Haupttext/);
  });

  it('liest TXT und normalisiert Zeilenenden', async () => {
    const file = {
      name: 'notiz.txt',
      size: 12,
      arrayBuffer: async () => new ArrayBuffer(0),
      text: async () => 'Zeile1\r\nZeile2\r\n',
    };
    expect(await extractText(file)).toMatchObject({ kind: 'txt', text: 'Zeile1\nZeile2' });
  });

  it('lehnt unbekannte Endungen und zu große Dateien ab', async () => {
    await expect(
      extractText(await fileLike(DOCX, 'bild.png')),
    ).rejects.toThrow(/txt, \.docx und \.pdf/);

    await expect(
      extractText(await fileLike(DOCX, 'gross.docx', MAX_BYTES + 1)),
    ).rejects.toThrow(/zu groß/);
  });

  it('meldet leeren Text verständlich', async () => {
    const file = {
      name: 'leer.txt',
      size: 3,
      arrayBuffer: async () => new ArrayBuffer(0),
      text: async () => '   \n\n  ',
    };
    await expect(extractText(file)).rejects.toThrow(/Kein Text/);
  });
});
