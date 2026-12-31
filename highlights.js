// Text selection that sits on the letters, and highlights kept in the book's record (synced like bookmarks).
import { KINDS, NAMES_KEY, kindNames } from './hl-files.js';
const $ = (s) => document.querySelector(s);
const pages = $('#pages');
const COLORS = KINDS.map(([color]) => ['', color]); // [name, colour]: a colour is a type of highlight
const list = () => window.reader.book()?.get().highlights || [];
const openId = () => window.reader.book()?.id;

const NAMES = {};
const named = () => { Object.assign(NAMES, kindNames()); for (const c of COLORS) c[0] = NAMES[c[1]]; };
named();
// Names of the types, shared by every device through settings.json.
function rename(values) {
  localStorage.setItem(NAMES_KEY, JSON.stringify(values));
  named();
  paint();
  dispatchEvent(new Event('highlights-changed'));
}
addEventListener('settings-synced', (e) => { if (e.detail.includes(NAMES_KEY)) { named(); paint(); dispatchEvent(new Event('highlights-changed')); } });
let picked = null, wanted = null; // the selected highlight, and one to scroll to once it is drawn

// One way to change a book's highlights, open or not, in Trash or not. marks.js stores and syncs it.
function change(bookId, edit) {
  window.marks.set(bookId, edit(window.marks.of(bookId)));
  paint();
  dispatchEvent(new Event('highlights-changed'));
}
addEventListener('marks-synced', () => queueMicrotask(() => { paint(); dispatchEvent(new Event('highlights-changed')); }));
// Removes any number of highlights, from any books, with one Undo.
function remove(rows) {
  const books = new Map();
  for (const { bookId, h } of rows) books.set(bookId, [...(books.get(bookId) || []), h]);
  for (const [bookId, gone] of books) change(bookId, (all) => all.filter((h) => !gone.some((g) => g.id === h.id)));
  window.shelf.toast(rows.length === 1 ? 'Highlight deleted' : `${rows.length} highlights deleted`, ['Undo', () => {
    for (const [bookId, gone] of books) change(bookId, (all) => [...all.filter((h) => !gone.some((g) => g.id === h.id)), ...gone]);
  }]);
}
const patch = (bookId, ids, values) => change(bookId, (all) => all.map((h) => (ids.includes(h.id) ? { ...h, ...values } : h)));
async function show(bookId, h) {
  wanted = h.rects.length ? h.id : null; // a typed snippet has no place on the page
  await window.lib.open(bookId, h.page);
  paint();
}
// The one right-click menu of a highlight, wherever it is shown.
const menu = (bookId, h, { open, edit, copy, extra = [] }) => [
  `${NAMES[h.color]} · Page ${h.page}`,
  { colors: COLORS.map(([label, color]) => [label, color, h.color === color, () => patch(bookId, [h.id], { color })]) },
  open && ['Open in book', open, { icon: 'open' }],
  edit && [h.note ? 'Edit note' : 'Add note', edit, { icon: 'edit' }],
  [h.img ? 'Copy snippet' : 'Copy highlighted text', copy || (() => copyOf(h, bookId)), { icon: 'copy' }],
  ['Add to Cards', () => window.cards.fromHighlight(bookId, h), { icon: 'plus' }],
  ...extra,
  '-',
  ['Delete highlight', () => remove([{ bookId, h }]), { danger: true, icon: 'trash' }]
].filter(Boolean);
function popup(e, items) {
  e.preventDefault();
  e.stopPropagation();
  window.ux.openMenu(e.clientX, e.clientY, items, e.target.closest('dialog') || document.body);
}
window.highlights = { COLORS, NAMES, rename, change, remove, patch, show, menu, popup, snapshot, copyImage: (h, bookId) => copyOf(h, bookId) };

