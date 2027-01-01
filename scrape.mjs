#!/usr/bin/env node
// Loeb Tallinna 21. Kooli tunniplaani (Untis) ja kirjutab data.json.
// Kasutus:  node scrape.mjs
// Andmed on staatilised — rakendus ise internetti ei vaja.

import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { isFreshChange } from './schedule.js';

const BASE = 'https://21k.ee/oppetoo/tunniplaan/';
const DIR = dirname(fileURLToPath(import.meta.url));
const OUT = join(DIR, 'data.json');
const CHANGES = join(DIR, 'changes.json');
const KNOWN = join(DIR, 'known.json');   // viimased päris õpetajad ja ruumid (vt carryOver)
const SWIM = join(DIR, 'swim.json');
const CONCURRENCY = 6;

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', shy: '',
};

function decode(s) {
  return String(s ?? '')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m)
    .trim();
}

const stripTags = (s) => decode(String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '));

async function get(url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'tunniplaan-pwa/1.0 (isiklik kasutus)' },
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      if (attempt === 3) throw err;
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
}

// --- Pesastatud <td>-de jaotamine (regexiga ei saa, sisemised tabelid segavad) ---
// Tagastab põhitabeli HTML-i koos õige lõpuga (sisemised tabelid arvestatud)
function extractTable(html, from) {
  const tagRe = /<(\/?)table\b[^>]*>/gi;
  tagRe.lastIndex = from;
  let depth = 0, m;
  while ((m = tagRe.exec(html))) {
    depth += m[1] === '/' ? -1 : 1;
    if (depth === 0) return html.slice(from, m.index + m[0].length);
  }
  return html.slice(from);
}

function splitTopLevelCells(chunk) {
  const cells = [];
  const tagRe = /<(\/?)(td|table)\b[^>]*>/gi;
  let depth = 0, cellStart = -1, m;
  while ((m = tagRe.exec(chunk))) {
    const closing = m[1] === '/';
    const isTd = m[2].toLowerCase() === 'td';
    if (!closing) {
      if (isTd && depth === 0) cellStart = m.index + m[0].length;
      depth++;
    } else {
      depth--;
      if (isTd && depth === 0 && cellStart !== -1) {
        cells.push(chunk.slice(cellStart, m.index));
        cellStart = -1;
      }
    }
  }
  return cells;
}

// --- Ühe lahtri sisu: võib olla mitu paralleelset rühma (nt VK / PK / SK) ---
function parseCell(html) {
  const out = [];
  const rowRe = /<tr\b([^>]*)>([\s\S]*?)<\/tr>/gi;
  let row;
  while ((row = rowRe.exec(html))) {
    const [, attrs, inner] = row;
    const pick = (cls) => {
      const m = new RegExp(`<td class='${cls}'([^>]*)>([\\s\\S]*?)</td>`, 'i').exec(inner);
      if (!m) return null;
      const t = /title='([^']*)'/i.exec(m[1]);
      return { title: decode(t ? t[1] : ''), text: stripTags(m[2]) };
    };
    const subject = pick('l');
    const teacher = pick('c');
    const room = pick('r');
    if (!subject && !teacher && !room) continue;
    if (!subject?.text && !teacher?.text && !room?.text) continue;
    const colorM = /background-color:\s*(#[0-9a-f]{3,8})/i.exec(attrs);
    out.push({
      subject: subject?.text || '',
      subjectFull: subject?.title || '',
      teacher: teacher?.text || '',
      teacherFull: teacher?.title || '',
      room: room?.text || '',
      color: colorM ? colorM[1] : '',
    });
  }
  // Lahter ilma sisemise tabelita, aga tekstiga (nt märkus)
  if (!out.length) {
    const text = stripTags(html);
    if (text) out.push({ subject: text, subjectFull: '', teacher: '', teacherFull: '', room: '', color: '' });
  }
  return out;
}

const DAYS_ET = ['Esmaspäev', 'Teisipäev', 'Kolmapäev', 'Neljapäev', 'Reede'];

