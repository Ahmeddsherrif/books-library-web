// Phone and iPad reader, modelled on the iOS Preview app: glass bars over a full-screen document, a page
// indicator and scrubber while scrolling, thumbnails / contents / bookmarks, a find bar and a document menu.
import { touchUI, magnify, magnification } from './reader.js';

const $ = (s) => document.querySelector(s);
const root = document.documentElement, reader = $('#reader'), pages = $('#pages'), aside = $('#readerBody aside');
const wide = matchMedia('(min-width: 641px)'), pad = matchMedia('(min-width: 641px) and (min-height: 501px)');
const landscape = matchMedia('(orientation: landscape)');
const make = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(Boolean)); return n; };

const ICONS = {
  back: 'M15 4l-8 8 8 8',
  sidebar: 'M4 5h16a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zM9.5 5v14M5.5 8.5h1.5M5.5 11.5h1.5',
  search: 'M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM15.5 15.5L20 20',
  bookmark: 'M7 3.5h10a1 1 0 011 1V21l-6-4.2L6 21V4.5a1 1 0 011-1z',
  share: 'M12 15V3M8 6.5L12 3l4 3.5M8 10H6.5A1.5 1.5 0 005 11.5v8A1.5 1.5 0 006.5 21h11a1.5 1.5 0 001.5-1.5v-8a1.5 1.5 0 00-1.5-1.5H16',
  more: 'M5.5 12h.01M12 12h.01M18.5 12h.01',
  down: 'M6 9.5l6 6 6-6',
  up: 'M6 14.5l6-6 6 6',
  goto: 'M7 3h7l4 4v14H7zM9.5 14h6M13 11.5l2.5 2.5-2.5 2.5',
  moon: 'M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z'
};
const icon = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name === 'more' ? 2.8 : 1.8}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
const button = (name, label, onclick, extra = '') => make('button', { type: 'button', className: `pv-btn ${extra}`, innerHTML: icon(name), ariaLabel: label, onclick });
const press = (selector) => $(selector)?.click();
const choose = (selector, value) => { const s = $(selector); s.value = value; s.dispatchEvent(new Event('change')); };

// ---------- bars ----------
const back = button('back', 'Back to library', () => press('#back'), 'pv-glass');
const title = make('button', { type: 'button', className: 'pv-title', onclick: () => openMenu(title) });
const titleText = make('strong');
title.append(titleText, make('i', { innerHTML: icon('down') }));
const sidebar = button('sidebar', 'Thumbnails and contents', () => toggleSide(), 'pv-side');
const marks = button('bookmark', 'Bookmark this page', () => press('#bookmark'), 'pv-mark');
const find = button('search', 'Search', () => openFind());
const share = button('share', 'Share', () => shareBook());
const more = button('more', 'More', () => openMenu(more), 'pv-glass');
const lead = make('div', { className: 'pv-lead' }, back);
const top = make('div', { className: 'pv-top' }, lead, title, make('div', { className: 'pv-trail' }, more));
const bottom = make('div', { className: 'pv-bottom pv-glass' });
const pill = make('div', { className: 'pv-pill pv-glass' });
pill.setAttribute('role', 'status');
const scrubLabel = make('span', { className: 'pv-glass' });
const scrub = make('div', { className: 'pv-scrub', ariaHidden: 'true' }, scrubLabel, make('i'));

// ---------- find ----------
const input = make('input', { type: 'search', placeholder: 'Search', enterKeyHint: 'search', autocomplete: 'off', ariaLabel: 'Search in document' });
const count = make('small');
const prev = button('up', 'Previous match', () => window.reader.step(-1));
const next = button('down', 'Next match', () => window.reader.step(1));
const findBar = make('div', { className: 'pv-find', hidden: true },
  make('label', { className: 'pv-glass' }, make('i', { innerHTML: icon('search') }), input, count),
  make('div', { className: 'pv-group pv-glass' }, prev, next),
  make('button', { type: 'button', className: 'pv-done pv-glass', textContent: 'Done', onclick: () => closeFind() }));