// ---------- selection ----------
// pdf.js guesses each font's ascent and can put the selectable text below the letters.
// Place every line from the PDF's own baseline, measured against how this browser draws the font.
const ratios = new Map();
function ratio(layer, family) {
  if (!ratios.has(family)) {
    const probe = document.createElement('span'), mark = document.createElement('i');
    probe.style.cssText = `position:absolute;visibility:hidden;font:100px/1 ${family};transform:none`;
    mark.style.cssText = 'display:inline-block;width:0;height:0';
    probe.append('x', mark);
    layer.append(probe);
    if (mark.offsetTop) ratios.set(family, mark.offsetTop / 100);
    probe.remove();
  }
  return ratios.get(family);
}
window.alignText = (layer, spans, items, viewport) => {
  if (viewport.rotation % 360) return;
  const texts = items.filter((i) => i.str !== undefined);
  if (texts.length !== spans.length) return;
  spans.forEach((span, n) => {
    const [a, b, c, d, x, y] = texts[n].transform;
    if (b || c || a <= 0 || !span.isConnected) return; // turned text keeps the pdf.js position
    const base = ratio(layer, span.style.fontFamily || 'sans-serif');
    if (!base) return;
    const top = viewport.convertToViewportPoint(x, y)[1] - d * viewport.scale * base;
    span.style.top = `${(top / viewport.height) * 100}%`;
  });
  // Safari can draw this invisible text wider or narrower than pdf.js measured it: stretch each line to the PDF's width.
  const whole = layer.getBoundingClientRect().width;
  spans.map((span, n) => {
    const { str, width, transform: [a, b, c] } = texts[n];
    const scale = parseFloat(span.style.getPropertyValue('--scale-x'));
    if (b || c || a <= 0 || str.length < 2 || !scale || !whole || !span.isConnected) return null;
    const drawn = span.getBoundingClientRect().width / whole, wanted = (width * viewport.scale) / viewport.width;
    return drawn && Math.abs(wanted / drawn - 1) > 0.005 ? [span, (scale * wanted) / drawn] : null;
  }).forEach((fix) => fix?.[0].style.setProperty('--scale-x', fix[1]));
};
// An invisible end block stops a drag through a gap from jumping to the whole page (as in the pdf.js viewer).
const ends = new Map();
const reset = () => { for (const [layer, end] of ends) { end.remove(); layer.classList.remove('selecting'); } ends.clear(); };
pages.addEventListener('pointerdown', (e) => {
  const layer = e.target.closest('.textLayer');
  if (!layer || e.button !== 0 || e.pointerType !== 'mouse') return;
  const end = document.createElement('div');
  end.className = 'endOfContent';
  layer.append(end);
  layer.classList.add('selecting');
  ends.set(layer, end);
});
addEventListener('pointerup', reset);
addEventListener('blur', reset);

