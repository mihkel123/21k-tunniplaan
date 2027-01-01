#!/usr/bin/env node
// Igapäevane terviseülevaade: kas öine uuendus läks läbi ja kas live-andmed on
// mõistlikud. Kasutus:  node health.mjs   (vajab gh CLI-d ja internetti)
//
// Väljund on JSON: { level: 'ok' | 'problem', newProblems, ongoing, resolved, info }.
// "Probleem" on ainult suur või segane seis (uuendus katki, kooli andmed
// kadunud, massiline muutus, ujula pilt vahetus) — tavalised tunnimuudatused ei
// ole. Sama probleemi teatatakse uuesti alles 7 päeva pärast; olek on failis
// ~/.config/tunniplaan/health-state.json (mitte repos).
//
// Võrgukatkestus ei tohi olekut rikkuda (19.12.2026 käivitus kontroll enne, kui
// ärganud arvutil võrk tekkis, ja vana mure läks olekust kaduma): GitHubi ja
// live-lehte proovitakse mitu korda; kui allikas ikka ei vasta, jäävad tema
// kontrollitavad võtmed olekusse alles; kui kumbki ei vasta, olekut ei muudeta.

import { execFileSync } from 'node:child_process';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const SITE = 'https://tunniplaan.pages.dev';
const WORKFLOW = 'Uuenda tunniplaan';
const STATE_DIR = join(homedir(), '.config', 'tunniplaan');
const STATE = join(STATE_DIR, 'health-state.json');
const REALERT_MS = 7 * 86400000;
const MASS_CHANGE = 100;          // nii palju muutunud pesi ühe korraga = midagi on lahti
const RETRY_WAITS_MS = [5000, 15000, 30000];   // ärganud arvutil tekib võrk mõne sekundiga

// Milline allikas millist võtit kontrollib. Kui allikas ei vastanud, siis nende
// võtmete seisu me ei tea: vana kirje jääb olekusse ega loe lahenenuks.
const SOURCE_KEYS = {
  runs: ['ci-failed', 'ci-stale', 'night-late'],
  log: ['teachers-missing', 'rooms-missing', 'swim-source', 'periods', 'scrape-failures', 'mass-change'],
  data: ['classes', 'live-no-teachers'],
  swim: ['swim-stale'],
};
const checked = { runs: false, log: false, data: false, swim: false };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function retry(fn) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (err) {
      if (i >= RETRY_WAITS_MS.length) throw err;
      await sleep(RETRY_WAITS_MS[i]);
    }
  }
}

const problems = [];
const info = [];
const problem = (key, text) => problems.push({ key, text });

const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

