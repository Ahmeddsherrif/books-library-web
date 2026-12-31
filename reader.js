import * as pdfjs from './pdfjs/legacy/build/pdf.mjs';

const base = new URL('./pdfjs/', import.meta.url).href;
pdfjs.GlobalWorkerOptions.workerSrc = base + 'legacy/build/pdf.worker.mjs';

const $ = (s) => document.querySelector(s);
const container = $('#pages');
let doc = null, task = null, book = null, observer = null;
let current = 1, session = 0;
// Zoom runs from fit height (0) to fit width (1).
let zoom = Number(localStorage.getItem('zoom') ?? (localStorage.getItem('fit') === 'height' ? 0 : 1));
if (!(zoom >= 0 && zoom <= 1)) zoom = 1;
let target = zoom, zooming = 0;
// Pages side by side: one, two, or two per monitor. "monitors" holds their widths while the window is spread.
let view = localStorage.getItem('view') === '2' ? '2' : '1', monitors = null;
const columns = () => (view === 'all' ? 2 * (monitors?.length || 1) : Number(view));
let base_ = null, lastBox = '', glide = 0, moveTimer = 0;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const pageDivs = () => container.querySelectorAll('.page');

// Phones and iPad get the Preview-style viewer (preview.js). The desktop app only in a narrow window.
export const touchUI = matchMedia(window.desktop ? '(max-width: 640px)' : '(max-width: 640px), (any-pointer: coarse) and (max-width: 1400px)');
let mag = 1, anchor = 1; // magnification over fit width, and the place being read
// Where reading starts: below the top bar on touch screens, which lies over the pages.
const edge = () => (touchUI.matches ? parseFloat(getComputedStyle(container).paddingTop) : 8);

// Books stay parsed in memory, so going back to one skips reading and parsing the file.
const loadedBooks = new Map(); // key -> { task, size, ready }
function load(key, getData) {
  let entry = loadedBooks.get(key);
  if (!entry) {
    entry = { size: 0 };
    entry.ready = (async () => {
      const data = await getData();
      entry.size = data.byteLength;
      entry.task = pdfjs.getDocument({ data: new Uint8Array(data), cMapUrl: base + 'cmaps/', cMapPacked: true,
        standardFontDataUrl: base + 'standard_fonts/', wasmUrl: base + 'wasm/' });
      return entry.task.promise;
    })();
    entry.ready.catch(() => loadedBooks.delete(key));
  }
  loadedBooks.delete(key);
  loadedBooks.set(key, entry); // newest last
  return entry.ready;
}
// Keeps at most 5 books or 300 MB; the one on screen is never dropped.
function trim() {
  let total = [...loadedBooks.values()].reduce((n, e) => n + e.size, 0);
  for (const [key, e] of loadedBooks) {
    if (loadedBooks.size <= 5 && total <= 300 * 1048576) break;
    if (e.task === task || !e.task) continue;
    loadedBooks.delete(key);
    total -= e.size;
    e.task.destroy();
  }
}
export const isLoaded = (key) => loadedBooks.has(key);
// Gets a book ready before it is asked for.
export const preload = (key, getData) => load(key, getData).then(trim);
// Side panels and the cover wait until the page is on screen.
const whenIdle = (run) => (window.requestIdleCallback ? requestIdleCallback(run, { timeout: 800 }) : setTimeout(run, 50));
document.querySelector('[data-tab="thumbs"]')?.addEventListener('click', () => { if (doc && !$('#thumbs').firstChild) renderThumbs(); });

export async function openReader(key, getData, handle) {
  closeReader(true);
  const mine = session;
  book = handle;
  $('#bookTitle').textContent = book.get().title.replace(/^_+/, '').replace(/_+/g, ' ');
  const saved = localStorage.getItem('theme');
  $('#theme').value = ['light', 'black', 'sepia'].includes(saved) ? saved : 'dark';
  container.dataset.theme = $('#theme').value;
  const loaded = await load(key, getData);
  if (mine !== session) return;
  doc = loaded;
  task = loadedBooks.get(key)?.task;
  trim();
  const saved_ = handle.get(); // only now: another device's page may have arrived while loading
  const start = Math.min(Math.max(saved_.page, 1), doc.numPages);
  const pos = Math.floor(saved_.pos) && Math.abs(Math.floor(saved_.pos) - start) <= 12 ? saved_.pos : start;
  current = start;
  book.update({ pages: doc.numPages, page: start });
  $('#pageCount').textContent = `/ ${doc.numPages}`;
  $('#pageInput').max = doc.numPages;
  mag = 1;
  anchor = pos;
  container.classList.remove('magnified');
  if (touchUI.matches) zoom = target = 1;
  paintView();
  paintFit();
  $('#reader').classList.toggle('side-open', !touchUI.matches && window.innerWidth > 900 && localStorage.getItem('sideOpen') !== '0');
  // Same view as last time, applied before layout so the position is exact.
  if (!touchUI.matches && localStorage.getItem('focus') === '1') {
    $('#reader').classList.add('focus');
    peek(2500);
    enterFullscreen();
  }
  await layout(pos);
  if (mine !== session) return;
  const late = handle.get();
  if (late.page !== start) window.reader.sync(Math.abs(Math.floor(late.pos) - late.page) <= 1 ? late.pos : late.page, late.page);
  else markSeen();
  renderBookmarks();
  container.focus();
  whenIdle(() => {
    if (mine !== session) return;
    renderOutline(mine).then(() => { if (mine === session) renderBookmarks(); }); // adds chapter names to bookmarks
    if (!$('#thumbs').hidden) renderThumbs(); // otherwise built when you open the Pages tab
    makeCover(mine);
  });
  container.focus();
}

// switching = another book follows, so full screen stays as it is.
export function closeReader(switching) {
  savePos();
  clearTimeout(moveTimer);
  glide = 0;
  session++;
  observer?.disconnect();
  pageDivs().forEach(release);
  doc = task = book = observer = null;
  container.replaceChildren();
  $('#outline').replaceChildren();
  $('#bookmarks').replaceChildren();
  chapters = [];
  previews.clear();
  query = '';
  findRun++;
  thumbObserver?.disconnect();
  for (const id of ['#thumbs', '#findResults', '#findStatus']) $(id).replaceChildren();
  $('#findInput').value = $('#tocFilter').value = '';
  if (!switching) {
    setFocus(false);
    dispatchEvent(new Event('reader-closed'));
    monitors = null;
    held = 0;
    view = localStorage.getItem('view') === '2' ? '2' : '1';
    $('#reader').classList.remove('spanned');
  }
}

