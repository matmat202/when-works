// node site/when-logic.test.mjs — the logic against test/facts.json (Python zoneinfo) and by hand.
// LOGIC=path/to/mutant.js runs the same suite against a planted copy (test/plant.sh).
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const L = await import(pathToFileURL(resolve(process.env.LOGIC || join(here, 'when-logic.js'))).href);
// The suite also runs from the published copy, where facts.json sits in test/ beside it; that
// one first, because a worktree's .publish is a symlink into the main checkout, whose ../test is
// the main checkout's facts, not the ones staged with this copy (2026-12-01).
const factsPath = [join(here, 'test', 'facts.json'), join(here, '..', 'test', 'facts.json')].find(existsSync);
const F = JSON.parse(readFileSync(factsPath, 'utf8'));
// The page's own offsets, as app.js loads them: node's Intl lags tzdata too (2026c here on 2026-12-01).
const RULES = JSON.parse(readFileSync(join(here, 'data', 'tz.json'), 'utf8'));
L.useRules(RULES);

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const g = String(JSON.stringify(got)), w = String(JSON.stringify(want));
  if (g === w) pass++; else { fail++; console.log(`FAIL ${name}\n  got  ${g.slice(0, 300)}\n  want ${w.slice(0, 300)}`); }
};

// ---- every case, row by row, against zoneinfo ----------------------------------------
for (const c of F.cases) {
  const name = `${c.ymd} ${c.towns.map((t) => L.short(t.label)).join('/')}`;
  const towns = c.towns.map((t) => ({ tz: t.tz, weekend: t.weekend }));
  const g = L.grid(towns, c.ymd);
  eq(`${name}: row count`, g.length, c.rows.length);
  eq(`${name}: rows`, g.map((r) => [r.ms, r.cells.map((x) => [x.ymd, x.min, x.wd, x.cls])]), c.rows);
  eq(`${name}: best`, L.best(g), c.best);
  eq(`${name}: clock changes`, L.changes(towns, c.ymd), c.changes);
}

// ---- weekends, from the built table ---------------------------------------------------
const built = JSON.parse(readFileSync(join(here, 'data', 'places.json'), 'utf8')).weekend;
for (const c of F.cases) for (const t of c.towns) eq(`weekend of ${t.cc}`, L.weekendOf(t.cc, built), t.weekend);
eq('Sat-Sun', [0, 1, 5, 6].map((d) => L.inWeekend(d, [6, 0])), [true, false, false, true]);
eq('Thu-Fri', [3, 4, 5, 6].map((d) => L.inWeekend(d, [4, 5])), [false, true, true, false]);
eq('Sunday only', [0, 6, 1].map((d) => L.inWeekend(d, [0, 0])), [true, false, false]);

// ---- the edges of a class ------------------------------------------------------------
const wk = [6, 0];
eq('6:59 am asleep, 7 am awake', [L.classify({ min: 419, wd: 2 }, wk), L.classify({ min: 420, wd: 2 }, wk)], ['sleep', 'awake']);
eq('9 am at work, 4:59 pm at work, 5 pm not', [540, 1019, 1020].map((m) => L.classify({ min: m, wd: 2 }, wk)), ['work', 'work', 'awake']);
eq('10:59 pm awake, 11 pm asleep', [1379, 1380].map((m) => L.classify({ min: m, wd: 2 }, wk)), ['awake', 'sleep']);
eq('Saturday at 10 am is not work', L.classify({ min: 600, wd: 6 }, wk), 'awake');

// ---- best: the three kinds, on a made-up grid ----------------------------------------
const mk = (rows) => rows.map((r) => ({ cells: r.map((cls) => ({ cls })) }));
eq('best: work wins over awake', L.best(mk([['awake', 'awake'], ['work', 'work'], ['work', 'work'], ['work', 'awake']])),
  { kind: 'work', runs: [[1, 2]], asleep: 0 });
eq('best: two separate runs', L.best(mk([['work', 'work'], ['sleep', 'work'], ['work', 'work']])),
  { kind: 'work', runs: [[0, 0], [2, 2]], asleep: 0 });
eq('best: fewest asleep', L.best(mk([['sleep', 'sleep', 'work'], ['sleep', 'work', 'work'], ['sleep', 'sleep', 'sleep']])),
  { kind: 'fewest', runs: [[1, 1]], asleep: 1, who: [[0]] });
eq('best: same count, different sleeper, two stretches', L.best(mk([['sleep', 'work', 'work'], ['sleep', 'work', 'work'], ['work', 'sleep', 'work'], ['work', 'sleep', 'work'], ['sleep', 'sleep', 'work']])),
  { kind: 'fewest', runs: [[0, 1], [2, 3]], asleep: 1, who: [[0], [1]] });
eq('best: two asleep, both named', L.best(mk([['sleep', 'work', 'sleep'], ['sleep', 'sleep', 'sleep']])),
  { kind: 'fewest', runs: [[0, 0]], asleep: 2, who: [[0, 2]] });
eq('best: a sleeper set that recurs after a gap is a new stretch', L.best(mk([['sleep', 'work'], ['sleep', 'sleep'], ['sleep', 'work']])),
  { kind: 'fewest', runs: [[0, 0], [2, 2]], asleep: 1, who: [[0], [0]] });

// ---- day starts and lengths ----------------------------------------------------------
eq('Havana 12 Mar 2028 starts at 1 am', L.wall('America/Havana', L.dayStart('America/Havana', '2028-03-12')).min, 60);

// ---- the tz table outranks Intl inside its window, and only there ---------------------
// A made-up rule no Intl can share, so this holds whatever tzdata node ships.
L.useRules({ from: Date.UTC(2026, 0, 1), to: Date.UTC(2027, 0, 1), zones: { 'Etc/UTC': [[Date.UTC(2026, 0, 1), 0], [Date.UTC(2026, 5, 1, 0, 30), 90]] } });
eq('table: the offset before its change', L.offsetMin('Etc/UTC', Date.UTC(2026, 5, 1, 0, 29)), 0);
eq('table: the offset from its change', L.offsetMin('Etc/UTC', Date.UTC(2026, 5, 1, 0, 30)), 90);
eq('table: the wall clock follows it', L.wall('Etc/UTC', Date.UTC(2026, 5, 1, 23, 0)), { ymd: '2026-06-02', min: 30, wd: 2 });
eq('table: past its window, Intl', L.offsetMin('Etc/UTC', Date.UTC(2027, 0, 1)), 0);
eq('table: before its window, Intl', L.wall('Etc/UTC', Date.UTC(2025, 11, 31, 23, 0)), { ymd: '2025-12-31', min: 23 * 60, wd: 3 });
eq('table: a zone it lacks, Intl', L.offsetMin('Asia/Kathmandu', Date.UTC(2026, 6, 1)), 345);
L.useRules(null);
eq('no table: Intl', L.offsetMin('Etc/UTC', Date.UTC(2026, 6, 1)), 0);
L.useRules(RULES);
eq('footer: the shipped table, its release and years', L.tzSource({ from: Date.UTC(2025, 0, 1), to: Date.UTC(2029, 0, 1), tzdata: '2026f' }),
  "Time zones and clock changes come from the IANA time zone database, the one phones and computers set their clocks by: release 2026f for 2025 to 2028, shipped with this page so an out-of-date browser cannot shift an hour, and your browser's own copy outside those years.");
eq('footer: the real table names its own release', L.tzSource(RULES).includes(`release ${RULES.tzdata} for `), true);
eq('footer: no table, the browser', L.tzSource(null), "Time zones and clock changes come from your browser's own copy of the IANA time zone database, the one phones and computers set their clocks by.");
eq('footer: a table without a release is not named', L.tzSource({ from: 0, to: 1 }).startsWith("Time zones and clock changes come from your browser's"), true);
// The footer names the window's last year as `new Date(to - 1)`, which is right only because
// `to` is an exclusive bound landing exactly on 1 January: one millisecond later and the
// sentence would claim a year the table does not cover. Nothing else says so, and it is a
// property of the built file, not of the code -- so assert it on the file.
{
  const yr = (ms) => new Date(ms).getUTCFullYear();
  eq('footer: the shipped window is whole UTC years, which is what makes `to - 1` the last one',
    [RULES.from === Date.UTC(yr(RULES.from), 0, 1), RULES.to === Date.UTC(yr(RULES.to), 0, 1)], [true, true]);
  eq('footer: and so it names the year before `to`, not `to` itself',
    L.tzSource(RULES).includes(` for ${yr(RULES.from)} to ${yr(RULES.to) - 1},`), true);
}
// Before the built window the page reads Intl, west of UTC as well as east.
eq('before the built table: New York, July 2020, from Intl', L.offsetMin('America/New_York', Date.UTC(2020, 6, 1)), -240);
eq('the built table names its tzdata', /^20\d\d[a-z]$/.test(RULES.tzdata), true);
eq('Palo Alto 1 Nov 2026 has 25 hours', L.dayRows('America/Los_Angeles', '2026-11-01').length, 25);
eq('Palo Alto 14 Mar 2027 has 23 hours', L.dayRows('America/Los_Angeles', '2027-03-14').length, 23);
eq('Kathmandu 2026-10-30 starts at 18:15 UTC', new Date(L.dayStart('Asia/Kathmandu', '2026-10-30')).toISOString(), '2026-10-29T18:15:00.000Z');
eq('Apia starts its day 13 h before UTC', new Date(L.dayStart('Pacific/Apia', '2026-10-29')).toISOString(), '2026-10-28T11:00:00.000Z');
eq('offset: Kathmandu +5:45, Palo Alto in October -7', [L.offsetMin('Asia/Kathmandu', Date.UTC(2026, 9, 27)), L.offsetMin('America/Los_Angeles', Date.UTC(2026, 9, 27))], [345, -420]);
eq('offset: Kathmandu was +5:30 until 1986', L.offsetMin('Asia/Kathmandu', 0), 330);

// ---- transitions found to the minute -------------------------------------------------
eq('London went back at 01:00 UTC on 25 Oct 2026',
  L.transitions('Europe/London', Date.UTC(2026, 9, 20), Date.UTC(2026, 9, 30)).map((e) => [new Date(e.ms).toISOString(), e.before, e.after]),
  [['2026-10-25T01:00:00.000Z', 60, 0]]);
eq('Tokyo never changes', L.transitions('Asia/Tokyo', Date.UTC(2026, 0, 1), Date.UTC(2027, 0, 1)), []);
eq('a change just before the window is not in it',
  L.transitions('Europe/London', Date.UTC(2026, 9, 25, 1, 1), Date.UTC(2026, 9, 30)), []);

eq('a change just after the window is not in it',
  L.transitions('Europe/London', Date.UTC(2026, 9, 24, 20), Date.UTC(2026, 9, 25, 0, 59)), []);
// London and Paris change at the same instant, so the gap holds: home's change is still said, Paris's is not.
eq('home changes, no gap moves', L.changes([{ tz: 'Europe/London' }, { tz: 'Europe/Paris' }], '2026-10-20'),
  [{ ms: Date.UTC(2026, 9, 25, 1), tz: 'Europe/London', by: -60, gaps: [] }]);

