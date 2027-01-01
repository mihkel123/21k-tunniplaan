// Päevaloogika testid: node test-schedule.mjs
import { defaultDate, holidayOn, isSchoolDay, relativeLabel, isFreshChange, weekdayIndex, iso, easterSunday, nthWeekday, notableOn, namesOn, overrideOn, noticesOn, parseLunch, eatingHalf, entryKey, choiceKey, cellIsOptional, onlyOptionalChanged, collectChoices, isoWeekKey, parseSwimToken, swimAt, swimGroups, swimIssues } from './schedule.js';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const H = JSON.parse(readFileSync('./holidays.json', 'utf8'));
const at = (s) => new Date(s);           // kohalik aeg
const d = (s) => iso(defaultDate(H, at(s), '7A'));

let pass = 0;
const t = (name, fn) => { fn(); console.log(`  ok  ${name}`); pass++; };

// Kraabitud failide (data.json) kontroll: ainult hoiatus. Testid jooksevad
// töövoos ENNE kraapimist, nii et punane test lukustaks vigased andmed sisse —
// 22.12.2026 peatas üks tühi söögiaeg uuendused kümneks päevaks.
const kraabitud = (name, fn) => {
  try { t(name, fn); } catch (err) { console.log(`  HOIATUS  ${name}: ${String(err.message).split('\n')[0]}`); }
};

// --- 16:00 lävi ---
t('kolmapäev 15:59 -> täna', () => assert.equal(d('2026-09-02T15:59'), '2026-09-02'));
t('kolmapäev 16:00 -> homme', () => assert.equal(d('2026-09-02T16:00'), '2026-09-03'));
t('kolmapäev 16:01 -> homme', () => assert.equal(d('2026-09-02T16:01'), '2026-09-03'));
t('kolmapäev 23:59 -> homme', () => assert.equal(d('2026-09-02T23:59'), '2026-09-03'));
t('neljapäev 00:30 -> ikka neljapäev (mitte reede)', () => assert.equal(d('2026-09-03T00:30'), '2026-09-03'));
t('neljapäev 02:00 -> neljapäev (kasutaja 4pm-2am aken)', () => assert.equal(d('2026-09-03T02:00'), '2026-09-03'));
t('neljapäev 03:00 -> neljapäev', () => assert.equal(d('2026-09-03T03:00'), '2026-09-03'));
t('neljapäev 08:00 -> neljapäev', () => assert.equal(d('2026-09-03T08:00'), '2026-09-03'));

// --- nädalavahetus ---
t('reede 16:00 -> esmaspäev', () => assert.equal(d('2026-09-04T16:00'), '2026-09-07'));
t('laupäev keskpäev -> esmaspäev', () => assert.equal(d('2026-09-05T12:00'), '2026-09-07'));
t('pühapäev 20:00 -> esmaspäev', () => assert.equal(d('2026-09-06T20:00'), '2026-09-07'));
t('pühapäev 09:00 -> esmaspäev', () => assert.equal(d('2026-09-06T09:00'), '2026-09-07'));

// --- koolivaheajad ---
t('sügisvaheaja esimene päev on vaba', () => assert.ok(holidayOn(H, at('2026-10-26T09:00'), '7A')));
t('sügisvaheaja viimane päev on vaba', () => assert.ok(holidayOn(H, at('2026-11-01T09:00'), '7A')));
t('sügisvaheaja eelne reede on koolipäev', () => assert.ok(isSchoolDay(H, at('2026-10-23T09:00'), '7A')));
t('reede enne sügisvaheaega 16:00 -> vaheaja järgne esmaspäev', () =>
  assert.equal(d('2026-10-23T16:00'), '2026-11-02'));
t('vaheaja sees -> esimene koolipäev pärast vaheaega', () =>
  assert.equal(d('2026-10-28T10:00'), '2026-11-02'));
t('jõuluvaheaeg katab uusaasta', () => assert.ok(holidayOn(H, at('2027-01-01T10:00'), '7A')));
t('3. jaanuar veel vaheaeg, 4. jaanuar juba kool', () => {
  assert.ok(holidayOn(H, at('2027-01-03T10:00'), '7A'));
  assert.ok(!holidayOn(H, at('2027-01-04T10:00'), '7A'));
});

// --- klassipõhised erandid ---
t('kevadvaheaeg kehtib 7. klassile', () => assert.ok(holidayOn(H, at('2027-04-13T10:00'), '7A')));
t('kevadvaheaeg EI kehti 12. klassile', () => assert.ok(!holidayOn(H, at('2027-04-13T10:00'), '12A')));
t('suvevaheaeg EI kehti 9. ega 12. klassile', () => {
  assert.ok(!holidayOn(H, at('2027-06-10T10:00'), '9B'));
  assert.ok(!holidayOn(H, at('2027-06-10T10:00'), '12A'));
  assert.ok(holidayOn(H, at('2027-06-10T10:00'), '8B'));
});

// --- riigipüha ---
t('suur reede on vaba', () => assert.ok(holidayOn(H, at('2027-03-26T09:00'), '7A')));
t('neljapäev enne suurt reedet 16:00 -> hüppab üle esmaspäeva', () =>
  assert.equal(d('2027-03-25T16:00'), '2027-03-29'));