// iOS Safari keeps canvas memory until the size is zeroed.
function release(div) {
  div.querySelectorAll('canvas').forEach((c) => { c.width = c.height = 0; });
  div.replaceChildren();
}

// Space available to a page.
const room = () => {
  const st = getComputedStyle(container);
  const full = container.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight);
  // Width of one page: the narrowest column, less a gutter.
  const share = view === 'all' && monitors ? Math.min(...monitors) / monitors.reduce((a, b) => a + b, 0) / 2 : 1 / columns();
  const w = columns() > 1 ? full * share - 12 : full;
  if (touchUI.matches) return { w, h: container.clientHeight - parseFloat(st.paddingTop) - parseFloat(st.paddingBottom) };
  return {
    w,
    // Fit height keeps the page clear of the floating toolbar (hidden in focus mode).
    h: container.clientHeight - ($('#reader').classList.contains('focus') ? 16 : 84)
  };
};
function scaleFor(w, h, space) {
  const wide = space.w / w;
  const tall = Math.min(space.h / h, wide);
  return tall + (wide - tall) * zoom;
}
const box = () => `${container.clientWidth}x${container.clientHeight}`;

function size(div, space = room()) {
  const w = Number(div.dataset.w) || base_.width, h = Number(div.dataset.h) || base_.height;
  const s = Math.max(scaleFor(w, h, space) * (touchUI.matches ? mag : 1), 0.05);
  div.style.width = `${w * s}px`;
  div.style.height = `${h * s}px`;
  div.style.setProperty('--scale-factor', s);
  div.style.setProperty('--total-scale-factor', s);
  return s;
}

// Position as "page + fraction of it above the top edge", independent of zoom and screen size.
function position() {
  const top = container.scrollTop + edge() + 0.5;
  let found = null;
  for (const div of pageDivs()) {
    if (div.offsetTop > top) break;
    if (!found || div.offsetTop > found.offsetTop) found = div;
  }
  if (!found) return 1;
  return Number(found.dataset.page) + Math.min(Math.max((top - found.offsetTop) / found.offsetHeight, 0), 0.999);
}
function scrollToPos(pos) {
  const div = container.querySelector(`[data-page="${Math.floor(pos)}"]`);
  if (div) container.scrollTop = div.offsetTop - edge() + (pos % 1) * div.offsetHeight;
}
// Where this view last was. Unless it has moved since, it says nothing, so it cannot undo another device's page.
let seen = { pos: 0, page: 0 };
const here = () => Math.round(position() * 1000) / 1000;
const markSeen = () => { seen = { pos: here(), page: current }; };
const done = (page) => (page + columns() > doc.numPages ? { status: 'done' } : {});
function savePos() {
  if (!doc || !book || !container.clientHeight || !pageDivs().length) return;
  const pos = here();
  if (current === seen.page && Math.abs(pos - seen.pos) <= 0.004) return;
  seen = { pos, page: current };
  if (Math.abs(pos - (book.get().pos || 0)) > 0.004 || current !== book.get().page) book.update({ pos, page: current, ...done(current) });
}
// Capture phase: runs before the sync module sends the position.
addEventListener('pagehide', savePos, true);
addEventListener('visibilitychange', () => { if (document.hidden) savePos(); }, true);

// Placeholders use page 1's size; each page corrects itself when rendered.
async function layout(target) {
  const mine = session;
  const first = await doc.getPage(1);
  if (mine !== session) return;
  base_ = first.getViewport({ scale: 1 });
  observer?.disconnect();
  observer = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) { e.target.dataset.near = '1'; renderPage(e.target); }
      else { delete e.target.dataset.near; if (e.target.dataset.done) { release(e.target); delete e.target.dataset.done; } }
    }
  }, { root: container, rootMargin: '80% 0px' });
  const divs = [], space = room(); // measured once, not once per page
  for (let n = 1; n <= doc.numPages; n++) {
    const div = document.createElement('div');
    div.className = 'page';
    div.dataset.page = n;
    size(div, space);
    divs.push(div);
  }
  pageDivs().forEach(release);
  container.replaceChildren(...divs);
  lastBox = box();
  scrollToPos(target);
  setCurrent(current);
  divs.forEach((d) => observer.observe(d));
}

// The point in the middle of the screen stays put while pages are resized.
function resizeAroundCenter() {
  const mid = container.scrollTop + container.clientHeight / 2;
  const divs = [...pageDivs()];
  let at = divs[0];
  for (const d of divs) { if (d.offsetTop > mid) break; at = d; }
  const inside = Math.min(Math.max((mid - at.offsetTop) / at.offsetHeight, 0), 1);
  const space = room();
  divs.forEach((d) => size(d, space));
  container.scrollTop = at.offsetTop + inside * at.offsetHeight - container.clientHeight / 2;
}
// Redraw sharp. The old bitmap stays on screen until the new one is ready.
function redraw() {
  pageDivs().forEach((div) => {
    if (div.dataset.near) { delete div.dataset.done; renderPage(div); }
    else if (div.dataset.done) { release(div); delete div.dataset.done; }
  });
}
function paintFit() {
  $('#fitW').classList.toggle('on', target === 1);
  $('#fitH').classList.toggle('on', target === 0);
  $('#zoomOut').disabled = target === 0;
  $('#zoomIn').disabled = target === 1;
  container.dataset.fit = zoom === 1 ? 'width' : zoom === 0 ? 'height' : 'between';
}
// Screen or layout changed: refit.
function relayout() {
  if (!doc || !base_ || !container.clientWidth) return;
  savePos(); // keep a move that was not saved yet
  lastBox = box();
  glide = Date.now() + 300;
  if (touchUI.matches) { // rotation: the line at the top stays at the top
    const keep = anchor, space = room();
    pageDivs().forEach((d) => size(d, space));
    scrollToPos(keep);
    container.scrollLeft = (container.scrollWidth - container.clientWidth) / 2;
    setCurrent(Math.floor(keep), false);
  } else resizeAroundCenter();
  markSeen();
  redraw();
}