// ---- words ---------------------------------------------------------------------------
eq('time', [0, 540, 765, 720, 1425].map(L.time), ['12 am', '9 am', '12:45 pm', '12 pm', '11:45 pm']);
eq('hm', [420, 330, 45, -480].map(L.hm), ['7 h', '5 h 30 min', '45 min', '8 h']);
eq('gapWords', [480, -150, 0].map(L.gapWords), ['8 h ahead of', '2 h 30 min behind', 'on the same time as']);
eq('dateWords', [L.dateWords('2026-11-01'), L.dateWords('2027-03-14')], ['Sun 1 Nov', 'Sun 14 Mar']);
eq('addDays across a month and a year', [L.addDays('2026-10-31', 1), L.addDays('2027-01-01', -1)], ['2026-11-01', '2026-12-31']);
eq('dayMark', [L.dayMark({ ymd: 'a', wd: 3 }, { ymd: 'a' }), L.dayMark({ ymd: 'b', wd: 3 }, { ymd: 'a' })], ['', 'Wed']);

// ---- places and the URL --------------------------------------------------------------
const doc = JSON.parse(readFileSync(join(here, 'data', 'places.json'), 'utf8'));
eq('the built table covers every zone a town can have', doc.zones.filter((z) => !RULES.zones[z]), []);
eq('"palo alto" finds California', L.placeLabel(L.matchPlaces(doc.places, 'palo alto')[0]), 'Palo Alto, California, United States');
eq('"tromso" finds Tromsø', L.short(L.placeLabel(L.matchPlaces(doc.places, 'tromso')[0])), 'Tromsø');
eq('"london, can" finds Ontario', L.placeLabel(L.matchPlaces(doc.places, 'london, can')[0]), 'London, Ontario, Canada');
for (const c of F.cases) for (const t of c.towns) {
  const p = L.placeByLabel(doc.places, t.label);
  eq(`${t.label} is a town with the case's zone`, p && L.toTown(p, doc.zones, doc.weekend), { label: t.label, cc: t.cc, tz: t.tz, weekend: t.weekend, hol: { off: {}, work: [] } });
}
eq('biggest town in Asia/Kolkata', L.placeLabel(L.biggestIn(doc.places, doc.zones, 'Asia/Kolkata')), 'Mumbai, Maharashtra, India');
// Two towns, one label (two Hayes in England): placeByLabel folds and takes the first
// match, so without a hint the second can be seen in the list but never picked or shared
// by ?t=. build.py's near() hints the smaller one with a bigger neighbour.
{ const labels = doc.places.map((p) => L.fold(L.placeLabel(p)));
  const dup = labels.filter((l, i) => labels.indexOf(l) !== i);
  eq('shipped: no two towns share a label', [dup.length, dup.slice(0, 3)], [0, []]);
  const hayes = L.matchPlaces(doc.places, 'hayes, england').map(L.placeLabel).filter((l) => l.startsWith('Hayes'));
  eq('shipped: both Hayes listed, the smaller with its neighbour', hayes,
    ['Hayes, England, United Kingdom', 'Hayes (near Beckenham), England, United Kingdom']);
  const small = doc.places.find((p) => p[L.P.NAME] === 'Hayes' && p[L.P.NEAR]);
  eq('shipped: the hinted label opens that town, not its namesake',
    L.placeByLabel(doc.places, 'Hayes (near Beckenham), England, United Kingdom'), small);
  eq('shipped: the bare label still opens the bigger one, as old ?t= links did',
    L.placeByLabel(doc.places, 'Hayes, England, United Kingdom')[L.P.POP], 93928);
  eq('shipped: enough towns are hinted for the checks above to mean something',
    doc.places.filter((p) => p[L.P.NEAR]).length >= 50, true);
  eq('shipped: a hint is a real town of the same country',
    doc.places.every((p) => !p[L.P.NEAR] || doc.places.some((o) => o[L.P.NAME] === p[L.P.NEAR] && o[L.P.CN] === p[L.P.CN])), true);
  // The coordinates near() needs are a build-time input only; none may reach the page.
  // A 7th field is a near-hint, an 8th the other names: both strings, never a lat/lon number.
  eq('shipped: no row carries coordinates', doc.places.every((p) => p.length >= 6 && p.length <= 8 && p.slice(6).every((f) => typeof f === 'string')), true);
  eq('shipped: an 8th field is never empty, and only big cities carry one',
    doc.places.every((p) => p.length < 8 || (p[L.P.AKA].length > 0 && p[L.P.POP] >= 500000)), true);
}
const s = L.encodeState({ towns: ['Palo Alto, California, United States', 'London, England, United Kingdom'], ymd: '2026-11-02' });
eq('url round trip', L.decodeState(s), { towns: ['Palo Alto, California, United States', 'London, England, United Kingdom'], ymd: '2026-11-02', work: null, awake: null });
eq('url: a bad date is dropped, towns capped', L.decodeState('?d=2026-13-99&' + 'abcdefgh'.split('').map((x) => `t=${x}`).join('&')),
  { towns: ['a', 'b', 'c', 'd', 'e', 'f'], ymd: null, work: null, awake: null });

// ---- one hour, to a calendar ------------------------------------------------------------
// 27 Oct 2026, 7 am in Palo Alto (PDT, -7) is 14:00 UTC: the shot's Palo Alto/London/New Delhi day.
const tz3 = [{ label: 'Palo Alto, California, United States', tz: 'America/Los_Angeles' },
  { label: 'London, England, United Kingdom', tz: 'Europe/London' }, { label: 'New Delhi, Delhi, India', tz: 'Asia/Kolkata' }];
const at = Date.UTC(2026, 9, 27, 14);
eq('slotLines: each town its own clock', L.slotLines(tz3, at, 60),
  ['Palo Alto: 7 am – 8 am, Tue 27 Oct', 'London: 2 pm – 3 pm, Tue 27 Oct', 'New Delhi: 7:30 pm – 8:30 pm, Tue 27 Oct']);
eq('slotLines: 90 min, and a town already on the next day', L.slotLines([tz3[0], { label: 'Tokyo, Japan', tz: 'Asia/Tokyo' }], Date.UTC(2026, 9, 28, 0), 90),
  ['Palo Alto: 5 pm – 6:30 pm, Tue 27 Oct', 'Tokyo: 9 am – 10:30 am, Wed 28 Oct']);
eq('slotTitle', L.slotTitle(tz3), 'Call: Palo Alto / London / New Delhi');
eq('utcStamp', L.utcStamp(at), '20261027T140000Z');
const gq = new URL(L.gcalUrl({ title: 'Call: A & B', ms: at, mins: 30, details: 'x\ny' }));
eq('gcal: host, action, dates, text', [gq.origin + gq.pathname, gq.searchParams.get('action'), gq.searchParams.get('dates'), gq.searchParams.get('text'), gq.searchParams.get('details')],
  ['https://calendar.google.com/calendar/render', 'TEMPLATE', '20261027T140000Z/20261027T143000Z', 'Call: A & B', 'x\ny']);
eq('icsText escapes \\ ; , and newlines', L.icsText('a\\b;c,d\ne'), 'a\\\\b\\;c\\,d\\ne');
const long = 'DESCRIPTION:' + 'Tromsø, '.repeat(20);
const folded = L.icsFold(long);
eq('icsFold: no line over 75 octets', folded.split('\r\n').map((l) => new TextEncoder().encode(l).length <= 75), folded.split('\r\n').map(() => true));
eq('icsFold: unfolds to the same line', folded.replace(/\r\n /g, ''), long);
{
  const c = (...cls) => cls.map((x) => ({ cls: x })), lab = ['Palo Alto', 'London', 'New Delhi', 'Tokyo'];
  eq('rowNote: everyone at work', L.rowNote(c('work', 'work', 'work'), lab), 'all at work');
  eq('rowNote: one at work, none asleep', L.rowNote(c('awake', 'work', 'awake'), lab), 'all awake');
  eq('rowNote: one asleep is named', L.rowNote(c('work', 'awake', 'sleep'), lab), 'New Delhi asleep');
  eq('rowNote: two asleep are named, in town order', L.rowNote(c('sleep', 'work', 'sleep'), lab), 'Palo Alto and New Delhi asleep');
  eq('rowNote: three asleep are counted', L.rowNote(c('sleep', 'sleep', 'work', 'sleep'), lab), '3 of 4 asleep');
}
eq('icsFold: a short line is left alone', L.icsFold('VERSION:2.0'), 'VERSION:2.0');
// Read the file back the way a calendar does: split on CRLF, unfold, take NAME:VALUE, unescape TEXT.
const cal = L.ics({ title: 'Call: Palo Alto / London', ms: at, mins: 60, details: 'Palo Alto: 7 am – 8 am, Tue 27 Oct\nLondon: 2 pm – 3 pm; then dinner', url: 'https://x.test/?t=a', stampMs: Date.UTC(2026, 9, 27, 10) });
const props = {};
for (const ln of cal.replace(/\r\n[ \t]/g, '').split('\r\n').filter(Boolean)) { const k = ln.indexOf(':'); (props[ln.slice(0, k)] ||= []).push(ln.slice(k + 1)); }
const unesc = (v) => v.replace(/\\(.)/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));
eq('ics: CRLF everywhere, ends with one', [/(^|[^\r])\n/.test(cal), cal.endsWith('END:VCALENDAR\r\n')], [false, true]);
eq('ics: one event, start and end in UTC', [props.BEGIN, props.DTSTART, props.DTEND, props.DTSTAMP],
  [['VCALENDAR', 'VEVENT'], ['20261027T140000Z'], ['20261027T150000Z'], ['20261027T100000Z']]);
eq('ics: summary and description read back', [unesc(props.SUMMARY[0]), unesc(props.DESCRIPTION[0])],
  ['Call: Palo Alto / London', 'Palo Alto: 7 am – 8 am, Tue 27 Oct\nLondon: 2 pm – 3 pm; then dinner']);
eq('ics: required VERSION, PRODID, UID', [props.VERSION, !!props.PRODID, /@when-works$/.test(props.UID?.[0])], [['2.0'], true, true]);

// --- exact edges ---------------------------------------------------------------------------
// LA leaves summer time at 2026-11-01 09:00 UTC. Sampling is every 6 h, then halved: the change
// has to be found in the first window, in one that starts past a sample, and never at `to` itself.
const LA = 'America/Los_Angeles', T = Date.UTC(2026, 10, 1, 9), HR = 3600e3;
eq('transitions: half an hour in, 6.5 h in, exactly at `to` (out), and the last window', [L.transitions(LA, T - 0.5 * HR, T + HR), L.transitions(LA, T - 6.5 * HR, T + HR),
  L.transitions(LA, T - HR, T), L.transitions(LA, T - 11 * HR, T + HR)].map((x) => x.map((e) => [e.ms, e.before, e.after])),
  [[[T, -420, -480]], [[T, -420, -480]], [], [[T, -420, -480]]]);
// Every EU zone leaves summer time at 01:00 UTC on 25 October: two changes at one instant, in zone order.
eq('two changes at one instant, in a fixed order', L.changes([{ tz: LA, label: 'h' }, { tz: 'Europe/London', label: 'l' }, { tz: 'Europe/Berlin', label: 'b' }], '2026-10-20')
  .map((e) => [new Date(e.ms).toISOString(), e.tz]), [['2026-10-25T01:00:00.000Z', 'Europe/Berlin'], ['2026-10-25T01:00:00.000Z', 'Europe/London'], ['2026-11-01T09:00:00.000Z', LA]]);
eq('changes look 28 days ahead, not 29', [L.changes([{ tz: LA, label: 'x' }], '2026-10-04').length, L.changes([{ tz: LA, label: 'x' }], '2026-10-05').length], [0, 1]);
eq('time past midnight wraps', [L.time(1440), L.time(1500)], ['12 am', '1 am']);
const named = [['Parisville', '', 'X', 'XX', 9, 0], ['Paris', 'Île-de-France', 'France', 'FR', 8, 0], ['Paris Hill', '', 'X', 'XX', 7, 0], ['Paris', 'Texas', 'United States', 'US', 6, 0]];
eq('whole-name matches before the more populous prefixes', L.matchPlaces(named, 'paris').map(L.placeLabel),
  ['Paris, Île-de-France, France', 'Paris, Texas, United States', 'Parisville, X', 'Paris Hill, X']);
