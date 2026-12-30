// Search, at the top of "Our trips": titles, words, places, dates and special moments. It all happens on this device.
//
// Every word typed has to match the start of a word somewhere in an entry. Titles count for more than places, places more
// than dates and notes. If nothing matches, close spellings are tried.
import { STATES } from './extras.js?v=c45cda6e21';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const GROUPS = { person: 'People', place: 'Places', trip: 'Trips', day: 'Days out', moment: 'Special moments', memory: 'Memories on photos', seen: 'Other photos' };
const FIRST = 8; // of each kind, before "Show all"
const SMALL = new Set(['a', 'an', 'and', 'at', 'from', 'in', 'of', 'on', 'the', 'to', 'with']); // left out of a longer search
const words = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f'\u2018\u2019]/g, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
const areaOf = (place) => place.split(', ').pop();
const areaName = (a) => STATES[a] || a;

// "June 20, 2026" can be typed as june, jun 20, 6/20, 6/20/26, 2026-06-20, saturday...
function dateWords(from, to = from) {
  const out = new Set(), d = new Date(`${from.slice(0, 10)}T12:00`), end = new Date(`${to.slice(0, 10)}T12:00`);
  for (let n = 0; d <= end && n < 62; n++, d.setDate(d.getDate() + 1)) {
    const y = d.getFullYear(), m = d.getMonth(), k = d.getDate();
    for (const w of [MONTHS[m], DAYS[d.getDay()], y, k, `d${m + 1}/${k}`, `d${m + 1}/${k}/${y}`, `d${y}/${m + 1}/${k}`]) out.add(String(w));
  }
  return [...out];
}
// Splits what was typed, keeping dates like 6/20/26 in one piece.
function tokens(q) {
  const out = [];
  const rest = q.replace(/\b(\d{1,4})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/g, (all, a, b, c) => {
    if (a.length === 4) out.push(c ? `d${+a}/${+b}/${+c}` : `d${+a}/${+b}/`);
    else out.push(c?.length === 3 ? `d${+a}/${+b}/${c}` : c ? `d${+a}/${+b}/${c.length === 2 ? `20${c}` : c}` : `d${+a}/${+b}`);
    return ' ';
  });
  return [...out, ...words(rest).map((w) => w.replace(/^(\d+)(st|nd|rd|th)$/, '$1'))];
}
// How well a typed word fits a word in an entry: 2 the same, 1 the start of it. Numbers have to be whole ("20" isn't 2026).
function fits(tok, word) {
  if (word === tok) return 2;
  if (!word.startsWith(tok)) return 0;
  if (tok[0] === 'd' && tok.includes('/')) return tok.endsWith('/') || tok.split('/').length === 3 ? 1 : 0;
  return /^\d+$/.test(tok) && tok.length !== 3 ? 0 : 1;
}
function near(a, b) { // the same but for a letter or two?
  const most = a.length >= 7 ? 2 : 1;
  if (Math.abs(a.length - b.length) > most) return false;
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length] <= most;
}

const single = (w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w); // boats, boat

