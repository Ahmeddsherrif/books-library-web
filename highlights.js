// Text selection that sits on the letters, and highlights kept in the book's record (synced like bookmarks).
const $ = (s) => document.querySelector(s);
const pages = $('#pages');
const COLORS = [['Yellow', 'hl-yellow'], ['Green', 'hl-green'], ['Blue', 'hl-blue'], ['Pink', 'hl-pink']];
const list = () => window.reader.book()?.get().highlights || [];
const openId = () => window.reader.book()?.id;

const NAMES = Object.fromEntries(COLORS.map(([label, color]) => [color, label]));
let picked = null, wanted = null; // the selected highlight, and one to scroll to once it is drawn

// One way to change a book's highlights, open or not, in Trash or not. Sync picks it up from here.
const fileOf = (id) => [...window.lib.state.files, ...(window.lib.state.trash || [])].find((f) => f.id === id);
function change(bookId, edit) {
  const file = fileOf(bookId);
  if (!file) return;
  const highlights = edit(window.lib.book(file).highlights || []);
  if (window.lib.state.files.includes(file)) window.lib.update(bookId, { highlights });
  else {
    window.lib.state.meta.books[bookId] = { ...window.lib.book(file), highlights, updatedAt: Date.now() };
    window.api.saveMeta(window.lib.state.meta);
  }
  paint();
  dispatchEvent(new Event('highlights-changed'));
}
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
window.highlights = { COLORS, NAMES, change, remove, patch, show };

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
    ...found.filter((n) => !all.some((h) => same(n, h))).map((h, i) => ({ id: `${at.toString(36)}${i}${Math.random().toString(36).slice(2, 6)}`, color, at, note: '', ...h }))]);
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
      i.className = `${h.color}${h.id === picked ? ' on' : ''}${h.note ? ' noted' : ''}`;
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
  const state = JSON.stringify([openId(), at, all]);
  if (state === drawn || box.contains(document.activeElement) && document.activeElement.matches('input')) return; // never redraw under your typing
  drawn = state;
  const make_ = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(Boolean)); return n; };
  box.replaceChildren(...all.map((h) => {
    const bookId = openId(), note = make_('input', { value: h.note || '', placeholder: 'Add a note…', maxLength: 1000, ariaLabel: `Note for highlight on page ${h.page}` });
    note.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') note.blur(); };
    note.onchange = () => patch(bookId, [h.id], { note: note.value.trim() });
    const li = make_('li', { className: `${h.color}${h.id === at ? ' here' : ''}` },
      make_('button', { type: 'button', className: 'bm-go', onclick: () => jump(h) }, make_('span', { className: 'bm-text' },
        make_('q', { textContent: h.text }), make_('small', { textContent: [`Page ${h.page}`, window.reader.chapterOf(h.page)].filter(Boolean).join(' · ') }))),
      button('×', () => remove([{ bookId, h }]), { className: 'bm-del', title: 'Delete highlight', ariaLabel: `Delete highlight on page ${h.page}` }), note);
    li.dataset.page = h.page;
    return li;
  }), ...(all.length ? [] : [make_('li', { className: 'bm-empty', textContent: 'Select text in the book to highlight it. Your highlights show up here.' })]));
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
    hit && !found.length && ['Copy highlighted text', () => copy(hit.text)],
    (found.length || hit) && '-'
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
function choose(h) {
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
    icon('copy', 'Copy', () => { navigator.clipboard.writeText(h.text); close(); }),
    icon('trash', 'Delete (Del)', () => { close(); remove([{ bookId, h }]); }));
  node.append(bar, note);
  node.remember = () => remove([{ bookId, h }]);
  place(node, boxOf(h), false);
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