// ---------- rectangle snippets: drag over any part of a page (diagrams, tables, scans) ----------
const hint = Object.assign(document.createElement('div'), { id: 'hlArea', hidden: true });
const cancel = Object.assign(document.createElement('button'), { type: 'button', textContent: '×', ariaLabel: 'Cancel rectangle highlight', onclick: () => areaMode(false) });
hint.append('Drag a rectangle over the page', cancel);
const areaBtn = Object.assign(document.createElement('button'), { type: 'button', id: 'areaBtn', className: 'rbtn', title: 'Highlight a rectangle (R, or Alt+drag)', ariaLabel: 'Highlight a rectangle', ariaPressed: 'false',
  innerHTML: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M9 9h6v6H9z"/></svg>', onclick: () => areaMode() });
$('#bookmark').before(areaBtn);
$('#reader').append(hint);
let areaOn = false, drag = null, dragged = 0;
function areaMode(on = !areaOn) {
  areaOn = on;
  hint.hidden = !on;
  areaBtn.ariaPressed = String(on);
  pages.classList.toggle('area-mode', on);
  if (!on) { drag?.box.remove(); drag = null; return; }
  getSelection().removeAllRanges();
  window.reader.closeDrawer();
}
const spot = (e, page) => {
  const r = page.getBoundingClientRect(), clamp = (v) => Math.min(Math.max(v, 0), 1);
  return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)];
};
const rectOf = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])].map((v) => Math.round(v * 1e5) / 1e5);
pages.addEventListener('pointerdown', (e) => {
  const page = e.target.closest('.page');
  if (!page || e.button !== 0 || !e.isPrimary || !(areaOn || e.altKey)) return;
  e.preventDefault();
  e.stopPropagation();
  const box = Object.assign(document.createElement('div'), { className: 'hl-draw' });
  page.append(box);
  drag = { page, box, from: spot(e, page), x: e.clientX, y: e.clientY, id: e.pointerId };
  pages.setPointerCapture(e.pointerId);
}, true);
pages.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const [l, t, w, ht] = rectOf(drag.from, spot(e, drag.page));
  drag.box.style.cssText = `left:${l * 100}%;top:${t * 100}%;width:${w * 100}%;height:${ht * 100}%`;
});
const drop = (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const { page, box, from, x, y } = drag;
  drag = null;
  box.remove();
  if (e.type === 'pointercancel') return;
  e.stopPropagation();
  dragged = Date.now();
  if (Math.abs(e.clientX - x) < 8 || Math.abs(e.clientY - y) < 8) { const hit = under(e); if (hit) { areaMode(false); choose(hit); } return; }
  snip(page, rectOf(from, spot(e, page)));
};
pages.addEventListener('pointerup', drop, true);
pages.addEventListener('pointercancel', drop, true);
// The click that ends a drag, and the swipe, pinch and long-press gestures, stay out of the way.
pages.addEventListener('click', (e) => { if (areaOn || Date.now() - dragged < 400) e.stopPropagation(); }, true);
for (const type of ['touchstart', 'touchmove', 'touchend']) addEventListener(type, (e) => { if (areaOn && e.target.closest?.('#pages .page')) e.stopPropagation(); }, { capture: true, passive: true });
// The words inside the rectangle, so a snippet can be searched and copied.
function wordsIn(page, [l, t, w, ht]) {
  const r = page.getBoundingClientRect(), out = [], range = document.createRange();
  for (const span of page.querySelectorAll('.textLayer span')) {
    const node = span.firstChild;
    if (node?.nodeType !== 3) continue;
    for (const m of node.data.matchAll(/\S+/g)) {
      range.setStart(node, m.index);
      range.setEnd(node, m.index + m[0].length);
      const b = range.getBoundingClientRect(), x = (b.left + b.width / 2 - r.left) / r.width, y = (b.top + b.height / 2 - r.top) / r.height;
      if (x >= l && x <= l + w && y >= t && y <= t + ht) out.push(m[0]);
    }
  }
  return out.join(' ').slice(0, 10000);
}
// The page colours are a CSS filter on the canvas, which a copy of its pixels does not carry. Applied by hand,
// because Safari has no canvas filter.
function asSeen(ink, width, height, filter) {
  const steps = [...filter.matchAll(/([a-z-]+)\(([\d.]+)(%?)/g)].map(([, name, value, percent]) => {
    const v = percent ? value / 100 : Number(value);
    if (name === 'invert') return [1 - 2 * v, 0, 0, 0, 1 - 2 * v, 0, 0, 0, 1 - 2 * v, 255 * v];
    if (name === 'brightness') return [v, 0, 0, 0, v, 0, 0, 0, v, 0];
    if (name === 'sepia') {
      const k = 1 - Math.min(v, 1);
      return [0.393 + 0.607 * k, 0.769 - 0.769 * k, 0.189 - 0.189 * k, 0.349 - 0.349 * k, 0.686 + 0.314 * k, 0.168 - 0.168 * k, 0.272 - 0.272 * k, 0.534 - 0.534 * k, 0.131 + 0.869 * k, 0];
    }
    if (name !== 'hue-rotate') return null;
    const c = Math.cos((v * Math.PI) / 180), n = Math.sin((v * Math.PI) / 180);
    return [0.213 + 0.787 * c - 0.213 * n, 0.715 - 0.715 * c - 0.715 * n, 0.072 - 0.072 * c + 0.928 * n,
      0.213 - 0.213 * c + 0.143 * n, 0.715 + 0.285 * c + 0.14 * n, 0.072 - 0.072 * c - 0.283 * n,
      0.213 - 0.213 * c - 0.787 * n, 0.715 - 0.715 * c + 0.715 * n, 0.072 + 0.928 * c + 0.072 * n, 0];
  }).filter(Boolean);
  if (!steps.length) return;
  const image = ink.getImageData(0, 0, width, height), d = image.data;
  const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
  for (let i = 0; i < d.length; i += 4) {
    for (const [a, b, c, e, f, g, h, j, k, add] of steps) {
      const r = d[i], gr = d[i + 1], bl = d[i + 2];
      d[i] = clamp(a * r + b * gr + c * bl + add);
      d[i + 1] = clamp(e * r + f * gr + g * bl + add);
      d[i + 2] = clamp(h * r + j * gr + k * bl + add);
    }
  }
  ink.putImageData(image, 0, 0);
}
// A small JPEG of the rectangle as it looks on screen, kept with the highlight so it shows everywhere without opening the book.
function picture(page, [l, t, w, ht], maxW = 560, maxH = 700, quality = 0.6) {
  const from = page.querySelector('canvas');
  if (!from?.width) return '';
  const sw = w * from.width, sh = ht * from.height, k = Math.min(1, maxW / sw, maxH / sh);
  const to = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(sw * k)), height: Math.max(1, Math.round(sh * k)) });
  const ink = to.getContext('2d');
  ink.fillStyle = '#fff';
  ink.fillRect(0, 0, to.width, to.height);
  ink.drawImage(from, l * from.width, t * from.height, sw, sh, 0, 0, to.width, to.height);
  asSeen(ink, to.width, to.height, getComputedStyle(from).filter);
  const small = to.toDataURL('image/webp', quality); // Safari cannot write WebP and gets JPEG
  return small.startsWith('data:image/webp') ? small : to.toDataURL('image/jpeg', quality);
}
function snip(page, rect) {
  const image = picture(page, rect);
  if (!image) return window.shelf.toast('This page is still loading. Try again.');
  const at = Date.now();
  const h = { id: `${at.toString(36)}${Math.random().toString(36).slice(2, 6)}`, kind: 'area', color: COLORS[0][1], at, note: '', page: Number(page.dataset.page), rects: [rect], text: wordsIn(page, rect), image, chapter: window.reader.chapterOf(Number(page.dataset.page)) || '' };
  areaMode(false);
  change(openId(), (all) => [...all, h]);
  choose(h);
}
// A whole page as it looks, sharp enough to read on a card.
function snapshot(number) {
  const page = pages.querySelector(`.page[data-page="${number}"]`);
  return page ? picture(page, [0, 0, 1, 1], 1400, 1900, 0.75) : '';
}
async function copyOf(h, bookId = openId()) {
  const url = h.img ? await window.marks.image(bookId, h) : '';
  if (!url) return navigator.clipboard.writeText(h.text);
  try {
    const bitmap = await createImageBitmap(await (await fetch(url)).blob());
    const c = Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height });
    c.getContext('2d').drawImage(bitmap, 0, 0);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Promise((done) => c.toBlob(done, 'image/png')) })]);
  } catch { await navigator.clipboard.writeText(h.text); }
}
addEventListener('keydown', (e) => {
  if ($('#reader').hidden || e.ctrlKey || e.metaKey || e.altKey || e.target.matches?.('input, textarea')) return;
  if (e.key.toLowerCase() === 'r') areaMode(); else if (e.key === 'Escape' && areaOn) areaMode(false); else return;
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);
addEventListener('reader-closed', () => areaMode(false));

// ---------- highlights ----------
// Selected rectangles as fractions of their page, one per line, so they hold at any zoom.
function selected() {
  const sel = getSelection();
  if (!sel.rangeCount || sel.isCollapsed) return [];
  const range = sel.getRangeAt(0), out = [];
  for (const page of pages.querySelectorAll('.page')) {
    const layer = page.querySelector('.textLayer');
    if (!layer || !range.intersectsNode(layer)) continue;
    const box = page.getBoundingClientRect(), lines = [], words = [];
    for (const span of layer.querySelectorAll('span')) {
      const node = span.firstChild;
      if (node?.nodeType !== 3 || !range.intersectsNode(node)) continue;
      const part = document.createRange();
      part.selectNodeContents(node);
      if (node === range.startContainer) part.setStart(node, range.startOffset);
      if (node === range.endContainer) part.setEnd(node, range.endOffset);
      if (part.collapsed) continue;
      // A drag that stops inside a word takes the whole word.
      const inWord = (i) => i > 0 && i < node.length && /[\p{L}\p{N}'’]{2}/u.test(node.data.slice(i - 1, i + 1));
      let from = part.startOffset, to = part.endOffset;
      while (inWord(from)) from--;
      while (inWord(to)) to++;
      part.setStart(node, from);
      part.setEnd(node, to);
      words.push(part.toString());
      for (const r of part.getClientRects()) {
        if (r.width < 1) continue;
        const middle = r.top + r.height / 2;
        const line = lines.find((l) => middle > l.top && middle < l.bottom && r.left - l.right < r.height * 2 && l.left - r.right < r.height * 2);
        if (!line) lines.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
        else Object.assign(line, { left: Math.min(line.left, r.left), right: Math.max(line.right, r.right), top: Math.min(line.top, r.top), bottom: Math.max(line.bottom, r.bottom) });
      }
    }
    const f = (v) => Math.round(v * 1e5) / 1e5;
    if (lines.length) out.push({ page: Number(page.dataset.page), text: words.join(' ').replace(/\s+/g, ' ').slice(0, 10000),
      rects: lines.map((l) => [f((l.left - box.left) / box.width), f((l.top - box.top) / box.height), f((l.right - l.left) / box.width), f((l.bottom - l.top) / box.height)]) });
  }
  return out;
}
function add(found, color) {
  const at = Date.now();
  const same = (a, b) => a.page === b.page && JSON.stringify(a.rects) === JSON.stringify(b.rects);
  change(openId(), (all) => [...all.map((h) => (found.some((n) => same(n, h)) ? { ...h, color } : h)),
    ...found.filter((n) => !all.some((h) => same(n, h))).map((h, i) => ({ id: `${at.toString(36)}${i}${Math.random().toString(36).slice(2, 6)}`, color, at, note: '', chapter: window.reader.chapterOf(h.page) || '', ...h }))]);
  getSelection().removeAllRanges();
}
function under(e) {
  const page = e.target.closest('#pages .page');
  if (!page) return null;
  const box = page.getBoundingClientRect(), x = (e.clientX - box.left) / box.width, y = (e.clientY - box.top) / box.height;
  return list().filter((h) => h.page === Number(page.dataset.page)).reverse()
    .find((h) => h.rects.some(([l, t, w, ht]) => x >= l && x <= l + w && y >= t && y <= t + ht)) || null;
}
function paint() {
  if (!window.reader.book()) return;
  renderList();
  const all = list();
  for (const page of pages.querySelectorAll('.page')) {
    page.querySelector('.hl-layer')?.remove();
    const layer = page.querySelector('.textLayer'), mine = all.filter((h) => h.page === Number(page.dataset.page));
    if (!layer || !mine.length) continue;
    const marks = document.createElement('div');
    marks.className = 'hl-layer';
    for (const h of mine) for (const [l, t, w, ht] of h.rects) {
      const i = document.createElement('i');
      i.className = `${h.color}${h.kind === 'area' ? ' area' : ''}${h.id === picked ? ' on' : ''}${h.note ? ' noted' : ''}`;
      i.dataset.id = h.id;
      i.style.cssText = `left:${l * 100}%;top:${t * 100}%;width:${w * 100}%;height:${ht * 100}%`;
      marks.append(i);
    }
    page.insertBefore(marks, layer);
    const target = wanted && marks.querySelector(`[data-id="${CSS.escape(wanted)}"]`);
    if (target) {
      wanted = null;
      // After the reader has finished its own jump to the page.
      setTimeout(() => {
        if (!target.isConnected) return;
        pages.scrollTop += target.getBoundingClientRect().top - pages.getBoundingClientRect().top - pages.clientHeight / 3;
        for (const i of target.parentNode.querySelectorAll(`[data-id="${target.dataset.id}"]`)) i.classList.add('flash');
      }, 250);
    }
  }
}
// ---------- this book's highlights: the sidebar list, and a stepper to walk through them on the page ----------
const ordered = () => [...list()].sort((a, b) => a.page - b.page || (a.rects[0]?.[1] || 0) - (b.rects[0]?.[1] || 0));
const stepper = Object.assign(document.createElement('div'), { id: 'hlStep', hidden: true, role: 'group', ariaLabel: 'Move between highlights' });
$('#reader').append(stepper);
let at = null, drawn = ''; // the highlight last jumped to; what the list was drawn from
function jump(h) {
  at = h.id;
  wanted = h.rects.length ? h.id : null;
  window.reader.goTo(h.page);
  window.reader.closeDrawer();
  paint();
}
function step(by) {
  const all = ordered();
  if (!all.length) return;
  const i = all.findIndex((h) => h.id === at);
  const from = i >= 0 ? i + by : by > 0 ? all.findIndex((h) => h.page >= window.reader.page()) : all.findLastIndex((h) => h.page <= window.reader.page());
  jump(all[(from + all.length) % all.length]);
}
function renderList() {
  const box = $('#hlList'), all = ordered(), i = all.findIndex((h) => h.id === at);
  const button = (textContent, onclick, props = {}) => Object.assign(document.createElement('button'), { type: 'button', textContent, onclick, ...props });
  if (i < 0) at = null;
  stepper.hidden = !at;
  if (at) stepper.replaceChildren(button('‹', () => step(-1), { ariaLabel: 'Previous highlight', title: 'Previous highlight (,)' }),
    Object.assign(document.createElement('span'), { textContent: `Highlight ${i + 1} of ${all.length}` }),
    button('›', () => step(1), { ariaLabel: 'Next highlight', title: 'Next highlight (.)' }), button('×', () => { at = null; drawn = ''; renderList(); }, { ariaLabel: 'Close' }));
  // Highlights made before chapters were kept get theirs once the contents are known.
  const missing = (h) => h.chapter === undefined && h.rects.length && window.reader.chapterOf(h.page);
  if (all.some(missing)) queueMicrotask(() => { if (window.reader.book() && list().some(missing)) change(openId(), (rows) => rows.map((h) => (missing(h) ? { ...h, chapter: window.reader.chapterOf(h.page) } : h))); });
  const state = JSON.stringify([openId(), at, all, NAMES, all.length > 150 && Math.floor(all.findIndex((h) => h.page >= window.reader.page()) / 50)]);
  if (state === drawn || box.contains(document.activeElement) && document.activeElement.matches('input')) return; // never redraw under your typing
  drawn = state;
  const here = Math.max(0, i >= 0 ? i : all.findIndex((h) => h.page >= window.reader.page()));
  const start = Math.max(0, Math.min(here - 50, all.length - 150)), near = all.slice(start, start + 150);
  const make_ = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(Boolean)); return n; };
  box.replaceChildren(make_('li', { className: 'hl-snip' }, button('+ Highlight a rectangle', () => areaMode(true), { title: 'R, or Alt+drag on the page' })), ...near.flatMap((h, n) => {
    const chapter = h.chapter || '', head = chapter && chapter !== (near[n - 1]?.chapter || '') ? make_('li', { className: 'hl-group', textContent: chapter }) : null;
    const bookId = openId(), note = make_('input', { value: h.note || '', placeholder: 'Add a note…', maxLength: 1000, ariaLabel: `Note for highlight on page ${h.page}` });
    note.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') note.blur(); };
    note.onchange = () => patch(bookId, [h.id], { note: note.value.trim() });
    const li = make_('li', { className: `${h.color}${h.id === at ? ' here' : ''}` },
      make_('button', { type: 'button', className: 'bm-go', onclick: () => jump(h) }, make_('span', { className: 'bm-text' },
        h.img ? window.marks.shot(bookId, h) : make_('q', { textContent: h.text }), make_('small', { textContent: [NAMES[h.color], `Page ${h.page}`].filter(Boolean).join(' · ') }))),
      button('×', () => remove([{ bookId, h }]), { className: 'bm-del', title: 'Delete highlight', ariaLabel: `Delete highlight on page ${h.page}` }), note);
    li.dataset.page = h.page;
    // Click jumps (the button above), double-click writes the note, right-click shows every action.
    const write = () => { $('#reader').classList.add('side-open'); [...box.querySelectorAll('li[data-id]')].find((n) => n.dataset.id === h.id)?.querySelector('input').focus(); };
    li.dataset.id = h.id;
    li.ondblclick = (e) => { if (e.target.closest('input, .bm-del')) return; getSelection().removeAllRanges(); write(); };
    li.oncontextmenu = (e) => { if (!e.target.closest('input')) popup(e, menu(bookId, h, { open: () => jump(h), edit: write })); };
    return head ? [head, li] : [li];
  }), ...(all.length > near.length ? [make_('li', { className: 'bm-empty', textContent: `Showing ${near.length} of ${all.length}, around this page. Search them all on the Highlights page.` })] : []), ...(all.length ? [] : [make_('li', { className: 'bm-empty', textContent: 'Select text, or highlight a rectangle. Your highlights show up here.' })]));
}
pages.addEventListener('pagechange', () => renderList());
document.querySelector('[data-tab="hlList"]').addEventListener('click', () => renderList());
addEventListener('reader-closed', () => { at = null; drawn = ''; stepper.hidden = true; });
addEventListener('keydown', (e) => {
  if ($('#reader').hidden || e.ctrlKey || e.metaKey || e.altKey || e.target.matches?.('input, textarea') || !['.', ','].includes(e.key)) return;
  e.preventDefault();
  step(e.key === '.' ? 1 : -1);
});