async function getJson(path) {
  const res = await fetch(`${SITE}/${path}`, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// --- 1. CI jooksud ---
let runs = [];
let ghUp = false;
let ghError = '';
try {
  runs = JSON.parse(await retry(() => gh('run', 'list', '--workflow', WORKFLOW, '--limit', '15',
    '--json', 'databaseId,conclusion,status,createdAt,event,displayTitle')));
  ghUp = true;
  checked.runs = runs.length > 0;
} catch (err) {
  ghError = err.message.split('\n')[0];
  problem('gh', `GitHubi jookse ei saanud lugeda: ${ghError}`);
}
const done = runs.filter((r) => r.status === 'completed');
const last = done[0];
if (last && last.conclusion !== 'success') {
  problem('ci-failed', `Viimane uuendus (${last.createdAt}, ${last.event}) lõppes: ${last.conclusion}.`);
}
const lastOk = done.find((r) => r.conclusion === 'success');
if (runs.length && (!lastOk || Date.now() - Date.parse(lastOk.createdAt) > 30 * 3600000)) {
  problem('ci-stale', `Ühtegi õnnestunud uuendust pole olnud üle 30 tunni (viimane: ${lastOk?.createdAt ?? 'puudub'}).`);
}
// Öine uuendus (cron 20:00 UTC) peab hommikuks läbi olema. GitHubi ajastaja
// hilines septembris ~5 h, 2.–3.12 aga 12–17 h — siis jäi hommikune plaan
// eilse õhtu seisu. Kokkulepe: kui see kordub, teeme Cloudflare Workeri
// käivituse (vt README / mälu). Kontroll kehtib alates kella 6-st.
{
  const now = new Date();
  const since = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 22);
  if (now.getHours() >= 6 && runs.length && (!lastOk || Date.parse(lastOk.createdAt) < since)) {
    problem('night-late', `Öine uuendus pole veel jooksnud — viimane õnnestunud ${lastOk?.createdAt ?? 'puudub'}. GitHubi ajastaja hilineb jälle; kokkulepe oli siis teha Cloudflare Workeri käivitus.`);
  }
}

// --- 2. Viimase õnnestunud jooksu logi hoiatused ---
if (lastOk) {
  let log = '';
  try { log = await retry(() => gh('run', 'view', String(lastOk.databaseId), '--log')); } catch { /* logi pole veel valmis */ }
  checked.log = log.trim() !== '';
  const lines = log.split('\n').map((l) => l.replace(/^.*?\d{4}-\d\d-\d\dT[\d:.]+Z\s?/, ''));
  for (const l of lines) {
    if (/HOIATUS: kooli tunniplaanis pole õpetajaid/.test(l)) {
      problem('teachers-missing', 'Kooli tunniplaanis pole õpetajaid ega ruume — äpp näitab ainult kindlaid viimaste päris andmete järgi. Kui kool muudab õpetajat või ruumi, me seda ei näe.');
    } else if (/HOIATUS: kooli tunniplaanis pole ruume/.test(l)) {
      problem('rooms-missing', 'Kooli tunniplaanis on õpetajad, aga pole ruume — äpp näitab ainult kindlaid ruume.');
    } else if (/HOIATUS: (ujula plaan|uus ujula plaan)/.test(l)) {
      problem('swim-source', `Ujula plaan kooli lehel muutus: ${l.replace(/^\s*HOIATUS:\s*/, '')}`);
    } else if (/tundide ajad erinevad/.test(l)) {
      problem('periods', `Tundide ajad erinevad klassiti: ${l.trim()}`);
    } else if (/^Ebaõnnestus \(\d+\)/.test(l.trim())) {
      problem('scrape-failures', `Osa klasse jäi lugemata: ${l.trim()}`);
    } else if (/^\s*HOIATUS/.test(l) && !/HOIATUS\s+ujula:/.test(l)) {
      info.push(l.trim());
    }
    const m = /Muudatusi eelmisest korrast: (\d+)/.exec(l);
    if (m && Number(m[1]) >= MASS_CHANGE) {
      problem('mass-change', `Ühe uuendusega muutus ${m[1]} tunnipesa — kooli andmetes võib olla midagi valesti.`);
    }
  }
}

// --- 3. Live-andmed ---
let siteUp = false;
let siteError = '';
try {
  const data = await retry(() => getJson('data.json'));
  siteUp = true;
  const classes = Object.values(data.classes ?? {});
  const entries = classes.flatMap((c) => c.grid.flat(2));
  if (classes.length < 40) problem('classes', `Live'is on ainult ${classes.length} klassi.`);
  const noTeacher = entries.filter((e) => !e.teacher).length;
  if (entries.length && noTeacher / entries.length > 0.05) {
    problem('live-no-teachers', `Live'is on ${noTeacher}/${entries.length} tunnil õpetaja puudu.`);
  }
  if (data.notice) info.push(`Kooli teade tunniplaanis: ${data.notice}`);
  checked.data = true;
} catch (err) {
  siteError = err.message;
  problem('live-data', `Live data.json ei laadinud: ${err.message}`);
}
try {
  const swim = await getJson('swim.json');
  for (const p of swim.plans ?? []) if (p.stale) problem('swim-stale', `Ujula plaan "${p.name}" on vananenud — vaja üle kirjutada.`);
  const lastWeek = (swim.plans ?? []).flatMap((p) => p.weeks ?? []).sort().pop();
  if (lastWeek) info.push(`Ujula plaan kehtib kuni nädalani ${lastWeek}.`);
  checked.swim = true;
} catch (err) {
  info.push(`swim.json ei laadinud: ${err.message}`);
}
try {
  const menu = await getJson('menu.json');
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const days = Object.keys(menu.days ?? {});
  if (d.getDay() >= 1 && d.getDay() <= 5 && !days.includes(today)) info.push('Tänase päeva söökla menüüd pole.');
} catch { /* menüü on lisa */ }

// --- 4. Olek: teata uuest, mitte iga päev samast ---
let out;
if (!ghUp && !siteUp) {
  // Kumbki allikas ei vastanud ka pärast kordamist — viga on ilmselt selles
  // arvutis, mitte tunniplaanis. Olekut ei puutu: muidu kaoksid sealt päris
  // mured ja järgmine käivitus teataks neist kui uutest.
  const tries = RETRY_WAITS_MS.length + 1;
  out = {
    level: 'problem',
    newProblems: [{
      key: 'offline',
      text: `Ei GitHub ega ${SITE} vastanud (${tries} katset) — tõenäoliselt pole arvutil võrku. Kontroll jäi tegemata, olekut ei muudetud. GitHub: ${ghError} Live: ${siteError}`,
    }],
    ongoing: [],
    resolved: [],
    info,
    lastRun: null,
  };
} else {
  let state = {};
  try { state = JSON.parse(await readFile(STATE, 'utf8')); } catch { /* esimene kord */ }
  const now = Date.now();
  const next = {};
  const newProblems = [];
  const ongoing = [];
  for (const p of problems) {
    const prev = state[p.key];
    const alert = !prev || now - prev.alertedAt > REALERT_MS;
    next[p.key] = { firstSeen: prev?.firstSeen ?? new Date(now).toISOString(), alertedAt: alert ? now : prev.alertedAt };
    (alert ? newProblems : ongoing).push(p);
  }
  // Mida ei saanud kontrollida, selle kohta ei tea me midagi uut.
  const carried = Object.entries(SOURCE_KEYS)
    .filter(([source]) => !checked[source])
    .flatMap(([, keys]) => keys)
    .filter((k) => state[k] && !next[k]);
  for (const k of carried) next[k] = state[k];
  if (carried.length) info.push(`Kontrollimata jäi (allikas ei vastanud), varasem seis kehtib: ${carried.join(', ')}.`);
  const resolved = Object.keys(state).filter((k) => !next[k]);
  await mkdir(STATE_DIR, { recursive: true });
  await writeFile(STATE, JSON.stringify(next, null, 2) + '\n', 'utf8');

  const level = newProblems.length || resolved.length ? 'problem' : 'ok';
  out = { level, newProblems, ongoing, resolved, info, lastRun: last ? `${last.createdAt} ${last.conclusion}` : null };
}
console.log(JSON.stringify(out, null, 2));
