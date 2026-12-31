// Context menus, drag and drop, multi-select, highlight-all and shortcuts.
import { states, stateOf } from './states.js';
const lib = window.lib, rdr = window.reader;
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const make = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const inLibrary = () => !$('#library').hidden;
const copy = (text) => navigator.clipboard.writeText(text);
const STATUSES = () => states().map((s) => [s.id, s.name]);
const selected = new Set();

/* ---------- menu ---------- */
let menu = null;
const closeMenu = () => { menu?.remove(); menu = null; };
const ICON = {
  open: 'M8 5l11 7-11 7z', edit: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3', star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.9z',
  down: 'M12 4v11m-5-5l5 5 5-5M5 20h14', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6', state: 'M12 3a9 9 0 100 18 9 9 0 000-18zm-4 9l3 3 5-6',
  folder: 'M3 6h6l2 2h10v11H3z', tag: 'M3 12V4h8l10 10-8 8zM7.5 8.5h.01', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', reset: 'M4 12a8 8 0 102.4-5.7L4 8.5M4 4v4.500h4.500',
  plus: 'M12 5v14M5 12h14', find: 'M11 4a7 7 0 100 14 7 7 0 000-14zm9 16l-4-4', sort: 'M7 4v16m0 0l-3-3m3 3l3-3M17 20V4m0 0l-3 3m3-3l3 3',
  check: 'M4 4h16v16H4zM8 12l3 3 5-6', list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01', keys: 'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M8 14h8',
  mark: 'M6 3h12v18l-6-4-6 4z', prev: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', hash: 'M5 9h15M4 15h15M10 4L8 20M16 4l-2 16',
  width: 'M3 5v14M21 5v14M7 12h10M10 9l-3 3 3 3M14 9l3 3-3 3', height: 'M5 3h14M5 21h14M12 7v10M9 10l3-3 3 3M9 14l3 3 3-3', focus: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zm10-3a3 3 0 100 6 3 3 0 000-6z', back: 'M15 5l-7 7 7 7', close: 'M6 6l12 12M18 6L6 18'
};
// Picks an icon from the wording, so every menu gets them without listing one per entry.
const WORDS = [[/trash|delete|remove .*(tag|label|bookmark)|clear log/i, 'trash'], [/download|offline|save|export/i, 'down'], [/rename|edit/i, 'edit'], [/copy/i, 'copy'], [/favorite/i, 'star'],
  [/status|state/i, 'state'], [/category/i, 'folder'], [/label|tag/i, 'tag'], [/reset|refresh/i, 'reset'], [/^add|^new|bookmark/i, 'plus'], [/find|search/i, 'find'], [/sort|move (up|down)/i, 'sort'],
  [/select|clear selection/i, 'check'], [/shortcut/i, 'keys'], [/log|expand|collapse/i, 'list'], [/back/i, 'back'], [/open|go to|show|next|previous/i, 'open'], [/fit|page|focus|cut|paste/i, 'eye']];
