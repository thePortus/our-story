// "Fix the date or place": a page for one photo, with a date, a time and a map to put the pin on.
// It only collects the answer; notes.js keeps it and sends it. Nothing typed or tapped here leaves the device.
import * as maplibregl from '../vendor/maplibre/maplibre-gl.mjs';
import { makeStyle } from './mapstyle.js?v=e4a6adefe0';
import { STATES } from './extras.js?v=e4a6adefe0';

const round = (x) => Math.round(x * 1e5) / 1e5;
const fold = (s) => ` ${s.normalize('NFD').replace(/[\u0300-\u036f'’.]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\bsaint\b/g, 'st').replace(/\bmount\b/g, 'mt').trim()} `;

// Towns anywhere, for typing one in. The list comes with the map and is searched here, so what's typed goes nowhere.
let towns = null;
const loadTowns = () => (towns ||= fetch(new URL('../vendor/towns.txt', import.meta.url)).then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); }).then((t) => {
  let country = (c) => c;
  try { const names = new Intl.DisplayNames(['en'], { type: 'region' }); country = (c) => names.of(c); } catch { /* the codes will do */ }
  const known = new Map(), full = (c) => { if (!known.has(c)) known.set(c, country(c)); return known.get(c); };
  return t.split('\n').filter((l) => l && l[0] !== '#').map((l) => {
    const [name, cc, st, lat, lon, pop] = l.split('\t');
    return { name: fold(name), label: `${name}, ${cc === 'US' ? st : full(cc)}`, text: fold(`${name} ${st} ${st ? STATES[st] || '' : ''} ${full(cc)}`), at: [+lon, +lat], pop: +pop };
  });
}).catch((e) => { towns = null; throw e; }));

