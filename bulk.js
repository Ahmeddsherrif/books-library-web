// Bulk actions for selected books, and the Trash (which is the Drive trash of the books folder).
import { states } from './states.js';
const lib = window.lib, api = window.api, ux = window.ux;
const $ = (s) => document.querySelector(s);
const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.flat(Infinity).filter((k) => k != null && k !== false)); return n; };
const count = (n) => `${n} ${n === 1 ? 'book' : 'books'}`;
const toast = (text, action) => window.shelf.toast(text, action);
let busy = false;

/* ---------- Drive operations ---------- */
async function run(label, work) {
  if (busy) return null;
  busy = true;
  lib.status(label);
  try {
    const r = await work();
    lib.status(r.failed.length ? `${count(r.failed.length)} failed: ${r.failed[0].error}` : '');
    return r;
  } catch (e) {
    lib.status(e.message);
    toast(e.message);
    return null;
  } finally { busy = false; }
}
function moveLocal(from, to, ids) {
  const set = new Set(ids);
  const moved = lib.state[from].filter((f) => set.has(f.id));
  lib.state[from] = lib.state[from].filter((f) => !set.has(f.id));
  if (to) lib.state[to] = [...lib.state[to], ...moved];
}
async function trash(ids, ask = true) {
  if (!ids.length || (ask && !await window.sure(`Move ${count(ids.length)} to the Trash? The files go to the Drive trash too.`))) return false;
  const r = await run('Moving to Trash…', () => api.trash(ids, true));
  if (!r) return false;
  moveLocal('files', 'trash', r.done);
  r.done.forEach((id) => ux.selected.delete(id));
  lib.render();
  if (r.done.length) toast(`${count(r.done.length)} moved to Trash`, ['Undo', () => restore(r.done)]);
  return true;
}
async function restore(ids) {
  const r = await run('Restoring…', () => api.trash(ids, false));
  if (!r) return false;
  moveLocal('trash', 'files', r.done);
  lib.render();
  return true;
}
async function purge(ids, ask = true) {
  if (!ids.length || (ask && !await window.sure(`Delete ${count(ids.length)} forever? This also deletes the files from Google Drive and cannot be undone.`))) return false;
  const r = await run('Deleting forever…', () => api.purge(ids));
  if (!r) return false;
  moveLocal('trash', null, r.done);
  for (const id of r.done) lib.state.meta.books[id] = { tags: [], gone: true, updatedAt: Date.now() };
  api.saveMeta(lib.state.meta);
  lib.render();
  return true;
}

/* ---------- Trash: the library views over the trashed books, with no editing ---------- */
const DAYS = 'bookslibrary.trashDays';
const days = () => Math.min(30, Math.max(1, Number(localStorage.getItem(DAYS)) || 30));
const inTrash = () => lib.state.filter.type === 'trash';
function openTrash() {
  window.hideLogs();
  ux.clear();
  lib.state.filter = { type: 'trash' };
  $('#library').classList.remove('nav-open');
  lib.render();
}
// Stamps when each book was first seen in the Trash, then deletes the ones past retention.
let sweeping = false;
async function sweep() {
  if (sweeping || busy) return;
  sweeping = true;
  const books = lib.state.meta.books, now = Date.now(), old = [];
  let changed = false;
  for (const f of lib.state.trash) {
    const at = books[f.id]?.trashedAt;
    if (!at) { books[f.id] = { ...lib.book(f), trashedAt: now, updatedAt: now }; changed = true; }
    else if (now - at > days() * 864e5) old.push(f.id);
  }
  for (const f of lib.state.files) if (books[f.id]?.trashedAt) { const { trashedAt, ...rest } = books[f.id]; books[f.id] = { ...rest, updatedAt: now }; changed = true; }
  if (changed) api.saveMeta(lib.state.meta);
  if (old.length) await purge(old, false);
  sweeping = false;
}
setTimeout(sweep, 8000);
setInterval(sweep, 36e5);
window.files = { trash, restore, purge, openTrash, days, sweep };

