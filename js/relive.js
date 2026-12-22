// "Relive the day": follow a trip or a day out photo by photo, in the order we took them. The map moves
// from stop to stop drawing our path, and each stop's photos appear one at a time with the time of day.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const PACES = {
  quick: { label: 'Quick', per: 1500, maxPerStop: 1, maxStops: 30 },
  normal: { label: 'Normal', per: 2600, maxPerStop: 3, maxStops: 45 },
  all: { label: 'Every photo', per: 2400, maxPerStop: Infinity, maxStops: Infinity },
};
const clock = (local) => { const h = +local.slice(11, 13), m = local.slice(14, 16); return `${h % 12 || 12}:${m} ${h < 12 ? 'am' : 'pm'}`; };
const dayName = (local) => { const d = new Date(`${local.slice(0, 10)}T12:00`); return `${DOW[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`; };

function kmBetween(a, b) {
  const R = 6371, r = Math.PI / 180;
  const x = Math.sin(((b[1] - a[1]) * r) / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(((b[0] - a[0]) * r) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

// Group photos into stops: consecutive photos close together (and not hours apart) are one stop.
function groupStops(ps, radiusKm) {
  const stops = [];
  let cur = null;
  for (const p of ps) {
    const at = p.lat != null ? [p.lon, p.lat] : null;
    const near = cur && (!at || kmBetween(cur.at, at) <= radiusKm) && p.t - cur.last < 3 * 3600 && p.local.slice(0, 10) === cur.day;
    if (near) { cur.ps.push(p); cur.last = p.t; if (at && !cur.place) cur.place = p.place; continue; }
    if (!at && !cur) continue; // nothing to anchor it to yet
    cur = { at: at || cur.at, ps: [p], last: p.t, day: p.local.slice(0, 10), place: p.place || cur?.place || '' };
    stops.push(cur);
  }
  return stops;
}

export function stopsFor(t, pace = 'normal') {
  const ps = (t.ps || []).filter((p) => !p.undated).sort((a, b) => a.t - b.t);
  const max = PACES[pace].maxStops;
  for (const r of [0.12, 0.4, 1.5, 5, 20, 80]) {
    const s = groupStops(ps, r);
    if (s.length <= max || r === 80) return s;
  }
  return [];
}

export function createRelive({ map, esc, media, fc, line, greatCircle, isMobile, reduceMotion, music, onClose }) {
  const $ = (s, r = document) => r.querySelector(s);
  const hud = document.createElement('div');
  hud.className = 'relive';
  hud.hidden = true;
  hud.innerHTML = `
    <div class="rl-top"><div class="rl-title"><b></b><span class="rl-when"></span></div>
      <div class="rl-bar"><i></i></div></div>
    <div class="rl-card" aria-live="polite"></div>
    <div class="rl-day" hidden></div>
    <div class="rl-ctl">
      <button data-a="prev" title="Back a stop (←)"><svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg></button>
      <button data-a="pause" class="rl-pp" title="Pause (space)"><svg class="i-pause" viewBox="0 0 24 24"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg><svg class="i-play" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></button>
      <button data-a="next" title="Next stop (→)"><svg viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM4 5v14l11-7z"/></svg></button>
      <button data-a="pace" class="rl-pace" title="How many photos to show"></button>
      <button data-a="close" class="rl-x" title="Close (Esc)">×</button>
    </div>`;
  document.body.append(hud);

  const R = { t: null, stops: [], i: 0, k: 0, tok: 0, paused: false, pace: localStorage.getItem('ourmap:relive-pace') || 'normal', timer: null, song: null };
  if (!PACES[R.pace]) R.pace = 'normal';

  function ensureLayers() {
    if (map.getSource('relive')) return;
    map.addSource('relive', { type: 'geojson', data: fc([]) });
    map.addLayer({ id: 'relive-case', type: 'line', source: 'relive', filter: ['==', ['geometry-type'], 'LineString'],
      layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fffaf0', 'line-width': 7, 'line-opacity': 0.85 } });
    map.addLayer({ id: 'relive-line', type: 'line', source: 'relive', filter: ['==', ['geometry-type'], 'LineString'],
      layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#c4553f', 'line-width': 3.4 } });
    map.addLayer({ id: 'relive-stops', type: 'circle', source: 'relive', filter: ['all', ['==', ['geometry-type'], 'Point'], ['!', ['get', 'head']]],
      paint: { 'circle-radius': 5, 'circle-color': '#c4553f', 'circle-stroke-color': '#fffaf0', 'circle-stroke-width': 2 } });
    map.addLayer({ id: 'relive-head', type: 'circle', source: 'relive', filter: ['all', ['==', ['geometry-type'], 'Point'], ['get', 'head']],
      paint: { 'circle-radius': 9, 'circle-color': '#c4553f', 'circle-stroke-color': '#fffaf0', 'circle-stroke-width': 3 } });
  }

  // The path so far: every stop up to i, plus a partial leg toward stop i+1 (fraction f).
  function legPts(a, b) { return kmBetween(a, b) > 100 ? greatCircle(a, b, 40) : [a, b]; }
  function draw(i, f = 1) {
    const pts = [], dots = [];
    for (let j = 0; j <= i && j < R.stops.length; j++) {
      const s = R.stops[j];
      if (j) pts.push(...legPts(R.stops[j - 1].at, s.at).slice(1)); else pts.push(s.at);
      dots.push(s.at);
    }
    let head = R.stops[Math.min(i, R.stops.length - 1)].at;
    if (f < 1 && R.stops[i + 1]) {
      const leg = legPts(R.stops[i].at, R.stops[i + 1].at);
      const n = (leg.length - 1) * f, k = Math.floor(n), r = n - k;
      const a = leg[k], b = leg[Math.min(k + 1, leg.length - 1)];
      head = [a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r];
      pts.push(...leg.slice(1, k + 1), head);
    }
    const feats = [];
    if (pts.length > 1) feats.push(line(pts));
    for (const d of dots) feats.push({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: d } });
    feats.push({ type: 'Feature', properties: { head: true }, geometry: { type: 'Point', coordinates: head } });
    map.getSource('relive')?.setData(fc(feats));
  }

  const padding = () => (isMobile()
    ? { top: 90, bottom: Math.round(innerHeight * 0.5), left: 30, right: 30 }
    : { top: 90, bottom: 110, left: Math.min(460, innerWidth * 0.42), right: 60 });

  const sleep = (ms, tok) => new Promise((res) => {
    const end = performance.now() + ms;
    const tick = () => {
      if (tok !== R.tok) return res(false);
      if (R.paused) { R.timer = setTimeout(tick, 120); return; }
      const left = end - performance.now();
      if (left <= 0) return res(true);
      R.timer = setTimeout(tick, Math.min(120, left));
    };
    tick();
  });

  // Run `step(f)` for f = 0..1 over ms (eased), unless cancelled. Pausing holds the animation where it is.
  function animate(ms, tok, step = () => {}) {
    return new Promise((res) => {
      let t = 0, last = performance.now();
      const frame = (now) => {
        if (tok !== R.tok) return res(false);
        if (!R.paused) t += now - last;
        last = now;
        const f = ms ? Math.min(1, t / ms) : 1;
        step(f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2);
        if (f < 1) requestAnimationFrame(frame); else res(true);
      };
      requestAnimationFrame(frame);
    });
  }
  const CLOSE = 15.2; // how close we look at each stop

  // The zoom and center that fit bounds b inside the map minus `pad` (Web Mercator, done by hand because
  // MapLibre's cameraForBounds also adds the map's current padding and then gives up).
  function fitCamera(b, pad) {
    const el = map.getContainer();
    const w = Math.max(80, el.clientWidth - pad.left - pad.right), h = Math.max(80, el.clientHeight - pad.top - pad.bottom);
    const mx = (lon) => (lon + 180) / 360;
    const my = (lat) => { const s = Math.sin((lat * Math.PI) / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
    const dx = Math.max(1e-9, mx(b[1][0]) - mx(b[0][0])), dy = Math.max(1e-9, my(b[0][1]) - my(b[1][1]));
    const zoom = Math.log2(Math.min(w / (dx * 512), h / (dy * 512)));
    const cy = (my(b[0][1]) + my(b[1][1])) / 2;
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * cy))) * 180) / Math.PI;
    return { center: [(b[0][0] + b[1][0]) / 2, lat], zoom: Math.max(1, Math.min(17, zoom)) };
  }

  async function travel(i, tok) {
    const s = R.stops[i], prev = R.stops[i - 1];
    const dist = prev ? kmBetween(prev.at, s.at) : 0;
    map.stop();
    if (!prev) {
      map.flyTo({ center: s.at, zoom: CLOSE, padding: padding(), duration: reduceMotion ? 0 : 2200, curve: 1.5, essential: true });
      draw(0);
      await animate(reduceMotion ? 0 : 2200, tok);
      return;
    }
    if (dist < 0.6 || reduceMotion) {
      // Just around the corner: a gentle glide, drawing as we go.
      const ms = reduceMotion ? 0 : 1000;
      map.easeTo({ center: s.at, zoom: Math.max(CLOSE, Math.min(16.5, map.getZoom())), padding: padding(), duration: ms, essential: true });
      await animate(ms, tok, (f) => draw(i - 1, f));
      draw(i);
      return;
    }
    // Further: pull back until both ends are on screen, draw the leg across, then zoom in on the new spot.
    const leg = legPts(prev.at, s.at);
    const b = leg.reduce((a, c) => [[Math.min(a[0][0], c[0]), Math.min(a[0][1], c[1])], [Math.max(a[1][0], c[0]), Math.max(a[1][1], c[1])]], [[180, 90], [-180, -90]]);
    const p = padding(), extra = 50;
    const wide = { top: p.top + extra, bottom: p.bottom + extra, left: p.left + extra, right: p.right + extra };
    const cam = fitCamera(b, wide);
    const outZoom = Math.min(cam.zoom, CLOSE - 1.2);
    const outMs = dist < 5 ? 1100 : dist < 60 ? 1500 : 2000;
    const drawMs = Math.min(3200, 1100 + Math.log10(1 + dist) * 650);
    const inMs = dist < 5 ? 1100 : dist < 60 ? 1500 : 2000;
    // Same padding as the fit, so the whole leg sits in the part of the map the photo card doesn't cover.
    map.easeTo({ center: cam.center, zoom: outZoom, padding: wide, duration: outMs, essential: true });
    if (!(await animate(outMs, tok))) return;
    if (!(await animate(drawMs, tok, (f) => draw(i - 1, f)))) return;
    draw(i);
    map.easeTo({ center: s.at, zoom: CLOSE, padding: padding(), duration: inMs, essential: true });
    await animate(inMs, tok);
  }

  function pickPhotos(s) {
    const max = PACES[R.pace].maxPerStop;
    const ps = s.ps;
    if (ps.length <= max) return ps;
    const pics = ps.filter((p) => !p.video);
    const src = pics.length >= max ? pics : ps;
    return Array.from({ length: max }, (_, k) => src[Math.floor(((k + 0.5) * src.length) / max)]);
  }

  async function showPhoto(p, s, tok) {
    const card = $('.rl-card', hud);
    const el = document.createElement('figure');
    el.className = 'rl-ph';
    el.style.setProperty('--r', `${((parseInt(p.id.slice(0, 4), 16) % 7) - 3) * 0.6}deg`);
    el.innerHTML = `<div class="ph"><img alt=""></div><figcaption>${p.notime ? '' : `<b>${clock(p.local)}</b>`}${esc(p.place || s.place || '')}${p.video ? ' · video' : ''}${p.caption ? `<i>${esc(p.caption)}</i>` : ''}</figcaption>`;
    const im = $('img', el);
    try { im.src = await media(p.id, 'd'); } catch { /* missing file: show the frame anyway */ }
    if (tok !== R.tok) return;
    card.append(el);
    requestAnimationFrame(() => el.classList.add('in'));
    [...card.children].slice(0, -1).forEach((old) => { old.classList.add('out'); setTimeout(() => old.remove(), 700); });
    $('.rl-when', hud).textContent = p.notime ? dayName(p.local) : `${dayName(p.local)} · ${clock(p.local)}`;
  }

  async function dayCard(s, n, tok) {
    const el = $('.rl-day', hud);
    el.innerHTML = `<small>Day ${n}</small>${esc(dayName(s.ps[0].local))}`;
    el.hidden = false;
    el.classList.remove('in'); void el.offsetWidth; el.classList.add('in');
    await sleep(1700, tok);
    el.hidden = true;
  }

  function progress() {
    const done = R.stops.length ? (R.i + R.k / Math.max(1, pickPhotos(R.stops[R.i] || { ps: [] }).length)) / R.stops.length : 0;
    $('.rl-bar i', hud).style.width = `${Math.min(100, done * 100)}%`;
  }

  async function run(from = 0) {
    const tok = ++R.tok;
    const days = [...new Set(R.stops.map((s) => s.day))];
    for (let i = from; i < R.stops.length; i++) {
      R.i = i; R.k = 0; progress();
      const s = R.stops[i];
      if (days.length > 1 && (i === 0 || R.stops[i - 1].day !== s.day)) { if (!(await dayCard(s, days.indexOf(s.day) + 1, tok)) && tok !== R.tok) return; }
      await travel(i, tok);
      if (tok !== R.tok) return;
      const ps = pickPhotos(s);
      for (let k = 0; k < ps.length; k++) {
        R.k = k; progress();
        await showPhoto(ps[k], s, tok);
        if (!(await sleep(PACES[R.pace].per, tok))) return;
      }
    }
    if (tok !== R.tok) return;
    R.i = R.stops.length; progress();
    $('.rl-card', hud).innerHTML = `<div class="rl-end"><p>The end of the day</p><button data-a="again">Again</button><button data-a="close">Back to the map</button></div>`;
    $$('.rl-end [data-a]').forEach((b) => b.addEventListener('click', () => act(b.dataset.a)));
    const b = R.stops.reduce((acc, s) => [[Math.min(acc[0][0], s.at[0]), Math.min(acc[0][1], s.at[1])], [Math.max(acc[1][0], s.at[0]), Math.max(acc[1][1], s.at[1])]], [[180, 90], [-180, -90]]);
    map.fitBounds(b, { padding: padding(), maxZoom: 15, duration: reduceMotion ? 0 : 2200 });
  }
  const $$ = (s) => [...hud.querySelectorAll(s)];

  function paintPace() { $('.rl-pace', hud).textContent = PACES[R.pace].label; }
  function setPaused(v) { R.paused = v; hud.classList.toggle('paused', v); }

  function act(a) {
    if (a === 'close') return close();
    if (a === 'pause') return setPaused(!R.paused);
    if (a === 'again') { setPaused(false); $('.rl-card', hud).innerHTML = ''; return run(0); }
    if (a === 'next' || a === 'prev') {
      const to = Math.max(0, Math.min(R.stops.length - 1, R.i + (a === 'next' ? 1 : (R.k > 0 ? 0 : -1))));
      setPaused(false);
      return run(to);
    }
    if (a === 'pace') {
      const keys = Object.keys(PACES);
      R.pace = keys[(keys.indexOf(R.pace) + 1) % keys.length];
      localStorage.setItem('ourmap:relive-pace', R.pace);
      paintPace();
      const at = R.stops[R.i]?.ps[0];
      R.stops = stopsFor(R.t, R.pace);
      const j = at ? Math.max(0, R.stops.findIndex((s) => s.ps.includes(at))) : 0;
      return run(j);
    }
  }
  hud.querySelectorAll('.rl-ctl [data-a]').forEach((b) => b.addEventListener('click', () => act(b.dataset.a)));
  document.addEventListener('keydown', (e) => {
    if (hud.hidden || e.target.closest?.('input, textarea')) return;
    const k = { ' ': 'pause', Escape: 'close', ArrowRight: 'next', ArrowLeft: 'prev' }[e.key];
    if (k) { e.preventDefault(); e.stopImmediatePropagation(); act(k); }
  }, true);
  const userMoved = () => { if (!hud.hidden && !R.paused) setPaused(true); };
  for (const ev of ['mousedown', 'touchstart', 'wheel']) map.on(ev, userMoved);

  function open(t, { song } = {}) {
    const stops = stopsFor(t, R.pace);
    if (stops.length < 1) return false;
    ensureLayers();
    R.t = t; R.stops = stops;
    $('.rl-title b', hud).textContent = t.title;
    $('.rl-card', hud).innerHTML = '';
    paintPace(); setPaused(false);
    hud.hidden = false;
    document.body.classList.add('reliving');
    R.song = song || null;
    music?.on(R.song);
    run(0);
    return true;
  }
  function close() {
    if (hud.hidden) return;
    R.tok++;
    clearTimeout(R.timer);
    hud.hidden = true;
    document.body.classList.remove('reliving');
    map.getSource('relive')?.setData(fc([]));
    music?.off(R.song);
    onClose?.(R.t);
  }
  return { open, close, get isOpen() { return !hud.hidden; } };
}