const icon = (name) => make('span', { className: 'mi', innerHTML: name ? `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICON[name]}"/></svg>` : '' });
function header(b) {
  const art = make('span', { className: 'ctx-art', textContent: b.title.slice(0, 1).toUpperCase() });
  window.api.getCover(b.id).then((url) => { if (url) { art.style.backgroundImage = `url("${url}")`; art.textContent = ''; } });
  return make('div', { className: 'ctx-head' }, art, make('div', {}, make('strong', { textContent: b.title }), make('small', { textContent: [b.author, b.pages ? `${Math.round((b.page / b.pages) * 100)}% read` : 'Not started'].filter(Boolean).join(' · ') })));
}
function openMenu(x, y, items, host = document.body) {
  closeMenu();
  menu = make('div', { className: 'ctx', role: 'menu' });
  for (const item of items.filter(Boolean)) {
    if (item === '-') { menu.append(make('hr')); continue; }
    if (typeof item === 'string') { menu.append(make('div', { className: 'ctx-title', textContent: item })); continue; }
    if (item.head) { menu.append(header(item.head)); continue; }
    if (item.quick) {
      menu.append(make('div', { className: 'ctx-quick' }, ...item.quick.filter(Boolean).map(([label, name, action, danger, on]) => {
        const n = make('button', { role: 'menuitem', title: label, ariaLabel: label, className: danger ? 'danger' : on ? 'on' : '', onclick: (e) => { e.stopPropagation(); closeMenu(); Promise.resolve(action()).catch((err) => lib.status(err.message)); } }, icon(name));
        n.append(make('small', { textContent: label.split(' ')[0] }));
        return n;
      })));
      continue;
    }
    if (item.colors) {
      menu.append(make('div', { className: 'ctx-colors' }, ...item.colors.map(([label, value, on, action]) => make('button', { role: 'menuitemradio', ariaChecked: String(on), className: on ? 'on' : '',
        onclick: (e) => { e.stopPropagation(); closeMenu(); action(); } }, make('i', { className: `sw-${value}` }), make('span', { textContent: label })))));
      continue;
    }
    const [label, action, opts = {}] = item;
    const sub = Array.isArray(action);
    menu.append(make('button', { role: 'menuitem', disabled: Boolean(opts.off), className: opts.danger ? 'danger' : '',
      onclick: (e) => {
        e.stopPropagation();
        if (sub) return openMenu(x, y, [label, ...action, '-', ['‹ Back', () => openMenu(x, y, items, host)]], host);
        closeMenu();
        Promise.resolve(action()).catch((err) => lib.status(err.message));
      } }, opts.color ? make('span', { className: 'mi' }, Object.assign(make('i'), { style: `background:${opts.color}` })) : icon(opts.icon || WORDS.find(([re]) => re.test(label))?.[1]),
      make('span', { className: 'ml', textContent: label }), make('b', { textContent: opts.on ? '✓' : '' }), make('kbd', { textContent: sub ? '›' : opts.key || '', hidden: !sub && !opts.key })));
  }
  host.append(menu);
  menu.style.left = `${Math.max(6, Math.min(x, innerWidth - menu.offsetWidth - 6))}px`;
  menu.style.top = `${Math.max(6, Math.min(y, innerHeight - menu.offsetHeight - 6))}px`;
  menu.querySelector('button:not(:disabled)')?.focus();
}

/* ---------- small text prompt (Electron has no prompt()) ---------- */
function ask(title, value = '') {
  const input = make('input', { value, maxLength: 200 });
  const form = make('form', { method: 'dialog' }, make('h2', { textContent: title }), make('label', {}, input),
    make('menu', {}, make('button', { value: 'cancel', textContent: 'Cancel' }), make('button', { value: 'save', textContent: 'Save' })));
  const dialog = make('dialog', {}, form);
  document.body.append(dialog);
  return new Promise((resolve) => {
    input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); dialog.close('save'); } };
    dialog.onclose = () => { resolve(dialog.returnValue === 'save' ? input.value.trim() : ''); dialog.remove(); };
    dialog.showModal();
    input.select();
  });
}

