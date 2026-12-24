#!/usr/bin/env node
/**
 * Mutationsprüfung ohne Mutationstool.
 *
 * Jede Mutation ist ein plausibler Fehler in einer Kernregel. Der Testlauf muss
 * ihn töten (= fehlschlagen). Überlebt eine Mutation, ist der Test blind.
 *
 *   node scripts/mutate.mjs
 *
 * Exit-Code 0 = alle Mutationen getötet.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const MUTANTS = [
  {
    file: 'src/core/merge.js',
    name: 'Rang-Vergleich umgedreht',
    from: 'if (ra !== rb) return ra > rb ? a : b;',
    to: 'if (ra !== rb) return ra < rb ? a : b;',
  },
  {
    file: 'src/core/merge.js',
    name: 'Längen-Tiebreak entfernt',
    from: 'if (la !== lb) return la > lb ? a : b;',
    to: 'if (la !== lb) return a;',
  },
  {
    file: 'src/core/rules.js',
    name: 'Prüfsummen-Validierung übersprungen',
    from: 'if (rule.validate && !rule.validate(value, m)) continue;',
    to: 'if (false && rule.validate && !rule.validate(value, m)) continue;',
  },
  {
    file: 'src/core/rules.js',
    name: 'Überlappungssperre der Regeln entfernt',
    from: '        if (taken[i]) {',
    to: '        if (false) {',
  },
  {
    file: 'src/core/pseudonymize.js',
    name: 'nur erstes Vorkommen ersetzt',
    from: 'const rx = new RegExp(`(?<![\\\\p{L}\\\\p{N}_])${escapeRe(value)}(?![\\\\p{L}\\\\p{N}_])`, \'gu\');',
    to: 'const rx = new RegExp(`(?<![\\\\p{L}\\\\p{N}_])${escapeRe(value)}(?![\\\\p{L}\\\\p{N}_])`, \'u\');',
  },
  {
    file: 'src/core/pseudonymize.js',
    name: 'Wortgrenzen entfernt',
    from: 'if (seenValues.has(h.value)) continue;',
    to: 'if (false && seenValues.has(h.value)) continue;',
  },
  {
    file: 'src/core/restore.js',
    name: 'unbekannte Etiketten nicht gezählt',
    from: '      unknown += 1;',
    to: '      unknown += 0;',
  },
  {
    file: 'src/core/chunk.js',
    name: 'Overlap auf 0 gesetzt',
    from: 'const overlap = Math.min(requestedOverlap, Math.floor(maxChars / 2));',
    to: 'const overlap = 0;',
  },
  {
    file: 'src/core/suspects.js',
    name: 'Zweitprüfung verwirft die Prüfung (meldet auch Gültiges)',
    from: '      if (rule.when && !rule.when(value, m)) continue; // Prüfung bestanden → kein Verdacht',
    to: '      if (false) continue;',
  },
  {
    file: 'src/core/rules.js',
    name: 'IBAN-Form nicht mehr reserviert (Telefon zerschneidet sie)',
    from: '      if (rule.reserve) continue; // nur Bereich schützen, keinen Treffer melden',
    to: '      if (false) continue;',
  },
  {
    file: 'src/core/postfilter.js',
    name: 'Rausch-Filter abgeschaltet',
    from: '  return (hits || []).filter((h) => !isNoiseSpan(h?.value));',
    to: '  return (hits || []).slice();',
  },
  {
    file: 'src/core/extract.js',
    name: 'ZIP-Kompressionsprüfung entfernt',
    from: "      if (![0, 8].includes(method)) throw new Error(`Nicht unterstützte Kompression (${method}).`);",
    to: '      if (false) throw new Error(1);',
  },
  {
    file: 'src/core/extract.js',
    name: 'XXE-Schutz (DTD) entfernt',
    from: "  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('DOCX mit DTD wird nicht verarbeitet.');",
    to: '  if (false) throw new Error(1);',
  },
  {
    file: 'src/core/chunk.js',
    name: 'Segmentierung ignoriert Zeilenumbrüche',
    from: "    if (ch === '\\n') {",
    to: '    if (false) {',
  },
];

let killed = 0;
const results = [];

for (const m of MUTANTS) {
  const original = readFileSync(m.file, 'utf8');
  if (!original.includes(m.from)) {
    results.push({ ...m, status: 'MUTATION NICHT GEFUNDEN' });
    continue;
  }
  writeFileSync(m.file, original.replace(m.from, m.to));
  let status;
  try {
    execFileSync('npx', ['vitest', 'run', '--reporter=dot'], { stdio: 'pipe' });
    status = 'ÜBERLEBT';
  } catch {
    status = 'getötet';
    killed += 1;
  } finally {
    writeFileSync(m.file, original);
  }
  results.push({ ...m, status });
  console.log(`${status.padEnd(9)} ${m.file} — ${m.name}`);
}

console.log(`\n${killed}/${MUTANTS.length} Mutationen getötet.`);
const notFound = results.filter((r) => r.status === 'MUTATION NICHT GEFUNDEN');
if (notFound.length) console.log(`Achtung: ${notFound.length} Mutation(en) passten nicht mehr zum Code.`);
process.exit(killed === MUTANTS.length ? 0 : 1);