// Other names (when-aka, 2026-12-14): "Bombay", "Washington DC" found nothing; "Calcutta" only
// a South African town. Rows in population order, the bigger city first, so ranking by array
// order or by population would put it ahead of the towns really called that.
const aka = [['Kolkata', 'West Bengal', 'India', 'IN', 4631392, 0, '', 'Calcutta|Kalkutta'],
  ['Bigtown', 'A', 'X', 'XX', 3000000, 0, '', 'Bombayville'],
  ['Washington', 'District of Columbia', 'United States', 'US', 689545, 0, '', 'D.C.|Washington DC'],
  ['Mumbai', 'Maharashtra', 'India', 'IN', 600000, 0, '', 'Bombay|Bombai'],
  ['Calcutta', 'Mpumalanga', 'South Africa', 'ZA', 35864, 0],
  ['Washington', 'Utah', 'United States', 'US', 24299, 0],
  ['Calcutta Heights', '', 'X', 'XX', 20000, 0],
  ['Washington', 'Dcounty', 'X', 'XX', 1000, 0],
  ['Twin', 'B', 'X', 'XX', 900, 0, '', 'Bombay']];
const lab = (q, n) => L.matchPlaces(aka, q, n).map(L.placeLabel);
eq('another name ranks after every own-name match, whole and prefix',
  lab('calcutta'), ['Calcutta, Mpumalanga, South Africa', 'Calcutta Heights, X', 'Kolkata, West Bengal, India']);
eq('a whole other name before a prefix of one, though the prefix city is bigger',
  lab('bombay'), ['Mumbai, Maharashtra, India', 'Twin, B, X', 'Bigtown, A, X']);
eq('a prefix of another name finds it', lab('kalk'), ['Kolkata, West Bengal, India']);
eq('the region test still applies to another name', [lab('bombay, france'), lab('bombay, ind')], [[], ['Mumbai, Maharashtra, India']]);
eq('"Washington, DC": the whole query is another name, so the region test is skipped',
  [lab('Washington, DC'), lab('washington dc'), lab('washington, utah')],
  [['Washington, Dcounty, X', 'Washington, District of Columbia, United States'], ['Washington, District of Columbia, United States'], ['Washington, Utah, United States']]);
eq('own names still fill the limit first', lab('calcutta', 2), ['Calcutta, Mpumalanga, South Africa', 'Calcutta Heights, X']);
eq('akaHit: the name a row was found by; null when its own name matched',
  [L.akaHit(aka[3], 'bombay'), L.akaHit(aka[3], 'Bomba'), L.akaHit(aka[3], 'mumb'), L.akaHit(aka[2], 'Washington, DC'), L.akaHit(aka[0], 'paris'), L.akaHit(aka[4], 'calcutta'), L.akaHit(aka[3], '')],
  ['Bombay', 'Bombay', null, 'Washington DC', null, null, null]);
eq('akaHit: null when the own name matches, though another name shares the prefix', L.akaHit(aka[0], 'k'), null);
eq('akaHit: a whole other name before an earlier-listed prefix', L.akaHit(['M', '', 'X', 'XX', 1, 0, '', 'Bombayville|Bombay'], 'bombay'), 'Bombay');
eq('akaHit prefers the whole query over its town part', L.akaHit(['W', '', 'X', 'XX', 1, 0, '', 'Wa|Wa Ca'], 'Wa, Ca'), 'Wa Ca');
eq('akas: none, several', [L.akas(aka[4]), L.akas(aka[3])], [[], ['Bombay', 'Bombai']]);
{ // The shipped list: names people type, and towns that must not be pushed down by one.
  const first = (q) => { const p = L.matchPlaces(doc.places, q)[0]; return p ? L.placeLabel(p) : null; };
  eq('shipped: other names find their city',
    ['Bombay', 'Kiev', 'Washington DC', 'Washington, DC', 'Cologne', 'Saigon', 'Bangalore', 'Peking', 'München', 'NYC'].map(first),
    ['Mumbai, Maharashtra, India', 'Kyiv, Kyiv City, Ukraine', 'Washington, District of Columbia, United States', 'Washington, District of Columbia, United States',
      'Köln, North Rhine-Westphalia, Germany', 'Ho Chi Minh City, Ho Chi Minh City (HCMC), Vietnam', 'Bengaluru, Karnataka, India', 'Beijing, China',
      'Munich, Bavaria, Germany', 'New York City, New York, United States']);
  eq('shipped: a town really called that keeps the top (GeoNames gives Chattogram "Islamabad")',
    ['Islamabad', 'Zaragoza', 'Salem', 'Cancún', 'Calcutta', 'Canberra'].map((q) => L.short(first(q))), ['Islamabad', 'Zaragoza', 'Salem', 'Cancún', 'Calcutta', 'Canberra']);
  eq('shipped: Kolkata is offered for "Calcutta"', L.matchPlaces(doc.places, 'Calcutta').map(L.placeLabel).includes('Kolkata, West Bengal, India'), true);
  const seed = JSON.parse(readFileSync(join(here, 'data', 'seed.json'), 'utf8'));
  eq('seed carries no other names (the first screen waits on it)', seed.places.every((p) => p.length <= 7), true);
}
eq('eight by default', L.matchPlaces(Array.from({ length: 12 }, (_, i) => [`Town${i}`, '', 'X', 'XX', 1, 0]), 'town').length, 8);
// A link's ?t= label that is not the exact label still finds its town (2026-11-14: such
// towns were dropped without a word). Mexico City's label omits its same-named region.
const res = (l) => { const p = L.resolveLabel(doc.places, l); return p && L.placeLabel(p); };
eq('resolveLabel: exact, region repeated, lower-case, unknown, blank',
  ['Tokyo, Japan', 'Mexico City, Mexico City, Mexico', 'palo alto, california', 'Qwxzvillex, Nowhere', '  ', ''].map(res),
  ['Tokyo, Japan', 'Mexico City, Mexico', 'Palo Alto, California, United States', null, null, null]);
eq('resolveLabel keeps the exact label over a bigger same-named town',
  res('Paris, Texas, United States'), 'Paris, Texas, United States');
const pa = L.placeByLabel(doc.places, 'Palo Alto, California, United States');
eq('P names the columns', [pa[L.P.NAME], pa[L.P.A1], pa[L.P.CN], pa[L.P.CC], pa[L.P.POP], doc.zones[pa[L.P.TZ]]], ['Palo Alto', 'California', 'United States', 'US', 66853, LA]);
eq('biggest in the first zone of the list, and in none', [L.placeLabel(L.biggestIn(doc.places, doc.zones, doc.zones[0])), L.biggestIn(doc.places, doc.zones, 'Mars/Olympus')],
  [L.placeLabel(doc.places.find((p) => p[L.P.TZ] === 0)), null]);
eq('a long town is clipped to 120', L.decodeState(`?t=${'x'.repeat(300)}`).towns[0].length, 120);
eq('the lengths on offer', L.LENGTHS, [30, 60, 90]);
// RFC 5545: 75 octets on the first line, then 74 after the leading space.
const foldLens = (n) => L.icsFold('x'.repeat(n)).split('\r\n ').map((x) => x.length);
eq('icsFold: exactly 75 stays one line, then 75 + 74 + rest', [foldLens(75), foldLens(76), foldLens(150)], [[75], [75, 1], [75, 74, 1]]);

// ---- public holidays (data/holidays.json, cut from Who's Off's table by build.py) ----------
const HOL = JSON.parse(readFileSync(join(here, 'data', 'holidays.json'), 'utf8'));
const town = (label) => L.toTown(L.placeByLabel(doc.places, label), doc.zones, doc.weekend, HOL);
const PA = town('Palo Alto, California, United States'), LDN = town('London, England, United Kingdom');
const TYO = town('Tokyo, Japan'), SHA = town('Shanghai, China'), BER = town('Berlin, State of Berlin, Germany');
eq('the table covers 2026 and 2027', HOL.years, [2026, 2027]);
eq('Thanksgiving is a US holiday', PA.hol.off['2026-11-26'], 'Thanksgiving Day');
eq('another state\'s holiday is left out (Reformation Day: 9 states, not Berlin)', BER.hol.off['2026-10-31'], undefined);
eq('a national one is kept (Unity Day)', BER.hol.off['2026-10-03'], 'German Unity Day');
eq('no table, no holidays', L.holidaysOf('US', null), { off: {}, work: [] });
eq('dayOff: a weekday holiday, a weekend, a weekend made a working day, a plain weekday',
  [L.dayOff({ ymd: '2026-11-26', wd: 4 }, PA.weekend, PA.hol), L.dayOff({ ymd: '2026-11-28', wd: 6 }, PA.weekend, PA.hol),
    L.dayOff({ ymd: '2026-10-10', wd: 6 }, SHA.weekend, SHA.hol), L.dayOff({ ymd: '2026-11-25', wd: 3 }, PA.weekend, PA.hol)],
  [true, true, false, false]);
eq('10 am on a holiday is not work, without the table it is',
  [L.classify({ ymd: '2026-11-26', min: 600, wd: 4 }, PA.weekend, PA.hol), L.classify({ ymd: '2026-11-26', min: 600, wd: 4 }, PA.weekend)], ['awake', 'work']);