let zoomSave = 0, sharpen = 0;
// Ease towards the wanted zoom, keeping the middle of the screen in place; redraw sharp when it settles.
function setZoom(next) {
  if (!doc || touchUI.matches) return;
  target = Math.min(Math.max(next, 0), 1);
  clearTimeout(zoomSave);
  zoomSave = setTimeout(() => localStorage.setItem('zoom', target), 200); // once per gesture, not per wheel tick
  paintFit();
  if (!zooming && zoom !== target) zooming = requestAnimationFrame(step_);
}
function step_() {
  zooming = 0;
  if (!doc) return;
  zoom = calm.matches || Math.abs(target - zoom) < 0.01 ? target : zoom + (target - zoom) * 0.3;
  paintFit();
  glide = Date.now() + 300; // the page being read does not change while zooming
  // While zooming only the sizes change (the drawn pages stretch); text and sharpness come back when you stop.
  container.classList.add('zooming');
  clearTimeout(sharpen);
  resizeAroundCenter();
  if (zoom !== target) { zooming = requestAnimationFrame(step_); return; }
  if (zoom === 0) scrollToPos(current);
  sharpen = setTimeout(() => { if (doc) redraw(); container.classList.remove('zooming'); }, 180);
}
const zoomBy = (amount) => setZoom(target + amount);

// Middle of one monitor, as a share of the window: monitor widths are physical pixels, not CSS pixels.
const centre = (i) => `${(monitors.slice(0, i).reduce((a, b) => a + b, 0) + monitors[i] / 2) / monitors.reduce((a, b) => a + b, 0) * 100}%`;
function paintView() {
  const cols = columns();
  if (cols > 1) container.dataset.cols = cols; else delete container.dataset.cols;
  container.style.gridTemplateColumns = cols === 1 ? '' : view === 'all' && monitors
    ? monitors.map((w) => `${w}fr ${w}fr`).join(' ') : `repeat(${cols}, 1fr)`;
  // Keep the controls on one screen instead of across a bezel.
  const mid = monitors && Math.floor((monitors.length - 1) / 2);
  $('#dock').style.left = monitors ? centre(mid) : '';
  $('#exitFocus').style.left = $('#dock').style.left; // the middle of the window can be a bezel
  $('#barShow').style.left = $('#dock').style.left; // same monitor as the controls
  $('#view').value = view;
  container.classList.toggle('snap', localStorage.getItem('flow') === 'snap');
  $('#flow').value = container.classList.contains('snap') ? 'snap' : 'scroll';
}
// widths: one per monitor while the window is spread over them, otherwise null.
let held = 0;
function setView(next, widths = null) {
  const page = held || current, kind = view;
  held = 0;
  mag = 1;
  container.classList.remove('magnified');
  view = next;
  monitors = widths;
  if (next !== 'all') localStorage.setItem('view', next);
  else $('#reader').classList.remove('side-open');
  $('#reader').classList.toggle('spanned', Boolean(monitors));
  paintView();
  if (!doc) return;
  glide = Date.now() + 500;
  if (kind !== next) { setZoom(columns() > 1 ? 0 : 1); zoom = target; } // whole pages side by side, full width for one; no animation
  relayout();
  scrollToPos(page);
  setCurrent(page);
}
const single = () => (localStorage.getItem('view') === '2' ? '2' : '1');
window.readerSpread = (widths) => setView(widths ? 'all' : single(), widths);
window.readerHold = () => { held = current; glide = Date.now() + 3000; };
$('#view').onchange = (e) => { if (e.target.value !== 'all') setView(e.target.value); };
$('#flow').onchange = (e) => { localStorage.setItem('flow', e.target.value); paintView(); if (doc) scrollToPos(current); };

