// Jõulukujunduse kuupäevaloogika: node test-xmas.mjs
import { adventSundays, xmasState } from './xmas.js';
import assert from 'node:assert/strict';

let pass = 0;
const t = (name, fn) => { fn(); console.log(`  ok  ${name}`); pass++; };
const d = (s) => { const [y, m, day] = s.split('-').map(Number); return new Date(y, m - 1, day, 12); };
const ymd = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;

t('advendipühapäevad 2026: 29.11, 6.12, 13.12, 20.12', () => {
  assert.deepEqual(adventSundays(2026).map(ymd), ['2026-11-29', '2026-12-06', '2026-12-13', '2026-12-20']);
});

t('kui 24.12 on pühapäev, on see 4. advent (2023)', () => {
  assert.deepEqual(adventSundays(2023).map(ymd), ['2023-12-03', '2023-12-10', '2023-12-17', '2023-12-24']);
});

t('kui 25.12 on pühapäev, on 4. advent nädal varem (2022)', () => {
  assert.equal(ymd(adventSundays(2022)[3]), '2022-12-18');
});

t('hooaeg: 1. advendist 6. jaanuarini', () => {
  assert.equal(xmasState(d('2026-11-28')).on, false);
  assert.equal(xmasState(d('2026-11-29')).on, true);
  assert.equal(xmasState(d('2027-01-06')).on, true);
  assert.equal(xmasState(d('2027-01-07')).on, false);
  assert.equal(xmasState(d('2026-07-01')).on, false);
  assert.equal(xmasState(d('2027-01-02')).on, true);   // eelmise aasta hooaeg
});

t('küünlad: üks süttib igal advendipühapäeval', () => {
  assert.deepEqual(xmasState(d('2026-11-30')).advent, { lit: 1, title: '1. advent', sub: 'jõuludeni 24 päeva' });
  assert.equal(xmasState(d('2026-12-05')).advent.lit, 1);
  assert.equal(xmasState(d('2026-12-06')).advent.lit, 2);
  assert.equal(xmasState(d('2026-12-20')).advent.lit, 4);
});

t('loendur: ainsus viimasel päeval, siis jõululaupäev ja pühad', () => {
  assert.equal(xmasState(d('2026-12-23')).advent.sub, 'jõuludeni 1 päev');
  assert.deepEqual(xmasState(d('2026-12-24')).advent, { lit: 4, title: 'Jõululaupäev', sub: 'häid jõule!' });
  assert.equal(xmasState(d('2026-12-26')).advent.title, 'Häid jõule!');
});

t('pärast pühi jääb lumi ja kett, küünlad kaovad', () => {
  assert.deepEqual(xmasState(d('2026-12-27')), { on: true, advent: null });
  assert.deepEqual(xmasState(d('2027-01-05')), { on: true, advent: null });
});

t('kellaaeg ei loe: hilisõhtu ja varahommik annavad sama päeva', () => {
  assert.deepEqual(xmasState(new Date(2026, 11, 6, 0, 5)).advent.lit, 2);
  assert.deepEqual(xmasState(new Date(2026, 11, 5, 23, 55)).advent.lit, 1);
});

console.log(`\n${pass} testi läbitud.`);
