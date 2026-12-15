// When Works? — the logic, with no DOM, so node can test it (site/when-logic.test.mjs).
// Every time-zone answer comes from data/tz.json (build.py, from zoneinfo) inside its window and
// from the browser's own Intl rules outside it; test/facts.py computes the same days with
// Python's zoneinfo directly, and the suite runs on node's Intl both with the table and without.

// ---- the hours of a day --------------------------------------------------------------

export const HOUR = 3600000, MIN = 60000, DAY = 86400000;
export const WORK = [9 * 60, 17 * 60];   // 9 am to 5 pm on a working day
export const AWAKE = [7 * 60, 23 * 60];  // 7 am to 11 pm
// The working hours a page may choose instead of 9 to 5, on the hour and inside AWAKE, so a
// working hour is always a waking one: Palo Alto and London share no 9-to-5 hour all year,
// but 8 am - 6 pm gives them two.
export const WORK_STARTS = [7, 8, 9, 10, 11].map((h) => h * 60);
export const WORK_ENDS = [15, 16, 17, 18, 19, 20, 21].map((h) => h * 60);
// The waking hours a page may choose instead of 7 am to 11 pm: calling home is often an early
// riser at one end and a late night at the other. Midnight (24 * 60) is the latest end, so a
// waking day never wraps. A working hour outside them is asleep: classify() asks that first.
export const AWAKE_STARTS = [5, 6, 7, 8, 9].map((h) => h * 60);
export const AWAKE_ENDS = [21, 22, 23, 24].map((h) => h * 60);

const fmtCache = new Map();
function fmt(tz) {
  if (!fmtCache.has(tz)) {
    fmtCache.set(tz, new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', weekday: 'short',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }));
  }
  return fmtCache.get(tz);
}
const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

// The site's own offsets (data/tz.json, built from zoneinfo): each zone's [[ms, offset min], ...]
// over a fixed window. Inside it they outrank Intl, because browsers ship tz updates late: on
// 2026-12-01 Chromium's 2026d put Havana and Winnipeg an hour behind their real clocks.
let RULES = null;
export function useRules(r) { RULES = r || null; }
// The footer's first sentence, from the table the page actually loaded: it named the browser's
// copy as the source for a week after tz.json began to outrank it (2026-12-01 to 12-06).
export function tzSource(r) {
  const db = 'the IANA time zone database, the one phones and computers set their clocks by';
  if (!r || !r.tzdata) return `Time zones and clock changes come from your browser's own copy of ${db}.`;
  const y0 = new Date(r.from).getUTCFullYear(), y1 = new Date(r.to - 1).getUTCFullYear();
  return `Time zones and clock changes come from ${db}: release ${r.tzdata} for ${y0} to ${y1}, shipped with this page so an out-of-date browser cannot shift an hour, and your browser's own copy outside those years.`;
}
// The offset a zone's rules give at an instant, or null outside the window or for an unknown zone.
function ruled(tz, ms) {
  const z = RULES && ms >= RULES.from && ms < RULES.to && RULES.zones[tz];
  if (!z) return null;
  let lo = 0, hi = z.length - 1;  // the last change at or before ms
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (z[mid][0] <= ms) lo = mid; else hi = mid - 1; }
  return z[lo][1];
}

// The wall clock in a zone at an instant: { ymd: "2026-10-27", min: minutes since local midnight, wd: 0..6 }.
export function wall(tz, ms) {
  const o = ruled(tz, ms);
  if (o !== null) {
    const d = new Date(ms + o * MIN);
    return { ymd: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes(), wd: d.getUTCDay() };
  }
  const p = {};
  for (const { type, value } of fmt(tz).formatToParts(new Date(ms))) p[type] = value;
  return { ymd: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute), wd: WD[p.weekday] };
}

// Minutes east of UTC in a zone at an instant, from Intl ("GMT+5:45", "GMT-07:00", "GMT").
// Copied from projects/how-far/site/far-logic.js.
// The formatter is cached per zone like fmt() above: building one per call was 45% of the
// whole equivalence sweep (node --cpu-prof, 2026-11-11), and the grid calls this per cell.
const offCache = new Map();
function offFmt(tz) {
  if (!offCache.has(tz)) {
    offCache.set(tz, new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' }));
  }
  return offCache.get(tz);
}
export function offsetMin(tz, ms) {
  const o = ruled(tz, ms);
  if (o !== null) return o;
  const part = offFmt(tz).formatToParts(new Date(ms))
    .find((p) => p.type === 'timeZoneName').value;
  const m = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(part);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0)) : 0;
}

const utcOf = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return Date.UTC(y, m - 1, d); };

