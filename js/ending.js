// The end of "Play our story": the map eases back out while the red string is drawn again, trip by trip, then our
// picture and the last words (edits.yaml ending:) fade in beside everywhere we've been.
const NONE = { top: 0, right: 0, bottom: 0, left: 0 };

export function createEnding({ D, map, esc, photo, line, fc, greatCircle, km, isMobile, reduceMotion, mosaic, sleep, onAgain, onClose }) {
  const E = D.ending || {};
  const el = document.createElement('section');
  el.className = 'ending';
  el.hidden = true;
  el.setAttribute('aria-label', 'The end of our story');
  document.querySelector('#app').append(el);
  const month = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  // Whole days from the start of the story to today, so it's one more every time she looks.
  function days() {
    if (!E.since || !E.days) return '';
    const [y, m, d] = E.since.split('-').map(Number), now = new Date();
    const n = Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(y, m - 1, d)) / 864e5);
    return n > 0 ? `<p class="e-days"><b>${n.toLocaleString('en-US')}</b> ${esc(E.days)}</p>` : '';
  }
  function draw() {
    const words = (E.message || '').split(/\n\s*\n/).filter((p) => p.trim()).map((p) => `<p>${esc(p.trim()).replace(/\n/g, '<br>')}</p>`).join('');
    el.innerHTML = `<div class="e-wash"></div><p class="e-when" aria-hidden="true"></p>
      <div class="e-body"><div class="e-photo" hidden></div>${days()}${words ? `<div class="e-words">${words}</div>` : ''}
      ${E.signature ? `<p class="e-sig">${esc(E.signature)}</p>` : ''}
      <div class="e-acts"><button class="again">Play it again</button><button class="done">Look around the map</button></div></div>`;
    el.querySelector('.again').onclick = () => { close(); onAgain(); };
    el.querySelector('.done').onclick = () => close();
    if (D.welcome?.photo) photo().then(async (u) => {
      const im = new Image(); im.alt = ''; im.src = u; await im.decode();
      const box = el.querySelector('.e-photo'); box.append(im); box.hidden = false;
    }).catch(() => {}); // no picture: the words still work
  }

  // Once she's had time to read, our picture turns out to be made of all the others. A tap goes in to see them.
  async function turnToPhotos() {
    if (!mosaic) return;
    const box = el.querySelector('.e-photo');
    const [c] = await Promise.all([mosaic.small().catch(() => null), new Promise((r) => setTimeout(r, reduceMotion ? 0 : 7500))]);
    if (!c || box.hidden || !box.isConnected) return;
    c.className = 'e-tiles';
    box.append(c);
    const b = document.createElement('button');
    b.className = 'e-closer'; b.textContent = 'look closer';
    box.append(b);
    void c.offsetWidth;
    box.classList.add('tiles');
    box.onclick = () => mosaic.open();
  }
  // The camera for a box of [lon, lat], inside the part of the screen the words leave free. Worked out here because
  // cameraForBounds misplaces wide boxes with uneven padding on a globe. On a globe they come out a little smaller, never cut off.
  const my = (lat) => (1 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / Math.PI) / 2;
  function camera([[w, s], [e, n]]) {
    const W = innerWidth, H = innerHeight;
    const padding = isMobile() ? { top: 24, left: 34, right: 34, bottom: H * 0.6 } : { top: 60, left: 60, right: W * 0.48, bottom: 130 };
    const zx = (W - padding.left - padding.right) / 512 / ((e - w) / 360), zy = (H - padding.top - padding.bottom) / 512 / (my(s) - my(n));
    return { center: [(w + e) / 2, (s + n) / 2], zoom: Math.min(11, Math.log2(Math.min(zx, zy))), padding };
  }
  // The other views expect a map with no padding of its own: keep the picture where it is, without it.
  function unpad() {
    const c = map.unproject([innerWidth / 2, innerHeight / 2]), was = map.getCenter().lat, r = Math.PI / 180;
    map.jumpTo({ center: c, zoom: map.getZoom() + Math.log2(Math.cos(c.lat * r) / Math.cos(was * r)), padding: NONE });
  }
  const box = (pts) => pts.reduce(([a, b], [x, y]) => [[Math.min(a[0], x), Math.min(a[1], y)], [Math.max(b[0], x), Math.max(b[1], y)]], [[180, 90], [-180, -90]]);

  async function fly(cam, duration, easing) {
    const p = new Promise((r) => { const t = setTimeout(done, duration + 1500); function done() { clearTimeout(t); map.off('moveend', done); r(); } map.once('moveend', done); });
    map.easeTo({ ...cam, duration: reduceMotion ? 0 : duration, ...(easing ? { easing } : {}) });
    await p;
  }

  // stops: the trips in order. alive(): false once the story has been paused or left.
  async function play(stops, alive) {
    draw();
    el.className = 'ending';
    el.hidden = false;
    document.body.classList.add('ending-on');
    const src = map.getSource('journey');
    src.setData(fc([]));
    const all = stops.map((t) => t.center);
    await fly(camera(D.site.home_bounds), 2600);
    if (!alive()) return false;
    el.classList.add('drawing');

    // Every leg gets some time, longer ones a bit more, so the short trips aren't lost beside the flights.
    const legs = [];
    let total = 0;
    for (let i = 1; i < all.length; i++) {
      const d = km(all[i - 1], all[i]);
      if (d < 1) continue;
      const w = 1 + Math.sqrt(d) / 30;
      legs.push({ pts: greatCircle(all[i - 1], all[i], 48), from: total, w, at: stops[i].start });
      total += w;
    }
    const ms = reduceMotion ? 0 : Math.min(16000, 3000 + legs.length * 420);
    const when = el.querySelector('.e-when');
    const drawn = new Promise((done) => {
      const t0 = performance.now();
      const frame = (now) => {
        if (!alive()) return done();
        const f = ms ? Math.min(1, (now - t0) / ms) : 1, at = f * total;
        const out = [];
        let last = null;
        for (const g of legs) {
          if (g.from > at) break;
          const k = Math.min(1, (at - g.from) / g.w);
          out.push(line(k < 1 ? g.pts.slice(0, Math.max(2, Math.ceil(k * g.pts.length))) : g.pts));
          last = g;
        }
        src.setData(fc(out));
        const label = month(last ? last.at : stops[0].start);
        if (when.textContent !== label) when.textContent = label;
        if (f < 1) requestAnimationFrame(frame); else done();
      };
      requestAnimationFrame(frame);
    });
    await Promise.all([drawn, fly(camera(box(all)), ms, (x) => x * x * (3 - 2 * x))]);
    if (!alive()) return false;
    if (!(await sleep(900))) return false;
    el.classList.remove('drawing');
    el.classList.add('said');
    turnToPhotos();
    return true;
  }

  function close() {
    if (el.hidden) return;
    el.hidden = true;
    el.innerHTML = '';
    document.body.classList.remove('ending-on');
    map.getSource('journey')?.setData(fc([]));
    unpad();
    onClose();
  }
  return { play, close, get isOpen() { return !el.hidden; }, el };
}
