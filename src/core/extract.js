/**
 * Dokumentimport (TXT, DOCX, PDF) — lokal, ohne Server.
 *
 * Jeder Importeur ist eine eigene Angriffsfläche, deshalb gilt für alle:
 * Größenlimit vor dem Parsen, Format-Erkennung über den Dateinamen, harte
 * Obergrenzen für Einträge/Paging und keine Ausführung von Inhalten
 * (PDF.js: `isEvalSupported: false`; DOCX: kein DTD, kein ENTITY).
 */

export const MAX_BYTES = 10 * 1024 * 1024;
export const MAX_CHARS = 100_000;
export const MAX_PDF_PAGES = 300;
const MAX_DOCX_ENTRY = 5 * 1024 * 1024;

/** @returns {'txt'|'docx'|'pdf'|null} */
export function kindOf(filename) {
  const m = /\.([a-z0-9]+)$/i.exec(String(filename || ''));
  if (!m) return null;
  const ext = m[1].toLowerCase();
  if (ext === 'txt' || ext === 'text' || ext === 'md') return 'txt';
  if (ext === 'docx') return 'docx';
  if (ext === 'pdf') return 'pdf';
  return null;
}

/* ------------------------------------------------------------------------ ZIP */

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

/**
 * Liest einen Eintrag aus einem ZIP (DOCX ist ein ZIP).
 * Unterstützt "store" (0) und "deflate" (8); alles andere wird abgelehnt.
 *
 * @param {Uint8Array} bytes
 * @param {string} wanted
 * @returns {Promise<Uint8Array>}
 */
export async function readZipEntry(bytes, wanted) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (i) => view.getUint16(i, true);
  const u32 = (i) => view.getUint32(i, true);

  let eocd = -1;
  const lowest = Math.max(0, bytes.length - 65558);
  for (let i = bytes.length - 22; i >= lowest; i--) {
    if (u32(i) === EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Kein ZIP-Verzeichnis gefunden.');

  const entries = u16(eocd + 10);
  if (entries > 2000) throw new Error('ZIP mit zu vielen Einträgen.');

  let pointer = u32(eocd + 16);
  for (let i = 0; i < entries; i++) {
    if (pointer + 46 > bytes.length || u32(pointer) !== CENTRAL) {
      throw new Error('ZIP-Verzeichnis beschädigt.');
    }
    const method = u16(pointer + 10);
    const compressedSize = u32(pointer + 20);
    const uncompressedSize = u32(pointer + 24);
    const nameLen = u16(pointer + 28);
    const extraLen = u16(pointer + 30);
    const commentLen = u16(pointer + 32);
    const localOffset = u32(pointer + 42);
    const name = new TextDecoder().decode(bytes.subarray(pointer + 46, pointer + 46 + nameLen));

    if (name === wanted) {
      if (uncompressedSize > MAX_DOCX_ENTRY) throw new Error('Eintrag ist zu groß.');
      if (![0, 8].includes(method)) throw new Error(`Nicht unterstützte Kompression (${method}).`);
      if (localOffset + 30 > bytes.length || u32(localOffset) !== LOCAL) {
        throw new Error('ZIP-Eintrag beschädigt.');
      }
      const start = localOffset + 30 + u16(localOffset + 26) + u16(localOffset + 28);
      const end = start + compressedSize;
      if (end > bytes.length) throw new Error('ZIP-Eintrag ragt über das Dateiende.');

      const raw = bytes.subarray(start, end);
      if (method === 0) return raw.slice();

      // Bewusst ohne Blob.stream(): das gibt es nicht in jeder Umgebung
      // (jsdom/Node), und der Lesepfad ist so in Tests derselbe wie im Browser.
      const decompressor = new DecompressionStream('deflate-raw');
      const writer = decompressor.writable.getWriter();
      writer.write(raw);
      writer.close();
      const parts = [];
      let total = 0;
      const reader = decompressor.readable.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > MAX_DOCX_ENTRY) {
          await reader.cancel();
          throw new Error('Entpackter Inhalt ist zu groß.');
        }
        parts.push(value);
      }
      const out = new Uint8Array(total);
      let offset = 0;
      for (const p of parts) {
        out.set(p, offset);
        offset += p.length;
      }
      return out;
    }
    pointer += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error('word/document.xml nicht gefunden.');
}

/* ----------------------------------------------------------------------- DOCX */

/**
 * Wandelt `word/document.xml` in Text. Absätze werden zu Zeilen, Läufe eines
 * Absatzes werden zusammengefügt (sonst zerfällt jeder Name in Buchstaben).
 *
 * @param {string} xml
 * @returns {string}
 */