// At most two pages are drawn at once, the one nearest the screen first, so scrolling stays responsive.
const queued = new Set();
let drawing = 0;
function renderPage(div) {
  queued.add(div);
  queueMicrotask(drawNext);
}
async function drawNext() {
  if (drawing >= 2) return;
  const mid = container.scrollTop + container.clientHeight / 2;
  let next = null, best = Infinity;
  for (const div of queued) {
    if (!div.isConnected || !div.dataset.near || div.dataset.done) { queued.delete(div); continue; }
    const distance = Math.abs(div.offsetTop + div.offsetHeight / 2 - mid);
    if (distance < best) { best = distance; next = div; }
  }
  if (!next) return;
  queued.delete(next);
  drawing++;
  try { await drawPage(next); } finally { drawing--; drawNext(); }
}
// A live CSS filter is re-applied on every scrolled frame, which is slow across monitors: paint it in once.
function bake(canvas) {
  const { filter } = getComputedStyle(canvas);
  if (filter === 'none' || !canvas.width) return;
  const copy = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height });
  copy.getContext('2d').drawImage(canvas, 0, 0);
  const paint = canvas.getContext('2d');
  paint.save();
  paint.setTransform(1, 0, 0, 1, 0, 0);
  paint.clearRect(0, 0, canvas.width, canvas.height);
  paint.filter = filter;
  paint.drawImage(copy, 0, 0);
  paint.restore();
  canvas.style.filter = 'none';
  copy.width = copy.height = 0;
}
new MutationObserver(() => { if (monitors && doc) redraw(); }).observe(container, { attributes: true, attributeFilter: ['data-theme'] });
async function drawPage(div) {
  if (div.dataset.done || !doc) return;
  div.dataset.done = '1';
  const mine = session, turn = (div.turn || 0) + 1;
  div.turn = turn;
  const stale = () => mine !== session || div.turn !== turn || !div.isConnected;
  try {
    const page = await doc.getPage(Number(div.dataset.page));
    if (stale()) return;
    const natural = page.getViewport({ scale: 1 });
    div.dataset.w = natural.width;
    div.dataset.h = natural.height;
    const height = div.offsetHeight, above = div.offsetTop < container.scrollTop;
    const viewport = page.getViewport({ scale: size(div) });
    if (above) container.scrollTop += div.offsetHeight - height; // keep the reading line still
    // Cap the canvas so phones do not run out of memory; one full-width page gets more, many side by side less.
    const limit = touchUI.matches && mag > 1.2 ? 9e6 : matchMedia('(pointer: coarse)').matches || columns() > 2 ? 5e6 : 12e6;
    const ratio = Math.min(window.devicePixelRatio || 1, monitors ? 1.25 : columns() > 2 ? 1.5 : 4, Math.sqrt(limit / (viewport.width * viewport.height)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width * ratio);
    canvas.height = Math.floor(viewport.height * ratio);
    await page.render({ canvas, viewport, transform: ratio === 1 ? null : [ratio, 0, 0, ratio, 0, 0] }).promise;
    if (stale()) { canvas.width = canvas.height = 0; return; }
    const text = document.createElement('div');
    text.className = 'textLayer';
    if (!div.firstChild) canvas.className = 'fresh';
    div.querySelectorAll('canvas').forEach((c) => { c.width = c.height = 0; });
    div.replaceChildren(canvas, text);
    if (monitors) bake(canvas);
    const content = await page.getTextContent();
    const layer = new pdfjs.TextLayer({ textContentSource: content, container: text, viewport });
    await layer.render();
    if (stale()) return;
    window.alignText?.(text, layer.textDivs, content.items, viewport);
    document.dispatchEvent(new Event('paint-hits'));
  } catch (e) {
    if (mine === session) console.error(e);
  }
}

function goTo(n, record = true) {
  if (!doc || !Number.isFinite(n)) return;
  stopKeys();
  const page = Math.min(Math.max(Math.round(n), 1), doc.numPages);
  const div = container.querySelector(`[data-page="${page}"]`);
  if (!div) return;
  const near = Math.abs(page - current) <= columns();
  if (record && !near) document.dispatchEvent(new CustomEvent('jump', { detail: { id: book.id, from: current, to: page } }));
  glide = near && !calm.matches ? Date.now() + 500 : 0;
  container.scrollTo({ top: div.offsetTop - edge(), behavior: glide ? 'smooth' : 'instant' });
  setCurrent(page);
}

// keep = false while scrolling: savePos stores the page once the scroll stops.
function setCurrent(page, keep = true) {
  $('#pageInput').value = page;
  const percent = Math.round((page / doc.numPages) * 100);
  $('#readInfo').textContent = `Page ${page} of ${doc.numPages} · ${percent}% read`;
  $('#readProgress i').style.width = `${percent}%`;
  $('#scrub').max = doc.numPages;
  $('#scrub').value = page;
  markChapter();
  document.querySelector('#thumbs .here')?.classList.remove('here');
  $(`#thumbs [data-thumb="${page}"]`)?.classList.add('here');
  container.dispatchEvent(new CustomEvent('pagechange', { detail: { page, total: doc.numPages } }));
  if (page !== current) {
    current = page;
    if (keep) book.update({ page, ...done(page) });
  }
  const marked = book.get().bookmarks.some((b) => b.page === page);
  $('#bookmark').textContent = marked ? '★' : '☆';
  paintAdd();
}

let frame = 0;
container.addEventListener('scroll', () => {
  cancelAnimationFrame(frame);
  clearTimeout(moveTimer);
  moveTimer = setTimeout(savePos, 150);
  if (touchUI.matches && doc && box() === lastBox) anchor = position(); // not while the screen is turning
  if (Date.now() < glide) return;
  frame = requestAnimationFrame(() => {
    if (!doc) return;
    const line = container.scrollTop + container.clientHeight / 3;
    let page = 1, row = -1;
    for (const div of pageDivs()) {
      if (div.offsetTop > line) break;
      if (div.offsetTop > row) { row = div.offsetTop; page = Number(div.dataset.page); }
    }
    setCurrent(page, false);
  });
});

function toggleBookmark() {
  if (!doc) return;
  const list = book.get().bookmarks;
  const exists = list.some((b) => b.page === current);
  const next = exists ? list.filter((b) => b.page !== current)
    : [...list, { page: current, label: '' }].sort((a, b) => a.page - b.page);
  book.update({ bookmarks: next });
  renderBookmarks();
  setCurrent(current);
}

function item(label, onclick) {
  const li = document.createElement('li');
  const button = document.createElement('button');
  button.textContent = label;
  button.onclick = onclick;
  li.append(button);
  return li;
}

const RIBBON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4z"/></svg>';
const tag = (name, props = {}, ...kids) => { const n = Object.assign(document.createElement(name), props); n.append(...kids.filter(Boolean)); return n; };
const chapterOf = (page) => chapters.filter((c) => c.page && c.page <= page).sort((a, b) => a.page - b.page).pop()?.li.querySelector('.toc-row button:last-child')?.textContent;
// The big button at the top saves the page you are on, or takes it off again.
function paintAdd() {
  const add = $('#bookmarks .bm-add');
  if (!add || !book) return;
  const saved = book.get().bookmarks.some((b) => b.page === current);
  add.classList.toggle('saved', saved);
  add.querySelector('strong').textContent = saved ? `Page ${current} is bookmarked` : `Bookmark page ${current}`;
  add.querySelector('small').textContent = saved ? 'Tap to remove' : 'One tap, or press B';
  for (const li of document.querySelectorAll('#bookmarks li[data-page]')) li.classList.toggle('here', Number(li.dataset.page) === current);
}
// Small picture of a bookmarked page in the list, drawn once per book.
const previews = new Map();
async function preview(li) {
  const n = Number(li.dataset.page), mine = session, slot = li.querySelector('.bm-num');
  if (!previews.has(n)) previews.set(n, doc.getPage(n).then(async (page) => {
    const viewport = page.getViewport({ scale: 132 / page.getViewport({ scale: 1 }).width });
    const canvas = Object.assign(document.createElement('canvas'), { width: viewport.width, height: viewport.height });
    await page.render({ canvas, viewport }).promise;
    return canvas.toDataURL('image/jpeg', 0.8);
  }).catch(() => ''));
  const url = await previews.get(n);
  if (url && mine === session) slot.replaceChildren(Object.assign(document.createElement('img'), { src: url, alt: '' }), tag('b', { textContent: n }));
}
// A bookmarked page is marked on the page itself (reader.css).
function paintPages() {
  const marked = new Set(book.get().bookmarks.map((b) => b.page));
  for (const div of pageDivs()) div.classList.toggle('bookmarked', marked.has(Number(div.dataset.page)));
}
function renderBookmarks() {
  paintPages(); // first: the list below may wait while you type
  if (document.activeElement?.closest('#bookmarks input')) return; // never redraw under your typing
  const marks = book.get().bookmarks;
  const add = tag('button', { className: 'bm-add', onclick: toggleBookmark }, tag('span', { className: 'bm-icon', innerHTML: RIBBON }), tag('span', {}, tag('strong'), tag('small')));
  const cards = marks.map((mark) => {
    const note = tag('input', { value: mark.label, placeholder: 'Add a note…', maxLength: 200, ariaLabel: `Note for page ${mark.page}` });
    note.onkeydown = (e) => { if (e.key === 'Enter') note.blur(); };
    note.onchange = () => book.update({ bookmarks: book.get().bookmarks.map((b) => (b.page === mark.page ? { ...b, label: note.value.trim() } : b)) });
    const chapter = chapterOf(mark.page);
    const li = tag('li', {},
      tag('button', { className: 'bm-go', onclick: () => { goTo(mark.page); closeDrawer(); } },
        tag('span', { className: 'bm-num', textContent: mark.page }),
        tag('span', { className: 'bm-text' }, tag('strong', { textContent: chapter || `Page ${mark.page}` }), tag('small', { textContent: chapter ? `Page ${mark.page} of ${doc.numPages}` : `${Math.round((mark.page / doc.numPages) * 100)}% through the book` }))),
      tag('button', { className: 'bm-del', textContent: '×', title: 'Remove bookmark', ariaLabel: `Remove bookmark on page ${mark.page}`, onclick: () => window.reader.bookmark(mark.page) }),
      note);
    li.dataset.page = mark.page;
    return li;
  });
  if (touchUI.matches) cards.forEach(preview);
  $('#bookmarks').replaceChildren(tag('li', { className: 'bm-top' }, add), ...cards,
    ...(marks.length ? [] : [tag('li', { className: 'bm-empty', textContent: 'Your saved pages show up here, on all your devices.' })]));
  paintAdd();
}

let chapters = []; // { li, page }
let query = '', findRun = 0, thumbObserver = null, hit = -1;

function step(by) {
  const rows = [...$('#findResults').children];
  if (!rows.length) return;
  hit = (hit + by + rows.length) % rows.length;
  rows.forEach((r, i) => r.classList.toggle('now', i === hit));
  rows[hit].scrollIntoView({ block: 'nearest' });
  goTo(Number(rows[hit].dataset.page));
}

const setOpen = (li, open) => {
  li.classList.toggle('open', open);
  li.querySelector(':scope > .toc-row > .tw')?.setAttribute('aria-expanded', String(open));
};

async function renderOutline(mine) {
  const pdf = doc;
  const outline = await pdf.getOutline().catch(() => null);
  if (mine !== session) return;
  if (!outline?.length) {
    $('#outline').replaceChildren(Object.assign(document.createElement('li'), { className: 'empty', textContent: 'This PDF has no table of contents. Use Pages or Search.' }));
    return;
  }
  const pageOf = async (entry) => {
    const dest = typeof entry.dest === 'string' ? await pdf.getDestination(entry.dest) : entry.dest;
    if (!dest) return 0;
    return (typeof dest[0] === 'number' ? dest[0] : await pdf.getPageIndex(dest[0])) + 1;
  };
  const found = [];
  const build = (items) => items.map((entry) => {
    const chapter = { page: 0 };
    const li = item(entry.title, () => {
      if (!chapter.page) return;
      goTo(chapter.page);
      closeDrawer();
    });
    const row = Object.assign(document.createElement('div'), { className: 'toc-row' });
    const twisty = Object.assign(document.createElement('button'), { className: 'tw' });
    if (entry.items.length) {
      twisty.ariaLabel = `Show or hide sections of ${entry.title}`;
      twisty.onclick = () => setOpen(li, !li.classList.contains('open'));
    } else twisty.disabled = true;
    row.append(twisty, li.firstChild);
    li.append(row);
    chapter.li = li;
    found.push({ chapter, entry });
    if (entry.items.length) {
      const ul = document.createElement('ul');
      ul.append(...build(entry.items));
      li.append(ul);
    }
    return li;
  });
  $('#outline').replaceChildren(...build(outline));
  // Group the top level: what comes before the parts, the parts, and what follows them.
  const top = [...$('#outline').children], parts = top.map((li, i) => (li.querySelector(':scope > ul') ? i : -1)).filter((i) => i >= 0);
  if (parts.length) {
    // Each section is a header that folds like any part.
    const section = (name, items) => {
      if (!items.length) return [];
      const li = Object.assign(document.createElement('li'), { className: 'group open' });
      const row = Object.assign(document.createElement('div'), { className: 'toc-row' });
      const twisty = Object.assign(document.createElement('button'), { className: 'tw', ariaLabel: `Show or hide ${name}`, ariaExpanded: 'true' });
      const title = Object.assign(document.createElement('button'), { textContent: name });
      twisty.onclick = title.onclick = () => setOpen(li, !li.classList.contains('open'));
      const ul = document.createElement('ul');
      ul.append(...items);
      row.append(twisty, title);
      li.append(row, ul);
      return [li];
    };
    const end = parts.at(-1) + 1;
    $('#outline').replaceChildren(...section('Front matter', top.slice(0, parts[0])),
      ...section('Chapters', top.slice(parts[0], end)), ...section('Back matter', top.slice(end)));
  }
  for (const { chapter, entry } of found) {
    chapter.page = await pageOf(entry).catch(() => 0);
    chapter.li.dataset.page = chapter.page || '';
  }
  if (mine !== session) return;
  chapters = found.map((f) => f.chapter);
  markChapter();
  // Start collapsed, except the branch being read.
  for (let li = $('#outline .here'); li; li = li.parentElement.closest('#outline li')) setOpen(li, true);
}

function markChapter() {
  let best = null;
  for (const c of chapters) if (c.page && c.page <= current && (!best || c.page >= best.page)) best = c;
  document.querySelector('#outline .here')?.classList.remove('here');
  if (!best) return;
  best.li.classList.add('here');
  $('#readInfo').textContent = `${best.li.querySelector('.toc-row button:last-child').textContent} · page ${current} of ${doc.numPages}`;
}

function filterToc(text) {
  const q = text.trim().toLowerCase();
  $('#outline').classList.toggle('filtering', Boolean(q));
  const visit = (li) => {
    const own = !li.classList.contains('group') && li.querySelector('.toc-row button:last-child')?.textContent.toLowerCase().includes(q);
    const inside = [...li.querySelectorAll(':scope > ul > li')].map(visit).some(Boolean);
    li.hidden = Boolean(q) && !own && !inside;
    return own || inside;
  };
  document.querySelectorAll('#outline > li').forEach(visit);
}

async function find(text) {
  const mine = ++findRun;
  const pdf = doc;
  query = text.trim().toLowerCase();
  $('#findResults').replaceChildren();
  hit = -1;
  document.dispatchEvent(new Event('paint-hits'));
  if (!pdf || query.length < 2) { $('#findStatus').textContent = query ? 'Type at least 2 characters.' : ''; return; }
  let total = 0;
  for (let n = 1; n <= pdf.numPages && total < 200; n++) {
    const content = await (await pdf.getPage(n)).getTextContent();
    if (mine !== findRun) return;
    const full = content.items.map((i) => i.str).join(' ').replace(/\s+/g, ' ');
    const at = full.toLowerCase().indexOf(query);
    if (at > -1) {
      total++;
      const li = item(`p. ${n}: …${full.slice(Math.max(0, at - 30), at + query.length + 50)}…`, () => { goTo(n); closeDrawer(); });
      li.dataset.page = n;
      $('#findResults').append(li);
      document.dispatchEvent(new Event('paint-hits'));
    }
    $('#findStatus').textContent = `${total} matching pages (searched ${n} of ${pdf.numPages})`;
  }
  $('#findStatus').textContent = total ? `${total >= 200 ? 'First 200' : total} matching pages` : 'No matches. Scanned books have no searchable text.';
}

function renderThumbs() {
  const mine = session;
  thumbObserver = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting || e.target.dataset.done) continue;
      e.target.dataset.done = '1';
      doc.getPage(Number(e.target.dataset.thumb)).then(async (page) => {
        const viewport = page.getViewport({ scale: 130 / page.getViewport({ scale: 1 }).width });
        const canvas = Object.assign(document.createElement('canvas'), { width: viewport.width, height: viewport.height });
        await page.render({ canvas, viewport }).promise;
        if (mine === session) e.target.prepend(canvas);
      }).catch(() => {});
    }
  }, { root: $('#thumbs'), rootMargin: '300px 0px' });
  $('#thumbs').replaceChildren(...Array.from({ length: doc.numPages }, (_, i) => {
    const button = document.createElement('button');
    button.dataset.thumb = i + 1;
    button.append(Object.assign(document.createElement('span'), { textContent: i + 1 }));
    button.onclick = () => { goTo(i + 1); closeDrawer(); };
    if (i + 1 === current) button.className = 'here';
    thumbObserver.observe(button);
    return button;
  }));
}