// --- sildid ja värskus ---
t('sildid Täna/Homme', () => {
  const now = at('2026-09-02T10:00');
  assert.equal(relativeLabel(at('2026-09-02T00:00'), now), 'Täna');
  assert.equal(relativeLabel(at('2026-09-03T00:00'), now), 'Homme');
  assert.equal(relativeLabel(at('2026-09-04T00:00'), now), null);
});
t('muudatus aegub täpselt koolinädalaga', () => {
  // Kolmapäev. Eelmisel kolmapäeval tehtud muudatus ei tohi siin enam paista:
  // see on sama tunni järgmine kordus, kus plaan on ammu paigas.
  const kolmapäev = at('2026-09-16T10:00');
  assert.ok(isFreshChange({ since: '2026-09-15' }, kolmapäev), '1 päev -> värske');
  assert.ok(isFreshChange({ since: '2026-09-10' }, kolmapäev), '6 päeva -> värske');
  assert.ok(!isFreshChange({ since: '2026-09-09' }, kolmapäev), '7 päeva ehk eelmine kolmapäev -> kadunud');
  assert.ok(!isFreshChange({ since: '2026-09-02' }, kolmapäev), '14 päeva -> kadunud');
  assert.ok(!isFreshChange({}, kolmapäev), 'ilma kuupäevata kirje pole värske');
  assert.ok(!isFreshChange({ since: 'praht' }, kolmapäev), 'vigane kuupäev pole värske');

  // Ajavöönd ei tohi piiri nihutada: new Date('2026-09-09') oleks UTC kesköö
  // ehk Eesti suveajal 3 h varem kui kohalik, ja kirje elaks peaaegu päeva üle.
  const päevaAlgus = at('2026-09-16T00:00');
  const päevaLõpp = at('2026-09-16T23:59');
  assert.equal(isFreshChange({ since: '2026-09-09' }, päevaAlgus), false);
  assert.equal(isFreshChange({ since: '2026-09-09' }, päevaLõpp), false);
  assert.equal(isFreshChange({ since: '2026-09-10' }, päevaAlgus), true);
  assert.equal(isFreshChange({ since: '2026-09-10' }, päevaLõpp), true);
});
t('vaheaeg ei söö muudatuse akent (uus plaan 26.10.2026)', () => {
  const hol = JSON.parse(readFileSync(new URL('./holidays.json', import.meta.url), 'utf8'));
  const e = { since: '2026-10-26' };   // sügisvaheaja esimene päev
  assert.ok(isFreshChange(e, at('2026-11-01T12:00'), hol), 'vaheajal näha');
  assert.ok(isFreshChange(e, at('2026-11-02T08:00'), hol), 'esimesel koolipäeval näha');
  assert.ok(isFreshChange(e, at('2026-11-06T08:00'), hol), 'terve esimese koolinädala näha');
  assert.ok(!isFreshChange(e, at('2026-11-09T08:00'), hol), 'järgmisel esmaspäeval kadunud');
  // Ilma holidays-failita: ainult nädalavahetused, seega aegub 2.11.
  assert.ok(!isFreshChange(e, at('2026-11-02T08:00')), 'failita loetakse vaheaeg koolipäevadeks');
});
t('classCards käivad ainult oma klassile ja tunde ei asenda', () => {
  const ov = { days: { '2026-11-02': { classCards: { '4B': [{ emoji: '❓', title: '09:00 · Kuldvillak' }] } } } };
  const r = overrideOn(ov, at('2026-11-02T08:00'), '4B');
  assert.deepEqual(r.events, [], 'päev ei ole asendatud');
  assert.equal(r.cards[0].title, '09:00 · Kuldvillak');
  assert.equal(overrideOn(ov, at('2026-11-02T08:00'), '4A'), null, 'teisele klassile midagi');
});
t('nädalapäeva indeks: E=0 … P=6', () => {
  assert.equal(weekdayIndex(at('2026-08-31T00:00')), 0);  // esmaspäev
  assert.equal(weekdayIndex(at('2026-09-06T00:00')), 6);  // pühapäev
});

/* ---------- Riigipühad, tähtpäevad, nimepäevad ---------- */

const notable = JSON.parse(readFileSync(new URL('./notabledays.json', import.meta.url), 'utf8'));
const namedays = JSON.parse(readFileSync(new URL('./namedays.json', import.meta.url), 'utf8'));
const on = (s) => new Date(`${s}T12:00:00`);

t('õppeaasta väliseid päevi koolipäevaks ei loeta', () => {
  // 31. august 2026 on esmaspäev, aga õppeaasta algab 1. septembril.
  // Ilma selle kontrollita näitas rakendus tunde päeval, mida polnud.
  const enne = at('2026-08-31T12:00:00');
  assert.equal(isSchoolDay(H, enne, '1A'), false);
  assert.equal(isSchoolDay(H, enne, '12A'), false);
  assert.equal(holidayOn(H, enne, '1A').name, 'Suvevaheaeg');
  assert.equal(holidayOn(H, enne, '1A').until, '2026-08-31', 'vaheaeg lõpeb päev enne algust');

  // Esimene koolipäev on tavaline päev.
  const algus = at('2026-09-01T12:00:00');
  assert.equal(isSchoolDay(H, algus, '1A'), true);
  assert.equal(holidayOn(H, algus, '1A'), null);
});