/* ---------- book actions ---------- */
const books = () => lib.state.files.map((f) => ({ id: f.id, ...lib.book(f) }));
const bookOf = (id) => books().find((b) => b.id === id);
function change(ids, make_) {
  const all = new Map(books().map((b) => [b.id, b]));
  lib.updateMany(ids.map((id) => [id, make_(all.get(id))]));
  lib.render();
}
const addTag = (ids, tag) => tag && change(ids, (b) => ({ tags: [...new Set([...b.tags, tag])] }));
async function newCategory(ids = []) {
  const name = await ask('New category');
  if (!name) return;
  if (!lib.state.meta.categories.includes(name)) lib.setCategories([...lib.state.meta.categories, name]);
  change(ids, () => ({ category: name }));
}
async function rename(id) {
  const title = await ask(`Rename ${bookOf(id).kind === 'doc' ? 'document' : 'book'} and Drive file`, bookOf(id).title);
  if (title) change([id], () => ({ title }));
}
async function saveCopy(id) {
  lib.status('Preparing copy…');
  const data = await window.api.getPdf(id);
  const url = URL.createObjectURL(new Blob([data], { type: 'application/pdf' }));
  make('a', { href: url, download: `${bookOf(id).title}.pdf` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  lib.status('');
}
function bookMenu(id) {
  const ids = selected.has(id) ? [...selected] : [id];
  const b = bookOf(id), many = ids.length > 1;
  const picked = ids.map(bookOf);
  const tags = [...new Set([...(lib.state.meta.books._config?.labels || []).map((l) => l.name), ...books().flatMap((x) => x.tags)])];
  const all = (t) => picked.every((x) => x.tags.includes(t));
  const toggle = (t) => change(ids, (x) => ({ tags: all(t) ? x.tags.filter((n) => n !== t) : [...new Set([...x.tags, t])] }));
  return [many ? `${ids.length} books selected` : { head: b },
    { quick: [
      !many && ['Open', 'open', () => lib.open(id)],
      !many && ['Edit details', 'edit', () => lib.edit(id)],
      ['Offline copy', 'down', () => window.shelf.downloadMany(ids)],
      ['Trash', 'trash', () => window.files.trash(ids), true]] },
    'Organize',
    ['Status', STATUSES().map(([v, l]) => [l, () => change(ids, () => ({ status: v })), { on: !many && stateOf(b.status) === v, color: states().find((x) => x.id === v).color }])],
    ['Category', [...['', ...lib.state.meta.categories].map((c) => [c || 'Uncategorized', () => change(ids, () => ({ category: c })), { on: !many && b.category === c }]),
      '-', ['New category…', () => newCategory(ids)]]],
    ['Labels', [...tags.map((t) => [t, () => toggle(t), { on: all(t) }]), tags.length && '-', ['New label…', async () => addTag(ids, await ask('New label'))]]],
    'File',
    !many && ['Rename…', () => rename(id)],
    !many && ['Save a copy…', () => saveCopy(id)],
    [many ? 'Copy titles' : 'Copy title', () => copy(picked.map((x) => x.title).join('\n'))],
    !many && lib.state.offline.has(id) && ['Remove download', () => window.shelf.remove(id)],
    '-',
    [picked.every((x) => x.kind === 'doc') ? 'Move to Books' : 'Move to Documents', () => {
      change(ids, () => ({ kind: picked.every((x) => x.kind === 'doc') ? '' : 'doc' }));
      clearSelection();
    }, { icon: 'folder' }],
    ['Reset reading progress', async () => await window.sure(`Reset progress for ${ids.length} book(s)?`) && change(ids, () => ({ page: 1, pos: 0, trail: [], pages: 0, status: 'unread', lastOpened: 0 })), { danger: true }],
    ['Move to Trash', () => window.files.trash(ids), { danger: true, key: 'Del' }],
    many && ['Clear selection', clearSelection, { key: 'Esc' }]];
}
const sortItems = () => [...$('#sort').options].map((o) => [o.text, () => { $('#sort').value = o.value; lib.render(); }, { on: $('#sort').value === o.value }]);
const gridMenu = () => [
  ['Add PDFs…', () => lib.addBooks(), { key: 'Ctrl+U' }],
  ['Refresh', () => $('#refresh').click(), { key: 'F5' }],
  ['Find', () => $('#search').focus(), { key: 'Ctrl+F' }],
  '-', ['Sort by', sortItems()],
  ['Select all', selectAll, { key: 'Ctrl+A' }],
  selected.size && ['Clear selection', clearSelection, { key: 'Esc' }],
  '-', ['New category…', () => newCategory()],
  ['Activity log', () => $('#open-logs').click()],
  ['Keyboard shortcuts', help, { key: '?' }]];

function categoryMenu(name) {
  const list = lib.state.meta.categories, i = list.indexOf(name);
  const inside = books().filter((b) => b.category === name).map((b) => b.id);
  const reorder = (step) => { const next = [...list]; next.splice(i, 1); next.splice(i + step, 0, name); lib.setCategories(next); lib.render(); };
  return [name || 'Uncategorized',
    ['Show books', () => $(`#categories [data-value="${CSS.escape(name)}"]`).click()],
    ['Select these books', () => { inside.forEach((id) => selected.add(id)); paintSelection(); }, { off: !inside.length }],
    name && ['Rename or recolor…', () => lib.manage('category')],
    name && ['Move up', () => reorder(-1), { off: i <= 0 }],
    name && ['Move down', () => reorder(1), { off: i === list.length - 1 }],
    ['New category…', () => newCategory()],
    name && '-',
    name && ['Delete category', () => $(`#categories [data-value="${CSS.escape(name)}"]`).parentElement.querySelector('.remove').click(), { danger: true }]];
}
function tagMenu(tag) {
  const inside = books().filter((b) => b.tags.includes(tag)).map((b) => b.id);
  const replace = (next) => change(inside, (b) => ({ tags: [...new Set(b.tags.flatMap((t) => (t === tag ? next : [t])))] }));
  return [`#${tag}`,
    ['Rename tag…', async () => { const next = await ask('Rename tag', tag); if (next) replace([next]); }],
    ['Select tagged books', () => { inside.forEach((id) => selected.add(id)); paintSelection(); }],
    '-', ['Remove tag from all books', async () => await window.sure(`Remove #${tag} from ${inside.length} book(s)?`) && replace([]), { danger: true }]];
}

/* ---------- reader menus ---------- */
const bookmarkAt = (page) => rdr.book().get().bookmarks.some((b) => b.page === page);
function pageMenu(page, text) {
  const marked = bookmarkAt(page);
  const theme = $('#theme');
  return [text ? `“${text.slice(0, 32)}${text.length > 32 ? '…' : ''}”` : `Page ${page} of ${$('#scrub').max}`,
    { quick: [
      ['Previous page', 'prev', () => rdr.goTo(page - 1)],
      [marked ? 'Unmark page' : 'Bookmark page', 'mark', () => rdr.bookmark(page), false, marked],
      ['Next page', 'next', () => rdr.goTo(page + 1)]] },
    text && ['Copy', () => copy(text), { key: 'Ctrl+C' }],
    text && ['Add selection to Cards', () => window.cards.fromText(text, page), { icon: 'plus' }],
    ['Add page to Cards', () => window.cards.fromPage(page), { icon: 'plus' }],
    text && ['Find all in book', () => rdr.search(text), { key: 'Ctrl+F' }],
    text && ['Bookmark with this note', () => rdr.bookmark(page, text.slice(0, 80)), { icon: 'mark' }],
    ['Go to page…', async () => rdr.goTo(Number(await ask('Go to page', String(page))) || page), { icon: 'hash' }],
    '-',
    ['Fit to width', () => $('#fitW').click(), { icon: 'width' }],
    ['Fit to height', () => $('#fitH').click(), { icon: 'height' }],
    ['Focus mode', () => $('#focusBtn').click(), { key: 'F', icon: 'focus' }],
    'Page color',
    { colors: [...theme.options].map((o) => [o.text.replace('Dark sepia', 'Sepia').replace('Pure black', 'Black'), o.value, theme.value === o.value, () => { theme.value = o.value; theme.dispatchEvent(new Event('change')); }]) },
    '-',
    ['Back to library', () => $('#back').click()]];
}
function inputMenu(input) {
  const [a, z] = [input.selectionStart ?? 0, input.selectionEnd ?? input.value.length];
  const part = input.value.slice(a, z);
  const put = (text) => { input.focus(); document.execCommand('insertText', false, text); };
  return [['Cut', () => { copy(part); put(''); }, { off: !part }],
    ['Copy', () => copy(part), { off: !part || input.type === 'password' }],
    ['Paste', async () => put(await navigator.clipboard.readText())],
    ['Select all', () => input.select()]];
}

document.addEventListener('contextmenu', (e) => {
  const t = e.target, hit = (s) => t.closest(s);
  const text = String(getSelection()).trim();
  let items, n;
  if (hit('.ctx')) return e.preventDefault();
  if (window.highlights?.selects(e)) return;
  if (hit('input:not([type=checkbox]):not([type=range]), textarea')) items = inputMenu(hit('input, textarea'));
  else if (!inLibrary()) {
    if ((n = hit('#thumbs [data-thumb]'))) items = pageMenu(Number(n.dataset.thumb), '');
    else if ((n = hit('#bookmarks li[data-page]'))) items = [`Page ${n.dataset.page}`, ['Go to', () => rdr.goTo(Number(n.dataset.page))], ['Rename note', () => n.querySelector('input').focus()], ['Delete bookmark', () => rdr.bookmark(Number(n.dataset.page)), { danger: true }]];
    else if ((n = hit('#outline li'))) {
      const page = Number(n.dataset.page);
      items = [n.querySelector('.toc-row button:last-child').textContent, ['Go to chapter', () => rdr.goTo(page), { off: !page }],
        ['Bookmark chapter', () => rdr.bookmark(page, n.querySelector('.toc-row button:last-child').textContent), { off: !page || bookmarkAt(page) }],
        ['Copy title', () => copy(n.querySelector('.toc-row button:last-child').textContent)], '-',
        ['Expand all', () => $('#tocExpand').click()], ['Collapse all', () => $('#tocCollapse').click()]];
    } else if ((n = hit('#findResults li'))) items = [['Go to page', () => rdr.goTo(Number(n.dataset.page))], ['Copy result', () => copy(n.textContent)], ['Clear search', () => rdr.search('')]];
    else {
      items = pageMenu(Number(hit('.page')?.dataset.page) || rdr.page(), text);
      items.splice(1, 0, ...(window.highlightMenu?.(e, copy) || []));
    }
  } else if ((n = hit('.logs-row'))) items = [['Copy line', () => n.querySelector('.logs-row-copy').click()], ['Expand or fold', () => n.querySelector('.logs-expand').click()], ['Select line', () => n.querySelector('.logs-check input').click()], '-', ['Copy visible log', () => $('#logs-copy').click()], ['Clear log', () => $('#logs-trash').click(), { danger: true }]];
  else if ((n = hit('[data-id].card, [data-id].hero, #views [data-id]'))) items = bookMenu(n.dataset.id);
  else if ((n = hit('#categories .navbtn'))) items = categoryMenu(n.dataset.value);
  else if ((n = hit('#tags .navbtn'))) items = tagMenu(n.dataset.value);
  else if ((n = hit('#filters .navbtn, #statuses .navbtn'))) items = [['Show books', () => n.click()], ['Sort by', sortItems()]];
  else items = gridMenu();
  const shared = hit('#views [data-id], [data-id].card, [data-id].hero');
  if (shared && navigator.canShare) items.push(['Share PDF', () => window.dragOut.share(shared.dataset.id)]);
  e.preventDefault();
  openMenu(e.clientX, e.clientY, items, hit('dialog') || document.body);
});
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.ctx')) closeMenu(); }, true);
addEventListener('blur', closeMenu);
addEventListener('resize', closeMenu);

/* ---------- multi-select ---------- */
let anchor = null;
function paintSelection() {
  const known = new Set((lib.state.filter.type === 'trash' ? lib.state.trash : lib.state.files).map((f) => f.id));
  selected.forEach((id) => known.has(id) || selected.delete(id));
  $$(ITEMS).forEach((c) => c.classList.toggle('selected', selected.has(c.dataset.id)));
  $$('input.pick').forEach((box) => { box.checked = selected.has(box.dataset.pick); });
  document.dispatchEvent(new Event('selection'));
}
function clearSelection() { selected.clear(); paintSelection(); }
const ITEMS = '.card[data-id], #views tr[data-id], .board article[data-id]';
const shownIds = () => window.bookViews?.shownIds() || $$('.card').map((c) => c.dataset.id);
function selectAll() { shownIds().forEach((id) => selected.add(id)); paintSelection(); }
// Checkboxes in every view; Shift extends from the last one clicked.
document.addEventListener('click', (e) => {
  const box = e.target.closest('input.pick');
  if (!box) return;
  const id = box.dataset.pick, ids = [...new Set($$('input.pick[data-pick]').map((b) => b.dataset.pick))];
  let range = [id];
  if (e.shiftKey && ids.includes(anchor)) {
    const [a, z] = [ids.indexOf(anchor), ids.indexOf(id)].sort((x, y) => x - y);
    range = ids.slice(a, z + 1);
  }
  range.forEach((x) => (box.checked ? selected.add(x) : selected.delete(x)));
  anchor = id;
  paintSelection();
});
$('#grid').addEventListener('click', (e) => {
  const card = e.target.closest('.card');
  if (!card || !(e.ctrlKey || e.metaKey || e.shiftKey)) { if (!card && !e.target.closest('.hero')) clearSelection(); return; }
  e.preventDefault();
  e.stopPropagation();
  const id = card.dataset.id, ids = $$('.card').map((c) => c.dataset.id);
  if (e.shiftKey && ids.includes(anchor)) {
    const [a, z] = [ids.indexOf(anchor), ids.indexOf(id)].sort((x, y) => x - y);
    ids.slice(a, z + 1).forEach((x) => selected.add(x));
  } else { selected.has(id) ? selected.delete(id) : selected.add(id); anchor = id; }
  paintSelection();
}, true);
/* ---------- drag and drop: one system for grid, list and board ---------- */
// The chip that follows the pointer, and the faded originals it came from.
function lift(e, card, ids) {
  const art = card.querySelector('.cover, .th');
  const face = make('span', { className: 'dc-art', textContent: bookOf(ids[0]).title.slice(0, 1).toUpperCase() });
  if (art?.style.backgroundImage) { face.style.backgroundImage = art.style.backgroundImage; face.textContent = ''; }
  const chip = make('div', { className: 'drag-chip' });
  chip.append(face, make('span', { className: 'dc-title', textContent: bookOf(ids[0]).title }));
  if (ids.length > 1) chip.append(make('b', { textContent: ids.length }));
  if (e.dataTransfer.setDragImage) {
    document.body.append(chip);
    e.dataTransfer.setDragImage(chip, 24, 24);
    setTimeout(() => chip.remove());
  }
  // Changing the source during dragstart can cancel the drag, so fade it a moment later.
  setTimeout(() => { if (drag?.ids) $$('[data-id]').forEach((n) => ids.includes(n.dataset.id) && n.classList.add('lifted')); });
}
let drag = null; // { ids } or { category }
const overlay = make('div', { id: 'dropHint', hidden: true });
document.body.append(overlay);
document.addEventListener('dragstart', (e) => {
  const card = e.target.closest?.('[data-id].card, [data-id].hero, #views [data-id]');
  const cat = e.target.closest?.('#categories .navbtn');
  if (card) {
    const id = card.dataset.id;
    drag = { ids: selected.has(id) ? [...selected] : [id], from: card.closest('.lane')?.laneValue ?? card.closest('.drop-group')?.groupValue };
    e.dataTransfer.setData('application/x-books', '1'); // private type: other pages and apps get no stray text
    lift(e, card, drag.ids);
  } else if (cat?.dataset.value) {
    drag = { category: cat.dataset.value };
    e.dataTransfer.setData('application/x-books', '1'); // private type: other pages and apps get no stray text
  } else return;
  e.dataTransfer.effectAllowed = 'copyMove';
  closeMenu();
  document.body.classList.add('dragging');
});
const files = (e) => e.dataTransfer.types.includes('Files');
// PDFs from your computer can also land straight in a board column.
const targetOf = (e) => (!files(e) && e.target.closest?.('.drop-group')) || e.target.closest?.('.board .lane') || e.target.closest?.('.board section') || e.target.closest?.('#statuses .navbtn, #categories .navbtn, #tags .navbtn, #newCategory');
const accepts = (e, t) => {
  if (!inLibrary()) return false;
  if (files(e)) return true;
  if (drag?.category) return Boolean(t?.matches('#categories .navbtn') && t.dataset.value);
  return Boolean(drag?.ids && t);
};
function endDrag() {
  drag = null;
  overlay.hidden = true;
  document.body.classList.remove('dragging');
  $$('.lifted').forEach((n) => n.classList.remove('lifted'));
  $$('.drop-target').forEach((n) => n.classList.remove('drop-target'));
}
document.addEventListener('dragend', endDrag);
// Leaving the window keeps the drag alive, so you can come back and still drop.
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) { overlay.hidden = true; $$('.drop-target').forEach((n) => n.classList.remove('drop-target')); } });
document.addEventListener('dragover', (e) => {
  const t = targetOf(e);
  if (files(e)) e.preventDefault(); // never let a dropped file replace the app
  $$('.drop-target').forEach((n) => n !== t && n.classList.remove('drop-target'));
  const bad = files(e) && [...(e.dataTransfer.items || [])].some((i) => i.kind === 'file' && i.type && i.type !== 'application/pdf');
  overlay.classList.toggle('bad', bad);
  if (bad) { e.dataTransfer.dropEffect = 'none'; overlay.hidden = false; overlay.textContent = 'Only PDF files can be added'; return; }
  const strip = e.target.closest?.('.board');
  if (strip) { const box = strip.getBoundingClientRect(); if (e.clientX > box.right - 60) strip.scrollLeft += 18; else if (e.clientX < box.left + 60) strip.scrollLeft -= 18; }
  if (!accepts(e, t)) { overlay.hidden = true; return; }
  e.preventDefault();
  t?.classList.add('drop-target');
  overlay.hidden = !files(e);
  overlay.textContent = t ? `Drop to add to ${t.querySelector('.label, h3 b')?.textContent || 'a new category'}` : 'Drop PDFs to upload';
});
async function apply(t, ids, from) {
  if (!t || !ids.length) return;
  if (t.matches?.('.drop-group')) return window.bookViews.dropOnGroup(ids, t, from);
  if (t.closest?.('.board section')) return window.bookViews.dropOnBoard(ids, t, from);
  if (t.id === 'newCategory') return newCategory(ids);
  const { type, value } = t.dataset;
  if (type === 'status') change(ids, () => ({ status: value }));
  if (type === 'category') change(ids, () => ({ category: value }));
  if (type === 'tag') addTag(ids, value);
}
let uploads = Promise.resolve(); // files dropped during an upload wait their turn
function queueUpload(list, t) {
  for (const file of list) if (/\.pdf$/i.test(file.name)) dispatchEvent(new CustomEvent('upload-item', { detail: { file, state: 'queued', sent: 0 } }));
  window.shelf?.toast(`${list.length} ${list.length === 1 ? 'file' : 'files'} received`, ['View', () => window.pages.show('sync')]);
  uploads = uploads.then(() => upload(list, t)).catch(() => {});
}
async function upload(list, t) {
  const dropped = [...list];
  const pdfs = [...dropped].filter((f) => /\.pdf$/i.test(f.name));
  if (!pdfs.length) return lib.status('Only PDF files can be added.');
  const before = new Set(lib.state.files.map((f) => f.id));
  const column = t?.closest?.('.board section');
  const target = column ? { dataset: { type: 'status', value: column.dataset.status } } : t && (t.id ? { id: t.id, dataset: {} } : { dataset: { ...t.dataset } });
  await lib.addBooks(pdfs);
  const added = lib.state.files.map((f) => f.id).filter((id) => !before.has(id));
  // A new book always starts in the Inbox, wherever it was dropped; other drop targets still apply.
  change(added, () => ({ status: 'unread' }));
  if (target?.dataset.type !== 'status') await apply(target, added);
  const skipped = dropped.length - pdfs.length;
  if (skipped) window.shelf?.toast(`Skipped ${skipped} ${skipped === 1 ? 'file that is not a PDF' : 'files that are not PDFs'}`);
}
window.uploadFiles = (list) => queueUpload(list);