// Full screen needs a tap or key press on the web; after a restart, the first one restores it.
let waiting = false;
function enterFullscreen() {
  if (document.fullscreenElement) return;
  if (window.desktop) return window.desktop.fullscreen();
  const request = () => document.documentElement.requestFullscreen?.()?.catch(() => {});
  if (navigator.userActivation?.isActive) return request();
  if (waiting) return;
  waiting = true;
  const once = (e) => {
    removeEventListener('click', once, true);
    removeEventListener('keydown', once, true);
    waiting = false;
    if ($('#reader').classList.contains('focus') && e.key !== 'Escape' && !e.target.closest?.('#exitFocus')) request();
  };
  addEventListener('click', once, true);
  addEventListener('keydown', once, true);
}
// Saved after a moment: the exit that happens while the app is closing must not count.
const rememberFocus = () => setTimeout(() => {
  if (doc) localStorage.setItem('focus', $('#reader').classList.contains('focus') ? '1' : '0');
}, 300);

function setFocus(on) {
  const reader = $('#reader');
  if (reader.classList.contains('focus') === on) return;
  reader.classList.toggle('focus', on);
  if (doc) rememberFocus();
  peek(on ? 2500 : 0); // show the close button briefly so it is easy to find
  if (on && !monitors) enterFullscreen(); // full screen would fall back to one monitor
  else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }

