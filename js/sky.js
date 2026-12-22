// The real sky over a place on a night that mattered. Positions are worked out at build time (ourmap/sky.py);
// this only draws them. Shown full screen, or inside "Play our story" for a few seconds.
const NAVY = ['#22305c', '#141d40', '#0a0f26'];
const starColor = (bv) => (bv < 0 ? '#cfdcff' : bv < 0.4 ? '#f3f5ff' : bv < 0.9 ? '#fff6e2' : bv < 1.3 ? '#ffe3b8' : '#ffc896');

export function createSky({ D, esc, dayLong, photosOn, onPhotos, notes }) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el = document.createElement('div');
  el.className = 'skyview';
  el.hidden = true;
  document.body.append(el);
  let raf = 0, ro = null, cur = null, back = null;
  const get = (id) => (D.skies || []).find((s) => s.id === id);

  function facts(s) {
    const c = s.chart, up = c.planets.map((p) => p[2]);
    const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
    const lit = c.moon?.lit;
    const moon = c.moon && (lit > 0.97 ? 'a full moon' : lit > 0.56 ? 'a bright moon' : lit > 0.44 ? 'a half moon' : lit > 0.03 ? 'a crescent moon' : '');
    const say = [];
    if (moon) say.push(`${moon[0].toUpperCase()}${moon.slice(1)} was ${c.moon.alt < 25 ? `low in the ${c.moon.side}` : 'up'}.`);
    // Jupiter outshines every star, so with no Moon or Venus about it was the brightest thing up there.
    if (!c.moon && up.includes('Jupiter') && !up.includes('Venus')) {
      const rest = up.filter((n) => n !== 'Jupiter');
      say.push(`Jupiter was the brightest light in the sky${rest.length ? `, and ${list(rest)} ${rest.length > 1 ? 'were' : 'was'} out too` : ''}.`);
    } else if (up.length) say.push(`${list(up)} ${up.length > 1 ? 'were' : 'was'} out.`);
    return say.join(' ');
  }

  function open(id, { story = false } = {}) {
    const s = get(id);
    if (!s) return false;
    close();
    cur = s;
    back = document.activeElement;
    const n = story ? 0 : photosOn(s.date).length;
    el.className = `skyview${story ? ' instory' : ''}`;
    el.innerHTML = `${story ? '' : '<button class="x" aria-label="Close">×</button>'}
      <div class="sky-disc"><canvas role="img" aria-label="${esc(`The night sky over ${s.place}, ${dayLong(s.date)}`)}"></canvas></div>
      <div class="sky-cap"><p class="eyebrow">${esc(dayLong(s.date))}</p><h2>${esc(s.title)}</h2>
        <p class="sky-where">The sky over ${esc(s.place)} that night</p>
        ${s.note ? `<p class="sky-note">${esc(s.note)}</p>` : ''}
        <p class="sky-facts">${esc(facts(s))}</p>
        ${!story && notes?.on ? notes.box(`s:${s.id}`) : ''}
        ${n ? `<button class="btn-show sky-photos">Photos from that day</button>` : ''}</div>`;
    el.hidden = false;
    if (!story) {
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
      el.setAttribute('aria-label', s.title);
      notes?.wire(el);
      el.querySelector('.x').addEventListener('click', close);
      el.querySelector('.x').focus();
      el.querySelector('.sky-photos')?.addEventListener('click', () => { close(); onPhotos(s.date); });
    } else for (const a of ['role', 'aria-modal', 'aria-label']) el.removeAttribute(a);
    requestAnimationFrame(() => el.classList.add('in'));
    draw(s.chart, el.querySelector('canvas'));
    return true;
  }
  function close() {
    if (el.hidden) return;
    cancelAnimationFrame(raf);
    ro?.disconnect();
    el.hidden = true;
    el.innerHTML = '';
    el.onclick = null;
    cur = null;
    if (back?.isConnected) back.focus?.({ preventScroll: true });
    back = null;
  }
  async function fadeOut(ms = 900) { el.classList.remove('in'); await new Promise((r) => setTimeout(r, ms)); }

  function draw(c, cv) {
    const g = cv.getContext('2d');
    let R = 0, dpr = 1, plate = null;
    const X = (v) => R + (v / 1000) * (R - 20 * dpr), Y = X;
    const twinkle = c.stars.filter((s) => s[2] < 32).map((s, i) => ({ s, ph: (i * 2.399) % 6.283, sp: 0.7 + ((i * 7) % 10) / 9 }));
    const dot = (q, x, y, r, col) => { q.fillStyle = col; q.beginPath(); q.arc(x, y, r, 0, 7); q.fill(); };
    const size = (m) => Math.max(0.45, 2.9 * 0.76 ** (m + 1.4)) * (R / 330);
    const glow = (q, x, y, r, col, a) => {
      const gr = q.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(255,255,255,0)');
      q.globalAlpha = a; q.fillStyle = gr; q.beginPath(); q.arc(x, y, r, 0, 7); q.fill(); q.globalAlpha = 1;
    };
    // Everything that never moves goes on one plate, so each frame only redraws the bright stars.
    function layer(paint) { const p = document.createElement('canvas'); p.width = p.height = R * 2; paint(p.getContext('2d')); return p; }
    function setup() {
      const box = cv.parentElement.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(Math.min(box.width, box.height) * dpr);
      if (!w || w === cv.width) return;
      cv.width = cv.height = w; R = w / 2;
      const rim = R - 20 * dpr, fs = Math.max(10 * dpr, R / 34);
      plate = {
        base: layer((q) => {
          const bg = q.createRadialGradient(R, R * 0.8, 0, R, R, rim);
          NAVY.forEach((k, i) => bg.addColorStop(i / 2, k));
          dot(q, R, R, rim, bg);
          q.strokeStyle = 'rgba(243, 222, 186, .75)'; q.lineWidth = 1.2 * dpr;
          q.beginPath(); q.arc(R, R, rim, 0, 7); q.stroke();
          q.fillStyle = '#f3deba'; q.font = `600 ${11 * dpr}px Figtree, sans-serif`; q.textAlign = 'center'; q.textBaseline = 'middle';
          for (const [t, x, y] of [['N', 0, -1], ['S', 0, 1], ['E', -1, 0], ['W', 1, 0]]) q.fillText(t, R + x * (rim + 10 * dpr), R + y * (rim + 10 * dpr));
          for (const [x, y, m, bv] of c.stars) dot(q, X(x), Y(y), size(m / 10), starColor(bv / 10));
        }),
        lines: layer((q) => {
          q.strokeStyle = 'rgba(190, 206, 255, .42)'; q.lineWidth = 1 * dpr; q.lineJoin = 'round';
          for (const l of c.lines) { q.beginPath(); for (let i = 0; i < l.length; i += 2) q[i ? 'lineTo' : 'moveTo'](X(l[i]), Y(l[i + 1])); q.stroke(); }
        }),
        words: layer((q) => {
          q.textBaseline = 'middle';
          const used = [];
          const put = (t, x, y, font, col, align) => { // skip a label that would sit on another or run over the edge
            q.font = font; q.fillStyle = col; q.textAlign = align;
            const w2 = q.measureText(t).width, x0 = align === 'center' ? x - w2 / 2 : align === 'right' ? x - w2 : x, b = [x0 - 3, y - fs * 0.7, x0 + w2 + 3, y + fs * 0.7];
            if (used.some((u) => b[0] < u[2] && b[2] > u[0] && b[1] < u[3] && b[3] > u[1])) return false;
            if ([[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]].some(([a, z]) => Math.hypot(a - R, z - R) > rim - 2)) return false;
            used.push(b); q.fillText(t, x, y); return true;
          };
          const beside = (t, x, y, off, font, col) => put(t, x + off, y, font, col, 'left') || put(t, x - off, y, font, col, 'right') || put(t, x, y + off + fs * 0.4, font, col, 'center') || put(t, x, y - off - fs * 0.4, font, col, 'center');
          if (c.moon) beside('Moon', X(c.moon.x), Y(c.moon.y), R / 24, `600 ${fs * 1.1}px Figtree, sans-serif`, '#fff3d6');
          for (const [x, y, n] of c.planets) beside(n, X(x), Y(y), R / 40, `600 ${fs * 1.1}px Figtree, sans-serif`, '#ffe0a3');
          for (const [x, y, n] of c.names) beside(n, X(x), Y(y), R / 55, `500 ${fs}px Figtree, sans-serif`, 'rgba(255, 255, 255, .85)');
          for (const [x, y, n] of c.figures) put(n, X(x), Y(y), `italic 400 ${fs}px Fraunces, Georgia, serif`, 'rgba(176, 194, 245, .72)', 'center');
        }),
      };
    }
    function moon() {
      const { x, y, lit, toward } = c.moon, r = R / 34, px = X(x), py = Y(y);
      glow(g, px, py, r * 4.5, 'rgba(255, 244, 214, .9)', 0.35);
      g.save(); g.translate(px, py); g.rotate((toward * Math.PI) / 180); // lit side faces +x
      dot(g, 0, 0, r, '#3a4468');
      g.fillStyle = '#fff6df'; g.beginPath(); g.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
      g.ellipse(0, 0, Math.abs(1 - 2 * lit) * r, r, 0, Math.PI / 2, -Math.PI / 2, lit < 0.5); g.fill(); g.restore();
    }
    const t0 = performance.now(), ease = (a, b, t) => Math.max(0, Math.min(1, (t - a) / (b - a)));
    function frame(now) {
      if (!cv.isConnected) return;
      const t = reduce ? 99 : (now - t0) / 1000;
      if (plate) {
        g.clearRect(0, 0, cv.width, cv.height);
        g.drawImage(plate.base, 0, 0);
        g.globalAlpha = ease(0.9, 2.6, t); g.drawImage(plate.lines, 0, 0); g.globalAlpha = 1;
        for (const { s: [x, y, m, bv], ph, sp } of twinkle) glow(g, X(x), Y(y), size(m / 10) * 4.2, starColor(bv / 10), 0.3 + (reduce ? 0 : 0.22 * Math.sin(t * sp * 2 + ph)));
        for (const [x, y, , m] of c.planets) { const r = size(Math.max(-2.2, m / 10)) * 1.05; glow(g, X(x), Y(y), r * 5, '#ffe0a3', 0.5); dot(g, X(x), Y(y), r, '#fff0cf'); }
        if (c.moon) moon();
        g.globalAlpha = ease(2, 3.4, t); g.drawImage(plate.words, 0, 0); g.globalAlpha = 1;
      }
      if (!reduce) raf = requestAnimationFrame(frame);
    }
    ro = new ResizeObserver(() => { setup(); if (reduce) frame(performance.now()); });
    ro.observe(cv.parentElement);
    // Labels use the site's own fonts: draw once they're in.
    (document.fonts?.ready || Promise.resolve()).then(() => { if (cv.isConnected) { cv.width = 0; setup(); if (reduce) frame(performance.now()); } });
    raf = requestAnimationFrame(frame);
  }

  document.addEventListener('keydown', (e) => {
    if (el.hidden || el.classList.contains('instory')) return;
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
  }, true);
  return { open, close, fadeOut, get, el, get isOpen() { return !el.hidden && !el.classList.contains('instory'); }, get current() { return cur; } };
}