eq('Shanghai works Saturday 10 Oct 2026', L.classify({ ymd: '2026-10-10', min: 600, wd: 6 }, SHA.weekend, SHA.hol), 'work');
{
  // Thanksgiving: Palo Alto is off, London is not, so nobody is at work together.
  const g = L.grid([PA, LDN], '2026-11-26');
  eq('Thanksgiving: Palo Alto has no working hour', g.some((r) => r.cells[0].cls === 'work'), false);
  eq('Thanksgiving: London still works', g.some((r) => r.cells[1].cls === 'work'), true);
  // New York and London share 9 am to noon in New York on a working day: not on Thanksgiving.
  const NYC = town('New York City, New York, United States');
  eq('Thanksgiving: New York/London best is awake, not work', L.best(L.grid([NYC, LDN], '2026-11-26')).kind, 'awake');
  eq('Thanksgiving: one note, Palo Alto', L.holidayNotes([PA, LDN], g, HOL.years),
    { notes: [{ k: 0, ymd: '2026-11-26', kind: 'off', name: 'Thanksgiving Day' }], unknown: [] });
  // Palo Alto and New York both keep Thanksgiving: two notes, one line naming both.
  const g3 = L.grid([PA, NYC, LDN], '2026-11-26'), cty = (k) => ['US', 'US', 'GB'][k];
  eq('Thanksgiving, two US towns: two notes', L.holidayNotes([PA, NYC, LDN], g3, HOL.years).notes.map((h) => h.k).sort(), [0, 1]);
  eq('Thanksgiving, two US towns: one line', L.mergeNotes(L.holidayNotes([PA, NYC, LDN], g3, HOL.years).notes, cty),
    [{ ks: [0, 1], ymd: '2026-11-26', kind: 'off', name: 'Thanksgiving Day' }]);
  // The day before, everyone is at work again (the holiday is one day, not the week).
  eq('the day before Thanksgiving is a working day', L.best(L.grid([NYC, LDN], '2026-11-25')).kind, 'work');
}
{
  // Palo Alto's Monday 2 Nov ends on Tokyo's Tuesday 3 Nov, Culture Day: the holiday is read on
  // Tokyo's own date, not the home town's.
  const g = L.grid([PA, TYO], '2026-11-02');
  const tokyoWork = g.filter((r) => r.cells[1].min >= 540 && r.cells[1].min < 1020);
  eq('Tokyo 9-5 on 3 Nov is on the grid', tokyoWork.length > 0 && tokyoWork.every((r) => r.cells[1].ymd === '2026-11-03'), true);
  eq('...and is not work, being Culture Day', tokyoWork.map((r) => r.cells[1].cls).filter((c) => c === 'work'), []);
  // A day later, Culture Day shows only as Tokyo's evening (5 pm on): no working hour is lost, so no note.
  eq('a holiday seen only outside working hours is not noted', L.holidayNotes([PA, TYO], L.grid([PA, TYO], '2026-11-03'), HOL.years).notes, []);
  eq('Culture Day note, on Tokyo\'s date', L.holidayNotes([PA, TYO], g, HOL.years).notes, [{ k: 1, ymd: '2026-11-03', kind: 'off', name: 'Culture Day' }]);
}
{
  const g = L.grid([SHA, LDN], '2026-10-10');
  eq('a made-up working Saturday is noted', L.holidayNotes([SHA, LDN], g, HOL.years).notes, [{ k: 0, ymd: '2026-10-10', kind: 'work', name: null }]);
  eq('...and Shanghai has working hours that Saturday', g.some((r) => r.cells[0].cls === 'work'), true);
  eq('a year the table lacks is named, not passed over', L.holidayNotes([PA, LDN], L.grid([PA, LDN], '2028-07-04'), HOL.years),
    { notes: [], unknown: [2028] });
  {
    // Merge rules, synthetic and out of order: same day and name join (towns in list order),
    // another name or day does not, and a moved working day joins only within one country.
    const n = [{ k: 3, ymd: 'd1', kind: 'off', name: 'A' }, { k: 0, ymd: 'd1', kind: 'off', name: 'B' }, { k: 1, ymd: 'd1', kind: 'off', name: 'A' },
      { k: 2, ymd: 'd2', kind: 'off', name: 'A' }, { k: 2, ymd: 'd1', kind: 'off', name: 'A' }, { k: 4, ymd: 'd1', kind: 'work', name: null }, { k: 5, ymd: 'd1', kind: 'work', name: null },
      { k: 6, ymd: 'd1', kind: 'work', name: null }];
    const cc = (k) => ({ 4: 'CN', 5: 'HU', 6: 'CN' })[k] || 'US';
    eq('merge: same day and holiday join, others stay apart', L.mergeNotes(n, cc), [
      { ks: [1, 2, 3], ymd: 'd1', kind: 'off', name: 'A' }, { ks: [0], ymd: 'd1', kind: 'off', name: 'B' }, { ks: [2], ymd: 'd2', kind: 'off', name: 'A' },
      { ks: [4, 6], ymd: 'd1', kind: 'work', name: null }, { ks: [5], ymd: 'd1', kind: 'work', name: null }]);
    eq('merge: no notes, no lines', L.mergeNotes([], cc), []);
    eq('andList', [[], ['a'], ['a', 'b'], ['a', 'b', 'c']].map(L.andList), ['', 'a', 'a and b', 'a, b and c']);
  }
  eq('a plain day has no notes', L.holidayNotes([PA, LDN], L.grid([PA, LDN], '2026-11-25'), HOL.years), { notes: [], unknown: [] });
  // London's 11 pm row is Brisbane's 9 am on the 25th, the ONLY working hour of Brisbane's
  // Christmas on the grid: 9:00 itself is working time, so the holiday is still noted.
  const BNE = town('Brisbane, Queensland, Australia'), gx = L.grid([LDN, BNE], '2026-12-24');
  eq('a holiday whose only working cell is 9:00 sharp is noted',
    [gx.filter((r) => r.cells[1].ymd === '2026-12-25' && r.cells[1].min >= 540 && r.cells[1].min < 1020).map((r) => r.cells[1].min),
     L.holidayNotes([LDN, BNE], gx, HOL.years).notes],
    [[540], [{ k: 1, ymd: '2026-12-25', kind: 'off', name: 'Christmas Day' }]]);
}

{
  // Regional holidays: a town gets its own state's or province's, named with it, on top of the
  // country's. London's Easter Monday is England's (Scotland works it), so it is regional here.
  const TOR = town('Toronto, Ontario, Canada'), MUC = town('Munich, Bavaria, Germany'), HAM = town('Hamburg, Germany');
  const DEL = town('Delhi, India');
  eq('London has Easter Monday, as England\'s', LDN.hol.off['2027-03-29'], 'Easter Monday (England)');
  eq('Toronto has Victoria Day, as Ontario\'s', TOR.hol.off['2026-05-18'], 'Victoria Day (Ontario)');
  eq('Munich has Epiphany, Hamburg does not', [MUC.hol.off['2027-01-06'], HAM.hol.off['2027-01-06']], ['Epiphany (Bavaria)', undefined]);
  eq('a regional town keeps its national holidays', [TOR.hol.off['2026-07-01'], MUC.hol.off['2026-10-03']], ['Canada Day', 'German Unity Day']);
  eq('an admin1 the table lacks gets nationwide holidays only (Delhi)', DEL.hol.off, HOL.off.IN);
  const T = { off: { XX: { '2026-01-01': 'A' } }, work: {}, a1: { XX: { North: 'n', South: 's' } },
    reg: { XX: { n: { '2026-01-01': 'B', '2026-01-02': 'C' }, s: { '2026-01-03': 'D' } } } };
  eq('a nationwide name wins its date; the region\'s other days come in', L.holidaysOf('XX', T, 'North').off, { '2026-01-01': 'A', '2026-01-02': 'C (North)' });
  eq('each admin1 gets its own subdivision', L.holidaysOf('XX', T, 'South').off, { '2026-01-01': 'A', '2026-01-03': 'D (South)' });
  eq('an unknown admin1, or none, is nationwide only', [L.holidaysOf('XX', T, 'East').off, L.holidaysOf('XX', T).off], [{ '2026-01-01': 'A' }, { '2026-01-01': 'A' }]);
  eq('the nationwide table is not written into', HOL.off.GB['2027-03-29'], undefined);
  const g = L.grid([TOR, LDN], '2026-05-18');
  eq('Victoria Day: Toronto has no working hour, London does', [g.some((r) => r.cells[0].cls === 'work'), g.some((r) => r.cells[1].cls === 'work')], [false, true]);
  eq('Victoria Day: the note names Ontario', L.holidayNotes([TOR, LDN], g, HOL.years).notes, [{ k: 0, ymd: '2026-05-18', kind: 'off', name: 'Victoria Day (Ontario)' }]);
}

// ---- the next day everyone is at work (nextWork), for a day that has none ---------------
{
  const NYC = town('New York City, New York, United States'), RUH = town('Riyadh, Riyadh Region, Saudi Arabia');
  const MTY = town('Monterrey, Nuevo León, Mexico');
  const nw = (ts, d, n) => { const r = L.nextWork(ts, d, n); return r && [r.ymd, r.b.kind, r.b.runs]; };
  // New York 9 am - noon is London 2 - 5 pm: rows 9..11 of New York's day.
  eq('next: Thanksgiving Thursday -> Friday', nw([NYC, LDN], '2026-11-26'), ['2026-11-27', 'work', [[9, 11]]]);
  eq('next: Saturday -> Monday, not Sunday', nw([NYC, LDN], '2026-11-28'), ['2026-11-30', 'work', [[9, 11]]]);
  // Riyadh rests Friday and Saturday, London Saturday and Sunday: Riyadh's Sunday is not enough.
  eq('next: Riyadh Friday -> Monday', nw([LDN, RUH], '2026-11-20')?.[0], '2026-11-23');
  // New York's 9-to-5 is Riyadh's 5 pm to 1 am: a weekend is not what keeps them apart.
  eq('next: New York and Riyadh never overlap', nw([NYC, RUH], '2026-11-20'), null);
  eq('next: Revolution Day Monday -> Tuesday', nw([MTY, LDN], '2026-11-16')?.[0], '2026-11-17');
  eq('next: the look-ahead stops where it says (1 day from Saturday)', nw([NYC, LDN], '2026-11-28', 1), null);
  eq('next: the last day of the look-ahead counts (2 days from Saturday)', nw([NYC, LDN], '2026-11-28', 2)?.[0], '2026-11-30');
  // Palo Alto's 9-to-5 ends as London's begins: no day ever has them at work together.
  eq('next: towns that never overlap get null', nw([PA, LDN, TYO], '2026-11-16'), null);
  // From a working day it is the next one after, never the day itself: Wednesday -> (Thanksgiving) -> Friday.
  eq('next: starts the day after', nw([NYC, LDN], '2026-11-25')?.[0], '2026-11-27');
  eq('next: looks two weeks ahead by default', L.AHEAD, 14);
  eq('next: the returned grid is that day\'s', L.nextWork([NYC, LDN], '2026-11-28').g[0].cells[0].ymd, '2026-11-30');
}

// ---- working hours other than 9 to 5 (the page's picker, w= in the URL) -----------------
{
  const W86 = [8 * 60, 18 * 60];
  eq('hours: 7:59 awake, 8 am work, 5:59 pm work, 6 pm not', [479, 480, 1079, 1080].map((m) => L.classify({ min: m, wd: 2 }, wk, null, W86)), ['awake', 'work', 'work', 'awake']);
  eq('hours: a weekend is off at any hours', L.classify({ min: 600, wd: 6 }, wk, null, W86), 'awake');
  eq('hours: the choices', [L.WORK_STARTS, L.WORK_ENDS].map((a) => a.map((m) => m / 60)), [[7, 8, 9, 10, 11], [15, 16, 17, 18, 19, 20, 21]]);
  eq('hours: every choice is a waking hour', [...L.WORK_STARTS, ...L.WORK_ENDS].every((m) => m >= L.AWAKE[0] && m <= L.AWAKE[1]), true);
  // Palo Alto 9 am is London 5 pm in November: no shared 9-to-5 hour. At 8 to 6, Palo Alto 8 - 10 am.
  const workRuns = (g) => { const b = L.best(g); return b.kind === 'work' ? b.runs : b.kind; };
  eq('hours: Palo Alto and London share no 9-to-5 hour', workRuns(L.grid([PA, LDN], '2026-11-18')), 'awake');
  eq('hours: at 8 to 6 they share two', workRuns(L.grid([PA, LDN], '2026-11-18', W86)), [[8, 9]]);
  eq('hours: at 7 to 9 they share 7 am - 1 pm', workRuns(L.grid([PA, LDN], '2026-11-18', [420, 1260])), [[7, 12]]);
  eq('hours: the default is 9 to 5', L.grid([PA, LDN], '2026-11-18', L.WORK).map((r) => r.cells.map((c) => c.cls)), L.grid([PA, LDN], '2026-11-18').map((r) => r.cells.map((c) => c.cls)));
  eq('hours: next day at 8 to 6, Saturday -> Monday', L.nextWork([PA, LDN], '2026-11-21', L.AHEAD, W86)?.ymd, '2026-11-23');
  eq('hours: next day at 9 to 5 never comes', L.nextWork([PA, LDN], '2026-11-21'), null);
  // A holiday that only the wider hours reach: UTC's day is 8 am - 7 am (next day) at +8, so a
  // 9-to-5 never touches the +8 town's 18 Nov, and a 7 am start does.
  const hol = [{ tz: 'UTC', weekend: wk }, { tz: 'Etc/GMT-8', weekend: wk, hol: { off: { '2026-11-18': 'X Day' }, work: [] } }];
  const hg = L.grid(hol, '2026-11-17');
  eq('hours: a holiday outside 9 to 5 is not noted', L.holidayNotes(hol, hg, null).notes, []);
  eq('hours: a holiday inside 7 to 5 is', L.holidayNotes(hol, hg, null, [420, 1020]).notes, [{ k: 1, ymd: '2026-11-18', kind: 'off', name: 'X Day' }]);
  const u = L.encodeState({ towns: ['Palo Alto, California, United States'], ymd: null, work: W86 });
  eq('hours: url carries w=8-18', u, '?t=Palo+Alto%2C+California%2C+United+States&w=8-18');
  eq('hours: url round trip', L.decodeState(u).work, W86);
  eq('hours: 9 to 5 is left out of the url', L.encodeState({ towns: ['x'], ymd: null, work: L.WORK }), '?t=x');
  // W86 moves BOTH bounds, so a mutant reading "start and end both changed" stays green on it
  eq('hours: a changed start alone still reaches the url', L.encodeState({ towns: ['x'], ymd: null, work: [L.WORK[0] - 120, L.WORK[1]] }), '?t=x&w=7-17');
  eq('hours: a changed end alone too', L.encodeState({ towns: ['x'], ymd: null, work: [L.WORK[0], L.WORK[1] + 120] }), '?t=x&w=9-19');
  eq('hours: url hours the picker does not offer are dropped', ['3-18', '8-23', '18-8', '8', 'x-y', '9-17'].map((w) => L.decodeState(`?w=${w}`).work), [null, null, null, null, null, [540, 1020]]);
}

