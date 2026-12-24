import { scanDeterministic } from '../core/rules.js';
import { mergeHits } from '../core/merge.js';
import { pseudonymize } from '../core/pseudonymize.js';
import { restore, canonicalizeTags } from '../core/restore.js';
import { extractText, kindOf } from '../core/extract.js';
import { ENTITY_PROMPTS, typeLabel } from '../core/labels.js';
import { createModelDetector, hasWebGPU } from '../core/gliner.js';
import { runPipeline as runLayers } from '../core/pipeline.js';
import { scanSuspects } from '../core/suspects.js';

const $ = (id) => document.getElementById(id);
const el = {
  source: $('source'),
  file: $('file'),
  demo: $('demo'),
  scan: $('scan'),
  clear: $('clear'),
  scanstatus: $('scanstatus'),
  filestatus: $('filestatus'),
  textmeta: $('textmeta'),
  step2: $('step2'),
  step3: $('step3'),
  stats: $('stats'),
  merged: $('merged'),
  listRegex: $('list-regex'),
  listModel: $('list-model'),
  suspects: $('suspects'),
  suspectsList: $('suspects-list'),
  manualtype: $('manualtype'),
  manualAdd: $('manualAdd'),
  copy: $('copy'),
  download: $('download'),
  copystatus: $('copystatus'),
  pseudo: $('pseudo'),
  residual: $('residual'),
  reply: $('reply'),
  restoreBtn: $('restoreBtn'),
  simulate: $('simulate'),
  restorestats: $('restorestats'),
  final: $('final'),
  provider: $('provider'),
  threshold: $('threshold'),
  model: $('model'),
  loadmodel: $('loadmodel'),
  modelstatus: $('modelstatus'),
  badge: $('privacy-badge'),
};

const keyOf = (h) => `${h.type}|${h.value}`;
const textOf = (node) => String(node?._value ?? '');

const state = {
  text: '',
  result: null,
  manual: [],
  suspects: [],
  checked: new Set(),
  mapping: new Map(),
  detector: null,
  models: [],
  busy: false,
  elapsed: 0,
};

const fmtMs = (ms) => `${Math.round(ms)} ms`;

function status(node, message, kind = '') {
  node.textContent = message;
  node.className = `status ${kind}`.trim();
}

/** Setzt KoliBri-Properties (die mit `_`-Präfix) gesammelt. */
function set(node, props) {
  if (!node) return;
  for (const [key, value] of Object.entries(props)) node[key] = value;
  return node;
}

/* ------------------------------------------------------------------ Textzustand */

/** Ein neuer Text macht alte Treffer ungültig — sonst würden Etiketten auf
 *  Offsets eines anderen Dokuments angewendet. */
function invalidate() {
  state.result = null;
  state.manual = [];
  state.suspects = [];
  state.checked = new Set();
  state.mapping = new Map();
  el.step2.hidden = true;
  el.step3.hidden = true;
  el.pseudo._value = '';
  el.final._value = '';
  el.final.hidden = true;
  status(el.residual, '');
  status(el.copystatus, '');
}

function setText(value, { keepResult = false } = {}) {
  state.text = value;
  el.source._value = value;
  if (!keepResult) invalidate();
  updateMeta();
}

function updateMeta() {
  const n = state.text.length;
  el.textmeta.textContent = n ? `${n.toLocaleString('de-DE')} Zeichen` : '';
}

/* ---------------------------------------------------------------- Modellliste */

