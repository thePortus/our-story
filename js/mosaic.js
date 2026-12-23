// The photo made of photos (ourmap/mosaic.py): one picture whose squares are all the others. From far away it's the
// finished picture; close up, each square is drawn from the photo's own thumbnail, and a tap opens that memory.
//   open()   starts close up, pulls back until the picture appears, then it's hers to explore
//   intro()  the other way round, before the story: the picture, then in until one photo fills the view, then away
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (x) => x * x * (3 - 2 * x);

export function createMosaic({ D, S, media, picture, openPhoto, reduceMotion }) {
  const M = D.mosaic;
  if (!M) return null;
  const { cols, rows, ids } = M;
  const el = document.createElement('div');
  el.className = 'mosaic';
  el.hidden = true;
  el.tabIndex = -1;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'A photo made of our photos');
  el.innerHTML = `<canvas></canvas><p class="mo-hint" aria-live="polite"></p>
    <div class="mo-zoom"><button data-z="in" aria-label="Closer">+</button><button data-z="out" aria-label="Further away">−</button><button data-z="all">Whole picture</button></div>
    <button class="x" aria-label="Close">×</button><button class="mo-skip">Skip</button>`;
  document.body.append(el);
  const cv = el.querySelector('canvas'), ctx = cv.getContext('2d'), hint = el.querySelector('.mo-hint');

  let W = 0, H = 0, dpr = 1, mips = null, glow = null, soft = null, loading = null, run = 0, mode = '';
  const v = { x: cols / 2, y: rows / 2, s: 10 }; // the middle of the screen in squares, and pixels per square

  // Unpacked and handed to the graphics chip ahead of time: otherwise the first use of a big picture stutters mid-zoom.
  async function still(im, x, y, w, h) {
    const b = window.createImageBitmap ? await createImageBitmap(im, x, y, w, h).catch(() => null) : null;
    if (!b) { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(im, x, y, w, h, 0, 0, w, h); return c; }
    return b;
  }
  const warm = (b) => { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.drawImage(b, 0, 0, 1, 1, 0, 0, 1, 1); };

  // ---------------------------------------------------------------- the finished picture, and smaller copies for far away
  function load() {
    loading ||= picture().then(async (u) => {
      const im = new Image(); im.src = u; await im.decode();
      const half = (src, w, h) => { const c = document.createElement('canvas'); c.width = Math.round(w / 2); c.height = Math.round(h / 2); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height); return c; };
      const a = half(im, im.naturalWidth, im.naturalHeight), b = half(a, a.width, a.height), c = half(b, b.width, b.height);
      soft = half(c, c.width, c.height);
      const g = document.createElement('canvas'); g.width = 6; g.height = 8; g.getContext('2d').drawImage(b, 0, 0, 6, 8); glow = g;
      mips = [{ im: await still(im, 0, 0, im.naturalWidth, im.naturalHeight), w: im.naturalWidth, h: im.naturalHeight }, { im: a, w: a.width, h: a.height }, { im: b, w: b.width, h: b.height }];
    });
    loading.catch(() => { loading = null; });
    return loading;
  }

  // ---------------------------------------------------------------- thumbnails, a few at a time, nearest the middle first
  const thumbs = new Map();
  let busy = 0, wanted = [];
  function pump() {
    while (busy < 8 && wanted.length) {
      const id = wanted.shift();
      if (thumbs.has(id)) continue;
      const t = { im: null, at: 0 };
      thumbs.set(id, t);
      busy++;
      media(id, 't').then(async (u) => {
        const i = new Image(); i.src = u; await i.decode();
        const w = i.naturalWidth, h = i.naturalHeight, q = Math.min(w, h);
        t.im = await still(i, Math.floor((w - q) / 2), Math.floor((h - q) * .4), q, q); // the same square as in the picture
        warm(t.im); t.at = performance.now(); redraw();
      })
        .catch(() => {}).finally(() => { busy--; pump(); });
    }
    if (thumbs.size > 480) for (const k of [...thumbs.keys()].slice(0, 100)) { thumbs.get(k).im?.close?.(); thumbs.delete(k); }
  }
  const inView = () => ({ x0: clamp(Math.floor(v.x - W / 2 / v.s), 0, cols), x1: clamp(Math.ceil(v.x + W / 2 / v.s), 0, cols),
    y0: clamp(Math.floor(v.y - H / 2 / v.s), 0, rows), y1: clamp(Math.ceil(v.y + H / 2 / v.s), 0, rows) });
  function around(x, y, s) { // the ids that will fill the screen at that spot, nearest first
    const out = [], nx = W / 2 / s, ny = H / 2 / s;
    for (let r = Math.max(0, Math.floor(y - ny)); r < Math.min(rows, y + ny); r++)
      for (let c = Math.max(0, Math.floor(x - nx)); c < Math.min(cols, x + nx); c++) out.push([Math.hypot(c + .5 - x, r + .5 - y), ids[r * cols + c]]);
    return out.sort((a, b) => a[0] - b[0]).map((o) => o[1]);
  }
  async function ready(list, ms) {
    const until = performance.now() + ms;
    wanted = [...list]; pump();
    while (performance.now() < until && list.some((id) => !thumbs.get(id)?.at)) await new Promise((r) => setTimeout(r, 80));
  }

  // ---------------------------------------------------------------- drawing
  let queued = false;
  function redraw() { if (!queued && !el.hidden) { queued = true; requestAnimationFrame(draw); } }
  function draw() {
    queued = false;
    if (el.hidden || !mips) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#1f1713';
    ctx.fillRect(0, 0, W, H);
    ctx.imageSmoothingQuality = 'high';
    if (v.s * cols < W || v.s * rows < H) { ctx.globalAlpha = .38; ctx.drawImage(glow, 1, 1, 4, 6, 0, 0, W, H); ctx.globalAlpha = 1; } // its own colors, very blurred
    const ox = W / 2 - v.x * v.s, oy = H / 2 - v.y * v.s, { x0, x1, y0, y1 } = inView();
    if (x1 <= x0 || y1 <= y0) return;
    const need = v.s * dpr * cols;
    const m = [...mips].reverse().find((q) => q.w >= need) || mips[0];
    const k = m.w / cols, kh = m.h / rows;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(m.im, x0 * k, y0 * kh, (x1 - x0) * k, (y1 - y0) * kh, ox + x0 * v.s, oy + y0 * v.s, (x1 - x0) * v.s, (y1 - y0) * v.s);
    // From far away the squares' own details are only grain, so soften them; it's gone by the time she's looking closer.
    const calm = .5 * clamp((30 - v.s) / 16, 0, 1);
    if (calm > 0) { const g = soft.width / cols, gh = soft.height / rows; ctx.globalAlpha = calm; ctx.drawImage(soft, x0 * g, y0 * gh, (x1 - x0) * g, (y1 - y0) * gh, ox + x0 * v.s, oy + y0 * v.s, (x1 - x0) * v.s, (y1 - y0) * v.s); ctx.globalAlpha = 1; }
    // Close enough to make out single photos: the real ones fade in over their squares.
    const n = (x1 - x0) * (y1 - y0), near = clamp((v.s - 34) / 30, 0, 1) * clamp((360 - n) / 160, 0, 1);
    if (near <= 0) return;
    const now = performance.now(), ask = [];
    let fading = false;
    for (let r = y0; r < y1; r++) for (let c = x0; c < x1; c++) {
      const id = ids[r * cols + c], t = thumbs.get(id);
      if (!t) { ask.push([Math.hypot(c + .5 - v.x, r + .5 - v.y), id]); continue; }
      if (!t.at) continue;
      const f = clamp((now - t.at) / 350, 0, 1);
      if (f < 1) fading = true;
      ctx.globalAlpha = near * f;
      ctx.drawImage(t.im, ox + c * v.s, oy + r * v.s, v.s + .5, v.s + .5);
    }
    ctx.globalAlpha = 1;
    if (ask.length) { wanted = ask.sort((a, b) => a[0] - b[0]).map((o) => o[1]); pump(); }
    if (fading) redraw();
  }
  function size() {
    W = innerWidth; H = innerHeight; dpr = Math.min(2.5, devicePixelRatio || 1);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    redraw();
  }
  addEventListener('resize', () => { if (!el.hidden) { size(); settle(); } });

  // ---------------------------------------------------------------- the camera
  const fit = () => Math.min((W - (mode === 'intro' ? 0 : 16)) / cols, (H - (mode === 'intro' ? 0 : 96)) / rows);
  const whole = () => ({ x: cols / 2, y: rows / 2, s: fit() });
  function settle() { // never lose the picture off the edge, or go closer than the thumbnails can bear
    v.s = clamp(v.s, fit(), 320);
    const hx = W / 2 / v.s, hy = H / 2 / v.s;
    v.x = hx * 2 >= cols ? cols / 2 : clamp(v.x, hx, cols - hx);
    v.y = hy * 2 >= rows ? rows / 2 : clamp(v.y, hy, rows - hy);
    redraw();
  }
  function fly(to, ms, ease = smooth) {
    const tok = ++run, a = { ...v }, t0 = performance.now();
    if (reduceMotion) ms = 0;
    return new Promise((done) => {
      const step = (now) => {
        if (tok !== run) return done(false);
        const f = ms ? clamp((now - t0) / ms, 0, 1) : 1, e = ease(f);
        v.s = a.s * (to.s / a.s) ** e; // zoom feels even when each moment multiplies
        const m = Math.abs(to.s - a.s) < .01 ? e : (1 / v.s - 1 / a.s) / (1 / to.s - 1 / a.s);
        v.x = a.x + (to.x - a.x) * m; v.y = a.y + (to.y - a.y) * m;
        redraw();
        if (f < 1) requestAnimationFrame(step); else done(true);
      };
      requestAnimationFrame(step);
    });
  }
  const wait = (ms) => { const tok = run; return new Promise((r) => setTimeout(() => r(tok === run), ms)); };
  function zoomAt(px, py, s) {
    s = clamp(s, fit(), 320);
    const cx = v.x + (px - W / 2) / v.s, cy = v.y + (py - H / 2) / v.s;
    v.x = cx - (px - W / 2) / s; v.y = cy - (py - H / 2) / s; v.s = s;
    settle(); say();
  }
  const closeUp = () => clamp(Math.min(W, H) / 5, 70, 150);
  function say() { hint.textContent = mode !== 'free' ? '' : v.s >= 34 ? 'Tap a photo to open it' : `${ids.length.toLocaleString('en-US')} photos, each used once. Tap to look closer.`; }

  // ---------------------------------------------------------------- fingers, mouse, keys
  const touch = new Map();
  let down = null, glide = null;
  cv.addEventListener('pointerdown', (e) => {
    if (mode === 'intro') return;
    try { cv.setPointerCapture(e.pointerId); } catch { /* already lifted */ }
    run++; // takes over from whatever was moving
    if (mode !== 'free') { mode = 'free'; el.classList.remove('moving'); settle(); say(); }
    touch.set(e.pointerId, { x: e.clientX, y: e.clientY });
    down = touch.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now(), moved: false } : null;
    glide = { x: 0, y: 0, t: performance.now() };
  });
  cv.addEventListener('pointermove', (e) => {
    const p = touch.get(e.pointerId);
    if (!p) return;
    if (touch.size === 1) {
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 7) down.moved = true;
      if (!down || down.moved) { v.x -= dx / v.s; v.y -= dy / v.s; const now = performance.now(), dt = Math.max(1, now - glide.t); glide = { x: dx / dt, y: dy / dt, t: now }; settle(); }
      p.x = e.clientX; p.y = e.clientY;
    } else {
      const o = [...touch].find(([k]) => k !== e.pointerId)[1];
      const before = Math.hypot(p.x - o.x, p.y - o.y), mx = (p.x + o.x) / 2, my = (p.y + o.y) / 2;
      p.x = e.clientX; p.y = e.clientY;
      const after = Math.hypot(p.x - o.x, p.y - o.y), nx = (p.x + o.x) / 2, ny = (p.y + o.y) / 2;
      v.x -= (nx - mx) / v.s; v.y -= (ny - my) / v.s;
      zoomAt(nx, ny, v.s * after / Math.max(20, before));
    }
  });
  const up = (e) => {
    if (!touch.delete(e.pointerId)) return;
    if (e.type === 'pointerup' && down && !down.moved && performance.now() - down.t < 500) tap(e.clientX, e.clientY);
    else if (e.type === 'pointerup' && !touch.size && down && glide && performance.now() - glide.t < 60 && Math.hypot(glide.x, glide.y) > .25)
      fly({ x: v.x - glide.x * 220 / v.s, y: v.y - glide.y * 220 / v.s, s: v.s }, 600, (x) => 1 - (1 - x) ** 3).then((ok) => ok && settle());
    down = null;
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (mode === 'intro') return;
    run++;
    if (mode !== 'free') { mode = 'free'; el.classList.remove('moving'); }
    zoomAt(e.clientX, e.clientY, v.s * Math.exp(-clamp(e.deltaY, -120, 120) * (e.ctrlKey ? .012 : .0032)));
  }, { passive: false });
  function tap(px, py) {
    const c = Math.floor(v.x + (px - W / 2) / v.s), r = Math.floor(v.y + (py - H / 2) / v.s);
    if (c < 0 || r < 0 || c >= cols || r >= rows) return;
    if (v.s >= 34) return openPhoto(ids[r * cols + c]);
    fly({ x: c + .5, y: r + .5, s: closeUp() }, 900).then((ok) => { if (ok) { settle(); say(); } });
  }
  el.querySelector('.mo-zoom').addEventListener('click', (e) => {
    const z = e.target.closest('button')?.dataset.z;
    if (!z) return;
    mode = 'free'; el.classList.remove('moving');
    const to = z === 'all' ? whole() : { x: v.x, y: v.y, s: clamp(v.s * (z === 'in' ? 2 : .5), fit(), 320) };
    fly(to, z === 'all' ? 1300 : 450).then((ok) => { if (ok) { settle(); say(); } });
  });
  el.querySelector('.x').onclick = () => close();
  addEventListener('keydown', (e) => {
    if (el.hidden || !document.querySelector('#lightbox').hidden || e.metaKey || e.ctrlKey || e.altKey || e.key === 'Tab') return;
    if (e.key === 'Enter' && e.target.closest?.('.mosaic button')) return;
    e.stopImmediatePropagation();
    if (mode === 'intro') { e.preventDefault(); return skip?.(); }
    if (e.key === 'Escape') return close();
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (d) { run++; v.x += d[0] * W / 5 / v.s; v.y += d[1] * H / 5 / v.s; settle(); }
    if (e.key === '+' || e.key === '=' || e.key === '-') { run++; zoomAt(W / 2, H / 2, v.s * (e.key === '-' ? .7 : 1.43)); }
  }, true);

  // ---------------------------------------------------------------- the ways in
  function show(m) {
    run++;
    mode = m;
    el.className = `mosaic ${m}`;
    el.hidden = false;
    touch.clear();
    hint.textContent = '';
    size();
    el.focus({ preventScroll: true });
  }
  function close() {
    if (el.hidden) return;
    run++;
    el.hidden = true;
    mode = ''; wanted = [];
    cv.width = cv.height = 1; // hand the memory back; phones are short of it
  }
  async function open() {
    show('moving');
    const from = M.from || [.5, .5];
    Object.assign(v, { x: from[0] * cols, y: from[1] * rows, s: Math.min(W, H) / 3.4 });
    const tok = run;
    try { await load(); } catch { return close(); }
    if (reduceMotion) Object.assign(v, whole());
    else await ready(around(v.x, v.y, v.s), 2500);
    if (tok !== run) return;
    warm(mips[0].im);
    el.classList.add('in');
    redraw();
    if (!reduceMotion && !(await wait(1000) && await fly(whole(), 5000))) return;
    mode = 'free'; el.classList.remove('moving'); settle(); say();
  }

  // The square the story starts from: the chosen photo, or one from the first day (its cover if that isn't near the edge).
  function firstSquare() {
    const i = ids.indexOf(M.to);
    if (i >= 0) return { x: i % cols + .5, y: Math.floor(i / cols) + .5, id: M.to };
    const t = S.trips.get(D.site.story_start), mine = new Set(t?.photos || []);
    let best = null;
    ids.forEach((id, i) => {
      if (!mine.has(id)) return;
      const x = i % cols, y = Math.floor(i / cols), edge = Math.min(x, y, cols - 1 - x, rows - 1 - y);
      const score = (id === t.cover && edge > 2 ? -100 : 0) + (edge < 2 ? 50 : 0) + Math.hypot(x - cols / 2, y - rows / 2) / 10;
      if (!best || score < best.score) best = { x: x + .5, y: y + .5, score, id };
    });
    return best || { x: (M.from?.[0] ?? .5) * cols, y: (M.from?.[1] ?? .5) * rows };
  }
  let skip = null;
  // shown(): called once the picture covers the screen (so nothing else flashes by) and may return a promise for whatever
  // has to be ready underneath. Resolves to true as it starts to fade, or false if there was nothing to show.
  async function intro(shown) {
    if (reduceMotion) return false;
    if (!mips) { load().catch(() => {}); for (let i = 0; i < 25 && !mips; i++) await new Promise((r) => setTimeout(r, 100)); }
    if (!mips) return false; // a slow connection: straight to the story
    show('intro');
    Object.assign(v, whole());
    warm(mips[0].im); draw();
    hint.textContent = 'Tap a spot to zoom in there';
    const under = Promise.resolve(shown?.()).catch(() => {});
    const close1 = Math.min(W, H) / 1.9;
    let leg = 0, landed;
    const over = new Promise((r) => { landed = r; });
    skip = landed;
    const head = async (to, ms, ease) => {
      const mine = ++leg;
      ready(around(to.x, to.y, close1), 3000);
      if (!(await fly({ x: to.x, y: to.y, s: close1 }, ms, ease)) || mine !== leg) return;
      setTimeout(() => mine === leg && landed(), 850);
    };
    el.onclick = (e) => {
      if (e.target.closest('.mo-skip')) return landed();
      const to = { x: clamp(Math.floor(v.x + (e.clientX - W / 2) / v.s), 0, cols - 1) + .5, y: clamp(Math.floor(v.y + (e.clientY - H / 2) / v.s), 0, rows - 1) + .5 };
      hint.textContent = '';
      head(to, clamp(700 + 900 * Math.log(close1 / v.s), 900, 4200), (x) => Math.sin(x * Math.PI / 2));
    };
    setTimeout(() => { if (!leg && mode === 'intro') { hint.textContent = ''; head(firstSquare(), 4600, (x) => (1 - Math.cos(Math.PI * x)) / 2); } }, 1700);
    await over;
    await Promise.race([under, new Promise((r) => setTimeout(r, 3000))]);
    leg = -1; skip = null; el.onclick = null;
    el.classList.add('out');
    setTimeout(() => { if (mode === 'intro') close(); }, 800);
    return true;
  }
  // A small copy for the picture at the end of the story.
  async function small() {
    await load();
    const c = document.createElement('canvas');
    c.width = mips[2].w; c.height = mips[2].h;
    const g = c.getContext('2d');
    g.drawImage(mips[2].im, 0, 0);
    g.globalAlpha = .4; g.imageSmoothingQuality = 'high'; g.drawImage(soft, 0, 0, c.width, c.height);
    return c;
  }
  return { open, intro, close, small, preload: () => load().catch(() => {}), get isOpen() { return !el.hidden; }, el, v, fly, firstSquare };
}
