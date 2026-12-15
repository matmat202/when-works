// When Works? — the page. Logic lives in when-logic.js; this file only reads and draws.
import * as L from './when-logic.js';

const $ = (id) => document.getElementById(id);
let PLACES = [], ZONES = [], WEEKEND = {};
let HOLIDAYS = null; // data/holidays.json, or null if it failed to load (then only weekends count)
let MORE = null; // while the page runs on seed.json: what a search with no match says
const state = { towns: [], ymd: null, work: L.WORK, awake: L.AWAKE, pick: null, mins: 60, weekly: false, missing: [] }; // missing: link labels no town matched
let ASIDE = null, SHOWN = null; // a link's towns: the saved ones it set aside, and what it first showed

const homeToday = () => L.wall(state.towns[0].tz, Date.now()).ymd;
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
  e.append(...kids);
  return e;
};

const SAVED = 'when-works:last'; // the towns and hours last shown, for a bare return visit
function sync() {
  const today = homeToday();
  history.replaceState(null, '', location.pathname + L.encodeState({
    towns: state.towns.map((t) => t.label), ymd: state.ymd === today ? null : state.ymd, work: state.work, awake: state.awake,
  }));
  const mem = L.remember({ towns: state.towns.map((t) => t.label), work: state.work, awake: state.awake });
  // A link's towns are not saved over the visitor's own until they are edited (or a day aside).
  if (ASIDE) { SHOWN ??= mem; if (mem === SHOWN) return; ASIDE = null; }
  try { localStorage.setItem(SAVED, mem); } catch { /* storage off */ }
}

// ---- the towns --------------------------------------------------------------------------

function drawTowns() {
  const ol = $('towns');
  ol.replaceChildren(...state.towns.map((t, i) => {
    const li = el('li');
    if (i === 0) li.append(el('span', { class: 'home' }, 'home'));
    li.append(t.label);
    if (i > 0) {
      const up = el('button', { type: 'button', 'aria-label': `Make ${L.short(t.label)} home`, title: 'Make this the home town (the rows)' }, '⌂');
      up.addEventListener('click', () => { state.towns.unshift(...state.towns.splice(i, 1)); state.missing = []; draw(); });
      li.append(up);
    }
    if (state.towns.length > 1) {
      const x = el('button', { type: 'button', 'aria-label': `Remove ${L.short(t.label)}` }, '×');
      x.addEventListener('click', () => { state.towns.splice(i, 1); state.missing = []; draw(); });
      li.append(x);
    }
    return li;
  }));
  const back = $('aside');
  back.hidden = !ASIDE;
  if (ASIDE) back.replaceChildren('These towns came from a link and are not saved. ',
    el('a', { href: location.pathname + ASIDE.href }, `Back to yours: ${ASIDE.towns.map(L.short).join(', ')}`));
  const full = state.towns.length >= L.MAX_TOWNS;
  $('add').disabled = full;
  $('add').placeholder = full ? `${L.MAX_TOWNS} towns at most` : 'Add a town or city';
}

// ---- the day's best hours --------------------------------------------------------------

function span(g, [i, j], k) {
  const a = g[i].cells[k], b = L.wall(state.towns[k].tz, g[j].ms + L.HOUR), home = g[i].cells[0];
  const mark = L.dayMark(a, home);
  return `${L.time(a.min)} – ${L.time(b.min)}${mark ? ` (${mark})` : ''}`;
}

