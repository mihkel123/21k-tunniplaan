// Muudatuste tuvastamise testid: node test-diff.mjs
import { diffClass, mergeLedger, swimLinks, swimStaleUpdate, parseLegend, sourceLacks, knownFrom, carryOver, isNewTimetable, subjectsOnly } from './scrape.mjs';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const P = Array.from({ length: 8 }, (_, i) => ({ n: i + 1, start: '8:00', end: '8:45' }));
const L = (subjectFull, teacher = 'Kask', room = '101') =>
  ({ subject: subjectFull.slice(0, 2).toUpperCase(), subjectFull, teacher, teacherFull: teacher, room, color: '#fff' });
const empty = () => Array.from({ length: 8 }, () => [[], [], [], [], []]);

let pass = 0;
const t = (name, fn) => { fn(); console.log(`  ok  ${name}`); pass++; };

t('identsed plaanid -> muudatusi pole', () => {
  const g = empty(); g[1][0] = [L('ajalugu')];
  assert.deepEqual(diffClass(g, structuredClone(g), P), {});
});

t('tund lisandus tühja pessa -> added', () => {
  const a = empty(), b = empty(); b[2][3] = [L('keemia')];
  assert.equal(diffClass(a, b, P)['2|3'].kind, 'added');
});

t('tund kadus -> removed', () => {
  const a = empty(), b = empty(); a[2][3] = [L('keemia')];
  const r = diffClass(a, b, P)['2|3'];
  assert.equal(r.kind, 'removed');
  assert.equal(r.wasSubject, 'keemia');
});

t('ruum muutus -> changed', () => {
  const a = empty(), b = empty();
  a[0][0] = [L('matemaatika', 'Kask', '314')];
  b[0][0] = [L('matemaatika', 'Kask', '999')];
  assert.equal(diffClass(a, b, P)['0|0'].kind, 'changed');
});

t('kolimine tühja pessa -> mõlemad otsad seotud', () => {
  const a = empty(), b = empty();
  a[2][0] = [L('inglise keel')];          // oli E 3. tund
  b[4][1] = [L('inglise keel')];          // nüüd T 5. tund
  const r = diffClass(a, b, P);
  assert.equal(r['2|0'].kind, 'removed');
  assert.equal(r['2|0'].movedTo.slot, 'T 5. tund');
  assert.equal(r['4|1'].kind, 'added');
  assert.equal(r['4|1'].movedFrom.slot, 'E 3. tund');
  assert.equal(r['4|1'].movedFrom.subject, 'inglise keel');
});

t('kolimine, kus vana pesa täitub muu ainega -> ikka seotud', () => {
  const a = empty(), b = empty();
  a[2][0] = [L('inglise keel')];
  b[2][0] = [L('kehaline kasvatus')];     // vana pesa ei jäänud tühjaks
  b[4][1] = [L('inglise keel')];
  const r = diffClass(a, b, P);
  assert.equal(r['2|0'].kind, 'changed');
  assert.equal(r['2|0'].movedTo.slot, 'T 5. tund');
  assert.equal(r['4|1'].movedFrom.slot, 'E 3. tund');
});

t('kaks ainet vahetavad kohta -> mõlemad seotud', () => {
  const a = empty(), b = empty();
  a[1][0] = [L('inglise keel')]; a[3][2] = [L('matemaatika')];
  b[1][0] = [L('matemaatika')];  b[3][2] = [L('inglise keel')];
  const r = diffClass(a, b, P);
  assert.ok(r['1|0'].movedTo && r['3|2'].movedTo, 'mõlemal peaks olema sihtkoht');
});

t('paralleelrühmad: ühe rühma õpetaja muutus -> changed', () => {
  const a = empty(), b = empty();
  a[0][0] = [L('vene keel', 'Sulg'), L('saksa keel', 'Morgenstern')];
  b[0][0] = [L('vene keel', 'Sulg'), L('saksa keel', 'Uus')];
  assert.equal(diffClass(a, b, P)['0|0'].kind, 'changed');
});