// The close button in full screen: mouse near the top, or a tap on touch screens.
let peekTimer = 0;
function peek(ms) {
  clearTimeout(peekTimer);
  $('#reader').classList.toggle('peek', ms > 0);
  if (ms > 0 && ms < Infinity) peekTimer = setTimeout(() => $('#reader').classList.remove('peek'), ms);
}
let pointer = 'mouse';
$('#reader').addEventListener('pointerdown', (e) => { pointer = e.pointerType; }, true);
$('#reader').addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || !$('#reader').classList.contains('focus')) return;
  if (e.clientY < 90) {
    if (monitors) { // bring the close button to the monitor the mouse is on
      let x = e.clientX / window.innerWidth * monitors.reduce((a, b) => a + b, 0), i = 0;
      while (i < monitors.length - 1 && x > monitors[i]) x -= monitors[i++];
      $('#exitFocus').style.left = centre(i);
    }
    peek(Infinity);
  }
  else if ($('#reader').classList.contains('peek')) peek(600);
});
// Touch: swipes and single taps never show the controls in focus mode. A double tap shows or hides them.
let tap = null;
container.addEventListener('click', (e) => {
  if (pointer === 'mouse' || !$('#reader').classList.contains('focus') || String(getSelection())) return;
  const double = tap && e.timeStamp - tap.time < 350 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 30;
  tap = double ? null : { time: e.timeStamp, x: e.clientX, y: e.clientY };
  if (double) peek($('#reader').classList.contains('peek') ? 0 : 4000);
});
container.addEventListener('scroll', () => { tap = null; }, { passive: true });
// Using the controls keeps them up.
$('#dock').addEventListener('pointerdown', () => { if (pointer !== 'mouse' && $('#reader').classList.contains('focus')) peek(4000); });
$('#exitFocus').onclick = () => setFocus(false);

async function makeCover(mine) {
  const { id } = book;
  if (await window.api.getCover(id)) return;
  const page = await doc.getPage(1);
  const viewport = page.getViewport({ scale: 300 / page.getViewport({ scale: 1 }).width });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvas, viewport }).promise;
  if (mine === session) await window.api.setCover(id, canvas.toDataURL('image/jpeg', 0.75));
}

function closeDrawer() {
  if (window.innerWidth <= 900 || (touchUI.matches && window.innerHeight <= 500)) $('#reader').classList.remove('side-open');
}
$('#sideBtn').onclick = () => $('#reader').classList.toggle('side-open');
container.addEventListener('click', closeDrawer);

// Refit on rotation, window resize, sidebar and full screen: whenever the page area changes size.
let resizeTimer;
new ResizeObserver(() => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (doc && container.clientWidth && box() !== lastBox) relayout();
  }, 120);
}).observe(container);

// Snap mode: one wheel step moves one row. A page taller than the screen scrolls normally.
let snapWait = 0;
container.addEventListener('wheel', (e) => {
  if (!doc || e.ctrlKey || e.metaKey || !e.deltaY || !container.classList.contains('snap')) return;
  const page = container.querySelector(`[data-page="${current}"]`);
  if (!page || page.offsetHeight > container.clientHeight) return;
  e.preventDefault();
  if (Date.now() < snapWait) return;
  const rows = [...new Set([...pageDivs()].map((d) => Math.max(d.offsetTop - 8, 0)))];
  const at = container.scrollTop;
  const next = e.deltaY > 0 ? rows.find((t) => t > at + 4) : rows.filter((t) => t < at - 4).pop();
  if (next === undefined) return;
  snapWait = Date.now() + 250;
  container.scrollTo({ top: next, behavior: calm.matches ? 'instant' : 'smooth' });
}, { passive: false });