// Public holidays and moved working days that change the hours above, one line each.
const country = (t) => t.label.split(', ').at(-1);
function holidayLines(g) {
  if (!HOLIDAYS) return [el('p', { class: 'note' }, 'Public holidays could not be loaded, so only weekends are counted as days off.')];
  const { notes, unknown } = L.holidayNotes(state.towns, g, HOLIDAYS.years, state.work);
  const out = L.mergeNotes(notes, (k) => country(state.towns[k])).map((h) => {
    const who = L.andList(h.ks.map((k) => L.short(state.towns[k].label))), one = h.ks.length === 1;
    return el('p', { class: 'hol' }, h.kind === 'off'
      ? `${who} ${one ? 'has' : 'have'} a public holiday on ${L.dateWords(h.ymd)}, ${h.name}, so ${one ? 'it is' : 'they are'} counted as off work that day.`
      : `${who} ${one ? 'works' : 'work'} on ${L.dateWords(h.ymd)}, a weekend day ${country(state.towns[h.ks[0]])} moved to make up for a holiday.`);
  });
  if (unknown.length) out.push(el('p', { class: 'note' }, `Public holidays are known for ${HOLIDAYS.years.join(' and ')} only, so in ${unknown.join(' and ')} only weekends count as days off.`));
  return out;
}

