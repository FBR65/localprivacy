#!/usr/bin/env node
/**
 * Erzeugt die Test-Fixtures für den Dokumentimport — reproduzierbar, ohne
 * Fremdwerkzeug. Beide Dateien sind minimal, aber formal gültig.
 *
 *   node scripts/make-fixtures.mjs
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { deflateRawSync, crc32 } from 'node:zlib';

const DIR = 'tests/fixtures';
await mkdir(DIR, { recursive: true });

/* ------------------------------------------------------------------- DOCX/ZIP */

function zipStoreOnly(files) {
  const chunks = [];
  const central = [];
  let offset = 0;

  for (const { name, data, compress } of files) {
    const nameBuf = Buffer.from(name, 'utf8');
    const raw = Buffer.from(data, 'utf8');
    const body = compress ? deflateRawSync(raw) : raw;
    const method = compress ? 8 : 0;
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);

    const entry = Buffer.concat([local, nameBuf, body]);
    chunks.push(entry);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(body.length, 20);
    cd.writeUInt32LE(raw.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([cd, nameBuf]));

    offset += entry.length;
  }

  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...chunks, cdBuf, eocd]);
}

const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>Kündigung Mietvertrag – Az. </w:t></w:r><w:r><w:t>12 C 345/26</w:t></w:r></w:p>
    <w:p><w:r><w:t>Sehr geehrte Frau Dr. </w:t></w:r><w:r><w:t>Anna Schmidt</w:t></w:r><w:r><w:t>,</w:t></w:r></w:p>
    <w:p><w:r><w:t>die Mietsicherheit von 2.500,00 € wird auf das Konto DE89 3704 0044 0532 0130 00</w:t></w:r></w:p>
    <w:p><w:r><w:t>bis zum 31.03.2027 zurückgezahlt. Rückfragen an Herrn Müller, +49 30 1234567.</w:t></w:r></w:p>
    <w:p><w:r><w:t>Mit freundlichen Grüßen</w:t></w:r></w:p>
    <w:p><w:r><w:t>Mario Rossi</w:t></w:r></w:p>
    <w:p><w:r><w:t>Rossi Immobiliare S.r.l.</w:t></w:r></w:p>
  </w:body>
</w:document>`;

const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

const docx = zipStoreOnly([
  { name: '[Content_Types].xml', data: contentTypes, compress: true },
  { name: 'word/document.xml', data: documentXml, compress: true },
]);
await writeFile(`${DIR}/kuendigung.docx`, docx);

/* ----------------------------------------------------------------------- PDF */

const LINES = [
  'Kuendigung Mietvertrag - Az. 12 C 345/26',
  'Sehr geehrte Frau Dr. Anna Schmidt,',
  'die Mietsicherheit von 2.500,00 EUR wird auf das Konto',
  'DE89 3704 0044 0532 0130 00 bis zum 31.03.2027 zurueckgezahlt.',
  'Rueckfragen an Herrn Mueller, +49 30 1234567.',
  'Mit freundlichen Gruessen',
  'Mario Rossi',
  'Rossi Immobiliare S.r.l.',
];

const stream = [
  'BT',
  '/F1 12 Tf',
  '50 800 Td',
  '16 TL',
  ...LINES.flatMap((line) => [`(${line.replace(/[()\\]/g, '\\$&')}) Tj`, 'T*']),
  'ET',
].join('\n');

const objects = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`,
];

const parts = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
const offsets = [];
let position = parts[0].length;
objects.forEach((body, i) => {
  offsets.push(position);
  const chunk = Buffer.from(`${i + 1} 0 obj\n${body}\nendobj\n`, 'latin1');
  parts.push(chunk);
  position += chunk.length;
});

const xrefStart = position;
const xref = [
  'xref',
  `0 ${objects.length + 1}`,
  '0000000000 65535 f ',
  ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n `),
  'trailer',
  `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
  'startxref',
  String(xrefStart),
  '%%EOF',
].join('\n');

parts.push(Buffer.from(xref + '\n', 'latin1'));
await writeFile(`${DIR}/kuendigung.pdf`, Buffer.concat(parts));

console.log(`fixtures: ${DIR}/kuendigung.docx (${docx.length} B), ${DIR}/kuendigung.pdf`);