// Files from the computer: one drop zone over the whole app, reader and pop-ups included.
// Everything dropped uploads to Drive and lands in the Inbox.
const zone = make('div', { id: 'dropZone', popover: 'manual' }, make('div', {}, make('b', { textContent: '↑' }),
  make('strong', { textContent: 'Place your files here' }), make('span', { textContent: 'PDFs upload to Drive and go to your Inbox' })));
document.body.append(zone);
const hideZone = () => { if (zone.matches(':popover-open')) zone.hidePopover(); };
const incomingFiles = (e) => !drag && e.dataTransfer?.types.includes('Files');
for (const type of ['dragenter', 'dragover']) addEventListener(type, (e) => {
  if (!incomingFiles(e)) return;
  e.preventDefault(); e.stopImmediatePropagation();
  e.dataTransfer.dropEffect = 'copy';
  if (!zone.matches(':popover-open')) zone.showPopover(); // above any open dialog
}, true);
addEventListener('dragleave', (e) => { if (!e.relatedTarget) hideZone(); }, true);
addEventListener('dragend', hideZone, true);
addEventListener('drop', (e) => {
  hideZone();
  if (!incomingFiles(e)) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const plain = [...e.dataTransfer.files].filter((f) => !window.dragOut?.isOwn(f));
  // Entries must be taken now: the drag data is gone after the first await.
  const entries = [...(e.dataTransfer.items || [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  const found = entries.some((x) => x.isDirectory) ? Promise.all(entries.map(walk)).then((all) => all.flat()) : Promise.resolve(plain);
  found.then((list) => {
    if (list.some((f) => /\.pdf$/i.test(f.name))) queueUpload(list);
    else if (list.length) window.shelf?.toast('No PDFs found. The library only holds PDF files.');
  }).catch((err) => lib.status(err.message));
}, true);
// A dropped folder is read all the way down; readEntries returns 100 at a time.
async function walk(entry) {
  if (entry.isFile) return [await new Promise((ok, no) => entry.file(ok, no))];
  const reader = entry.createReader(), found = [];
  for (;;) {
    const batch = await new Promise((ok, no) => reader.readEntries(ok, no));
    if (!batch.length) return found;
    for (const child of batch) found.push(...await walk(child));
  }
}
document.addEventListener('drop', (e) => {
  const t = targetOf(e), ok = accepts(e, t), d = drag;
  if (ok) e.preventDefault();
  endDrag();
  if (!ok) return;
  if (d.category) {
    const list = lib.state.meta.categories.filter((c) => c !== d.category);
    list.splice(lib.state.meta.categories.indexOf(t.dataset.value), 0, d.category);
    lib.setCategories(list);
    lib.render();
  } else apply(t, d.ids, d.from);
});

/* ---------- highlight all ---------- */
// Stored as fractions of the page, so the boxes stay on their words at any zoom.
function boxMatch(range) {
  const layer = range.startContainer.parentElement.closest('#pages .textLayer');
  if (!layer) return false;
  const page = layer.parentElement, box = page.getBoundingClientRect();
  let marks = page.querySelector(':scope > .find-layer');
  if (!marks) page.insertBefore(marks = Object.assign(document.createElement('div'), { className: 'find-layer' }), layer);
  for (const r of range.getClientRects()) {
    const i = document.createElement('i');
    i.style.cssText = `left:${(r.left - box.left) / box.width * 100}%;top:${(r.top - box.top) / box.height * 100}%;width:${r.width / box.width * 100}%;height:${r.height / box.height * 100}%`;
    marks.append(i);
  }
  return true;
}
function paint() {
  if (!window.Highlight || !CSS.highlights) return;
  const reading = !inLibrary();
  const q = (reading ? rdr.query() : $('#search').value.trim()).toLowerCase();
  const ranges = [];
  for (const old of $$('#pages .find-layer')) old.remove();
  if (q) for (const root of $$(reading ? '.textLayer, #findResults' : '#grid .title, #grid h3, #grid .info > .muted')) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node; (node = walker.nextNode());) {
      const text = node.data.toLowerCase();
      for (let at = text.indexOf(q); at > -1; at = text.indexOf(q, at + q.length)) {
        const range = new Range();
        range.setStart(node, at);
        range.setEnd(node, Math.min(at + q.length, node.data.length));
        ranges.push(range);
      }
    }
  }
  // Book pages get real boxes: Safari paints ::highlight in the wrong place on the stretched, invisible text.
  CSS.highlights.set('find', new Highlight(...ranges.filter((r) => !boxMatch(r))));
}
document.addEventListener('rendered', () => { $$('.card, #views [data-id]').forEach((c) => { c.draggable = true; }); paintSelection(); paint(); });
document.addEventListener('paint-hits', paint);

/* ---------- shortcuts ---------- */
function help() {
  const rows = [['Ctrl+F', 'Find and highlight all'], ['Enter / Shift+Enter', 'Next / previous match in a book'], ['Ctrl+click, Shift+click', 'Select several books'], ['Ctrl+A', 'Select all shown'], ['Enter, E', 'Open or edit the selected book'], ['Ctrl+U', 'Add PDFs'], ['F5', 'Refresh'], ['← → Home End', 'Turn pages'], ...(window.desktop ? [['↑ ↓', 'Scroll (hold to glide)'], ['Space, Page Up/Down', 'Scroll one screen']] : []), ['+ −, Ctrl+scroll', 'Fit to width / fit to height'], ['B', 'Bookmark'], ['R, Alt+drag', 'Highlight a rectangle'], ['T', 'Show or hide the top bar'], ['N', 'Normal / dark pages'], ['Ctrl+B', 'Show or hide the library sidebar'], ['F', 'Focus mode'], ['H', 'History and open books'], ['[ ]', 'Switch between open books'], ['Right-click', 'Actions for what is under the pointer'], ['Drag', 'Books to the sidebar; PDFs from your computer']];
  const dialog = make('dialog', {}, make('form', { method: 'dialog' }, make('h2', { textContent: 'Shortcuts' }),
    ...rows.map(([k, v]) => make('div', { className: 'keyrow' }, make('span', { textContent: v }), make('kbd', { textContent: k }))),
    make('menu', {}, make('button', { textContent: 'Close' }))));
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
addEventListener('keydown', (e) => {
  if (menu) {
    const list = [...menu.querySelectorAll('button:not(:disabled)')];
    const i = list.indexOf(document.activeElement);
    if (e.key === 'Escape') closeMenu();
    else if (e.key === 'ArrowDown') list[(i + 1) % list.length]?.focus();
    else if (e.key === 'ArrowUp') list[(i - 1 + list.length) % list.length]?.focus();
    else return;
    e.preventDefault();
    return e.stopImmediatePropagation();
  }
  if ($('dialog[open]')) return;
  const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase(), typing = e.target.matches('input:not([type=checkbox]), select, textarea');
  if (inLibrary()) {
    const one = selected.size === 1 ? [...selected][0] : null;
    if (mod && key === 'f') { e.preventDefault(); window.hideLogs(); $('#search').focus(); $('#search').select(); }
    else if (mod && key === 'u') { e.preventDefault(); lib.addBooks(); }
    else if (e.key === 'F5') { e.preventDefault(); $('#refresh').click(); }
    else if (e.key === 'Escape') { if (e.target.id === 'search') { e.target.value = ''; lib.render(); e.target.blur(); } else clearSelection(); }
    else if (typing || !$('#logs').hidden) return;
    else if (mod && key === 'a') { e.preventDefault(); selectAll(); }
    else if (e.key === 'Delete' && selected.size) { e.preventDefault(); window.files.trash([...selected]); }
    else if (e.key === 'Enter' && one && !e.target.matches('button')) lib.open(one);
    else if (key === 'e' && one && !mod) { e.preventDefault(); lib.edit(one); }
    else if (e.key === '?') help();
  } else if (e.key === 'F3' || (mod && key === 'g')) { e.preventDefault(); rdr.step(e.shiftKey ? -1 : 1); }
  else if (!typing && !mod) {
    if (e.key === '+' || e.key === '=') $('#zoomIn').click();
    else if (e.key === '-') $('#zoomOut').click();
    else if (e.key === '0') $('#fitW').click();
    else if (e.key === 'Home') { e.preventDefault(); rdr.goTo(1); }
    else if (e.key === 'End') { e.preventDefault(); rdr.goTo(Infinity); }
    else if (e.key === '?') help();
  }
}, true);
window.ux = { selected, paint: paintSelection, clear: clearSelection, selectAll, shownIds, openMenu, ask, change, addTag, newCategory, rename, books };
lib.render();