// Ctrl + scroll, trackpad or two-finger pinch zooms smoothly between the two fits.
addEventListener('wheel', (e) => {
  if (!doc || !(e.ctrlKey || e.metaKey)) return;
  e.preventDefault();
  zoomBy(-Math.max(-100, Math.min(100, e.deltaY)) * 0.0015);
}, { passive: false });
addEventListener('keydown', (e) => {
  if (!doc || !(e.ctrlKey || e.metaKey) || !['+', '=', '-', '0'].includes(e.key)) return;
  e.preventDefault();
  if (e.key === '0') setZoom(1); else zoomBy(e.key === '-' ? -0.2 : 0.2);
});

// Smallest magnification shows the whole page.
function minMag() {
  const div = container.querySelector(`[data-page="${current}"]`);
  if (!div || !base_) return 1;
  const space = room(), w = Number(div.dataset.w) || base_.width, h = Number(div.dataset.h) || base_.height;
  return Math.min(1, (space.h / h) / (space.w / w));
}
export const magnification = () => mag;
// Zooms so the point of the page at (fromX, fromY) lands at (x, y).
export function magnify(next, x, y, fromX = x, fromY = y) {
  if (!doc || !base_) return;
  let at = null;
  for (const d of pageDivs()) {
    if (at && d.getBoundingClientRect().top > fromY) break;
    at = d;
  }
  if (!at) return;
  const before = at.getBoundingClientRect();
  const fx = (fromX - before.left) / before.width, fy = (fromY - before.top) / before.height;
  mag = Math.min(Math.max(next, minMag()), 5);
  container.classList.toggle('magnified', mag > 1.001);
  container.classList.add('zooming');
  clearTimeout(sharpen);
  glide = Date.now() + 300;
  const space = room();
  pageDivs().forEach((d) => size(d, space));
  const after = at.getBoundingClientRect();
  container.scrollLeft += after.left + fx * after.width - x;
  container.scrollTop += after.top + fy * after.height - y;
  sharpen = setTimeout(() => { if (doc) { redraw(); anchor = position(); } container.classList.remove('zooming'); }, 220);
}

const spread = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
const middle = (t) => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2];
let pinch = 0, pinchAt = null;
container.addEventListener('touchstart', (e) => { if (e.touches.length === 2) { pinch = spread(e.touches); pinchAt = middle(e.touches); } }, { passive: true });
container.addEventListener('touchmove', (e) => {
  if (!pinch || e.touches.length !== 2) return;
  e.preventDefault();
  const ratio = spread(e.touches) / pinch, at = middle(e.touches);
  if (touchUI.matches) magnify(mag * ratio, ...at, ...pinchAt); else zoomBy(ratio - 1);
  pinch = spread(e.touches);
  pinchAt = at;
}, { passive: false });
container.addEventListener('touchend', (e) => {
  if (e.touches.length > 1 || !pinch) return;
  pinch = 0;
  if (touchUI.matches && mag !== 1 && Math.abs(mag - 1) < 0.08) magnify(1, ...pinchAt);
}, { passive: true });
// iOS Safari would otherwise zoom the whole page.
$('#reader').addEventListener('gesturestart', (e) => e.preventDefault());