t('enne õppeaasta algust avades näidatakse esimest koolipäeva', () => {
  assert.equal(d('2026-08-30T10:00:00'), '2026-09-01');
  assert.equal(d('2026-08-31T10:00:00'), '2026-09-01', 'ka 31. augustil, mis on esmaspäev');
});

t('ülestõusmispühad arvutatakse õigesti', () => {
  // Teadaolevad kuupäevad; 2027 langeb kokku holidays.json-i suure reedega.
  assert.equal(iso(easterSunday(2024)), '2024-03-31');
  assert.equal(iso(easterSunday(2025)), '2025-04-20');
  assert.equal(iso(easterSunday(2026)), '2026-04-05');
  assert.equal(iso(easterSunday(2027)), '2027-03-28');
});

t('kuu n-s nädalapäev', () => {
  assert.equal(iso(nthWeekday(2026, 5, 0, 2)), '2026-05-10', 'emadepäev');
  assert.equal(iso(nthWeekday(2026, 11, 0, 2)), '2026-11-08', 'isadepäev');
  assert.equal(iso(nthWeekday(2026, 10, 6, 3)), '2026-10-17', 'hõimupäev');
});

t('kindla kuupäevaga tähtpäevad', () => {
  assert.deepEqual(notableOn(notable, on('2026-02-24')).map((x) => x.name), ['Iseseisvuspäev']);
  assert.deepEqual(notableOn(notable, on('2026-03-14')).map((x) => x.name), ['Emakeelepäev']);
  assert.deepEqual(notableOn(notable, on('2026-11-10')).map((x) => x.name), ['Mardipäev']);
  assert.deepEqual(notableOn(notable, on('2026-08-28')), [], 'tavaline päev on tühi');
});

t('liikuvad tähtpäevad tulevad ülestõusmispühadest', () => {
  // 2027: ülestõusmispühad 28.03, seega suur reede 26.03 ja vastlapäev 09.02.
  assert.deepEqual(notableOn(notable, on('2027-03-26')).map((x) => x.name), ['Suur reede']);
  assert.deepEqual(notableOn(notable, on('2027-03-28')).map((x) => x.name), ['Ülestõusmispühad']);
  assert.deepEqual(notableOn(notable, on('2027-02-09')).map((x) => x.name), ['Vastlapäev']);
});

t('suur reede klapib holidays.json-iga', () => {
  // Kaks sõltumatut allikat peavad sama päeva ütlema, muidu on üks vale.
  for (const h of H.publicHolidays ?? []) {
    const names = notableOn(notable, on(h.date)).map((x) => x.name.toLowerCase());
    assert.ok(names.includes(h.name.toLowerCase()),
      `${h.date} ${h.name} peaks olema ka notabledays.json-is, sain: ${names}`);
  }
});

t('igal tähtpäeval on emoji', () => {
  // Ilma selleta jääb uue päeva lisamisel emoji vaikselt puudu ja rida
  // kukub tagasi üldisele ikoonile, ilma et keegi seda märkaks.
  const ilma = notable.days.filter((d) => !d.emoji).map((d) => d.name);
  assert.deepEqual(ilma, [], `emojita: ${ilma.join(', ')}`);
});

t('tähtpäeva nimi algab suurtähega', () => {
  // Nimi läheb ekraanile sellisena, nagu ta failis on — väiketähega kirje
  // paistaks reas kohe välja.
  const vale = notable.days.filter((d) => d.name[0] !== d.name[0].toUpperCase());
  assert.deepEqual(vale.map((d) => d.name), []);
});

t('nimepäevad on igal päeval, ka liigaastal', () => {
  assert.deepEqual(namesOn(namedays, on('2026-08-29')), ['Õnne', 'Õnnela']);
  assert.ok(namesOn(namedays, on('2024-02-29')).length, 'liigapäeval on samuti nimed');
  assert.equal(Object.keys(namedays.days).length, 366);
});

/* ---------- Erandpäevad ---------- */

const OV = JSON.parse(readFileSync(new URL('./overrides.json', import.meta.url), 'utf8'));

t('erandpäev asendab tavalise päeva', () => {
  const sept1 = at('2026-09-01T12:00:00');
  const r = overrideOn(OV, sept1, '1A');
  assert.ok(r, '1. septembril peab erand olema');
  assert.match(r.notice, /Tavalisi tunde ei ole/);
  assert.deepEqual(r.events.map((e) => `${e.at} ${e.title}`),
    ['10:00 Aktus', 'pärast aktust Klassijuhatajatund']);
});

t('klassijuhatajatund enne aktust jääb ka järjekorras ette', () => {
  // 2AB ja 3.-4. klassidel on klassijuhatajatund kell 11.00, aktus 12.00.
  const r = overrideOn(OV, at('2026-09-01T12:00:00'), '3A');
  assert.deepEqual(r.events.map((e) => e.at), ['11:00', '12:00']);
  assert.equal(r.events[0].title, 'Klassijuhatajatund');
});

t('12. klass käib kahel aktusel', () => {
  const r = overrideOn(OV, at('2026-09-01T12:00:00'), '12A');
  assert.equal(r.events.length, 3);
  assert.deepEqual(r.events.map((e) => e.at), ['10:00', '12:00', 'pärast aktust']);
});