t('ledger: üle nädala vanad kirjed kustuvad, uued jäävad', () => {
  const prev = { '7A': {
    '0|0': { kind: 'changed', since: '2026-08-01' },   // vana
    '1|1': { kind: 'added',   since: '2026-08-25' },   // värske
  }};
  const merged = mergeLedger(prev, { '7A': { '2|2': { kind: 'removed' } } }, '2026-08-29');
  assert.ok(!merged['7A']['0|0'], '28 päeva vana kirje peaks kustuma');
  assert.ok(merged['7A']['1|1'], '4 päeva vana kirje peaks jääma');
  // Täpselt nädala vanune kirje on juba tunni järgmine kordus — läheb minema
  const nädal = mergeLedger({ '7A': { '3|3': { kind: 'added', since: '2026-08-22' } } }, {}, '2026-08-29');
  assert.ok(!nädal['7A']?.['3|3'], '7 päeva vana kirje peaks kustuma');
  assert.equal(merged['7A']['2|2'].since, '2026-08-29', 'uus kirje saab tänase kuupäeva');
});

t('ledger: vaheajal kraapija märke ei kustuta (sama reegel mis rakenduses)', () => {
  const hol = JSON.parse(readFileSync(new URL('./holidays.json', import.meta.url), 'utf8'));
  const prev = { '5D': { '2|1': { kind: 'changed', since: '2026-10-26' } } };
  assert.ok(mergeLedger(prev, {}, '2026-11-02', hol)['5D']?.['2|1'], 'esimesel koolipäeval alles');
  assert.ok(!mergeLedger(prev, {}, '2026-11-09', hol)['5D']?.['2|1'], 'koolinädal hiljem kadunud');
});

t('ledger: täna muutunud pesa kirjutab vana kirje üle', () => {
  const prev = { '7A': { '0|0': { kind: 'added', since: '2026-08-25' } } };
  const merged = mergeLedger(prev, { '7A': { '0|0': { kind: 'removed' } } }, '2026-08-29');
  assert.equal(merged['7A']['0|0'].kind, 'removed');
  assert.equal(merged['7A']['0|0'].since, '2026-08-29');
});

t('swimLinks: tunniplaani lehe ujula lingid absoluutseks', () => {
  const html = '<a href="/wp-content/includes/tunniplaan/ujula/ujula-tunniplaan-2026-II-paaritu.png">x</a> <a href="?klass=1A#s">1A</a>';
  assert.deepEqual(swimLinks(html), ['https://21k.ee/wp-content/includes/tunniplaan/ujula/ujula-tunniplaan-2026-II-paaritu.png']);
});

t('swimStaleUpdate: sama pilt ok, muutunud või kadunud -> stale, uus -> ainult hoiatus', () => {
  const swim = { plans: [{ name: 'a', url: 'A', sha256: '1', stale: false }, { name: 'b', url: 'B', sha256: '2', stale: false }] };
  let r = swimStaleUpdate(swim, ['A', 'B'], { A: '1', B: '2' });
  assert.equal(r.changed, false);
  assert.deepEqual(r.warnings, []);
  r = swimStaleUpdate(swim, ['A', 'C'], { A: '9', C: '3' });
  assert.equal(r.changed, true);
  assert.deepEqual(r.swim.plans.map((p) => p.stale), [true, true]);
  assert.equal(r.warnings.length, 3);
  // Allalaadimise tõrge ei muuda olekut
  r = swimStaleUpdate(swim, ['A', 'B'], {});
  assert.equal(r.changed, false);
  // Ülekirjutuse järel (uus räsi, stale: true käsitsi jäetud) pöördub tagasi
  r = swimStaleUpdate({ plans: [{ name: 'a', url: 'A', sha256: '1', stale: true }] }, ['A'], { A: '1' });
  assert.equal(r.swim.plans[0].stale, false);
});