function drawBest(g, b) {
  const box = $('best'), n = state.towns.length;
  const home = L.short(state.towns[0].label);
  const len = ([i, j]) => j - i + 1;
  const runs = [...b.runs].sort((x, y) => len(y) - len(x) || x[0] - y[0]).slice(0, 3);
  const hrs = (r) => `${len(r)} hour${len(r) > 1 ? 's' : ''}`;
  // Who sleeps through a 'fewest' stretch: best() splits stretches where that changes.
  const asleep = (r) => {
    const ks = b.who[b.runs.indexOf(r)].map((k) => L.short(state.towns[k].label));
    return `while ${ks.length > 1 ? ks.slice(0, -1).join(', ') + ' and ' + ks.at(-1) : ks[0]} ${ks.length > 1 ? 'are' : 'is'} asleep`;
  };
  let head;
  if (n === 1) head = `Add a town to compare with ${home}.`;
  else if (b.kind === 'work') head = `Everyone is at work for ${hrs(runs[0])}: ${span(g, runs[0], 0)} in ${home}.`;
  else if (b.kind === 'awake') head = `No hour has everyone at work. Everyone is awake for ${hrs(runs[0])}: ${span(g, runs[0], 0)} in ${home}.`;
  else head = `No hour has everyone awake. The fewest asleep is ${b.asleep} of ${n}: ${span(g, runs[0], 0)} in ${home}, ${asleep(runs[0])}.`;
  const kids = [el('p', { class: 'head' }, head), ...holidayLines(g)];
  // A day with no working hour together: say whose weekend took it, and name a weekend that is
  // not Saturday and Sunday (Riyadh's Friday), which the table's colours alone never explain.
  const wk = n > 1 && b.kind !== 'work' ? L.weekendLine(L.weekendNotes(state.towns, g, state.work), state.towns, (k) => country(state.towns[k])) : null;
  if (wk) kids.push(el('p', { class: 'wkd' }, wk));
  // A day with no shared working hour (a weekend, a holiday, or towns too far apart): say which
  // day has one, a tap away, or that none comes, so nobody pages through days that never will.
  // It goes after the stretch lists: above them it split the headline from the hours it names,
  // and "the hours above" pointed at hours drawn below it.
  const after = [];
  // A thin day: say what a slightly longer waking day buys, on this day, a tap away. The picker
  // is near the top and nothing else says that waking at 6 or staying up to midnight helps.
  const wa = n > 1 ? L.widerAwake(state.towns, state.ymd, state.work, state.awake) : null;
  if (wa) {
    const [s, e] = wa.awake, r = [...wa.b.runs].sort((x, y) => len(y) - len(x) || x[0] - y[0])[0];
    const up = s === state.awake[0] ? `Staying up until ${L.time(e)} instead of ${L.time(state.awake[1])}`
      : e === state.awake[1] ? `Up from ${L.time(s)} instead of ${L.time(state.awake[0])}` : `Awake from ${L.time(s)} to ${L.time(e)}`;
    const gets = wa.b.kind === 'work' ? `everyone is at work for ${hrs(r)}` : wa.b.kind === 'awake' ? `everyone is awake for ${hrs(r)}` : `only ${wa.b.asleep} of ${n} ${wa.b.asleep > 1 ? 'are' : 'is'} asleep`;
    const go = el('button', { type: 'button', id: 'goAwake' }, `Use ${L.time(s)} to ${L.time(e)}`);
    go.addEventListener('click', () => { state.awake = wa.awake; draw(); });
    after.push(el('p', { class: 'longer' }, `${up}, ${gets}: ${span(wa.g, r, 0)} in ${home}. `, go));
  }
  if (n > 1 && b.kind !== 'work') {
    const nw = L.nextWork(state.towns, state.ymd, L.AHEAD, state.work, state.awake);
    const weeks = L.AHEAD === 14 ? 'two weeks' : `${L.AHEAD} days`;
    // Never "try longer hours" blind: name the narrowest hours that work, or say none do.
    const ww = nw ? null : L.widerWork(state.towns, state.ymd, state.work, L.AHEAD, state.awake);
    if (!nw && !ww) after.push(el('p', { class: 'next' }, `No day in the next ${weeks} has an hour when everyone is at work, even from ${L.time(L.WORK_STARTS[0])} to ${L.time(L.WORK_ENDS.at(-1))}, the longest working hours offered: the hours above are the best these towns get.`));
    else if (!nw) {
      const r = [...ww.b.runs].sort((x, y) => len(y) - len(x) || x[0] - y[0])[0];
      const go = el('button', { type: 'button', id: 'goWider' }, `Use ${hours(ww.work)}${ww.ymd === state.ymd ? '' : `, ${L.dateWords(ww.ymd)}`}`);
      go.addEventListener('click', () => { state.work = ww.work; state.ymd = ww.ymd; draw(); });
      after.push(el('p', { class: 'next' }, `No day in the next ${weeks} has an hour when everyone is at work ${hours(state.work)}. From ${hours(ww.work)}, ${ww.ymd === state.ymd ? 'this day' : L.dateWords(ww.ymd)} has ${hrs(r)}: ${span(ww.g, r, 0)} in ${home}. `, go));
    } else {
      const r = [...nw.b.runs].sort((x, y) => len(y) - len(x) || x[0] - y[0])[0];
      const go = el('button', { type: 'button', id: 'goNext' }, `Show ${L.dateWords(nw.ymd)}`);
      go.addEventListener('click', () => { state.ymd = nw.ymd; draw(); });
      after.push(el('p', { class: 'next' }, `The next day everyone is at work is ${L.dateWords(nw.ymd)}: ${hrs(r)}, ${span(nw.g, r, 0)} in ${home}. `, go));
    }
  }
  if (state.missing.length) kids.push(el('p', { class: 'note missing' }, `The link named ${state.missing.map((l) => `"${l}"`).join(' and ')}, but no town by ${state.missing.length > 1 ? 'those names' : 'that name'} was found, so ${state.missing.length > 1 ? 'they are' : 'it is'} left out. Add ${state.missing.length > 1 ? 'them' : 'it'} below.`));
  if (n > 1) {
    runs.forEach((r, ri) => {
      if (ri) kids.push(el('p', {}, `Also ${span(g, r, 0)} in ${home} (${hrs(r)}${b.kind === 'fewest' ? `, ${asleep(r)}` : ''}):`));
      kids.push(el('ul', {}, ...state.towns.map((t, k) => el('li', {}, `${L.short(t.label)}: ${span(g, r, k)}`))));
    });
    if (b.runs.length > 3) kids.push(el('p', { class: 'note' }, `And ${b.runs.length - 3} shorter stretch${b.runs.length - 3 > 1 ? 'es' : ''}, marked in the table.`));
  }
  box.replaceChildren(...kids, ...after);
}

// ---- the table ------------------------------------------------------------------------

const CLS = { work: 'at work', awake: 'awake', sleep: 'asleep' };