// The first minute of a local day. Searched rather than computed, because a day can start
// at 1 am when the clocks jump forward at midnight (as Havana's and Santiago's do). No zone is
// more than 14 h from UTC, so the answer lies within 15 h of the UTC midnight.
export function dayStart(tz, ymd) {
  let lo = utcOf(ymd) - 15 * HOUR, hi = utcOf(ymd) + 15 * HOUR; // wall(lo) is the day before, wall(hi) is this day
  while (hi - lo > MIN) {
    const mid = lo + Math.floor((hi - lo) / 2 / MIN) * MIN;
    if (wall(tz, mid).ymd < ymd) lo = mid; else hi = mid;
  }
  return hi;
}

// One row per real hour of the home town's day: 24 rows, or 23 and 25 on the days its
// clocks change. A row is the instant it starts.
export function dayRows(tz, ymd) {
  const rows = [];
  for (let ms = dayStart(tz, ymd); wall(tz, ms).ymd === ymd; ms += HOUR) rows.push(ms);
  return rows;
}

// Is a weekday (0 = Sunday) in a weekend [first, last]? The pair can wrap (Thu-Fri does not,
// Sat-Sun does not, Sun-Sun is one day).
export function inWeekend(wd, [first, last]) {
  return first <= last ? wd >= first && wd <= last : wd >= first || wd <= last;
}
export const WORLD_WEEKEND = [6, 0];
export const weekendOf = (cc, table) => (table && table[cc]) || WORLD_WEEKEND;

// A town's public holidays, from data/holidays.json: { off: { ymd: name }, work: [ymd] }, where
// `work` is the weekend days its country makes into working days (China moves several a year).
// `off` is the country's nationwide holidays plus, given the town's admin1, the ones held only
// in its state or province (table.a1 names the subdivision, table.reg holds its days), each
// named with the admin1 so a card can say "Victoria Day (Ontario)". A nationwide holiday on the
// same date keeps its own name. No table (still loading, or a country without one) means no
// holidays; an admin1 the table does not know means nationwide holidays only.
export function holidaysOf(cc, table, a1) {
  const nat = (table && table.off && table.off[cc]) || {};
  const work = (table && table.work && table.work[cc]) || [];
  const code = a1 && table && table.a1 && table.a1[cc] && table.a1[cc][a1];
  const reg = code && table.reg && table.reg[cc] && table.reg[cc][code];
  if (!reg) return { off: nat, work };
  const off = { ...nat };
  for (const [ymd, name] of Object.entries(reg)) if (!off[ymd]) off[ymd] = `${name} (${a1})`;
  return { off, work };
}

// Is a town's local day a day off? A public holiday is; a weekend day is, unless it was made a working day.
export function dayOff(w, weekend, hol) {
  if (hol && hol.off[w.ymd]) return true;
  return inWeekend(w.wd, weekend) && !(hol && hol.work.includes(w.ymd));
}

// 'work' (a working day, 9 to 5 or the hours given), 'awake' (7 am to 11 pm or the hours given,
// otherwise) or 'sleep'.
export function classify(w, weekend, hol, work = WORK, awake = AWAKE) {
  if (w.min < awake[0] || w.min >= awake[1]) return 'sleep';
  if (!dayOff(w, weekend, hol) && w.min >= work[0] && w.min < work[1]) return 'work';
  return 'awake';
}

// The grid: for each row, each town's wall clock and class. towns: [{ tz, weekend, hol? }].
export function grid(towns, ymd, work = WORK, awake = AWAKE) {
  const home = towns[0];
  return dayRows(home.tz, ymd).map((ms) => ({
    ms,
    cells: towns.map((t) => { const w = wall(t.tz, ms); return { ...w, cls: classify(w, t.weekend, t.hol, work, awake) }; }),
  }));
}