// ---------- menu, go to page ----------
const menu = make('div', { className: 'pv-menu pv-glass', hidden: true });
menu.setAttribute('role', 'menu');
const gotoInput = make('input', { type: 'number', inputMode: 'numeric', min: 1, ariaLabel: 'Page number' });
const gotoText = make('p');
const gotoBox = make('dialog', { className: 'pv-goto' }, make('form', { method: 'dialog' },
  make('h3', { textContent: 'Go to Page' }), gotoText, gotoInput,
  make('menu', {}, make('button', { value: 'cancel', textContent: 'Cancel' }), make('button', { value: 'go', textContent: 'Go' }))));
// The Go button is the default one, so Enter goes too.
gotoInput.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); gotoBox.close('go'); } };
gotoBox.addEventListener('close', () => { if (gotoBox.returnValue === 'go' && gotoInput.value) window.reader.goTo(Number(gotoInput.value)); });

const ui = make('div', { id: 'pv' }, top, bottom, pill, scrub, findBar, menu);
reader.append(ui, gotoBox);
const done = make('button', { type: 'button', id: 'pvDone', textContent: 'Done', onclick: () => reader.classList.remove('side-open') });
aside.prepend(done);

const bare = (on) => { reader.classList.toggle('m-bare', on); if (on) closeMenu(); };

// iPhone and iPad share one layout: back, title and More on top, the tools in a floating bar at the bottom.
bottom.append(sidebar, find, marks, share);
function arrange() {
  const on = touchUI.matches;
  root.classList.toggle('pv', on);
  root.classList.toggle('pv-pad', on && pad.matches);
  if (!on) { bare(false); closeFind(); closeMenu(); }
}
for (const q of [touchUI, pad]) q.addEventListener('change', arrange);
landscape.addEventListener('change', closeMenu);
arrange();

function toggleSide() {
  closeMenu();
  if (reader.classList.toggle('side-open')) {
    const tab = localStorage.getItem('sideTab') && $('#readerBody [data-tab].on')?.dataset.tab; // thumbnails until you pick another
    if (tab === 'searchPane' || !tab) press('#readerBody [data-tab="thumbs"]');
    else if (tab === 'thumbs') press('#readerBody [data-tab="thumbs"]'); // builds them the first time
    requestAnimationFrame(() => $('#thumbs .here')?.scrollIntoView({ block: 'center' }));
  }
}

// ---------- title, bookmark state, page numbers ----------
const paintTitle = () => { titleText.textContent = $('#bookTitle').textContent; };
new MutationObserver(paintTitle).observe($('#bookTitle'), { childList: true });
const paintMark = () => marks.classList.toggle('on', $('#bookmark').textContent === '★');
new MutationObserver(paintMark).observe($('#bookmark'), { childList: true });

let now = { page: 1, total: 1 }, pillTimer = 0, scrubTimer = 0, dragging = false, frame = 0;
function showPill(ms = 1300) {
  pill.classList.add('show');
  clearTimeout(pillTimer);
  pillTimer = setTimeout(() => pill.classList.remove('show'), ms);
}
function paintPage() {
  pill.textContent = `${now.page} of ${now.total}`;
  scrubLabel.textContent = now.page;
}
pages.addEventListener('pagechange', (e) => { now = e.detail; paintPage(); });
function placeScrub() {
  const room = pages.scrollHeight - pages.clientHeight;
  scrub.style.setProperty('--at', room > 0 ? Math.min(Math.max(pages.scrollTop / room, 0), 1) : 0);
}
function showScrub() {
  scrub.classList.add('show');
  clearTimeout(scrubTimer);
  if (!dragging) scrubTimer = setTimeout(() => scrub.classList.remove('show'), 1500);
}
pages.addEventListener('scroll', () => {
  if (!touchUI.matches || reader.hidden) return;
  closeMenu();
  showPill();
  if (now.total > 3) showScrub();
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(placeScrub);
}, { passive: true });