t('tavalisel päeval erandit ei ole', () => {
  assert.equal(overrideOn(OV, at('2026-09-02T12:00:00'), '1A'), null);
  assert.equal(overrideOn(OV, at('2026-09-01T12:00:00'), 'puudub'), null, 'tundmatu klass');
  assert.equal(overrideOn(null, at('2026-09-01T12:00:00'), '1A'), null, 'faili puudumine ei lõhu');
});

kraabitud('kõik klassid on igal erandpäeval kaetud', () => {
  // Kui kool lisab klassi, peab see siin välja tulema, mitte lapse ekraanil.
  const data = JSON.parse(readFileSync(new URL('./data.json', import.meta.url), 'utf8'));
  for (const [kuupäev, day] of Object.entries(OV.days)) {
    // Teatepäev (streik) ei asenda tunniplaani ega vaja klasside loendit
    if (!Object.keys(day.classes ?? {}).length) continue;
    const puudu = data.classOrder.filter((k) => !day.classes[k]?.length);
    assert.deepEqual(puudu, [], `${kuupäev}: katmata klassid ${puudu}`);
  }
});

t('erandpäeval on pealkiri ja sündmused on ajas järjekorras', () => {
  for (const [kuupäev, day] of Object.entries(OV.days)) {
    assert.ok(day.title, `${kuupäev}: pealkiri puudub, bänner jääks tühjaks`);
    for (const [klass, events] of Object.entries(day.classes)) {
      const ajad = events.map((e) => e.at);
      const sorditud = [...ajad].sort((a, b) => {
        const m = (t) => { const [h, x] = t.split(':').map(Number); return h * 60 + x; };
        return m(a) - m(b);
      });
      assert.deepEqual(ajad, sorditud, `${kuupäev} ${klass}: sündmused pole ajas`);
      for (const e of events) {
        assert.ok(e.title, `${kuupäev} ${klass}: sündmusel pole pealkirja`);
        // Ilm käib välisürituse kaardile ainult siis, kui kellaaeg on loetav
        if (e.outdoor) assert.match(e.at, /^\d{1,2}:\d{2}$/, `${kuupäev} ${klass}: "${e.at}" ei anna ilma`);
      }
    }
  }
});

t('teade ilmub oma aknas ja kaob ise ära', () => {
  const nimi = (d) => noticesOn(OV, at(`${d}T10:00`)).map((n) => n.title);
  // Huviringide riba on üleval 25.09-ni — koosoleku oma algab alles pärast,
  // et kaks teadet korraga ei muudaks mõlemat märkamatuks.
  assert.deepEqual(nimi('2026-09-25'), []);
  assert.deepEqual(nimi('2026-09-26'), ['Lastevanemate üldkoosolek']);
  assert.deepEqual(nimi('2026-10-01'), ['Lastevanemate üldkoosolek'], 'koosoleku päeval veel');
  assert.deepEqual(nimi('2026-10-02'), [], 'järgmisel päeval kadunud');
});

t('noticesOn ei kuku läbi puuduvate otste ja vigase sisendiga', () => {
  const täna = at('2026-10-05T10:00');
  assert.deepEqual(noticesOn(null, täna), []);
  assert.deepEqual(noticesOn({}, täna), []);
  // Lahtine ots kummaski suunas
  assert.equal(noticesOn({ notices: [{ title: 'X', from: '2026-01-01' }] }, täna).length, 1);
  assert.equal(noticesOn({ notices: [{ title: 'X', to: '2026-12-31' }] }, täna).length, 1);
  // Pealkirjata kirje jäetakse vahele, muidu oleks riba tühi
  assert.deepEqual(noticesOn({ notices: [{ text: 'ilma pealkirjata' }] }, täna), []);
});