function drawGrid(g, b) {
  const t = $('grid'), mid = g[Math.floor(g.length / 2)].ms, home = state.towns[0];
  const head = el('tr', {}, ...state.towns.map((x, k) => {
    const gap = L.offsetMin(x.tz, mid) - L.offsetMin(home.tz, mid);
    return el('th', { scope: 'col' }, L.short(x.label),
      el('small', {}, k === 0 ? 'home' : gap ? `${gap > 0 ? '+' : '−'}${L.hm(gap)}` : 'same time'));
  }));
  const best = new Set(b.runs.flatMap(([i, j]) => Array.from({ length: j - i + 1 }, (_, n) => i + n)));
  const now = Date.now();
  const rows = g.map((r, i) => {
    const tr = el('tr', { class: [best.has(i) && state.towns.length > 1 ? 'best' : '', now >= r.ms && now < r.ms + L.HOUR ? 'now' : '',
      r.ms === state.pick && state.towns.length > 1 ? 'picked' : ''].join(' ').trim() || null });
    tr.addEventListener('click', () => { state.pick = r.ms; drawSlot(g); drawGrid(g, b); });
    r.cells.forEach((c, k) => {
      const mark = L.dayMark(c, r.cells[0]);
      const off = state.towns[k].hol && state.towns[k].hol.off[c.ymd];
      const td = el('td', { class: c.cls, title: `${L.short(state.towns[k].label)}: ${CLS[c.cls]}${off ? ` (${off})` : ''}` }, L.time(c.min));
      if (mark) td.append(el('small', {}, mark));
      tr.append(td);
    });
    return tr;
  });
  t.replaceChildren(el('thead', {}, head), el('tbody', {}, ...rows));
}

// ---- one hour, to a calendar ----------------------------------------------------------

// The pick survives a redraw only if it is still a row of the day; otherwise the start of the
// longest best stretch, as the summary above names it.
function pickIn(g, b) {
  if (g.some((r) => r.ms === state.pick)) return;
  const len = ([i, j]) => j - i + 1;
  const run = [...b.runs].sort((x, y) => len(y) - len(x) || x[0] - y[0])[0];
  state.pick = g[run ? run[0] : 0].ms;
}

function drawSlot(g) {
  const box = $('slot');
  box.hidden = state.towns.length < 2;
  if (box.hidden) return;
  const start = $('slotStart'), len = $('slotLen'), home = state.towns[0], labels = state.towns.map((t) => L.short(t.label));
  start.replaceChildren(...g.map((r) => {
    const w = r.cells[0];
    return el('option', { value: r.ms }, `${L.time(w.min)} in ${L.short(home.label)} · ${L.rowNote(r.cells, labels)}`);
  }));
  start.value = String(state.pick);
  len.replaceChildren(...L.LENGTHS.map((m) => el('option', { value: m }, m < 60 ? `${m} min` : L.hm(m))));
  len.value = String(state.mins);
  const lines = L.slotLines(state.towns, state.pick, state.mins), title = L.slotTitle(state.towns);
  $('slotRep').value = state.weekly ? 'w' : '';
  // A weekly call keeps home's clock; say which weeks the others' hours move, and by what.
  const weekly = state.weekly ? home.tz : null, every = weekly && L.everyWords(state.towns, state.pick);
  const moves = weekly ? L.weeklyMoves(state.towns, state.pick).map((m) => L.moveWords(state.towns, m, state.mins)) : [];
  $('slotWeekly').hidden = !weekly;
  $('slotEvery').textContent = !weekly ? '' : moves.length ? `${every}. The others' hours move when the clocks change:` : `${every}. No town's hours move in the next ${L.WEEKS} weeks.`;
  $('slotMoves').replaceChildren(...moves.map((s) => el('li', {}, s)));
  $('slotNote').textContent = weekly
    ? `The event repeats on ${L.short(home.label)}'s clock, so each person's calendar moves it on the days above. Tap a row of the table to start there.`
    : 'The event is saved in UTC, so each person\'s calendar shows it in their own time. Tap a row of the table to start there.';
  const details = `${lines.join('\n')}${weekly ? `\n${every}.${moves.map((s) => `\n${s}`).join('')}` : ''}\n\nWhen Works? ${location.href}`;
  $('slotLines').replaceChildren(...lines.map((s) => el('li', {}, s)));
  $('gcal').href = L.gcalUrl({ title, ms: state.pick, mins: state.mins, details, weekly });
  const cal = L.ics({ title, ms: state.pick, mins: state.mins, details, url: location.href, stampMs: Date.now(), weekly });
  $('icsLink').href = 'data:text/calendar;charset=utf-8,' + encodeURIComponent(cal);
  $('copied').textContent = '';
  box.dataset.text = `${title}\n${lines.join('\n')}${weekly ? `\n${every}.${moves.map((s) => `\n${s}`).join('')}` : ''}`;
}