export function createSearch({ D, S, box, body, esc, imgTag, hydrate, plural, longDate, longWhen, go }) {
  const input = box.querySelector('input'), clearBtn = box.querySelector('button');
  const out = document.createElement('div');
  out.className = 'drawer-body found';
  out.hidden = true;
  out.setAttribute('aria-live', 'polite');
  body.after(out);

  // ---------------------------------------------------------------- what can be found
  let entries = [], hits = [];
  const entry = (kind, title, small, cover, open, fields, weight = 0) => ({ kind, title, small, cover, open, weight,
    fields: fields.map(([score, ...text]) => [score, [...new Set(text.flat(3).filter(Boolean).flatMap((x) => (/^d\d+\//.test(x) ? [x] : words(x))))]]) });
  function build() {
    entries = [];
    const spots = (list) => list.map((p) => [p, areaName(areaOf(p))]);
    for (const t of D.trips) {
      if (!t.ps?.length || !t.located?.length) continue;
      const local = t.kind === 'local', named = !local || t.title !== t.auto_title, when = local ? longWhen(t) : t.dates; // a day without a name goes by its date
      entries.push(entry(local ? 'day' : 'trip', named ? t.title : when, [named ? when : t.places[0], plural(t.ps.length, 'photo')].filter(Boolean).join(' · '), t.cover, () => go.trip(t), [
        [named ? 10 : 5, t.title], [7, t.subtitle, t.badges, (t.holidays || []).map((h) => h.name)], [5, spots(t.places)], [3, dateWords(t.start, t.end)], [2, t.memory, t.mine, t.note]], t.start));
      entries[entries.length - 1].trip = t;
      days.set(t.id, entries[entries.length - 1].fields.flatMap(([, ws]) => ws));
    }
    for (const u of D.upcoming || []) entries.push(entry('trip', u.title, u.when || 'Someday', null, () => go.upcoming(u), [[10, u.title], [2, u.note, u.when]]));

    const byPlace = new Map(), byArea = new Map();
    const add = (m, k, p) => { if (!m.has(k)) m.set(k, []); m.get(k).push(p); };
    for (const p of D.photos) if (p.lat != null && p.place) { add(byPlace, p.place, p); if (p.place.includes(', ')) add(byArea, areaName(areaOf(p.place)), p); }
    const cover = (ps) => (ps.find((p) => S.covers.has(p.id)) || ps[0]).id;
    for (const [name, ps] of byArea) entries.push(entry('place', name, `${plural(new Set(ps.map((p) => p.place)).size, 'place')} · ${plural(ps.length, 'photo')}`, cover(ps), () => go.place(name, ps), [[11, name, areaOf(ps[0].place)]], ps.length));
    for (const [name, ps] of byPlace) {
      const n = new Set(ps.map((p) => p.trip).filter(Boolean)).size;
      entries.push(entry('place', name, [n && plural(n, 'visit'), plural(ps.length, 'photo')].filter(Boolean).join(' · '), cover(ps), () => go.place(name, ps), [[11, name.split(', ')[0]], [4, areaOf(name), areaName(areaOf(name))]], ps.length));
    }

    // People: their photos on the map. Every trip and day they're in is listed below that (findSeen).
    for (const w of D.site.people || []) {
      const ps = D.photos.filter((p) => p.who?.includes(w.name)), on = ps.filter((p) => p.lat != null);
      if (on.length) entries.push(entry('person', w.name, [plural(ps.length, 'photo'), ...['trip', 'day'].map((k) => { const n = new Set(ps.map(tripOf).filter((t) => t && (t.kind === 'local') === (k === 'day'))).size; return n && plural(n, k); })].filter(Boolean).join(' · '), (on.findLast((p) => p.who.length === 1) || on[on.length - 1]).id, () => go.place(w.name, on), [[14, w.name, w.also]], ps.length));
    }

    const seen = new Set();
    const moment = (title, date, when, place, memory, id, open) => {
      if (seen.has(title)) return;
      seen.add(title);
      entries.push(entry('moment', title, when, id, open, [[10, title], [5, place && [place, areaName(areaOf(place))]], [3, date && dateWords(date)], [2, memory]], date));
    };
    for (const pl of D.places || []) { const sky = (D.skies || []).find((s) => s.id === pl.sky); moment(pl.title, sky?.date, pl.when || '', sky?.place, [pl.note, pl.memory, pl.mine], pl.cover, () => go.ourPlace(pl)); }
    // The ones that are simply a trip's own milestone are already found as that trip.
    for (const m of S.x.milestones) if (m.photo || !m.trip) moment(m.title, m.date, longDate(`${m.date}T12:00`), m.moment?.place || (D.skies || []).find((s) => s.id === m.sky)?.place, [m.note, m.moment?.memory], m.photo, () => S.x.openMilestone(m));
    for (const s of D.skies || []) if (!S.x.milestones.some((m) => m.sky === s.id)) moment(s.title, s.date, longDate(`${s.date}T12:00`), s.place, [s.memory, s.mine], null, () => go.sky(s));
    for (const p of D.photos) for (const m of [p.memory, p.mine]) if (m) entries.push(entry('memory', m, p.undated ? '' : longDate(p.local), p.id, () => go.photo(p), [[6, m], [2, p.place && spots([p.place])]], p.local));
  }

  function find(q, guess = true) {
    let toks = tokens(q);
    const main = toks.filter((t) => !SMALL.has(t));
    if (main.length) toks = main;
    if (!toks.length) return { list: [] };
    const run = (fit) => entries.map((e) => {
      let score = 0;
      for (const tok of toks) {
        let best = 0;
        for (const [value, ws] of e.fields) for (const w of ws) { const f = fit(tok, w); if (f) best = Math.max(best, value + (f === 2 ? 2 : 0)); }
        if (!best) return null;
        score += best;
      }
      return { e, score };
    }).filter(Boolean);
    let list = run(fits), close = false;
    if (!list.length && guess) { list = run((t, w) => fits(t, w) || (t.length > 3 && /^\p{L}+$/u.test(t) && (near(t, w) || (t.length > 5 && near(t, w.slice(0, t.length)))) ? 1 : 0)); close = list.length > 0; }
    list.sort((a, b) => b.score - a.score || (a.e.weight < b.e.weight ? 1 : -1)); // then the newest, or the most photographed
    return { list, close };
  }

  // Who and what is in the photos (ourmap/people.py and seen.py), as the trips and days they're from. Every word has to fit a photo or the day
  // it's part of ("lobster portland"), and at least one the photo. No near misses here: a guess about a guess is no help.
  const looks = new Map(), days = new Map();
  const tripOf = (p) => { const t = S.trips.get(p.trip); return t?.located?.length ? t : null; };
  function findSeen(q) {
    const toks = tokens(q).filter((t) => !SMALL.has(t)), by = new Map();
    // A name means that person, not the same word on a sign or the start of another one.
    const named = new Map(toks.map((t) => [t, (D.site.people || []).find((x) => words([x.name, ...(x.also || [])].join(' ')).includes(t))?.name]));
    const sees = (tok, w) => single(w) === single(tok) || (tok.length > 3 && w.startsWith(tok));
    const at = (p, tok) => (named.get(tok) ? (p.who?.includes(named.get(tok)) ? 0 : -1) : looks.get(p.id).findIndex((w) => sees(tok, w)));
    if (!toks.length || !toks.some((t) => t.length > 2)) return [];
    for (const p of D.photos) {
      if (!p.seen && !p.who && !p.kiss) continue;
      if (!looks.has(p.id)) looks.set(p.id, words([p.kiss && 'kiss kisses kissing', p.seen, ...(p.who || []).flatMap((n) => [n, ...(D.site.people?.find((w) => w.name === n)?.also || [])])].filter(Boolean).join(' ')));
      const left = toks.filter((t) => at(p, t) < 0);
      if (left.length === toks.length || (left.length && !left.every((t) => !named.get(t) && days.get(p.trip)?.some((w) => fits(t, w))))) continue;
      const k = tripOf(p) || (p.undated ? 'undated' : p.local.slice(0, 10));
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(p);
    }
    // Only names? Then newest first, like an album of them. Otherwise the days with the most of it.
    const people = toks.every((t) => named.get(t));
    const whom = [...new Set(named.values())].join(' & '), told = (n) => (people ? `${plural(n, 'photo')} with ${whom}` : plural(n, 'matching photo'));
    return [...by.values()].sort((a, b) => (people ? 0 : b.length - a.length) || b[0].t - a[0].t).map((ps) => {
      // Things come before written words in p.seen, so a picture of the thing beats a sign about it.
      const rank = (p) => Math.max(...toks.map((t) => at(p, t))), best = ps.reduce((a, b) => (rank(b) < rank(a) ? b : a));
      const t = tripOf(ps[0]);
      if (!t) return { kind: 'seen', title: ps[0].undated ? 'No date' : longDate(ps[0].local), small: told(ps.length), cover: best.id, open: () => go.photos(ps, best) };
      const local = t.kind === 'local', named = !local || t.title !== t.auto_title, when = local ? longWhen(t) : t.dates;
      return { kind: local ? 'day' : 'trip', trip: t, title: named ? t.title : when, small: [named && when, told(ps.length)].filter(Boolean).join(' · '), cover: best.id,
        open: () => go.trip(t, { ps, label: people ? `With ${whom}` : `Matching “${q.trim()}”` }) };
    });
  }

  // Everything found, by kind. A trip or day counts if its words match or if a photo in it does; the ones named for it come first.
  function results(q) {
    const seen = findSeen(q), { list, close } = find(q, !seen.length), kinds = new Map();
    const put = (e) => { if (!kinds.has(e.kind)) kinds.set(e.kind, []); kinds.get(e.kind).push(e); };
    const byTrip = new Map(seen.filter((e) => e.trip).map((e) => [e.trip, e])), done = new Set();
    for (const { e } of list) { const s = e.trip && byTrip.get(e.trip); if (s) done.add(s); put(s || e); }
    for (const k of ['trip', 'day', 'seen']) for (const e of seen) if (e.kind === k && !done.has(e)) put(e);
    const order = kinds.has('person') ? ['person', 'trip', 'day'] : [];
    const keys = [...order.filter((k) => kinds.has(k)), ...[...kinds.keys()].filter((k) => !order.includes(k))];
    return { close, seen: seen.length > 0, kinds: keys.map((k) => [k, kinds.get(k)]) };
  }

  // ---------------------------------------------------------------- the list
  const all = new Set();
  function draw() {
    const q = input.value.trim();
    clearBtn.hidden = !input.value;
    body.hidden = !!q; out.hidden = !q;
    go.heading(!!q);
    if (!q) { out.innerHTML = ''; return; }
    const { kinds, close, seen } = results(q);
    hits = [];
    const row = (e) => `<button class="trip-item" data-hit="${hits.push(e) - 1}">${e.cover ? `<span class="th">${imgTag(e.cover)}</span>` : `<span class="th heart">${e.kind === 'trip' ? '★' : '♥'}</span>`}
      <span><b>${esc(e.title.length > 140 ? `${e.title.slice(0, 140)}…` : e.title)}</b><small>${esc(e.small)}</small></span></button>`;
    out.innerHTML = kinds.length
      ? (close ? '<p class="found-none">No exact match. These are close:</p>' : '') + kinds.map(([k, es]) => {
        const n = all.has(k) || (seen && (k === 'trip' || k === 'day')) || es.length <= FIRST + 1 ? es.length : FIRST;
        return `<h3>${GROUPS[k]} <small>${es.length}</small></h3>${es.slice(0, n).map(row).join('')}${n < es.length ? `<button class="found-more" data-all="${k}">Show all ${es.length}</button>` : ''}`;
      }).join('') + (seen ? '<p class="found-how">A computer picked out who and what is in the photos, so a few may be wrong.</p>' : '')
      : `<p class="found-none">Nothing for “${esc(q)}”. Try a place, a word from a title, or a date like June 2026.</p>`;
    hydrate(out);
  }
  function clear() { input.value = ''; all.clear(); draw(); }

  input.addEventListener('focus', build); // fresh each time: her own words and corrections may have changed
  input.addEventListener('input', () => { if (!entries.length) build(); all.clear(); draw(); out.scrollTop = 0; });
  clearBtn.addEventListener('click', () => { clear(); input.focus(); });
  out.addEventListener('click', (e) => {
    const more = e.target.closest('[data-all]'), hit = e.target.closest('[data-hit]');
    if (more) { all.add(more.dataset.all); draw(); }
    if (hit) { input.blur(); hits[hit.dataset.hit].open(); }
  });
  const step = (from, by) => { const L = [...out.querySelectorAll('.trip-item')], i = L.indexOf(from) + by; if (i < 0) input.focus(); else L[i]?.focus(); };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); out.querySelector('.trip-item')?.click(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); step(null, 1); }
    else if (e.key === 'Escape') { e.preventDefault(); if (input.value) clear(); else { input.blur(); go.close(); } }
  });
  out.addEventListener('keydown', (e) => {
    const b = e.target.closest('.trip-item');
    if (b && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); e.stopPropagation(); step(b, e.key === 'ArrowDown' ? 1 : -1); }
  });
  return { focus: () => { input.focus(); input.select(); }, clear, find: (q) => { build(); return results(q).kinds.flatMap(([k, es]) => es.map((e) => `${k}: ${e.title} · ${e.small}`)); } };
}
