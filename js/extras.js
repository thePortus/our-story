// The little extras: milestones, passport stamps, year in review, surprise me, then & now, and a secret.
// Everything here is worked out in the browser from the (decrypted) data; nothing is fetched.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware',
  DC: 'Washington, D.C.', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas',
  KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi',
  MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina',
  SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia',
  WI: 'Wisconsin', WY: 'Wyoming' };
const NEW_ENGLAND = ['MA', 'RI', 'NH', 'ME', 'VT', 'CT'];
const INK = ['#b5442f', '#2f6f7a', '#6b4f8a', '#3f7a43', '#9a6a1c', '#2c4f8f', '#8a3a5a'];
const day = (iso) => { const d = new Date(`${iso.slice(0, 10)}T12:00`); return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`; };
const dayLong = (iso) => { const d = new Date(`${iso.slice(0, 10)}T12:00`); return `${DOW[d.getDay()]}, ${day(iso)}`; };
const ord = (n) => `${n.toLocaleString()}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
const fmt = (n) => Math.round(n).toLocaleString();
const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);
const areaOf = (place) => { if (!place) return null; const last = place.split(', ').slice(-1)[0]; return last; };
function kmBetween(a, b) {
  const R = 6371, r = Math.PI / 180;
  const x = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export function createExtras({ D, S, esc, media, imgTag, hydrate, lightbox, showTrip, music, openSky, moments = [], signer, notes }) {
  const $ = (s, r = document) => r.querySelector(s);
  const dated = D.photos.filter((p) => !p.undated).sort((a, b) => a.t - b.t);
  const still = (p) => !p.video;
  const tripList = () => [...S.trips.values()].filter((t) => !t.upcoming && t.ps?.length).sort((a, b) => a.start.localeCompare(b.start));
  const trips = tripList().filter((t) => t.kind !== 'local');

  // ---------------------------------------------------------------- milestones
  const milestones = (() => {
    const out = [];
    const ms = D.site.milestones || {};
    const want = (k) => !ms.automatic || ms.automatic.includes(k); // edits.yaml can pick which automatic ones show
    const add = (date, title, extra = {}) => out.push({ date: date.slice(0, 10), title, ...extra });
    // Count from the first photo that belongs to a day out or a trip (older collages and the like don't count).
    const start = dated.findIndex((p) => p.trip);
    const story = start > 0 ? dated.slice(start) : dated;
    if (story.length && want('first_photo')) add(story[0].local, 'Our first photo together', { photo: story[0].id });
    if (trips[0] && want('first_trip')) add(trips[0].start, `Our first trip: ${trips[0].title}`, { trip: trips[0].id, badge: 'Our first trip' });
    const away = trips.find((t) => t.region === 'away');
    if (away && away !== trips[0] && want('first_beyond_home')) add(away.start, `First trip beyond ${D.site.home_label || 'home'}: ${away.title}`, { trip: away.id, badge: `First trip beyond ${D.site.home_label || 'home'}` });
    const abroad = story.find((p) => p.place && areaOf(p.place).length > 2 && !STATES[areaOf(p.place)]);
    const abroadTrip = abroad && S.trips.get(abroad.trip);
    if (abroad && want('first_abroad')) add(abroad.local, `First time abroad together: ${abroadTrip ? abroadTrip.title : abroad.place}`, { photo: abroad.id, trip: abroad.trip, badge: 'First time abroad together' });
    const days = [...new Set(story.map((p) => p.local.slice(0, 10)))];
    for (const n of [100, 250, 500, 750, 1000]) if (days[n - 1] && want(`days_${n}`)) add(days[n - 1], `Our ${ord(n)} day in photos`, { day: days[n - 1] });
    for (const n of [1000, 5000, 10000]) if (story[n - 1] && want(`photo_${n}`)) add(story[n - 1].local, `Photo number ${n.toLocaleString()}`, { photo: story[n - 1].id });
    if (ms.anniversary) {
      const a = ms.anniversary, today = new Date().toISOString().slice(0, 10);
      for (let y = 1; y < 60; y++) {
        const d = `${+a.slice(0, 4) + y}${a.slice(4, 10)}`;
        if (d > today) break;
        add(d, `${y} ${y === 1 ? 'year' : 'years'} together`, { day: d, anniversary: true });
      }
      add(a, ms.anniversary_title || 'The day it all began', { day: a, anniversary: true });
    }
    for (const c of ms.custom || []) {
      if (c.trip && S.trips.get(c.trip)) add(c.date, c.title, { trip: c.trip, badge: c.title === S.trips.get(c.trip).title ? 'Milestone' : c.title, anniversary: !!c.heart });
      else add(c.date, c.title, { day: c.date, note: c.note, anniversary: !!c.heart, sky: c.sky });
    }
    // A trip milestone also shows on the trip itself.
    for (const m of out) if (m.trip && m.badge) { const t = S.trips.get(m.trip); if (t) (t.badges ||= []).push(m.badge); }
    return out;
  })();
  // Moments added from "Your side": no photos needed, just what someone remembers.
  function setMoments(list) {
    const own = milestones.filter((m) => !m.moment);
    milestones.splice(0, milestones.length, ...own, ...list.map((m) => ({ date: m.date, title: m.title, moment: m, anniversary: true })));
    milestones.sort((a, b) => a.date.localeCompare(b.date));
  }
  setMoments(moments);
  function openMoment(m) {
    openSheet('moment', `<div class="mo-card"><p class="eyebrow">${esc([dayLong(m.date), m.place].filter(Boolean).join(' · '))}</p><h2>${esc(m.title)}</h2>
      ${m.memory ? `<p class="mem-text">${esc(m.memory)}</p>` : ''}${signer?.(m) ? `<p class="sig">${esc(signer(m))}</p>` : ''}${notes?.on ? notes.mailBtn(`m:${m.id}`) : ''}</div>`);
    notes?.wireMail(document.querySelector('.mo-card'));
  }

  function openMilestone(m) {
    if (m.moment) return openMoment(m.moment);
    if (m.sky && openSky?.(m.sky)) return;
    if (m.trip && S.trips.get(m.trip) && !m.photo) return showTrip(S.trips.get(m.trip));
    const d = m.day || (m.photo && S.photos.get(m.photo)?.local.slice(0, 10)) || m.date;
    const ps = dated.filter((p) => p.local.slice(0, 10) === d);
    if (ps.length) lightbox(ps, Math.max(0, ps.findIndex((p) => p.id === m.photo)));
    else if (m.trip && S.trips.get(m.trip)) showTrip(S.trips.get(m.trip));
  }

  // Stars on the timeline, between the trips they fall between.
  function markTimeline(track, seq, tip) {
    const ticks = [...track.querySelectorAll('.tick')];
    for (const m of milestones) {
      const i = seq.findIndex((t) => !t.upcoming && t.start.slice(0, 10) > m.date);
      const b = document.createElement('button');
      b.className = `mstone${m.anniversary ? ' anniv' : ''}`;
      b.setAttribute('aria-label', `${m.title}, ${day(m.date)}`);
      b.innerHTML = m.anniversary ? '♥' : '★';
      b.addEventListener('click', () => openMilestone(m));
      b.addEventListener('mouseenter', () => {
        const r = b.getBoundingClientRect();
        tip.innerHTML = `${esc(m.title)}<small>${esc(day(m.date))}</small>`;
        tip.hidden = false;
        tip.style.left = `${Math.min(window.innerWidth - tip.offsetWidth / 2 - 8, Math.max(tip.offsetWidth / 2 + 8, r.left + r.width / 2))}px`;
        tip.style.top = `${r.top - 6}px`;
      });
      b.addEventListener('mouseleave', () => { tip.hidden = true; });
      if (i < 0) track.append(b); else track.insertBefore(b, ticks[i]);
    }
  }

  // ---------------------------------------------------------------- a full-screen sheet for the pages below
  const sheet = document.createElement('div');
  sheet.className = 'xsheet';
  sheet.hidden = true;
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  document.body.append(sheet);
  let onClose = null;
  function openSheet(cls, html) {
    sheet.className = `xsheet ${cls}`;
    sheet.innerHTML = `<button class="x" aria-label="Close">×</button>${html}`;
    sheet.hidden = false;
    $('.x', sheet).addEventListener('click', closeSheet);
    hydrate(sheet);
    return sheet;
  }
  function closeSheet() {
    if (sheet.hidden) return;
    sheet.hidden = true;
    sheet.innerHTML = '';
    const f = onClose; onClose = null; f?.();
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) { e.stopPropagation(); closeSheet(); } }, true);

  // ---------------------------------------------------------------- passport
  function passport() {
    const areas = new Map();
    for (const p of dated) {
      const a = areaOf(p.place);
      if (!a) continue;
      let r = areas.get(a);
      if (!r) areas.set(a, (r = { a, first: p.local, days: new Set(), ps: [] }));
      r.days.add(p.local.slice(0, 10));
      r.ps.push(p);
    }
    const list = [...areas.values()].sort((x, y) => x.first.localeCompare(y.first));
    const isState = (a) => !!STATES[a];
    const ne = NEW_ENGLAND.filter((s) => areas.has(s)).length;
    const nStates = list.filter((r) => isState(r.a)).length, nAbroad = list.length - nStates;
    const stamp = (r, k) => {
      const h = hash(r.a), ink = INK[Math.abs(h) % INK.length], rot = ((Math.abs(h) % 15) - 7);
      const name = STATES[r.a] || r.a;
      const d = new Date(`${r.first.slice(0, 10)}T12:00`);
      const shape = ['round', 'rect', 'oval'][Math.abs(h >> 3) % 3];
      return `<button class="stamp ${shape}" style="--ink:${ink};--r:${rot}deg;animation-delay:${k * 45}ms" data-a="${esc(r.a)}">
        <span class="s-top">${isState(r.a) ? 'United States' : 'Admitted'}</span>
        <b>${esc(name)}</b>
        <span class="s-date">${MONTHS[d.getMonth()].slice(0, 3).toUpperCase()} ${d.getDate()} · ${d.getFullYear()}</span>
        <span class="s-days">${r.days.size} ${r.days.size === 1 ? 'day' : 'days'}</span></button>`;
    };
    openSheet('passport', `<div class="pp-book">
      <p class="eyebrow">Our passport</p><h2>Everywhere we've been stamped</h2>
      <p class="pp-sum"><span>${NEW_ENGLAND.length === ne ? '✓ ' : ''}New England: <b>${ne} of 6</b></span><span><b>${nStates}</b> ${nStates === 1 ? 'state' : 'states'}</span>${nAbroad ? `<span><b>${nAbroad}</b> ${nAbroad === 1 ? 'country' : 'countries'} abroad</span>` : ''}</p>
      <div class="pp-page">${list.map(stamp).join('')}</div>
      <p class="pp-hint">Tap a stamp to see the photos from there.</p></div>`);
    sheet.querySelectorAll('.stamp').forEach((b) => b.addEventListener('click', () => {
      const r = areas.get(b.dataset.a);
      closeSheet();
      lightbox(r.ps, 0);
    }));
  }

  // ---------------------------------------------------------------- surprise me
  let lastSurprise = null;
  const surprise = () => draw(dated.filter(still), surprise);
  // The same, from the kisses only: all of them, or the ones the numbers are filtered to.
  const kiss = (from = D.photos) => draw(from.filter((p) => p.kiss), () => kiss(from));
  let again = surprise;
  function draw(pool, next) {
    if (!pool.length) return;
    again = next;
    let p;
    for (let k = 0; k < 6; k++) { p = pool[Math.floor(Math.random() * pool.length)]; if (p.id !== lastSurprise?.id && (p.undated || p.local.slice(0, 10) !== lastSurprise?.local.slice(0, 10))) break; }
    lastSurprise = p;
    const t = S.trips.get(p.trip);
    const yrs = Math.floor((Date.now() - p.t * 1000) / (365.25 * 864e5));
    const mos = Math.floor((Date.now() - p.t * 1000) / (30.44 * 864e5));
    const ago = p.undated ? 'Some time ago' : yrs >= 1 ? `${yrs} ${yrs === 1 ? 'year' : 'years'} ago` : mos >= 1 ? `${mos} ${mos === 1 ? 'month' : 'months'} ago` : 'just recently';
    const sameDay = p.undated ? [] : dated.filter((q) => q.local.slice(0, 10) === p.local.slice(0, 10));
    openSheet('surprise', `<figure class="sp-card" style="--r:${(Math.random() * 4 - 2).toFixed(1)}deg">
        <div class="sp-ph">${imgTag(p.id, 'd')}${p.kiss ? '<span class="kiss" role="img" aria-label="A kiss">♥</span>' : ''}</div>
        <figcaption><p class="eyebrow">${esc(ago)}</p><h2>${p.undated ? 'Date unknown' : esc(dayLong(p.local))}</h2>
        <p>${esc(p.place || 'Somewhere')}${t ? ` · ${esc(t.title)}` : ''}</p>${p.caption ? `<p class="cap">${esc(p.caption)}</p>` : ''}</figcaption>
      </figure>
      <div class="sp-acts"><button class="again">${next === surprise ? '🎲 Another one' : '♥ Another kiss'}</button>${sameDay.length > 1 ? `<button class="day">See that whole day (${sameDay.length})</button>` : ''}${t ? '<button class="trip">Go there on the map</button>' : ''}</div>
      <p class="sp-hint">${matchMedia('(pointer: coarse)').matches ? 'Shake your phone for another.' : 'Press space for another.'}</p>`);
    $('.again', sheet).addEventListener('click', next);
    $('.day', sheet)?.addEventListener('click', () => { closeSheet(); lightbox(sameDay, sameDay.indexOf(p)); });
    $('.trip', sheet)?.addEventListener('click', () => { closeSheet(); S.dash?.close(); showTrip(t); });
    sheet.onkeydown = null;
  }
  document.addEventListener('keydown', (e) => {
    if (sheet.hidden || !sheet.classList.contains('surprise')) return;
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); again(); }
  }, true);
  // Shake to surprise (iOS asks once, on the first tap of the button).
  let shakeOn = false, lastShake = 0, jolts = [];
  async function enableShake() {
    if (shakeOn || !('ondevicemotion' in window)) return;
    try { if (typeof DeviceMotionEvent?.requestPermission === 'function' && (await DeviceMotionEvent.requestPermission()) !== 'granted') return; } catch { return; }
    shakeOn = true;
    window.addEventListener('devicemotion', (e) => {
      const a = e.accelerationIncludingGravity || e.acceleration;
      if (!a) return;
      const g = Math.hypot(a.x || 0, a.y || 0, a.z || 0);
      const now = Date.now();
      if (g > 24) jolts = [...jolts.filter((t) => now - t < 900), now];
      if (jolts.length >= 3 && now - lastShake > 1500) { lastShake = now; jolts = []; (sheet.hidden || !sheet.classList.contains('surprise') ? surprise : again)(); }
    });
  }

  // ---------------------------------------------------------------- then & now
  function thenNow() {
    const cells = new Map();
    for (const p of dated) {
      if (p.lat == null || p.video || p.approx) continue;
      const k = `${Math.round(p.lat * 600)},${Math.round(p.lon * 450)}`; // ~185 m cells
      (cells.get(k) || cells.set(k, []).get(k)).push(p);
    }
    const pairs = [];
    for (const ps of cells.values()) {
      const a = ps[0], b = ps[ps.length - 1];
      if (b.t - a.t < 300 * 864e2 || a.local.slice(0, 4) === b.local.slice(0, 4)) continue;
      const lastDay = ps.filter((p) => p.local.slice(0, 10) === b.local.slice(0, 10));
      pairs.push({ a, b: lastDay[Math.floor(lastDay.length / 2)], gap: b.t - a.t, n: ps.length, place: a.place || b.place });
    }
    const best = new Map();
    for (const pr of pairs.sort((x, y) => y.gap - x.gap || y.n - x.n)) if (!best.has(pr.place)) best.set(pr.place, pr);
    const list = [...best.values()].slice(0, 18);
    if (!list.length) {
      openSheet('thennow', '<div class="tn-wrap"><p class="eyebrow">Then &amp; now</p><h2>Not yet</h2><p>Once we\'ve been back to the same spots in different years, they\'ll show up here.</p></div>');
      return;
    }
    const yr = (p) => p.local.slice(0, 4);
    openSheet('thennow', `<div class="tn-wrap"><p class="eyebrow">Then &amp; now</p><h2>Same spot, different year</h2>
      <div class="tn-list">${list.map((pr, i) => `<button class="tn" data-i="${i}">
        <div class="tn-ph"><div>${imgTag(pr.a.id)}<span>${yr(pr.a)}</span></div><div>${imgTag(pr.b.id)}<span>${yr(pr.b)}</span></div></div>
        <b>${esc(pr.place || '')}</b><small>${esc(day(pr.a.local))} → ${esc(day(pr.b.local))}</small></button>`).join('')}</div></div>`);
    sheet.querySelectorAll('.tn').forEach((b) => b.addEventListener('click', () => { const pr = list[+b.dataset.i]; closeSheet(); lightbox([pr.a, pr.b], 0); }));
  }

  // ---------------------------------------------------------------- year in review
  const years = [...new Set(dated.map((p) => p.local.slice(0, 4)))].filter((y) => dated.filter((p) => p.local.startsWith(y)).length >= 30);
  function yearPicker() {
    if (years.length === 1) return yearReview(years[0]);
    const cover = (y) => { const ts = trips.filter((t) => t.start.startsWith(y)).sort((a, b) => b.ps.length - a.ps.length); return ts[0]?.cover || dated.find((p) => p.local.startsWith(y) && still(p))?.id; };
    openSheet('years', `<div class="yr-wrap"><p class="eyebrow">Year in review</p><h2>Pick a year</h2>
      <div class="yr-list">${years.map((y) => `<button data-y="${y}">${imgTag(cover(y))}<b>${y}</b></button>`).join('')}</div></div>`);
    sheet.querySelectorAll('[data-y]').forEach((b) => b.addEventListener('click', () => yearReview(b.dataset.y)));
  }

  function yearCards(y) {
    const ps = dated.filter((p) => p.local.startsWith(y));
    const pics = ps.filter(still);
    const days = new Set(ps.map((p) => p.local.slice(0, 10)));
    const ts = trips.filter((t) => t.start.startsWith(y));
    const outs = tripList().filter((t) => t.kind === 'local' && t.start.startsWith(y));
    const pick = (list) => (list.length ? list[Math.floor(list.length * 0.37) % list.length].id : pics[0]?.id);
    let km = 0;
    for (const t of ts) { const l = t.ps.filter((p) => p.lat != null).sort((a, b) => a.t - b.t); for (let i = 1; i < l.length; i++) km += kmBetween(l[i - 1], l[i]); }
    const byPlace = new Map();
    for (const p of ps) if (p.place) { const s = byPlace.get(p.place) || new Set(); s.add(p.local.slice(0, 10)); byPlace.set(p.place, s); }
    const top = [...byPlace].sort((a, b) => b[1].size - a[1].size).slice(0, 4);
    const byDay = new Map();
    for (const p of ps) byDay.set(p.local.slice(0, 10), [...(byDay.get(p.local.slice(0, 10)) || []), p]);
    const [bigD, bigPs] = [...byDay].sort((a, b) => b[1].length - a[1].length)[0];
    const fav = [...ts].sort((a, b) => b.ps.length - a.ps.length)[0];
    const sunsets = pics.filter((p) => p.sun === 'sunset');
    const moons = new Set(ps.filter((p) => p.moon === 'full').map((p) => p.local.slice(0, 10))).size;
    const wx = [...ts, ...outs].flatMap((t) => (t.weather || []).map((w) => ({ ...w, t })));
    const cold = wx.length ? wx.reduce((a, w) => (w.hi < a.hi ? w : a)) : null;
    const hot = wx.length ? wx.reduce((a, w) => (w.hi > a.hi ? w : a)) : null;
    const ms = milestones.filter((m) => m.date.startsWith(y));
    const areas = new Set(ps.map((p) => areaOf(p.place)).filter(Boolean));
    const now = new Date().getFullYear();
    const cards = [];
    cards.push({ bg: fav?.cover || pick(pics), html: `<p class="eyebrow">Year in review</p><h1>Our ${y}</h1><p class="big">${fmt(ps.length)} photos<br>${days.size} days together in pictures</p>` });
    if (ts.length) cards.push({ bg: ts[ts.length - 1].cover, html: `<p class="eyebrow">Where we went</p><h2>${ts.length} ${ts.length === 1 ? 'trip' : 'trips'}${outs.length ? ` and ${outs.length} days out` : ''}</h2>
      <ul class="yr-trips">${ts.slice(0, ts.length > 10 ? 9 : 10).map((t) => `<li><span>${MONTHS[+t.start.slice(5, 7) - 1].slice(0, 3)}</span>${esc(t.title)}</li>`).join('')}${ts.length > 10 ? `<li><span></span>and ${ts.length - 9} more</li>` : ''}</ul>` });
    if (km > 30) cards.push({ bg: pick(pics.filter((p) => p.region === 'away')), html: `<p class="eyebrow">How far</p><h2>${fmt(km * 0.621371)} miles</h2><p class="big">across ${areas.size} ${areas.size === 1 ? 'state' : 'states and countries'}</p>` });
    if (top.length) cards.push({ bg: pick(ps.filter((p) => p.place === top[0][0] && still(p))), html: `<p class="eyebrow">Our places</p><h2>${esc(top[0][0])}</h2><p class="big">${top[0][1].size} days</p>
      ${top.length > 1 ? `<ul class="yr-trips">${top.slice(1).map(([pl, s]) => `<li><span>${s.size}d</span>${esc(pl)}</li>`).join('')}</ul>` : ''}` });
    cards.push({ bg: pick(bigPs.filter(still)), html: `<p class="eyebrow">Our biggest day</p><h2>${esc(dayLong(bigD))}</h2><p class="big">${bigPs.length} photos${bigPs[0].place ? `<br>${esc(bigPs[0].place)}` : ''}</p>` });
    if (fav) cards.push({ bg: fav.cover, html: `<p class="eyebrow">The one we couldn't stop photographing</p><h2>${esc(fav.title)}</h2><p class="big">${fav.ps.length} photos · ${esc(fav.dates)}</p>` });
    if (sunsets.length || moons || cold) {
      const bits = [];
      if (sunsets.length) bits.push(`${sunsets.length} photos of the sunset`);
      if (moons) bits.push(`${moons} ${moons === 1 ? 'night' : 'nights'} out under a full moon`);
      if (cold && cold.hi < 40) bits.push(`out in ${cold.hi}° (${esc(cold.t.title)})`);
      if (hot && hot.hi > 80) bits.push(`and in ${hot.hi}° (${esc(hot.t.title)})`);
      cards.push({ bg: sunsets.length ? pick(sunsets) : pick(pics), html: `<p class="eyebrow">Under the sky</p><ul class="yr-sky">${bits.map((b) => `<li>${b}</li>`).join('')}</ul>` });
    }
    if (ms.length) cards.push({ bg: pick(pics.filter((p) => ms.some((m) => m.photo === p.id || m.day === p.local.slice(0, 10)))), html: `<p class="eyebrow">Milestones</p>
      <ul class="yr-trips">${ms.map((m) => `<li><span>${m.anniversary ? '♥' : '★'}</span>${esc(m.title)}</li>`).join('')}</ul>` });
    cards.push({ bg: pick(pics.slice(-Math.max(1, Math.floor(pics.length / 5)))), html: +y < now ? `<h2 class="end">Here's to ${+y + 1}</h2>` : `<h2 class="end">And we're not done yet</h2><p class="big">♥</p>` });
    return cards.filter((c) => c.bg);
  }

  function yearReview(y) {
    const cards = yearCards(y);
    let i = 0, timer = null, paused = false;
    const PER = 6500;
    openSheet('review', `<div class="rv-bars">${cards.map(() => '<i><b></b></i>').join('')}</div>
      <div class="rv-stage"></div><button class="rv-prev" aria-label="Back"></button><button class="rv-next" aria-label="Next"></button>`);
    const stage = $('.rv-stage', sheet);
    const song = D.site.music?.review ?? (Array.isArray(D.site.music?.story) ? D.site.music.story[0] : D.site.music?.story);
    music?.on(song);
    onClose = () => { clearTimeout(timer); music?.off(song); };
    const show = (k) => {
      if (k < 0) k = 0;
      if (k >= cards.length) { closeSheet(); return; }
      i = k;
      clearTimeout(timer);
      sheet.querySelectorAll('.rv-bars i').forEach((b, j) => { b.className = j < i ? 'done' : j === i ? 'on' : ''; });
      const c = cards[i];
      const el = document.createElement('div');
      el.className = 'rv-card';
      el.innerHTML = `<div class="rv-bg"><img alt=""></div><div class="rv-text">${c.html}</div>`;
      media(c.bg, 'd').then((u) => { const im = $('img', el); im.onload = () => el.classList.add('in'); im.src = u; }).catch(() => el.classList.add('in'));
      stage.append(el);
      setTimeout(() => el.classList.add('in'), 900);
      [...stage.children].slice(0, -1).forEach((old) => { old.classList.add('out'); setTimeout(() => old.remove(), 1200); });
      if (!paused) timer = setTimeout(() => show(i + 1), PER);
    };
    $('.rv-next', sheet).addEventListener('click', () => show(i + 1));
    $('.rv-prev', sheet).addEventListener('click', () => show(i - 1));
    sheet.onkeydown = null;
    const keys = (e) => {
      if (sheet.hidden || !sheet.classList.contains('review')) return document.removeEventListener('keydown', keys, true);
      if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); show(i + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); show(i - 1); }
    };
    document.addEventListener('keydown', keys, true);
    show(0);
  }

  // ---------------------------------------------------------------- the secret (tap the title five times)
  function setupSecret(target) {
    const sec = D.secret;
    if (!sec || !target) return;
    let taps = [];
    target.style.cursor = 'default';
    target.addEventListener('click', () => {
      const now = Date.now();
      taps = [...taps.filter((t) => now - t < 2500), now];
      if (taps.length >= 5) { taps = []; openSecret(); }
    });
    function openSecret() {
      const paras = sec.message.split(/\n\s*\n/).map((p) => `<p>${esc(p.trim()).replace(/\n/g, '<br>')}</p>`).join('');
      openSheet('secret', `<div class="env"><div class="env-flap"></div><div class="env-body"></div>
        <div class="env-letter">${sec.title ? `<h2>${esc(sec.title)}</h2>` : ''}<div class="msg">${paras}</div>${sec.signature ? `<p class="sig">${esc(sec.signature)}</p>` : ''}</div></div>`);
      requestAnimationFrame(() => setTimeout(() => sheet.querySelector('.env').classList.add('open'), 300));
    }
  }

  return { get isOpen() { return !sheet.hidden; }, milestones, openMilestone, setMoments, markTimeline, passport, surprise, kiss, enableShake, thenNow, yearPicker, yearReview, years, setupSecret, openSheet, close: closeSheet };
}