// ---- never "try longer hours" blind: the narrowest hours that work (widerWork) ------------
{
  const MTY = town('Monterrey, Nuevo León, Mexico');
  const ww = (ts, d, w) => { const r = L.widerWork(ts, d, w); return r && [r.work.map((m) => m / 60), r.ymd, r.b.runs]; };
  // Palo Alto's 9 am is London's 5 pm: one more hour at either end gives one shared hour. 8-to-5
  // and 9-to-6 add one hour each; the tie goes to the later start.
  eq('wider: Palo Alto/London from Saturday -> 9 to 6 on Monday', ww([PA, LDN], '2026-11-21'), [[9, 18], '2026-11-23', [[9, 9]]]);
  eq('wider: the day shown counts when it is a working day', ww([PA, LDN], '2026-11-18')?.[1], '2026-11-18');
  // From 10 to 5: 9-to-6, 10-to-7 and 8-to-5 each add two hours and meet; 10-to-6 and 9-to-5 add
  // less and do not. Containing 10-to-5 rules out 11 am starts; the later start wins.
  eq('wider: contains the hours chosen, fewest added, later start', ww([PA, LDN], '2026-11-18', [600, 1020])?.[0], [10, 19]);
  eq('wider: the returned grid is its day\'s at its hours', L.widerWork([PA, LDN], '2026-11-21').g[9].cells.map((c) => c.cls), ['work', 'work']);
  // Monterrey/London/Tokyo, the live page's default trio: from 7 am to 9 pm, London and Tokyo
  // meet 7 am - 12 pm UTC and Monterrey only from 1 pm UTC. No hours offered help.
  eq('wider: Monterrey/London/Tokyo never meet at any hours offered', ww([MTY, LDN, TYO], '2026-11-22'), null);
  eq('wider: Palo Alto/London/Tokyo neither', ww([PA, LDN, TYO], '2026-11-16'), null);
  eq('wider: already the longest hours -> null', ww([PA, LDN], '2026-11-21', [420, 1260]), null);
  // The look-ahead is AHEAD days after the day shown, like nextWork's: Saturday + 2 reaches Monday.
  eq('wider: the look-ahead reaches its last day', L.widerWork([PA, LDN], '2026-11-21', L.WORK, 2)?.ymd, '2026-11-23');
  eq('wider: and stops there', L.widerWork([PA, LDN], '2026-11-21', L.WORK, 1), null);
}

// ---- waking hours other than 7 am to 11 pm (the page's picker, a= in the URL) -----------
{
  const MTY = town('Monterrey, Nuevo León, Mexico');
  const A6 = [6 * 60, 24 * 60];
  eq('awake: 5:59 asleep, 6 am awake, 11:59 pm awake', [359, 360, 1439].map((m) => L.classify({ min: m, wd: 2 }, wk, null, L.WORK, A6)), ['sleep', 'awake', 'awake']);
  eq('awake: an earlier bedtime', [1259, 1260].map((m) => L.classify({ min: m, wd: 2 }, wk, null, L.WORK, [420, 1260])), ['awake', 'sleep']);
  // A working hour before waking is asleep: the user said they are not up yet.
  eq('awake: work before waking is sleep', L.classify({ min: 450, wd: 2 }, wk, null, [420, 1020], [480, 1380]), 'sleep');
  eq('awake: the choices', [L.AWAKE_STARTS, L.AWAKE_ENDS].map((a) => a.map((m) => m / 60)), [[5, 6, 7, 8, 9], [21, 22, 23, 24]]);
  eq('awake: the default is among them', L.AWAKE_STARTS.includes(L.AWAKE[0]) && L.AWAKE_ENDS.includes(L.AWAKE[1]), true);
  // Monterrey h is London h+6 and Tokyo h+15 on 23 Nov (by hand, no clock changes near).
  // 7 to 11: Monterrey 7 am and 4 pm, one hour each -- what the live page showed.
  const awakeRuns = (aw) => { const b = L.best(L.grid([MTY, LDN, TYO], '2026-11-23', L.WORK, aw)); return [b.kind, b.runs]; };
  eq('awake: Monterrey/London/Tokyo at 7 to 11', awakeRuns(L.AWAKE), ['awake', [[7, 7], [16, 16]]]);
  eq('awake: up till midnight, two hours each', awakeRuns([420, 1440]), ['awake', [[7, 8], [16, 17]]]);
  eq('awake: 6 am to midnight, three each', awakeRuns(A6), ['awake', [[6, 8], [15, 17]]]);
  eq('awake: the default is 7 to 11', L.grid([MTY, TYO], '2026-11-23', L.WORK, L.AWAKE).map((r) => r.cells.map((c) => c.cls)), L.grid([MTY, TYO], '2026-11-23').map((r) => r.cells.map((c) => c.cls)));
  // nextWork and widerWork read the waking hours too. Palo Alto 9 am is London 5 pm: at 8 to 6
  // they meet Monday at Palo Alto 8 - 10 am, but a Palo Alto that wakes at 10 is London's 6 pm.
  eq('awake: nextWork reads them', L.nextWork([PA, LDN], '2026-11-21', L.AHEAD, [480, 1080], [600, 1380]), null);
  // widerWork from 9 to 5 then needs London until 7 pm, so 9 to 7 (not 9 to 6), at Palo Alto 10 am.
  const wr = L.widerWork([PA, LDN], '2026-11-21', L.WORK, L.AHEAD, [600, 1380]);
  eq('awake: widerWork reads them', wr && [wr.work.map((m) => m / 60), wr.ymd, wr.b.runs], [[9, 19], '2026-11-23', [[10, 10]]]);
  const u = L.encodeState({ towns: ['x'], ymd: null, awake: A6 });
  eq('awake: url carries a=6-24', u, '?t=x&a=6-24');
  eq('awake: url round trip', L.decodeState(u).awake, A6);
  eq('awake: 7 to 11 is left out of the url', L.encodeState({ towns: ['x'], ymd: null, awake: L.AWAKE }), '?t=x');
  eq('awake: a changed start alone reaches the url', L.encodeState({ towns: ['x'], ymd: null, awake: [360, L.AWAKE[1]] }), '?t=x&a=6-23');
  eq('awake: a changed end alone too', L.encodeState({ towns: ['x'], ymd: null, awake: [L.AWAKE[0], 1440] }), '?t=x&a=7-24');
  eq('awake: url hours the picker does not offer are dropped', ['4-23', '7-25', '24-7', '7', 'x-y', '9-21'].map((a) => L.decodeState(`?a=${a}`).awake), [null, null, null, null, null, [540, 1260]]);
}

// ---- a thin day: the narrowest longer waking day that does better (widerAwake) -----------
{
  const MTY = town('Monterrey, Nuevo León, Mexico'), MEX = town('Mexico City, Mexico'), MAD = town('Madrid, Spain');
  const wa = (ts, d, a) => { const r = L.widerAwake(ts, d, L.WORK, a); return r && [r.awake.map((m) => m / 60), r.b.kind, r.b.runs, r.b.asleep]; };
  const MLT = [MTY, LDN, TYO];
  // Monterrey -6, London 0, Tokyo +9 on Mon 23 Nov. At 7 to 11 all three are up at Monterrey 7 am
  // (London 1 pm, Tokyo 10 pm) and 4 pm (10 pm, 7 am), one hour each. Up to midnight adds
  // Monterrey 8 am (Tokyo 11 pm) and 5 pm (London 11 pm); up from 6 adds 6 am and 3 pm instead:
  // two hours either way, one hour added either way, and the tie goes to the later bedtime.
  eq('longer day: Monterrey/London/Tokyo -> up to midnight, 2 hours', wa(MLT, '2026-11-23'), [[7, 24], 'awake', [[7, 8], [16, 17]], 0]);
  // Monterrey 8 am: up, London 2 pm at work, Tokyo 11 pm up (asleep at 7 to 11).
  eq('longer day: the returned grid is at those hours', L.widerAwake(MLT, '2026-11-23').g[8].cells.map((c) => c.cls), ['awake', 'work', 'awake']);
  // From 6 to midnight they share three hours: more than THIN, so no nudge.
  eq('longer day: three hours is not thin', wa(MLT, '2026-11-23', [360, 1440]), null);
  eq('longer day: thin is two hours', L.THIN, 2);
  // The thin test reads the LONGEST stretch, and every case above shares its hours in ONE
  // run -- so max and min over the runs coincide and the rank's Math.max is unobservable:
  // a one-run fixture makes min/max vacuous. mutwatch 2026-12-09 pin, read 12-26: `Math.max
  // -> Math.min` on the rank line was a survivor the sweep marked DIFFERS, i.e. proven to
  // change behaviour with nothing catching it. London/Tokyo on a Wednesday shares two runs
  // of very different length -- [[7,13],[22,22]], seven hours and one -- so the longest is
  // 7 (> THIN: no nudge, null) while the shortest is 1 (<= THIN: the day would read as thin
  // and a wider day would be offered). Asserting null here is what pins "longest".
  eq('longer day: thin reads the LONGEST stretch, not the shortest', wa([LDN, TYO], '2026-11-18'), null);
  // From 6 to 11 they share two (6-7 am, 3-4 pm): thin, and midnight makes it three.
  eq('longer day: two hours is still thin', wa(MLT, '2026-11-23', [360, 1380])?.[0], [6, 24]);
  // From 8 to 10 Tokyo or London is always asleep. 7 to 10 leaves Tokyo's 10 pm asleep; 8 to 11
  // only makes a longer stretch with one still asleep, which is no gain; 7 to 11 and 8 to
  // midnight both wake everyone for an hour, two hours added each: the later bedtime.
  eq('longer day: from nobody all awake, the narrowest that wakes them', wa(MLT, '2026-11-23', [480, 1320]), [[8, 24], 'awake', [[8, 8], [17, 17]], 0]);
  // Palo Alto / Mexico City / Madrid / Tokyo: at 7 to 11 one of four is always asleep; up to
  // midnight, Palo Alto 2 pm is Mexico City 4 pm, Madrid 11 pm, Tokyo 7 am.
  eq('longer day: four towns, one asleep -> everyone at Palo Alto 2 pm', wa([PA, MEX, MAD, TYO], '2026-11-12'), [[7, 24], 'awake', [[14, 14]], 0]);
  eq('longer day: the widest hours offered -> null', wa(MLT, '2026-11-23', [300, 1440]), null);
  eq('longer day: a day with shared work -> null', L.widerAwake([PA, LDN], '2026-11-18', [480, 1080]), null);
  // New Delhi home, Monterrey 11 h 30 min behind, 7 am to 9 pm: Delhi 7 and 8 am are Monterrey
  // 7:30 and 8:30 pm, Delhi 9 am its 9:30 pm, past bedtime. To 10 pm adds that hour: 7 - 10 am.
  // 9 am to midnight also adds one hour net, but it is a later day, not a longer one.
  const DEL = town('New Delhi, Delhi, India'), NY = town('New York City, New York, United States');
  eq('longer day: contains the hours chosen, never shifts them', L.widerAwake([DEL, MTY], '2026-11-18', L.WORK, [420, 1260]) && wa([DEL, MTY], '2026-11-18', [420, 1260]), [[7, 22], 'awake', [[7, 9], [19, 21]], 0]);
  // Five towns, 9 am to 9 pm: two always asleep. Up to 11 pm, Palo Alto 9 am is New Delhi
  // 10:30 pm, so only Tokyo (2 am) sleeps: fewer asleep is better, for two hours added (waking
  // everyone takes 6 am to midnight, five).
  eq('longer day: fewer asleep counts', wa([PA, DEL, LDN, TYO, NY], '2026-11-18', [540, 1260]), [[9, 23], 'fewest', [[9, 9]], 1]);
  // Palo Alto 8 am is London 4 pm: a shared working hour at 7 to 5, even waking at 8. Waking at 7
  // would add Palo Alto's 7 am, but a day with shared work is not thin: no nudge.
  eq('longer day: a working day is never nudged, even when waking hides work', L.widerAwake([PA, LDN], '2026-11-18', [420, 1020], [480, 1320]), null);
  // Palo Alto/London on a Saturday: awake together 7 am - 3 pm, eight hours, nothing to add.
  eq('longer day: a full day together -> null', wa([PA, LDN], '2026-11-21'), null);
}