function parseClassPage(html, klass) {
  const tableStart = html.indexOf("<table class='tunniplaan'>");
  if (tableStart === -1) return null;
  const table = extractTable(html, tableStart);

  const titleM = /<h2 class='tunniplaan'>\s*([^<]*?)\s*klass\s*-\s*([^<]*?)\s*(?:<br>\s*<small>\((.*?)\)<\/small>)?\s*<\/h2>/is.exec(html);
  const homeroom = titleM ? decode(titleM[2]) : '';
  const homeroomSubject = titleM ? decode(titleM[3] || '') : '';

  // Päevade nimed: põhitabeli esimene rida, esimene <th> on klassi nimi
  let days = null;
  const headM = /<tr>\s*<th>[^<]*<\/th>((?:\s*<th>[^<]*<\/th>)+)\s*<\/tr>/i.exec(table);
  if (headM) {
    const d = [...headM[1].matchAll(/<th>([^<]*)<\/th>/gi)].map((x) => decode(x[1])).filter(Boolean);
    if (d.length >= 5 && d.slice(0, 5).every((x) => /[a-zäöüõA-ZÄÖÜÕ]/.test(x))) days = d.slice(0, 5);
  }

  const lunchM = /<tr class='soomine'>([\s\S]*?)<\/tr>/i.exec(table);
  const lunch = lunchM
    ? [...lunchM[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((m) => stripTags(m[1])).slice(1, 6)
    : [];

  const periodRe = /<th>(\d+)\.<br>\s*([\d:]+)-<br>\s*([\d:]+)<\/th>([\s\S]*?)(?=<th>\d+\.<br>|$)/gi;
  const periods = [];
  const grid = [];
  let m;
  while ((m = periodRe.exec(table))) {
    periods.push({ n: Number(m[1]), start: m[2], end: m[3] });
    const cells = splitTopLevelCells(m[4]).map(parseCell);
    while (cells.length < 5) cells.push([]);
    grid.push(cells.slice(0, 5));
  }
  if (!periods.length) return null;

  return { klass, homeroom, homeroomSubject, lunch, periods, grid, days, legend: parseLegend(html) };
}

/**
 * Lehe allosa legend: "KK - liikumisõpetus (Raenok, ArutammAve)<br>..." ->
 * { KK: { full: 'liikumisõpetus', teachers: ['Raenok', 'ArutammAve'] } }.
 * 24.11.2026 kadusid lahtritest õpetajad ja ruumid — legend jäi ainsaks kohaks,
 * kus õpetajad on.
 */
function parseLegend(html) {
  const m = /<table class='legend'>[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>/i.exec(html);
  if (!m) return {};
  const out = {};
  for (const line of m[1].split(/<br\s*\/?>/i)) {
    const t = stripTags(line);
    const lm = /^(\S+)\s+-\s+(.*?)\s*(?:\(([^()]*)\))?$/.exec(t);
    if (!lm) continue;
    out[lm[1]] = { full: lm[2], teachers: (lm[3] ?? '').split(',').map((x) => x.trim()).filter(Boolean) };
  }
  return out;
}

/** Kas kooli lehelt on õpetajad (või field='room' puhul ruumid) kadunud? (alla poolel kirjetest olemas) */
function sourceLacks(classes, field = 'teacher') {
  const all = Object.values(classes).flatMap((c) => c.grid.flat(2));
  return all.length > 0 && all.filter((e) => e[field]).length / all.length < 0.5;
}

/** Viimased päris andmed known.json-i jaoks: ainult see, mida carryOver vajab. */
function knownFrom(classes, sourceUpdated) {
  return {
    sourceUpdated,
    classes: Object.fromEntries(Object.entries(classes).map(([k, c]) => [k, {
      grid: c.grid.map((row) => row.map((cell) =>
        cell.map(({ subject, teacher, teacherFull, room }) => ({ subject, teacher, teacherFull, room })))),
    }])),
  };
}

/**
 * Kui allikas õpetajaid või ruume ei näita, täida puuduvad väljad viimastest
 * päris andmetest (known) — aga ainult siis, kui vastus on kindel.
 * Õpetaja:
 *   1. sama pesa sama aine (järjekorras kasutamata kirje);
 *   2. muidu sama klassi sama aine mujal nädalas, kui sama suur rühmakomplekt
 *      on alati sama;
 *   3. muidu lehe legend, kui seal on ainel üks õpetaja.
 * Ruum (pelk "sama aeg, sama ruum" ei ole kindel — see eksis 5% juhtudest):
 *   1. sama pesa ruum, kui sel klassil on see aine selle õpetajaga alati seal;
 *   2. muidu õpetaja ainus ruum kogu koolis.
 * Mõõdetud 26.10.2026 perioodivahetusel: õpetajad 100%, ruumid ~98% õiged.
 * known ei tohi olla varasem oletus, muidu muutub oletus "teadmiseks".
 * Muudab classes'i kohapeal, tagastab statistika.
 */
function carryOver(classes, known, legends = {}) {
  const fullName = {};
  const roomsOf = {};       // õpetaja -> { ruum: kordi }
  const roomsInClass = {};  // klass|aine|õpetaja -> { ruum: kordi }
  const count = (map, key, room) => { (map[key] ??= {})[room] = (map[key][room] ?? 0) + 1; };
  for (const [k, c] of Object.entries(known?.classes ?? {})) {
    for (const e of c.grid.flat(2)) {
      if (!e.teacher) continue;
      if (e.teacherFull) fullName[e.teacher] = e.teacherFull;
      if (e.room) {
        count(roomsOf, e.teacher, e.room);
        count(roomsInClass, `${k}|${e.subject}|${e.teacher}`, e.room);
      }
    }
  }
  const only = (rooms, min) => {
    const all = Object.entries(rooms ?? {});
    return all.length === 1 && all[0][1] >= min ? all[0][0] : '';
  };
  const put = (e, teacher) => Object.assign(e, { teacher, teacherFull: fullName[teacher] ?? '' });
  const stats = { carried: 0, subject: 0, legend: 0, unknown: 0, rooms: 0, noRoom: 0 };

  for (const [k, c] of Object.entries(classes)) {
    const knownGrid = known?.classes?.[k]?.grid ?? [];

    // aine -> kõik õpetajate komplektid, mis selle aine ühes pesas on olnud
    const sets = {};
    for (const cell of knownGrid.flat(1)) {
      const bySubject = {};
      for (const e of cell ?? []) (bySubject[e.subject] ??= []).push(e.teacher);
      for (const [s, ts] of Object.entries(bySubject)) {
        if (ts.every(Boolean)) (sets[s] ??= new Map()).set([...ts].sort().join('|'), [...ts].sort());
      }
    }

    c.grid.forEach((row, p) => row.forEach((cell, d) => {
      const before = (knownGrid[p]?.[d] ?? []).filter((x) => x.teacher);
      const free = [...before];
      const missing = [];
      for (const e of cell) {
        if (e.teacher) continue;
        const i = free.findIndex((x) => x.subject === e.subject);
        if (i < 0) { missing.push(e); continue; }
        put(e, free.splice(i, 1)[0].teacher);
        stats.carried++;
      }
      for (const e of missing) {
        const same = cell.filter((x) => x.subject === e.subject);
        const used = same.map((x) => x.teacher).filter(Boolean);
        const fits = [...(sets[e.subject]?.values() ?? [])]
          .filter((ts) => ts.length === same.length && used.every((u) => ts.includes(u)));
        const left = fits.length === 1 ? fits[0].filter((x) => !used.includes(x)) : [];
        const ts = legends[k]?.[e.subject]?.teachers ?? [];
        if (left.length) { put(e, left[0]); stats.subject++; }
        else if (ts.length === 1 && same.length === 1) { put(e, ts[0]); stats.legend++; }
        else stats.unknown++;
      }
      for (const e of cell) {
        if (e.room) continue;
        const was = before.find((x) => x.subject === e.subject && x.teacher === e.teacher)?.room;
        const usual = only(roomsInClass[`${k}|${e.subject}|${e.teacher}`], 2);
        e.room = (was && was === usual ? was : '') || only(roomsOf[e.teacher], 5);
        stats[e.room ? 'rooms' : 'noRoom']++;
      }
    }));
  }
  return stats;
}

/**
 * Kas muutus on nii suur, et tegu on uue tunniplaaniga (perioodivahetus), mitte
 * üksikute muudatustega? Siis pole "Muudetud" märkidest kasu — need oleksid
 * pea igal kaardil ja päris muudatused kaoksid nende sekka.
 */
function isNewTimetable(changed, classes) {
  const slots = Object.values(classes).flatMap((c) => c.grid.flat(1)).filter((cell) => cell?.length).length;
  return slots > 0 && changed / slots >= 0.25;
}

// --- Muudatuste tuvastamine: võrdleb uut kraabitud plaani eelmisega ---
const DAY_SHORT = ['E', 'T', 'K', 'N', 'R'];

const cellSig = (cell) =>
  cell.map((e) => `${e.subject}|${e.teacher}|${e.room}`).sort().join(';');

/** Ruudustik ilma õpetajate ja ruumideta (kui kool neid ei avalda). */
const subjectsOnly = (grid) => grid.map((row) => row.map((cell) =>
  (cell ?? []).map((e) => ({ ...e, teacher: '', room: '' }))));

const namesOf = (cell) => cell.map((e) => e.subjectFull || e.subject).filter(Boolean);

const slotLabel = (p, d, periods) => `${DAY_SHORT[d] ?? '?'} ${periods[p]?.n ?? p + 1}. tund`;

function diffClass(oldGrid, newGrid, periods) {
  const out = {};
  const lost = [];
  const gained = [];
  const P = Math.max(oldGrid.length, newGrid.length);

  for (let p = 0; p < P; p++) {
    for (let d = 0; d < 5; d++) {
      const o = oldGrid[p]?.[d] ?? [];
      const n = newGrid[p]?.[d] ?? [];
      const so = cellSig(o);
      const sn = cellSig(n);
      if (so === sn) continue;

      const key = `${p}|${d}`;
      const oNames = namesOf(o);
      const nNames = namesOf(n);
      const lostNames = oNames.filter((x) => !nNames.includes(x));
      const gainedNames = nNames.filter((x) => !oNames.includes(x));

      out[key] = { kind: !so ? 'added' : !sn ? 'removed' : 'changed' };
      if (oNames.length) out[key].wasSubject = oNames.join(', ');
      if (lostNames.length) lost.push({ key, p, d, names: lostNames });
      if (gainedNames.length) gained.push({ key, p, d, names: gainedNames });
    }
  }

  // Kolimine: aine kadus ühest pesast ja tekkis teise — märgi mõlemad otsad.
  // Kehtib ka siis, kui pesa ei jäänud tühjaks, vaid sinna tuli muu aine.
  const usedGains = new Set();
  for (const l of lost) {
    const hit = gained.find(
      (g) => g.key !== l.key && !usedGains.has(g.key) && g.names.some((s) => l.names.includes(s))
    );
    if (!hit) continue;
    const subject = hit.names.find((s) => l.names.includes(s));
    usedGains.add(hit.key);
    out[l.key].movedTo = { subject, slot: slotLabel(hit.p, hit.d, periods) };
    out[hit.key].movedFrom = { subject, slot: slotLabel(l.p, l.d, periods) };
  }
  return out;
}

function mergeLedger(previous, fresh, today, holidays = null) {
  const [y, m, d] = today.split('-').map(Number);
  const now = new Date(y, m - 1, d);
  const merged = {};

  // Vanad kirjed, mis pole veel aegunud
  for (const [klass, slots] of Object.entries(previous)) {
    for (const [slot, entry] of Object.entries(slots)) {
      // Täpselt sama reegel mis rakenduses (viis koolipäeva) — muidu
      // kustutaks kraapija vaheajal märgid enne, kui rakendus neid näitab.
      if (!isFreshChange(entry, now, holidays)) continue;
      (merged[klass] ??= {})[slot] = entry;
    }
  }
  // Tänased muudatused kirjutavad vanad üle
  for (const [klass, slots] of Object.entries(fresh)) {
    for (const [slot, entry] of Object.entries(slots)) {
      (merged[klass] ??= {})[slot] = { ...entry, since: today };
    }
  }
  return merged;
}

async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return fallback;
  }
}

async function pool(items, limit, worker) {
  const results = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        results[idx] = await worker(items[idx], idx);
      }
    })
  );
  return results;
}