export function createPhotoFix({ D, esc, media }) {
  const page = document.createElement('div');
  page.className = 'fix-page';
  page.hidden = true;
  page.setAttribute('role', 'dialog'); page.setAttribute('aria-modal', 'true'); page.setAttribute('aria-label', 'Fix the date or place');
  document.body.append(page);
  const q = (s) => page.querySelector(s);
  let map = null, opener = null, unlist = () => false;

  // Where to start looking: where it is now, or where we were around then, or home.
  function start(p, at) {
    if (at) return { center: [at.lon, at.lat], zoom: 14.5 };
    if (!p.undated) {
      let best = null, gap = 3 * 864e2;
      for (const x of D.photos) if (x.lat != null && !x.undated && Math.abs(x.t - p.t) < gap) { best = x; gap = Math.abs(x.t - p.t); }
      if (best) return { center: [best.lon, best.lat], zoom: 11 };
    }
    return { bounds: D.site.home_bounds };
  }
  function placesBeen() {
    const m = new Map();
    for (const p of D.photos) if (p.place && p.lat != null && !p.approx) { if (!m.has(p.place)) m.set(p.place, []); m.get(p.place).push(p); }
    const mid = (ps, k) => ps.map((p) => p[k]).sort((a, b) => a - b)[ps.length >> 1];
    return [...m].map(([label, ps]) => ({ label, n: ps.length, name: fold(label.split(', ')[0]), text: fold(`${label} ${STATES[label.split(', ').pop()] || ''}`), at: [mid(ps, 'lon'), mid(ps, 'lat')] }))
      .sort((a, b) => b.n - a.n);
  }

  // Places we've been first, then towns: the same name, then the bigger ones and the ones closer to home.
  function match(q, been, all) {
    const f = fold(q), toks = f.trim().split(' '), [[w, s], [e, n]] = D.site.home_bounds, home = [(w + e) / 2, (s + n) / 2];
    if (!toks[0]) return been;
    const fits = (x) => x.name.includes(` ${toks[0]}`) && toks.every((t) => x.text.includes(` ${t}`));
    const score = (x) => (f.startsWith(x.name) ? 6 : 0) + (x.name.startsWith(f.trimEnd()) ? 2 : 0) + Math.log10(x.pop + 1)
      + 2 * Math.exp(-Math.hypot((x.at[0] - home[0]) * Math.cos(home[1] * Math.PI / 180), x.at[1] - home[1]) / 3);
    const mine = been.filter(fits), had = new Set(mine.map((x) => x.label));
    return [...mine, ...all.filter((x) => fits(x) && !had.has(x.label)).map((x) => [score(x), x]).sort((a, b) => b[0] - a[0]).slice(0, 12).map(([, x]) => x)];
  }

  // photo: the photo; now: { place: {lat, lon} | null, date: {d, t} | null }; save(changes) gets only what was changed.
  function open(photo, now, { changed, save, revert }) {
    opener = document.activeElement;
    let at = now.place, moved = false;
    const today = new Date(), max = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const been = placesBeen();
    page.innerHTML = `<header><button type="button" class="fix-thumb" aria-label="See the picture full size"><img alt="The picture you're fixing"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 5h5v5M10 19H5v-5M19 5l-6 6M5 19l6-6"/></svg></button><div><h2>Fix the date or place</h2><p>Change whichever is wrong.</p></div><button type="button" class="x" aria-label="Close without saving">×</button></header>
      <div class="fix-when"><label>Day<input type="date" class="fd" min="1900-01-01" max="${max}"></label><label>Time, if you know it<input type="time" class="ft"></label></div>
      <p class="fix-hint" role="status"></p>
      <div class="fix-where"><p>Tap the map where it was taken. You can drag the pin.</p>
        <div class="fix-jump"><input type="text" class="fj" role="combobox" aria-label="Go to a town" aria-expanded="false" aria-controls="fix-list" aria-autocomplete="list" placeholder="Type a town to go there" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="go"><div id="fix-list" class="fix-list" role="listbox" aria-label="Towns" hidden></div></div></div>
      <div class="fix-map"></div>
      <footer><button type="button" class="fix-save">Save</button><button type="button" class="fix-cancel">Cancel</button>${changed ? '<button type="button" class="fix-revert">Put back the original</button>' : ''}</footer>`;
    page.hidden = false;
    media(photo.id, 't').then((u) => { const im = q('header img'); if (im) im.src = u; }).catch(() => {});
    q('.fix-thumb').onclick = () => enlarge(photo);
    const fd = q('.fd'), ft = q('.ft'), hint = q('.fix-hint');
    fd.value = now.date?.d || ''; ft.value = now.date?.t || '';
    const date = () => (fd.value ? { d: fd.value, t: ft.value } : null);
    const dayMoved = () => !!now.date && !!fd.value && fd.value !== now.date.d;
    fd.oninput = ft.oninput = () => {
      hint.textContent = ft.value && !fd.value ? 'Please add the day too.'
        : dayMoved() && photo.approx && !moved ? 'Its place was only a guess from the old date. Please check the pin too.' : '';
    };

    map = new maplibregl.Map({ container: q('.fix-map'), style: makeStyle(), ...start(photo, at), attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, maxPitch: 0 });
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.on('error', (e) => console.warn('fix map:', e.error?.message || e));
    let pin = null;
    const put = ({ lng, lat }) => {
      if (!pin) {
        pin = new maplibregl.Marker({ color: '#a5402d', draggable: true }).setLngLat([lng, lat]).addTo(map);
        pin.on('dragend', () => { const l = pin.getLngLat().wrap(); at = { lat: round(l.lat), lon: round(l.lng) }; moved = true; });
      } else pin.setLngLat([lng, lat]);
    };
    if (at) put({ lng: at.lon, lat: at.lat });
    map.on('click', (e) => { const l = e.lngLat.wrap(); put(l); at = { lat: round(l.lat), lon: round(l.lng) }; moved = true; fd.oninput(); });
    const fj = q('.fj'), list = q('.fix-list');
    let all = [], found = [], on = -1, state = '';
    const draw = () => {
      found = match(fj.value, been, all); on = fj.value.trim() && found.length ? 0 : -1;
      const none = state === 'loading' ? 'Looking…' : state === 'failed' ? "The list of towns didn't load. You can still move the map." : 'No town by that name. Try one nearby, or move the map.';
      list.innerHTML = found.map((x, i) => `<button type="button" role="option" id="fix-o${i}" tabindex="-1" data-i="${i}" aria-selected="${i === on}">${esc(x.label)}${x.n ? '<small>we\'ve been</small>' : ''}</button>`).join('') || `<p>${none}</p>`;
      list.hidden = false; list.scrollTop = 0;
      mark();
    };
    const mark = () => {
      [...list.querySelectorAll('button')].forEach((b, i) => { b.setAttribute('aria-selected', i === on); if (i === on) b.scrollIntoView({ block: 'nearest' }); });
      fj.setAttribute('aria-expanded', !list.hidden);
      if (on < 0) fj.removeAttribute('aria-activedescendant'); else fj.setAttribute('aria-activedescendant', `fix-o${on}`);
    };
    unlist = () => { const was = !list.hidden; list.hidden = true; on = -1; mark(); return was; };
    const jump = (x) => { fj.value = x.label; unlist(); fj.blur(); map.jumpTo({ center: x.at, zoom: 12.5 }); };
    fj.onfocus = () => {
      fj.select(); draw();
      if (state) return;
      state = 'loading';
      loadTowns().then((t) => { all = t; state = 'ready'; }, () => { state = 'failed'; }).then(() => { if (!list.hidden && fj.value.trim()) draw(); });
    };
    fj.oninput = draw;
    fj.onblur = () => { if (state === 'failed') state = ''; unlist(); };
    fj.onkeydown = (e) => {
      if (e.isComposing) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (list.hidden) draw(); on = Math.max(0, Math.min(found.length - 1, on + (e.key === 'ArrowDown' ? 1 : -1))); mark(); }
      if (e.key === 'Enter') { e.preventDefault(); if (!list.hidden && found[Math.max(0, on)]) jump(found[Math.max(0, on)]); }
    };
    list.onpointerdown = (e) => { if (e.pointerType === 'mouse') e.preventDefault(); }; // a click on the list shouldn't close it first
    list.onmousedown = (e) => e.preventDefault();
    list.onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) jump(found[+b.dataset.i]); };

    q('.fix-save').onclick = () => {
      if (!fd.checkValidity() || !ft.checkValidity()) return fd.reportValidity() && ft.reportValidity();
      if (ft.value && !fd.value) { hint.textContent = 'Please add the day too.'; return fd.focus(); }
      const out = {}, d = date();
      if (moved) out.place = at;
      if (d && JSON.stringify(d) !== JSON.stringify(now.date)) out.date = d;
      close();
      if (out.place || out.date) save(out);
    };
    q('.fix-cancel').onclick = q('.x').onclick = close;
    if (changed) q('.fix-revert').onclick = () => { close(); revert(); };
    q('.x').focus({ preventScroll: true }); // not the date: some phones open its picker at once
  }
  // The whole picture over the page, to check before saving. What's been typed or pinned stays as it is underneath.
  function enlarge(photo) {
    const full = document.createElement('div'), im = new Image(), x = document.createElement('button');
    full.className = 'fix-full';
    im.alt = "The picture you're fixing, full size";
    x.type = 'button'; x.className = 'x'; x.textContent = '×'; x.setAttribute('aria-label', 'Back to fixing it');
    full.append(im, x);
    full.onclick = shrink;
    page.append(full);
    im.src = q('.fix-thumb img').src; // the small one until the big one is here
    media(photo.id, 'd').then((u) => { im.src = u; }).catch(() => {});
    x.focus({ preventScroll: true });
  }
  function shrink() {
    const full = q('.fix-full');
    full?.remove();
    if (full) q('.fix-thumb')?.focus({ preventScroll: true });
    return !!full;
  }
  function close() {
    map?.remove(); // give the browser its graphics memory back
    map = null;
    page.hidden = true; page.innerHTML = '';
    opener?.isConnected && opener.focus?.({ preventScroll: true });
  }
  document.addEventListener('keydown', (e) => { if (!page.hidden && e.key === 'Escape') { e.stopImmediatePropagation(); shrink() || unlist() || close(); } }, true);
  return { open, close, get isOpen() { return !page.hidden; } };
}