// ---- the Intl fallback, which installing the table hides -------------------------------
// This suite installs the page's own offset table (L.useRules(RULES) at the top), exactly as
// app.js does -- and inside its window every wall clock comes from the table, so wall()'s OTHER
// half, the Intl formatToParts branch, was reached by almost nothing. Six mutants of the WD
// weekday map and one of its minute arithmetic survived the whole suite while the equivalence
// sweep proved all seven change behaviour (bin/mutwatch, 2026-12-03). The fallback is not dead
// code: it is what the page shows for any date outside the built window, so it is tested here
// at a date before it. Expectations from Python zoneinfo, which test/facts.py also uses.
{
  const before2025 = (tz, d) => L.wall(tz, Date.UTC(2020, 5, 1 + d, 18, 20));
  // Seven consecutive days, so every weekday name in WD is looked up at least once: a mutant
  // of any single entry moves exactly one of these. Kathmandu is +05:45, so the minutes are
  // not zero and `hour * 60 + minute` cannot be mistaken for `hour * 60 - minute`.
  eq('before the table: Kathmandu reads Intl, every weekday',
    [0, 1, 2, 3, 4, 5, 6].map((d) => Object.values(before2025('Asia/Kathmandu', d))),
    [['2020-06-02', 5, 2], ['2020-06-03', 5, 3], ['2020-06-04', 5, 4], ['2020-06-05', 5, 5],
     ['2020-06-06', 5, 6], ['2020-06-07', 5, 0], ['2020-06-08', 5, 1]]);
  // Lord Howe is +10:30 and New York -04:00 in June: a minute term the wrong way round, or the
  // wrong sign on the offset, shows in one of the two.
  eq('before the table: Lord Howe and New York read Intl',
    [Object.values(before2025('Australia/Lord_Howe', 0)), Object.values(before2025('America/New_York', 0))],
    [['2020-06-02', 290, 2], ['2020-06-01', 860, 1]]);
  // 23:20 UTC on a Sunday is Monday in Kathmandu: the weekday comes from the LOCAL day, so a
  // WD entry that is off by one shows here even where the date does not.
  eq('before the table: the weekday is the local one', Object.values(L.wall('Asia/Kathmandu', Date.UTC(2020, 5, 7, 23, 20))), ['2020-06-08', 305, 1]);
  // And with no table at all -- the state app.js is in until data/tz.json has loaded.
  L.useRules(null);
  eq('no table at all: the same Intl answer', Object.values(L.wall('Asia/Kathmandu', Date.UTC(2026, 5, 1, 18, 20))), ['2026-06-02', 5, 2]);
  L.useRules(RULES);
}

// ---- widerWork's shortcut tests the WIDEST hours the picker offers ----------------------
// "Wider hours only add working hours, so if the widest meets nowhere, nothing narrower does"
// is a refusal shortcut, and it has to probe the actual widest: WORK_STARTS[0] to the last of
// WORK_ENDS, 7 am to 9 pm. A mutant probing 8 am, or 8 pm, refuses every trio that meets only
// at an extreme hour -- and Palo Alto / Shanghai / Dubai is such a trio (the equivalence sweep
// found it; both mutants turned this answer into null).
{
  const DXB = town('Dubai, United Arab Emirates');
  const r = L.widerWork([PA, SHA, DXB], '2026-03-08');
  eq('wider: a trio that meets only at the widest hours offered', r && [r.work, r.ymd], [[420, 1260], '2026-03-09']);
  // One hour in the whole look-ahead, and it needs BOTH ends of the picker: Palo Alto 8 pm (so
  // an 8 pm finish excludes it), Shanghai 11 am, Dubai 7 am (so an 8 am start excludes it).
  eq('wider: one shared hour, at both extremes of the picker', r && r.b.runs, [[20, 20]]);
  eq('wider: and that hour is PA 8 pm / Shanghai 11 am / Dubai 7 am',
    r && r.g[20].cells.map((c) => `${L.time(c.min)} ${c.cls}`), ['8 pm work', '11 am work', '7 am work']);
  eq('wider: at 8 am to 9 pm the trio never meets', L.nextWork([PA, SHA, DXB], '2026-03-08', L.AHEAD, [480, 1260]), null);
  eq('wider: nor at 7 am to 8 pm', L.nextWork([PA, SHA, DXB], '2026-03-08', L.AHEAD, [420, 1200]), null);
}

// ---- four the suite let through while the sweep proved they move -----------------------
// Each of these survived the suite and read `same` only because the equivalence sweep never
// ran the line; once the sweep reached them (2026-12-03) it reported DIFFERS for all four, so
// they were real gaps rather than equivalent mutants. One check each, at the exact edge.
{
  // 1. The table's window is inclusive at its start: at exactly `from` the table answers, not Intl.
  const F0 = Date.UTC(2026, 0, 1), T0 = Date.UTC(2027, 0, 1);
  L.useRules({ from: F0, to: T0, zones: { 'Etc/UTC': [[F0, 23]] } });
  eq('table: the first instant of the window is inside it', [L.offsetMin('Etc/UTC', F0), L.offsetMin('Etc/UTC', F0 - 1)], [23, 0]);
  L.useRules(RULES);

  // 2. widerAwake keeps a candidate that does not move the bedtime. From 9 am to midnight,
  // every longer day the picker offers still ends at midnight, so a filter that drops those
  // has nothing left to offer: Palo Alto / London / Auckland then lose their answer entirely.
  const AKL = town('Auckland, New Zealand');
  const w = L.widerAwake([PA, LDN, AKL], '2026-07-15', undefined, [540, 1440]);
  eq('longer day: widening only the morning still counts', w && [w.awake, w.b.kind, w.b.runs], [[480, 1440], 'awake', [[13, 15]]]);

  // 3. The answer is a fresh object of exactly three keys, not the picker's own record (which
  // carries its rank and its hours-added as well).
  eq('longer day: the answer carries nothing extra', w && Object.keys(w), ['awake', 'g', 'b']);

  // 4. gapWords at one minute: the smallest gap there is, and still 'ahead of'.
  eq('a one-minute gap is ahead, not behind', [L.gapWords(1), L.gapWords(0), L.gapWords(-1)],
    ['1 min ahead of', 'on the same time as', '1 min behind']);
}

// A bare return visit reopens the towns and hours last shown; a link with towns wins; the day is not carried.
{
  const PA = 'Palo Alto, California, United States', LDN = 'London, England, United Kingdom', TYO = 'Tokyo, Japan';
  const saved = L.remember({ towns: [PA, LDN], work: [480, 960], awake: L.AWAKE });
  eq('remember: towns and hours, never a day', saved, '?t=Palo+Alto%2C+California%2C+United+States&t=London%2C+England%2C+United+Kingdom&w=8-16');
  eq('remember: 9 to 5 and 7 to 11 are left out', L.remember({ towns: [TYO], work: L.WORK, awake: L.AWAKE }), '?t=Tokyo%2C+Japan');
  eq('start: a bare visit reopens what was saved', L.startState('', saved), { towns: [PA, LDN], ymd: null, work: [480, 960], awake: null });
  eq('start: a link with towns wins, saved hours too', L.startState(`?t=${encodeURIComponent(TYO)}`, saved), { towns: [TYO], ymd: null, work: null, awake: null });
  eq('start: a link\'s day and hours, saved towns', L.startState('?d=2026-12-25&a=6-24', saved), { towns: [PA, LDN], ymd: '2026-12-25', work: [480, 960], awake: [360, 1440] });
  eq('start: a link\'s working hours beat saved ones', L.startState('?w=10-18', saved).work, [600, 1080]);
  eq('start: a saved day is ignored', L.startState('', `${saved}&d=2026-01-01`).ymd, null);
  eq('start: nothing saved, nothing in the link', L.startState('', null), { towns: [], ymd: null, work: null, awake: null });
  eq('start: saved junk is dropped, not trusted', L.startState('', '?w=3-4&t=' + 'x'.repeat(300)), { towns: ['x'.repeat(120)], ymd: null, work: null, awake: null });
  eq('aside: a link with other towns keeps the saved ones aside', L.savedAside(`?t=${encodeURIComponent(TYO)}`, saved), { towns: [PA, LDN], href: saved });
  eq('aside: a bare visit has nothing aside', L.savedAside('?d=2026-12-25', saved), null);
  eq('aside: nothing saved, nothing aside', L.savedAside(`?t=${encodeURIComponent(TYO)}`, null), null);
  eq('aside: the saved towns themselves are no visit, whatever the case', L.savedAside(`?t=${encodeURIComponent(PA.toLowerCase())}&t=${encodeURIComponent(LDN)}&w=10-18`, saved), null);
  eq('aside: the saved towns plus one more are a visit', L.savedAside(`?t=${encodeURIComponent(PA)}&t=${encodeURIComponent(LDN)}&t=${encodeURIComponent(TYO)}`, saved)?.towns, [PA, LDN]);
  eq('aside: the saved home town alone is a visit', L.savedAside(`?t=${encodeURIComponent(PA)}`, saved)?.towns, [PA, LDN]);
  eq('aside: the saved towns, home swapped, are a visit', L.savedAside(`?t=${encodeURIComponent(LDN)}&t=${encodeURIComponent(PA)}`, saved)?.href, saved);
  eq('aside: the way back carries the saved hours, never a day', L.savedAside(`?t=${encodeURIComponent(TYO)}`, `${saved}&d=2026-01-01`)?.href, saved);
}

