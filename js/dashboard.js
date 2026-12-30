// "By the numbers": a crossfilter dashboard. Click any bar to filter everything else, and the map.
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DOW_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const hourLabel = (h) => (h === 0 ? '12am' : h < 12 ? `${h}am` : h === 12 ? 'noon' : `${h - 12}pm`);
const fmt = (n) => Math.round(n).toLocaleString();

function kmBetween(a, b) {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export function createDashboard({ D, trips, esc, onFilter, openPhotos, showTrip, slideshow, kiss }) {
  const localLabel = D.site.local_label || 'Around home';
  const homeLabel = D.site.home_label || 'Close to home';
  const WHERE = [localLabel, `Trips in ${homeLabel}`, 'Further afield', 'No place yet'];

  // One row per photo with every dimension precomputed.
  const rows = D.photos.map((p) => {
    if (p.undated) {
      return { p, t: trips.get(p.trip), date: null, dim: { dow: null, hour: null, month: null, year: null, where: p.lat == null ? WHERE[3] : WHERE[0], place: p.place || null, area: p.place ? p.place.split(', ').slice(-1)[0] : null } };
    }
    const [y, m, d] = p.local.slice(0, 10).split('-').map(Number);
    const t = trips.get(p.trip);
    const where = p.lat == null ? WHERE[3] : t?.kind === 'local' ? WHERE[0] : !t ? WHERE[0] : t.region === 'home' ? WHERE[1] : WHERE[2];
    const area = p.place ? p.place.split(', ').slice(-1)[0] : null;
    return {
      p, t, date: p.local.slice(0, 10),
      dim: {
        dow: new Date(Date.UTC(y, m - 1, d)).getUTCDay(),
        hour: p.notime ? null : +p.local.slice(11, 13),
        month: m - 1,
        year: y,
        where,
        place: p.place || null,
        area,
      },
    };
  });
  const years = [...new Set(rows.map((r) => r.dim.year))].sort();
  // "Home" for the farthest-from-home fact: the middle of the everyday photos (never published as such).
  const homeRows = rows.filter((r) => r.dim.where === WHERE[0] && r.p.lat != null);
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const home = homeRows.length ? { lat: med(homeRows.map((r) => r.p.lat)), lon: med(homeRows.map((r) => r.p.lon)) } : null;

  const DIMS = [
    { key: 'where', title: 'Where', kind: 'h', order: WHERE, label: (v) => v },
    { key: 'dow', title: 'Day of the week', kind: 'v', order: [1, 2, 3, 4, 5, 6, 0], label: (v) => DOW[v], long: (v) => `${DOW_LONG[v]}s` },
    { key: 'hour', title: 'Time of day', kind: 'v', order: [...Array(24).keys()], label: (v) => (v % 6 === 0 ? hourLabel(v) : ''), long: hourLabel, thin: true },
    { key: 'month', title: 'Month', kind: 'v', order: [...Array(12).keys()], label: (v) => MON[v], long: (v) => MONTHS[v] },
    { key: 'year', title: 'Year', kind: 'v', order: years, label: (v) => String(v) },
    { key: 'area', title: 'States & countries', kind: 'h', top: 10, label: (v) => v },
    { key: 'place', title: 'Most photographed places', kind: 'h', top: 12, label: (v) => v },
  ];
  const filters = new Map(); // key -> Set of values

  const el = document.createElement('aside');
  el.id = 'dash';
  el.className = 'dash';
  el.hidden = true;
  el.setAttribute('aria-label', 'By the numbers');
  document.querySelector('#app').append(el);

  const pass = (r, except) => {
    for (const [k, set] of filters) if (k !== except && !set.has(r.dim[k])) return false;
    return true;
  };

  function stats(F) {
    const days = new Set(F.map((r) => r.date).filter(Boolean));
    const tripIds = new Set(F.filter((r) => r.t?.kind === 'trip' || (r.t && r.t.kind !== 'local')).map((r) => r.t.id));
    const outings = new Set(F.filter((r) => r.t?.kind === 'local').map((r) => r.t.id));
    const placesN = new Set(F.map((r) => r.dim.place).filter(Boolean)).size;
    const areas = new Set(F.map((r) => r.dim.area).filter(Boolean)).size;
    // Distance along each trip, photo to photo (flights count as the straight line).
    let km = 0;
    const byTrip = new Map();
    for (const r of F) if (r.p.lat != null && r.t && r.t.kind !== 'local') { if (!byTrip.has(r.t.id)) byTrip.set(r.t.id, []); byTrip.get(r.t.id).push(r.p); }
    for (const ps of byTrip.values()) { ps.sort((a, b) => a.t - b.t); for (let i = 1; i < ps.length; i++) km += kmBetween(ps[i - 1], ps[i]); }
    const videos = F.filter((r) => r.p.video).length;
    return { photos: F.length, videos, days: days.size, trips: tripIds.size, outings: outings.size, places: placesN, areas, miles: km * 0.621371 };
  }

  function facts(F) {
    const out = [];
    if (!F.length) return out;
    const byDay = new Map();
    for (const r of F) if (r.date) byDay.set(r.date, (byDay.get(r.date) || 0) + 1);
    if (!byDay.size) return out;
    const [bd, bn] = [...byDay].sort((a, b) => b[1] - a[1])[0];
    const [y, m, d] = bd.split('-').map(Number);
    const dayPlace = F.find((r) => r.date === bd && r.dim.place)?.dim.place;
    out.push({ k: 'Biggest day', v: `${DOW_LONG[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${MONTHS[m - 1]} ${d}, ${y}`, s: `${fmt(bn)} photos${dayPlace ? ` · ${dayPlace}` : ''}`, act: () => openPhotos(F.filter((r) => r.date === bd).map((r) => r.p)) });
    const hours = new Array(24).fill(0);
    F.forEach((r) => { if (r.dim.hour != null) hours[r.dim.hour]++; });
    const hh = hours.indexOf(Math.max(...hours));
    out.push({ k: 'Golden hour', v: `${hourLabel(hh)}–${hourLabel((hh + 1) % 24)}`, s: `when we take the most photos` });
    if (home) {
      const far = F.filter((r) => r.p.lat != null).map((r) => [r, kmBetween(home, r.p)]).sort((a, b) => b[1] - a[1])[0];
      if (far && far[1] > 30) out.push({ k: 'Farthest from home', v: far[0].dim.place, s: `${fmt(far[1] * 0.621371)} miles away`, act: () => far[0].t && showTrip(far[0].t) });
    }
    const tripsIn = [...new Set(F.map((r) => r.t).filter((t) => t && t.kind !== 'local'))];
    if (tripsIn.length) {
      const len = (t) => (new Date(t.end.slice(0, 10)) - new Date(t.start.slice(0, 10))) / 864e5 + 1;
      const lt = tripsIn.sort((a, b) => len(b) - len(a) || b.ps.length - a.ps.length)[0];
      out.push({ k: 'Longest trip', v: lt.title, s: `${len(lt)} ${len(lt) === 1 ? 'day' : 'days'} · ${lt.dates}`, act: () => showTrip(lt) });
    }
    const dated = F.filter((r) => r.date);
    const weekend = dated.filter((r) => r.dim.dow === 0 || r.dim.dow === 6).length;
    if (dated.length) out.push({ k: 'Weekend people', v: `${Math.round((weekend / dated.length) * 100)}%`, s: 'of these on a Saturday or Sunday' });
    if (!filters.size) out.push(...worldFacts());
    return out;
  }

  // Weather, sky and distance facts for everything (from the build's lookups).
  function worldFacts() {
    const X = D.facts || {}, out = [];
    const T = (id) => trips.get(id);
    const go = (id) => (T(id) ? () => showTrip(T(id)) : null);
    const day = (id) => (T(id) ? `${T(id).title} · ${T(id).dates}` : '');
    if (X.coldest && T(X.coldest.trip)) out.push({ k: 'Coldest day out', v: `High of ${X.coldest.f}°F`, s: day(X.coldest.trip), act: go(X.coldest.trip) });
    if (X.hottest && T(X.hottest.trip)) out.push({ k: 'Hottest day out', v: `${X.hottest.f}°F`, s: day(X.hottest.trip), act: go(X.hottest.trip) });
    if (X.snowiest && T(X.snowiest.trip)) out.push({ k: 'Out in the snow', v: `${X.snowiest.in}″ of snow`, s: day(X.snowiest.trip), act: go(X.snowiest.trip) });
    if (X.wettest && T(X.wettest.trip)) out.push({ k: 'Out in the rain anyway', v: `${X.wettest.in}″ of rain`, s: day(X.wettest.trip), act: go(X.wettest.trip) });
    if (X.sunsets) out.push({ k: 'Sunsets', v: fmt(X.sunsets), s: `photos in the last light, on ${fmt(X.sunset_days)} evenings`,
      act: () => openPhotos(rows.filter((r) => r.p.sun === 'sunset').map((r) => r.p)) });
    if (X.full_moons?.length) out.push({ k: 'Under a full moon', v: `${X.full_moons.length} nights`, s: 'out together when the moon was full',
      act: () => openPhotos(rows.filter((r) => r.p.moon === 'full').map((r) => r.p)) });
    const hols = [...new Set((X.holidays || []).map((h) => h.name.replace(/^the /, '')))];
    if (hols.length) out.push({ k: 'Holidays together', v: `${hols.length}`, s: hols.slice(0, 4).join(', ') + (hols.length > 4 ? '…' : '') });
    if (X.highest && T(X.highest.trip) && X.highest.m >= 200) out.push({ k: 'Highest point', v: `${Math.round(X.highest.m * 3.28084).toLocaleString()} ft`, s: T(X.highest.trip).title, act: go(X.highest.trip) });
    return out;
  }

  function chart(dim, F) {
    const counts = new Map();
    for (const r of rows) if (pass(r, dim.key)) { const v = r.dim[dim.key]; if (v != null) counts.set(v, (counts.get(v) || 0) + 1); }
    let keys = dim.order ? dim.order.filter((v) => counts.has(v) || dim.kind === 'v') : [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a));
    const sel = filters.get(dim.key);
    if (dim.top) {
      const top = keys.slice(0, dim.top);
      if (sel) for (const v of sel) if (!top.includes(v)) top.push(v);
      keys = top;
    }
    const max = Math.max(1, ...keys.map((k) => counts.get(k) || 0));
    const cls = (v) => (sel ? (sel.has(v) ? ' sel' : ' off') : '');
    const title = (v) => `${dim.long ? dim.long(v) : dim.label(v)}: ${fmt(counts.get(v) || 0)} photos`;
    let body;
    if (dim.kind === 'v') {
      body = `<div class="bars${dim.thin ? ' thin' : ''}">${keys.map((v) => `<button class="bar${cls(v)}" data-dim="${dim.key}" data-v="${esc(v)}" title="${esc(title(v))}">
        <span class="n">${dim.thin ? '' : fmt(counts.get(v) || 0)}</span><i style="height:${((counts.get(v) || 0) / max) * 100}%"></i><span class="l">${esc(dim.label(v))}</span></button>`).join('')}</div>`;
    } else {
      body = `<div class="rows">${keys.map((v) => `<button class="row${cls(v)}" data-dim="${dim.key}" data-v="${esc(v)}" title="${esc(title(v))}">
        <span class="l">${esc(dim.label(v))}</span><span class="track"><i style="width:${((counts.get(v) || 0) / max) * 100}%"></i></span><span class="n">${fmt(counts.get(v) || 0)}</span></button>`).join('')}</div>`;
    }
    return `<section class="card"><h4>${esc(dim.title)}${sel ? ` <button class="clear1" data-clear="${dim.key}">clear</button>` : ''}</h4>${body}</section>`;
  }

  function pillText(dim, set) {
    const vals = [...set].map((v) => (dim.long ? dim.long(v) : dim.label(v)));
    return vals.length > 2 ? `${vals.slice(0, 2).join(', ')} +${vals.length - 2}` : vals.join(' or ');
  }

  // How many are kisses: of everything, or of what's picked in the bars.
  function kisses(F) {
    if (!rows.some((r) => r.p.kiss)) return '';
    const n = F.filter((r) => r.p.kiss).length;
    return `<section class="kisses"><span class="kiss" aria-hidden="true">♥</span><p><b>${fmt(n)}</b> ${n === 1 ? 'kissing picture' : 'kissing pictures'}</p>
      ${n ? `<div><button data-kiss>A random kiss</button>${n > 1 ? '<button data-kisses>See them all</button>' : ''}</div>` : ''}</section>`;
  }

  function render() {
    const F = rows.filter((r) => pass(r));
    const st = stats(F);
    const pills = [...filters].map(([k, set]) => `<button class="pill" data-clear="${k}">${esc(pillText(DIMS.find((d) => d.key === k), set))} <b>×</b></button>`).join('');
    el.innerHTML = `
      <div class="dash-head">
        <div><p class="eyebrow">${filters.size ? 'Filtered' : 'All of it'}</p><h2>By the numbers</h2></div>
        <button class="icon-btn close" data-dash-close aria-label="Close">×</button>
      </div>
      <p class="dash-hint">${filters.size ? '' : 'Tap any bar to filter everything else, and the map.'}</p>
      ${filters.size ? `<div class="pills">${pills}<button class="pill clear-all" data-clear="*">Clear all</button></div>` : ''}
      <div class="big">
        <div><b>${fmt(st.photos)}</b><span>photos${st.videos ? ` · ${fmt(st.videos)} videos` : ''}</span></div>
        <div><b>${fmt(st.days)}</b><span>days together</span></div>
        <div><b>${fmt(st.trips)}</b><span>trips</span></div>
        <div><b>${fmt(st.outings)}</b><span>days out near home</span></div>
        <div><b>${fmt(st.places)}</b><span>places · ${fmt(st.areas)} states & countries</span></div>
        <div><b>${fmt(st.miles)}</b><span>miles of trips${!filters.size && st.miles > 1000 ? ` · ${Math.round(st.miles / 249.01)}% of the way around the Earth` : ''}</span></div>
      </div>
      ${F.length ? kisses(F) : ''}
      ${F.length ? `<div class="see-row"><button class="see" data-see>See ${filters.size ? 'these' : 'all'} ${fmt(F.length)} photos →</button>${F.length > 1 ? '<button class="see play" data-slides title="Slideshow"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg><span>Slideshow</span></button>' : ''}</div>` : ''}
      <section class="facts">${facts(F).map((f, i) => `<button class="fact" data-fact="${i}"${f.act ? '' : ' disabled'}><span>${esc(f.k)}</span><b>${esc(f.v)}</b><small>${esc(f.s)}</small></button>`).join('')}</section>
      <div class="grid">${DIMS.map((d) => chart(d, F)).join('')}</div>`;
    const fs = facts(F);
    el.querySelectorAll('[data-fact]').forEach((b) => b.addEventListener('click', () => fs[+b.dataset.fact].act?.()));
    el.querySelectorAll('[data-dim]').forEach((b) => b.addEventListener('click', () => {
      const dim = DIMS.find((d) => d.key === b.dataset.dim);
      const raw = b.dataset.v;
      const v = ['dow', 'hour', 'month', 'year'].includes(dim.key) ? Number(raw) : raw;
      const set = filters.get(dim.key) || new Set();
      set.has(v) ? set.delete(v) : set.add(v);
      set.size ? filters.set(dim.key, set) : filters.delete(dim.key);
      update();
    }));
    el.querySelectorAll('[data-clear]').forEach((b) => b.addEventListener('click', () => {
      b.dataset.clear === '*' ? filters.clear() : filters.delete(b.dataset.clear);
      update();
    }));
    el.querySelector('[data-kiss]')?.addEventListener('click', () => kiss(F.map((r) => r.p)));
    el.querySelector('[data-kisses]')?.addEventListener('click', () => openPhotos(F.filter((r) => r.p.kiss).map((r) => r.p)));
    el.querySelector('[data-see]')?.addEventListener('click', () => openPhotos(F.map((r) => r.p)));
    el.querySelector('[data-slides]')?.addEventListener('click', () => slideshow(F.map((r) => r.p),
      filters.size ? [...filters].map(([k, set]) => pillText(DIMS.find((d) => d.key === k), set)).join(' · ') : 'All of it'));
    el.querySelector('[data-dash-close]').addEventListener('click', close);
  }

  function update() {
    render();
    const F = filters.size ? rows.filter((r) => pass(r)) : null;
    onFilter(F ? new Set(F.map((r) => r.p.id)) : null, filters.size ? [...filters].map(([k, set]) => pillText(DIMS.find((d) => d.key === k), set)).join(' · ') : '');
  }
  function open() { render(); el.hidden = false; }
  function close() { el.hidden = true; }
  return {
    open, close, toggle: () => (el.hidden ? open() : close()),
    clear: () => { filters.clear(); update(); },
    get isOpen() { return !el.hidden; },
  };
}
