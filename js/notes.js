// Her side of the story: memories, small corrections and missing moments, added from any device that can open the map.
// They're kept on that device (encrypted with the map's own key), show on the map straight away, and go to the map's
// keeper as one encrypted file. `ourmap import` adds them, and the next publish shows them everywhere.
//
// A file always holds everything this device still has, so a lost message costs nothing. Once a published map includes
// a change (site.notes.merged[device] >= the change's time) the local copy is dropped.
//
// Keys: t:<trip> memory, title · p:<photo> memory, hide · s:<place or sky> memory · m:<id> moment · #note note
import * as C from './crypto.js?v=56f560d214';

const BEGIN = '-----BEGIN MAP NOTES-----', END = '-----END MAP NOTES-----';
const LIMIT = { memory: 20000, title: 200, note: 20000 };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function createNotes({ D, meta, key, esc, dayLong, media, onChange, go }) {
  const who = D.site.notes || {}, to = who.to || 'the mapmaker';
  const store = `ourmap:notes:${meta.kdf?.salt || 'plain'}`;
  const trips = new Map(D.trips.map((t) => [t.id, t])), photos = new Map(D.photos.map((p) => [p.id, p]));
  const places = new Map([...(D.places || []), ...(D.skies || [])].map((x) => [x.id, x]));
  const moments = new Map((D.moments || []).map((m) => [m.id, m]));
  const origin = new Map(); // what the published map says, to undo back to
  let E = { v: 1, dev: '', last: 0, sent: 0, edits: {} };

  const target = (id) => ({ t: trips, p: photos, s: places }[id[0]]?.get(id.slice(2)));
  function base(id, f) {
    if (id === '#note') return '';
    if (id[0] === 'm') return moments.get(id.slice(2)) || null;
    const k = `${id}/${f}`;
    if (!origin.has(k)) origin.set(k, target(id)?.[f === 'hide' ? 'hidden' : f] || (f === 'hide' ? false : ''));
    return origin.get(k);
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
    for (const f of ['memory', 'title']) if (e[f] || origin.has(`${id}/${f}`)) x[f] = value(id, f);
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
  function inner(id) {
    const text = value(id, 'memory'), mine = !!E.edits[id]?.memory, hid = id[0] === 'p' && value(id, 'hide');
    if (hid) return `<p class="mem-by">Left out of the map from the next time you open it.</p><button type="button" class="mem-back">Put it back</button>`;
    return `${text ? `<p class="mem-by">${mine || !who.from ? 'You remember' : `${esc(who.from)} remembers`}</p><p class="mem-text">${esc(text)}</p>` : ''}
      <button type="button" class="mem-edit">${PEN}${text ? 'Change' : 'Add your memory'}</button>`;
  }
  const box = (id) => `<div class="mem" data-mem="${esc(id)}">${inner(id)}</div>`;
  function wire(root) {
    for (const el of root.querySelectorAll('.mem')) {
      const id = el.dataset.mem;
      const show = () => { el.classList.remove('open'); el.innerHTML = inner(id); hook(); };
      const hook = () => {
        el.querySelector('.mem-edit')?.addEventListener('click', edit);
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

  function describe(id) {
    const e = E.edits[id];
    if (id === '#note') return [`Just for ${to}`, e.note.v || 'Note removed'];
    if (id[0] === 'm') { const m = e.moment.v; return m ? [m.title, [niceDate(m.date), m.place, m.memory].filter(Boolean).join(' · ')] : [base(id)?.title || 'A moment', 'Taken off']; }
    const x = target(id), name = id[0] === 'p' ? (trips.get(x.trip)?.title ? `A picture from ${trips.get(x.trip).title}` : 'A picture') : x.title;
    const bits = [];
    if (e.hide) bits.push(e.hide.v ? 'Left out' : 'Put back');
    if (e.title) bits.push(`Renamed from “${base(id, 'title')}”`);
    if (e.memory) bits.push(e.memory.v || 'Memory removed');
    return [name, bits.join(' · ')];
  }
  const FORM = ['title', 'date', 'place', 'memory'];
  const draft = () => { const f = page.querySelector('.np-moment'); return f && FORM.map((k) => f.elements[k].value); };
  async function open(fresh = false) {
    const mine = changed().sort((a, b) => Math.max(...Object.values(E.edits[b]).map((x) => x.t)) - Math.max(...Object.values(E.edits[a]).map((x) => x.t)));
    const n = unsent(), b = mine.length ? await bundle() : null; // ready before the tap: the share sheet must open at once
    const top = page.scrollTop, was = page.hidden, half = was || fresh ? null : draft(); // a half-written moment survives a redraw
    page.innerHTML = `<div class="np-in"><button class="x" aria-label="Close">×</button>
      <h2>Your side of the story</h2>
      <p>Open any trip, picture or place on the map and tap “Add your memory”. What you write shows here on your ${matchMedia('(pointer: coarse)').matches ? 'phone' : 'device'} right away. Send it to ${esc(to)} and it becomes part of the map for both of you.</p>
      ${n ? `<div class="np-send"><p>${n} ${n > 1 ? 'things' : 'thing'} to send to ${esc(to)}</p><button class="send">Send to ${esc(to)}</button><p class="send-msg" role="status"></p>
        <small>Please send them the same day if you can. Until then they're only on this device, and some phones clear a website's notes after a week.</small></div>`
      : mine.length ? `<div class="np-send done"><p>All sent to ${esc(to)}.</p><button class="send again">Send again</button><p class="send-msg" role="status"></p></div>` : ''}
      <h3>Add a moment that's missing</h3>
      <form class="np-moment"><label>What was it?<input name="title" type="text" maxlength="200" required autocomplete="off"></label>
        <div class="two"><label>When?<input name="date" type="date" required></label><label>Where?<input name="place" type="text" maxlength="200" autocomplete="off"></label></div>
        <label>What do you remember?<textarea name="memory" rows="3" maxlength="${LIMIT.memory}"></textarea></label>
        <button type="submit">Add this moment</button></form>
      <h3>A note just for ${esc(to)}</h3>
      <textarea class="np-note" rows="3" maxlength="${LIMIT.note}" aria-label="A note just for ${esc(to)}" placeholder="Something to fix, or anything else. It won't show on the map."></textarea>
      <button class="np-note-done">Done</button>
      ${mine.length ? `<h3>What you've added</h3><ul class="np-list">${mine.map((id) => { const [h, d] = describe(id); return `<li data-id="${esc(id)}">${id[0] === 'p' ? '<img alt="">' : ''}<div><b>${esc(h)}</b><span>${esc(d)}</span></div>
        ${id === '#note' || id[0] === 'm' || E.edits[id].hide?.v ? '' : '<button class="see">Open</button>'}<button class="undo">Undo</button></li>`; }).join('')}</ul>` : ''}</div>`;
    page.hidden = false;
    page.scrollTop = was ? 0 : top;
    const q = (s) => page.querySelector(s);
    q('.x').onclick = close;
    if (was) q('.x').focus();
    if (b) q('.send').onclick = () => send(b, q('.send-msg'));
    const f = q('.np-moment');
    f.onsubmit = (ev) => {
      ev.preventDefault();
      const v = Object.fromEntries(FORM.map((k) => [k, f.elements[k].value.trim()]));
      if (!v.title || !v.date) return;
      const id = `${E.dev}${Date.now().toString(36)}`;
      put(`m:${id}`, 'moment', { id, ...v });
      open(true);
    };
    half?.forEach((v, i) => { f.elements[FORM[i]].value = v; });
    const note = q('.np-note');
    note.value = value('#note', 'note');
    note.oninput = () => put('#note', 'note', note.value.trim());
    q('.np-note-done').onclick = () => open();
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
    if (page.hidden) return;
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
  }
  async function send(b, msg) {
    if (E.last !== b.upTo) b = await bundle(); // the note was edited since this page was drawn
    if (navigator.canShare?.({ files: [b.file] })) {
      try { await navigator.share({ files: [b.file] }); markSent(b.upTo); return open(); } catch (e) {
        if (e.name === 'AbortError') return; // closed the share sheet: nothing was sent
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b.file);
    a.download = b.file.name;
    a.click();
    msg.innerHTML = `Saved to your downloads as <b>${esc(b.file.name)}</b>. Attach it to an email or a text to ${esc(to)}. <button>I've sent it</button>`;
    msg.querySelector('button').onclick = () => { markSent(b.upTo); open(); };
  }

  // ---------------------------------------------------------------- the link on the title card, and moments she's added
  let link = null;
  function badge() { if (link) { const n = unsent(); link.innerHTML = `Your side${n ? ` <i>${n} to send</i>` : ''}`; } }
  function setLink(el) { link = el; el.hidden = false; badge(); }
  function allMoments() {
    const out = new Map(moments);
    for (const [id, e] of Object.entries(E.edits)) if (id[0] === 'm') { if (e.moment.v) out.set(id.slice(2), e.moment.v); else out.delete(id.slice(2)); }
    return [...out.values()];
  }
  return { on: !!D.site.notes, load, box, wire, open, close, setLink, allMoments, from: who.from, get isOpen() { return !page.hidden; } };
}