// Drag the handle on the right edge to run through the book.
const dragTo = (y) => {
  const box = scrub.getBoundingClientRect(), at = Math.min(Math.max((y - box.top - 22) / (box.height - 44), 0), 1);
  pages.scrollTop = at * (pages.scrollHeight - pages.clientHeight);
};
const handle = scrub.querySelector('i');
for (const n of [handle, scrubLabel]) n.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  dragging = true;
  n.setPointerCapture(e.pointerId);
  scrub.classList.add('drag');
  showScrub();
});
scrub.addEventListener('pointermove', (e) => { if (dragging) dragTo(e.clientY); });
for (const type of ['pointerup', 'pointercancel']) scrub.addEventListener(type, () => {
  dragging = false;
  scrub.classList.remove('drag');
  showScrub();
});

// ---------- taps: one shows or hides the bars, two zoom in and out ----------
let start = null, last = null, single = 0;
function glideZoom(to, x, y) {
  const from = magnification(), t0 = performance.now();
  const step = (t) => {
    const k = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : Math.min((t - t0) / 220, 1);
    magnify(from + (to - from) * (1 - (1 - k) ** 3), x, y);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
pages.addEventListener('pointerdown', (e) => { start = e.isPrimary ? { x: e.clientX, y: e.clientY, at: Date.now() } : null; if (!e.isPrimary) clearTimeout(single); });
pages.addEventListener('pointerup', (e) => {
  const from = start;
  start = null;
  if (!touchUI.matches || !from || Date.now() - from.at > 300 || Math.hypot(e.clientX - from.x, e.clientY - from.y) > 8) return;
  if (e.target.closest('a, button, input') || String(getSelection()) || window.highlights?.at(e)) return;
  if (!menu.hidden) return closeMenu();
  const { clientX: x, clientY: y } = e;
  if (last && Date.now() - last.at < 300 && Math.hypot(x - last.x, y - last.y) < 30) {
    clearTimeout(single);
    last = null;
    glideZoom(magnification() > 1.05 ? 1 : 2.5, x, y);
    return;
  }
  last = { x, y, at: Date.now() };
  single = setTimeout(() => {
    if (reader.classList.contains('side-open')) reader.classList.remove('side-open');
    else if (findBar.hidden) bare(!reader.classList.contains('m-bare'));
    showPill();
  }, 260);
});

// ---------- find ----------
let jump = false;
function openFind() {
  closeMenu();
  bare(false);
  reader.classList.remove('side-open');
  reader.classList.add('pv-finding');
  findBar.hidden = false;
  input.focus();
  input.select();
}
function closeFind() {
  if (findBar.hidden) return;
  findBar.hidden = true;
  reader.classList.remove('pv-finding');
  input.value = count.textContent = '';
  input.blur();
  const hidden = $('#findInput');
  hidden.value = '';
  hidden.dispatchEvent(new Event('input'));
}
input.onkeydown = (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const hidden = $('#findInput');
  jump = hidden.value.trim().toLowerCase() !== input.value.trim().toLowerCase() || !$('#findResults').children.length;
  hidden.value = input.value;
  hidden.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: e.shiftKey }));
  input.blur();
};
input.oninput = () => { if (!input.value) { count.textContent = ''; $('#findInput').value = ''; $('#findInput').dispatchEvent(new Event('input')); } };
function paintFind() {
  if (findBar.hidden) return;
  const rows = [...$('#findResults').children], status = $('#findStatus').textContent;
  const searching = status.includes('searched');
  // Start at the first match from the page you are on.
  if (jump && rows.length) {
    let at = rows.findIndex((r) => Number(r.dataset.page) >= now.page);
    if (at < 0 && !searching) at = 0;
    if (at >= 0) { jump = false; window.reader.step(at + 1); return; }
  }
  const hit = rows.findIndex((r) => r.classList.contains('now'));
  count.textContent = rows.length ? `${hit + 1 || '–'} of ${rows.length}` : !input.value ? '' : searching ? '…' : status.startsWith('No') ? 'Not found' : '';
  prev.disabled = next.disabled = !rows.length;
}
const watchFind = new MutationObserver(paintFind);
watchFind.observe($('#findResults'), { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
watchFind.observe($('#findStatus'), { childList: true });
// The find bar rides on top of the on-screen keyboard.
const lift = () => {
  const v = window.visualViewport;
  root.style.setProperty('--pv-keyboard', `${Math.max(0, window.innerHeight - v.height - v.offsetTop)}px`);
};
window.visualViewport?.addEventListener('resize', lift);
window.visualViewport?.addEventListener('scroll', lift);

// ---------- share ----------
async function shareBook() {
  closeMenu();
  const handle = window.reader.book();
  if (!handle) return;
  try {
    const name = `${titleText.textContent.replace(/[\\/:*?"<>|]/g, '-') || 'Book'}.pdf`;
    const file = new File([await window.api.getPdf(handle.id)], name, { type: 'application/pdf' });
    if (navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file] });
    const url = URL.createObjectURL(file);
    make('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) {
    if (e.name !== 'AbortError') window.shelf?.toast('Could not share this book. Try again.');
  }
}

// ---------- document menu ----------
function closeMenu() { menu.hidden = true; }
function openMenu(from) {
  if (!menu.hidden) return closeMenu();
  const tile = (label, name, run, on) => make('button', { type: 'button', className: on ? 'pv-tile on' : 'pv-tile', innerHTML: `${icon(name)}<span>${label}</span>`, onclick: () => { closeMenu(); run(); } });
  // Settings apply at once and the menu stays open, so you can compare.
  const segment = (label, selector, options) => {
    const chosen = $(selector).value;
    const track = make('div', { className: 'pv-seg' }, ...options.map(([value, text]) => make('button', {
      type: 'button', textContent: text, className: value === chosen ? 'on' : '',
      onclick: (e) => { choose(selector, value); for (const b of track.children) b.classList.toggle('on', b === e.currentTarget); }
    })));
    return make('section', {}, make('h4', { textContent: label }), track);
  };
  const theme = $('#theme').value;
  const colours = make('div', { className: 'pv-colours' }, ...[['light', 'Light'], ['dark', 'Dark'], ['black', 'Black'], ['sepia', 'Sepia']]
    .map(([value, label]) => make('button', { type: 'button', className: value === theme ? 'on' : '', onclick: (e) => {
      choose('#theme', value);
      for (const b of colours.children) b.classList.toggle('on', b === e.currentTarget);
    } }, make('i', { className: `sw-${value}`, textContent: 'Aa' }), make('span', { textContent: label }))));
  const dim = make('button', { type: 'button', className: 'pv-switch', innerHTML: `${icon('moon')}<span>Night Dimmer</span><i></i>` });
  dim.setAttribute('role', 'switch');
  const paintDim = () => dim.setAttribute('aria-checked', String(localStorage.getItem('dimOn') === '1'));
  dim.onclick = () => { press('#dim'); paintDim(); };
  paintDim();
  const marked = marks.classList.contains('on');
  menu.replaceChildren(
    make('div', { className: 'pv-tiles' },
      tile(marked ? 'Bookmarked' : 'Bookmark', 'bookmark', () => press('#bookmark'), marked),
      tile('Go to Page', 'goto', () => { gotoText.textContent = `1 – ${now.total}`; gotoInput.max = now.total; gotoInput.value = ''; gotoBox.returnValue = ''; gotoBox.showModal(); gotoInput.focus(); }),
      tile('Share', 'share', shareBook)),
    make('section', {}, make('h4', { textContent: 'Appearance' }), colours),
    segment('Scrolling', '#flow', [['scroll', 'Continuous'], ['snap', 'Page by Page']]),
    ...(wide.matches || landscape.matches ? [segment('Layout', '#view', [['1', 'One Page'], ['2', 'Two Pages']])] : []),
    make('section', {}, dim));
  menu.classList.toggle('from-title', from === title);
  menu.hidden = false;
}
document.addEventListener('pointerdown', (e) => { if (!menu.hidden && !e.target.closest?.('.pv-menu, .pv-title, .pv-trail, .pages, #pages')) closeMenu(); }, true);

// Each book starts clean, with the bars up and the page number showing.
new MutationObserver(() => {
  if (reader.hidden) { bare(false); closeFind(); closeMenu(); if (touchUI.matches) reader.classList.remove('side-open'); return; }
  paintTitle();
  paintMark();
}).observe(reader, { attributes: true, attributeFilter: ['hidden'] });
pages.addEventListener('pagechange', () => { if (!pill.dataset.book || pill.dataset.book !== titleText.textContent) { pill.dataset.book = titleText.textContent; showPill(2500); } });
