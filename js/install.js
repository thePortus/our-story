// "Add to home screen", on phones and tablets only. Android can do it with one tap; an iPhone only lets the person do it, so
// there it's three plain steps. Gone once it's open from the home screen. This file is public: no names in it.
const UA = navigator.userAgent;
const IOS = /iPhone|iPad|iPod/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1); // iPads say they're Macs
const ANDROID = /Android/.test(UA);
const installed = () => navigator.standalone === true || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;

let offer = null, done = false, refresh = () => {}; // the offer can come while the lock screen is still up
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e; refresh(); });
addEventListener('appinstalled', () => { offer = null; done = true; refresh(); });

const ICON = {
  share: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3.5M8 7l4-3.8L16 7M8 10.5H6.5A1.5 1.5 0 0 0 5 12v7.5A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V12a1.5 1.5 0 0 0-1.5-1.5H16"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/></svg>',
};

export function setupInstall({ button, openSheet, closeSheet, title, notes, esc }) {
  refresh = () => { button.hidden = done || installed() || !(IOS || ANDROID); };
  refresh();

  button.addEventListener('click', async () => {
    if (offer) {
      const o = offer;
      offer = null; // each offer works once; the steps are there if it's turned down
      try { await o.prompt(); return; } catch { /* fall through to the steps */ }
    }
    const waiting = IOS && notes.on ? notes.unsent() : 0;
    const steps = IOS
      ? [`Tap <b>Share</b> ${ICON.share}<small>Don't see it? Tap <b>•••</b> by the address first.</small>`,
        `Tap <b>Add to Home Screen</b> ${ICON.plus}<small>Scroll down the list to find it.</small>`,
        'Tap <b>Add</b>']
      : ['Tap the browser\'s menu, <b>⋮</b> or <b>☰</b>', 'Tap <b>Add to Home screen</b><small>It may say <b>Install app</b> or <b>Add page to</b>.</small>', 'Tap <b>Install</b> or <b>Add</b>'];
    // On an iPhone the one on the home screen keeps its own things: it starts locked, and without what was written in the browser.
    const sheet = openSheet('install', `<div class="inst">
      <span class="inst-icon"><img src="icons/apple-touch-icon.png" alt=""><small>${esc(title)}</small></span>
      <h2>Keep our map on your phone</h2>
      <p>It opens like an app, right from your home screen.</p>
      ${waiting ? `<p class="inst-first"><b>First, send what you've written to ${esc(notes.to)}.</b> The one on your home screen starts fresh, without it. <button class="link">Go to ${waiting === 1 ? 'it' : `the ${waiting} things`}</button></p>` : ''}
      <ol>${steps.map((s) => `<li><span>${s}</span></li>`).join('')}</ol>
      ${IOS ? '<p class="inst-note">The first time you open it there, it asks for our secret word again. If there\'s no Share button, open this page in Safari.</p>' : ''}
      <button class="inst-ok">Got it</button></div>`);
    sheet.querySelector('.inst-ok').addEventListener('click', closeSheet);
    sheet.querySelector('.link')?.addEventListener('click', () => { closeSheet(); notes.open(); });
  });
}