// ---- a weekly call (2026-12-08): home's clock is kept, the others' hours move ---------
// Every expectation by hand from the published rules: the US changes 14 Mar and 7 Nov 2027,
// the UK 28 Mar and 31 Oct 2027, Mexico and Japan not at all.
{
  const T = (label, tz) => ({ label, tz });
  const pa = [T('Palo Alto, California', 'America/Los_Angeles'), T('London', 'Europe/London'), T('Tokyo', 'Asia/Tokyo')];
  const mty = [T('Monterrey', 'America/Monterrey'), T('London', 'Europe/London'), T('Tokyo', 'Asia/Tokyo')];
  const iso = (ms) => new Date(ms).toISOString().slice(0, 16);
  eq('atWall: an ordinary minute', iso(L.atWall('Asia/Kathmandu', '2026-12-08', 9 * 60)), '2026-12-08T03:15');
  eq('atWall: a skipped minute reads with the offset before (2:30 am -> 3:30 PDT)', iso(L.atWall('America/Los_Angeles', '2027-03-14', 150)), '2027-03-14T10:30');
  eq('atWall: a minute shown twice is the first (1:30 PDT)', iso(L.atWall('America/Los_Angeles', '2027-11-07', 90)), '2027-11-07T08:30');
  eq('atWall: the minute after a fall-back hour', iso(L.atWall('America/Los_Angeles', '2027-11-07', 120)), '2027-11-07T10:00');
  eq('atWall: a day that starts at 1 am (Havana, 2026-03-08 midnight skipped)', iso(L.atWall('America/Havana', '2026-03-08', 0)), '2026-03-08T05:00');

  const at = L.atWall('America/Los_Angeles', '2026-12-08', 9 * 60);
  const starts = L.weeklyStarts(pa, at);
  eq('weekly: 26 starts, each 9 am on a Tuesday in Palo Alto', [starts.length, starts.every((ms) => { const w = L.wall('America/Los_Angeles', ms); return w.min === 540 && w.wd === 2; })], [26, true]);
  eq('weekly: the first is the call itself, the last 25 weeks on', [starts[0] === at, L.wall('America/Los_Angeles', starts[25]).ymd], [true, '2027-06-01']);
  eq('weekly: 7 days apart, but 1 h shorter across 14 Mar', [starts[13] - starts[12], starts[14] - starts[13]], [7 * L.DAY, 7 * L.DAY - L.HOUR]);
  eq('weekly: a short series', L.weeklyStarts(pa, at, 3).length, 3);
  const pm = L.weeklyMoves(pa, at);
  eq('weekly: Palo Alto / London / Tokyo moves, by hand', pm.map((m) => L.moveWords(pa, m, 60)), [
    'From Tue 16 Mar, London: 4 pm – 5 pm (5 pm until then)',
    'From Tue 16 Mar, Tokyo: 1 am – 2 am Wed (2 am Wed until then)',
    'From Tue 30 Mar, London: 5 pm – 6 pm (4 pm until then)',
  ]);
  eq('weekly: a move is the week it happens, in town order', pm.map((m) => [m.i, iso(m.ms)]), [[1, '2027-03-16T16:00'], [2, '2027-03-16T16:00'], [1, '2027-03-30T16:00']]);
  const mm = L.weeklyMoves(mty, L.atWall('America/Monterrey', '2026-12-08', 16 * 60));
  eq('weekly: from Monterrey only London moves, once', mm.map((m) => L.moveWords(mty, m, 60)), ['From Tue 30 Mar, London: 11 pm – 12 am (10 pm until then)']);
  eq('weekly: inside 26 weeks only', L.weeklyMoves(mty, L.atWall('America/Monterrey', '2026-12-08', 16 * 60), 16).length, 0);
  eq('weekly: never a move in towns without clock changes', L.weeklyMoves([mty[0], mty[2]], L.atWall('America/Monterrey', '2026-12-08', 16 * 60)), []);
  // Tokyo 8 am Mon is Sunday evening in Palo Alto: across 14 Mar, PA's Sunday 3 pm -> 4 pm.
  const ty = [mty[2], pa[0]], tm = L.weeklyMoves(ty, L.atWall('Asia/Tokyo', '2026-12-07', 8 * 60), 52);  // a year: both changes
  eq('weekly: a town on another day names it, before and after', tm.map((m) => L.moveWords(ty, m, 30)), ['From Mon 15 Mar, Palo Alto: 4 pm – 4:30 pm Sun (3 pm Sun until then)', 'From Mon 8 Nov, Palo Alto: 3 pm – 3:30 pm Sun (4 pm Sun until then)']);
  // Tokyo 4 pm Mon is 11 pm Sunday in Palo Alto in winter, 12 am MONDAY in summer: the day itself moves.
  const dm = L.weeklyMoves(ty, L.atWall('Asia/Tokyo', '2026-12-07', 16 * 60), 52);
  eq('weekly: a move across midnight is a move', dm.map((m) => L.moveWords(ty, m, 60)), ['From Mon 15 Mar, Palo Alto: 12 am – 1 am (11 pm Sun until then)', 'From Mon 8 Nov, Palo Alto: 11 pm – 12 am Sun (12 am until then)']);
  eq('everyWords', [L.everyWords(pa, at), L.everyWords(ty, L.atWall('Asia/Tokyo', '2026-12-13', 30))], ['Every Tuesday at 9 am in Palo Alto', 'Every Sunday at 12:30 am in Tokyo']);

  eq('offStamp: west, east, half and three-quarter hours, zero', [-480, 60, -210, 345, 630, 0].map(L.offStamp), ['-0800', '+0100', '-0330', '+0545', '+1030', '+0000']);
  eq('localStamp', [L.localStamp({ ymd: '2026-12-08', min: 0 }), L.localStamp({ ymd: '2027-01-31', min: 23 * 60 + 45 })], ['20261208T000000', '20270131T234500']);

  const wcal = L.ics({ title: 'Call: Palo Alto / London', ms: at, mins: 60, details: 'x', stampMs: Date.UTC(2026, 11, 8), weekly: 'America/Los_Angeles' });
  const wl = wcal.replace(/\r\n[ \t]/g, '').split('\r\n').filter(Boolean);
  const get = (k) => wl.filter((l) => l.startsWith(k)).map((l) => l.slice(l.indexOf(':') + 1));
  eq('ics weekly: start and end on home\'s clock, every Tuesday', [get('DTSTART;TZID=America/Los_Angeles'), get('DTEND;TZID=America/Los_Angeles'), get('RRULE')],
    [['20261208T090000'], ['20261208T100000'], ['FREQ=WEEKLY;BYDAY=TU']]);
  eq('ics weekly: the zone is spelled out, before the event', [wl.indexOf('BEGIN:VTIMEZONE') > 0, wl.indexOf('END:VTIMEZONE') < wl.indexOf('BEGIN:VEVENT'), get('TZID')], [true, true, ['America/Los_Angeles']]);
  // Each block: [kind, DTSTART, from, to]. A year before the call to three after.
  const blocks = [];
  wl.forEach((l, k) => { if (l === 'BEGIN:STANDARD' || l === 'BEGIN:DAYLIGHT') blocks.push([l.slice(6), ...wl.slice(k + 1, k + 4).map((x) => x.slice(x.indexOf(':') + 1))]); });
  eq('ics weekly: the 2027 changes, onset on the clock before', blocks.filter((b) => b[1].startsWith('2027')), [['DAYLIGHT', '20270314T020000', '-0800', '-0700'], ['STANDARD', '20271107T020000', '-0700', '-0800']]);
  eq('ics weekly: one block per change, Dec 2025 to Dec 2029, plus the first', [blocks.length, blocks[0], blocks.at(-1)[1]], [9, ['STANDARD', '19700101T000000', '-0800', '-0800'], '20291104T020000']);
  const zcal = L.ics({ title: 'x', ms: at, mins: 30, details: 'x', stampMs: 0, weekly: 'Asia/Kathmandu' }).split('\r\n');
  eq('ics weekly: a zone without changes is one block at its offset', zcal.slice(zcal.indexOf('BEGIN:VTIMEZONE'), zcal.indexOf('END:VTIMEZONE') + 1),
    ['BEGIN:VTIMEZONE', 'TZID:Asia/Kathmandu', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0545', 'TZOFFSETTO:+0545', 'END:STANDARD', 'END:VTIMEZONE']);
  eq('ics weekly: its own UID, the start on Kathmandu\'s clock', [/-weekly-/.test(wcal), zcal.find((l) => l.startsWith('DTSTART;'))], [true, 'DTSTART;TZID=Asia/Kathmandu:20261208T224500']);
  eq('ics once: no zone, no repeat', [/VTIMEZONE|RRULE|TZID/.test(cal), /-weekly-/.test(cal)], [false, false]);
  // Southern hemisphere: Sydney goes forward on 4 Oct 2026 and back on 4 Apr 2027.
  const scal = L.ics({ title: 'x', ms: Date.UTC(2026, 11, 8), mins: 30, details: 'x', stampMs: 0, weekly: 'Australia/Sydney' }).split('\r\n');
  const sb = scal.indexOf('DTSTART:20270404T030000');
  eq('ics weekly: Sydney back at 3 am AEDT', scal.slice(sb - 1, sb + 3), ['BEGIN:STANDARD', 'DTSTART:20270404T030000', 'TZOFFSETFROM:+1100', 'TZOFFSETTO:+1000']);

  // mutwatch 2026-12-08: three survivors the suite let through.
  // The very next week can move: a call on 9 Mar 2027 moves on the 16th, its first repeat.
  eq('weekly: the first repeat can be the move', L.weeklyMoves([pa[0], pa[1]], L.atWall('America/Los_Angeles', '2027-03-09', 540)).map((m) => L.moveWords(pa, m, 60)),
    ['From Tue 16 Mar, London: 4 pm – 5 pm (5 pm until then)', 'From Tue 30 Mar, London: 5 pm – 6 pm (4 pm until then)']);
  // Twelve moves over a year in four towns, each town's list interleaved with the others': the
  // sort, not the town loop, sets the order (two towns came out right with a broken comparator).
  const four = [pa[0], pa[1], T('Sydney', 'Australia/Sydney'), T('Santiago', 'America/Santiago')];
  eq('weekly: a year of moves in four towns, in time order', L.weeklyMoves(four, at, 52).map((m) => `${m.i} ${iso(m.ms).slice(0, 10)}`), ['1 2027-03-16', '2 2027-03-16', '3 2027-03-16', '1 2027-03-30',
    '2 2027-04-06', '3 2027-04-06', '3 2027-09-07', '2 2027-10-05', '1 2027-11-02', '1 2027-11-09', '2 2027-11-09', '3 2027-11-09']);
  // The zone's blocks stop three 366-day years after the call: LA's 4 Nov 2029 change is 1,099
  // days after a call on 1 Nov 2026, so it is one day outside.
  eq('ics weekly: the zone stops 3 x 366 days after the call', L.vtimezone('America/Los_Angeles', Date.UTC(2029, 10, 4, 9) - 1099 * L.DAY).filter((l) => l.startsWith('DTSTART')).at(-1), 'DTSTART:20290311T020000');
  eq('ics weekly: ...and holds a change one day inside', L.vtimezone('America/Los_Angeles', Date.UTC(2029, 10, 4, 9) - 1097 * L.DAY).filter((l) => l.startsWith('DTSTART')).at(-1), 'DTSTART:20291104T020000');
  // The BACKWARD edge of that same window. The two above pin `ms + 3 * 366 * DAY` from both
  // sides, but nothing pinned `ms - 366 * DAY`, and that is exactly where mutwatch's
  // `366 -> 367` survived (2026-12-09). It survived the equiv sweep for a structural reason,
  // not because it is equivalent: the sweep calls vtimezone at five fixed instants, and a
  // single instant cannot move a lookback. Measured -- 0 of 356 zones x 5 swept instants
  // differ under `367`, while an ordinary call instant does: asked on 2027-03-09, `367` adds
  // a DAYLIGHT block for New York's 2026-03-08 change, which is more than a year before the
  // call and so outside the window this function documents.
  // DTSTART[0] is always the fixed 19700101T000000 standard block, so [1] is the first change.
  const nyDst = Date.UTC(2026, 2, 8, 7);  // the 2026-03-08 spring-forward, 07:00 UTC
  eq('ics weekly: the zone starts one year before the call, and a change 365 days back is in',
     L.vtimezone('America/New_York', nyDst + 365 * L.DAY + 12 * L.HOUR).filter((l) => l.startsWith('DTSTART'))[1],
     'DTSTART:20260308T020000');
  eq('ics weekly: ...and the same change 366 days back is out',
     L.vtimezone('America/New_York', nyDst + 366 * L.DAY + 12 * L.HOUR).filter((l) => l.startsWith('DTSTART'))[1],
     'DTSTART:20261101T020000');
  // vtimezone's `c.after > c.before ? 'DAYLIGHT' : 'STANDARD'` cannot be told from `>=`,
  // because transitions() pushes an entry only after `if (o === prev) continue;` -- a tie is
  // unreachable by construction, not merely unobserved. That is the whole reason the `>` is
  // safe, so it is asserted rather than left to the comment: 0 ties in 784 entries across all
  // 356 shipped zones over 2025-2029 (measured 2026-12-09); the six below are the DST zones
  // that carry the shape, and cost 87 ms where all 356 cost minutes.
  const dstZones = ['America/New_York', 'Europe/London', 'Australia/Sydney', 'Asia/Tehran', 'America/Santiago', 'Pacific/Auckland'];
  const tr = dstZones.flatMap((tz) => L.transitions(tz, Date.UTC(2025, 0, 1), Date.UTC(2029, 0, 1)));
  eq('a clock change never leaves the offset where it was, so DAYLIGHT vs STANDARD has no tie',
     [tr.length > 30, tr.filter((e) => e.after === e.before).length], [true, 0]);
  // Tokyo 8 am Monday is Sunday in UTC: the repeat is on Monday, home's day.
  const tAt = L.atWall('Asia/Tokyo', '2026-12-07', 8 * 60);
  eq('ics/gcal weekly: the repeat is on home\'s weekday, not UTC\'s', [L.ics({ title: 'x', ms: tAt, mins: 30, details: 'x', stampMs: 0, weekly: 'Asia/Tokyo' }).split('\r\n').find((l) => l.startsWith('RRULE')),
    new URL(L.gcalUrl({ title: 'x', ms: tAt, mins: 30, details: 'x', weekly: 'Asia/Tokyo' })).searchParams.get('recur')], ['RRULE:FREQ=WEEKLY;BYDAY=MO', 'RRULE:FREQ=WEEKLY;BYDAY=MO']);
  // A call on 10 Mar 2027 (PST) looks back to 9 Mar 2026 (PDT): the first block is the offset
  // before the first change listed, so it must hand over to it seamlessly.
  const mcal = L.ics({ title: 'x', ms: L.atWall('America/Los_Angeles', '2027-03-10', 600), mins: 30, details: 'x', stampMs: 0, weekly: 'America/Los_Angeles' }).split('\r\n');
  const offs = mcal.filter((l) => /^TZOFFSET(FROM|TO):/.test(l)).map((l) => l.split(':')[1]);
  eq('ics weekly: each block starts at the offset the one before ended on', [offs.slice(0, 4), offs.every((o, k) => k % 2 === 0 || k + 1 >= offs.length || o === offs[k + 1])], [['-0700', '-0700', '-0700', '-0800'], true]);
  const wq = new URL(L.gcalUrl({ title: 'Call', ms: at, mins: 60, details: 'x', weekly: 'America/Los_Angeles' })).searchParams;
  eq('gcal weekly: home\'s clock, its zone, every Tuesday', [wq.get('dates'), wq.get('ctz'), wq.get('recur')], ['20261208T090000/20261208T100000', 'America/Los_Angeles', 'RRULE:FREQ=WEEKLY;BYDAY=TU']);
  const oq = new URL(L.gcalUrl({ title: 'Call', ms: at, mins: 60, details: 'x' })).searchParams;
  eq('gcal once: UTC, no zone, no repeat', [oq.get('dates'), oq.get('ctz'), oq.get('recur')], ['20261208T170000Z/20261208T180000Z', null, null]);
}

// ---- whose weekend took the working hours (weekendNotes, weekendLine) ---------------------
{
  const NYC = town('New York City, New York, United States'), RUH = town('Riyadh, Riyadh Region, Saudi Arabia');
  const THR = town('Tehran, Iran'), DEL = town('New Delhi, Delhi, India'), CAI = town('Cairo, Egypt');
  const ts = [LDN, NYC, RUH, TYO, THR, DEL, CAI];
  const cty = (k) => ts[k].label.split(', ').at(-1);
  const line = (towns, d) => L.weekendLine(L.weekendNotes(towns, L.grid(towns, d)), towns, (k) => towns[k].label.split(', ').at(-1));
  // London's Friday is a working day; Riyadh's is its weekend, and nobody guesses Friday.
  eq('Riyadh Friday: one note, Riyadh', L.weekendNotes([LDN, RUH], L.grid([LDN, RUH], '2026-12-18')), [{ k: 1, ymd: '2026-12-18' }]);
  eq('Riyadh Friday: the line names the weekend', line([LDN, RUH], '2026-12-18'),
    "Fri 18 Dec is the weekend in Riyadh (Saudi Arabia's weekend is Friday and Saturday).");
  // Saturday: both off; a Sat-Sun weekend is not explained.
  eq('Saturday, London and New York', line([LDN, NYC], '2026-12-12'), 'Sat 12 Dec is the weekend in London and New York City.');
  // Monterrey's Saturday starts at 3 pm Saturday in Tokyo and reaches 9 am Sunday: two dates, in date order.
  // (Palo Alto's starts at 5 pm, so only Tokyo's Sunday is noted.)
  const MTY = town('Monterrey, Nuevo León, Mexico');
  eq('Monterrey Saturday: Tokyo on two days', line([MTY, TYO], '2026-12-12'),
    'Sat 12 Dec is the weekend in Monterrey and Tokyo and Sun 13 Dec in Tokyo.');
  eq('Palo Alto Saturday: Tokyo on Sunday only', line([PA, TYO], '2026-12-12'), 'Sat 12 Dec is the weekend in Palo Alto and Sun 13 Dec in Tokyo.');
  // Towns listed in town order on each date even when a later town is noted first.
  eq('town order within a date', L.weekendLine([{ k: 2, ymd: '2026-12-12' }, { k: 0, ymd: '2026-12-12' }, { k: 1, ymd: '2026-12-12' }], ts, cty),
    'Sat 12 Dec is the weekend in London, New York City and Riyadh (Saudi Arabia\'s weekend is Friday and Saturday).');
  // Dates in date order even when noted out of order.
  eq('date order', L.weekendLine([{ k: 1, ymd: '2026-12-13' }, { k: 0, ymd: '2026-12-12' }], ts, cty), 'Sat 12 Dec is the weekend in London and Sun 13 Dec in New York City.');
  // One-day weekends and two countries sharing one weekend.
  eq('Iran and India: one-day weekends', L.weekendLine([{ k: 4, ymd: '2026-12-18' }, { k: 5, ymd: '2026-12-20' }], ts, cty),
    "Fri 18 Dec is the weekend in Tehran and Sun 20 Dec in New Delhi (Iran's weekend is Friday; India's weekend is Sunday).");
  eq('two countries, one weekend: named once', L.weekendLine([{ k: 2, ymd: '2026-12-18' }, { k: 6, ymd: '2026-12-18' }, { k: 2, ymd: '2026-12-19' }], ts, cty),
    'Fri 18 Dec is the weekend in Riyadh and Cairo and Sat 19 Dec in Riyadh (the weekend is Friday and Saturday in Saudi Arabia and Egypt).');
  eq('weekendName: a pair, one day, a wrap', [L.weekendName([5, 6]), L.weekendName([0, 0]), L.weekendName([6, 0])], ['Friday and Saturday', 'Sunday', 'Saturday and Sunday']);
  eq('no notes, no line', L.weekendLine([], ts, cty), null);
  // No country in the table rests Saturday alone, but a weekend that only STARTS on Saturday is still not Sat-Sun.
  eq('a Saturday-only weekend is named', L.weekendLine([{ k: 0, ymd: '2026-12-12' }], [{ label: 'Kathmandu, Nepal', weekend: [6, 6] }], () => 'Nepal'),
    "Sat 12 Dec is the weekend in Kathmandu (Nepal's weekend is Saturday).");
  // A holiday has its own line; a weekend day made a working day is not off.
  eq('Christmas on a Friday is a holiday, not a weekend', L.weekendNotes([NYC, LDN], L.grid([NYC, LDN], '2026-12-25')), []);
  eq('Boxing Day falls on Saturday: London\'s note is the holiday\'s, New York\'s the weekend\'s',
    L.weekendNotes([NYC, LDN], L.grid([NYC, LDN], '2026-12-26')), [{ k: 0, ymd: '2026-12-26' }]);
  eq('Shanghai\'s moved Saturday is not a weekend', L.weekendNotes([SHA], L.grid([SHA], '2026-10-10')), []);
  // Only the working hours: Tokyo's Sunday seen at 3 am to 8 am is not noted (9 to 5 only), nor with the hours moved.
  // London's Friday shows Tokyo's Saturday only from midnight to 8 am.
  eq('a weekend seen only outside working hours is not noted', L.weekendNotes([LDN, TYO], L.grid([LDN, TYO], '2026-12-11')), []);
  // Palo Alto's Friday 4 pm is Tokyo's Saturday 9 am; with work ending at 9 am that hour is out.
  eq('Palo Alto Friday: Tokyo\'s Saturday is noted', L.weekendNotes([PA, TYO], L.grid([PA, TYO], '2026-12-11')), [{ k: 1, ymd: '2026-12-12' }]);
  // Tokyo's Monday starts at 7 am Sunday in Palo Alto: with work ending at 7 am that hour is out, at 8 am it is in.
  const tp = L.grid([TYO, PA], '2026-12-14');
  eq('the edge of the working day: its end hour is not work', [L.weekendNotes([TYO, PA], tp, [0, 7 * 60]), L.weekendNotes([TYO, PA], tp, [0, 8 * 60])], [[], [{ k: 1, ymd: '2026-12-13' }]]);
  // The other end of the same guard. Every window above starts at 0, where `c.min < 0` and
  // `c.min <= 0` part only on a midnight cell that is never noted -- so `c.min < work[0]` ->
  // `<=` survived this suite, and bin/mutate called it "same" until the equiv sweep reached
  // weekendNotes at all (2026-12-16). A ONE-HOUR window holds exactly the cell at its start,
  // so dropping that cell empties the note; 539 and 541 either side keep it honest.
  const tp7 = L.grid([TYO, PA], '2026-12-07');
  eq("the start of the working day: its first hour IS work",
    [[539, 600], [540, 600], [541, 600]].map((w) => L.weekendNotes([TYO, PA], tp7, w)),
    [[{ k: 1, ymd: '2026-12-06' }], [{ k: 1, ymd: '2026-12-06' }], []]);
  eq('a weekday, no notes', L.weekendNotes([LDN, NYC], L.grid([LDN, NYC], '2026-12-14')), []);
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