// What the grid's working hours fall on: every town's local day whose 9-to-5 the grid shows
// (one or two per town, since a far town's day straddles the home day) that is a public holiday
// or a weekend day made a working day. [{ k, ymd, kind: 'off' | 'work', name }], in town order.
// `unknown` lists the years the grid touches that the table does not cover, so a page can say
// "holidays not known" rather than imply there are none.
export function holidayNotes(towns, g, years, work = WORK) {
  const notes = [], seen = new Set(), unknown = new Set();
  g.forEach((r) => r.cells.forEach((c, k) => {
    if (c.min < work[0] || c.min >= work[1]) return;
    const key = `${k} ${c.ymd}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (years && !years.includes(Number(c.ymd.slice(0, 4)))) { unknown.add(Number(c.ymd.slice(0, 4))); return; }
    const hol = towns[k].hol;
    if (!hol) return;
    if (hol.off[c.ymd]) notes.push({ k, ymd: c.ymd, kind: 'off', name: hol.off[c.ymd] });
    else if (inWeekend(c.wd, towns[k].weekend) && hol.work.includes(c.ymd)) notes.push({ k, ymd: c.ymd, kind: 'work', name: null });
  }));
  return { notes, unknown: [...unknown].sort() };
}

// The weekend days the grid's working hours fall on, the way holidayNotes finds holidays: each
// town's local day whose 9-to-5 the grid shows that is a weekend day, unless a holiday already
// explains it (it has its own line) or the country made it a working day. [{ k, ymd }], in town
// order. A day that already has a working hour together does not need one.
export function weekendNotes(towns, g, work = WORK) {
  const notes = [], seen = new Set();
  g.forEach((r) => r.cells.forEach((c, k) => {
    if (c.min < work[0] || c.min >= work[1]) return;
    const key = `${k} ${c.ymd}`;
    if (seen.has(key)) return;
    seen.add(key);
    const hol = towns[k].hol;
    if (hol && (hol.off[c.ymd] || hol.work.includes(c.ymd))) return;
    if (inWeekend(c.wd, towns[k].weekend)) notes.push({ k, ymd: c.ymd });
  }));
  return notes;
}

const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// "Friday and Saturday", "Friday" (Iran), "Sunday" (India); a wrapping pair reads the same way.
export const weekendName = ([first, last]) => first === last ? WEEKDAY[first] : `${WEEKDAY[first]} and ${WEEKDAY[last]}`;

// One sentence for weekendNotes, a clause per date, towns in order, and the weekend named for
// every country whose weekend is not Saturday and Sunday, since that is what nobody guesses:
// "Fri 18 Dec is the weekend in Riyadh (Saudi Arabia's weekend is Friday and Saturday)."
// null for no notes.
export function weekendLine(notes, towns, countryOf) {
  if (!notes.length) return null;
  const byDay = new Map();
  for (const n of notes) { if (!byDay.has(n.ymd)) byDay.set(n.ymd, []); byDay.get(n.ymd).push(n.k); }
  const days = [...byDay.keys()].sort();
  const clause = (ymd) => `${dateWords(ymd)}${ymd === days[0] ? ' is the weekend' : ''} in ${andList(byDay.get(ymd).sort((x, y) => x - y).map((k) => short(towns[k].label)))}`;
  const odd = new Map();
  for (const n of notes) {
    const w = towns[n.k].weekend;
    if (w[0] === WORLD_WEEKEND[0] && w[1] === WORLD_WEEKEND[1]) continue;
    const name = weekendName(w);
    if (!odd.has(name)) odd.set(name, []);
    if (!odd.get(name).includes(countryOf(n.k))) odd.get(name).push(countryOf(n.k));
  }
  const why = [...odd].map(([name, cs]) => cs.length === 1 ? `${cs[0]}'s weekend is ${name}` : `the weekend is ${name} in ${andList(cs)}`);
  return `${andList(days.map(clause))}${why.length ? ` (${why.join('; ')})` : ''}.`;
}

// One line per holiday, not per town: notes for the same day and the same holiday name (or,
// for a moved working day, the same country, whose name the line carries) become one, with
// every town in it, ks in the towns' order (home first). Lines keep the order first noted.
export function mergeNotes(notes, countryOf) {
  const out = new Map();
  for (const h of notes) {
    const key = [h.kind, h.ymd, h.kind === 'off' ? h.name : countryOf(h.k)].join('|');
    if (out.has(key)) out.get(key).ks.push(h.k); else out.set(key, { ks: [h.k], ymd: h.ymd, kind: h.kind, name: h.name });
  }
  return [...out.values()].map((h) => ({ ...h, ks: h.ks.sort((x, y) => x - y) }));
}

// "A", "A and B", "A, B and C".
export function andList(xs) {
  return xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;
}

// Runs of consecutive row indices where pred holds: [[first, last], ...].
function runs(n, pred) {
  const out = [];
  for (let i = 0; i < n; i++) {
    if (!pred(i)) continue;
    if (out.length && out[out.length - 1][1] === i - 1) out[out.length - 1][1] = i; else out.push([i, i]);
  }
  return out;
}

// The best hours: everyone at work if any such hour exists, else everyone awake, else the
// hours that wake the fewest. { kind: 'work' | 'awake' | 'fewest', runs, asleep }.
export function best(g) {
  const n = g.length;
  const work = runs(n, (i) => g[i].cells.every((c) => c.cls === 'work'));
  if (work.length) return { kind: 'work', runs: work, asleep: 0 };
  const awake = runs(n, (i) => g[i].cells.every((c) => c.cls !== 'sleep'));
  if (awake.length) return { kind: 'awake', runs: awake, asleep: 0 };
  // A stretch here ends where the towns asleep change: "1 of 4 asleep, 7 am – 9 pm" read as one
  // stretch was Tokyo asleep then Madrid, and named neither. who[r] lists run r's sleepers.
  const count = g.map((r) => r.cells.filter((c) => c.cls === 'sleep').length);
  const low = Math.min(...count);
  const sleepers = (i) => g[i].cells.flatMap((c, k) => (c.cls === 'sleep' ? [k] : []));
  const out = [], who = [];
  for (let i = 0; i < n; i++) {
    if (count[i] !== low) continue;
    const s = sleepers(i), last = out[out.length - 1];
    if (last && last[1] === i - 1 && who[who.length - 1].join() === s.join()) last[1] = i;
    else { out.push([i, i]); who.push(s); }
  }
  return { kind: 'fewest', runs: out, asleep: low, who };
}

// The first of the `days` home days after ymd with an hour when everyone is at work, for a day
// that has none (a weekend, a holiday): { ymd, g, b }, or null if no such day comes, which
// for towns whose 9-to-5s never overlap is the honest answer, not a missing one.
export const AHEAD = 14;
export function nextWork(towns, ymd, days = AHEAD, work = WORK, awake = AWAKE) {
  for (let i = 1; i <= days; i++) {
    const d = addDays(ymd, i), g = grid(towns, d, work, awake), b = best(g);
    if (b.kind === 'work') return { ymd: d, g, b };
  }
  return null;
}

// For towns whose `work` hours never meet in the look-ahead: the picker's narrowest hours that
// contain `work` and do meet, from ymd itself on: { work, ymd, g, b }, or null when even the
// longest hours offered do not, which is then the honest answer to "try longer hours?".
// Narrowest = fewest hours added; on a tie, the later start (staying late over starting early).
export function widerWork(towns, ymd, work = WORK, days = AHEAD, awake = AWAKE) {
  const first = (wk) => {
    for (let i = 0; i <= days; i++) {
      const d = addDays(ymd, i), g = grid(towns, d, wk, awake), b = best(g);
      if (b.kind === 'work') return { work: wk, ymd: d, g, b };
    }
    return null;
  };
  // Wider hours only add working hours, so if the widest meets nowhere, nothing narrower does.
  if (!first([WORK_STARTS[0], WORK_ENDS.at(-1)])) return null;
  let pick = null;
  for (const s of WORK_STARTS) for (const e of WORK_ENDS) {
    if (s > work[0] || e < work[1] || (s === work[0] && e === work[1])) continue;
    const r = first([s, e]);
    if (!r) continue;
    r.added = work[0] - s + e - work[1];
    if (!pick || r.added < pick.added || (r.added === pick.added && s > pick.work[0])) pick = r;
  }
  if (!pick) return null;
  const { added, ...out } = pick;
  return out;
}

// For a day with no shared working hour, the waking hours are the answer, and the ones people
// stretch (up at 6 for a call, up until midnight): the picker's narrowest waking hours that
// contain `awake` and do better on this same day: { awake, g, b }, or null when none does.
// Better = a higher kind (work > awake > fewest), else fewer asleep, else a longer longest
// stretch (where everyone is awake: a longer stretch with someone still asleep is no gain). Narrowest = fewest hours added; on a tie, the better result, then the later bedtime.
// Only for a thin day (no hour everyone is awake, or at most THIN of them): past that a longer
// day is a nudge nobody needs, and the stretch already shown is enough.
export const THIN = 2;
export function widerAwake(towns, ymd, work = WORK, awake = AWAKE) {
  const rank = (b) => [{ work: 2, awake: 1, fewest: 0 }[b.kind], -b.asleep, b.kind === 'fewest' ? 0 : Math.max(...b.runs.map(([i, j]) => j - i + 1))];
  const cmp = (x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  const now = rank(best(grid(towns, ymd, work, awake)));
  if (now[0] === 2 || (now[0] === 1 && now[2] > THIN)) return null;
  let pick = null;
  for (const s of AWAKE_STARTS) for (const e of AWAKE_ENDS) {
    if (s > awake[0] || e < awake[1]) continue;  // the hours chosen are never better than themselves
    const g = grid(towns, ymd, work, [s, e]), b = best(g), r = rank(b);
    if (cmp(r, now) <= 0) continue;
    const added = awake[0] - s + e - awake[1];
    if (!pick || added < pick.added || (added === pick.added && (cmp(r, pick.r) > 0 || (cmp(r, pick.r) === 0 && e > pick.awake[1])))) pick = { awake: [s, e], g, b, r, added };
  }
  return pick && { awake: pick.awake, g: pick.g, b: pick.b };
}

// ---- clock changes -------------------------------------------------------------------

// Every instant in [from, to) where a zone's offset changes: [{ ms, before, after }].
// Sampled every 6 hours (no zone changes twice in that time), then halved to the minute.
export function transitions(tz, from, to) {
  const out = [];
  let prev = offsetMin(tz, from);
  for (let t = from + 6 * HOUR; t < to + 6 * HOUR; t += 6 * HOUR) {
    const o = offsetMin(tz, t);
    if (o === prev) continue;
    let lo = t - 6 * HOUR, hi = t;
    while (hi - lo > MIN) {
      const mid = lo + Math.floor((hi - lo) / 2 / MIN) * MIN;
      if (offsetMin(tz, mid) === prev) lo = mid; else hi = mid;
    }
    if (hi < to) out.push({ ms: hi, before: prev, after: o });
    prev = o;
  }
  return out;
}

// The clock changes in the next `days` after a day starts, and what each does to the gap
// between the home town and the others. towns[0] is home. [{ ms, tz, by, gaps: [{ i, before, after }] }],
// where gaps lists every other town whose difference from home changes at that instant.
export function changes(towns, ymd, days = 28) {
  const from = dayStart(towns[0].tz, ymd), to = from + days * DAY;
  const zones = [...new Set(towns.map((t) => t.tz))];
  const ev = zones.flatMap((tz) => transitions(tz, from, to).map((e) => ({ ...e, tz })));
  ev.sort((a, b) => a.ms - b.ms || (a.tz < b.tz ? -1 : 1));
  const home = towns[0].tz;
  return ev.map((e) => {
    const gaps = [];
    towns.forEach((t, i) => {
      if (!i || t.tz === home) return;
      const before = offsetMin(t.tz, e.ms - MIN) - offsetMin(home, e.ms - MIN);
      const after = offsetMin(t.tz, e.ms) - offsetMin(home, e.ms);
      if (before !== after) gaps.push({ i, before, after });
    });
    return { ms: e.ms, tz: e.tz, by: e.after - e.before, gaps };
  }).filter((e) => e.gaps.length || e.tz === home);
}

// ---- words ---------------------------------------------------------------------------

// 540 -> "9 am", 765 -> "12:45 pm", 0 -> "12 am".
export function time(min) {
  const h = Math.floor(min / 60) % 24, m = min % 60;
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
}

// 420 -> "7 h", 330 -> "5 h 30 min", 45 -> "45 min".
export function hm(min) {
  const a = Math.abs(min), h = Math.floor(a / 60), m = a % 60;
  return h && m ? `${h} h ${m} min` : h ? `${h} h` : `${m} min`;
}

// "8 h ahead of", "3 h 30 min behind", "the same time as".
export function gapWords(min) {
  return min ? `${hm(min)} ${min > 0 ? 'ahead of' : 'behind'}` : 'on the same time as';
}

// How a cell's day compares with the home row's: "" on the same day, else "Tue" etc.
const DAYNAME = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const dayName = (wd) => DAYNAME[wd];
export function dayMark(cell, homeCell) {
  return cell.ymd === homeCell.ymd ? '' : DAYNAME[cell.wd];
}

// "Sun 1 Nov" for a ymd.
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function dateWords(ymd) {
  const d = new Date(utcOf(ymd));
  return `${DAYNAME[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
}

export function addDays(ymd, n) {
  return new Date(utcOf(ymd) + n * DAY).toISOString().slice(0, 10);
}

// ---- places: [name, admin1, country, cc, pop, tzIndex], most populous first ------------
// Matching copied from projects/how-far/site/far-logic.js, which reads the same GeoNames file.

export const P = { NAME: 0, A1: 1, CN: 2, CC: 3, POP: 4, TZ: 5, NEAR: 6, AKA: 7 };

const LETTERS = { 'ø': 'o', 'æ': 'ae', 'œ': 'oe', 'ß': 'ss', 'ł': 'l', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'ı': 'i', 'ħ': 'h' };
// Memoised on the coerced string: matchPlaces and placeByLabel fold every name in the
// places file on every call, so the live search re-folded thousands of names per keystroke.
// node --cpu-prof put fold at 59% of how-far's equivalence sweep and 27% of when-works'
// (2026-11-11). The key is the coerced string, never the argument, so a non-string cannot
// hold a reference; distinct keys are bounded by the place names plus the queries typed.
const foldCache = new Map();
export function fold(s) {
  const k = String(s);
  if (foldCache.has(k)) return foldCache.get(k);
  const v = k.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[øæœßłđðþıħ]/g, (c) => LETTERS[c]).replace(/[^a-z0-9]+/g, ' ').trim();
  foldCache.set(k, v);
  return v;
}

// Two towns can carry one name in one region (two Hayes in England). build.py gives the
// smaller of a colliding pair a NEAR field -- a bigger neighbour's name -- so each town is
// its own line and its own ?t= link. The biggest namesake keeps the bare label, so links
// made before this still open the town they opened then.
export function placeLabel(p) {
  const parts = [p[P.NEAR] ? `${p[P.NAME]} (near ${p[P.NEAR]})` : p[P.NAME]];
  if (p[P.A1] && p[P.A1] !== p[P.NAME]) parts.push(p[P.A1]);
  parts.push(p[P.CN]);
  return parts.join(', ');
}
export const short = (label) => String(label).split(',')[0];

// A big city's other names (build.py's aliases(): "Bombay", "Washington DC", "Cologne",
// "Saigon"), "|"-joined in row[7]; [] for a row without.
export const akas = (p) => (p[P.AKA] ? p[P.AKA].split('|') : []);
// The other name a search matched p by, or null when its own name matched (or nothing did).
export function akaHit(p, q) {
  const head = fold(String(q).split(',')[0]), as = akas(p);
  if (!head) return null;
  // The whole query first, as matchPlaces does: "Washington, DC" matched by name would fail its region.
  const whole = String(q).includes(',') && as.find((a) => fold(a) === fold(q));
  if (whole) return whole;
  if (fold(p[P.NAME]).startsWith(head)) return null;
  return as.find((a) => fold(a) === head) || as.find((a) => fold(a).startsWith(head)) || null;
}

// Towns whose own name matches always come first, whole names before prefixes; a city found by
// another name comes after every one of them, whole before prefix. GeoNames' other names are
// noisy ("Islamabad" for Chattogram, "Salem" for Jerusalem, "Can" for Guangzhou), so ranking them
// by population beside real names would hide the town actually called that.
export function matchPlaces(places, q, limit = 8) {
  const [head, ...rest] = String(q).split(',').map(fold);
  if (!head) return [];
  // "Washington, DC": the comma reads as town, region, and "DC" starts no region's name, but the
  // whole query is one of Washington's other names; such a match skips the region test.
  const whole = rest.length ? fold(q) : null;
  const exact = [], prefix = [], akaExact = [], akaPrefix = [];
  for (const p of places) {
    const n = fold(p[P.NAME]);
    const fs = p[P.AKA] ? akas(p).map(fold) : null;
    const own = whole !== null && fs !== null && fs.includes(whole);
    let into = own ? akaExact : n === head ? exact : n.startsWith(head) ? prefix : null;
    if (!into && fs && akaExact.length < limit) into = fs.includes(head) ? akaExact : fs.some((f) => f.startsWith(head)) ? akaPrefix : null;
    if (!into) continue;
    if (!own && rest.some((r) => r && !(fold(p[P.A1]).startsWith(r) || fold(p[P.CN]).startsWith(r)))) continue;
    into.push(p);
    if (exact.length >= limit) break;
  }
  return exact.concat(prefix, akaExact, akaPrefix).slice(0, limit);
}

export function placeByLabel(places, label) {
  const f = fold(label);
  return places.find((p) => fold(placeLabel(p)) === f) || null;
}

// A ?t= label from a link: the exact label first, else the best search match for it, so a
// hand-typed or old link ("Mexico City, Mexico City, Mexico", "tokyo") still finds its town.
export function resolveLabel(places, label) {
  return placeByLabel(places, label) || matchPlaces(places, label, 1)[0] || null;
}

export function biggestIn(places, zones, tz) {
  const i = zones.indexOf(tz);
  return i < 0 ? null : places.find((p) => p[P.TZ] === i) || null;
}

export const toTown = (p, zones, weekend, holidays) => ({
  label: placeLabel(p), cc: p[P.CC], tz: zones[p[P.TZ]], weekend: weekendOf(p[P.CC], weekend),
  hol: holidaysOf(p[P.CC], holidays, p[P.A1]),
});

// ---- the URL: ?t=Palo Alto, California, United States&t=London, …&d=2026-10-27 ----------

export const MAX_TOWNS = 6;
export function encodeState({ towns, ymd, work, awake }) {
  const q = new URLSearchParams();
  for (const t of towns) q.append('t', t);
  if (ymd) q.set('d', ymd);
  if (work && (work[0] !== WORK[0] || work[1] !== WORK[1])) q.set('w', `${work[0] / 60}-${work[1] / 60}`);
  if (awake && (awake[0] !== AWAKE[0] || awake[1] !== AWAKE[1])) q.set('a', `${awake[0] / 60}-${awake[1] / 60}`);
  const s = q.toString();
  return s ? `?${s}` : '';
}
export function decodeState(search) {
  const q = new URLSearchParams(search || '');
  const towns = q.getAll('t').map((v) => v.slice(0, 120).trim()).filter(Boolean).slice(0, MAX_TOWNS);
  const d = q.get('d');
  // A real day only: 2026-13-99 is a valid Date.UTC, so round-trip it.
  const real = /^\d{4}-\d{2}-\d{2}$/.test(d || '') && new Date(utcOf(d)).toISOString().slice(0, 10) === d;
  // Working hours, w=8-18: only hours the page offers, so a link cannot make 3 am a working hour.
  const w = /^(\d{1,2})-(\d{1,2})$/.exec(q.get('w') || '');
  const work = w && WORK_STARTS.includes(w[1] * 60) && WORK_ENDS.includes(w[2] * 60) ? [w[1] * 60, w[2] * 60] : null;
  // Waking hours, a=6-24, the same way: only the picker's, so a link cannot keep 3 am awake.
  const a = /^(\d{1,2})-(\d{1,2})$/.exec(q.get('a') || '');
  const awake = a && AWAKE_STARTS.includes(a[1] * 60) && AWAKE_ENDS.includes(a[2] * 60) ? [a[1] * 60, a[2] * 60] : null;
  return { towns, ymd: real ? d : null, work, awake };
}

// A bare visit (no towns in the link) reopens the towns and hours last shown on this device,
// `saved` being what remember() wrote. The day is never carried, so a return visit opens on
// today, and a link naming towns always wins: a shared link shows what was shared.
export function startState(search, saved) {
  const url = decodeState(search);
  if (url.towns.length) return url;
  const s = decodeState(saved);
  return { towns: s.towns, ymd: url.ymd, work: url.work || s.work, awake: url.awake || s.awake };
}
export const remember = ({ towns, work, awake }) => encodeState({ towns, ymd: null, work, awake });
// A link naming other towns than the saved ones is someone else's set: the page shows it but
// saves nothing until it is edited, and offers the saved towns back. null when the link names
// no towns, nothing is saved, or the link names the saved towns, in the saved order.
export function savedAside(search, saved) {
  const url = decodeState(search), s = decodeState(saved);
  if (!url.towns.length || !s.towns.length) return null;
  if (url.towns.length === s.towns.length && url.towns.every((t, i) => fold(t) === fold(s.towns[i]))) return null;
  return { towns: s.towns, href: remember(s) };
}

// ---- one hour, carried out: to a calendar, or as text -----------------------------------
// The event is written in UTC ("...Z"), so every calendar shows it in its own zone and no
// VTIMEZONE has to be shipped. The towns' wall clocks go in the description for the humans.

export const LENGTHS = [30, 60, 90];   // minutes a slot can last

// Each town's wall clock over [ms, ms + mins): "London: 4 pm – 5 pm, Wed 28 Oct".
export function slotLines(towns, ms, mins) {
  return towns.map((t) => {
    const a = wall(t.tz, ms), b = wall(t.tz, ms + mins * MIN);
    return `${short(t.label)}: ${time(a.min)} – ${time(b.min)}, ${dateWords(a.ymd)}`;
  });
}

// What one row of the grid is, for the "Starts" picker: "all at work", "all awake", or who is
// asleep ("London asleep", "London and New Delhi asleep", "3 of 4 asleep"), so a 24-item
// list says which hours are good without the grid beside it. labels: the towns' short names.
export function rowNote(cells, labels) {
  if (cells.every((c) => c.cls === 'work')) return 'all at work';
  const zz = cells.flatMap((c, k) => (c.cls === 'sleep' ? [labels[k]] : []));
  if (!zz.length) return 'all awake';
  return zz.length > 2 ? `${zz.length} of ${cells.length} asleep` : `${andList(zz)} asleep`;
}

export const slotTitle = (towns) => `Call: ${towns.map((t) => short(t.label)).join(' / ')}`;

// 1793116800000 -> "20261028T160000Z".
export const utcStamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');

// Google Calendar's prefilled "new event" page.
// weekly: the home zone's name; the event then repeats on that zone's clock (ctz + recur).
export function gcalUrl({ title, ms, mins, details, weekly }) {
  const q = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${utcStamp(ms)}/${utcStamp(ms + mins * MIN)}`, details });
  if (weekly) {
    q.set('dates', `${localStamp(wall(weekly, ms))}/${localStamp(wall(weekly, ms + mins * MIN))}`);
    q.set('ctz', weekly);
    q.set('recur', `RRULE:FREQ=WEEKLY;BYDAY=${DAYCODE[wall(weekly, ms).wd]}`);
  }
  return `https://calendar.google.com/calendar/render?${q}`;
}

// RFC 5545 3.3.11 TEXT: backslash, semicolon, comma and newline are escaped.
export const icsText = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

// RFC 5545 3.1: a line over 75 octets folds with CRLF + space, never inside a UTF-8 character.
export function icsFold(line) {
  const enc = new TextEncoder(), parts = [];
  let cur = '', n = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (n + b > (parts.length ? 74 : 75)) { parts.push(cur); cur = ''; n = 0; }
    cur += ch; n += b;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

// ---- a weekly call --------------------------------------------------------------------
// A call that repeats each week keeps the HOME town's wall clock, as a calendar does with a
// repeating event in its owner's zone; the other towns' hours then move on their clock changes
// and on home's. These say when, which is the thing a "+8 h" rule of thumb gets wrong.
export const WEEKS = 26;   // how far ahead the page looks: half a year holds both changes of a year

// The instant a zone's wall clock reads `min` on `ymd`. A minute the clock skips (spring
// forward) is read with the offset before the skip, and a minute it shows twice (fall back)
// is the first of the two, as RFC 5545 3.3.5 says a calendar does.
export function atWall(tz, ymd, min) {
  const naive = utcOf(ymd) + min * MIN;
  const before = offsetMin(tz, naive - DAY), after = offsetMin(tz, naive + DAY);
  const hit = [naive - before * MIN, naive - after * MIN].filter((ms) => { const w = wall(tz, ms); return w.ymd === ymd && w.min === min; });
  return hit.length ? Math.min(...hit) : naive - before * MIN;
}

// The next `weeks` starts of a weekly call first held at `ms`, on home's (towns[0]) wall clock.
export function weeklyStarts(towns, ms, weeks = WEEKS) {
  const home = towns[0].tz, w = wall(home, ms);
  return Array.from({ length: weeks }, (_, k) => atWall(home, addDays(w.ymd, 7 * k), w.min));
}

// Every week a town's start differs from the week before: [{ i, ms, before, after }] where
// before/after are wall() at the two starts, in time order, then town order.
export function weeklyMoves(towns, ms, weeks = WEEKS) {
  const at = weeklyStarts(towns, ms, weeks), out = [];
  towns.forEach((t, i) => {
    for (let k = 1; k < at.length; k++) {
      const a = wall(t.tz, at[k - 1]), b = wall(t.tz, at[k]);
      // A new weekday with the same minute would take a 24 h jump: the minute is the whole test.
      if (a.min !== b.min) out.push({ i, ms: at[k], before: a, after: b });
    }
  });
  return out.sort((x, y) => x.ms - y.ms);  // stable (ES2019): a tie keeps the town order it was pushed in
}

// "From Tue 30 Mar, London: 2 pm – 3 pm (1 pm until then)", the date being home's. A start on
// another day than home's names it, before and after: "Tokyo: 1 am – 2 am Wed (2 am Wed until then)".
export function moveWords(towns, m, mins) {
  const home = wall(towns[0].tz, m.ms), end = wall(towns[m.i].tz, m.ms + mins * MIN);
  const at = (w) => `${time(w.min)}${w.wd !== home.wd ? ` ${DAYNAME[w.wd]}` : ''}`;
  return `From ${dateWords(home.ymd)}, ${short(towns[m.i].label)}: ${time(m.after.min)} – ${at({ ...end, wd: m.after.wd })} (${at(m.before)} until then)`;
}

// "Every Tuesday at 7 am in Monterrey": the weekly call's anchor, on home's clock.
const DAYLONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export function everyWords(towns, ms) {
  const w = wall(towns[0].tz, ms);
  return `Every ${DAYLONG[w.wd]} at ${time(w.min)} in ${short(towns[0].label)}`;
}

const DAYCODE = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
// "20261208T070000": a wall clock as RFC 5545 writes a local DATE-TIME.
export const localStamp = (w) => `${w.ymd.replace(/-/g, '')}T${String(Math.floor(w.min / 60)).padStart(2, '0')}${String(w.min % 60).padStart(2, '0')}00`;
// -360 -> "-0600", 345 -> "+0545".
export const offStamp = (o) => `${o < 0 ? '-' : '+'}${String(Math.floor(Math.abs(o) / 60)).padStart(2, '0')}${String(Math.abs(o) % 60).padStart(2, '0')}`;

// RFC 5545 3.6.5: the zone a repeating event's TZID names, spelled out from the same offsets the
// page draws with, so a calendar app's own copy of the rules cannot move the call. One block
// per change from a year before the call to three after; a zone with none gets one block.
export function vtimezone(tz, ms) {
  const from = ms - 366 * DAY, ch = transitions(tz, from, ms + 3 * 366 * DAY), o0 = offsetMin(tz, from);
  const block = (kind, start, a, b) => [`BEGIN:${kind}`, `DTSTART:${start}`, `TZOFFSETFROM:${offStamp(a)}`, `TZOFFSETTO:${offStamp(b)}`, `END:${kind}`];
  const out = ['BEGIN:VTIMEZONE', `TZID:${tz}`, ...block('STANDARD', '19700101T000000', o0, o0)];
  // DTSTART is the onset on the clock as it read just before (3.8.3.3): the old offset.
  for (const c of ch) out.push(...block(c.after > c.before ? 'DAYLIGHT' : 'STANDARD', localStamp(wall('UTC', c.ms + c.before * MIN)), c.before, c.after));
  out.push('END:VTIMEZONE');
  return out;
}

// weekly: the home zone's name; DTSTART/DTEND then read on its clock, with its VTIMEZONE.
export function ics({ title, ms, mins, details, url, stampMs, weekly }) {
  const at = (t) => (weekly ? `;TZID=${weekly}:${localStamp(wall(weekly, t))}` : `:${utcStamp(t)}`);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//when-works//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    ...(weekly ? vtimezone(weekly, ms) : []),
    'BEGIN:VEVENT',
    `UID:${utcStamp(ms)}-${mins}-${weekly ? 'weekly-' : ''}${title.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}@when-works`,
    `DTSTAMP:${utcStamp(stampMs)}`,
    `DTSTART${at(ms)}`,
    `DTEND${at(ms + mins * MIN)}`,
    ...(weekly ? [`RRULE:FREQ=WEEKLY;BYDAY=${DAYCODE[wall(weekly, ms).wd]}`] : []),
    `SUMMARY:${icsText(title)}`,
    `DESCRIPTION:${icsText(details)}`];
  if (url) lines.push(`URL:${url}`);
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.map(icsFold).join('\r\n') + '\r\n';
}