t('teadete lisainfo on õige kujuga', () => {
  // overrides.json on käsitsi hooldatav — kirjaviga lingis või details'is
  // jõuaks muidu otse päris kasutajateni.
  for (const n of OV.notices ?? []) {
    if (n.details != null) {
      assert.ok(Array.isArray(n.details) && n.details.every((p) => typeof p === 'string' && p.trim()),
        `${n.title}: details peab olema tekstilõikude loend`);
    }
    if (n.link != null) {
      assert.match(n.link.href ?? '', /^https:\/\//, `${n.title}: link.href peab algama https://`);
      assert.ok(n.link.label?.trim(), `${n.title}: lingil peab olema label`);
    }
    if (n.from && n.to) assert.ok(n.from <= n.to, `${n.title}: from on pärast to-d`);
  }
});

t('särkide teade on üleval tähtajani', () => {
  const nimi = (d) => noticesOn(OV, at(`${d}T10:00`)).map((n) => n.title);
  assert.deepEqual(nimi('2026-10-15'), ['Kunstinädala särgid ja pusad']);
  assert.deepEqual(nimi('2026-11-10'), ['Kunstinädala särgid ja pusad'], 'tähtaja päeval veel');
  assert.deepEqual(nimi('2026-11-11'), []);
});

t('teatepäev: riba ja kaardid käivad tunniplaani peale, mitte asemele', () => {
  const streik = overrideOn(OV, at('2026-09-22T08:00:00'), '7A');
  assert.ok(streik, 'teatepäev peab kõigile klassidele kehtima');
  assert.deepEqual(streik.events, [], 'sündmusi pole — tunniplaan jääb kehtima');
  assert.deepEqual(streik.cancel, [2], '2. tund ei toimu');
  assert.equal(streik.cards.length, 1);
  assert.ok(streik.cancelNote);
  // Teade käib kogu koolile, ka klassile, mida klasside loendis pole
  assert.ok(overrideOn(OV, at('2026-09-22T08:00:00'), '12C'));

  // Täispäeva erand käitub endiselt vanamoodi: kirjas olemata klass saab
  // tavalise tunniplaani, mitte riba "tunde ei ole" koos tundidega.
  assert.equal(overrideOn(OV, at('2026-09-18T08:00:00'), 'puudub'), null);
  assert.ok(overrideOn(OV, at('2026-09-18T08:00:00'), '7A').events.length);
});

t('spordipäev: iga klass saab oma astme kava', () => {
  const day = OV.days['2026-09-18'];
  assert.equal(day.title, '🏃 Spordipäev');
  const nimed = (k) => day.classes[k].map((e) => e.title);
  assert.deepEqual(nimed('1A'), ['Sügismatk Kadriorgu']);
  assert.deepEqual(nimed('4B'), ['Matk']);
  // 3. klass algab varem kui 2. klass — plakatil on need vastupidi lugeda
  assert.equal(day.classes['3A'][0].at, '8:30');
  assert.equal(day.classes['2A'][0].at, '11:00');
  // Jalgpall ainult 8.-12. klassile, noorematel mitte
  const jalgpall = (k) => day.classes[k].some((e) => e.title.startsWith('Jalgpall'));
  assert.equal(jalgpall('7A'), false);
  assert.equal(jalgpall('8A'), true);
  assert.equal(day.classes['8A'].find((e) => e.title.startsWith('Jalgpall')).at, '10:00');
  assert.equal(day.classes['11A'].find((e) => e.title.startsWith('Jalgpall')).at, '12:00');
  // 5.-8. jooksevad hiljem kui 9.-12.
  assert.equal(day.classes['7A'][1].at, '10:15');
  assert.equal(day.classes['9A'][1].at, '09:00');
});

/* ---------- Söögivahetund ---------- */

const hhmm = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
const vahemik = (v) => (v ? `${hhmm(v.start)}-${hhmm(v.end)}` : null);

t('lihtne söömise aken ilma märkuseta', () => {
  const r = parseLunch('11:30 - 11:45');
  assert.equal(vahemik(r.eat), '11:30-11:45');
  assert.equal(r.note, null);
  assert.equal(r.shift, null);
});

t('30-min vahetund tuletatakse kooli reegli järgi', () => {
  // :30 ja :45 algus -> söömine vahetunni alguses
  assert.equal(vahemik(parseLunch('11:30 - 11:45').break), '11:30-12:00');
  assert.equal(vahemik(parseLunch('11:45 - 12:00').break), '11:45-12:15');
  // :00 algus -> vahetund algab 15 min enne söömist
  assert.equal(vahemik(parseLunch('11:00 - 11:15').break), '10:45-11:15');
});

t('1.-2. klassi 20-minutilisest aknast vahetundi ei tuletata', () => {
  // Need ei mahu kooli ametlikku üheksa sloti loendisse — parem vähem kui vale.
  assert.equal(parseLunch('11:00 - 11:20').break, null, '20 min aken, kuigi algus :00');
  assert.equal(parseLunch('11:40 - 12:00').break, null);
  assert.equal(parseLunch('10:50 - 11:10').break, null);
});

t('nihe loetakse välja koos tunni numbriga', () => {
  const r = parseLunch('11:00 - 11:15 4. tund algab ja lõppeb 15 min hiljem 4. tund kestab 11.15-12.00');
  assert.deepEqual(r.shift, { periodN: 4, start: 11 * 60 + 15, end: 12 * 60 });
  assert.equal(r.note, '4. tund algab ja lõppeb 15 min hiljem');
});

t('punkt kooloni asemel ei sega — kool kirjutab ühes kirjes 13.15', () => {
  const r = parseLunch('13:00 - 13.15 6. tund algab ja lõppeb 15 min hiljem 6. tund kestab 13.15-14.00');
  assert.equal(vahemik(r.eat), '13:00-13:15');
  assert.equal(vahemik(r.break), '12:45-13:15');
  assert.deepEqual(r.shift, { periodN: 6, start: 13 * 60 + 15, end: 14 * 60 });
});

t('paaristunni märkus jääb alles, nihet ei ole', () => {
  const r = parseLunch('11:30 - 11:45 Söömine on pärast paaristundi. 5. tund algab kell 12.00');
  assert.equal(vahemik(r.break), '11:30-12:00');
  assert.equal(r.shift, null, 'kool ütleb ainult algusaja, mis on standardne');
  assert.equal(r.note, 'Söömine on pärast paaristundi. 5. tund algab kell 12.00');
});

t('tühi või vigane lahter annab null', () => {
  assert.equal(parseLunch(''), null);
  assert.equal(parseLunch(null), null);
  assert.equal(parseLunch('Söömist ei ole'), null, 'kellaaegadeta tekst');
  assert.equal(parseLunch('11:00'), null, 'ainult üks kellaaeg');
});

kraabitud('kõik 230 päris kirjet parsivad ja vahetunnid langevad kooli loendisse', () => {
  const data = JSON.parse(readFileSync(new URL('./data.json', import.meta.url), 'utf8'));
  // Kooli tundide-ajad lehe ametlikud üheksa söögivahetundi.
  const ametlik = new Set(['09:45-10:15', '10:30-11:00', '10:45-11:15', '11:30-12:00',
    '11:45-12:15', '12:30-13:00', '12:45-13:15', '13:30-14:00', '13:45-14:15']);
  let parsis = 0, vahetunde = 0, ilma = 0;
  for (const k of data.classOrder) {
    for (const l of data.classes[k].lunch) {
      const r = parseLunch(l);
      assert.ok(r, `${k}: ei parsinud "${l}"`);
      parsis++;
      if (r.break) {
        vahetunde++;
        assert.ok(ametlik.has(vahemik(r.break)), `${k}: vahetund ${vahemik(r.break)} pole kooli loendis`);
      } else {
        ilma++;
        assert.equal(r.eat.end - r.eat.start, 20, `${k}: vahetunnita kirje peaks olema 20-min aken`);
      }
    }
  }
  assert.equal(parsis, 230);
  assert.equal(vahetunde, 195);
  assert.equal(ilma, 35, '1A-1E, 2C, 2D viie päeva kohta');
});

t('eatingHalf ütleb, kummas vahetunni pooles klass sööb', () => {
  // :30 ja :45 algused — vahetund algab söömisega, klass läheb kohe.
  assert.equal(eatingHalf(parseLunch('11:30 - 11:45')), 'algus');
  assert.equal(eatingHalf(parseLunch('10:45 - 11:00')), 'algus');
  // :00 algus — vahetund algas 15 min varem, söömine on selle lõpus.
  assert.equal(eatingHalf(parseLunch('11:00 - 11:15')), 'lõpp');
  // 1.-2. klassi 20-min aken: vahetundi pole, siis pole ka poolt.
  assert.equal(eatingHalf(parseLunch('11:00 - 11:20')), null);
  assert.equal(eatingHalf(null), null);
});

kraabitud('7A nädal: vahetund on iga päev 30 minutit', () => {
  const data = JSON.parse(readFileSync(new URL('./data.json', import.meta.url), 'utf8'));
  for (const lahter of data.classes['7A'].lunch) {
    const r = parseLunch(lahter);
    assert.ok(r.break, `7A vahetund puudub: ${lahter}`);
    assert.equal(r.break.end - r.break.start, 30);
  }
});

/* ---------- Rühma- ja osalusvalikud ---------- */

const e = (subjectFull, teacher) => ({ subject: subjectFull.slice(0, 2).toUpperCase(), subjectFull, teacher });

t('choiceKey ei sõltu rühmade järjekorrast lahtris', () => {
  const a = e('inglise keel', 'Mägi');
  const b = e('inglise keel', 'Soysal');
  assert.equal(choiceKey([a, b]), choiceKey([b, a]));
  // Aga õpetaja on võtme sees: kaks lastekoori sama ainekoodiga on eri valikud.
  assert.notEqual(entryKey(e('lastekoor', 'Õmblus')), entryKey(e('lastekoor', 'Urbel')));
});

t('cellIsOptional: valikuline ainult siis, kui kõik rühmad on valikulised', () => {
  assert.equal(cellIsOptional([e('tugiõpe', 'Kask')]), true);
  assert.equal(cellIsOptional([e('lastekoor', 'Õmblus'), e('meeskoor', 'Kerge')]), true);
  // Untis annab arenguvestlusele ainult lühinime (subjectFull on tühi)
  assert.equal(cellIsOptional([{ subject: 'Arenguvestlus', subjectFull: '', teacher: 'Stahlman' }]), true);
  assert.equal(cellIsOptional([{ subject: 'VV', subjectFull: 'vestlus vanemaga', teacher: 'X' }]), true);
  assert.equal(cellIsOptional([e('inglise keel', 'Mägi'), e('inglise keel', 'Soysal')]), false);
  // Segalahter jääb kohustuslikuks: ühest tunnist pääsu pole.
  assert.equal(cellIsOptional([e('tugiõpe', 'Kask'), e('matemaatika', 'Tamm')]), false);
  assert.equal(cellIsOptional([]), false);
});

t('collectChoices: küsib ainult seal, kus on midagi valida', () => {
  const data = { classes: { X: { grid: [
    [[e('matemaatika', 'Tamm')], [e('tugiõpe', 'Kask')]],
    [[e('inglise keel', 'Mägi'), e('inglise keel', 'Soysal')], []],
  ] } } };
  const got = collectChoices(data, 'X');
  // Üksik kohustuslik tund ja tühi lahter jäävad välja.
  assert.deepEqual(got.map((c) => c.cell.map((x) => x.subjectFull)),
    [['tugiõpe'], ['inglise keel', 'inglise keel']]);
  assert.deepEqual(got.map((c) => c.optional), [true, false]);
});

t('collectChoices: korduv valik tuleb nimekirja üks kord', () => {
  const cell = [e('inglise keel', 'Mägi'), e('inglise keel', 'Soysal')];
  const data = { classes: { X: { grid: [[cell, cell], [cell, null]] } } };
  assert.equal(collectChoices(data, 'X').length, 1);
});

t('collectChoices: tundmatu klass ja puuduv tunniplaan ei lõhu midagi', () => {
  assert.deepEqual(collectChoices({ classes: {} }, 'X'), []);
  assert.deepEqual(collectChoices(null, 'X'), []);
});

kraabitud('7A: iga valikuline tund on nimekirjast leitav ja võtmed on unikaalsed', () => {
  const data = JSON.parse(readFileSync(new URL('./data.json', import.meta.url), 'utf8'));
  const got = collectChoices(data, '7A');
  assert.ok(got.length > 0);
  assert.equal(new Set(got.map((c) => c.key)).size, got.length);
  // Esimese tunni koorid on valikulised, keelerühmad kohustuslikud.
  const koor = got.find((c) => c.cell.some((x) => x.subjectFull === 'lastekoor'));
  assert.ok(koor && koor.optional);
  const keeled = got.find((c) => c.cell.some((x) => x.subjectFull === 'prantsuse keel'));
  assert.ok(keeled && !keeled.optional);
});

t('onlyOptionalChanged: kadunud või lisandunud arenguvestlus pole muudatus, päris muudatus on', () => {
  const e = (subjectFull) => ({ subject: 'X', subjectFull, teacher: 'T' });
  // Tühi pesa (endine kummituskaart)
  assert.equal(onlyOptionalChanged({ kind: 'removed', wasSubject: 'Arenguvestlus' }, []), true);
  assert.equal(onlyOptionalChanged({ kind: 'removed', wasSubject: 'Tugiõpe, Arenguvestlus' }, []), true);
  assert.equal(onlyOptionalChanged({ kind: 'removed', wasSubject: 'Inglise keel' }, []), false);
  // Jagatud pesa, koma ainenimes (11C neljapäev)
  const was = 'arenguvestlus, koorimuusika, koorimuusika, Diplomaatia, protokoll ja etikett';
  const now = [e('koorimuusika'), e('koorimuusika'), e('Diplomaatia, protokoll ja etikett')];
  assert.equal(onlyOptionalChanged({ kind: 'changed', wasSubject: was }, now), true);
  assert.equal(onlyOptionalChanged({ kind: 'changed', wasSubject: 'Arenguvestlus, õpilasfirmade programm, õpilasfirmade programm' },
    [e('õpilasfirmade programm'), e('õpilasfirmade programm')]), true);
  // Päris muudatused jäävad
  assert.equal(onlyOptionalChanged({ kind: 'changed', wasSubject: 'kultuuriürituste korraldus, kultuuriürituste korraldus' },
    [e('kultuuriürituste korraldus')]), false);                                   // rühm kadus
  assert.equal(onlyOptionalChanged({ kind: 'changed', wasSubject: 'Inglise keel' }, [e('Inglise keel')]), false);   // õpetaja/ruum
  assert.equal(onlyOptionalChanged({ kind: 'changed', wasSubject: 'Arenguvestlus' }, [e('matemaatika')]), false);   // uus aine
  // Lisandus ainult valikuline (24.11: arenguvestlus tagasi 11C jagatud pessa)
  assert.equal(onlyOptionalChanged({ kind: 'changed', wasSubject: 'kirjakunst, ansambel' },
    [e('Arenguvestlus'), e('kirjakunst'), e('ansambel')]), true);
  assert.equal(onlyOptionalChanged({ kind: 'changed', wasSubject: 'koorimuusika, koorimuusika, Diplomaatia, protokoll ja etikett' },
    [e('Arenguvestlus'), e('koorimuusika'), e('koorimuusika'), e('Diplomaatia, protokoll ja etikett')]), true);
  // Lisandus päris rühm (12A informaatika) — märk jääb
  assert.equal(onlyOptionalChanged({ kind: 'changed', wasSubject: 'inglise keel, inglise keel' },
    [e('Informaatika'), e('inglise keel'), e('inglise keel')]), false);
  // Valikuline tuli, päris kadus — märk jääb
  assert.equal(onlyOptionalChanged({ kind: 'changed', wasSubject: 'matemaatika' }, [e('Arenguvestlus')]), false);
  assert.equal(onlyOptionalChanged({ kind: 'added' }, [e('Arenguvestlus')]), false);
  assert.equal(onlyOptionalChanged({ kind: 'removed', wasSubject: 'Arenguvestlus', movedTo: { slot: 'T 3. tund' } }, []), false);
  assert.equal(onlyOptionalChanged(null, []), false);
});

t('isoWeekKey: tavaline nädal ja aastavahetus', () => {
  const w = (s) => isoWeekKey(new Date(`${s}T12:00:00`));
  assert.equal(w('2026-11-16'), '2026-W47');   // esmaspäev
  assert.equal(w('2026-11-22'), '2026-W47');   // pühapäev
  assert.equal(w('2026-11-23'), '2026-W48');
  assert.equal(w('2026-12-31'), '2026-W53');   // 2026 on 53 nädalaga
  assert.equal(w('2027-01-01'), '2026-W53');
  assert.equal(w('2027-01-04'), '2027-W01');
});

t('parseSwimToken: poisid, tüdrukud, terve klass', () => {
  assert.deepEqual(parseSwimToken('8DP/b'), { klass: '8D', who: 'P', color: 'b' });
  assert.deepEqual(parseSwimToken('10BT/r'), { klass: '10B', who: 'T', color: 'r' });
  assert.deepEqual(parseSwimToken('4C/r'), { klass: '4C', who: null, color: 'r' });
  assert.equal(parseSwimToken('8DP'), null);
});

{
  // Väike tehisandmestik — päris data.json muutub igal ööl ja ei tohi teste murda.
  const kk = (teacher) => ({ subject: 'KK', subjectFull: 'liikumisõpetus', teacher, room: '118' });
  const grid = () => Array.from({ length: 9 }, () => Array.from({ length: 5 }, () => []));
  const data = { classes: { '8D': { grid: grid() }, '4C': { grid: grid() }, '6C': { grid: grid() } } };
  data.classes['8D'].grid[0][1] = [kk('Raenok'), kk('ArutammAve')];       // T 1. tund
  data.classes['4C'].grid[0][0] = [kk('ArutammAve')];                     // E 1. tund
  data.classes['6C'].grid[3][0] = [kk('Liivsoo'), kk('ArutammAve')];      // E 4. tund
  data.classes['6C'].grid[5][3] = [kk('Liivsoo'), kk('ArutammAve')];      // N 6. tund
  const empty = () => Array.from({ length: 9 }, () => ['', '', '', '', '']);
  const odd = empty(); odd[0][1] = '8DP/b'; odd[0][0] = '4C/r';
  const even = empty(); even[0][1] = '8DT/r'; even[3][0] = '6CP/p'; even[5][3] = '6CP/k';  // N: vale värv
  const swim = {
    colors: { r: 'ArutammAve', p: 'Liivsoo', b: 'Raenok', k: 'Vahtra' },
    plans: [
      { name: 'paaritu', url: 'u1', weeks: ['2026-W47'], grid: odd },
      { name: 'paaris', url: 'u2', weeks: ['2026-W48'], grid: even },
    ],
  };
  const on = (s) => new Date(`${s}T09:00:00`);

  t('swimAt: 8D poisid ja tüdrukud käivad ujulas vaheldumisi', () => {
    assert.deepEqual(swimAt(swim, data, '8D', on('2026-11-17'), 0), { who: 'P', teacher: 'Raenok', url: 'u1' });
    assert.deepEqual(swimAt(swim, data, '8D', on('2026-11-24'), 0), { who: 'T', teacher: 'ArutammAve', url: 'u2' });
  });

  t('swimAt: soota lahter = terve klass ujulas', () => {
    assert.deepEqual(swimAt(swim, data, '4C', on('2026-11-16'), 0), { who: null, teacher: null, url: 'u1' });
    assert.equal(swimAt(swim, data, '4C', on('2026-11-23'), 0), null);   // paarisnädalal mitte
  });

  t('swimAt: plaan ei kata nädalat või klass pole ujulas -> null', () => {
    assert.equal(swimAt(swim, data, '8D', on('2026-12-01'), 0), null);
    assert.equal(swimAt(swim, data, '8D', on('2026-11-17'), 1), null);
    assert.equal(swimAt(swim, data, '1B', on('2026-11-17'), 0), null);
    assert.equal(swimAt(null, data, '8D', on('2026-11-17'), 0), null);
  });

  t('swimAt: vale värviga lahter võtab õpetaja klassi teistest lahtritest', () => {
    assert.deepEqual(swimGroups(swim, data, '6C'), { P: 'Liivsoo' });
    assert.deepEqual(swimAt(swim, data, '6C', on('2026-11-26'), 5), { who: 'P', teacher: 'Liivsoo', url: 'u2' });
    assert.equal(swimIssues(swim, data).length, 1);
  });

  t('swimAt: muutunud pilt (stale) -> ainult märge, ainult plaanis olevatele klassidele', () => {
    const s2 = { ...swim, plans: swim.plans.map((p) => ({ ...p, stale: true })) };
    assert.deepEqual(swimAt(s2, data, '8D', on('2026-11-17'), 3), { stale: true, url: 'u1' });
    assert.equal(swimAt(s2, data, '1B', on('2026-11-17'), 0), null);
  });
}

t('ujula ülekirjutus vs Untis — hoiatus, mitte viga', () => {
  const swim = JSON.parse(readFileSync(new URL('./swim.json', import.meta.url), 'utf8'));
  const data = JSON.parse(readFileSync(new URL('./data.json', import.meta.url), 'utf8'));
  // Teadlikult ei kuku läbi: Untis muutub igal ööl ja kooli pildil võib olla
  // värviviga (6CP must). swimAt saab mõlemaga hakkama, deploy ei tohi seisma jääda.
  for (const v of swimIssues(swim, data)) console.log(`  HOIATUS  ujula: ${v}`);
  for (const p of swim.plans) assert.equal(p.grid.length, 9, `${p.name}: 9 tunni rida`);
});

console.log(`\n${pass} testi läbitud.`);