// ---- the clock changes -----------------------------------------------------------------

function drawChanges() {
  const ul = $('changes').querySelector('ul');
  const ev = L.changes(state.towns, state.ymd);
  const now = Date.now(), home = state.towns[0];
  if (!ev.length) {
    ul.replaceChildren(el('li', {}, `No clocks change in ${state.towns.length > 1 ? 'these towns' : L.short(home.label)} in the four weeks from ${L.dateWords(state.ymd)}.`));
    return;
  }
  ul.replaceChildren(...ev.map((e) => {
    const who = state.towns.filter((t) => t.tz === e.tz).map((t) => L.short(t.label)).join(' and ');
    const day = L.dateWords(L.wall(e.tz, e.ms - L.MIN).ymd);
    const past = e.ms <= now;
    const verb = `${past ? 'went' : 'go'} ${e.by < 0 ? 'back' : 'forward'} ${L.hm(e.by)}`;
    let say = `${day}: the clocks in ${who} ${verb}.`;
    for (const gp of e.gaps) {
      const t = L.short(state.towns[gp.i].label);
      say += ` ${t} ${past ? 'became' : 'becomes'} ${L.gapWords(gp.after)} ${L.short(home.label)} (${gp.before ? L.hm(gp.before) : 'the same time'} until then).`;
    }
    return el('li', {}, say);
  }));
}

// "9 to 5", "8 am to 6 pm": the key and the picker say the same hours.
const hours = ([a, b]) => (a === L.WORK[0] && b === L.WORK[1] ? '9 to 5' : `${L.time(a)} to ${L.time(b)}`);

function draw() {
  if (!state.ymd) state.ymd = homeToday();
  sync();
  drawTowns();
  $('date').value = state.ymd;
  $('workFrom').value = String(state.work[0]);
  $('workTo').value = String(state.work[1]);
  $('workKey').textContent = `${hours(state.work)} on a working day`;
  $('awakeFrom').value = String(state.awake[0]);
  $('awakeTo').value = String(state.awake[1]);
  $('awakeKey').textContent = `${L.time(state.awake[0])} to ${L.time(state.awake[1])}`;
  const g = L.grid(state.towns, state.ymd, state.work, state.awake);
  const b = L.best(g);
  drawBest(g, b);
  pickIn(g, b);
  drawSlot(g);
  drawGrid(g, b);
  drawChanges();
}

// ---- the add box (as in projects/how-far) ---------------------------------------------