async function main() {
  const previousData = await readJson(OUT, null);
  const previousLedger = await readJson(CHANGES, {});
  // Kohalik kuupäev, mitte UTC: töövoos on TZ=Europe/Tallinn ja 'since' peab
  // tähendama sama päeva, mida laps telefonis näeb.
  const n = new Date();
  const today = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;

  process.stdout.write('Laen klasside nimekirja... ');
  const index = await get(BASE);
  const classes = [...new Set([...index.matchAll(/[?&]klass=([A-Za-zÀ-ÿ0-9]+)/g)].map((m) => decode(m[1])))];
  if (!classes.length) throw new Error('Klasside nimekirja ei leitud — kas lehe struktuur muutus?');
  console.log(`${classes.length} klassi`);

  const updM = /Viimati uuendatud:\s*([\d.]+\s+\d{2}:\d{2}:\d{2})/i.exec(index);
  const notice = /<p style='text-align: center;'>\s*([^<]*koostamisel[^<]*)/i.exec(index);

  const data = {};
  const legends = {};
  let periods = null;
  let days = DAYS_ET;

  const failures = [];
  await pool(classes, CONCURRENCY, async (klass) => {
    try {
      const html = await get(`${BASE}?klass=${encodeURIComponent(klass)}`);
      const parsed = parseClassPage(html, klass);
      if (!parsed) throw new Error('tabelit ei leitud');

      if (parsed.days) days = parsed.days;
      if (!periods) periods = parsed.periods;
      else {
        const sig = (ps) => ps.map((p) => `${p.n}:${p.start}-${p.end}`).join(',');
        if (sig(parsed.periods) !== sig(periods)) {
          console.warn(`  HOIATUS: ${klass} tundide ajad erinevad teistest klassidest!`);
        }
      }

      legends[klass] = parsed.legend;
      data[klass] = {
        homeroom: parsed.homeroom,
        homeroomSubject: parsed.homeroomSubject,
        lunch: parsed.lunch,
        grid: parsed.grid,
      };
      process.stdout.write(`  ${klass}\n`);
    } catch (err) {
      failures.push(`${klass}: ${err.message}`);
    }
  });

  if (!Object.keys(data).length) throw new Error('Ühtegi klassi ei õnnestunud lugeda.');

  // Kooli leht näitas 24.11.2026 tunniplaani ilma õpetajate ja ruumideta. Ilma
  // nendeta lähevad rühmavalikud (õpetaja järgi) ja ujula katki ning iga tund
  // paistaks "muudetud". Kanname viimased teadaolevad edasi.
  const lacksTeachers = sourceLacks(data, 'teacher');
  const guessed = lacksTeachers || sourceLacks(data, 'room');
  const known = await readJson(KNOWN, null);
  if (guessed) {
    const st = carryOver(data, known ?? previousData, legends);
    console.warn(`  HOIATUS: kooli tunniplaanis pole ${lacksTeachers ? 'õpetajaid ega ' : ''}ruume — täidan kindlad viimastest päris andmetest (õpetaja: ${st.carried} samast pesast, ${st.subject} sama aine järgi, ${st.legend} legendist, ${st.unknown} teadmata; ruum: ${st.rooms} kindlat, ${st.noRoom} teadmata).`);
  } else if (!failures.length) {
    const next = knownFrom(data, updM ? decode(updM[1]) : null);
    if (JSON.stringify(next) !== JSON.stringify(known)) await writeFile(KNOWN, JSON.stringify(next), 'utf8');
  }

  const sorted = Object.keys(data).sort(
    (a, b) => (parseInt(a) - parseInt(b)) || a.localeCompare(b, 'et')
  );

  const payload = {
    source: BASE,
    sourceUpdated: updM ? decode(updM[1]) : null,
    notice: notice ? decode(notice[1]).replace(/\s*Viimati uuendatud.*$/i, '').trim() : null,
    scrapedAt: new Date().toISOString(),
    days: days.slice(0, 5),
    periods: periods ?? [],
    teachersGuessed: guessed,   // õpetajad/ruumid on täidetud known.json-ist
    classOrder: sorted,
    classes: Object.fromEntries(sorted.map((k) => [k, data[k]])),
  };

  // Muudatuste võrdlus eelmise kraapimisega
  let ledger = {};
  if (previousData?.classes) {
    const fresh = {};
    for (const k of sorted) {
      const before = previousData.classes[k]?.grid;
      if (!before) continue; // uus klass — ära märgi kõike muutunuks
      // Oletatud õpetaja täpsustumine (ka päris andmete naasmine) pole kooli
      // muudatus: võrdle siis ainult aineid.
      const slots = guessed || previousData.teachersGuessed
        ? diffClass(subjectsOnly(before), subjectsOnly(data[k].grid), payload.periods)
        : diffClass(before, data[k].grid, payload.periods);
      if (Object.keys(slots).length) fresh[k] = slots;
    }
    const holidays = await readJson(join(DIR, 'holidays.json'), null);
    const n = Object.values(fresh).reduce((a, s) => a + Object.keys(s).length, 0);
    console.log(`Muudatusi eelmisest korrast: ${n}`);
    if (isNewTimetable(n, data)) console.log('Uus tunniplaan — "Muudetud" märke ei panda.');
    else ledger = mergeLedger(previousLedger, fresh, today, holidays);
  } else {
    console.log('Esmakordne kraapimine — muudatusi ei märgita.');
  }
  await writeFile(CHANGES, JSON.stringify(ledger, null, 2) + '\n', 'utf8');

  // Kui sisuliselt midagi ei muutunud, hoia vana ajatempel alles. Muidu erineks
  // fail iga kraapimisega ainult 'scrapedAt' poolest ja workflow teeks iga öö
  // tühja commiti.
  if (previousData) {
    const same = (a, b) => JSON.stringify({ ...a, scrapedAt: 0 }) === JSON.stringify({ ...b, scrapedAt: 0 });
    if (same(payload, previousData)) {
      payload.scrapedAt = previousData.scrapedAt;
      console.log('Sisu ei muutunud — ajatemplit ei uuendata.');
    }
  }

  await writeFile(OUT, JSON.stringify(payload), 'utf8');
  const lessons = sorted.reduce(
    (n, k) => n + data[k].grid.flat(2).length, 0);
  console.log(`\nValmis: ${sorted.length} klassi, ${lessons} tunnikirjet -> data.json`);
  console.log(`Allika ajatempel: ${payload.sourceUpdated ?? 'teadmata'}`);
  if (failures.length) console.warn(`\nEbaõnnestus (${failures.length}):\n  ${failures.join('\n  ')}`);

  // Ujula kontroll ei tohi kunagi tunniplaani avaldamist peatada.
  try { await checkSwim(index); } catch (err) { console.warn(`  HOIATUS: ujula kontroll ebaõnnestus: ${err.message}`); }
}