$('#prevPage').onclick = () => goTo(current - columns());
$('#nextPage').onclick = () => goTo(current + columns());
const tabs = document.querySelectorAll('#readerBody [data-tab]');
tabs.forEach((tab) => { tab.onclick = () => tabs.forEach((t) => {
  t.classList.toggle('on', t === tab);
  $(`#${t.dataset.tab}`).hidden = t !== tab;
  localStorage.setItem('sideTab', tab.dataset.tab);
}); });
document.querySelector(`#readerBody [data-tab="${localStorage.getItem('sideTab')}"]`)?.click();
addEventListener('settings-synced', (e) => {
  const has = (name) => e.detail.includes(name);
  if (has('sideTab')) document.querySelector(`#readerBody [data-tab="${localStorage.getItem('sideTab')}"]`)?.click();
  if (has('sideOpen') && doc && window.innerWidth > 900) $('#reader').classList.toggle('side-open', localStorage.getItem('sideOpen') !== '0');
});
new MutationObserver(() => {
  const list = $('#reader').classList;
  // Full screen modes hide the panel by themselves: that is not your choice.
  if (doc && !touchUI.matches && window.innerWidth > 900 && !list.contains('spanned') && !list.contains('focus')) localStorage.setItem('sideOpen', list.contains('side-open') ? '1' : '0');
}).observe($('#reader'), { attributes: true, attributeFilter: ['class'] });
$('#tocFilter').oninput = (e) => filterToc(e.target.value);
$('#tocExpand').onclick = () => document.querySelectorAll('#outline li').forEach((li) => setOpen(li, true));
$('#tocCollapse').onclick = () => document.querySelectorAll('#outline li').forEach((li) => setOpen(li, false));
$('#findInput').onkeydown = (e) => { if (e.key !== 'Enter') return;
  if (e.target.value.trim().toLowerCase() === query && $('#findResults').children.length) step(e.shiftKey ? -1 : 1);
  else find(e.target.value);
};
$('#findInput').oninput = (e) => { if (!e.target.value) find(''); };
$('#scrub').oninput = (e) => { $('#pageInput').value = e.target.value; };
$('#scrub').onchange = (e) => goTo(Number(e.target.value));
// Night dimmer: one switch. Its brightness is chosen in Settings.
const applyDim = () => {
  const on = localStorage.getItem('dimOn') === '1';
  const level = Number(localStorage.getItem('dimLevel')) || 60;
  container.style.setProperty('--dim', on ? level / 100 : 1);
  $('#dim').title = on ? 'Night dimmer: on' : 'Night dimmer: off';
  $('#dim').ariaPressed = String(on);
  $('#dim').classList.toggle('on', on);
};
applyDim();
$('#dim').onclick = () => {
  localStorage.setItem('dimOn', localStorage.getItem('dimOn') === '1' ? '0' : '1');
  applyDim();
};
$('#dimLevel').value = Number(localStorage.getItem('dimLevel')) || 60;
$('#dimLevel').oninput = (e) => {
  localStorage.setItem('dimLevel', e.target.value);
  applyDim();
};
addEventListener('settings-synced', (e) => {
  const has = (name) => e.detail.includes(name);
  if (has('theme')) {
    const saved = localStorage.getItem('theme');
    $('#theme').value = ['light', 'black', 'sepia'].includes(saved) ? saved : 'dark';
    container.dataset.theme = $('#theme').value;
  }
  if (has('dimOn') || has('dimLevel')) {
    $('#dimLevel').value = Number(localStorage.getItem('dimLevel')) || 60;
    applyDim();
  }
  const wanted = Number(localStorage.getItem('zoom') ?? target);
  if (has('view') && !monitors) setView(single());
  else if (has('flow')) { paintView(); if (doc) scrollToPos(current); }
  if ((has('zoom') || has('view')) && wanted >= 0 && wanted <= 1) {
    if (doc) setZoom(wanted); else zoom = target = wanted;
  }
});
$('#focusBtn').onclick = () => setFocus(!$('#reader').classList.contains('focus'));
document.addEventListener('fullscreenchange', () => {
  // A swipe can drop full screen on a tablet: there, only the exit button leaves focus mode.
  // Wait: closing or backgrounding the app also leaves full screen, and that must keep the view.
  setTimeout(() => { if (!document.fullscreenElement && !document.hidden && doc && !monitors && !matchMedia('(pointer: coarse)').matches) setFocus(false); }, 200);
});
$('#back').addEventListener('click', () => localStorage.setItem('focus', '0'));
window.addEventListener('keydown', (e) => {
  if (!doc) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    setFocus(false);
    $('#reader').classList.add('side-open');
    $('[data-tab="searchPane"]').click();
    const picked = String(getSelection()).trim();
    if (picked) { $('#findInput').value = picked; find(picked); }
    $('#findInput').focus();
    $('#findInput').select();
  } else if (e.key === 'Escape' && $('#reader').classList.contains('focus')) setFocus(false); // even from a slider or list
  else if (e.target.matches('input, select')) return;
  else if (e.key === 'f') setFocus(!$('#reader').classList.contains('focus'));
  else if (e.key === 'Escape') setFocus(false);
});
$('#fitW').onclick = () => setZoom(1);
$('#fitH').onclick = () => setZoom(0);
$('#zoomOut').onclick = () => zoomBy(-0.2);
$('#zoomIn').onclick = () => zoomBy(0.2);
$('#bookmark').onclick = toggleBookmark;
$('#pageInput').onchange = (e) => goTo(Number(e.target.value));
$('#theme').onchange = (e) => {
  container.dataset.theme = e.target.value;
  localStorage.setItem('theme', e.target.value);
};
// Keyboard scrolling: presses add up into one eased movement, so a held arrow glides instead of stuttering.
let keyGoal = 0, keyAt = 0, keyFrame = 0;
function stopKeys() {
  cancelAnimationFrame(keyFrame);
  keyFrame = 0;
  container.style.scrollSnapType = '';
}
for (const type of ['wheel', 'pointerdown', 'touchstart']) container.addEventListener(type, stopKeys, { passive: true });
function keyStep() {
  keyAt += (keyGoal - keyAt) * 0.25;
  const done_ = Math.abs(keyGoal - keyAt) < 1;
  container.scrollTo({ top: done_ ? keyGoal : keyAt, behavior: 'instant' });
  if (done_) stopKeys(); else keyFrame = requestAnimationFrame(keyStep);
}
function scrollByKey(amount) {
  // Snap mode with whole pages on screen: one press moves one row, like the wheel.
  const page = container.querySelector(`[data-page="${current}"]`);
  if (container.classList.contains('snap') && page && page.offsetHeight <= container.clientHeight) {
    goTo(current + Math.sign(amount) * columns());
    return;
  }
  const max = container.scrollHeight - container.clientHeight;
  if (!keyFrame) keyAt = keyGoal = container.scrollTop;
  keyGoal = Math.min(Math.max(keyGoal + amount, 0), max);
  if (calm.matches) { stopKeys(); container.scrollTo({ top: keyGoal, behavior: 'instant' }); return; }
  container.style.scrollSnapType = 'none';
  if (!keyFrame) keyFrame = requestAnimationFrame(keyStep);
}

window.addEventListener('keydown', (e) => {
  if (!doc || $('#reader').hidden || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
  if (document.querySelector('dialog[open], .dd, .ctx')) return; // a menu or dialog owns the keys
  // Text boxes keep their keys. A focused slider or button does not take the arrows away from the book.
  if (e.target.matches('input:not([type=range], [type=checkbox], [type=radio]), textarea, [contenteditable="true"]')) return;
  if (!window.desktop && e.target.matches('input, select')) return;
  if (e.key === 'b') return void toggleBookmark();
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault();
    stopKeys();
    goTo(current + (e.key === 'ArrowRight' ? columns() : -columns()));
    return;
  }
  if (!window.desktop) return;
  const line = Math.max(60, container.clientHeight * 0.12), screen = container.clientHeight * 0.9;
  let amount = { ArrowDown: line, ArrowUp: -line, PageDown: screen, PageUp: -screen }[e.key];
  if (e.key === ' ' && !e.target.matches('button, a, summary, input, select')) amount = e.shiftKey ? -screen : screen;
  if (!amount) return;
  e.preventDefault();
  scrollByKey(amount);
});

window.reader = {
  chapterOf: (page) => chapterOf(page),
  closeDrawer: () => closeDrawer(),
  refreshMarks: () => { if (doc) renderBookmarks(); },
  goTo: (n) => goTo(Math.min(n, doc?.numPages || 1)),
  // Follow another device without echoing the move back as a new one.
  sync(pos, page) {
    if (!doc) return;
    glide = Date.now() + 400;
    current = Math.min(page, doc.numPages);
    scrollToPos(pos);
    setCurrent(current);
    markSeen();
  },
  page: () => current,
  zoom: (value) => setZoom(value),
  focus: (on) => { if (doc) setFocus(on); },
  book: () => book,
  query: () => query,
  step,
  search(text) {
    setFocus(false);
    $('#reader').classList.add('side-open');
    $('[data-tab="searchPane"]').click();
    $('#findInput').value = text;
    find(text);
  },
  // Toggles the bookmark, or saves it with a note.
  bookmark(page, label) {
    const list = book.get().bookmarks;
    const rest = list.filter((b) => b.page !== page);
    const next = label === undefined && rest.length !== list.length ? rest : [...rest, { page, label: label || '' }].sort((a, b) => a.page - b.page);
    book.update({ bookmarks: next });
    renderBookmarks();
    setCurrent(current);
  }
};