t('parseLegend: õpetajad legendist (24.11.2026 kadusid need lahtritest)', () => {
  const html = "<h3 class='tunniplaan'>Legend</h3><table class='legend'><tr><th>Õppeained</th></tr>\n<tr><td>AJ - ajalugu (Vurma)<br>KK - liikumisõpetus (Raenok, ArutammAve)<br>DIP - Diplomaatia, protokoll ja etikett (Liivandi)<br>XX - märge<br></td></tr></table>";
  assert.deepEqual(parseLegend(html), {
    AJ: { full: 'ajalugu', teachers: ['Vurma'] },
    KK: { full: 'liikumisõpetus', teachers: ['Raenok', 'ArutammAve'] },
    DIP: { full: 'Diplomaatia, protokoll ja etikett', teachers: ['Liivandi'] },
    XX: { full: 'märge', teachers: [] },
  });
  assert.deepEqual(parseLegend('<p>legendi pole</p>'), {});
});

t('carryOver: õpetajad ja ruumid eelmisest, muutunud pesas legendist', () => {
  const e = (subject, teacher = '', room = '', teacherFull = '') => ({ subject, subjectFull: subject, teacher, teacherFull, room, color: '' });
  const previous = { classes: { '8D': { grid: [[
    [e('KK', 'Raenok', '118', 'Ivo Raenok'), e('KK', 'ArutammAve', '118', 'Ave Arutamm')],
    [e('AV', 'Stahlman', '214', 'Kätlin Stahlman'), e('ÕFP', 'Vodja', '301', 'V. Vodja')],
    [e('MA', 'Valdmets', '405', 'Tiia Valdmets')],
  ]] } } };
  const classes = { '8D': { grid: [[
    [e('KK'), e('KK')],          // sama pesa, sama sisu
    [e('ÕFP')],                  // arenguvestlus kadus
    [e('AJ')],                   // uus aine -> legend
  ]] } };
  assert.equal(sourceLacks(classes), true);
  const st = carryOver(classes, previous, { '8D': { AJ: { full: 'ajalugu', teachers: ['Valdmets'] } } });
  const row = classes['8D'].grid[0];
  assert.deepEqual(row[0].map((x) => [x.teacher, x.room]), [['Raenok', ''], ['ArutammAve', '']]);
  assert.deepEqual([row[1][0].teacher, row[1][0].room], ['Vodja', '']);
  assert.deepEqual([row[2][0].teacher, row[2][0].teacherFull, row[2][0].room], ['Valdmets', 'Tiia Valdmets', '']);
  assert.deepEqual(st, { carried: 3, subject: 0, legend: 1, unknown: 0, rooms: 0, noRoom: 4 });
  // Kui allikas õpetajad on, ei puututa midagi
  assert.equal(sourceLacks(previous.classes), false);
});

t('carryOver: ümber tõstetud tund saab õpetaja aine järgi, ruumi ei oletata', () => {
  const e = (subject, teacher = '', room = '') => ({ subject, subjectFull: subject, teacher, teacherFull: teacher && `N. ${teacher}`, room, color: '' });
  const previous = { classes: { '7A': { grid: [[
    [e('MA', 'Tamm', '201')],
    [e('IK', 'Mägi', '1'), e('IK', 'Soysal', '2')],
    [e('VK', 'A', '3'), e('VK', 'B', '4')],
    [e('VK', 'A', '3'), e('VK', 'C', '4')],
    [e('KE')],                               // ka eelmises teadmata
  ]] } } };
  const classes = { '7A': { grid: [[
    [e('IK'), e('IK')],
    [e('MA')],
    [e('KU')],
    [e('IK')],                               // üks rühm kahest: ei tea, kumb
    [e('KE')],
  ], [[e('VK'), e('VK')], [], [], [], []]] } };
  const st = carryOver(classes, previous, {});
  const g = classes['7A'].grid;
  assert.deepEqual(g[0][0].map((x) => x.teacher), ['Mägi', 'Soysal']);
  assert.deepEqual([g[0][1][0].teacher, g[0][1][0].teacherFull, g[0][1][0].room], ['Tamm', 'N. Tamm', '']);
  for (const x of [g[0][2][0], g[0][3][0], g[0][4][0], ...g[1][0]]) assert.equal(x.teacher, '');
  assert.deepEqual(st, { carried: 0, subject: 3, legend: 0, unknown: 5, rooms: 0, noRoom: 8 });
});