function combo() {
  const box = $('add'), ul = $('addList'), listId = 'addList';
  let opts = [], active = -1;
  const close = () => { opts = []; active = -1; ul.hidden = true; box.setAttribute('aria-expanded', 'false'); box.removeAttribute('aria-activedescendant'); };
  const drawOpts = () => {
    ul.replaceChildren();
    opts.forEach((p, i) => {
      // Found by another name ("bombay" -> Mumbai): say which, or the list looks wrong.
      const aka = L.akaHit(p, box.value);
      const li = el('li', { id: `${listId}${i}`, role: 'option', 'data-i': i, 'aria-selected': String(i === active) }, L.placeLabel(p),
        ...(aka ? [el('small', { class: 'aka' }, ` · also ${aka}`)] : []));
      ul.append(li);
    });
    if (!opts.length) ul.append(el('li', { class: 'none' }, MORE || 'No town by that name. Try a bigger place nearby.'));
    ul.hidden = false;
    box.setAttribute('aria-expanded', 'true');
    if (active >= 0) { box.setAttribute('aria-activedescendant', `${listId}${active}`); $(`${listId}${active}`).scrollIntoView({ block: 'nearest' }); }
  };
  const pick = (p) => {
    close(); box.value = '';
    const t = L.toTown(p, ZONES, WEEKEND, HOLIDAYS);
    if (!state.towns.some((x) => x.label === t.label) && state.towns.length < L.MAX_TOWNS) state.towns.push(t);
    state.missing = []; draw();
  };
  box.addEventListener('input', () => {
    if (!box.value.trim()) { close(); return; }
    opts = L.matchPlaces(PLACES, box.value); active = opts.length ? 0 : -1; drawOpts();
  });
  box.addEventListener('keydown', (e) => {
    if (ul.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!opts.length) return;
      active = (active + (e.key === 'ArrowDown' ? 1 : opts.length - 1)) % opts.length; drawOpts(); e.preventDefault();
    } else if (e.key === 'Enter') { if (opts[active]) pick(opts[active]); e.preventDefault(); }
    else if (e.key === 'Escape') { close(); e.preventDefault(); }
  });
  ul.addEventListener('mousedown', (e) => e.preventDefault());
  ul.addEventListener('click', (e) => { const i = e.target.closest('li[data-i]')?.dataset.i; if (i != null && opts[i]) pick(opts[i]); });
  box.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== box) close(); }, 150));
}

function wire() {
  combo();
  $('date').addEventListener('change', () => { if (/^\d{4}-\d{2}-\d{2}$/.test($('date').value)) { state.ymd = $('date').value; draw(); } });
  $('prev').addEventListener('click', () => { state.ymd = L.addDays(state.ymd, -1); draw(); });
  $('next').addEventListener('click', () => { state.ymd = L.addDays(state.ymd, 1); draw(); });
  $('today').addEventListener('click', () => { state.ymd = homeToday(); draw(); });
  $('workFrom').replaceChildren(...L.WORK_STARTS.map((m) => el('option', { value: m }, L.time(m))));
  $('workTo').replaceChildren(...L.WORK_ENDS.map((m) => el('option', { value: m }, L.time(m))));
  const setWork = () => { state.work = [Number($('workFrom').value), Number($('workTo').value)]; draw(); };
  $('workFrom').addEventListener('change', setWork);
  $('workTo').addEventListener('change', setWork);
  $('awakeFrom').replaceChildren(...L.AWAKE_STARTS.map((m) => el('option', { value: m }, L.time(m))));
  $('awakeTo').replaceChildren(...L.AWAKE_ENDS.map((m) => el('option', { value: m }, L.time(m))));
  const setAwake = () => { state.awake = [Number($('awakeFrom').value), Number($('awakeTo').value)]; draw(); };
  $('awakeFrom').addEventListener('change', setAwake);
  $('awakeTo').addEventListener('change', setAwake);
  const redraw = () => { const g = L.grid(state.towns, state.ymd, state.work, state.awake); drawSlot(g); drawGrid(g, L.best(g)); };
  $('slotStart').addEventListener('change', () => { state.pick = Number($('slotStart').value); redraw(); });
  $('slotLen').addEventListener('change', () => { state.mins = Number($('slotLen').value); redraw(); });
  $('slotRep').addEventListener('change', () => { state.weekly = $('slotRep').value === 'w'; redraw(); });
  $('copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('slot').dataset.text); $('copied').textContent = 'Copied.'; }
    catch { $('copied').textContent = 'Could not copy: select the lines above instead.'; }
  });
  setInterval(() => { if (state.towns.length) drawGrid(L.grid(state.towns, state.ymd, state.work, state.awake), L.best(L.grid(state.towns, state.ymd, state.work, state.awake))); }, 60000);
}