// Right-click, Delete key and dragging behave differently inside the Trash.
const idsFor = (id) => (ux.selected.has(id) ? [...ux.selected] : [id]);
const item = (e) => inTrash() && e.target.closest?.('#library main [data-id]');
document.addEventListener('contextmenu', (e) => {
  const n = item(e);
  if (!n) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const ids = idsFor(n.dataset.id);
  ux.openMenu(e.clientX, e.clientY, [['Restore', () => restore(ids)], ['Delete forever', () => purge(ids), { danger: true }]]);
}, true);
addEventListener('keydown', (e) => {
  if (e.key !== 'Delete' || $('dialog[open]') || !inTrash() || !ux.selected.size || e.target.matches('input:not([type=checkbox])')) return;
  e.preventDefault(); e.stopImmediatePropagation();
  purge([...ux.selected]);
}, true);
// Drag out of the Trash onto a library item or category to restore; drag books onto Trash to remove them.
let dragged = null;
const spot = (e) => dragged && e.target.closest?.(dragged.from ? '#filters .navbtn, #categories .navbtn' : '#trashSlot .navbtn');
document.addEventListener('dragstart', (e) => {
  const n = e.target.closest?.('#library main [data-id]');
  if (!n) return;
  dragged = { ids: idsFor(n.dataset.id), from: inTrash() };
  if (!dragged.from) return; // the normal drag carries on
  e.stopImmediatePropagation();
  e.dataTransfer.setData('application/x-books', '1');
}, true);
document.addEventListener('dragover', (e) => {
  const t = spot(e);
  document.querySelectorAll('.trash-target').forEach((n) => n !== t && n.classList.remove('trash-target'));
  if (!t) return;
  e.preventDefault(); e.stopImmediatePropagation();
  t.classList.add('trash-target');
}, true);
document.addEventListener('drop', async (e) => {
  const t = spot(e);
  if (!t) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const { ids, from } = dragged;
  dragged = null;
  t.classList.remove('trash-target');
  if (!from) return trash(ids, false);
  const category = t.closest('#categories') ? t.dataset.value : null;
  if (await restore(ids) && category !== null) { lib.updateMany(ids.map((id) => [id, { category }])); lib.render(); }
}, true);
document.addEventListener('dragend', () => { dragged = null; document.querySelectorAll('.trash-target').forEach((n) => n.classList.remove('trash-target')); });

// Settings, Retention pane.
for (const [id, key, fallback, min, max] of [['keepTrash', DAYS, 30, 1, 30], ['keepLogDays', 'bookslibrary.logDays', 30, 1, 365], ['keepLogMb', 'bookslibrary.logMb', 2, 0.1, 4]]) {
  const input = $(`#${id}`);
  const show = () => { input.value = Number(localStorage.getItem(key)) || fallback; };
  show();
  addEventListener('settings-synced', show);
  $('#settingsBtn').addEventListener('click', show);
  input.onchange = async () => {
    const value = Math.min(max, Math.max(min, Number(input.value) || fallback));
    if (key === DAYS && value < days() && !await window.sure(`Books that have been in the Trash for more than ${value} days will be deleted forever. Continue?`)) return show();
    localStorage.setItem(key, value);
    show();
    if (key === DAYS) { sweep(); lib.render(); } else window.pruneLogs();
  };
}