export function docxXmlToText(xml) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('DOCX mit DTD wird nicht verarbeitet.');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) {
    throw new Error('DOCX-XML ist nicht wohlgeformt.');
  }
  const paragraphs = doc.getElementsByTagNameNS('*', 'p');
  const lines = [];
  for (const p of paragraphs) {
    const runs = p.getElementsByTagNameNS('*', 't');
    let line = '';
    for (const t of runs) line += t.textContent || '';
    if (line.trim()) lines.push(line.trim());
  }
  return lines.join('\n');
}

async function docxToText(bytes) {
  const xmlBytes = await readZipEntry(bytes, 'word/document.xml');
  return docxXmlToText(new TextDecoder().decode(xmlBytes));
}

/* ------------------------------------------------------------------------ PDF */

async function pdfToText(bytes, onProgress, base = '/pdfjs/') {
  const pdfjs = await import('pdfjs-dist');
  // Worker und Standardfonts kommen von der eigenen Origin (data/pdfjs/),
  // nicht von einem CDN. `npm run assets:copy` legt sie dort ab.
  pdfjs.GlobalWorkerOptions.workerSrc = `${base}pdf.worker.min.mjs`;

  const task = pdfjs.getDocument({
    data: bytes,
    isEvalSupported: false,
    useSystemFonts: true,
    standardFontDataUrl: `${base}standard_fonts/`,
  });
  const pdf = await task.promise;
  const notes = [];

  // pdf.js v6 hat `PDFDocumentProxy.destroy` entfernt; der Loading-Task besitzt
  // die Aufräumfunktion. Beides abdecken, damit ein Versionswechsel nicht bricht.
  const close = async () => {
    if (typeof pdf?.destroy === 'function') await pdf.destroy();
    else if (typeof task?.destroy === 'function') await task.destroy();
  };

  if (pdf.numPages > MAX_PDF_PAGES) {
    await close();
    throw new Error(`PDF mit mehr als ${MAX_PDF_PAGES} Seiten.`);
  }

  const sparse = [];
  let text = '';
  for (let page = 1; page <= pdf.numPages; page++) {
    const p = await pdf.getPage(page);
    const content = await p.getTextContent();
    let pageText = '';
    for (const item of content.items) {
      pageText += (item.str || '') + (item.hasEOL ? '\n' : ' ');
    }
    pageText = pageText.trim();
    if (pageText.length < 40) sparse.push(page);
    text += pageText + '\n\n';
    p.cleanup();
    onProgress?.({ page, pages: pdf.numPages });
    if (text.length > MAX_CHARS) {
      notes.push(`Nach ${page} Seiten abgebrochen (${MAX_CHARS} Zeichen erreicht).`);
      break;
    }
  }
  await close();

  if (sparse.length) {
    notes.push(
      `Seiten mit kaum Text (mögliche Scans, OCR nötig): ${sparse.join(', ')}.`,
    );
  }
  return { text, notes };
}

/* ---------------------------------------------------------------------- API */

/**
 * @param {{name:string, size:number, arrayBuffer:()=>Promise<ArrayBuffer>, text:()=>Promise<string>}} file
 * @param {{onProgress?:Function}} [opts]
 * @returns {Promise<{text:string, kind:string, notes:string[]}>}
 */
export async function extractText(file, opts = {}) {
  const kind = kindOf(file?.name);
  if (!kind) throw new Error('Nur .txt, .docx und .pdf werden unterstützt.');
  if (file.size > MAX_BYTES) {
    throw new Error(`Datei zu groß (max. ${Math.round(MAX_BYTES / 1e6)} MB).`);
  }

  let text = '';
  let notes = [];

  if (kind === 'txt') {
    text = await file.text();
  } else {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (kind === 'docx') {
      text = await docxToText(bytes);
      notes.push('Aus DOCX wird nur der Haupttext gelesen (keine Kopf-/Fußzeilen, keine Kommentare).');
    } else {
      const out = await pdfToText(bytes, opts.onProgress, opts.pdfjsBase);
      text = out.text;
      notes = out.notes;
    }
  }

  text = text.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim();
  if (!text) {
    throw new Error('Kein Text gefunden. Scans brauchen OCR und werden nicht unterstützt.');
  }
  if (text.length > MAX_CHARS) {
    text = text.slice(0, MAX_CHARS);
    notes.push(`Auf ${MAX_CHARS} Zeichen gekürzt.`);
  }
  return { text, kind, notes };
}