t('isNewTimetable: perioodivahetus jah, paar muudatust ei', () => {
  const classes = { '1A': { grid: [Array.from({ length: 5 }, () => [L('x')]), Array.from({ length: 5 }, () => [L('y')])] } };
  assert.equal(isNewTimetable(5, classes), true);
  assert.equal(isNewTimetable(2, classes), false);
  assert.equal(isNewTimetable(0, {}), false);
});

t('subjectsOnly: oletatud õpetaja täpsustumine ei ole muudatus, aine vahetus on', () => {
  const a = empty(), b = empty();
  a[0][0] = [L('ajalugu', '', '')]; b[0][0] = [L('ajalugu', 'Tamm', '')];
  a[1][0] = [L('keemia')]; b[1][0] = [L('füüsika')];
  assert.deepEqual(Object.keys(diffClass(subjectsOnly(a), subjectsOnly(b), P)), ['1|0']);
});

t('carryOver: ruum ainult siis, kui see on kindel', () => {
  const e = (subject, teacher = '', room = '') => ({ subject, teacher, teacherFull: '', room });
  const grid = () => Array.from({ length: 2 }, () => [[], [], [], [], []]);
  const A = grid(), B = grid();
  for (let d = 0; d < 5; d++) A[0][d] = [e('MA', 'Üks', '201')];            // alati 201
  A[1][0] = [e('KE', 'Kaks', '206')]; A[1][1] = [e('KE', 'Kaks', '206')];   // selles klassis alati 206
  B[1][4] = [e('KE', 'Kaks', '310')];                                       // aga mujal ka 310
  A[1][2] = [e('IK', 'Kolm', '1')]; A[1][3] = [e('IK', 'Kolm', '2')];       // kõigub
  const known = { classes: { '8A': { grid: A }, '8B': { grid: B } } };
  const N = grid();
  N[1][4] = [e('MA')];        // ümber tõstetud, õpetajal üks ruum -> 201
  N[1][0] = [e('KE')];        // sama pesa, klassil alati seal -> 206
  N[0][0] = [e('KE')];        // ümber tõstetud, õpetajal kaks ruumi -> teadmata
  N[1][2] = [e('IK')];        // sama pesa, aga ruum kõigub -> teadmata
  N[0][1] = [e('MA', 'Üks', '999')];   // kooli enda info jääb
  const classes = { '8A': { grid: N } };
  carryOver(classes, known, {});
  const room = (p, d) => [N[p][d][0].teacher, N[p][d][0].room];
  assert.deepEqual(room(1, 4), ['Üks', '201']);
  assert.deepEqual(room(1, 0), ['Kaks', '206']);
  assert.deepEqual(room(0, 0), ['Kaks', '']);
  assert.deepEqual(room(1, 2), ['Kolm', '']);
  assert.deepEqual(room(0, 1), ['Üks', '999']);
});

t('sourceLacks: õpetajad ja ruumid eraldi; knownFrom jätab ainult vajaliku', () => {
  const classes = { '1A': { lunch: ['x'], grid: [[[L('ajalugu', 'Kask', '')]]] } };
  assert.equal(sourceLacks(classes, 'teacher'), false);
  assert.equal(sourceLacks(classes, 'room'), true);
  assert.equal(sourceLacks({}, 'room'), false);
  assert.deepEqual(knownFrom(classes, 'x').classes['1A'],
    { grid: [[[{ subject: 'AJ', teacher: 'Kask', teacherFull: 'Kask', room: '' }]]] });
});

console.log(`\n${pass} testi läbitud.`);