async function loadModelIndex() {
  try {
    const res = await fetch('/models/index.json', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const index = await res.json();
    state.models = Array.isArray(index.models) ? index.models : [];
  } catch {
    state.models = [];
  }

  if (!state.models.length) {
    set(el.model, {
      _options: [{ label: 'kein Modell gefunden', value: '', disabled: true }],
      _value: '',
    });
    el.loadmodel._disabled = true;
    status(
      el.modelstatus,
      'Kein Modell gefunden. Lauf 2 bleibt aus, Lauf 1 funktioniert. ' +
        'Nachholen mit: localprivacy setup (legt data/models/ an).',
      'warn',
    );
    return;
  }

  set(el.model, {
    _options: state.models.map((m) => ({
      label: `${m.id} (${(m.totalBytes / 1e6).toFixed(0)} MB, ${m.onnx})`,
      value: m.id,
    })),
    _value: state.models[0].id,
  });
  status(el.modelstatus, `${state.models.length} lokale(s) Modell(e), noch nicht geladen.`);
}

/* ------------------------------------------------------------------ Modellladen */

async function ensureModel() {
  if (state.detector) return state.detector;
  const modelId = textOf(el.model);
  if (!modelId) return null;

  const entry = state.models.find((m) => m.id === modelId);
  el.loadmodel._disabled = true;

  const detector = await createModelDetector({
    modelId,
    onnxFile: entry?.onnx || 'model_int8.onnx',
    provider: textOf(el.provider) || 'wasm',
    onProgress: (stage, detail) => {
      if (stage === 'loading') {
        status(
          el.modelstatus,
          `Init ${detail.provider.toUpperCase()} · ${detail.modelId} · ${detail.onnxFile} …`,
        );
      } else if (stage === 'fallback') {
        status(el.modelstatus, 'WebGPU nicht nutzbar — wechsle auf WASM …', 'warn');
      } else if (stage === 'ready') {
        status(el.modelstatus, `Modell bereit (${detail.provider.toUpperCase()}).`, 'ok');
      }
    },
  });

  state.detector = detector;
  el.loadmodel._disabled = false;
  el.loadmodel._label = 'Modell neu laden';
  set(el.badge, { _label: `nur lokal · ${detector.provider.toUpperCase()}` });
  return detector;
}

/* ---------------------------------------------------------------- Ergebnisbau */

function rebuild() {
  const base = state.result;
  const merged = mergeHits(
    [
      { name: 'regex', hits: base.regexHits },
      { name: 'gliner', hits: base.modelHits },
      { name: 'manuell', hits: state.manual },
    ],
    state.text,
  );

  const only = (s) => merged.filter((h) => h.sources.length === 1 && h.sources[0] === s).length;
  base.merged = merged;
  base.stats = {
    regex: base.regexHits.length,
    model: base.modelHits.length,
    manual: state.manual.length,
    merged: merged.length,
    onlyRegex: only('regex'),
    onlyModel: only('gliner'),
    onlyManual: only('manuell'),
    both: merged.filter((h) => h.sources.length > 1).length,
  };

  for (const h of merged) if (!state.checked.has(keyOf(h))) state.checked.add(keyOf(h));
  return base;
}

/* --------------------------------------------------------------------- Scannen */

async function scan() {
  if (state.busy) return;
  if (!state.text.trim()) {
    status(el.scanstatus, 'Bitte zuerst Text einfügen oder ein Dokument öffnen.', 'warn');
    return;
  }

  state.busy = true;
  el.scan._disabled = true;
  const t0 = performance.now();

  try {
    let detector = null;
    try {
      detector = await ensureModel();
    } catch (err) {
      status(el.modelstatus, `Modell nicht nutzbar: ${err.message}`, 'error');
    }

    const result = await runLayers(state.text, {
      model: detector,
      entities: ENTITY_PROMPTS.map((e) => e.prompt),
      threshold: Number(textOf(el.threshold)) || 0.25,
      onEvent: (event, payload) => {
        if (event === 'layer1:done') {
          status(el.scanstatus, `Lauf 1: ${payload.count} Treffer. Lauf 2 · GLiNER …`);
        } else if (event === 'layer2:error') {
          status(el.scanstatus, `Lauf 2 fehlgeschlagen: ${payload.message}`, 'warn');
        } else if (event === 'layer2:skipped') {
          status(el.scanstatus, 'Lauf 2 übersprungen (kein Modell geladen).', 'warn');
        }
      },
    });

    state.result = result;
    state.manual = [];
    state.checked = new Set(result.merged.map(keyOf));
    render(performance.now() - t0);
  } catch (err) {
    status(el.scanstatus, `Fehler: ${err.message}`, 'error');
    console.error(err);
  } finally {
    state.busy = false;
    el.scan._disabled = false;
  }
}

/* -------------------------------------------------------------------- Anzeigen */

function statCard(label, value, kind = '') {
  const d = document.createElement('div');
  d.className = `stat ${kind}`.trim();
  const b = document.createElement('b');
  b.textContent = value;
  d.append(b, document.createTextNode(label));
  return d;
}

/** Quelle als eigene Pille: kol-badge rendert einbuchstabige Labels im
 *  Screenshot nicht lesbar (geprüft in artifacts/browser-result.png), und die
 *  Herkunft ist die zentrale Information der Tabelle. */
function sourceBadge(sources) {
  const span = document.createElement('span');
  if (sources.includes('manuell')) {
    span.className = 'pill m';
    span.textContent = 'M';
    span.title = 'manuell markiert';
  } else if (sources.length > 1) {
    span.className = 'pill b';
    span.textContent = 'R+G';
    span.title = 'beide Läufe haben diesen Bereich unabhängig gefunden';
  } else if (sources[0] === 'gliner') {
    span.className = 'pill g';
    span.textContent = 'G';
    span.title = 'nur GLiNER';
  } else {
    span.className = 'pill r';
    span.textContent = 'R';
    span.title = 'nur Regeln/Prüfsummen';
  }
  return span;
}

function render(elapsed) {
  state.elapsed = elapsed ?? state.elapsed ?? 0;
  const result = rebuild();
  const { stats } = result;
  el.step2.hidden = false;
  el.step3.hidden = false;

  el.stats.replaceChildren(
    statCard('Treffer gesamt', stats.merged),
    statCard('nur Regeln', stats.onlyRegex, 'only-r'),
    statCard('nur GLiNER', stats.onlyModel, 'only-g'),
    statCard('von beiden', stats.both, 'both'),
    ...(stats.manual ? [statCard('manuell', stats.manual, 'only-m')] : []),
    statCard('Laufzeit', fmtMs(state.elapsed)),
  );

  const fillHits = (node, hits) => {
    node.replaceChildren();
    if (!hits.length) {
      const li = document.createElement('li');
      li.className = 'muted';
      li.textContent = 'keine Treffer';
      node.append(li);
      return;
    }
    for (const h of hits) {
      const li = document.createElement('li');
      const type = document.createElement('span');
      type.className = 'muted';
      type.textContent = typeLabel(h.type);
      const val = document.createElement('span');
      val.className = 'val';
      val.textContent = h.value;
      li.append(val, type);
      node.append(li);
    }
  };
  fillHits(el.listRegex, result.regexHits);
  fillHits(el.listModel, result.modelHits);

  // Zweitprüfung: was wie PII aussieht, die Prüfung aber nicht besteht.
  // Treffer aus Lauf 1/2 und manuelle Markierungen gelten als erledigt.
  state.suspects = scanSuspects(
    state.text,
    [...result.merged, ...state.manual].map(({ start, end }) => ({ start, end })),
  );

  renderMerged();
  renderSuspects();

  if (result.errors.length) {
    status(el.scanstatus, `Hinweis: ${result.errors.join(' · ')}`, 'warn');
  } else {
    status(
      el.scanstatus,
      `${stats.merged} Bereiche · Lauf 1: ${stats.regex}, Lauf 2: ${stats.model}, ` +
        `nur im Merge: ${stats.onlyRegex + stats.onlyModel} · ${fmtMs(state.elapsed)}`,
      'ok',
    );
  }
}

function renderMerged() {
  const hits = state.result?.merged || [];
  const body = el.merged.querySelector('tbody');
  body.replaceChildren();

  if (!hits.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 5;
    td.className = 'muted';
    td.textContent = 'Keine Treffer — nichts zu ersetzen.';
    tr.append(td);
    body.append(tr);
  }

  for (const h of hits) {
    const k = keyOf(h);
    const tr = document.createElement('tr');

    const tdCheck = document.createElement('td');
    const cb = document.createElement('kol-input-checkbox');
    cb._label = `${typeLabel(h.type)} „${h.value}“ schützen`;
    cb._hideLabel = true;
    cb._checked = state.checked.has(k);
    cb._on = {
      onChange: () => {
        const on = Boolean(cb._checked);
        if (on) state.checked.add(k);
        else state.checked.delete(k);
        applyPseudonymization();
      },
    };
    tdCheck.append(cb);

    const tdType = document.createElement('td');
    tdType.className = 'typ';
    tdType.textContent = typeLabel(h.type);
    if (h.labels && h.labels.length > 1) tdType.title = h.labels.join(' / ');

    const tdValue = document.createElement('td');
    tdValue.className = 'wert';
    tdValue.textContent = h.value;

    const tdSource = document.createElement('td');
    tdSource.append(sourceBadge(h.sources));

    const tdScore = document.createElement('td');
    tdScore.className = 'score';
    tdScore.textContent = h.sources.includes('gliner') && h.score ? h.score.toFixed(2) : '—';

    tr.append(tdCheck, tdType, tdValue, tdSource, tdScore);
    body.append(tr);
  }

  applyPseudonymization();
}

/* ------------------------------------------------------- Verdachtsstellen */

function renderSuspects() {
  const list = state.suspects;
  el.suspects.hidden = list.length === 0;
  el.suspectsList.replaceChildren();

  for (const suspect of list) {
    const li = document.createElement('li');

    const val = document.createElement('span');
    val.className = 'val';
    val.textContent = suspect.value;

    const why = document.createElement('span');
    why.className = 'why';
    why.textContent = `${typeLabel(suspect.type)}: ${suspect.reason}`;

    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'link';
    action.textContent = `trotzdem als ${typeLabel(suspect.type)} schützen`;
    action.onclick = () => {
      addManualHit({
        type: suspect.type,
        value: suspect.value,
        start: suspect.start,
        end: suspect.end,
      });
      status(el.scanstatus, `„${suspect.value}“ als ${typeLabel(suspect.type)} übernommen.`, 'ok');
    };

    li.append(val, why, action);
    el.suspectsList.append(li);
  }
}

/* ------------------------------------------------------------ Pseudonymisierung */

function applyPseudonymization() {
  const hits = (state.result?.merged || []).filter((h) => state.checked.has(keyOf(h)));
  const { text: pseudo, mapping, entries } = pseudonymize(state.text, hits);
  state.mapping = mapping;
  el.pseudo._value = pseudo;

  el.copy._disabled = !entries.length;
  el.download._disabled = !entries.length;

  if (!entries.length) {
    status(el.residual, '');
    return;
  }

  const left = scanDeterministic(pseudo);
  const leftSuspects = scanSuspects(pseudo);
  if (left.length || leftSuspects.length) {
    const parts = [];
    if (left.length) {
      parts.push(
        `${left.length} mögliche Daten (${[...new Set(left.map((h) => typeLabel(h.type)))].join(', ')})`,
      );
    }
    if (leftSuspects.length) {
      parts.push(
        `${leftSuspects.length} verdächtige Stellen (${[
          ...new Set(leftSuspects.map((x) => typeLabel(x.type))),
        ].join(', ')})`,
      );
    }
    status(el.residual, `Achtung: im Ergebnis stehen noch ${parts.join(' und ')}. Prüfe den Text.`, 'warn');
  } else {
    status(
      el.residual,
      'Keine offensichtlichen Reste erkennbar. Indirekte Hinweise erkennt kein Detektor.',
      'ok',
    );
  }
}

/* ------------------------------------------------------------- Manuelle Markierung */

function addManual() {
  if (!state.result) {
    status(el.scanstatus, 'Erst scannen, dann nachmarkieren.', 'warn');
    return;
  }

  // KoliBri kapselt ein natives <textarea> in offenem Shadow DOM.
  const inner = el.source.shadowRoot?.querySelector('textarea') ?? null;
  const start = inner?.selectionStart ?? 0;
  const end = inner?.selectionEnd ?? 0;
  const value = state.text.slice(start, end).trim();

  if (!value) {
    status(el.scanstatus, 'Bitte zuerst im Originaltext eine Stelle markieren.', 'warn');
    return;
  }
  if (value.length > 150) {
    status(el.scanstatus, 'Markierung zu lang (max. 150 Zeichen).', 'warn');
    return;
  }

  const type = textOf(el.manualtype) || 'SONSTIGES';
  const at = state.text.indexOf(value, start);
  addManualHit({ type, value, start: at, end: at + value.length });
  status(el.scanstatus, `„${value}“ als ${typeLabel(type)} markiert.`, 'ok');
}

/** Ein manueller Treffer — aus der Textauswahl oder aus einer Verdachtsstelle. */
function addManualHit({ type, value, start, end }) {
  const hit = { type, value, start, end, source: 'manuell', rank: 4, score: 1 };
  state.manual = state.manual.filter((m) => keyOf(m) !== keyOf(hit)).concat(hit);
  state.checked.add(keyOf(hit));
  // Der Verdacht ist damit erledigt.
  state.suspects = state.suspects.filter(
    (x) => !(x.type === type && x.start === start && x.end === end),
  );
  render();
}

/* ------------------------------------------------------------------ Kopieren/Export */

async function copyPseudo() {
  try {
    await navigator.clipboard.writeText(el.pseudo._value || '');
    status(el.copystatus, 'Kopiert. Tab offen lassen — das Mapping liegt nur im Speicher.', 'ok');
  } catch {
    status(el.copystatus, 'Kopieren blockiert — Text bitte manuell markieren und kopieren.', 'warn');
  }
}

function downloadMapping() {
  const data = {
    createdAt: new Date().toISOString(),
    entries: [...state.mapping.entries()].map(([tag, v]) => ({ tag, ...v })),
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'localprivacy-mapping.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
  status(
    el.copystatus,
    'Mapping gespeichert — enthält die Originalwerte. Wie einen Schlüssel behandeln.',
    'warn',
  );
}

/* -------------------------------------------------------------------- Restore */

function doRestore() {
  const reply = textOf(el.reply);
  if (!reply.trim()) {
    status(el.restorestats, 'Bitte zuerst die Antwort einfügen.', 'warn');
    el.final.hidden = true;
    return;
  }
  if (!state.mapping.size) {
    status(el.restorestats, 'Kein Mapping vorhanden — erst scannen und kopieren.', 'warn');
    return;
  }

  const repaired = canonicalizeTags(reply, state.mapping);
  const out = restore(repaired.text, state.mapping);
  el.final._value = out.text;
  el.final.hidden = false;

  const parts = [`${out.replaced} Etiketten zurückgesetzt`];
  if (repaired.fixed) parts.push(`${repaired.fixed} Schreibweise(n) repariert`);
  if (out.unknown) parts.push(`${out.unknown} unbekannt: ${out.unknownTags.join(', ')}`);
  status(el.restorestats, parts.join(' · '), out.unknown ? 'warn' : 'ok');
}

function simulateReply() {
  const tags = [...state.mapping.keys()].slice(0, 3);
  if (!tags.length) {
    status(el.restorestats, 'Kein Mapping vorhanden.', 'warn');
    return;
  }
  el.reply._value =
    `Bestätigt. Geprüft wurden ${tags.join(', ')}. ` +
    'Die Angaben sind vollständig, wir melden uns.\n\n' + el.pseudo._value;
  doRestore();
}

/* ------------------------------------------------------------- Dokumentimport */

async function importFile(file) {
  if (!file) return;
  const kind = kindOf(file.name);
  if (!kind) {
    status(el.filestatus, 'Nur .txt, .docx und .pdf werden unterstützt.', 'warn');
    return;
  }

  status(el.filestatus, `Lese ${file.name} …`);
  el.scan._disabled = true;
  try {
    const { text, notes, kind: k } = await extractText(file, {
      onProgress: ({ page, pages }) =>
        status(el.filestatus, `PDF: Seite ${page} von ${pages} …`),
    });
    setText(text);
    status(
      el.filestatus,
      [`${file.name} · ${k.toUpperCase()} · ${text.length.toLocaleString('de-DE')} Zeichen`, ...notes].join(
        ' · ',
      ),
      notes.length ? 'warn' : 'ok',
    );
    status(el.scanstatus, 'Dokument geladen — jetzt scannen.');
  } catch (err) {
    status(el.filestatus, `Import fehlgeschlagen: ${err.message}`, 'error');
  } finally {
    el.scan._disabled = false;
  }
}

/* -------------------------------------------------------------------- Beispiel */

const DEMO = `Betreff: Kündigung Mietvertrag – Az. 12 C 345/26

Sehr geehrte Frau Dr. Anna Schmidt,

hiermit kündigen wir das Mietverhältnis für die Wohnung in der Musterstraße 12, 10115 Berlin,
zum 31.03.2027. Die Mietsicherheit beträgt 2.500,00 € und wird auf das Konto
DE89 3704 0044 0532 0130 00 zurückgezahlt.

Rückfragen bitte an Herrn Müller unter +49 30 1234567 oder mario.rossi@example.org.
Unsere Kundennummer lautet K-88231, die USt-IdNr. des Vermieters ist DE136695976.

Mit freundlichen Grüßen
Mario Rossi
Rossi Immobiliare S.r.l.`;

/* ----------------------------------------------------------------------- Init */

const MANUAL_TYPES = [
  'PERSON', 'FIRMA', 'ADRESSE', 'ORT', 'BETRAG', 'DATUM',
  'TELEFON', 'EMAIL', 'IBAN', 'AKTENZEICHEN', 'KUNDENNUMMER', 'SONSTIGES',
];

const PROVIDERS = [
  { label: 'WASM (empfohlen)', value: 'wasm' },
  { label: 'WebGPU', value: 'webgpu' },
  { label: 'automatisch (WebGPU, wenn vorhanden)', value: 'auto' },
];

function bind() {
  // KoliBri-Selects brauchen _options als Objekte; <option>-Kinder werden ignoriert.
  set(el.manualtype, {
    _options: MANUAL_TYPES.map((t) => ({ label: typeLabel(t), value: t })),
    _value: 'PERSON',
  });
  set(el.provider, { _options: PROVIDERS, _value: 'wasm' });

  el.scan._on = { onClick: scan };
  el.copy._on = { onClick: copyPseudo };
  el.download._on = { onClick: downloadMapping };
  el.restoreBtn._on = { onClick: doRestore };
  el.simulate._on = { onClick: simulateReply };
  el.manualAdd._on = { onClick: addManual };

  el.demo._on = {
    onClick: () => {
      setText(DEMO);
      el.reply._value = '';
      status(el.filestatus, '');
      status(el.scanstatus, 'Beispiel geladen — jetzt scannen.');
    },
  };

  el.clear._on = {
    onClick: () => {
      setText('');
      el.pseudo._value = '';
      el.reply._value = '';
      el.final._value = '';
      el.final.hidden = true;
      state.result = null;
      state.manual = [];
      state.mapping = new Map();
      state.checked = new Set();
      el.step2.hidden = true;
      el.step3.hidden = true;
      status(el.filestatus, '');
      status(el.scanstatus, 'Geleert. Das Modell bleibt im Speicher.');
    },
  };

  el.source._on = {
    onInput: (_event, value) => {
      const next = String(value ?? '');
      if (next === state.text) return;
      state.text = next;
      invalidate();
      updateMeta();
    },
  };

  el.file._on = {
    // KoliBri übergibt eine FileList, kein File.
    onChange: (_event, value) => {
      const file = value instanceof File ? value : (value?.[0] ?? null);
      void importFile(file);
    },
  };

  el.loadmodel._on = {
    onClick: async () => {
      state.detector = null;
      el.loadmodel._disabled = true;
      try {
        await ensureModel();
      } catch (err) {
        status(el.modelstatus, `Laden fehlgeschlagen: ${err.message}`, 'error');
        el.loadmodel._disabled = false;
      }
    },
  };
}

async function init() {
  bind();
  updateMeta();
  const gpu = await hasWebGPU();
  if (gpu) el.badge._title = 'WebGPU verfügbar (für dieses Modell oft langsamer als WASM)';
  await loadModelIndex();

  // Debug-Hook für die Verifikation (scripts/verify-browser.mjs, probe-*.mjs).
  globalThis.__localprivacy = {
    state,
    scanDeterministic,
    scanSuspects,
    pseudonymize,
    extractText,
    entityPrompts: ENTITY_PROMPTS,
    demoText: DEMO,
    setText,
  };
}

init();
