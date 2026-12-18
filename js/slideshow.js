// Full-screen slideshow for any set of photos: slow pan & zoom, crossfades, captions, clips that play.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SPEEDS = [3, 5, 8];
const MOVES = [ // start/end transforms for the slow pan & zoom
  ['1.02', '0%', '0%', '1.12', '-2%', '-1.5%'],
  ['1.12', '2%', '1%', '1.02', '0%', '0%'],
  ['1.03', '-1.5%', '1%', '1.13', '1.5%', '-1%'],
  ['1.13', '-1%', '-1.5%', '1.03', '1%', '1%'],
  ['1.04', '1%', '-1%', '1.12', '-1%', '1.5%'],
];

export function createSlideshow({ media, clipUrl, esc, trips, music }) {
  const el = document.createElement('div');
  el.className = 'show';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Slideshow');
  el.innerHTML = `
    <div class="show-bg"></div>
    <div class="show-stage"><div class="slide"></div><div class="slide"></div></div>
    <div class="show-title"><p class="eyebrow"></p><h2></h2><p class="sub"></p></div>
    <div class="show-cap"><p class="when"></p><h3 class="where"></h3><p class="cap"></p></div>
    <button class="show-hit prev" aria-label="Previous"></button>
    <button class="show-hit next" aria-label="Next"></button>
    <div class="show-ui">
      <div class="show-top">
        <span class="show-name"></span>
        <span class="show-count"></span>
        <span class="show-btns">
          <button data-a="shuffle" title="Shuffle">⤮</button>
          <button data-a="speed" title="Seconds per photo">5s</button>
          <button data-a="fs" title="Full screen (F)">⛶</button>
          <button data-a="close" title="Close (Esc)">×</button>
        </span>
      </div>
      <div class="show-bottom">
        <button data-a="back" aria-label="Previous">‹</button>
        <button data-a="play" class="show-play" aria-label="Play or pause"><svg class="i-play" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg><svg class="i-pause" viewBox="0 0 24 24"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg></button>
        <button data-a="fwd" aria-label="Next">›</button>
        <div class="show-progress"><i></i></div>
      </div>
    </div>`;
  document.body.append(el);
  const $ = (s) => el.querySelector(s);
  const layers = [...el.querySelectorAll('.slide')];

  let list = [], order = [], i = 0, layer = 0, playing = false, timer = null, tok = 0, meta = {};
  let secs = +(localStorage.getItem('ourmap:show-secs') || 5), shuffled = false, idleT = null, wake = null;
  $('[data-a=speed]').textContent = `${secs}s`;

  const when = (p) => {
    if (p.undated) return '';
    const [y, m, d] = p.local.slice(0, 10).split('-').map(Number);
    return `${MONTHS[m - 1]} ${d}, ${y}`;
  };

  function pokeUI() {
    el.classList.add('ui');
    clearTimeout(idleT);
    idleT = setTimeout(() => el.classList.remove('ui'), 2600);
  }

  function setPlaying(v) {
    playing = v;
    el.classList.toggle('paused', !v);
    clearTimeout(timer);
    const v0 = layers[layer].querySelector('video');
    if (v && !v0) timer = setTimeout(() => go(1), secs * 1000);
    if (v0) v ? v0.play().catch(() => {}) : v0.pause();
  }

  async function show(k) {
    const my = ++tok;
    i = (k + order.length) % order.length;
    const p = list[order[i]];
    clearTimeout(timer);
    // preload the next two
    for (const d of [1, 2]) { const q = list[order[(i + d) % order.length]]; if (q) media(q.id, 'd').catch(() => {}); }
    let url;
    try { url = await Promise.race([media(p.id, 'd'), new Promise((r) => setTimeout(() => r(null), 2500))]) || await media(p.id, 't'); } catch { url = null; }
    if (my !== tok) return;
    const next = layers[1 - layer], prev = layers[layer];
    const mv = MOVES[(p.i ?? i) % MOVES.length];
    const dur = secs + 1.6;
    if (p.clip) {
      next.innerHTML = `<video playsinline preload="auto" poster="${url || ''}"></video>`;
      const v = next.querySelector('video');
      clipUrl(p.id).then((u) => { if (my === tok) { v.src = u; if (playing) v.play().catch(() => {}); } });
      v.onplay = () => music.duck(true);
      v.onpause = () => music.duck(false);
      v.onended = () => { music.duck(false); if (my === tok && playing) go(1); };
      v.onerror = () => { if (my === tok && playing) timer = setTimeout(() => go(1), secs * 1000); };
    } else {
      next.innerHTML = url ? `<img alt="" src="${url}">` : '';
      next.style.setProperty('--s0', mv[0]); next.style.setProperty('--x0', mv[1]); next.style.setProperty('--y0', mv[2]);
      next.style.setProperty('--s1', mv[3]); next.style.setProperty('--x1', mv[4]); next.style.setProperty('--y1', mv[5]);
      next.style.setProperty('--dur', `${dur}s`);
    }
    next.classList.remove('kb'); void next.offsetWidth; if (!p.clip) next.classList.add('kb');
    next.classList.add('on');
    prev.classList.remove('on');
    prev.querySelector('video')?.pause();
    setTimeout(() => { if (!prev.classList.contains('on')) prev.innerHTML = ''; }, 1400);
    layer = 1 - layer;
    $('.show-bg').style.backgroundImage = url ? `url("${url}")` : 'none';
    // caption
    const t = trips.get(p.trip);
    const cap = $('.show-cap');
    cap.classList.remove('in'); void cap.offsetWidth;
    $('.when').textContent = when(p);
    $('.where').textContent = p.place || '';
    $('.cap').textContent = p.caption || (meta.mixed && t ? t.title : '');
    cap.classList.add('in');
    $('.show-count').textContent = `${i + 1} / ${order.length}`;
    $('.show-progress i').style.width = `${((i + 1) / order.length) * 100}%`;
    setPlaying(playing);
  }

  function go(d) {
    if (!order.length) return;
    if (!playing && d > 0 && i === order.length - 1) return;
    show(i + d);
  }

  function makeOrder(startIdx) {
    order = list.map((_, k) => k);
    if (shuffled) {
      for (let k = order.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [order[k], order[j]] = [order[j], order[k]]; }
      if (startIdx != null) { order.splice(order.indexOf(startIdx), 1); order.unshift(startIdx); }
    }
  }

  async function open(photos, m = {}) {
    list = photos.filter(Boolean);
    if (!list.length) return;
    meta = m;
    meta.mixed = new Set(list.map((p) => p.trip)).size > 1;
    shuffled = false;
    el.classList.remove('shuffled');
    makeOrder();
    const start = Math.max(0, m.start ?? 0);
    el.hidden = false;
    document.body.classList.add('showing');
    $('.show-name').textContent = m.title || '';
    try { wake = await navigator.wakeLock?.request('screen'); } catch { wake = null; }
    playing = true;
    if (m.title && m.start == null) {
      // a title card first
      const tc = $('.show-title');
      tc.querySelector('.eyebrow').textContent = m.eyebrow || '';
      tc.querySelector('h2').textContent = m.title;
      tc.querySelector('.sub').textContent = m.sub || `${list.length.toLocaleString()} ${list.length === 1 ? 'photo' : 'photos'}`;
      tc.classList.add('in');
      layers.forEach((l) => { l.classList.remove('on'); l.innerHTML = ''; });
      $('.show-bg').style.backgroundImage = 'none';
      media(list[order[0]].id, 'd').catch(() => {});
      const my = ++tok;
      await new Promise((r) => setTimeout(r, 2600));
      if (my !== tok || el.hidden) return;
      tc.classList.remove('in');
    }
    music.on(meta.song);
    pokeUI();
    show(start);
  }

  function close() {
    tok++;
    clearTimeout(timer);
    el.hidden = true;
    document.body.classList.remove('showing');
    layers.forEach((l) => { l.querySelector('video')?.pause(); l.innerHTML = ''; l.classList.remove('on'); });
    $('.show-title').classList.remove('in');
    music.off(meta.song);
    wake?.release?.().catch(() => {});
    wake = null;
    if (document.fullscreenElement === el) document.exitFullscreen?.().catch(() => {});
  }

  const act = {
    play: () => setPlaying(!playing),
    back: () => go(-1),
    fwd: () => go(1),
    close,
    fs: () => (document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen?.()).catch?.(() => {}),
    speed: () => {
      secs = SPEEDS[(SPEEDS.indexOf(secs) + 1) % SPEEDS.length];
      localStorage.setItem('ourmap:show-secs', secs);
      $('[data-a=speed]').textContent = `${secs}s`;
      setPlaying(playing);
    },
    shuffle: () => {
      shuffled = !shuffled;
      el.classList.toggle('shuffled', shuffled);
      const curIdx = order[i];
      makeOrder(curIdx);
      i = order.indexOf(curIdx);
      $('.show-count').textContent = `${i + 1} / ${order.length}`;
    },
  };
  el.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); act[b.dataset.a](); pokeUI(); }));
  $('.show-hit.prev').addEventListener('click', () => { go(-1); pokeUI(); });
  $('.show-hit.next').addEventListener('click', () => { go(1); pokeUI(); });
  el.addEventListener('mousemove', pokeUI);
  let tx = null;
  el.addEventListener('touchstart', (e) => { tx = e.touches[0].clientX; pokeUI(); }, { passive: true });
  el.addEventListener('touchend', (e) => {
    if (tx == null) return;
    const dx = e.changedTouches[0].clientX - tx; tx = null;
    if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
  });
  document.addEventListener('keydown', (e) => {
    if (el.hidden) return;
    const k = e.key;
    if (k === 'Escape') { if (!document.fullscreenElement) close(); }
    else if (k === ' ') { e.preventDefault(); act.play(); }
    else if (k === 'ArrowRight') go(1);
    else if (k === 'ArrowLeft') go(-1);
    else if (k === 'f') act.fs();
    else if (k === 's') act.shuffle();
    e.stopImmediatePropagation(); // nothing behind the slideshow reacts to keys while it's open
    pokeUI();
  }, true);

  return { open, close, get isOpen() { return !el.hidden; } };
}
