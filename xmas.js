/* Jõulukujundus: lumesadu päises, tuledekett päise all, advendiküünlad ja
   jõuluvärvid. Sees 1. advendist kolmekuningapäevani (6.1) ja kaob siis ise.
   "Vähenda liikumist" seadega jääb kujundus alles, aga ei liigu (styles.css).

   Kuupäevaloogika on puhas ja testitud (test-xmas.mjs); DOM-osa on all. */

const DAY = 86400000;
const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Aasta neli advendipühapäeva: neljas on viimane pühapäev enne 25.12. */
export function adventSundays(year) {
  const xmas = new Date(year, 11, 25);
  const fourth = new Date(year, 11, 25 - (xmas.getDay() || 7));
  return [3, 2, 1, 0].map((k) => new Date(year, 11, fourth.getDate() - 7 * k));
}

/**
 * Mida antud päeval näidata. on=false väljaspool hooaega.
 * advent: küünalde plokk (1. advendist 26.12-ni), muidu null.
 */
export function xmasState(date) {
  const day = midnight(date);
  const y = day.getMonth() === 0 ? day.getFullYear() - 1 : day.getFullYear();
  const [first] = adventSundays(y);
  const end = new Date(y + 1, 0, 6);
  if (day < first || day > end) return { on: false, advent: null };

  if (day.getFullYear() !== y || day > new Date(y, 11, 26)) return { on: true, advent: null };

  const lit = adventSundays(y).filter((s) => s <= day).length;
  const eve = new Date(y, 11, 24);
  const days = Math.round((eve - day) / DAY);
  let title; let sub;
  if (days > 0) { title = `${lit}. advent`; sub = `jõuludeni ${days} ${days === 1 ? 'päev' : 'päeva'}`; }
  else if (days === 0) { title = 'Jõululaupäev'; sub = 'häid jõule!'; }
  else { title = 'Häid jõule!'; sub = 'jõulupühad'; }
  return { on: true, advent: { lit: days <= 0 ? 4 : lit, title, sub } };
}

/* ---------- DOM ---------- */

const FLAKES_HEAD = 16;      // päises
const FLAKES_PAGE = 10;      // kaartide taga, paistab vahedest
const LIGHT_COLORS = ['#ef4444', '#fbbf24', '#22c55e', '#60a5fa', '#f472b6'];

function snowLayer(cls, count) {
  const box = document.createElement('div');
  box.className = cls;
  box.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < count; i++) {
    const col = document.createElement('i');
    const fall = 13 + Math.random() * 12;             // aeglane: 13–25 s
    const sway = 3 + Math.random() * 3;
    const star = Math.random() < 0.18;                 // mõni päris helbekuju
    col.style.cssText = `left:${(Math.random() * 100).toFixed(1)}%;`
      + `--fall:${fall.toFixed(1)}s;--delay:${(-Math.random() * fall).toFixed(1)}s;`
      + `--sway:${sway.toFixed(1)}s;--dx:${(6 + Math.random() * 12).toFixed(0)}px;`
      + `--o:${(0.3 + Math.random() * 0.45).toFixed(2)};--s:${(2 + Math.random() * 3.5).toFixed(1)}px`;
    const flake = document.createElement('b');
    if (star) { flake.className = 'is-star'; flake.textContent = '❄︎'; }
    col.append(flake);
    box.append(col);
  }
  return box;
}

function lights() {
  const box = document.createElement('div');
  box.className = 'xm-lights';
  box.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 48; i++) {
    const b = document.createElement('b');
    b.style.cssText = `left:${16 + i * 40}px;--c:${LIGHT_COLORS[i % LIGHT_COLORS.length]};`
      + `--delay:${(-(i * 0.73) % 2.6).toFixed(2)}s;--tilt:${i % 2 ? 6 : -6}deg`;
    box.append(b);
  }
  return box;
}

function renderAdvent(el, advent) {
  // Iga minut kutsutakse uuesti — ilma selleta hüppaks leegi animatsioon.
  const key = `${advent.lit}|${advent.title}|${advent.sub}`;
  if (el.dataset.key === key) return;
  el.dataset.key = key;
  el.setAttribute('aria-label', `${advent.title}, ${advent.sub}`);
  el.innerHTML = `<small aria-hidden="true"><b>${advent.title}</b>${advent.sub}</small>`
    + `<span class="xm-candles" aria-hidden="true">${[0, 1, 2, 3]
      .map((i) => `<span class="xm-candle${i < advent.lit ? ' is-lit' : ''}"></span>`).join('')}</span>`;
}

/** Lülitab kujunduse antud kuupäeva järgi sisse/välja. Võib kutsuda korduvalt. */
export function applyXmas(now = new Date()) {
  const root = document.documentElement;
  const top = document.querySelector('.top');
  const { on, advent } = xmasState(now);

  if (!on) {
    delete root.dataset.xmas;
    document.querySelectorAll('.xm-snow, .xm-snow-head, .xm-lights, .xm-advent').forEach((n) => n.remove());
    return;
  }
  root.dataset.xmas = '';
  if (!document.querySelector('.xm-snow')) document.body.prepend(snowLayer('xm-snow', FLAKES_PAGE));
  if (top && !top.querySelector('.xm-snow-head')) top.prepend(snowLayer('xm-snow-head', FLAKES_HEAD));
  if (top && !top.querySelector('.xm-lights')) top.append(lights());

  let el = document.querySelector('.xm-advent');
  if (!advent) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.className = 'xm-advent';
    el.setAttribute('role', 'img');
    document.getElementById('info-btn')?.before(el);
  }
  renderAdvent(el, advent);
}