// Entries for the reader's right-click menu (ux.js).
window.highlightMenu = (e, copy) => {
  const found = selected(), hit = under(e);
  return [
    found.length && 'Highlight',
    found.length && { colors: COLORS.map(([label, color]) => [label, color, false, () => add(found, color)]) },
    hit && ['Delete highlight', () => remove([{ bookId: openId(), h: hit }]), { danger: true, icon: 'trash' }],
    hit && !found.length && [hit.img ? 'Copy snippet' : 'Copy highlighted text', () => (hit.img ? copyOf(hit) : copy(hit.text))],
    ['Highlight a rectangle', () => areaMode(true)],
    '-'
  ];
};
// ---------- the small bar: over a tapped or clicked highlight, or under a touch selection ----------
let pop = null, holding = false, touch = false, wait = 0;
const make = (tag, props) => Object.assign(document.createElement(tag), props);
const ICONS = {
  note: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6'
};
const icon = (name, label, onclick) => make('button', { type: 'button', className: `hl-icon ${name}`, title: label, ariaLabel: label, onclick,
  innerHTML: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name]}"/></svg>` });
const dots = (current, pick) => COLORS.map(([label, color]) => make('button', { type: 'button', className: `hl-dot ${color}${color === current ? ' on' : ''}`, title: label, ariaLabel: label, onclick: () => pick(color) }));
function close() {
  if (!pop) return;
  pop.querySelector('input')?.blur(); // saves a note still being typed
  pop.remove();
  pop = null;
  if (picked) { picked = null; paint(); }
}
// Above the text (below it for a touch selection, where the system's own menu sits above), never over it.
function place(node, box, below) {
  pop = node;
  // A press on the bar must not drop the text selection.
  node.addEventListener('pointerdown', (e) => { holding = true; if (!e.target.closest('input')) e.preventDefault(); });
  $('#reader').append(node);
  const w = node.offsetWidth, tall = node.offsetHeight, under_ = box.bottom + 10, over = box.top - tall - 10;
  const top = below ? (under_ + tall < innerHeight - 8 ? under_ : over) : (over > 8 ? over : under_);
  node.style.left = `${Math.max(8, Math.min((box.left + box.right - w) / 2, innerWidth - w - 8))}px`;
  node.style.top = `${Math.max(8, Math.min(top, innerHeight - tall - 8))}px`;
}
function boxOf(h) {
  const page = pages.querySelector(`.page[data-page="${h.page}"]`).getBoundingClientRect();
  const xs = h.rects.map((r) => r[0]), right = h.rects.map((r) => r[0] + r[2]);
  return { left: page.left + Math.min(...xs) * page.width, right: page.left + Math.max(...right) * page.width,
    top: page.top + Math.min(...h.rects.map((r) => r[1])) * page.height, bottom: page.top + Math.max(...h.rects.map((r) => r[1] + r[3])) * page.height };
}
function choose(h, writing = false) {
  close();
  const bookId = openId();
  picked = h.id;
  paint();
  const node = make('div', { className: 'hl-pop' });
  const note = make('input', { value: h.note || '', placeholder: 'Add a note…', ariaLabel: 'Note', maxLength: 1000, hidden: !h.note, enterKeyHint: 'done' });
  note.onchange = () => patch(bookId, [h.id], { note: note.value.trim() });
  note.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') close(); };
  const bar = make('div', {});
  bar.append(...dots(h.color, (color) => { patch(bookId, [h.id], { color }); close(); }), make('span', {}),
    icon('note', 'Note', () => { note.hidden = !note.hidden; if (!note.hidden) note.focus(); }),
    icon('copy', 'Copy', () => { copyOf(h); close(); }),
    icon('trash', 'Delete (Del)', () => { close(); remove([{ bookId, h }]); }));
  node.append(bar, note);
  node.remember = () => remove([{ bookId, h }]);
  if (writing) note.hidden = false;
  place(node, boxOf(h), false);
  if (writing) note.focus();
}
// Touch has no right-click: the colours appear under whatever you selected.
function offer() {
  const found = selected();
  if (!found.length) return;
  close();
  const box = getSelection().getRangeAt(0).getBoundingClientRect(), text = String(getSelection());
  const node = make('div', { className: 'hl-pop selecting-text' }), bar = make('div', {});
  bar.append(...dots('', (color) => { close(); add(found, color); }), make('span', {}),
    icon('copy', 'Copy', () => { navigator.clipboard.writeText(text); getSelection().removeAllRanges(); close(); }));
  node.append(bar);
  place(node, box, true);
}
document.addEventListener('selectionchange', () => {
  if (!touch || $('#reader').hidden || pop?.contains(document.activeElement)) return;
  clearTimeout(wait);
  // Waits until the selection handles rest.
  wait = setTimeout(() => {
    if (holding) return;
    if (!getSelection().isCollapsed) offer(); else if (pop?.classList.contains('selecting-text')) close();
  }, 350);
});
pages.addEventListener('click', (e) => {
  const hit = getSelection().isCollapsed && under(e);
  if (hit) choose(hit);
});
pages.addEventListener('dblclick', (e) => {
  const hit = !areaOn && under(e);
  if (!hit) return;
  getSelection().removeAllRanges();
  choose(hit, true);
});
// Right-click (or hold) on a highlight. With text selected, the reader's own menu offers to highlight it.
pages.addEventListener('contextmenu', (e) => {
  const hit = under(e);
  if (!hit || window.highlights.selects(e) || selected().length) return;
  close();
  popup(e, menu(openId(), hit, { edit: () => choose(hit, true), extra: [['Highlight a rectangle', () => areaMode(true)]] }));
});
addEventListener('pointerdown', (e) => {
  touch = e.pointerType !== 'mouse';
  holding = false;
  if (pop && !pop.contains(e.target)) close();
}, true);
addEventListener('pointerup', () => setTimeout(() => { holding = false; }, 400));
for (const type of ['wheel', 'touchmove']) pages.addEventListener(type, () => { if (!pop?.classList.contains('selecting-text')) close(); }, { passive: true });
pages.addEventListener('scroll', () => { if (pop?.classList.contains('selecting-text')) close(); }, { passive: true });
addEventListener('keydown', (e) => {
  if (!pop?.remember || e.target.matches?.('input') || !['Escape', 'Delete', 'Backspace'].includes(e.key)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const erase = pop.remember;
  close();
  if (e.key !== 'Escape') erase();
}, true);
// For the other screens: is this tap on a highlight, or a long press that should select text?
window.highlights.at = under;
window.highlights.selects = (e) => touch && Boolean(e.target.closest?.('#pages .textLayer'));
addEventListener('reader-closed', () => { clearTimeout(wait); pop?.remove(); pop = picked = null; });
document.addEventListener('paint-hits', paint);
addEventListener('meta-synced', () => queueMicrotask(paint)); // highlights made on another device