// --- Ujula plaan ---
// Pilt on kooli lehel ja swim.json on selle käsitsi ülekirjutus. Siin ainult
// kontrollime, kas pilt on sama: kui kadus või muutus, märgime plaani
// stale'iks ja äpp näitab kindla "Ujumine" asemel viidet kooli lehele.
// Uued (veel üle kirjutamata) pildid annavad ainult hoiatuse.

/** Tunniplaani lehe ujula lingid absoluutsete URL-idena. */
function swimLinks(html, base = BASE) {
  return [...new Set([...html.matchAll(/href=["']([^"']*ujula[^"']*\.(?:png|jpe?g|webp|pdf))["']/gi)]
    .map((m) => new URL(decode(m[1]), base).href))];
}

/**
 * -> { swim, changed, warnings }. hashes: { url: sha256 } allalaetud piltidest
 * (puuduv võti = allalaadimine ebaõnnestus, siis seda plaani ei puututa).
 */
function swimStaleUpdate(swim, links, hashes) {
  const warnings = [];
  let changed = false;
  const plans = (swim?.plans ?? []).map((p) => {
    let stale = p.stale ?? false;
    if (!links.includes(p.url)) stale = true;
    else if (hashes[p.url]) stale = hashes[p.url] !== p.sha256;
    if (stale) warnings.push(`ujula plaan "${p.name}" ${links.includes(p.url) ? 'muutus' : 'kadus kooli lehelt'} — vaja üle kirjutada (swim.json)`);
    if (stale !== (p.stale ?? false)) changed = true;
    return { ...p, stale };
  });
  const known = new Set(plans.map((p) => p.url));
  for (const url of links) if (!known.has(url)) warnings.push(`uus ujula plaan kooli lehel: ${url} — vaja üle kirjutada (swim.json)`);
  return { swim: swim ? { ...swim, plans } : swim, changed, warnings };
}

async function checkSwim(index) {
  const swim = await readJson(SWIM, null);
  if (!swim) return;
  const links = swimLinks(index);
  const hashes = {};
  for (const url of links) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'tunniplaan-pwa/1.0 (isiklik kasutus)' },
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      hashes[url] = createHash('sha256').update(Buffer.from(await res.arrayBuffer())).digest('hex');
    } catch (err) {
      console.warn(`  HOIATUS: ujula pilti ei saanud alla laadida (${url}): ${err.message}`);
    }
  }
  const { swim: next, changed, warnings } = swimStaleUpdate(swim, links, hashes);
  for (const w of warnings) console.warn(`  HOIATUS: ${w}`);
  if (changed) {
    await writeFile(SWIM, JSON.stringify(next, null, 2) + '\n', 'utf8');
    console.log('swim.json: stale-olek muutus.');
  } else {
    console.log(`Ujula plaan: ${links.length} pilti, ${warnings.length ? 'vt hoiatusi' : 'muutusteta'}.`);
  }
}

export { diffClass, mergeLedger, parseClassPage, parseCell, splitTopLevelCells, cellSig, swimLinks, swimStaleUpdate, parseLegend, sourceLacks, knownFrom, carryOver, isNewTimetable, subjectsOnly };

const runDirectly = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;
if (runDirectly) {
  main().catch((err) => {
    console.error(`\nViga: ${err.message}`);
    process.exit(1);
  });
}