// The first screen draws from data/seed.json (the biggest town in each zone plus the
// fallbacks: ~15 KB gzipped, preloaded by index.html) instead of waiting on all of places.json (~770 KB, measured
// 6.8 s before anything drew on Lighthouse's phone profile). The full list follows for
// search. A link naming a town the seed lacks waits for the full list, so a shared link
// never opens on the wrong town.
const getJSON = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
function loadPlaces(wanted) {
  // The full list starts only once the seed is in: on a slow link the two would split it.
  const seed = getJSON('data/seed.json');
  const full = seed.then(() => getJSON('data/places.json'), () => getJSON('data/places.json'));
  full.catch(() => {});
  return seed.then(
    (seed) => (wanted.some((l) => l && !L.placeByLabel(seed.places, l)) ? full.then((d) => [d, null]) : [seed, full]),
    () => full.then((d) => [d, null]));
}
// Swap the full list in when it lands: search then covers every town, and an open list redraws.
function swapIn(rest, redraw) {
  if (!rest) return;
  MORE = 'Still loading the full list of towns…';
  const reopen = () => { const a = document.activeElement; if (a && a.getAttribute('role') === 'combobox' && a.value.trim()) a.dispatchEvent(new Event('input')); };
  rest.then((d) => { PLACES = d.places; MORE = null; reopen(); if (redraw) redraw(); },
    () => { MORE = 'Could not load the full list of towns, so only big cities can be found. Reload to try again.'; reopen(); });
}

async function main() {
  let saved = null;
  try { saved = localStorage.getItem(SAVED); } catch { /* storage off */ }
  const want = L.startState(location.search, saved);
  ASIDE = L.savedAside(location.search, saved);
  const hol = getJSON('data/holidays.json').catch(() => null);
  // The site's own tz offsets (see when-logic.js useRules); without them, the browser's Intl.
  const rules = getJSON('data/tz.json').catch(() => null);
  let doc, rest;
  try { [doc, rest] = await loadPlaces(want.towns); } catch (e) { $('best').firstChild.textContent = `Could not load the list of towns (${e.message}). Reload to try again.`; return; }
  PLACES = doc.places; ZONES = doc.zones; WEEKEND = doc.weekend;
  HOLIDAYS = await hol;
  const table = await rules;
  L.useRules(table);
  $('tzsrc').textContent = L.tzSource(table);
  const find = (label) => { const p = L.resolveLabel(PLACES, label); return p ? L.toTown(p, ZONES, WEEKEND, HOLIDAYS) : null; };
  let towns = want.towns.map(find);
  state.missing = want.towns.filter((l, i) => l && l.trim() && !towns[i]);
  towns = towns.filter(Boolean);
  if (!towns.length) {
    let mine = null;
    try { mine = L.biggestIn(PLACES, ZONES, Intl.DateTimeFormat().resolvedOptions().timeZone); } catch { /* no zone */ }
    towns = [mine && L.toTown(mine, ZONES, WEEKEND, HOLIDAYS), find('London, England, United Kingdom'), find('Tokyo, Japan'), find('New York City, New York, United States')]
      .filter(Boolean);
    towns = towns.filter((t, i) => towns.findIndex((x) => x.tz === t.tz) === i).slice(0, 3);
  }
  state.towns = towns.filter((t, i) => towns.findIndex((x) => x.label === t.label) === i);
  state.ymd = want.ymd;
  state.work = want.work || L.WORK;
  state.awake = want.awake || L.AWAKE;
  wire();
  draw();
  swapIn(rest);
}
main();
