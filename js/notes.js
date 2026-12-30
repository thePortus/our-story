// Her side of the story: memories, small corrections and missing moments, added from any device that can open the map.
// They're kept on that device (encrypted with the map's own key), show on the map straight away, and go to the map's
// keeper as one encrypted file. `ourmap import` adds them, and the next publish shows them everywhere.
//
// A file always holds everything this device still has, so a lost message costs nothing. Once a published map includes
// a change (site.notes.merged[device] >= the change's time) the local copy is dropped.
//
// Two people can remember the same thing: `memory` is hers and `mine` is the keeper's, shown one above the other. A device
// writes its own side only. site.notes.mine lists the keeper's devices; every other device is hers.
//
// Keys: t:<trip> memory, title · p:<photo> memory, hide, place, date · s:<place or sky> memory · m:<id> moment · #note note
import * as C from './crypto.js?v=c45cda6e21';

const BEGIN = '-----BEGIN MAP NOTES-----', END = '-----END MAP NOTES-----';
const LIMIT = { memory: 20000, title: 200, note: 20000 };
// A phone hands the file to its share menu; a computer gets steps for attaching it to an email.
const PHONE = matchMedia('(pointer: coarse)').matches, DEVICE = PHONE ? 'phone' : 'computer';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function createNotes({ D, meta, key, esc, dayLong, media, onChange, go, fix }) {
  const who = D.site.notes || {}, to = who.to || 'the mapmaker';
  const store = `ourmap:notes:${meta.kdf?.salt || 'plain'}`;
  const trips = new Map(D.trips.map((t) => [t.id, t])), photos = new Map(D.photos.map((p) => [p.id, p]));
  const places = new Map([...(D.places || []), ...(D.skies || [])].map((x) => [x.id, x]));
  const moments = new Map((D.moments || []).map((m) => [m.id, m]));
  const origin = new Map(); // what the published map says, to undo back to
  let E = { v: 1, dev: '', last: 0, sent: 0, edits: {} };

  const keeper = () => !!who.mine?.includes(E.dev);
  const prop = (f) => (f === 'hide' ? 'hidden' : f === 'memory' && keeper() ? 'mine' : f); // where a photo or trip holds it
  const target = (id) => ({ t: trips, p: photos, s: places }[id[0]]?.get(id.slice(2)));
  function base(id, f) {
    if (id === '#note') return '';
    if (id[0] === 'm') return moments.get(id.slice(2)) || null;
    if (f === 'place') { const p = raw(id); return p?.lat != null ? { lat: p.lat, lon: p.lon } : null; }
    if (f === 'date') { const p = raw(id); return p && !p.undated ? { d: p.local.slice(0, 10), t: p.notime ? '' : p.local.slice(11, 16) } : null; }
    const k = `${id}/${f}`;
    if (!origin.has(k)) origin.set(k, target(id)?.[prop(f)] || (f === 'hide' ? false : ''));
    return origin.get(k);
  }
  // A photo as published, from before any of her fixes touched it.
  const RAW = ['lat', 'lon', 'place', 'region', 'approx', 'local', 'undated', 'notime', 'sun', 'moon'], raws = new Map();
  function raw(id) {
    const p = target(id);
    if (p && !raws.has(id)) raws.set(id, Object.fromEntries(RAW.map((k) => [k, p[k]])));
    return raws.get(id);
  }
  const value = (id, f) => { const b = base(id, f), e = E.edits[id]?.[f]; return e ? e.v : b; };

  // ---------------------------------------------------------------- keeping them on this device
  async function load() {
    const raw = localStorage.getItem(store);
    if (raw) {
      try { E = { ...E, ...JSON.parse(meta.encrypted ? new TextDecoder().decode(await C.decrypt(key, C.fromB64(raw))) : raw) }; } catch {
        try { localStorage.setItem(`${store}:unreadable:${Date.now()}`, raw); } catch { /* full: the original is still there */ } // never throw her words away
      }
    }
    E.dev ||= [...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const merged = who.merged?.[E.dev] || 0;
    for (const [id, e] of Object.entries(E.edits)) {
      for (const f of Object.keys(e)) if (e[f].t <= merged) delete e[f];
      if (!Object.keys(e).length) delete E.edits[id];
    }
    Object.keys(E.edits).forEach(apply);
    // Pictures she left out go before anything is drawn.
    const gone = new Set(Object.keys(E.edits).filter((id) => id[0] === 'p' && E.edits[id].hide?.v).map((id) => id.slice(2)));
    if (gone.size) {
      D.photos = D.photos.filter((p) => !gone.has(p.id));
      for (const t of D.trips) { t.photos = t.photos.filter((id) => !gone.has(id)); if (gone.has(t.cover)) t.cover = t.photos[0]; }
      for (const pl of D.places || []) { pl.photos = pl.photos.filter((id) => !gone.has(id)); if (gone.has(pl.cover)) pl.cover = pl.photos[0]; }
    }
  }
  let saving = Promise.resolve(), failed = false;
  function save() {
    saving = saving.then(async () => { // one at a time, so an older write can never land on a newer one
      const json = JSON.stringify(E);
      localStorage.setItem(store, meta.encrypted ? C.toB64(await C.encrypt(key, new TextEncoder().encode(json))) : json);
      navigator.storage?.persist?.().catch(() => {});
      failed = false;
    }).catch(() => { failed = true; }).then(() => document.body.classList.toggle('notes-unsaved', failed));
    return saving;
  }
  function apply(id) {
    const x = target(id), e = E.edits[id] || {};
    if (!x) return;
    for (const f of ['memory', 'title']) if (e[f] || origin.has(`${id}/${f}`)) x[prop(f)] = value(id, f);
    if (id[0] === 'p' && (e.place || e.date || raws.has(id))) applyFix(id, x, e);
  }
  // Her pin and date, shown here right away. The photo joins its new day once it's published.
  function applyFix(id, p, e) {
    Object.assign(p, raw(id));
    if (e.place?.v) {
      const { lat, lon } = e.place.v, b = D.site.home_bounds;
      let near = null, best = 0.07 ** 2; // about 8 km: close enough to borrow a town's name
      for (const q of D.photos) if (q !== p && q.place && q.lat != null) { const d = (q.lat - lat) ** 2 + ((q.lon - lon) * Math.cos(lat * Math.PI / 180)) ** 2; if (d < best) { best = d; near = q.place; } }
      Object.assign(p, { lat, lon, place: near || 'Your pin', approx: undefined, region: lon >= b[0][0] && lon <= b[1][0] && lat >= b[0][1] && lat <= b[1][1] ? 'home' : 'away' });
    }
    if (e.date?.v) Object.assign(p, { local: `${e.date.v.d}T${e.date.v.t || '12:00'}`, undated: undefined, notime: !e.date.v.t || undefined, sun: undefined, moon: undefined });
  }
  function openFix(id, done = () => {}) {
    const p = target(id), e = E.edits[id] || {};
    fix.open(p, { place: value(id, 'place'), date: value(id, 'date') }, {
      changed: !!(e.place || e.date) && !(same(value(id, 'place'), base(id, 'place')) && same(value(id, 'date'), base(id, 'date'))),
      save: (c) => { for (const [f, v] of Object.entries(c)) put(id, f, v); done(); },
      revert: () => { for (const f of ['place', 'date']) if (E.edits[id]?.[f]) put(id, f, base(id, f)); done(); },
    });
  }
  function put(id, f, v) {
    const b = base(id, f), e = E.edits[id] || {}, back = same(v, b);
    if (back ? !e[f] : e[f] && same(e[f].v, v)) return;
    E.last = Math.max(E.last + 1, Date.now());
    // Undone before it was ever sent: forget it. Already sent: the original has to be sent too.
    if (back && !e[f].s) delete e[f];
    else e[f] = { v, t: E.last, ...(e[f]?.s ? { s: 1 } : {}) };
    if (Object.keys(e).length) E.edits[id] = e; else delete E.edits[id];
    apply(id);
    save();
    onChange(id, f);
    badge();
  }
  const changed = () => Object.keys(E.edits).filter((id) => id === '#note' || id[0] === 'm' || target(id));
  const unsent = () => changed().filter((id) => Object.values(E.edits[id]).some((x) => x.t > E.sent)).length;

  // ---------------------------------------------------------------- the box under a trip, photo, place or sky
  const PEN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-5L16 4l4 4L9 19zM14 6l4 4"/></svg>';
  const PIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-6.5-7-11.5a7 7 0 0 1 14 0C19 14.5 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.3"/></svg>';
  const pending = (id) => Object.values(E.edits[id] || {}).some((x) => x.t > E.sent);
  function inner(id) {
    const text = value(id, 'memory'), mine = !!E.edits[id]?.memory, hid = id[0] === 'p' && value(id, 'hide');
    if (hid) return `<p class="mem-by">Left out of the map from the next time you open it.</p><button type="button" class="mem-back">Put it back</button>${pending(id) ? `<p class="mem-wait">Not sent to ${esc(to)} yet. <button type="button" class="mem-send">Send…</button></p>` : ''}`;
    const [me, them] = keeper() ? [who.to, who.from] : [who.from, who.to], theirs = target(id)?.[keeper() ? 'memory' : 'mine'];
    const said = (by, words) => (words ? `<p class="mem-by">${by}</p><p class="mem-text">${esc(words)}</p>` : '');
    return `${said(them ? `${esc(them)} remembers` : 'A memory', theirs)}${said(mine || !me ? 'You remember' : `${esc(me)} remembers`, text)}
      <button type="button" class="mem-edit">${PEN}${text ? 'Change' : 'Add your memory'}</button>${id[0] === 'p' ? `<button type="button" class="mem-fix">${PIN}Fix the date or place</button>` : ''}${pending(id) ? `<p class="mem-wait">Not sent to ${esc(to)} yet. <button type="button" class="mem-send">Send…</button></p>` : ''}${mailBtn(id)}`;
  }
  // One trip, picture, place, sky or moment as an email, written and addressed, with a link that opens it on the map.
  // Her own mail app sends it, so nothing leaves the device until she presses send there.
  const MAIL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v12H4zM4 7l8 6 8-6"/></svg>';
  function letter(id) {
    const k = id.slice(2), x = id[0] === 'm' ? allMoments().find((m) => m.id === k) : target(id);
    if (!x) return null;
    const sky = (D.skies || []).includes(x), t = id[0] === 'p' && trips.get(x.trip);
    const day = id[0] === 't' ? x.dates || x.when : id[0] === 'p' ? !x.undated && dayLong(x.local.slice(0, 10)) : x.date ? dayLong(x.date) : x.when;
    const where = id[0] === 't' ? (x.places || []).slice(0, 4).join(', ') : x.place;
    const title = id[0] === 'p' ? `A picture from ${t?.title || x.place || day || 'our map'}` : x.title;
    const words = id[0] === 'm' ? [[x.by === 'mine' ? who.to : who.from, x.memory]] : [[who.to, x.mine], [who.from, x.memory]];
    const said = words.filter(([, w]) => w).map(([by, w]) => `${by ? `${by} remembers:\n` : ''}${w.length > 700 ? `${w.slice(0, 700).trimEnd()}…` : w}`);
    const link = `${location.origin}${location.pathname}#${{ t: 'trip', p: 'photo', m: 'moment' }[id[0]] || (sky ? 'sky' : 'place')}=${encodeURIComponent(k)}`;
    return { subject: title, body: [[title, [day, where].filter(Boolean).join(' · ')].filter(Boolean).join('\n'), x.caption, ...said, `See it on our map:\n${link}`].filter(Boolean).join('\n\n') };
  }
  const mailBtn = (id) => {
    const l = who.email && letter(id);
    return l ? `<div class="mem-mail" data-mail="${esc(id)}"><a href="mailto:${esc(who.email)}?subject=${encodeURIComponent(l.subject)}&amp;body=${encodeURIComponent(l.body.replace(/\n/g, '\r\n'))}">${MAIL}${esc(who.email_button)}</a><p role="status"></p></div>` : '';
  };
  // Many computers have no mail app set up, and then a mail link does nothing at all: so there's always another way.
  function wireMail(root) {
    for (const el of root.querySelectorAll('.mem-mail')) {
      const say = el.querySelector('p');
      el.querySelector('a').onclick = () => {
        if (say.firstChild) return;
        say.innerHTML = `Your email should open with it all written. Just press send there. <br>Nothing opened? <button type="button">Copy the message</button> and email it to <b>${esc(who.email)}</b>`;
        say.querySelector('button').onclick = async (e) => {
          const b = e.currentTarget;
          try { await navigator.clipboard.writeText(letter(el.dataset.mail).body); b.textContent = 'Copied. Now paste it'; } catch { b.textContent = "This browser won't copy it"; }
        };
      };
    }
  }
  const box = (id) => `<div class="mem" data-mem="${esc(id)}">${inner(id)}</div>`;
  function wire(root) {
    for (const el of root.querySelectorAll('.mem')) {
      const id = el.dataset.mem;
      const show = () => { el.classList.remove('open'); el.innerHTML = inner(id); hook(); };
      el.redraw = show;
      const hook = () => {
        el.querySelector('.mem-edit')?.addEventListener('click', edit);
        wireMail(el);
        el.querySelector('.mem-send')?.addEventListener('click', () => open());
        el.querySelector('.mem-fix')?.addEventListener('click', () => openFix(id));
        el.querySelector('.mem-back')?.addEventListener('click', () => { put(id, 'hide', false); show(); });
      };
      const edit = () => {
        el.classList.add('open');
        el.innerHTML = `<label>What do you remember?<textarea rows="4" maxlength="${LIMIT.memory}"></textarea></label>
          ${id[0] === 't' ? `<label>What should we call it?<input type="text" maxlength="${LIMIT.title}" autocomplete="off"></label>` : ''}
          <div class="mem-acts"><button type="button" class="mem-done">Done</button>${id[0] === 'p' ? '<button type="button" class="mem-hide">Leave this picture out</button>' : ''}<span>Saved as you type</span></div>`;
        const ta = el.querySelector('textarea'), ti = el.querySelector('input');
        ta.value = value(id, 'memory');
        ta.oninput = () => put(id, 'memory', ta.value.trim());
        if (ti) { ti.value = value(id, 'title'); ti.oninput = () => put(id, 'title', ti.value.trim() || base(id, 'title')); }
        el.querySelector('.mem-done').onclick = show;
        const hide = el.querySelector('.mem-hide');
        if (hide) hide.onclick = () => { put(id, 'hide', true); show(); };
        ta.focus();
      };
      hook();
    }
  }

  // ---------------------------------------------------------------- the page with everything she's added
  const page = document.createElement('div');
  page.className = 'notes-page';
  page.hidden = true;
  page.setAttribute('role', 'dialog'); page.setAttribute('aria-modal', 'true'); page.setAttribute('aria-label', 'Your side of the story');
  document.body.append(page);
  const niceDate = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') ? dayLong(d) : '');

  const clock = (t) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
  // Pictures nobody could place: dated ones first, since those are easier to remember.
  const lost = () => D.photos.filter((p) => p.lat == null && !value(`p:${p.id}`, 'hide')).sort((a, b) => !!a.undated - !!b.undated || a.t - b.t);
  let showing = 24;

  function describe(id) {
    const e = E.edits[id];
    if (id === '#note') return [`Just for ${to}`, e.note.v || 'Note removed'];
    if (id[0] === 'm') { const m = e.moment.v; return m ? [m.title, [niceDate(m.date), m.place, m.memory].filter(Boolean).join(' · ')] : [base(id)?.title || 'A moment', 'Taken off']; }
    const x = target(id), name = id[0] === 'p' ? (trips.get(x.trip)?.title ? `A picture from ${trips.get(x.trip).title}` : 'A picture') : x.title;
    const bits = [];
    if (e.hide) bits.push(e.hide.v ? 'Left out' : 'Put back');
    if (e.place) bits.push(e.place.v ? `Place: ${x.place}` : 'Place removed');
    if (e.date) bits.push(e.date.v ? `Date: ${niceDate(e.date.v.d)}${e.date.v.t ? `, ${clock(e.date.v.t)}` : ''}` : 'Date removed');
    if (e.title) bits.push(`Renamed from “${base(id, 'title')}”`);
    if (e.memory) bits.push(e.memory.v || 'Memory removed');
    return [name, bits.join(' · ')];
  }
  const FORM = ['title', 'date', 'place', 'memory'];
  const draft = () => { const f = page.querySelector('.np-moment'); return f && FORM.map((k) => f.elements[k].value); };
  function open(fresh = false) {
    const mine = changed().sort((a, b) => Math.max(...Object.values(E.edits[b]).map((x) => x.t)) - Math.max(...Object.values(E.edits[a]).map((x) => x.t)));
    const lostOnes = lost(), shortDay = (l) => new Date(`${l.slice(0, 10)}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const top = page.scrollTop, was = page.hidden, half = was || fresh ? null : draft(); // a half-written moment survives a redraw
    page.innerHTML = `<div class="np-in"><button class="x" aria-label="Close">×</button>
      <h2>Your side of the story</h2>
      <p>Open any trip, picture or place on the map and tap “Add your memory”. What you write shows on this ${DEVICE} right away. <b>${esc(to)} gets it when you press “Send to ${esc(to)}”</b> at the bottom of this page.</p>
      <h3>Add a moment that's missing</h3>
      <form class="np-moment"><label>What was it?<input name="title" type="text" maxlength="200" required autocomplete="off"></label>
        <div class="two"><label>When?<input name="date" type="date" required></label><label>Where?<input name="place" type="text" maxlength="200" autocomplete="off"></label></div>
        <label>What do you remember?<textarea name="memory" rows="3" maxlength="${LIMIT.memory}"></textarea></label>
        <button type="submit">Add this moment</button></form>
      <h3>A note just for ${esc(to)}</h3>
      <textarea class="np-note" rows="3" maxlength="${LIMIT.note}" aria-label="A note just for ${esc(to)}" placeholder="Something to fix, or anything else. It won't show on the map."></textarea>
      <button class="np-note-done">Save note</button><p class="np-note-msg" role="status"></p>
      ${lostOnes.length ? `<h3>Do you know where these were?</h3><p>${lostOnes.length.toLocaleString()} ${lostOnes.length > 1 ? "pictures aren't" : "picture isn't"} on the map yet. Tap any you remember, and put it where it belongs.</p>
        <div class="np-grid">${lostOnes.slice(0, showing).map((p) => `<button data-pid="${esc(p.id)}" aria-label="Place this picture"><img alt=""><span>${p.undated ? 'no date' : esc(shortDay(p.local))}</span></button>`).join('')}</div>${lostOnes.length > showing ? '<button class="np-more">Show more</button>' : ''}` : ''}
      ${mine.length ? `<h3>What you've added</h3><ul class="np-list">${mine.map((id) => { const [h, d] = describe(id); return `<li data-id="${esc(id)}">${id[0] === 'p' ? '<img alt="">' : ''}<div><b>${esc(h)}</b><span>${esc(d)}</span></div>
        ${id === '#note' || id[0] === 'm' || E.edits[id].hide?.v ? '' : '<button class="see">Open</button>'}<button class="undo">Undo</button></li>`; }).join('')}</ul>` : ''}</div>
      <div class="np-bar"></div>`;
    how = false;
    drawBar();
    page.hidden = false;
    page.scrollTop = was ? 0 : top;
    const q = (s) => page.querySelector(s);
    q('.x').onclick = close;
    if (was) q('.x').focus();
    const f = q('.np-moment');
    f.onsubmit = (ev) => {
      ev.preventDefault();
      const v = Object.fromEntries(FORM.map((k) => [k, f.elements[k].value.trim()]));
      if (!v.title || !v.date) return;
      const id = `${E.dev}${Date.now().toString(36)}`;
      put(`m:${id}`, 'moment', { id, ...v, ...(keeper() ? { by: 'mine' } : {}) });
      open(true);
    };
    half?.forEach((v, i) => { f.elements[FORM[i]].value = v; });
    const note = q('.np-note');
    note.value = value('#note', 'note');
    note.oninput = () => put('#note', 'note', note.value.trim());
    q('.np-note-done').onclick = () => {
      open();
      if (value('#note', 'note')) q('.np-note-msg').textContent = `Saved on this ${DEVICE}. To get it to ${to}, press “Send to ${to}” below.`;
    };
    page.querySelectorAll('.np-grid button').forEach((b) => {
      media(b.dataset.pid, 't').then((u) => { b.querySelector('img').src = u; }).catch(() => {});
      b.onclick = () => openFix(`p:${b.dataset.pid}`, () => { if (!page.hidden) open(); });
    });
    if (q('.np-more')) q('.np-more').onclick = () => { showing += 48; open(); };
    page.querySelectorAll('.np-list li').forEach((li) => {
      const { id } = li.dataset;
      if (id[0] === 'p') media(id.slice(2), 't').then((u) => { li.querySelector('img').src = u; }).catch(() => {});
      li.querySelector('.undo').onclick = () => { for (const k of Object.keys(E.edits[id] || {})) put(id, k, base(id, k)); open(); };
      const see = li.querySelector('.see');
      if (see) see.onclick = () => { close(); go(id); };
    });
  }
  function close() { page.hidden = true; page.innerHTML = ''; }
  document.addEventListener('keydown', (e) => {
    if (page.hidden || fix?.isOpen) return;
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
  }, true);

  // ---------------------------------------------------------------- sending
  async function bundle() {
    const edits = {};
    for (const id of changed()) edits[id] = Object.fromEntries(Object.entries(E.edits[id]).map(([f, x]) => [f, { v: x.v, t: x.t }]));
    const upTo = E.last, json = new TextEncoder().encode(JSON.stringify({ v: 1, dev: E.dev, t: upTo, edits }));
    const b64 = C.toB64(meta.encrypted ? await C.encrypt(key, json) : json).replace(/.{76}/g, '$&\n');
    const d = new Date(), pad = (x) => String(x).padStart(2, '0');
    const name = `map-notes-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.txt`;
    return { upTo, file: new File([`${BEGIN}\n${b64}\n${END}\n`], name, { type: 'text/plain' }) };
  }
  function markSent(upTo) {
    E.sent = Math.max(E.sent, upTo);
    for (const e of Object.values(E.edits)) for (const x of Object.values(e)) if (x.t <= upTo) x.s = 1;
    save();
    badge();
    document.querySelectorAll('.mem:not(.open)').forEach((el) => el.redraw?.()); // no more "not sent yet"
  }
  // The bar at the bottom of the page: always there, always saying whether it's been sent.
  let ready = null, how = false;
  function drawBar() {
    const bar = page.querySelector('.np-bar');
    if (!bar) return;
    const n = unsent(), any = changed().length;
    ready = null;
    if (any) bundle().then((b) => { if (b.upTo === E.last) ready = b; }); // made ahead: a phone only opens its share menu straight from a tap
    if (how && any) return;
    bar.className = `np-bar${n ? ' waiting' : ''}`;
    bar.innerHTML = `<div class="np-bar-in"><p role="status">${n ? `<b>${n} ${n > 1 ? 'things' : 'thing'} not sent to ${esc(to)} yet</b><small>Until you send, it's only on this ${DEVICE}. Best to send the same day.</small>`
      : any ? `<b>All sent to ${esc(to)}</b>` : `<b>Nothing to send yet</b><small>Add a memory, a fix or a note first.</small>`}</p>
      <button class="send${n ? '' : ' quiet'}"${any ? '' : ' disabled'}>${any && !n ? 'Send again' : `Send to ${esc(to)}`}</button></div>`;
    bar.querySelector('.send').onclick = send;
  }
  async function send() {
    const b = ready?.upTo === E.last ? ready : await bundle();
    if (PHONE && navigator.canShare?.({ files: [b.file] })) {
      try { await navigator.share({ files: [b.file] }); markSent(b.upTo); return open(); } catch (e) {
        if (e.name === 'AbortError') return; // closed the share menu: nothing was sent
      }
    }
    steps();
  }
  // On a computer (or a phone that can't share a file): she sends it herself, one plain step at a time.
  function steps() {
    how = true;
    const bar = page.querySelector('.np-bar');
    bar.className = 'np-bar waiting how';
    bar.innerHTML = `<div class="np-how"><button class="x" aria-label="Close">×</button><h3>Send it to ${esc(to)} from this ${DEVICE}</h3>
      <ol><li><button class="get">Download the file</button><span class="got" role="status"></span></li>
        <li>Open your email, start a message to ${esc(to)}, and <b>attach that file</b>.</li>
        <li>Send the email, then press <button class="sent">I've sent it</button></li></ol>
      <p>No attachment? <button class="copy">Copy it as text</button> and paste that into the email or a message instead. It looks like gibberish because it's locked; ${esc(to)}'s copy of the map can read it.</p></div>`;
    const q = (x) => bar.querySelector(x);
    let upTo = 0; // what she actually took with her
    const took = (b) => { upTo = b.upTo; q('.sent').classList.add('on'); };
    q('.get').onclick = async () => {
      const b = await bundle(), a = document.createElement('a');
      a.href = URL.createObjectURL(b.file); a.download = b.file.name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      took(b);
      q('.got').innerHTML = `It's in your Downloads folder: <b>${esc(b.file.name)}</b>`;
    };
    q('.copy').onclick = async () => {
      const b = await bundle();
      try { await navigator.clipboard.writeText(await b.file.text()); took(b); q('.copy').textContent = 'Copied. Now paste it'; } catch { q('.copy').textContent = "This browser won't copy it. Please use the file"; }
    };
    q('.sent').onclick = () => {
      if (!upTo) { q('.got').textContent = 'Download the file first, or copy the text.'; return; }
      markSent(upTo); open();
    };
    q('.x').onclick = () => { how = false; drawBar(); };
    q('.get').focus();
  }

  // ---------------------------------------------------------------- the link on the title card, and moments she's added
  let link = null;
  function badge() { drawBar(); if (link) { const n = unsent(); link.innerHTML = `Your side${n ? ` <i>${n} to send</i>` : ''}`; } }
  function setLink(el) { link = el; el.hidden = false; badge(); }
  function allMoments() {
    const out = new Map(moments);
    for (const [id, e] of Object.entries(E.edits)) if (id[0] === 'm') { if (e.moment.v) out.set(id.slice(2), e.moment.v); else out.delete(id.slice(2)); }
    return [...out.values()];
  }
  return { on: !!D.site.notes, to, unsent, load, box, wire, mailBtn, wireMail, open, close, setLink, allMoments, signer: (m) => (m.by === 'mine' ? who.to : who.from), get isOpen() { return !page.hidden || !!fix?.isOpen; } };
}
