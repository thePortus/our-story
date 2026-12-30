import * as maplibregl from '../vendor/maplibre/maplibre-gl.mjs';
import { makeStyle } from './mapstyle.js?v=c45cda6e21';
import * as C from './crypto.js?v=c45cda6e21';
import { createDashboard } from './dashboard.js?v=c45cda6e21';
import { createExtras } from './extras.js?v=c45cda6e21';
import { createSky } from './sky.js?v=c45cda6e21';
import { createEnding } from './ending.js?v=c45cda6e21';
import { createMosaic } from './mosaic.js?v=c45cda6e21';
import { createNotes } from './notes.js?v=c45cda6e21';
import { createPhotoFix } from './fixphoto.js?v=c45cda6e21';
import { createSearch } from './search.js?v=c45cda6e21';
import { setupInstall } from './install.js?v=c45cda6e21';
import { createRelive, stopsFor } from './relive.js?v=c45cda6e21';
import { createSlideshow } from './slideshow.js?v=c45cda6e21';

// ------------------------------------------------------------------ helpers
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const isMobile = () => matchMedia('(max-width: 720px)').matches;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const hashParams = () => new URLSearchParams(location.hash.slice(1));
const EDIT_IN_HASH = hashParams().has('edit');
const EDIT = EDIT_IN_HASH || new URLSearchParams(location.search).has('edit');
const longDate = (iso) => { const d = new Date(iso); return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`; };
const shortDate = (iso) => { const d = new Date(iso); return `${MONTHS[d.getMonth()].slice(0, 3)} ${d.getDate()}`; };
const rot = (id) => ((parseInt(id.slice(0, 4), 16) % 9) - 4) * 0.55;

let meta, key = null, D, map;
const S = {
  photos: new Map(), trips: new Map(), seq: [], local: [], seqIdx: new Map(), current: -1, trackTok: 0,
  markers: new Map(), playing: false, playToken: 0, cancelSleep: null, ourPlaces: new Map(), filter: null, dash: null, audio: null,
  snipPhotos: new Map(), snipTrips: new Map(), placing: null, tempMarkers: [],
};

async function fetchJSON(u) { const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); }

// ------------------------------------------------------------------ boot & lock
async function boot() {
  meta = await fetchJSON('meta.json');
  $('#lock-title').textContent = meta.lock_title || '';
  $('#lock-hint').textContent = meta.lock_hint || '';
  if (!meta.encrypted) return start(await fetchJSON(meta.data));
  const saved = localStorage.getItem(storeKey()) || sessionStorage.getItem(storeKey());
  if (saved) {
    try { key = await C.importKey(C.fromB64(saved)); return start(await loadData()); } catch { forget(); }
  }
  showLock();
}
const storeKey = () => `ourmap:key:${meta.kdf.salt}`;
function forget() { localStorage.removeItem(storeKey()); sessionStorage.removeItem(storeKey()); key = null; }

async function loadData() {
  const buf = await fetch(meta.data, { cache: 'no-cache' }).then((r) => r.arrayBuffer());
  return JSON.parse(new TextDecoder().decode(await C.decrypt(key, buf)));
}

function showLock() {
  $('#loading').classList.add('done');
  const lock = $('#lock'), form = $('.lock-card', lock), btn = $('button', form), err = $('.lock-error', form);
  lock.hidden = false;
  $('#pass').focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    btn.disabled = true; btn.textContent = 'Opening…'; err.hidden = true;
    try {
      const raw = await C.deriveRawKey($('#pass').value, meta.kdf);
      key = await C.importKey(raw);
      await C.decrypt(key, C.fromB64(meta.check));
      ($('#remember').checked ? localStorage : sessionStorage).setItem(storeKey(), C.toB64(raw));
      const data = await loadData();
      lock.hidden = true;
      start(data);
    } catch {
      key = null; err.hidden = false;
      form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake');
      $('#pass').select();
    } finally { btn.disabled = false; btn.textContent = 'Open'; }
  });
}

// ------------------------------------------------------------------ media (decrypts on demand)
const mediaCache = new Map();
function media(id, size = 't') {
  const k = id + size;
  let p = mediaCache.get(k);
  if (!p) {
    p = (async () => {
      const ext = D?.site?.media_ext || 'webp';
      if (!meta.encrypted) return `m/${id}.${size}.${ext}`;
      const r = await fetch(`m/${id}.${size}.bin`);
      if (!r.ok) throw new Error(r.status);
      return URL.createObjectURL(new Blob([await C.decrypt(key, await r.arrayBuffer())], { type: `image/${ext}` }));
    })();
    mediaCache.set(k, p);
    p.catch(() => mediaCache.delete(k));
  }
  return p;
}
// Any other file under m/ (video clips, the soundtrack): decrypted to a blob URL when needed.
function fileUrl(plainPath, encPath, type) {
  const k = `f:${plainPath}`;
  let p = mediaCache.get(k);
  if (!p) {
    p = (async () => {
      if (!meta.encrypted) return plainPath;
      const r = await fetch(encPath);
      if (!r.ok) throw new Error(r.status);
      return URL.createObjectURL(new Blob([await C.decrypt(key, await r.arrayBuffer())], { type }));
    })();
    mediaCache.set(k, p);
    p.catch(() => mediaCache.delete(k));
  }
  return p;
}
const clipUrl = (id) => fileUrl(`m/${id}.v.mp4`, `m/${id}.v.bin`, 'video/mp4');
const imgTag = (id, size = 't') => `<img data-mid="${id}" data-size="${size}" alt="" draggable="false">`;
function fill(el) {
  media(el.dataset.mid, el.dataset.size || 't').then((u) => {
    el.onload = () => el.classList.add('loaded');
    el.src = u;
    if (el.complete) el.classList.add('loaded');
  }).catch(() => {});
}
const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); fill(e.target); } }), { rootMargin: '300px' });
const hydrate = (root) => $$('img[data-mid]:not([src])', root).forEach((el) => io.observe(el));

// ------------------------------------------------------------------ data
function bboxOf(ps) {
  let w = 180, s = 90, e = -180, n = -90;
  for (const p of ps) { w = Math.min(w, p.lon); e = Math.max(e, p.lon); s = Math.min(s, p.lat); n = Math.max(n, p.lat); }
  return [[w, s], [e, n]];
}
const median = (v) => { v.sort((a, b) => a - b); return v[v.length >> 1]; };
function index() {
  D.photos.forEach((p, i) => { p.i = i; S.photos.set(p.id, p); });
  for (const t of D.trips) {
    t.ps = t.photos.map((id) => S.photos.get(id)).filter(Boolean);
    t.located = t.ps.filter((p) => p.lat != null);
    if (!t.located.length) continue;
    if (t.route) t.track = expandTrack(t.route);
    t.bounds = bboxOf([...t.located, ...(t.track || []).map(([lon, lat]) => ({ lon, lat }))]);
    // Where most of its photos are, not the middle of its bounds: a trip with a flight in it would land in the ocean.
    t.center = [median(t.located.map((p) => p.lon)), median(t.located.map((p) => p.lat))];
    S.trips.set(t.id, t);
  }
  const hb = D.site.home_bounds;
  const inHome = (lon, lat) => lon >= hb[0][0] && lon <= hb[1][0] && lat >= hb[0][1] && lat <= hb[1][1];
  S.local = D.trips.filter((t) => t.kind === 'local' && t.located?.length);
  S.local.forEach((t, i) => { t.list = S.local; t.li = i; });
  S.seq = [
    ...D.trips.filter((t) => t.kind !== 'local' && t.located?.length),
    ...D.upcoming.map((u) => ({ ...u, upcoming: true, center: [u.lon, u.lat], dates: u.when || 'Someday', region: inHome(u.lon, u.lat) ? 'home' : 'away', ps: [] })),
  ];
  S.seq.forEach((t, i) => { S.seqIdx.set(t.id, i); t.list = S.seq; t.li = i; });
  S.covers = new Set(D.trips.map((t) => t.cover));
}

// ------------------------------------------------------------------ start
const dayLong = (d) => new Date(`${d}T12:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
async function start(data) {
  D = data;
  if (D.mosaic) D.mosaic.ids = D.mosaic.at.map((i) => D.photos[i].id); // by id, before her own changes are applied
  S.notes = createNotes({ D, meta, key, esc, dayLong, media, onChange: notesChanged, go: openNoted, fix: D.site.notes && createPhotoFix({ D, esc, media }) });
  if (S.notes.on) await S.notes.load(); // before anything is drawn: her words, new names and left-out pictures
  index();
  document.title = D.site.title;
  $('#site-title').textContent = D.site.title;
  $('#site-subtitle').textContent = D.site.subtitle || '';
  $('#home-label').textContent = D.site.home_label || 'Home';
  const located = D.photos.filter((p) => p.lat != null);
  const places = new Set(located.map((p) => p.place)).size;
  const first = D.trips[0]?.start?.slice(0, 4);
  const nTrips = S.seq.filter((t) => !t.upcoming).length;
  $('#local-label').textContent = D.site.local_label || 'Around home';
  $('#btn-local').title = `${D.site.local_label || 'Around home'} (B)`;
  $('#btn-local').hidden = !S.local.length;
  $('#site-stats').textContent = [`${nTrips} ${nTrips === 1 ? 'trip' : 'trips'}`, S.local.length && `${S.local.length} days out`,
    `${places} places`, `${D.photos.length} photos`, first && `since ${first}`].filter(Boolean).join(' · ');
  $('#app').hidden = false;
  const photosOn = (d) => D.photos.filter((p) => !p.undated && p.local.slice(0, 10) === d).sort((a, b) => a.t - b.t);
  S.sky = createSky({ D, esc, photosOn, onPhotos: (d) => lightbox(photosOn(d).map((p) => S.photos.get(p.id) || p), 0),
    dayLong, notes: S.notes });
  S.mosaic = createMosaic({ D, S, media, reduceMotion, picture: () => fileUrl('m/mosaic.avif', 'm/mosaic.bin', 'image/avif'),
    openPhoto: (id) => { const p = S.photos.get(id), t = p && S.trips.get(p.trip); if (p) t ? lightbox(t.ps, t.ps.indexOf(p)) : lightbox([p], 0); } });
  S.x = createExtras({ D, S, esc, media, imgTag, hydrate, lightbox, showTrip, openSky: (id) => { stopPlay(); return S.sky.open(id); }, moments: S.notes.allMoments(), signer: S.notes.signer, notes: S.notes, music: {
    on: (song) => { if (song) playSong(song, { restart: true }); },
    off: (song) => { if (song && SONG.cur === song && !S.playing) stopSong(); },
  } });
  buildTimeline();
  setupExtras();
  buildDrawer();
  wireUI();
  if (EDIT) setupEdit();
  initMap();
  S.dash = createDashboard({ D, trips: S.trips, esc, onFilter: (ids, label) => { S.found = false; applyFilter(ids, label); }, showTrip: (t) => { S.dash.close(); showTrip(t); }, kiss: (ps) => S.x.kiss(ps),
    openPhotos: (ps) => { const list = [...ps].sort((a, b) => a.t - b.t); lightbox(list, 0); },
    slideshow: (ps, title) => slideshow(ps, { title, eyebrow: 'Our numbers', song: songFor(null) }) });
  S.show = createSlideshow({ media, clipUrl, esc, trips: S.trips, music: {
    on: (song) => { if (song) playSong(song, { restart: true }); },
    off: (song) => { if (song && SONG.cur === song && !S.playing) stopSong(); },
    duck: duckSong,
  } });
  setupSearch();
  setupMusic();
  setupStoryMode();
  if (D.welcome) {
    $('#btn-note').hidden = false;
    $('#btn-note').addEventListener('click', () => showWelcome(true));
  }
  if (!showWelcome(false)) showOnThisDay();
}

// ------------------------------------------------------------------ welcome note
const welcomeKey = () => `ourmap:welcome:${[...(D.welcome?.message || '')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)}`;
function showWelcome(force) {
  const w = D.welcome;
  if (!w || (!force && localStorage.getItem(welcomeKey()))) return false;
  const paras = w.message.split(/\n\s*\n/).map((p) => `<p>${esc(p.trim()).replace(/\n/g, '<br>')}</p>`).join('');
  $('#welcome .letter').innerHTML = `${w.title ? `<h2 id="welcome-title">${esc(w.title)}</h2>` : ''}<div class="msg">${paras}</div>
    ${w.signature ? `<p class="sig">${esc(w.signature)}</p>` : ''}
    <div class="acts"><button class="go">${esc(w.button || 'Show me our story')}</button><button class="later">Let me look around</button></div>`;
  const bg = $('#welcome');
  if (w.photo) {
    bg.classList.add('with-photo');
    fileUrl('m/welcome.webp', 'm/welcome.bin', 'image/webp').then(async (u) => {
      const im = new Image(); im.src = u; await im.decode();
      $('.w-glow', bg).style.backgroundImage = $('.w-photo', bg).style.backgroundImage = `url("${u}")`;
      bg.classList.add('lit');
    }).catch(() => bg.classList.remove('with-photo')); // no picture: the plain note still works
  }
  bg.hidden = false;
  S.mosaic?.preload(); // ready by the time she's read the note
  // Her song fades in with the note, plays through once, then rests (unless the story takes over).
  playSong(D.site.music?.welcome, { loop: false, ms: 5000, restart: true });
  const done = (play) => {
    localStorage.setItem(welcomeKey(), '1');
    if (!play) { $('#welcome').hidden = true; if (!force) showOnThisDay(); return; }
    // First the photo made of photos, in until one from our first day fills the view, then the story from that day.
    // The note stays up until the picture is there behind it, and the map gets into place while it's covered.
    bg.classList.add('leaving');
    const away = () => { bg.hidden = true; bg.classList.remove('leaving', 'gone'); };
    const mapReady = async () => { while (!S.ready) await new Promise((r) => setTimeout(r, 100)); };
    const under = async () => { bg.classList.add('gone'); setTimeout(away, 750); await mapReady(); await waitAtStart(); };
    const intro = S.mosaic ? S.mosaic.intro(under) : Promise.resolve(false);
    intro.catch(() => false).then(async (seen) => { if (!seen) away(); await mapReady(); startPlay(true, seen); });
  };
  $('#welcome .go').onclick = () => done(true);
  $('#welcome .later').onclick = () => done(false);
  $('#welcome').onclick = (e) => { if (e.target.id === 'welcome') done(false); };
  return true;
}

// ------------------------------------------------------------------ on this day
function showOnThisDay() {
  if (sessionStorage.getItem('ourmap:otd-closed') || EDIT) return;
  const now = new Date();
  const md = (d) => `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const year = now.getFullYear();
  let label = 'On this day';
  const dated = D.photos.filter((p) => !p.undated);
  let hits = dated.filter((p) => p.local.slice(5, 10) === md(now) && +p.local.slice(0, 4) < year);
  if (!hits.length) {
    const days = new Set([-3, -2, -1, 1, 2, 3].map((k) => md(new Date(now.getTime() + k * 864e5))));
    hits = dated.filter((p) => days.has(p.local.slice(5, 10)) && +p.local.slice(0, 4) < year);
    label = 'This week, years ago';
  }
  if (!hits.length) return;
  const byYear = new Map();
  for (const p of hits.sort((a, b) => b.t - a.t)) { const y = p.local.slice(0, 4); if (!byYear.has(y)) byYear.set(y, []); byYear.get(y).push(p); }
  const ago = (y) => { const n = year - +y; return n === 1 ? 'A year ago' : `${n} years ago`; };
  const firstYear = [...byYear.keys()][0], firstPs = byYear.get(firstYear);
  const where = firstPs.find((p) => p.place)?.place;
  const fan = hits.filter((p) => !p.video).slice(0, 3);
  const card = $('#otd');
  card.innerHTML = `<button class="x" aria-label="Dismiss">×</button>
    <p class="eyebrow">${label}</p>
    <h3>${ago(firstYear)}${where ? ` · ${esc(where)}` : ''}</h3>
    <p class="sub">${hits.length} ${hits.length === 1 ? 'photo' : 'photos'}${byYear.size > 1 ? ` from ${byYear.size} years` : ''}</p>
    <div class="fan">${fan.map((p, k) => `<div style="--r:${[-5, 2, 6][k]}deg">${imgTag(p.id)}</div>`).join('')}</div>`;
  card.hidden = false;
  hydrate(card);
  $('.x', card).onclick = (e) => { e.stopPropagation(); card.hidden = true; sessionStorage.setItem('ourmap:otd-closed', '1'); };
  card.onclick = () => {
    card.hidden = true;
    const otdTitle = `${longDate(now.toISOString()).replace(/, \d{4}$/, '')}, years ago`;
    let html = `<div class="panel-head"><p class="eyebrow">${label}</p><h2>${esc(otdTitle)}</h2>${showBtn(hits.length)}</div>`;
    for (const [y, ps] of byYear) html += `<div class="group-head"><span>${ago(y)} · ${y}</span><span>${esc(ps.find((p) => p.place)?.place || '')}</span></div><div class="gallery" data-y="${y}">${ps.map(polaroid).join('')}</div>`;
    openPanel(html);
    wireShow(hits, { title: otdTitle, eyebrow: label, song: songFor(null) });
    $$('.gallery', $('#panel')).forEach((g) => { const ps = byYear.get(g.dataset.y); $$('.polaroid', g).forEach((b, k) => b.addEventListener('click', () => lightbox(ps, k))); });
  };
}

// ------------------------------------------------------------------ dashboard filter -> map
function photoFeatures() {
  return D.photos.filter((p) => p.lat != null && (!S.filter || S.filter.has(p.id))).map((p) => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
    properties: { id: p.id, rank: (S.covers.has(p.id) ? 1e6 : 0) + p.i, home: p.region === 'home' ? 1 : 0 },
  }));
}
function applyFilter(ids, label) {
  S.filter = ids;
  map?.getSource('photos')?.setData(fc(photoFeatures()));
  map?.once('idle', () => S.scheduleMarkers?.());
  const pill = $('#filter-pill');
  pill.hidden = !ids;
  if (ids) pill.innerHTML = `<span>Showing ${ids.size.toLocaleString()} · ${esc(label)}</span><b aria-label="Clear filter">×</b>`;
}

// ------------------------------------------------------------------ search (search.js)
function setupSearch() {
  const leave = () => { stopPlay(); $('#otd').hidden = true; S.dash.close(); dropFound(); if (isMobile()) $('#drawer').hidden = true; };
  S.search = createSearch({ D, S, box: $('#search'), body: $('#drawer-body'), esc, imgTag, hydrate, plural, longDate, longWhen: (t) => (sameDay(t) ? `${WEEKDAYS[new Date(t.start).getDay()].slice(0, 3)}, ${t.dates}` : t.dates), go: {
    trip: (t, found) => { leave(); showTrip(t, { found }); },
    upcoming: (u) => { leave(); showTrip(tripById(u.id)); },
    ourPlace: (pl) => { leave(); showOurPlace(pl); },
    sky: (s) => { leave(); S.sky.open(s.id); },
    photo: (p) => { leave(); const t = S.trips.get(p.trip); t ? lightbox(t.ps, t.ps.indexOf(p)) : lightbox([p], 0); },
    photos: (ps, first) => { leave(); lightbox(ps, ps.indexOf(first)); },
    place: (name, ps) => {
      leave(); closePanel(); setRoute(null); setActiveChip(null); setHash({});
      S.dash.clear(); S.found = true;
      applyFilter(new Set(ps.map((p) => p.id)), name);
      map.fitBounds(bboxOf(ps), { padding: pad(), duration: reduceMotion ? 0 : 2200, maxZoom: 14, linear: false });
    },
    close: () => { $('#drawer').hidden = true; },
    heading: (on) => { if (on) $('#drawer-title').textContent = 'Search'; else drawerTab($('#drawer [data-tab][aria-selected="true"]')?.dataset.tab || 'trips'); },
  } });
  $('#btn-search').addEventListener('click', openSearch);
}
function openSearch() {
  stopPlay(); S.dash.close();
  if ($('#drawer').hidden) { if (!$('#drawer-body').hidden) drawerTab('trips'); $('#drawer').hidden = false; }
  S.search.focus();
}
// A place found by searching stays the only one on the map until she moves on.
function dropFound() { if (S.found) { S.found = false; applyFilter(null); } }

// ------------------------------------------------------------------ music
// Named songs (edits.yaml music:). One plays at a time; switching crossfades. The welcome note fades
// its song in, "Play our story" has its own, and a slideshow plays its trip's or place's song.
const SONG = { cur: null, want: null, list: null, audios: new Map(), fades: new Map(), retry: null };
const songs = () => D.site.music?.songs || {};
const songFor = (v) => (v === 'none' ? null : v || D.site.music?.slideshows || null);
function setupMusic() {
  if (!Object.keys(songs()).length) return;
  $('#tracks').hidden = false;
  $('#btn-prev-track').addEventListener('click', () => skipSong(-1));
  $('#btn-next-track').addEventListener('click', () => skipSong(1));
  if (window.ourmap) window.ourmap.SONG = SONG; // handy in the console
  const btn = $('#btn-music');
  btn.hidden = false;
  S.muted = localStorage.getItem('ourmap:muted') === '1';
  btn.classList.toggle('muted', S.muted);
  btn.addEventListener('click', () => {
    S.muted = !S.muted;
    localStorage.setItem('ourmap:muted', S.muted ? '1' : '0');
    btn.classList.toggle('muted', S.muted);
    if (S.muted) { const w = SONG.want; stopSong(); SONG.want = w; } else if (SONG.want) playSong(SONG.want.name, SONG.want);
  });
}
async function songAudio(name) {
  let a = SONG.audios.get(name);
  if (!a) {
    const s = songs()[name];
    a = new Audio();
    a.volume = 0;
    a.preload = 'auto';
    a.src = await fileUrl(s.file, s.file, s.type);
    a.addEventListener('ended', () => {
      if (SONG.cur !== name) return;
      if (SONG.list) { // a playlist: on to the next song, and round again after the last
        const L = SONG.list, next = L[(L.indexOf(name) + 1) % L.length];
        SONG.cur = null;
        playSong(next, { list: L, ms: 600, restart: true });
      } else { SONG.cur = null; SONG.want = null; }
    });
    SONG.audios.set(name, a);
  }
  return a;
}
function fadeAudio(a, to, ms = 1500) {
  // A timer, not requestAnimationFrame: the fade must finish even when the tab is in the background.
  clearInterval(SONG.fades.get(a));
  const from = a.volume, t0 = performance.now();
  SONG.fades.set(a, setInterval(() => {
    const f = Math.min(1, (performance.now() - t0) / ms);
    a.volume = Math.max(0, Math.min(1, from + (to - from) * f));
    if (f >= 1) { clearInterval(SONG.fades.get(a)); if (to === 0) a.pause(); }
  }, 40));
}
async function playSong(name, { loop = true, ms = 2500, restart = false, list = null } = {}) {
  if (!name || !songs()[name]) return;
  if (list && list.length > 1) loop = false; // the playlist moves on instead
  SONG.list = list && list.length > 1 ? list : null;
  SONG.want = { name, loop, list };
  if (S.muted) return;
  if (SONG.cur && SONG.cur !== name) { const old = SONG.audios.get(SONG.cur); if (old) fadeAudio(old, 0, 1500); }
  SONG.cur = name;
  const a = await songAudio(name);
  if (SONG.cur !== name) return;
  a.loop = loop;
  if (restart && a.paused) a.currentTime = 0;
  try {
    await a.play();
  } catch {
    // Browsers only allow sound after a tap or key press: start on the first one.
    if (!SONG.retry) {
      SONG.retry = () => { document.removeEventListener('pointerdown', SONG.retry, true); document.removeEventListener('keydown', SONG.retry, true); SONG.retry = null; if (SONG.want && !S.muted) playSong(SONG.want.name, SONG.want); };
      document.addEventListener('pointerdown', SONG.retry, true);
      document.addEventListener('keydown', SONG.retry, true);
    }
    return;
  }
  fadeAudio(a, 0.8, ms);
  showNowPlaying(name);
}
// Previous / next: through the playlist that's playing (the story's), otherwise through all the songs.
// "Previous" more than a few seconds into a song starts it again, like any music player.
function skipSong(d) {
  const list = SONG.list || Object.keys(songs());
  const cur = SONG.cur && SONG.audios.get(SONG.cur);
  if (d < 0 && cur && !cur.paused && cur.currentTime > 4) { cur.currentTime = 0; showNowPlaying(SONG.cur); return; }
  const i = list.indexOf(SONG.cur);
  const next = list[((i < 0 ? (d > 0 ? -1 : 0) : i) + d + list.length) % list.length];
  if (S.muted) { // pressing a track button means "I want to hear it"
    S.muted = false;
    localStorage.setItem('ourmap:muted', '0');
    $('#btn-music').classList.remove('muted');
  }
  if (cur && SONG.cur !== next) fadeAudio(cur, 0, 500);
  SONG.cur = null;
  playSong(next, { list: SONG.list, loop: !SONG.list, ms: 700, restart: true });
}
function showNowPlaying(name) {
  const el = $('#now-playing');
  if (!el) return;
  el.textContent = `♪ ${songs()[name]?.title || name}`;
  el.classList.add('on');
  clearTimeout(SONG.npTimer);
  SONG.npTimer = setTimeout(() => el.classList.remove('on'), 3500);
}
function stopSong(ms = 1500) {
  SONG.want = null;
  SONG.list = null;
  const a = SONG.cur && SONG.audios.get(SONG.cur);
  SONG.cur = null;
  if (a) fadeAudio(a, 0, ms);
}
// "Play our story": its song, or its playlist in order and round again. Keeps whatever is already
// playing if that's one of them (the welcome song carries straight on).
function playStory() {
  const st = D.site.music?.story;
  const list = Array.isArray(st) ? st : st ? [st] : [];
  if (!list.length) return;
  const name = list.includes(SONG.cur) ? SONG.cur : list[0];
  playSong(name, { loop: list.length === 1, list });
}
function duckSong(down) {
  const a = SONG.cur && SONG.audios.get(SONG.cur);
  if (a && !a.paused) fadeAudio(a, down ? 0.12 : 0.8, 600);
}

// ------------------------------------------------------------------ our places (hand-made heart pins)
function addPlaceMarker(pl) {
  const el = document.createElement('div');
  el.className = 'pin-heart';
  el.innerHTML = `<div class="heart"><svg viewBox="0 0 24 24"><path d="M12 20.5s-7.5-4.6-7.5-10.4A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.8c0 5.8-7.5 10.4-7.5 10.4z"/></svg></div><div class="tag">${esc(pl.title)}</div>`;
  el.title = pl.title;
  el.addEventListener('click', (e) => { e.stopPropagation(); stopPlay(); showOurPlace(pl); });
  new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, 0] }).setLngLat([pl.lon, pl.lat]).addTo(map);
}
function showOurPlace(pl, { fly = true } = {}) {
  setActiveChip(null);
  S.current = -1; updateTimeline(); setRoute(null);
  S.shown = { id: `place:${pl.id}` };
  setHash({ place: pl.id });
  const ps = pl.photos.map((id) => S.photos.get(id)).filter(Boolean);
  openPanel(`<div class="panel-head place-head"><p class="eyebrow">♥ ${esc(pl.when || 'One of our places')}</p><h2>${esc(pl.title)}</h2>
      ${pl.note ? `<p class="note">${esc(pl.note)}</p>` : ''}${memBox(`s:${pl.id}`)}<div class="panel-btns">${showBtn(ps.length)}${skyBtns((D.skies || []).filter((s) => s.id === pl.sky))}</div></div>
    ${ps.length ? `<div class="gallery">${ps.map(polaroid).join('')}</div>` : ''}`);
  $$('.polaroid', $('#panel')).forEach((b, k) => b.addEventListener('click', () => lightbox(ps, k)));
  wireSky();
  S.notes.wire($('#panel'));
  wireShow(ps, { title: pl.title, eyebrow: `♥ ${pl.when || 'One of our places'}`, keepOrder: true, song: songFor(pl.song) });
  if (fly) map.flyTo({ center: [pl.lon, pl.lat], zoom: 14.5, padding: pad(), speed: 1.1, curve: 1.5 });
}

// ------------------------------------------------------------------ map
function pad() {
  const p = rawPad();
  const W = window.innerWidth, H = window.innerHeight;
  const sx = Math.min(1, (W - 120) / (p.left + p.right)), sy = Math.min(1, (H - 120) / (p.top + p.bottom));
  return { top: p.top * sy, bottom: p.bottom * sy, left: p.left * sx, right: p.right * sx };
}
function rawPad() {
  const panel = $('#panel');
  const open = !panel.hidden;
  const tl = isMobile() ? 64 : 74;
  if (isMobile()) return { top: 80, left: 30, right: 30, bottom: (open ? panel.offsetHeight : S.playing ? 300 : tl) + 40 };
  const list = S.playing || $('#drawer').hidden ? 0 : $('#drawer').offsetWidth; // the trips list covers the left side
  return { top: 90, left: S.playing ? 460 : list + 40, bottom: tl + 40, right: open ? panel.offsetWidth + 56 : 40 };
}

function greatCircle(a, b, n = 64) {
  const toV = ([lon, lat]) => { const l = lon * Math.PI / 180, p = lat * Math.PI / 180; return [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)]; };
  const A = toV(a), B = toV(b);
  const d = Math.acos(Math.min(1, Math.max(-1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])));
  if (d < 1e-6) return [a, b];
  const out = [];
  let prevLon = null;
  for (let i = 0; i <= n; i++) {
    const f = i / n, s1 = Math.sin((1 - f) * d) / Math.sin(d), s2 = Math.sin(f * d) / Math.sin(d);
    const x = s1 * A[0] + s2 * B[0], y = s1 * A[1] + s2 * B[1], z = s1 * A[2] + s2 * B[2];
    let lon = Math.atan2(y, x) * 180 / Math.PI;
    const lat = Math.atan2(z, Math.hypot(x, y)) * 180 / Math.PI;
    if (prevLon != null) { while (lon - prevLon > 180) lon -= 360; while (lon - prevLon < -180) lon += 360; }
    prevLon = lon;
    out.push([lon, lat]);
  }
  return out;
}
const line = (coords) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: {} });
const fc = (features) => ({ type: 'FeatureCollection', features });

function initMap() {
  map = new maplibregl.Map({
    container: 'map',
    style: makeStyle(),
    bounds: D.site.home_bounds,
    fitBoundsOptions: { padding: pad() },
    attributionControl: { compact: true },
    dragRotate: false,
    pitchWithRotate: false,
    maxPitch: 0,
    fadeDuration: 200,
  });
  window.ourmap = { map, S, D }; // handy in the console
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation?.();
  map.on('error', (e) => console.warn('map:', e.error?.message || e));
  map.once('style.load', onMapLoad); // don't wait for every tile (incl. terrain) before showing the UI
  for (const ev of ['mousedown', 'touchstart', 'wheel']) map.on(ev, () => { if (S.playing) stopPlay(); });
}

function onMapLoad() {
  const located = D.photos.filter((p) => p.lat != null);
  map.addSource('photos', {
    type: 'geojson', cluster: true, clusterRadius: 52, clusterMaxZoom: 15,
    clusterProperties: { best: ['max', ['get', 'rank']], home: ['+', ['get', 'home']] },
    data: fc(photoFeatures()),
  });
  // Invisible: only there so the clustered source is evaluated and queryable.
  map.addLayer({ id: 'photos-ghost', type: 'circle', source: 'photos', paint: { 'circle-radius': 1, 'circle-opacity': 0 } });

  // "Red string" threads linking trips in the order we took them
  const threads = [];
  for (let i = 1; i < S.seq.length; i++) {
    const f = line(greatCircle(S.seq[i - 1].center, S.seq[i].center, 48));
    f.properties.next = !!S.seq[i].upcoming;
    threads.push(f);
  }
  map.addSource('threads', { type: 'geojson', data: fc(threads) });
  map.addLayer({ id: 'threads', type: 'line', source: 'threads', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#c4553f', 'line-width': 1.6, 'line-dasharray': [0.2, 2.4],
             'line-opacity': ['interpolate', ['linear'], ['zoom'], 1, 0.55, 6, 0.35, 9, 0] } });

  map.addSource('route', { type: 'geojson', data: fc([]) });
  map.addLayer({ id: 'route-case', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#fffaf0', 'line-width': 6, 'line-opacity': 0.7 } });
  map.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#c4553f', 'line-width': 2.6, 'line-dasharray': [2, 1.6] } });

  // The real route (Google Timeline): drawn as a line that travels, with a dot at its head.
  map.addSource('track', { type: 'geojson', data: fc([]) });
  map.addLayer({ id: 'track-case', type: 'line', source: 'track', filter: ['==', ['geometry-type'], 'LineString'],
    layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fffaf0', 'line-width': 7, 'line-opacity': 0.8 } });
  map.addLayer({ id: 'track', type: 'line', source: 'track', filter: ['==', ['geometry-type'], 'LineString'],
    layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#c4553f', 'line-width': 3.2 } });
  map.addLayer({ id: 'track-head', type: 'circle', source: 'track', filter: ['==', ['geometry-type'], 'Point'],
    paint: { 'circle-radius': 6, 'circle-color': '#c4553f', 'circle-stroke-color': '#fffaf0', 'circle-stroke-width': 2.5 } });

  map.addSource('journey', { type: 'geojson', data: fc([]) });
  map.addLayer({ id: 'journey', type: 'line', source: 'journey', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#c4553f', 'line-width': 3, 'line-opacity': 0.85 } });

  for (const u of D.upcoming) addUpcomingMarker(u);
  for (const pl of D.places || []) addPlaceMarker(pl);

  let queued = false;
  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; updateMarkers(); }); } };
  S.scheduleMarkers = schedule;
  map.on('move', schedule);
  map.on('moveend', schedule);
  map.on('sourcedata', (e) => { if (e.sourceId === 'photos') schedule(); });
  map.on('click', onMapClick);
  S.relive = createRelive({ map, esc, media, fc, line, greatCircle, isMobile, reduceMotion,
    music: { on: (song) => { if (song) playSong(song, { restart: true }); }, off: (song) => { if (song && SONG.cur === song && !S.playing) stopSong(); } },
    onClose: (t) => { if (t) showTrip(t, { fly: false }); } });
  S.ending = createEnding({ D, map, esc, line, fc, greatCircle, km, isMobile, reduceMotion,
    photo: () => fileUrl('m/welcome.webp', 'm/welcome.bin', 'image/webp'),
    mosaic: S.mosaic, sleep: (ms) => sleepTok(ms, S.playToken), onAgain: () => startPlay(true),
    onClose: () => { if (!S.playing) stopSong(3000); } });
  const zoomClass = () => $('#map').classList.toggle('far', map.getZoom() < 4.5);
  map.on('zoom', zoomClass); zoomClass();
  window.addEventListener('resize', schedule);

  S.ready = true;
  routeFromHash(true);
  $('#loading').classList.add('done');
}

function updateMarkers() {
  if (!map.getSource('photos')) return;
  const seen = new Set();
  for (const f of map.querySourceFeatures('photos')) {
    const pr = f.properties;
    const k = pr.cluster ? `c${pr.cluster_id}` : `p${pr.id}`;
    if (seen.has(k)) continue;
    seen.add(k);
    if (!S.markers.has(k)) {
      const el = pr.cluster ? clusterEl(pr) : photoEl(pr);
      if (!el) continue;
      const m = new maplibregl.Marker({ element: el, opacityWhenCovered: 0 }).setLngLat(f.geometry.coordinates).addTo(map);
      S.markers.set(k, m);
      hydrate(el);
    }
  }
  for (const [k, m] of S.markers) if (!seen.has(k)) { m.remove(); S.markers.delete(k); }
}

function clusterEl(pr) {
  const p = D.photos[pr.best % 1e6];
  const el = document.createElement('div'); // MapLibre positions this; visuals live on the inner .pin
  const away = pr.home < pr.point_count / 2;
  el.innerHTML = `<div class="pin cluster${pr.point_count >= 25 ? ' big' : ''}${away ? ' away' : ''}">${imgTag(p.id)}<span class="count">${pr.point_count_abbreviated}</span></div>`;
  el.title = `${pr.point_count} photos`;
  el.addEventListener('click', async (e) => {
    e.stopPropagation();
    stopPlay();
    const src = map.getSource('photos');
    const leaves = await src.getClusterLeaves(pr.cluster_id, pr.point_count, 0);
    const ps = leaves.map((l) => S.photos.get(l.properties.id)).filter(Boolean);
    showPlace(ps);
    const zoom = await src.getClusterExpansionZoom(pr.cluster_id);
    const coords = [...new Set(ps.map((p) => `${p.lon},${p.lat}`))];
    if (coords.length > 1) map.fitBounds(bboxOf(ps), { padding: pad(), maxZoom: Math.max(zoom, map.getZoom()), duration: 900 });
  });
  return el;
}

function photoEl(pr) {
  const p = S.photos.get(pr.id);
  if (!p) return null;
  const el = document.createElement('div');
  el.innerHTML = `<div class="pin${p.approx ? ' approx' : ''}${p.region === 'away' ? ' away' : ''}">${imgTag(p.id)}</div>`;
  el.title = `${p.place} · ${longDate(p.local)}`;
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    stopPlay();
    const t = S.trips.get(p.trip);
    if (t) { showTrip(t, { fly: false }); lightbox(t.ps, t.ps.indexOf(p)); } else lightbox([p], 0);
  });
  return el;
}

function addUpcomingMarker(u) {
  const el = document.createElement('div');
  el.className = 'pin-next';
  el.innerHTML = `<div class="ring"><svg viewBox="0 0 24 24"><path d="M12 2.5l2.9 6 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.2 1.3-6.6L2.5 9.3l6.6-.8z"/></svg></div><div class="tag">${esc(u.when || 'Next adventure')}</div>`;
  el.title = u.title;
  el.addEventListener('click', (e) => { e.stopPropagation(); stopPlay(); showTrip(S.seq[S.seqIdx.get(u.id)]); });
  new maplibregl.Marker({ element: el, anchor: 'top', offset: [0, -20], opacityWhenCovered: 0 }).setLngLat([u.lon, u.lat]).addTo(map);
}

// Flights show up as big jumps between Timeline points: draw those as arcs.
function expandTrack(route) {
  const out = [];
  route.forEach((c, i) => {
    if (i && km(route[i - 1], c) > 100) out.push(...greatCircle(route[i - 1], c, 40).slice(1, -1));
    out.push(c);
  });
  return out;
}

// Draw t.track progressively at an even speed. Resolves when done or cancelled (by setRoute / play stop).
function animateTrack(t, ms, alive = () => true) {
  const src = map?.getSource('track');
  if (!src || !t.track) return Promise.resolve();
  const tok = ++S.trackTok;
  const pts = t.track, cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + km(pts[i - 1], pts[i]));
  const total = cum[cum.length - 1] || 1;
  const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
  const t0 = performance.now();
  if (reduceMotion) ms = 0;
  return new Promise((done) => {
    const frame = (now) => {
      if (tok !== S.trackTok || !alive()) return done();
      const f = ms ? ease(Math.min(1, (now - t0) / ms)) : 1;
      const d = f * total;
      let i = 1;
      while (i < cum.length - 1 && cum[i] < d) i++;
      const a = pts[i - 1], b = pts[i], seg = cum[i] - cum[i - 1] || 1, k = Math.min(1, Math.max(0, (d - cum[i - 1]) / seg));
      const head = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
      const drawn = [...pts.slice(0, i), head];
      src.setData(fc([line(drawn.length > 1 ? drawn : [head, head]), ...(f < 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: head } }] : [])]));
      if (f < 1) requestAnimationFrame(frame); else done();
    };
    requestAnimationFrame(frame);
  });
}
const trackMs = (t) => Math.min(7000, 2200 + (t.track?.length ? km(t.track[0], t.track[t.track.length - 1]) + t.track.length * 4 : 0));

function setRoute(t, showTrack = true) {
  const src = map?.getSource('route');
  if (!src) return;
  S.trackTok++;
  map.getSource('track')?.setData(fc(t?.track && showTrack ? [line(t.track)] : []));
  if (t?.track) return src.setData(fc([])); // the real route replaces the photo-to-photo path
  if (!t || t.upcoming || t.located.length < 2) return src.setData(fc([]));
  const pts = [...t.located].sort((a, b) => a.t - b.t).map((p) => [p.lon, p.lat]);
  const dedup = pts.filter((c, i) => i === 0 || c[0] !== pts[i - 1][0] || c[1] !== pts[i - 1][1]);
  src.setData(fc(dedup.length > 1 ? [line(dedup)] : []));
}

function moveDone(maxMs = 9000) {
  return new Promise((res) => {
    const done = () => { clearTimeout(timer); map.off('moveend', done); res(); };
    const timer = setTimeout(done, maxMs);
    map.once('moveend', done);
  });
}

function flyToTrip(t, { duration } = {}) {
  if (!map) return Promise.resolve();
  const opts = { padding: pad(), essential: false, curve: 1.55 };
  if (duration) opts.duration = reduceMotion ? 0 : duration; else opts.speed = 1.1;
  const p = moveDone();
  if (t.upcoming || !t.bounds) map.flyTo({ ...opts, center: t.center, zoom: 9.5 });
  else {
    const [[w, s], [e, n]] = t.bounds;
    if (e - w < 0.01 && n - s < 0.01) map.flyTo({ ...opts, center: t.center, zoom: 13 });
    else map.fitBounds(t.bounds, { ...opts, maxZoom: 13, linear: false });
  }
  return p;
}

function goHome() {
  stopPlay(); dropFound();
  closePanel(); setRoute(null);
  setActiveChip('btn-home');
  setHash({});
  map.fitBounds(D.site.home_bounds, { padding: pad(), duration: reduceMotion ? 0 : 2200, linear: false });
}
function goWorld() {
  stopPlay(); dropFound();
  closePanel(); setRoute(null);
  setActiveChip('btn-world');
  setHash({ world: '' });
  const pts = [...D.photos.filter((p) => p.lat != null), ...D.upcoming];
  if (!pts.length) return;
  const b = bboxOf(pts);
  const wide = b[1][0] - b[0][0] > 60 || b[1][1] - b[0][1] > 35;
  if (wide) {
    // Center on our "center of gravity", zoomed out enough to see the globe.
    const lon = pts.reduce((a, p) => a + p.lon, 0) / pts.length, lat = pts.reduce((a, p) => a + p.lat, 0) / pts.length;
    map.flyTo({ center: [lon, Math.max(-50, Math.min(55, lat))], zoom: isMobile() ? 0.9 : 1.6, padding: pad(), duration: reduceMotion ? 0 : 2600 });
  } else map.fitBounds(b, { padding: pad(), duration: 2200, maxZoom: 9, linear: false });
}
function goLocal() {
  stopPlay(); dropFound(); S.search?.clear();
  closePanel(); setRoute(null);
  setActiveChip('btn-local');
  setHash({ local: '' });
  if (!isMobile()) { drawerTab('local'); $('#drawer').hidden = false; }
  // Where the outings are, ignoring the odd far-flung one.
  const pts = S.local.flatMap((t) => t.located);
  if (!pts.length) return;
  const q = (arr, f) => { const v = arr.map(f).sort((a, b) => a - b); return [v[Math.floor(v.length * 0.05)], v[Math.ceil(v.length * 0.95) - 1]]; };
  const [w, e] = q(pts, (p) => p.lon), [so, no] = q(pts, (p) => p.lat);
  map.fitBounds([[w, so], [e, no]], { padding: pad(), duration: reduceMotion ? 0 : 2200, maxZoom: 13, linear: false });
}
function setActiveChip(id) { $$('.controls .chip').forEach((b) => b.classList.toggle('active', b.id === id)); }

// ------------------------------------------------------------------ panel
function openPanel(html) {
  const panel = $('#panel');
  $('#panel-body').innerHTML = html;
  panel.hidden = false;
  panel.scrollTop = 0;
  hydrate(panel);
}
function closePanel() { $('#panel').hidden = true; S.shown = null; }

// Full-screen slideshow of any set of photos (oldest first unless already ordered).
function slideshow(ps, m = {}) {
  const list = m.keepOrder ? [...ps] : [...ps].sort((a, b) => a.t - b.t);
  if (!list.length) return;
  if (S.playing) stopPlay();
  if (!$('#lightbox').hidden) closeLightbox();
  S.show.open(list, m);
}
// "Relive the day" / "Relive the trip": only when the photos were taken in at least two different spots.
function reliveBtn(t) {
  if (!t.ps?.length || t.upcoming || stopsFor(t).length < 2) return '';
  const days = new Set(t.ps.filter((p) => !p.undated).map((p) => p.local.slice(0, 10))).size;
  return `<button class="btn-show btn-relive" data-relive><svg viewBox="0 0 24 24"><path d="M12 22s-7-6.3-7-12a7 7 0 0 1 14 0c0 5.7-7 12-7 12z"/></svg>Relive the ${days > 1 ? 'trip' : 'day'}</button>`;
}
function startRelive(t) {
  stopPlay();
  closePanel();
  setRoute(null);
  $('#drawer').hidden = true;
  S.relive?.open(t, { song: t.song ? songFor(t.song) : null });
}
const skyBtns = (list) => list.map((s) => `<button class="btn-show btn-sky" data-sky="${esc(s.id)}"><svg viewBox="0 0 24 24"><path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z"/></svg>The sky that night</button>`).join('');
function wireSky() { $$('[data-sky]', $('#panel')).forEach((b) => b.addEventListener('click', () => S.sky.open(b.dataset.sky))); }
const showBtn = (n) => (n > 1 ? `<button class="btn-show" data-show><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>Slideshow</button>` : '');
function wireShow(ps, m) { $('[data-show]', $('#panel'))?.addEventListener('click', () => slideshow(ps, m)); }

const polaroid = (p) => `<button class="polaroid" data-pid="${p.id}" style="--r:${rot(p.id)}deg"><div class="ph">${imgTag(p.id)}</div>${p.kiss ? '<span class="kiss" role="img" aria-label="A kiss">♥</span>' : ''}${p.video ? `<span class="v">${p.clip ? '▶ play' : 'video'}</span>` : ''}<span class="d">${p.undated ? '?' : shortDate(p.local)}</span></button>`;

// ------------------------------------------------------------------ little extras (weather, sky, holidays, facts)
const WX = (c) => c == null ? '' : c === 0 ? 'Clear' : c <= 2 ? 'Partly cloudy' : c === 3 ? 'Cloudy' : c <= 48 ? 'Foggy'
  : c <= 57 ? 'Drizzle' : c <= 67 ? 'Rain' : c <= 77 ? 'Snow' : c <= 82 ? 'Showers' : c <= 86 ? 'Snow showers' : 'Thunderstorms';
const WXI = (c) => c == null ? '' : c <= 1 ? '☀️' : c <= 3 ? '⛅' : c <= 48 ? '🌫️' : c <= 67 || (c >= 80 && c <= 82) ? '🌧️' : c <= 86 ? '❄️' : '⛈️';
const ft = (m) => Math.round(m * 3.28084).toLocaleString();
function weatherLine(t) {
  const w = t.weather;
  if (!w?.length) return '';
  if (w.length === 1) return `${WXI(w[0].code)} ${WX(w[0].code)}, ${w[0].hi}°`;
  const hi = Math.max(...w.map((d) => d.hi)), lo = Math.min(...w.map((d) => d.lo));
  const wet = w.filter((d) => d.rain >= 0.1).length, snow = w.filter((d) => d.snow >= 0.3).length;
  const typical = [...w].sort((a, b) => a.code - b.code)[Math.floor(w.length / 2)];
  return `${WXI(wet || snow ? Math.max(...w.map((d) => d.code)) : typical.code)} ${lo}–${hi}°${snow ? `, snow on ${snow} ${snow === 1 ? 'day' : 'days'}` : wet ? `, rain on ${wet} ${wet === 1 ? 'day' : 'days'}` : ', dry'}`;
}
function setupExtras() {
  const go = { surprise: () => { S.x.enableShake(); S.x.surprise(); }, kiss: () => { S.x.enableShake(); S.x.kiss(); }, passport: () => S.x.passport(), years: () => S.x.yearPicker(), thennow: () => S.x.thenNow(), mosaic: () => S.mosaic.open() };
  $('#xlinks [data-x="mosaic"]').hidden = !S.mosaic;
  $('#xlinks [data-x="kiss"]').hidden = !D.photos.some((p) => p.kiss);
  $$('#xlinks [data-x]').forEach((b) => b.addEventListener('click', () => { stopPlay(); go[b.dataset.x](); }));
  if (!S.x.years.length) $('#xlinks [data-x="years"]').hidden = true;
  S.x.setupSecret($('#site-title'));
  setupInstall({ button: $('#btn-install'), openSheet: (...a) => { stopPlay(); return S.x.openSheet(...a); }, closeSheet: () => S.x.close(), title: meta.lock_title || 'Our map', notes: S.notes, esc });
  if (S.notes.on) {
    S.notes.setLink($('#btn-yours'));
    $('#btn-yours').addEventListener('click', () => { stopPlay(); S.notes.open(); });
  }
}
// ------------------------------------------------------------------ her side (notes.js)
const memBox = (id) => (S.notes.on ? S.notes.box(id) : '');
function notesChanged(id, f) {
  if (id[0] === 't' && f === 'title') {
    const t = S.trips.get(id.slice(2)), h = $('#panel .panel-head h2');
    if (!t) return;
    if (S.shown === t && h) h.textContent = t.title;
    const row = $(`.trip-item[data-id="${CSS.escape(t.id)}"] > span:last-child`);
    if (row) { if (t.kind === 'local') row.innerHTML = outingText(t); else $('b', row).textContent = t.title; }
  }
  if (f === 'place' || f === 'date') {
    for (const m of S.markers.values()) m.remove(); // pins are remembered by photo, so a moved one has to be redrawn
    S.markers.clear();
    map?.getSource('photos')?.setData(fc(photoFeatures()));
    map?.once('idle', () => S.scheduleMarkers?.());
    if (!$('#lightbox').hidden) renderLB();
  }
  if (id[0] === 'm') { S.x.setMoments(S.notes.allMoments()); buildTimeline(); }
}
function openNoted(id) {
  const k = id.slice(2);
  if (id[0] === 't') return S.trips.has(k) && showTrip(S.trips.get(k));
  if (id[0] === 'p') { const p = S.photos.get(k); return p && lightbox([p], 0); }
  const pl = (D.places || []).find((x) => x.id === k);
  if (pl) showOurPlace(pl); else S.sky.open(k);
}
function extrasChips(t) {
  const c = (t.badges || []).map((b) => `★ ${b}`);
  const wl = weatherLine(t);
  if (wl) c.push(wl);
  for (const h of t.holidays || []) c.push(`🎉 ${h.name.replace(/^the /, '')}`);
  if (t.moon?.length) c.push('🌕 Full moon');
  if (t.sunsets >= 3) c.push(`🌅 ${t.sunsets} sunset photos`);
  if (t.top?.m >= 300) c.push(`⛰️ Up to ${ft(t.top.m)} ft`);
  return c.length ? `<p class="extras">${c.map((x) => `<span>${esc(x)}</span>`).join('')}</p>` : '';
}
const factHtml = (t) => (t.fact?.text ? `<p class="fact-line"><b>Did you know?</b> ${esc(t.fact.text)}</p>` : '');
function photoSky(p) {
  const bits = [];
  const t = S.trips.get(p.trip);
  const d = t?.weather?.find((w) => w.d === p.local.slice(0, 10));
  if (d && !p.undated) bits.push(`${WXI(d.code)} ${d.hi}°`);
  if (p.sun === 'sunset') bits.push('🌅 sunset');
  if (p.sun === 'sunrise') bits.push('🌄 sunrise');
  if (p.moon === 'full') bits.push('🌕 full moon');
  if (p.elev_m >= 300) bits.push(`⛰️ ${ft(p.elev_m)} ft`);
  return bits.join(' · ');
}

// `found`: the photos a search was after, shown first.
function showTrip(t, { fly = true, found } = {}) {
  const some = found && found.ps.length < t.ps.length ? found.ps : null;
  setActiveChip(null);
  S.current = S.seqIdx.get(t.id) ?? -1;
  updateTimeline();
  setRoute(t, !(fly && t.track));
  setHash({ trip: t.id });
  S.shown = t;
  $$('.trip-item').forEach((b) => b.classList.toggle('active', b.dataset.id === t.id));
  revealInDrawer(t);
  if (t.upcoming) {
    openPanel(`<div class="panel-head"><p class="eyebrow">${esc(t.when || 'Next adventure')}</p><h2>${esc(t.title)}</h2>
      ${t.note ? `<p class="note">${esc(t.note)}</p>` : ''}<p class="places">Not yet. But soon.</p></div>${navHtml(t)}`);
  } else {
    openPanel(`<div class="panel-head">
        <p class="eyebrow">${esc(t.dates)} · ${t.ps.length} ${t.ps.length === 1 ? 'photo' : 'photos'}</p>
        <h2>${esc(t.title)}</h2>
        ${t.subtitle ? `<p class="sub">${esc(t.subtitle)}</p>` : ''}
        <p class="places">${t.places.map(esc).join(' · ')}</p>
        ${extrasChips(t)}
        ${t.note ? `<p class="note">${esc(t.note)}</p>` : ''}
        ${memBox(`t:${t.id}`)}
        ${factHtml(t)}
        <div class="panel-btns">${showBtn(t.ps.length)}${reliveBtn(t)}${skyBtns((D.skies || []).filter((s) => s.date >= t.start.slice(0, 10) && s.date <= t.end.slice(0, 10)))}</div>
      </div>
      ${EDIT ? tripEditBox(t) : ''}
      ${some ? `<div class="group-head"><b>${esc(found.label)}</b><span>${plural(some.length, 'photo')}</span></div><div class="gallery">${some.map(polaroid).join('')}</div>
      <div class="group-head"><b>The whole ${t.kind === 'local' ? 'day' : 'trip'}</b><span>${plural(t.ps.length, 'photo')}</span></div>` : ''}
      <div class="gallery">${t.ps.map(polaroid).join('')}</div>
      ${navHtml(t)}`);
    $$('.gallery', $('#panel')).forEach((g, n) => { const ps = some && !n ? some : t.ps; $$('.polaroid', g).forEach((b, k) => b.addEventListener('click', () => lightbox(ps, k))); });
    $('[data-relive]', $('#panel'))?.addEventListener('click', () => startRelive(t));
    wireSky();
    S.notes.wire($('#panel'));
    wireShow(t.ps, { title: t.title, eyebrow: t.dates, sub: t.places.slice(0, 3).join(' · '), song: songFor(t.song) });
  }
  wirePanelNav();
  if (fly) {
    const tok = S.trackTok;
    flyToTrip(t).then(() => { if (t.track && tok === S.trackTok) animateTrack(t, trackMs(t)); });
  }
}

function navHtml(t) {
  const L = t.list || S.seq, i = t.li ?? -1;
  const prev = L[i - 1], next = L[i + 1];
  const btn = (x, label) => `<button data-go="${esc(x.id)}">${label}<b>${esc(x.title)}</b></button>`;
  return `<div class="panel-nav">${prev ? btn(prev, '← earlier') : '<span></span>'}${next ? btn(next, `${next.upcoming ? 'next adventure' : 'later'} →`) : '<span></span>'}</div>`;
}
const tripById = (id) => S.trips.get(id) || S.seq[S.seqIdx.get(id)];
function wirePanelNav() { $$('[data-go]', $('#panel')).forEach((b) => b.addEventListener('click', () => showTrip(tripById(b.dataset.go)))); }

function showPlace(ps) {
  ps = [...ps].sort((a, b) => a.t - b.t);
  const groups = new Map();
  for (const p of ps) { const k = p.trip || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); }
  const places = [...new Set(ps.map((p) => p.place))];
  let html = `<div class="panel-head"><p class="eyebrow">${ps.length} photos · ${groups.size} ${groups.size === 1 ? 'visit' : 'visits'}</p>
    <h2>${esc(places.length <= 2 ? places.join(' & ') : `${places[0]} & around`)}</h2>${showBtn(ps.length)}</div>`;
  for (const [tid, gps] of groups) {
    const t = S.trips.get(tid);
    html += `<div class="group-head">${t ? `<button data-trip="${t.id}">${esc(t.title)}</button><span>${esc(t.dates)}</span>` : '<span>Other moments</span>'}</div>
      <div class="gallery" data-group="${esc(tid)}">${gps.map(polaroid).join('')}</div>`;
  }
  openPanel(html);
  setRoute(null);
  $$('[data-trip]', $('#panel')).forEach((b) => b.addEventListener('click', () => showTrip(S.trips.get(b.dataset.trip))));
  const one = groups.size === 1 ? S.trips.get([...groups.keys()][0]) : null;
  wireShow(ps, { title: places.length <= 2 ? places.join(' & ') : `${places[0]} & around`, eyebrow: `${groups.size} ${groups.size === 1 ? 'visit' : 'visits'}`, song: songFor(one?.song) });
  $$('.gallery', $('#panel')).forEach((g) => {
    const gps = groups.get(g.dataset.group);
    $$('.polaroid', g).forEach((b, k) => b.addEventListener('click', () => lightbox(gps, k)));
  });
}

// ------------------------------------------------------------------ lightbox
const LB = { list: [], i: 0 };
function lightbox(list, i) {
  LB.list = list; LB.i = Math.max(0, i);
  $('#lightbox').hidden = false;
  renderLB();
}
function renderLB() {
  const p = LB.list[LB.i];
  const im = $('#lb-img');
  im.removeAttribute('src');
  media(p.id, 't').then((u) => { if (LB.list[LB.i] === p && !im.dataset.full) im.src = u; });
  im.dataset.full = '';
  media(p.id, 'd').then((u) => { if (LB.list[LB.i] === p) { im.src = u; im.dataset.full = '1'; } });
  for (const d of [-1, 1]) { const q = LB.list[LB.i + d]; if (q) media(q.id, 'd'); }
  const clip = $('#lb-clip');
  clip.pause();
  clip.hidden = !p.clip;
  im.hidden = !!p.clip;
  if (p.clip) {
    clip.removeAttribute('src');
    media(p.id, 'd').then((u) => { if (LB.list[LB.i] === p) clip.poster = u; });
    clipUrl(p.id).then((u) => { if (LB.list[LB.i] === p) { clip.src = u; clip.play().catch(() => {}); } });
  }
  $('.lb-video').hidden = !p.video || !!p.clip;
  $('.lb-frame .kiss').hidden = !p.kiss;
  const t = S.trips.get(p.trip);
  const where = p.place ? `${esc(p.place)}${p.approx ? ' <span title="Placed from the timeline or a nearby photo">(approx.)</span>' : ''}` : 'somewhere';
  $('#lb-cap').innerHTML = `${p.caption ? `<div class="cap">${esc(p.caption)}</div>` : ''}
    <div class="meta">${p.undated ? 'date unknown' : longDate(p.local)} · ${where}${photoSky(p) ? ` · ${esc(photoSky(p))}` : ''}${t ? ` · <a data-lbtrip="${t.id}">${esc(t.title)}</a>` : ''} · ${LB.i + 1} / ${LB.list.length}</div>
    ${memBox(`p:${p.id}`)}
    ${EDIT ? `<div class="edit-row"><code>${esc(p.name)}</code><button data-act="place">Place on map</button><button data-act="skip">Skip</button>${t ? '<button data-act="cover">Use as cover</button>' : ''}${p.video && !p.clip ? '<button data-act="play">Make playable</button>' : ''}</div>` : ''}`;
  $('[data-lbtrip]', $('#lb-cap'))?.addEventListener('click', () => { closeLightbox(); S.mosaic?.close(); S.ending?.close(); showTrip(t); });
  S.notes.wire($('#lb-cap'));
  $$('[data-act]', $('#lb-cap')).forEach((b) => b.addEventListener('click', () => editAction(b.dataset.act, p, t)));
  $('.lb-nav.prev').style.visibility = LB.i > 0 ? 'visible' : 'hidden';
  $('.lb-nav.next').style.visibility = LB.i < LB.list.length - 1 ? 'visible' : 'hidden';
  $('#lb-show').hidden = LB.list.length < 2;
}
function stepLB(d) { const j = LB.i + d; if (j >= 0 && j < LB.list.length) { LB.i = j; renderLB(); } }
function showFromLightbox() {
  const t = S.trips.get(LB.list[LB.i]?.trip);
  slideshow(LB.list, { start: LB.i, keepOrder: true, title: t?.title, song: songFor(t?.song) });
}
function closeLightbox() { $('#lightbox').hidden = true; $('#lb-clip').pause(); }

// ------------------------------------------------------------------ drawer
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const sameDay = (t) => t.start.slice(0, 10) === t.end.slice(0, 10);
const nPhotos = (list) => list.reduce((a, t) => a + t.ps.length, 0);
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

// A collapsible group whose open/closed state is remembered on this device.
function group(id, title, meta, body, openByDefault, cls = '') {
  const saved = localStorage.getItem(`ourmap:grp:${id}`);
  const open = saved == null ? openByDefault : saved === '1';
  return `<details class="grp ${cls}" data-grp="${esc(id)}"${open ? ' open' : ''}><summary><span>${esc(title)}</span><small>${esc(meta)}</small></summary>${body}</details>`;
}

// An outing leads with the name it was given, or with the day if it only has its town's.
function outingText(t) {
  const d = new Date(t.start), named = t.title && t.title !== t.auto_title;
  const day = WEEKDAYS[d.getDay()], when = sameDay(t) ? `${named ? day.slice(0, 3) : day}, ${MONTHS[d.getMonth()].slice(0, 3)} ${d.getDate()}` : t.dates.replace(/, \d{4}$/, '');
  const where = t.places.slice(0, named ? 1 : 2).join(' · ') || t.auto_title;
  return `<b>${esc(named ? t.title : when)}</b><small>${esc([named && when, where, t.ps.length].filter(Boolean).join(' · '))}</small>`;
}
function buildDrawer() {
  const item = (t) => `<button class="trip-item" data-id="${esc(t.id)}">
    ${t.upcoming ? '<span class="th next">★</span>' : `<span class="th">${imgTag(t.cover)}</span>`}
    <span><b>${esc(t.title)}</b><small>${esc(t.dates)}${t.ps.length ? ` · ${t.ps.length}` : ''}</small></span></button>`;
  const outing = (t) => `<button class="trip-item" data-id="${esc(t.id)}"><span class="th">${imgTag(t.cover)}</span><span>${outingText(t)}</span></button>`;

  const trips = S.seq.filter((t) => !t.upcoming).reverse();
  const next = S.seq.filter((t) => t.upcoming);
  const far = trips.filter((t) => t.region !== 'home');
  const near = trips.filter((t) => t.region === 'home');
  const weekends = near.filter((t) => !sameDay(t)), days = near.filter(sameDay);
  const tripGroup = (id, title, list) => list.length
    ? group(id, title, `${plural(list.length, 'trip')} · ${plural(nPhotos(list), 'photo')}`, list.map(item).join(''), true) : '';

  // Around home: years, then months; only the most recent month starts open.
  const byYear = new Map();
  for (const t of [...S.local].reverse()) {
    const y = t.start.slice(0, 4), m = t.start.slice(0, 7);
    if (!byYear.has(y)) byYear.set(y, new Map());
    const ms = byYear.get(y);
    if (!ms.has(m)) ms.set(m, []);
    ms.get(m).push(t);
  }
  let first = true, localHtml = '';
  for (const [y, months] of byYear) {
    const all = [...months.values()].flat();
    let inner = '';
    for (const [m, list] of months) {
      inner += group(`local:${m}`, MONTHS[+m.slice(5, 7) - 1], `${plural(list.length, 'day')} · ${plural(nPhotos(list), 'photo')}`, list.map(outing).join(''), first, 'sub');
      first = false;
    }
    localHtml += group(`local:${y}`, y, `${plural(all.length, 'day')} out · ${plural(nPhotos(all), 'photo')}`, inner, localHtml === '');
  }

  const localLabel = D.site.local_label || 'Around home';
  $('#drawer-body').innerHTML =
    (S.local.length ? `<div class="tabs" role="tablist">
      <button role="tab" data-tab="trips" aria-selected="true">Trips <small>${trips.length}</small></button>
      <button role="tab" data-tab="local" aria-selected="false">${esc(localLabel)} <small>${S.local.length}</small></button></div>` : '') +
    `<div data-pane="trips">` +
    (next.length ? `<h3>Next adventure</h3>${next.map(item).join('')}` : '') +
    ((D.places || []).length ? group('trips:places', 'Our places', plural(D.places.length, 'place'), D.places.map((pl) => `<button class="trip-item" data-place="${esc(pl.id)}">
      ${pl.cover ? `<span class="th">${imgTag(pl.cover)}</span>` : '<span class="th heart">♥</span>'}
      <span><b>${esc(pl.title)}</b><small>${esc(pl.when || '')}</small></span></button>`).join(''), true) : '') +
    tripGroup('trips:far', 'Further afield', far) +
    tripGroup('trips:weekends', 'Weekends away', weekends) +
    tripGroup('trips:days', 'Day trips', days) +
    `</div><div data-pane="local" hidden>${localHtml}</div>`;
  $$('#drawer [data-tab]').forEach((b) => b.addEventListener('click', () => drawerTab(b.dataset.tab)));
  $$('#drawer details.grp').forEach((d) => d.addEventListener('toggle', () => localStorage.setItem(`ourmap:grp:${d.dataset.grp}`, d.open ? '1' : '0')));
  $$('.trip-item').forEach((b) => b.addEventListener('click', () => {
    stopPlay();
    if (isMobile()) $('#drawer').hidden = true;
    if (b.dataset.place) return showOurPlace(D.places.find((x) => x.id === b.dataset.place));
    showTrip(tripById(b.dataset.id));
  }));
}
function revealInDrawer(t) {
  const el = $(`.trip-item[data-id="${CSS.escape(t.id)}"]`);
  if (!el || $('#drawer').hidden || $('#drawer-body').hidden) return;
  const pane = el.closest('[data-pane]');
  if (pane?.hidden) drawerTab(pane.dataset.pane);
  for (let d = el.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
  el.scrollIntoView({ block: 'nearest' });
}
function drawerTab(tab) {
  $$('#drawer [data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
  $$('#drawer [data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== tab; });
  $('#drawer-title').textContent = tab === 'local' ? (D.site.local_label || 'Around home') : 'Our trips';
  hydrate($('#drawer'));
}

// ------------------------------------------------------------------ timeline & play
function buildTimeline() {
  let prevYr = null;
  $('#track').innerHTML = S.seq.map((t, i) => {
    const yr = t.upcoming ? 'next' : t.start.slice(0, 4);
    const lab = yr !== prevYr ? `<span class="yr">${yr}</span>` : '';
    prevYr = yr;
    return `<button class="tick${t.region === 'away' ? ' away' : ''}${t.upcoming ? ' next' : ''}" data-i="${i}" role="option" aria-label="${esc(t.title)}, ${esc(t.dates)}">${lab}<i></i></button>`;
  }).join('');
  const tip = $('body > .tip.on-line') || document.createElement('div');
  tip.className = 'tip on-line'; tip.hidden = true; tip.style.position = 'fixed';
  document.body.append(tip);
  S.x?.markTimeline($('#track'), S.seq, tip);
  $('#track').append(endingHeart(tip));
  $$('.tick').forEach((b) => {
    const t = S.seq[+b.dataset.i];
    b.addEventListener('click', () => { stopPlay(); showTrip(t); });
    b.addEventListener('mouseenter', () => {
      const r = b.getBoundingClientRect();
      tip.innerHTML = `${esc(t.title)}<small>${esc(t.dates)}</small>`;
      tip.hidden = false;
      tip.style.left = `${Math.min(window.innerWidth - tip.offsetWidth / 2 - 8, Math.max(tip.offsetWidth / 2 + 8, r.left + r.width / 2))}px`;
      tip.style.top = `${r.top - 6}px`;
    });
    b.addEventListener('mouseleave', () => { tip.hidden = true; });
  });
}
// A last heart on the timeline goes straight to the ending: the whole story takes a while.
function endingHeart(tip) {
  const b = document.createElement('button');
  b.className = 'mstone anniv finale';
  b.setAttribute('aria-label', 'The ending');
  b.textContent = '♥';
  b.addEventListener('click', () => { tip.hidden = true; jumpToEnding(); });
  b.addEventListener('mouseenter', () => {
    const r = b.getBoundingClientRect();
    tip.innerHTML = 'The ending<small>everywhere, so far</small>';
    tip.hidden = false;
    tip.style.left = `${Math.min(window.innerWidth - tip.offsetWidth / 2 - 8, r.left + r.width / 2)}px`;
    tip.style.top = `${r.top - 6}px`;
  });
  b.addEventListener('mouseleave', () => { tip.hidden = true; });
  return b;
}
function updateTimeline() {
  $$('.tick').forEach((b, i) => { b.classList.toggle('active', i === S.current); b.classList.toggle('past', S.current >= 0 && i < S.current); });
  $(`.tick[data-i="${S.current}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
}

function sleepTok(ms, tok) {
  return new Promise((r) => {
    const id = setTimeout(r, ms);
    S.cancelSleep = () => { clearTimeout(id); r(); };
  }).then(() => tok === S.playToken);
}

function animateJourney(a, b, ms, tok) {
  const pts = greatCircle(a, b, 96);
  const src = map.getSource('journey');
  const t0 = performance.now();
  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const frame = (now) => {
    if (tok !== S.playToken) return;
    const f = ease(Math.min(1, (now - t0) / ms));
    src.setData(fc([line(pts.slice(0, Math.max(2, Math.ceil(f * pts.length))))]));
    if (f < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function km(a, b) {
  const R = 6371, r = Math.PI / 180;
  const h = Math.sin((b[1] - a[1]) * r / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin((b[0] - a[0]) * r / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Puts the map where the story starts, without the flight there. Resolves once it's drawn.
function waitAtStart() {
  const t = storyList()[0];
  if (!t) return Promise.resolve();
  stopPlay(); closePanel(); $('#drawer').hidden = true;
  S.playing = true; flyToTrip(t, { duration: 1 }); S.playing = false; // framed as it will be while playing
  montagePicks(t, 8).forEach((p) => media(p.id, 'd').catch(() => {}));
  return new Promise((r) => map.once('idle', r));
}
async function startPlay(fromStart = false, there = false) {
  if (!S.seq.length || !S.ready) return;
  try { await playLoop(fromStart, there); } catch (e) { console.error(e); stopPlay(); }
}

async function playLoop(fromStart, there = false) { // there: the map is already at the first stop
  S.ending?.close();
  dropFound();
  const from = S.shown; // what's on screen now: the story starts here (the welcome note always starts at the beginning)
  closeLightbox();
  $('#drawer').hidden = true;
  closePanel();
  S.playing = true;
  playStory();
  const tok = ++S.playToken;
  document.body.classList.add('playing');
  const L = storyList();
  let i = L.indexOf(from);
  if (fromStart) i = 0;
  else if (i < 0 || i >= L.length - 1) i = S.current >= 0 && S.current < S.seq.length - 1 ? Math.max(0, L.indexOf(S.seq[S.current])) : 0;
  let prev = null;
  if (i === 0 && !there) { // open wide, then dive in
    map.flyTo({ center: L[0].center, zoom: 3.2, duration: reduceMotion ? 0 : 1600, padding: pad() });
    await moveDone();
  } else prev = null;
  for (; i < L.length; i++) {
    if (tok !== S.playToken) return;
    const t = L[i];
    if (t.kind === 'sky') {
      if (!(await playSky(t, prev, tok))) return;
      prev = t;
      continue;
    }
    const quick = t.kind === 'local' && t.id !== D.site.story_start;
    const picks = montagePicks(t, quick ? 4 : 8);
    picks.forEach((p) => media(p.id, 'd').catch(() => {})); // load while we fly there
    S.current = S.seqIdx.get(t.id) ?? S.current; updateTimeline(); setRoute(t, !t.track); setHash({ trip: t.id });
    S.shown = t;
    $('#postcard').hidden = true;
    const dist = prev ? km(prev.center, t.center) : 0;
    const ms = Math.min(6500, 1800 + dist * 0.6);
    if (prev && dist > 5) animateJourney(prev.center, t.center, ms * 0.9, tok);
    else map.getSource('journey')?.setData(fc([]));
    if (there) there = false; else await flyToTrip(t, { duration: ms });
    if (tok !== S.playToken) return;
    if (t.track) {
      map.getSource('journey')?.setData(fc([]));
      await animateTrack(t, trackMs(t), () => tok === S.playToken);
      if (tok !== S.playToken) return;
    }
    // First the place, then the memories from it.
    showPostcard(t);
    if (!picks.length) {
      if (!(await sleepTok((D.site.play_dwell_seconds || 5) * 1000, tok))) return;
    } else {
      if (!(await sleepTok(quick ? 1900 : 2800, tok))) return;
      if (!(await playMontage(t, picks, tok, quick ? 1900 : 2400))) return;
    }
    prev = t;
  }
  await playEnding(tok);
}

// The last stop: back out to everywhere we've been, then the last words (ending.js). The song that's on plays out.
async function playEnding(tok) {
  S.shown = null; S.current = -1; updateTimeline();
  $('#postcard').hidden = true;
  setRoute(null); setHash({});
  const stops = storyList().filter((t) => t.kind !== 'sky' && !t.upcoming && (t.kind !== 'local' || t.id === D.site.story_start));
  if (!(await S.ending.play(stops, () => tok === S.playToken))) return;
  S.playing = false;
  document.body.classList.remove('playing');
  SONG.list = null;
}
async function jumpToEnding() {
  if (!S.ready) return;
  stopPlay();
  closeLightbox(); closePanel(); $('#drawer').hidden = true; S.dash?.close();
  S.playing = true;
  playStory();
  document.body.classList.add('playing');
  try { await playEnding(++S.playToken); } catch (e) { console.error(e); stopPlay(); }
}

// A night in the story: fly to the place, then its sky opens over the map.
async function playSky(t, prev, tok) {
  S.shown = t;
  setRoute(null); setHash({});
  $('#postcard').hidden = true;
  const dist = prev ? km(prev.center, t.center) : 0, ms = Math.min(6500, 1800 + dist * 0.6);
  if (prev && dist > 5) animateJourney(prev.center, t.center, ms * 0.9, tok);
  else map.getSource('journey')?.setData(fc([]));
  const arrived = moveDone();
  map.flyTo({ center: t.center, zoom: 11, duration: reduceMotion ? 0 : ms, padding: { top: 0, right: 0, bottom: 0, left: 0 }, essential: false });
  await arrived;
  if (tok !== S.playToken) return false;
  S.sky.open(t.sky, { story: true });
  S.sky.el.onclick = () => { stopPlay(); S.sky.open(t.sky); };
  if (!(await sleepTok(10500, tok))) return false;
  await S.sky.fadeOut();
  if (tok !== S.playToken) return false;
  S.sky.close();
  return true;
}

function stopPlay() {
  if (!S.playing) { S.ending?.close(); return; }
  S.playing = false;
  S.playToken++;
  S.cancelSleep?.();
  stopSong();
  hideMontage();
  S.sky?.close();
  S.ending?.close();
  document.body.classList.remove('playing');
  map.stop();
  map.getSource('journey')?.setData(fc([]));
}

// ------------------------------------------------------------------ what the story includes
// Trips and the days near home (default), or trips only, in date order.
// Either way it opens with site.story_start (our first date), a day near home that trips-only would skip.
function storyList() {
  const first = [...S.seq, ...S.local].find((t) => t.id === D.site.story_start);
  const days = S.storyLocal ? S.local : first?.kind === 'local' ? [first] : [];
  S.skyStops ||= (D.skies || []).map((s) => ({ id: `sky:${s.id}`, sky: s.id, kind: 'sky', title: s.title, start: s.start, center: [s.lon, s.lat] }));
  return [...S.seq.filter((t) => !t.upcoming), ...days, ...S.skyStops]
    .filter((t) => !first || t.start >= first.start)
    .sort((a, b) => a.start.localeCompare(b.start))
    .concat(S.seq.filter((t) => t.upcoming));
}
function storyMinutes(list) {
  return Math.round(list.reduce((a, t) => a + (t.upcoming ? 6 : t.kind === 'sky' ? 14 : t.kind === 'local' ? 10 : 18), 0) / 60);
}
function setupStoryMode() {
  const btn = $('#btn-story-mode');
  if (!S.local.length) return;
  btn.hidden = false;
  S.storyLocal = localStorage.getItem('ourmap:story-local') !== '0'; // on until switched off; remembered per device
  const paint = () => {
    btn.setAttribute('aria-pressed', S.storyLocal ? 'true' : 'false');
    btn.innerHTML = S.storyLocal ? `Trips + ${esc(D.site.local_label || 'days near home')}` : 'Trips only';
    btn.title = `Play our story: ${S.storyLocal ? 'trips and days near home' : 'trips only'}, about ${storyMinutes(storyList())} min. Click to switch.`;
  };
  paint();
  btn.addEventListener('click', () => {
    S.storyLocal = !S.storyLocal;
    localStorage.setItem('ourmap:story-local', S.storyLocal ? '1' : '0');
    paint();
    if (S.playing) { stopPlay(); startPlay(); }
  });
}

// ------------------------------------------------------------------ story montage
const KB_MOVES = [
  ['1.02', '0%', '0%', '1.10', '-1.5%', '-1%'], ['1.10', '1.5%', '1%', '1.02', '0%', '0%'],
  ['1.03', '-1%', '1%', '1.11', '1%', '-1%'], ['1.11', '-1%', '-1%', '1.03', '1%', '1%'],
];
// A handful of photos spread across the whole trip, oldest to newest.
function montagePicks(t, max = 8) {
  const ps = (t.ps || []).filter((p) => !p.undated).sort((a, b) => a.t - b.t);
  const stills = ps.filter((p) => !p.video);
  const pool = stills.length >= 3 ? stills : ps;
  const n = Math.min(pool.length, Math.max(3, Math.min(max, Math.round(2 + Math.sqrt(pool.length)))));
  const out = [];
  for (let k = 0; k < n; k++) {
    const p = pool[Math.round((k * (pool.length - 1)) / Math.max(1, n - 1))];
    if (!out.includes(p)) out.push(p);
  }
  return out;
}
async function playMontage(t, picks, tok, per = 2400) {
  const el = $('#montage');
  el.innerHTML = `<div class="m-frame"><div class="m-photo"></div><div class="m-photo"></div></div>
    <div class="m-cap"><p class="eyebrow"></p><h3>${esc(t.title)}</h3></div>`;
  el.hidden = false;
  el.onclick = () => { stopPlay(); showTrip(t, { fly: false }); };
  const layers = [...el.querySelectorAll('.m-photo')];
  let li = 0;
  for (const [k, p] of picks.entries()) {
    const url = await Promise.race([media(p.id, 'd'), new Promise((r) => setTimeout(() => r(null), 1500))]).catch(() => null)
      || await media(p.id, 't').catch(() => null);
    if (tok !== S.playToken) return false;
    const L = layers[li], prevL = layers[1 - li];
    li = 1 - li;
    const mv = KB_MOVES[(k + (p.i || 0)) % KB_MOVES.length];
    ['--s0', '--x0', '--y0', '--s1', '--x1', '--y1'].forEach((v, j) => L.style.setProperty(v, mv[j]));
    L.innerHTML = url ? `<div class="kbw"><div class="bg" style="background-image:url('${url}')"></div><img src="${url}" alt=""></div>` : '';
    L.classList.remove('on');
    void L.offsetWidth;
    L.classList.add('on');
    prevL.classList.remove('on');
    if (k === 0) { $('#postcard').classList.add('away'); requestAnimationFrame(() => { if (tok === S.playToken) el.classList.add('in'); }); } // not if it was paused meanwhile
    $('.m-cap .eyebrow', el).textContent = [p.place, shortDate(p.local)].filter(Boolean).join(' · ');
    if (!(await sleepTok(k === picks.length - 1 ? per + 500 : per, tok))) return false;
  }
  hideMontage();
  $('#postcard').hidden = true;
  return sleepTok(700, tok);
}
function hideMontage() {
  const el = $('#montage');
  el.classList.remove('in');
  $('#postcard').classList.remove('away');
  setTimeout(() => { if (!el.classList.contains('in')) { el.hidden = true; el.innerHTML = ''; } }, 900);
}

function showPostcard(t) {
  const pc = $('#postcard');
  const ps = t.ps.length ? [S.photos.get(t.cover) || t.ps[0], ...t.ps.filter((p) => p.id !== t.cover)].slice(0, 3) : [];
  const stamp = t.upcoming ? 'SOON' : t.region === 'home' ? esc((D.site.home_label || 'HOME').toUpperCase()).replace(' ', '<br>') : 'AWAY';
  const wl = weatherLine(t), hol = t.holidays?.[0]?.name;
  pc.innerHTML = `<div class="stamp">${stamp}</div><p class="eyebrow">${esc(t.dates)}${wl ? ` · ${esc(wl)}` : ''}</p><h2>${esc(t.title)}</h2>
    ${hol ? `<p class="pc-hol">🎉 ${esc(hol.replace(/^the /, 'The '))}</p>` : ''}
    ${t.note ? `<p class="note">${esc(t.note)}</p>` : ''}
    ${ps.length ? `<div class="fan">${ps.map((p, k) => `<div style="--r:${[-4, 2, 5][k]}deg">${imgTag(p.id)}</div>`).join('')}${t.ps.length > 3 ? `<span class="more">+${t.ps.length - 3} more</span>` : ''}</div>` : ''}`;
  pc.hidden = false;
  hydrate(pc);
  pc.onclick = () => { stopPlay(); pc.hidden = true; showTrip(t, { fly: false }); };
}

// ------------------------------------------------------------------ routing
function setHash(obj) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) p.set(k, v);
  if (EDIT_IN_HASH) p.set('edit', '');
  const h = p.toString().replace(/=(&|$)/g, '$1');
  history.replaceState(null, '', h ? `#${h}` : location.pathname + location.search);
}
function routeFromHash(initial) {
  const h = hashParams();
  if (h.has('trip')) {
    const t = tripById(h.get('trip'));
    if (t) return showTrip(t);
  }
  if (h.has('photo')) {
    const p = S.photos.get(h.get('photo'));
    if (p) {
      const t = S.trips.get(p.trip);
      if (t) showTrip(t);
      else if (p.lat != null) map.flyTo({ center: [p.lon, p.lat], zoom: 13 });
      return lightbox(t ? t.ps : [p], t ? t.ps.indexOf(p) : 0);
    }
  }
  if (h.has('world')) return goWorld();
  if (h.has('local')) return goLocal();
  if (h.has('place')) { const pl = (D.places || []).find((x) => x.id === h.get('place')); if (pl) return showOurPlace(pl); }
  if (h.has('sky') && S.sky.open(h.get('sky'))) return;
  if (h.has('moment')) { const m = S.x.milestones.find((x) => x.moment?.id === h.get('moment')); if (m) return S.x.openMilestone(m); }
  if (h.has('numbers')) return S.dash.open();
  if (!initial) goHome();
  else setActiveChip('btn-home');
}

// ------------------------------------------------------------------ UI wiring
function wireUI() {
  $('#btn-home').addEventListener('click', goHome);
  $('#btn-world').addEventListener('click', goWorld);
  $('#btn-local').addEventListener('click', goLocal);
  $('#btn-dash').addEventListener('click', () => { closePanel(); $('#drawer').hidden = true; S.dash.toggle(); });
  $('#filter-pill').addEventListener('click', (e) => { if (e.target.closest('b')) S.dash.clear(); else if (S.found) openSearch(); else S.dash.open(); });
  $('#btn-list').addEventListener('click', () => {
    const d = $('#drawer');
    if (d.hidden) {
      if (!$('#drawer-body').hidden) drawerTab(S.shown?.kind === 'local' ? 'local' : 'trips'); // a search is still there when it's opened again
      d.hidden = false;
      if (S.shown) revealInDrawer(S.shown);
    } else d.hidden = true;
  });
  $('#btn-play').addEventListener('click', () => (S.playing ? stopPlay() : startPlay()));
  $$('[data-close]').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.close;
    if (id === 'lightbox') closeLightbox(); else $(`#${id}`).hidden = true;
    if (id === 'panel') { S.shown = null; setRoute(null); setHash({}); }
  }));
  $('.lb-nav.prev').addEventListener('click', () => stepLB(-1));
  $('.lb-nav.next').addEventListener('click', () => stepLB(1));
  $('#lb-show').addEventListener('click', showFromLightbox);
  $('#lightbox').addEventListener('click', (e) => { if (e.target.id === 'lightbox') closeLightbox(); });
  let tx = null;
  $('#lightbox').addEventListener('touchstart', (e) => { tx = e.target.closest('.mem') ? null : e.touches[0].clientX; }, { passive: true });
  $('#lightbox').addEventListener('touchend', (e) => {
    if (tx == null) return;
    const dx = e.changedTouches[0].clientX - tx; tx = null;
    if (Math.abs(dx) > 50) stepLB(dx < 0 ? 1 : -1);
  });
  window.addEventListener('hashchange', () => { stopPlay(); $('#postcard').hidden = true; routeFromHash(false); });
  // Tapping anything but the last words (or the music) puts the ending away.
  document.addEventListener('click', (e) => {
    if (S.ending?.isOpen && !S.playing && !S.mosaic?.isOpen && !e.target.closest('.e-body, .finale, #btn-music, .tracks, .mosaic, .lightbox')) S.ending.close();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea')) return;
    if (S.x?.isOpen || S.relive?.isOpen || S.sky?.isOpen || S.notes?.isOpen || (S.mosaic?.isOpen && $('#lightbox').hidden)) return;
    const lb = !$('#lightbox').hidden;
    if (e.key === 'Escape') {
      if (S.placing) return cancelPlacing();
      if (S.ending?.isOpen) return stopPlay();
      if (lb) return closeLightbox();
      if (!$('#panel').hidden) { closePanel(); setRoute(null); return; }
      if (S.dash?.isOpen) return S.dash.close();
      if (!$('#welcome').hidden) return $('#welcome .later').click();
      $('#drawer').hidden = true;
      return;
    }
    if (lb && e.key === 'ArrowLeft') return stepLB(-1);
    if (lb && e.key === 'ArrowRight') return stepLB(1);
    if (lb && e.key === 'p') return showFromLightbox();
    if (lb) return;
    if (e.key === '/') { e.preventDefault(); if ($('#welcome').hidden) openSearch(); return; }
    if (e.key === ' ') { e.preventDefault(); S.playing ? stopPlay() : startPlay(); }
    else if (e.key === 'h') goHome();
    else if (e.key === 'e') goWorld();
    else if (e.key === 'b' && S.local.length) goLocal();
    else if (e.key === 'n') $('#btn-dash').click();
    else if (e.key === 'm' && !$('#btn-music').hidden) $('#btn-music').click();
    else if (e.key === 't') $('#btn-list').click();
    else if (e.key === 's') { stopPlay(); S.x.surprise(); }
    else if (e.key === 'k') { stopPlay(); S.x.kiss(); }
    else if (e.key === 'ArrowRight' && S.current < S.seq.length - 1) { stopPlay(); showTrip(S.seq[S.current + 1]); }
    else if (e.key === 'ArrowLeft' && S.current > 0) { stopPlay(); showTrip(S.seq[S.current - 1]); }
  });
}

// ------------------------------------------------------------------ edit mode (#edit)
const yq = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

function setupEdit() {
  document.body.classList.add('editing');
  $('#editbar').hidden = false;
  const unplaced = D.photos.filter((p) => p.lat == null && !p.trip);
  $('#n-unplaced').textContent = unplaced.length;
  $('#btn-unplaced').addEventListener('click', () => {
    $('#editpanel-title').textContent = `Unplaced (${unplaced.length})`;
    $('#editpanel-body').innerHTML = `<p class="row" style="color:var(--ink-soft);font-size:13px">Pick a photo, then click the map where it was taken. Shift-click a photo to skip it.</p>
      <div class="unplaced-grid">${unplaced.map((p) => `<button data-pid="${p.id}" title="${esc(p.name)} · ${esc(p.local)}" class="${S.snipPhotos.has(p.name) ? 'done' : ''}">${imgTag(p.id)}<span>${p.undated ? 'no date' : esc(p.local.slice(0, 10))}</span></button>`).join('')}</div>`;
    $('#editpanel').hidden = false;
    hydrate($('#editpanel'));
    $$('.unplaced-grid button').forEach((b) => b.addEventListener('click', (e) => {
      const p = S.photos.get(b.dataset.pid);
      if (e.shiftKey) { editAction('skip', p); b.classList.add('done'); return; }
      $$('.unplaced-grid button').forEach((x) => x.classList.toggle('sel', x === b));
      startPlacing(p);
    }));
  });
  $('#btn-snippet').addEventListener('click', showSnippet);
}

function tripEditBox(t) {
  const other = t.kind === 'local' ? 'trip' : 'local';
  return `<div class="edit-box">${t.kind === 'local' ? 'Outing' : 'Trip'} id <code>${esc(t.id)}</code> · auto title “${esc(t.auto_title)}”<br>
    <button class="chip small" onclick="window.__ourmapStubTrip('${esc(t.id)}')">Add title/note stub to edits.yaml</button>
    <button class="chip small" onclick="window.__ourmapStubTrip('${esc(t.id)}', '${other}')">${other === 'trip' ? 'Make this a trip' : `Move to ${esc(D.site.local_label || 'around home')}`}</button></div>`;
}
window.__ourmapStubTrip = (id, kind) => {
  const t = S.trips.get(id), cur = S.snipTrips.get(id);
  S.snipTrips.set(id, { title: t.title, note: t.note || '', cover: cur?.cover, kind: kind || cur?.kind });
  refreshSnippetCount();
  showSnippet();
};

function editAction(act, p, t) {
  if (act === 'skip') { S.snipPhotos.set(p.name, `  ${yq(p.name)}: skip`); refreshSnippetCount(); flash(`${p.name} will be skipped.`); }
  if (act === 'place') { closeLightbox(); startPlacing(p); }
  if (act === 'play') { S.snipPhotos.set(p.name, `  ${yq(p.name)}: {play: true}`); refreshSnippetCount(); flash(`${p.name} will become a playable clip on the next build.`); }
  if (act === 'cover' && t) {
    const cur = S.snipTrips.get(t.id) || { title: t.title, note: t.note || '' };
    cur.cover = p.name;
    S.snipTrips.set(t.id, cur);
    refreshSnippetCount(); flash(`Cover for ${t.id} set to ${p.name}.`);
  }
}
function startPlacing(p) { S.placing = p; flash(`Click the map where ${p.name} was taken (Esc to cancel).`, true); }
function cancelPlacing() { S.placing = null; flash('Click the map for coordinates.'); $$('.unplaced-grid .sel').forEach((x) => x.classList.remove('sel')); }
function flash(msg) { $('#edit-msg').textContent = msg; }
function refreshSnippetCount() { $('#n-snippet').textContent = S.snipPhotos.size + S.snipTrips.size; }

function onMapClick(e) {
  if (!EDIT) return;
  const { lng, lat } = e.lngLat;
  if (S.placing) {
    const p = S.placing;
    S.snipPhotos.set(p.name, `  ${yq(p.name)}: {lat: ${lat.toFixed(5)}, lon: ${lng.toFixed(5)}}`);
    const el = document.createElement('div'); el.className = 'pin-temp'; el.title = p.name;
    S.tempMarkers.push(new maplibregl.Marker({ element: el }).setLngLat([lng, lat]).addTo(map));
    $(`.unplaced-grid button[data-pid="${p.id}"]`)?.classList.replace('sel', 'done');
    S.placing = null;
    refreshSnippetCount();
    flash(`Placed ${p.name}. Open “edits.yaml” to copy.`);
    return;
  }
  const txt = `lat: ${lat.toFixed(5)}, lon: ${lng.toFixed(5)}`;
  new maplibregl.Popup({ closeButton: false }).setLngLat(e.lngLat).setHTML(`<code>${txt}</code>`).addTo(map);
  navigator.clipboard?.writeText(txt).catch(() => {});
  flash('Coordinates copied.');
}

function showSnippet() {
  let y = '';
  if (S.snipTrips.size) {
    y += 'trips:\n';
    for (const [id, v] of S.snipTrips) {
      y += `  ${yq(id)}:\n    title: ${yq(v.title)}\n    note: ${yq(v.note)}\n${v.cover ? `    cover: ${yq(v.cover)}\n` : ''}${v.kind ? `    kind: ${v.kind}\n` : ''}`;
    }
  }
  if (S.snipPhotos.size) y += `${y ? '\n' : ''}photos:\n${[...S.snipPhotos.values()].join('\n')}\n`;
  $('#editpanel-title').textContent = 'Paste into edits.yaml';
  $('#editpanel-body').innerHTML = `<p class="row" style="color:var(--ink-soft);font-size:13px">Merge these under the matching sections of edits.yaml, then rebuild.</p>
    <textarea spellcheck="false">${esc(y || '# nothing yet: place or skip photos, or add a trip stub')}</textarea>
    <div class="row"><button class="chip small" id="copy-snip">Copy</button></div>`;
  $('#editpanel').hidden = false;
  $('#copy-snip').addEventListener('click', () => { navigator.clipboard.writeText($('#editpanel textarea').value); flash('Copied.'); });
}

boot().catch((e) => {
  console.error(e);
  $('#loading').innerHTML = `<p style="font-family:var(--serif);padding:24px;text-align:center">Something went wrong loading the map.<br><small>${esc(e.message)}</small></p>`;
});
