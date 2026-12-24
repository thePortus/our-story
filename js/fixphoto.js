// "Fix the date or place": a page for one photo, with a date, a time and a map to put the pin on.
// It only collects the answer; notes.js keeps it and sends it. Nothing typed or tapped here leaves the device.
import * as maplibregl from '../vendor/maplibre/maplibre-gl.mjs';
import { makeStyle } from './mapstyle.js?v=d5659b0a37';

const round = (x) => Math.round(x * 1e5) / 1e5;

export function createPhotoFix({ D, esc, media }) {
  const page = document.createElement('div');
  page.className = 'fix-page';
  page.hidden = true;
  page.setAttribute('role', 'dialog'); page.setAttribute('aria-modal', 'true'); page.setAttribute('aria-label', 'Fix the date or place');
  document.body.append(page);
  const q = (s) => page.querySelector(s);
  let map = null, opener = null;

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
    for (const p of D.photos) if (p.place && p.lat != null && !p.approx && !m.has(p.place)) m.set(p.place, [p.lon, p.lat]);
    return [...m].sort((a, b) => a[0].localeCompare(b[0]));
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
        ${been.length ? `<select aria-label="Jump to a place we've been"><option value="">Jump to a place we've been…</option>${been.map(([n], i) => `<option value="${i}">${esc(n)}</option>`).join('')}</select>` : ''}</div>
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
    const sel = q('select');
    if (sel) sel.onchange = () => { if (sel.value) map.jumpTo({ center: been[+sel.value][1], zoom: 12.5 }); };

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
  document.addEventListener('keydown', (e) => { if (!page.hidden && e.key === 'Escape') { e.stopImmediatePropagation(); shrink() || close(); } }, true);
  return { open, close, get isOpen() { return !page.hidden; } };
}