/* ---------- bulk bar ---------- */
const bar = h('div', { id: 'selbar', hidden: true });
$('#library main').append(bar); // floats over the books, so selecting never shifts the page
function draw() {
  const ids = [...ux.selected];
  bar.hidden = !ids.length || $('#library').classList.contains('show-stats');
  if (bar.hidden) return;
  const shown = ux.shownIds(), hidden = ids.filter((id) => !shown.includes(id)).length;
  const books = ux.books().filter((b) => ux.selected.has(b.id));
  const change = (make) => { ux.change(ids, make); ux.paint(); };
  const PATHS = { category: 'M3 6h6l2 2h10v11H3z', status: 'M12 3a9 9 0 100 18 9 9 0 000-18zm-4 9l3 3 5-6', labels: 'M3 12V4h8l10 10-8 8zM7.5 8.5h.01',
    edit: 'M4 20l1-4L16 5l3 3L8 19z', offline: 'M12 4v11m-5-5l5 5 5-5M5 20h14', csv: 'M6 3h8l4 4v14H6zM9 12h6M9 16h6', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13' };
  const action = (name, label, onclick, extra = {}) => h('button', { title: label, ariaLabel: label, onclick, ...extra },
    h('span', { className: 'ic', innerHTML: `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${PATHS[name]}"/></svg>` }),
    h('span', { textContent: label }));
  const menu = (name, label, items) => action(name, label, (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    ux.openMenu(box.left, box.top, items());
    const pop = document.querySelector('.ctx');
    pop.style.top = `${Math.max(6, box.top - pop.offsetHeight - 8)}px`; // opens upwards from the bar
  });
  const fields = lib.state.meta.books._config?.fields || [];
  const labels = [...new Set([...(lib.state.meta.books._config?.labels || []).map((l) => l.name), ...ux.books().flatMap((b) => b.tags)])];
  const mine = [...new Set(books.flatMap((b) => b.tags))];
  const setProp = (name, value) => change((b) => ({ props: { ...b.props, [name]: value } }));
  const who = () => h('div', { className: 'who' },
      h('button', { className: 'x', textContent: '×', title: 'Deselect all', ariaLabel: 'Deselect all', onclick: ux.clear }),
      h('div', {}, h('strong', { textContent: `${ids.length} selected` }),
        h('button', { className: 'all', textContent: hidden ? `${hidden} hidden by filters` : `Select all ${shown.length}`, onclick: ux.selectAll })));
  if (inTrash()) return bar.replaceChildren(who(), h('i'), action('status', 'Restore', () => restore(ids)), action('trash', 'Delete forever', () => purge(ids), { className: 'danger' }));
  bar.replaceChildren(
    h('div', { className: 'who' },
      h('button', { className: 'x', textContent: '×', title: 'Deselect all', ariaLabel: 'Deselect all', onclick: ux.clear }),
      h('div', {}, h('strong', { textContent: `${ids.length} selected` }),
        h('button', { className: 'all', textContent: hidden ? `${hidden} hidden by filters` : `Select all ${shown.length}`, onclick: ux.selectAll }))),
    menu('category', 'Category', () => [['Uncategorized', () => change(() => ({ category: '' }))],
      ...lib.state.meta.categories.map((c) => [c, () => change(() => ({ category: c }))]), '-', ['New category…', () => ux.newCategory(ids)]]),
    menu('status', 'Status', () => states().map(({ id: v, name: l }) => [l, () => change(() => ({ status: v }))])),
    menu('labels', 'Labels', () => [
      ['Add label', [...labels.map((t) => [t, () => ux.addTag(ids, t)]), ['New label…', async () => ux.addTag(ids, await ux.ask('New label'))]]],
      mine.length && ['Remove label', mine.map((t) => [t, () => change((b) => ({ tags: b.tags.filter((x) => x !== t) }))])],
      mine.length && ['Remove all labels', async () => await window.sure(`Remove all labels from ${count(ids.length)}?`) && change(() => ({ tags: [] })), { danger: true }]]),
    menu('edit', 'Edit', () => [
      ids.length === 1 && ['Rename…', () => ux.rename(ids[0])],
      ['Set author…', async () => { const v = await ux.ask('Author for the selected books'); if (v) change(() => ({ author: v })); }],
      ['Add to favorites', () => change(() => ({ favorite: true }))],
      ['Remove from favorites', () => change(() => ({ favorite: false }))],
      ...fields.map((f) => [`Set ${f.name}`, f.type === 'checkbox' ? [['Yes', () => setProp(f.name, true)], ['No', () => setProp(f.name, false)]]
        : f.type === 'select' ? [...(f.options || []).map((o) => [o, () => setProp(f.name, o)]), ['Clear', () => setProp(f.name, '')]]
          : async () => { const v = await ux.ask(`${f.name} for the selected books (empty cancels)`); if (v) setProp(f.name, v); }])]),
    h('i'),
    action('offline', 'Offline', () => window.shelf.downloadMany(ids)),
    action('csv', 'Export', () => window.bookViews.exportCsv(ids)),
    h('i'),
    action('trash', 'Trash', () => trash(ids), { className: 'danger' }));
}
document.addEventListener('selection', draw);
window.addEventListener('files-changed', () => sweep());
