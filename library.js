// List and board views, custom properties, filtering, grouping, reading time and statistics.
import { createFilters } from './filters.js';
import { renderStats } from './stats.js';
import { DEFAULTS, hasState, states, stateOf, stateName, stateColor, categoryColor } from './states.js';
import { createManager } from './manager.js';
import { writeXlsx, readXlsx, columnName } from './xlsx.js';
import { pill } from './dropdown.js';
const lib = window.lib, api = window.api;
const $ = (s) => document.querySelector(s);
const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.flat(Infinity).filter((k) => k != null && k !== false)); return n; };
const KEY = 'bookslibrary.views';
const ui = { mode: 'grid', filters: {}, group: '', sort: '', dir: 1, hidden: ['added'], order: [], widths: {}, stats: false, closed: [], ...JSON.parse(localStorage.getItem(KEY) || '{}') };
const keep = () => localStorage.setItem(KEY, JSON.stringify(ui));
// Views saved while books could be starred: drop what pointed at that column.
delete ui.filters.favorite;
if (ui.group === 'favorite') ui.group = '';
if (ui.sort === 'favorite') ui.sort = '';
// Once, for views saved before grouping became the default.
if (!ui.tidy) { Object.assign(ui, { tidy: true, group: ui.group || 'category', hidden: [...new Set([...ui.hidden, 'pages', 'time'])] }); keep(); }
ui.folded ||= [];
// Once: the GTD columns you only visit now and then start folded.
if (!ui.gtd) { Object.assign(ui, { gtd: true, closed: [...new Set([...ui.closed, 'someday', 'reference', 'dropped'])] }); keep(); }

addEventListener('settings-synced', (e) => {
  if (!e.detail.some((n) => n.startsWith('views.'))) return;
  Object.assign(ui, JSON.parse(localStorage.getItem(KEY) || '{}'));
  lib.render();
});

/* ---------- properties ---------- */
const fields = () => lib.state.meta.books._config?.fields || [];
const saveConfig = (changes) => { lib.state.meta.books._config = { ...lib.state.meta.books._config, ...changes, updatedAt: Date.now() }; api.saveMeta(lib.state.meta); };
const setFields = (list) => saveConfig({ fields: list });
const setProp = (b, name, v) => lib.update(b.file.id, { props: { ...lib.book(b.file).props, [name]: v } });
const builtIn = () => [
  { key: 'title', label: 'Title', type: 'text', edit: true },
  { key: 'author', label: 'Author', type: 'text', edit: true },
  { key: 'tags', label: 'Labels', type: 'tags', edit: true },
  { key: 'status', label: 'Status', type: 'select', edit: true, options: states().map((s) => s.id), get: (b) => stateOf(b.status) },
  { key: 'category', label: 'Category', type: 'select', edit: true, options: lib.state.meta.categories },
  { key: 'progress', label: 'Progress %', type: 'number', get: (b) => (b.pages ? Math.round((b.page / b.pages) * 100) : 0) },
  { key: 'pages', label: 'Pages', type: 'number' },
  { key: 'time', label: 'Time spent', type: 'number', get: (b) => Math.round(total(b.file.id) / 60), show: (v) => clock(v * 60) },
  { key: 'lastOpened', label: 'Last read', type: 'date', get: (b) => (b.lastOpened ? day(b.lastOpened) : '') },
  { key: 'added', label: 'Added', type: 'date', get: (b) => (b.file.created ? day(b.file.created) : '') }
];
const columns = () => [...builtIn(), ...fields().map((f) => ({ ...f, key: `p:${f.name}`, label: f.name, edit: true, custom: true, get: (b) => b.props?.[f.name] ?? (f.type === 'checkbox' ? false : '') }))];
const val = (c, b) => (c.get ? c.get(b) : b[c.key] ?? '');
const text = (c, v) => (Array.isArray(v) ? v.join(', ') : c.type === 'checkbox' ? (v ? 'Yes' : 'No') : c.key === 'status' ? stateName(v) : c.show ? c.show(v) : String(v));
const write = (c, b, v) => { c.custom ? setProp(b, c.name, v) : lib.update(b.file.id, { [c.key]: v }); lib.render(); };

/* ---------- reading time: one record per device, so devices never overwrite each other ---------- */
const day = (at) => new Date(at).toLocaleDateString('en-CA');
const device = window.device.id;
const records = () => Object.entries(lib.state.meta.books).filter(([k]) => k.startsWith('_time:')).map(([, r]) => r.days || {});
const total = (id) => records().reduce((n, days) => n + Object.values(days).reduce((m, d) => m + (d[id] || 0), 0), 0);
const clock = (s) => (s < 60 ? (s ? '<1m' : '0m') : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`);
let active = Date.now(), last = Date.now(), pending = {}, held = 0;
// A session is one sitting with one book; a break of 5 minutes, another book or midnight starts a new one.
let sitting = null;
const unsaved = new Set();
const MAX_SESSIONS = 5000; // per device; daily totals are kept forever
for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'scroll', 'touchstart']) addEventListener(type, () => { active = Date.now(); }, { capture: true, passive: true });
function commit() {
  if (!held) return;
  const key = `_time:${device}`, days = structuredClone(lib.state.meta.books[key]?.days || {});
  for (const [k, s] of Object.entries(pending)) { const [d, id] = k.split('|'); days[d] ||= {}; days[d][id] = (days[d][id] || 0) + s; }
  const sessions = [...(lib.state.meta.books[key]?.sessions || [])];
  for (const x of unsaved) { // [start, end, active seconds, book, first page, last page]
    const row = [Math.round(x.start / 1000), Math.round(x.end / 1000), x.secs, x.id, x.p0, x.p1];
    const at = sessions.findIndex((r) => r[0] === row[0] && r[3] === row[3]);
    if (at < 0) sessions.push(row); else sessions[at] = row;
  }
  unsaved.clear();
  lib.state.meta.books[key] = { days, sessions: sessions.slice(-MAX_SESSIONS), updatedAt: Date.now() };
  pending = {}; held = 0;
  api.saveMeta(lib.state.meta);
}
// Counts only while a book is on screen, the window is focused and there was input in the last 5 minutes.
setInterval(() => {
  const now = Date.now(), s = Math.min(Math.round((now - last) / 1000), 10), id = lib.current();
  last = now;
  if (id && !$('#reader').hidden && !document.hidden && document.hasFocus() && now - active < 300000) {
    const k = `${day(now)}|${id}`;
    pending[k] = (pending[k] || 0) + s; held += s;
    const file = lib.state.files.find((f) => f.id === id), page = file ? lib.book(file).page : 0;
    if (!sitting || sitting.id !== id || now - sitting.end > 300000 || day(sitting.start) !== day(now)) sitting = { id, start: now - s * 1000, secs: 0, p0: page };
    Object.assign(sitting, { end: now, secs: sitting.secs + s, p1: page });
    unsaved.add(sitting);
    if (held >= 30) commit();
  } else commit();
}, 5000);
document.addEventListener('visibilitychange', () => { if (document.hidden) commit(); });
addEventListener('pagehide', commit);
$('#back').addEventListener('click', commit, { capture: true });

/* ---------- editors ---------- */
function editor(c, b) {
  const v = val(c, b);
  if (!c.edit) return h('span', { textContent: text(c, v) });
  if (c.type === 'checkbox') return h('input', { type: 'checkbox', checked: Boolean(v), ariaLabel: c.label, onchange: (e) => write(c, b, e.target.checked) });
  if (c.type === 'select') {
    const s = h('select', { ariaLabel: c.label, onchange: (e) => write(c, b, e.target.value) },
      c.key === 'status' ? null : h('option', { value: '', textContent: '—' }),
      (c.options || []).map((o) => h('option', { value: o, textContent: c.key === 'status' ? stateName(o) : o })));
    s.value = v;
    return s;
  }
  const tags = c.type === 'tags';
  const input = h('input', { type: tags ? 'text' : c.type, value: tags ? v.join(', ') : v, ariaLabel: c.label, placeholder: tags ? 'Add labels' : c.key === 'author' ? 'Add author' : '',
    onchange: (e) => write(c, b, tags ? [...new Set(e.target.value.split(',').map((t) => t.trim()).filter(Boolean))] : e.target.value.trim()) });
  if (!tags) return input;
  return h('div', { className: 'labels' }, v.map((t) => { const n = chip(t); n.append(h('button', { textContent: '×', ariaLabel: `Remove ${t}`, onclick: () => write(c, b, v.filter((x) => x !== t)) })); return n; }), manage(b));
}
/* ---------- labels: one colour and one spelling each, shared by every book ---------- */
const PALETTE = ['#4cc3e0', '#e0489f', '#c04ee0', '#7ee04c', '#5b50e0', '#e0764c', '#e0c04c', '#3fd0b6', '#6b8cff', '#ff6b6b'];
const known = () => lib.state.meta.books._config?.labels || []; // [{ name, color }] in your order
const colorOf = (t) => known().find((l) => l.name === t)?.color || PALETTE[[...t].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 997, 7) % PALETTE.length];
const tagged = (b) => lib.book(b).tags;
const labelList = () => {
  const names = [...new Set([...known().map((l) => l.name), ...lib.state.files.flatMap(tagged).sort()])];
  return names.map((name) => ({ name, color: colorOf(name) }));
};
const chip = (t) => { const n = h('span', { className: 'chip', textContent: t }); n.style.setProperty('--c', colorOf(t)); return n; };
const dot = (t) => { const n = h('i', { className: 'dot' }); n.style.background = colorOf(t); return n; };
// Rewrites a label on every book that has it; `to` empty removes it.
function retag(from, to) {
  for (const file of lib.state.files) {
    const b = lib.book(file);
    if (b.tags.includes(from)) lib.state.meta.books[file.id] = { ...b, tags: [...new Set(b.tags.map((t) => (t === from ? to : t)).filter(Boolean))], updatedAt: Date.now() };
  }
  const picked = ui.filters.tags?.values;
  if (picked) ui.filters.tags.values = picked.map((t) => (t === from ? to : t)).filter((t, i) => t || picked[i] === '');
  keep();
  api.saveMeta(lib.state.meta);
}
/* ---------- statuses, categories and labels: one manager ---------- */
const everyBook = () => [...lib.state.files, ...(lib.state.trash || [])];
const setBook = (file, changes) => { lib.state.meta.books[file.id] = { ...lib.book(file), ...changes, updatedAt: Date.now() }; };
const shift = (list, from, to) => { const next = [...list]; next.splice(to, 0, ...next.splice(from, 1)); return next; };
const colors = () => lib.state.meta.books._config?.categoryColors || {};
// Moves every book, the colour and any active filter from one category name to another; '' removes it.
function recategorize(from, to) {
  for (const f of everyBook()) if (lib.book(f).category === from) setBook(f, { category: to });
  const { [from]: color, ...rest } = colors();
  saveConfig({ categoryColors: to ? { ...rest, [to]: rest[to] || color || categoryColor(from) } : rest });
  delete ui.filters.category;
  if (lib.state.filter.type === 'category' && lib.state.filter.value === from) lib.state.filter = { type: 'all' };
  keep();
  lib.setCategories([...new Set(lib.state.meta.categories.map((n) => (n === from ? to : n)).filter(Boolean))]);
}
const unused = (names, what, drop) => names.length > 0 && h('button', { className: 'gtd', textContent: `Delete ${names.length} unused ${what}`, onclick: async () => { if (await window.sure(`Delete these unused ${what}?\n${names.join(', ')}`)) drop(names); } });
function kinds(bookId) {
  const file = lib.state.files.find((f) => f.id === bookId);
  const mine = () => lib.book(file);
  const update = (changes) => lib.update(bookId, changes);
  const assign = (one, has, set) => file && { one, has, set, title: mine().title };
  const saveStates = (list) => saveConfig({ states: list });
  const patch = (id, changes) => saveStates(states().map((s) => (s.id === id ? { ...s, ...changes } : s)));
  const saveLabels = (list) => saveConfig({ labels: list });
  return {
    status: {
      tab: 'Statuses', noun: 'status', keep: 1,
      clean: (v) => v.replace(/[\\/:*?"<>|]+/g, '-').replace(/^[. ]+|[. ]+$/g, '').slice(0, 30),
      items: () => states().map((s) => ({ ...s, key: s.id })),
      count: (id) => lib.state.files.filter((f) => stateOf(lib.book(f).status) === id).length,
      add: (name, color) => { const id = `s${Date.now().toString(36)}`; saveStates([...states(), { id, name, color }]); return id; },
      rename: (id, name) => patch(id, { name }),
      recolor: (id, color) => patch(id, { color }),
      limit: (id, limit) => patch(id, { limit }),
      move: (from, to) => saveStates(shift(states(), from, to)),
      remove: async (id) => {
        const rest = states().filter((x) => x.id !== id), to = rest[0];
        const held = everyBook().filter((f) => stateOf(lib.book(f).status) === id);
        if (!await window.sure(`Delete the status "${stateName(id)}"?${held.length ? ` Its ${held.length} book(s) move to ${to.name}.` : ''}`)) return;
        held.forEach((f) => setBook(f, { status: to.id }));
        delete ui.filters.status;
        ui.closed = ui.closed.filter((k) => k !== id);
        keep();
        if (lib.state.filter.value === id) lib.state.filter = { type: 'all' };
        saveStates(rest);
      },
      assign: assign(true, (id) => stateOf(mine().status) === id, (id) => update({ status: id })),
      extra: (redraw) => !DEFAULTS.every((d) => hasState(d.id)) && h('button', { className: 'gtd', textContent: 'Use the GTD states', onclick: async () => {
        if (!await window.sure('Switch to the GTD states? Unread becomes Inbox, Paused books move to Someday/Maybe, and your own states are kept.')) return;
        const now = states(), own = now.filter((s) => s.id !== 'paused' && !DEFAULTS.some((d) => d.id === s.id));
        everyBook().filter((f) => lib.book(f).status === 'paused').forEach((f) => setBook(f, { status: 'someday' }));
        saveStates([...DEFAULTS.map((d) => { const s = now.find((x) => x.id === d.id); return s ? { ...d, ...s, name: s.name === 'Unread' ? d.name : s.name } : d; }), ...own]);
        redraw();
      } })
    },
    category: {
      tab: 'Categories', noun: 'category', merge: true,
      clean: (v) => v,
      items: () => lib.state.meta.categories.map((name) => ({ key: name, name, color: categoryColor(name) })),
      count: (name) => lib.state.files.filter((f) => lib.book(f).category === name).length,
      add: (name, color) => { saveConfig({ categoryColors: { ...colors(), [name]: color } }); lib.setCategories([...lib.state.meta.categories, name]); return name; },
      rename: recategorize,
      recolor: (name, color) => saveConfig({ categoryColors: { ...colors(), [name]: color } }),
      move: (from, to) => lib.setCategories(shift(lib.state.meta.categories, from, to)),
      remove: async (name) => { if (await window.sure(`Delete category "${name}"? Books stay in the library.`)) recategorize(name, ''); },
      extra: (redraw) => unused(lib.state.meta.categories.filter((n) => !everyBook().some((f) => lib.book(f).category === n)), 'categories', (names) => { names.forEach((n) => recategorize(n, '')); redraw(); }),
      assign: assign(true, (name) => mine().category === name, (name) => update({ category: name }))
    },
    labels: {
      tab: 'Labels', noun: 'label', merge: true,
      clean: (v) => v,
      items: () => labelList().map((l) => ({ ...l, key: l.name })),
      count: (name) => lib.state.files.filter((f) => tagged(f).includes(name)).length,
      add: (name, color) => { saveLabels([...labelList(), { name, color }]); return name; },
      rename: (old, name, merge) => { const list = labelList(); saveLabels(merge ? list.filter((l) => l.name !== old) : list.map((l) => (l.name === old ? { ...l, name } : l))); retag(old, name); },
      recolor: (name, color) => saveLabels(labelList().map((l) => (l.name === name ? { ...l, color } : l))),
      move: (from, to) => saveLabels(shift(labelList(), from, to)),
      extra: (redraw) => unused(labelList().map((l) => l.name).filter((n) => !everyBook().some((f) => tagged(f).includes(n))), 'labels', (names) => { saveLabels(labelList().filter((l) => !names.includes(l.name))); names.forEach((n) => retag(n, '')); redraw(); }),
      remove: async (name) => { if (!await window.sure(`Delete "${name}" from all books?`)) return; saveLabels(labelList().filter((l) => l.name !== name)); retag(name, ''); },
      assign: assign(false, (name) => mine().tags.includes(name), (name, on) => update({ tags: on ? [...new Set([...mine().tags, name])] : mine().tags.filter((t) => t !== name) }))
    }
  };
}
const openManager = createManager({ kinds, palette: PALETTE, track: (...args) => track(...args), closed: () => lib.render() });
lib.manage = openManager;
const openLabels = (bookId) => openManager('labels', bookId);
const manage = (b) => h('button', { className: 'addlabel', textContent: '+ Label', onclick: () => openLabels(b.file.id) });
// In the Edit details dialog, click a label instead of typing it.
function suggest() {
  const input = document.querySelector('#edit [name=tags]');
  const box = h('div', { className: 'chips suggest' });
  const chosen = () => input.value.split(',').map((t) => t.trim()).filter(Boolean);
  const draw = () => box.replaceChildren(...labelList().map((l) => {
    const n = chip(l.name), on = chosen().includes(l.name);
    n.classList.toggle('off', !on);
    n.onclick = (e) => { e.preventDefault(); input.value = (on ? chosen().filter((t) => t !== l.name) : [...chosen(), l.name]).join(', '); draw(); };
    return n;
  }));
  input.parentNode.after(box);
  input.addEventListener('input', draw);
  new MutationObserver(draw).observe(document.querySelector('#edit'), { attributeFilter: ['open'] });
}
suggest();

/* ---------- filter, sort, group ---------- */
function sorted(list) {
  const c = columns().find((x) => x.key === ui.sort);
  if (!c) return list;
  return [...list].sort((a, b) => ui.dir * (c.type === 'number' ? val(c, a) - val(c, b) : text(c, val(c, a)).localeCompare(text(c, val(c, b)))));
}
// Returns [value, label, books] for each group; a book with several labels shows in each.
function grouped(list, c) {
  if (!c) return [['', '', list]];
  const keysOf = (b) => { const v = val(c, b); return Array.isArray(v) ? (v.length ? v : ['']) : [v]; };
  const base = c.type === 'checkbox' ? [true, false] : c.key === 'status' ? c.options : c.type === 'select' ? [...(c.options || []), ''] : [];
  return [...new Set([...base, ...list.flatMap(keysOf)])].map((k) => [k, k === '' ? (c.key === 'category' ? 'Uncategorized' : `No ${c.label.toLowerCase()}`) : text(c, c.type === 'tags' ? [k] : k), list.filter((b) => keysOf(b).includes(k))]);
}
// The chosen grouping, unless it would only say that nothing has a value.
const grouping = (list, skip) => {
  const by = groupable().find((x) => x.key === ui.group && x.key !== skip);
  if (!by) return null;
  const used = grouped(list, by).filter(([, , books]) => books.length);
  return used.length === 1 && used[0][0] === '' ? null : by;
};
// On the board each column folds on its own, so the key carries the column.
const foldKey = (by, value, lane) => `${by.key}:${value}${lane ? `@${lane}` : ''}`;
const folded = (by, value, lane) => ui.folded.includes(foldKey(by, value, lane));
const fold = (by, value, lane) => { const k = foldKey(by, value, lane); ui.folded = folded(by, value, lane) ? ui.folded.filter((x) => x !== k) : [...ui.folded, k]; apply(); };
// The fold bar of a group, shared with the highlights page: checkbox, chevron, name, count.
const foldBar = ({ box, name, count, open, toggle, lead }) => h('div', { className: 'ghead' }, box,
  h('button', { className: 'gfold', ariaExpanded: String(open), onclick: toggle },
    h('em', { textContent: '›' }), lead, h('b', { textContent: name }), h('span', { textContent: count })));
// A group header: a checkbox that selects the whole group, beside the fold button.
const groupHead = (by, value, name, ids, lane) => {
  const box = h('input', { type: 'checkbox', className: 'gpick', ariaLabel: `Select all in ${name}`, title: `Select all ${ids.length} in ${name}`,
    onchange: () => { ids.forEach((id) => (box.checked ? window.ux.selected.add(id) : window.ux.selected.delete(id))); window.ux.paint(); } });
  box.dataset.ids = JSON.stringify(ids);
  const head = foldBar({ box, name, count: ids.length, open: !folded(by, value, lane), toggle: () => fold(by, value, lane), lead: by.type === 'tags' && value ? dot(value) : null });
  if (by.key === 'status') head.style.setProperty('--g', stateColor(value));
  return head;
};
const groupable = () => columns().filter((c) => ['select', 'tags', 'checkbox'].includes(c.type) || c.key === 'author');

/* ---------- toolbar ---------- */
const filters = createFilters({ ui, columns, val, text, groupable, found: () => lib.found(), apply: () => apply() });
let panel = '';
const sortSelect = $('#sort'); // moved into the toolbar, keeping its value and handler
const select = (value, pairs, onchange, label) => { const s = h('select', { ariaLabel: label, onchange: (e) => onchange(e.target.value) }, pairs.map(([v, t]) => h('option', { value: v, textContent: t }))); s.value = value; return s; };
const apply = () => { keep(); lib.render(); };
function foldAll() {
  const by = grouping(shownBooks, ui.mode === 'board' ? 'status' : '');
  if (!by) return null;
  const used = (books) => grouped(books, by).filter(([, , inside]) => inside.length);
  const keys = ui.mode === 'board'
    ? states().flatMap(({ id }) => used(shownBooks.filter((b) => stateOf(b.status) === id)).map(([v]) => foldKey(by, v, id)))
    : used(shownBooks).map(([v]) => foldKey(by, v));
  const all = keys.every((k) => ui.folded.includes(k));
  return h('button', { className: 'tool', textContent: all ? 'Expand all' : 'Collapse all', onclick: () => { ui.folded = all ? ui.folded.filter((k) => !keys.includes(k)) : [...new Set([...ui.folded, ...keys])]; apply(); } });
}
function toolbar() {
  const SHAPES = { grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01', board: 'M4 4h4v16H4zM10 4h4v11h-4zM16 4h4v14h-4z' };
  const tab = (name, label, on, click) => h('button', { className: on ? 'on' : '', ariaPressed: String(on), onclick: click }, icon(SHAPES[name]), h('span', { textContent: label }));
  const open = (name) => () => { panel = panel === name ? '' : name; toolbar(); };
  const icon = (d) => h('span', { className: 'ic', innerHTML: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>` });
  const btn = (key, label, d, click) => { const n = h('button', { className: panel === key ? 'tool on' : 'tool', title: label, ariaLabel: label, onclick: click || open(key) }, icon(d), h('span', { textContent: label })); n.dataset.p = key; return n; };
  const parts = [
    h('div', { className: 'seg' }, ['grid', 'list', 'board'].map((m) => tab(m, m[0].toUpperCase() + m.slice(1), ui.mode === m, () => { ui.mode = m; apply(); }))),
    h('span', { className: 'spacer' }),
    h('label', { className: 'sortbox', hidden: ui.mode !== 'grid' }, h('span', { textContent: 'Sort' }), sortSelect), // stays in the page: other code reads it
    h('label', { className: 'sortbox groupbox' }, h('span', { textContent: 'Group' }),
      select(ui.group, [['', 'None'], ...groupable().map((x) => [x.key, x.key === 'tags' ? 'Label' : x.label])], (v) => { ui.group = v; apply(); }, 'Group by')),
    foldAll(),
    btn('filters', 'Filter', 'M4 5h16l-6 7v6l-4 2v-8z', () => { ui.filterBar = !ui.filterBar; apply(); }),
    btn('fields', 'View', 'M4 7h10m4 0h2M4 17h4m4 0h8M16 5v4M10 15v4'),
    btn('labels', 'Manage', 'M3 12V4h8l10 10-8 8zM7.5 8.5h.01', () => openManager('status')),
    btn('more', 'More', 'M5 12h.01M12 12h.01M19 12h.01')
  ];
  if (panel === 'more') {
    const item = (label, hint, d, run) => h('button', { onclick: () => { closePanel(); run(); } }, icon(d),
      h('span', { className: 'mt' }, h('span', { textContent: label }), h('small', { textContent: hint })));
    const group = (title, ...items) => h('section', {}, h('h4', { textContent: title }), ...items);
    const folder = window.api.cachedLibrary()?.folder;
    parts.push(h('div', { className: 'panel menu' },
      group('Library',
        item('Add PDFs', 'Upload from this device', 'M12 5v14M5 12h14', () => lib.addBooks()),
        item('Sync now', 'Check Drive for changes', 'M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5', () => document.querySelector('#refresh').click()),
        ...(folder ? [item('Open Drive folder', 'Books and Documents folders', 'M3 7h6l2 2h10v10H3z', () => window.open(folder, '_blank', 'noopener'))] : [])),
      group('Organize',
        item('Manage', 'Statuses, categories and labels', 'M4 4h4v16H4zM10 4h4v11h-4zM16 4h4v14h-4z', () => openManager('status')),
        item('Copy AI instructions', 'Let an AI sort your books', 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z', () => copyPrompt())),
      group('Data',
        item('Import', 'Apply changes from Excel or CSV', 'M12 4v11m-5-5 5 5 5-5M5 20h14', () => importFile()),
        item('Export to Excel', 'Books, statuses, categories, labels', 'M12 15V4M7 9l5-5 5 5M5 20h14', () => exportBooks()))));
  }
  if (panel === 'fields') {
    const name = h('input', { placeholder: 'Name, for example Rating', maxLength: 30, ariaLabel: 'Property name' });
    const options = h('input', { placeholder: 'Choices, separated by commas', ariaLabel: 'Choices', hidden: true });
    const type = select('text', [['text', 'Text'], ['number', 'Number'], ['select', 'Select'], ['date', 'Date'], ['checkbox', 'Checkbox']], (v) => { options.hidden = v !== 'select'; }, 'Type');
    const add = () => {
      const n = name.value.trim();
      if (!n || fields().some((f) => f.name.toLowerCase() === n.toLowerCase())) return name.focus();
      setFields([...fields(), { name: n, type: type.value, options: options.value.split(',').map((t) => t.trim()).filter(Boolean) }]);
      lib.render();
    };
    parts.push(h('div', { className: 'panel props' },
      h('header', {}, h('strong', { textContent: 'View options' })),
      h('div', { className: 'arrange' },
        h('label', {}, 'Sort by', select(ui.sort, [['', 'Default'], ...columns().map((c) => [c.key, c.label])], (v) => { ui.sort = v; apply(); })),
        ui.sort && h('button', { className: 'wide', textContent: ui.dir > 0 ? '↑ Ascending' : '↓ Descending', onclick: () => { ui.dir *= -1; apply(); } })),
      h('strong', { textContent: 'List columns' }),
      h('div', { className: 'toggles' }, columns().filter((c) => c.key !== 'title').map((c) => h('div', {},
        h('label', {}, h('span', { textContent: c.label }), c.custom && h('small', { textContent: c.type }),
          h('input', { type: 'checkbox', role: 'switch', checked: !ui.hidden.includes(c.key), onchange: (e) => { ui.hidden = e.target.checked ? ui.hidden.filter((k) => k !== c.key) : [...ui.hidden, c.key]; apply(); } })),
        c.custom && h('button', { className: 'ghostbtn', textContent: '×', title: `Delete ${c.label}`, onclick: async () => { if (await window.sure(`Delete property "${c.label}"?`)) { setFields(fields().filter((f) => f.name !== c.name)); lib.render(); } } })))),
      h('form', { onsubmit: (e) => { e.preventDefault(); add(); } }, h('strong', { textContent: 'New property' }), h('div', {}, name, type), options, h('button', { className: 'primary', textContent: 'Add property' }))));
  }
  const pickAll = h('input', { type: 'checkbox', className: 'pickall', ariaLabel: 'Select all shown' });
  pickAll.onchange = () => (pickAll.checked ? window.ux?.selectAll() : window.ux?.clear());
  // The same header dropdowns as the list, grouped by what they describe (list view has them in its headers).
  const groupOf = (c) => (['title', 'author'].includes(c.key) ? 'Book' : c.custom || ['status', 'category', 'tags'].includes(c.key) ? 'Organize' : 'Reading');
  const shownCols = shownColumns();
  if (ui.filterBar) parts.push(h('div', { className: `colbar${ui.mode === 'list' ? ' listmode' : ''}` },
    h('label', { className: 'colall' }, pickAll, h('span', { textContent: 'Select all' })),
    ['Book', 'Organize', 'Reading'].map((name) => {
      const inside = shownCols.filter((c) => groupOf(c) === name);
      return inside.length > 0 && h('div', { className: 'colgroup' }, h('small', { textContent: name }), inside.map((c) => filters.button(c, c.label)));
    })));
  parts.push(filters.chips());
  $('#tools').replaceChildren(...parts.filter(Boolean));
  paintPickAll();
  const pop = $('#tools .panel');
  if (pop) {
    const anchor = $(`#tools [data-p="${panel}"]`);
    pop.style.left = `${Math.max(12, Math.min(anchor.offsetLeft, $('#tools').clientWidth - pop.offsetWidth - 12))}px`;
    pop.style.top = `${anchor.offsetTop + anchor.offsetHeight + 8}px`;
  }
}

const paintPickAll = () => {
  for (const box of document.querySelectorAll('input.gpick[data-ids]')) {
    const ids = JSON.parse(box.dataset.ids), k = ids.filter((id) => window.ux?.selected.has(id)).length;
    box.checked = k > 0 && k === ids.length;
    box.indeterminate = k > 0 && k < ids.length;
    box.closest('.ghead').classList.toggle('picked', k > 0);
  }
  const selected = window.ux?.selected, n = shownNow.filter((id) => selected?.has(id)).length;
  for (const box of document.querySelectorAll('.pickall')) {
    box.checked = n > 0 && n === shownNow.length;
    box.indeterminate = n > 0 && n < shownNow.length;
  }
};
document.addEventListener('selection', paintPickAll);
let shownNow = [], shownBooks = [], drawn = '';
// A typed or picked value must be redrawn even if the saved data ends up the same.
$('#views').addEventListener('change', () => { drawn = ''; }, true);
const pick = (b) => {
  const box = h('input', { type: 'checkbox', className: 'pick', checked: Boolean(window.ux?.selected.has(b.file.id)), ariaLabel: `Select ${b.title}` });
  box.dataset.pick = b.file.id;
  return box;
};

/* ---------- CSV: export, edit anywhere (a spreadsheet or an AI), import ---------- */
const BASE = ['title', 'author', 'category', 'labels', 'status', 'trashed'];
// For context and backup; never imported.
const MORE = ['current_page', 'progress', 'pages', 'minutes_read', 'daily_minutes', 'last_opened', 'date_added', 'size_mb', 'bookmarks'];
const INFO = ['id', 'file', ...MORE];
const allBooks = () => lib.state.files.map((f) => ({ file: f, ...lib.book(f) }));
const trashedBooks = () => (lib.state.trash || []).map((f) => ({ file: f, ...lib.book(f), trashed: true }));
// Friendly column names in the workbook; the import maps them back.
const HEADS = { title: 'Title', author: 'Author', category: 'Category', labels: 'Labels', status: 'Status', trashed: 'In Trash', current_page: 'Page', progress: 'Progress %', pages: 'Pages', minutes_read: 'Minutes read', daily_minutes: 'Minutes by day', last_opened: 'Last opened', date_added: 'Date added', size_mb: 'Size MB', bookmarks: 'Bookmarks', file: 'File name', id: 'ID' };
const tint = (hex, share = 0.25) => `#${[1, 3, 5].map((i) => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * share).toString(16).padStart(2, '0')).join('')}`;
const header = (names) => names.map((v) => ({ v, bold: true, fill: '#1f2430', color: '#ffffff' }));
function exportBooks(only) {
  const chosen = only ? allBooks().filter((b) => only.includes(b.file.id)) : [...allBooks(), ...trashedBooks()];
  const order = states().map((s) => s.id), cats = lib.state.meta.categories;
  const rank = (b) => { const i = cats.indexOf(b.category); return i < 0 ? cats.length : i; };
  chosen.sort((a, b) => Boolean(a.trashed) - Boolean(b.trashed) || rank(a) - rank(b) || order.indexOf(stateOf(a.status)) - order.indexOf(stateOf(b.status)) || a.title.localeCompare(b.title));
  // Every custom property, including ones no longer shown as a column.
  const extra = [...new Set([...fields().map((f) => f.name), ...chosen.flatMap((b) => Object.keys(b.props || {}))])].filter((n) => ![...BASE, ...INFO, ...Object.values(HEADS).map((v) => v.toLowerCase())].includes(n.toLowerCase()));
  const date = (t) => (t ? day(t) : '');
  const history = (id) => {
    const days = {};
    for (const record of records()) for (const [d, books] of Object.entries(record)) if (books[id]) days[d] = (days[d] || 0) + books[id];
    return Object.keys(days).sort().map((d) => `${d}: ${Math.round(days[d] / 60)}`).join('; ');
  };
  const marks = (b) => b.bookmarks.map((m) => `p. ${m.page}${m.label ? ` ${m.label}` : ''}`).join('; ');
  const labels = labelList(), end = Math.max(chosen.length + 1, 2) + 200;
  const painted = (v, color) => (v && color ? { v, fill: tint(color) } : v);
  const keys = ['title', 'author', 'category', 'labels', 'status', ...extra, 'trashed', ...MORE, 'file', 'id'];
  const books = chosen.map((b) => {
    const values = {
      title: { v: b.title, bold: true }, author: b.author, category: painted(b.category, b.category && categoryColor(b.category)),
      labels: painted(b.tags.join('; '), b.tags[0] && colorOf(b.tags[0])), status: painted(stateName(b.status), stateColor(b.status)),
      trashed: b.trashed ? 'yes' : 'no', current_page: b.page,
      progress: b.pages ? Math.round((b.page / b.pages) * 100) : 0, pages: b.pages, minutes_read: Math.round(total(b.file.id) / 60), daily_minutes: history(b.file.id),
      last_opened: date(b.lastOpened), date_added: date(b.file.created), size_mb: b.file.size ? Number((b.file.size / 1048576).toFixed(2)) : '', bookmarks: marks(b), file: b.file.name, id: b.file.id
    };
    for (const n of extra) { const v = b.props?.[n]; values[n] = typeof v === 'boolean' ? (v ? 'yes' : 'no') : v; }
    return keys.map((k) => values[k] ?? '');
  });
  const letter = (key) => columnName(keys.indexOf(key));
  const WIDE = { title: 58, author: 26, category: 18, labels: 30, status: 18, daily_minutes: 24, bookmarks: 24, file: 40 };
  const span = (key) => `Books!$${letter(key)}$2:$${letter(key)}$${end}`;
  const live = allBooks();
  // The three managed lists, one sheet each. Row order is the order in the app.
  const listSheet = (name, column, items, count, limit) => ({
    name, widths: [28, 12, ...(limit ? [10] : []), 12, 30], hidden: [limit ? 4 : 3], bars: items.length ? [`${limit ? 'D' : 'C'}2:${limit ? 'D' : 'C'}${items.length + 1}`] : [],
    rows: [header(['Name', 'Color', ...(limit ? ['Limit'] : []), 'Books', 'Original']), ...items.map((x, i) => [{ v: x.name, bold: true, fill: tint(x.color) }, { v: x.color, fill: x.color },
      ...(limit ? [x.limit || ''] : []), { v: count(x), f: name === 'Labels' ? `SUMPRODUCT(ISNUMBER(SEARCH("; "&A${i + 2}&"; ","; "&${span(column)}&"; "))*(${span('trashed')}="no"))` : `COUNTIFS(${span(column)},A${i + 2},${span('trashed')},"no")` }, x.key ?? x.name])]
  });
  const statusItems = states().map((s) => ({ ...s, key: s.id }));
  const categoryItems = cats.map((name) => ({ name, color: categoryColor(name) }));
  const across = [...categoryItems, { name: 'No category', color: '#c9ced8', blank: true }];
  const held = (cat, st) => live.filter((b) => (cat.blank ? !b.category : b.category === cat.name) && stateOf(b.status) === st.id).length;
  const last = columnName(statusItems.length), totalColumn = columnName(statusItems.length + 1);
  const overview = {
    name: 'Overview', widths: [26, ...statusItems.map(() => 17), 12], freeze: [1, 1],
    heat: [`B2:${last}${across.length + 1}`], bars: [`${totalColumn}2:${totalColumn}${across.length + 1}`],
    rows: [[...header(['Category / Status']), ...statusItems.map((s) => ({ v: s.name, bold: true, fill: tint(s.color, 0.5) })), ...header(['Total'])],
      ...across.map((cat, r) => [{ v: cat.name, bold: true, fill: tint(cat.color) },
        ...statusItems.map((st, i) => ({ v: held(cat, st), f: `COUNTIFS(${span('category')},${cat.blank ? '""' : `$A${r + 2}`},${span('status')},${columnName(i + 1)}$1,${span('trashed')},"no")` })),
        { v: statusItems.reduce((n, st) => n + held(cat, st), 0), f: `SUM(B${r + 2}:${last}${r + 2})`, bold: true }])]
  };
  const blob = writeXlsx([
    overview,
    { name: 'Books', widths: keys.map((k) => WIDE[k] || 14), hidden: [keys.indexOf('id')], freeze: [1, 1], filter: true, rows: [header(keys.map((k) => HEADS[k] || k)), ...books],
      lists: [{ ref: `${letter('category')}2:${letter('category')}${end}`, from: 'Categories!$A$2:$A$200' }, { ref: `${letter('status')}2:${letter('status')}${end}`, from: 'Statuses!$A$2:$A$200' },
        { ref: `${letter('trashed')}2:${letter('trashed')}${end}`, from: '"yes,no"' }] },
    listSheet('Statuses', 'status', statusItems, (s) => live.filter((b) => stateOf(b.status) === s.id).length, true),
    listSheet('Categories', 'category', categoryItems, (x) => live.filter((b) => b.category === x.name).length),
    listSheet('Labels', 'labels', labels, (x) => live.filter((b) => b.tags.includes(x.name)).length)
  ]);
  const link = h('a', { href: URL.createObjectURL(blob), download: `books-${day(Date.now())}.xlsx` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
// What an AI needs to know to edit the export without breaking the import.
function copyPrompt() {
  const list = (items) => items.join('; ') || 'none yet';
  const text = [
    'Edit the attached Excel workbook of my book library and return the whole .xlsx file with the same sheets and headers.',
    'The Statuses, Categories and Labels sheets are the full lists: delete a row to remove an item, edit Name or Color to change it, and keep the hidden Original column.',
    `Never change or remove the ID and File name columns of the Books sheet, and do not add books. ${MORE.map((k) => HEADS[k]).join(', ')} are read-only.`,
    `status must be one of: ${list(states().map((s) => s.name))}.`,
    ...states().filter((s) => s.limit).map((s) => `Put at most ${s.limit} books in ${s.name}.`),
    `category is one value. Existing categories: ${list(lib.state.meta.categories)}.`,
    `labels are separated by semicolons. Existing labels: ${list(labelList().map((l) => l.name))}.`,
    'Reuse existing names where they fit. trashed is yes or no.',
    'An empty cell leaves the value unchanged. To clear author, category, labels or a custom column, write a single hyphen (-).'
  ].join('\n');
  navigator.clipboard.writeText(text).then(() => lib.status('AI instructions copied.'), () => window.tell(text));
}
function parseCsv(source) {
  const src = source.replace(/^\ufeff/, '').replace(/^\s*```.*$/gm, '').trim(); // AI replies often add code fences
  const first = src.split('\n')[0], sep = [';', '\t'].reduce((best, ch) => (first.split(ch).length > first.split(best).length ? ch : best), ',');
  const rows = [[]];
  let value = '', quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch !== '"') value += ch;
      else if (src[i + 1] === '"') { value += '"'; i++; } else quoted = false;
    } else if (ch === '"' && !value.trim()) { quoted = true; value = ''; }
    else if (ch === sep) { rows.at(-1).push(value); value = ''; }
    else if (ch === '\n') { rows.at(-1).push(value); value = ''; rows.push([]); }
    else if (ch !== '\r') value += ch;
  }
  rows.at(-1).push(value);
  return rows.filter((r) => r.some((v) => v.trim()));
}
// The managed lists from a workbook's Statuses, Categories and Labels sheets; null when a sheet is absent.
function readLists(book) {
  const read = (name) => {
    const [head, ...rows] = book[name] || [];
    if (!head) return null;
    const at = head.map((n) => n.trim().toLowerCase()), seen = new Set();
    return rows.map((row) => {
      const get = (key) => (row[at.indexOf(key)] || '').trim();
      const color = get('color').match(/^#?([0-9a-f]{6})$/i);
      return { name: get('name').slice(0, name === 'Statuses' ? 30 : 40), color: color ? `#${color[1].toLowerCase()}` : '', limit: Math.max(0, Math.floor(Number(get('limit'))) || 0), was: get('original') };
    }).filter((x) => x.name && !seen.has(x.name.toLowerCase()) && seen.add(x.name.toLowerCase()));
  };
  return { status: read('Statuses'), category: read('Categories'), labels: read('Labels') };
}
function importRows(table, lists = {}) {
  const [head = [], ...rows] = table;
  const ALIAS = { state: 'status', tags: 'labels', label: 'labels', ...Object.fromEntries(Object.entries(HEADS).map(([k, v]) => [v.toLowerCase(), k])) };
  return applyImport(head, rows, ALIAS, lists);
}
async function applyImport(head, rows, ALIAS, lists) {
  const names = head.map((n) => n.trim()), lower = names.map((n) => ALIAS[n.toLowerCase()] || n.toLowerCase());
  if (!lower.includes('id') && !lower.includes('file')) return window.tell('This file needs an "ID" or "File name" column. Export first and keep that column.');
  const books = [...allBooks(), ...trashedBooks()], list = fields().map((f) => ({ ...f, options: [...(f.options || [])] })), categories = new Set(lib.state.meta.categories), changed = {};
  const toTrash = [], toRestore = [];
  const stateList = states().map((s) => ({ ...s })), added = [], listed = new Set();
  // Statuses from the workbook keep their identity through the hidden Original column.
  for (const [i, x] of (lists.status || []).entries()) {
    const name = x.name.replace(/[\\/:*?"<>|]+/g, '-').replace(/^[. ]+|[. ]+$/g, '') || 'Status';
    let item = stateList.find((s) => s.id === x.was && !listed.has(s.id)) || stateList.find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (!item) { item = { id: `s${Date.now().toString(36)}l${i}`, color: PALETTE[i % PALETTE.length] }; stateList.push(item); added.push(name); }
    Object.assign(item, { was: item.name, name, color: x.color || item.color, limit: x.limit });
    listed.add(item.id);
  }
  // A state by id, name or common wording; an unknown name becomes a new state, listed before you confirm.
  const stateFor = (word) => {
    const w = word.toLowerCase(), alias = { finished: 'done', unread: 'unread', inbox: 'unread', someday: 'someday', 'someday/maybe': 'someday', maybe: 'someday' }[w];
    const found = stateList.find((s) => s.name.toLowerCase() === w) || stateList.find((s) => s.was?.toLowerCase() === w) || stateList.find((s) => s.id === w || s.id === alias);
    if (found) return found.id;
    if (w === 'paused') return stateOf('paused');
    const next = { id: `s${Date.now().toString(36)}${added.length}`, name: word.slice(0, 30), color: PALETTE[stateList.length % PALETTE.length] };
    stateList.push(next); added.push(next.name);
    return next.id;
  };
  const custom = names.map((n, i) => {
    if (!n || BASE.includes(lower[i]) || INFO.includes(lower[i])) return null;
    let f = list.find((x) => x.name.toLowerCase() === lower[i]);
    if (!f) list.push((f = { name: n.slice(0, 30), type: 'text', options: [], added: true }));
    return f;
  });
  const issues = [], seen = new Set();
  for (const [r, row] of rows.entries()) {
    const at = `Row ${r + 2}`;
    const get = (key) => (row[lower.indexOf(key)] || '').trim().replace(/^'(?=[=+@-])/, '');
    const b = books.find((x) => x.file.id === get('id')) || books.find((x) => x.file.name === get('file'));
    if (!b) { issues.push(`${at}: no book matches "${get('file') || get('id') || 'blank'}". Skipped.`); continue; }
    if (seen.has(b.file.id)) { issues.push(`${at}: second row for "${b.title}". Skipped.`); continue; }
    seen.add(b.file.id);
    if (row.length !== names.length) issues.push(`${at} ("${b.title}"): has ${row.length} cells, the header has ${names.length}. Check its changes.`);
    for (const key of ['trashed']) if (get(key) && !/^(yes|no|true|false|1|0)$/i.test(get(key))) issues.push(`${at} ("${b.title}"): ${key} must be yes or no, not "${get(key)}". Ignored.`);
    if (get('title').length > 200) issues.push(`${at}: the title is longer than 200 characters and will be cut.`);
    const wanted = get('trashed').toLowerCase();
    if (/^(yes|true|1)$/.test(wanted) && !b.trashed) toTrash.push(b.file.id);
    if (/^(no|false|0)$/.test(wanted) && b.trashed) toRestore.push(b.file.id);
    const next = {}; // an empty cell leaves the value as it is; "-" clears author, category or labels
    for (const key of ['title', 'author', 'category']) {
      const v = get(key);
      if (v === '-' && key !== 'title') { if (b[key]) next[key] = ''; } else if (v && v !== String(b[key]).trim()) next[key] = v;
    }
    // A new name in the "file" column changes the title; an edited title wins.
    const fileName = get('file');
    if (!next.title && get('id') && fileName && fileName !== b.file.name) next.title = fileName.replace(/\.pdf$/i, '');
    // Semicolons separate labels; a comma does too unless it is part of a label you already have.
    const cell = get('labels'), whole = labelList().some((l) => l.name === cell);
    const tags = [...new Set((whole ? [cell] : cell.split(/[;|]/.test(cell) || b.tags.includes(cell) ? /[;|]/ : /,/)).map((t) => t.trim()).filter(Boolean))];
    if (get('labels') === '-') { if (b.tags.length) next.tags = []; }
    else if (tags.length && tags.join('|') !== b.tags.join('|')) next.tags = tags;
    const word = get('status');
    if (word) { const status = stateFor(word); if (status !== stateOf(b.status)) next.status = status; }
    const props = { ...b.props };
    let touched = false;
    custom.forEach((f, i) => {
      let v = (row[i] || '').trim().replace(/^'(?=[=+@-])/, '');
      if (!f || !v) return;
      if (v === '-') { if (props[f.name] !== undefined && props[f.name] !== '') { props[f.name] = f.type === 'checkbox' ? false : ''; touched = true; } return; }
      if (f.type === 'checkbox' && !/^(yes|no|true|false|1|0)$/i.test(v)) return void issues.push(`${at} ("${b.title}"): ${f.name} must be yes or no. Ignored.`);
      if (f.type === 'number' && !Number.isFinite(Number(v))) return void issues.push(`${at} ("${b.title}"): ${f.name} needs a number, not "${v}". Ignored.`);
      if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return void issues.push(`${at} ("${b.title}"): ${f.name} needs a date like 2026-12-31. Ignored.`);
      if (f.type === 'checkbox') { v = /^(yes|true|1)$/i.test(v); if (v === Boolean(props[f.name])) return; }
      if (f.type === 'select' && !f.options.includes(v)) f.options = [...f.options, v];
      if (String(props[f.name] ?? '').trim() !== String(v)) { props[f.name] = v; touched = true; }
    });
    if (touched) next.props = props;
    // A date typed into Excel arrives as a day number.
    custom.forEach((f) => { const v = next.props?.[f?.name]; if (f?.type === 'date' && /^\d{5}(\.\d+)?$/.test(v)) next.props[f.name] = new Date((Number(v) - 25569) * 864e5).toISOString().slice(0, 10); });
    if (Object.keys(next).length) changed[b.file.id] = next;
  }
  // A renamed category or label is renamed on every book that has it.
  const renames = (list) => new Map((list || []).filter((x) => x.was && x.was !== x.name && !list.some((y) => y.name === x.was)).map((x) => [x.was, x.name]));
  const newCategory = renames(lists.category), newLabel = renames(lists.labels);
  for (const b of books) {
    const next = changed[b.file.id] || {};
    const category = next.category ?? b.category, tags = next.tags ?? b.tags;
    if (newCategory.has(category)) next.category = newCategory.get(category);
    if (tags.some((t) => newLabel.has(t))) next.tags = [...new Set(tags.map((t) => newLabel.get(t) || t))];
    if (Object.keys(next).length) changed[b.file.id] = next;
  }
  const count = Object.keys(changed).length, newFields = list.filter((f) => f.added);
  const known = new Set(labelList().map((l) => l.name));
  // A list from the workbook replaces the app's list. An item some book still uses is kept, and said so.
  const after = books.map((b) => ({ ...b, ...changed[b.file.id] }));
  const counted = (n) => `${n} ${n === 1 ? 'book uses' : 'books use'} it`;
  const merge = (noun, wanted, current, used) => {
    const names = wanted ? wanted.map((x) => x.name) : [...current];
    for (const name of new Set(used)) {
      if (!name || names.includes(name)) continue;
      names.push(name);
      if (wanted && current.includes(name)) issues.push(`${noun} \"${name}\" stays: ${counted(used.filter((u) => u === name).length)}.`);
    }
    return names;
  };
  const oldCategories = lib.state.meta.categories, oldLabels = labelList().map((l) => l.name);
  const categoryNames = merge('Category', lists.category, oldCategories, after.map((b) => b.category));
  const labelNames = merge('Label', lists.labels, oldLabels, after.flatMap((b) => b.tags));
  const newCategories = categoryNames.filter((c) => !oldCategories.includes(c));
  const inUse = after.map((b) => b.status && stateOf(b.status));
  let finalStates = stateList;
  if (lists.status?.length) {
    finalStates = [...listed].map((id) => stateList.find((s) => s.id === id));
    for (const s of stateList) if (!listed.has(s.id) && (inUse.includes(s.id) || added.includes(s.name))) {
      finalStates.push(s);
      if (!added.includes(s.name)) issues.push(`Status \"${s.name}\" stays: ${counted(inUse.filter((id) => id === s.id).length)}.`);
    }
  }
  finalStates = finalStates.map(({ was, ...s }) => s);
  const removed = [
    ...states().filter((s) => !finalStates.some((x) => x.id === s.id)).map((s) => `Status: ${s.name}`),
    ...oldCategories.filter((n) => !categoryNames.includes(n) && !newCategory.has(n)).map((n) => `Category: ${n}`),
    ...oldLabels.filter((n) => !labelNames.includes(n) && !newLabel.has(n)).map((n) => `Label: ${n}`)];
  const listColor = (kind, name, fallback) => lists[kind]?.find((x) => x.name === name)?.color || fallback;
  const oldColors = lib.state.meta.books._config?.categoryColors || {};
  const categoryColors = Object.fromEntries(categoryNames.map((n) => [n, listColor('category', n, oldColors[n] || categoryColor(n))]));
  const finalLabels = labelNames.map((n) => ({ name: n, color: listColor('labels', n, colorOf(n)) }));
  const snapshot = (statuses, cats, tags) => JSON.stringify([statuses.map((s) => [s.id, s.name, s.color, s.limit || 0]), cats, tags]);
  const listsChanged = snapshot(finalStates, categoryNames.map((n) => [n, categoryColors[n]]), finalLabels)
    !== snapshot(states(), oldCategories.map((n) => [n, categoryColor(n)]), labelList());
  const nameOf = (id) => stateList.find((s) => s.id === id)?.name ?? stateName(id);
  const LABEL = { title: 'Title', author: 'Author', category: 'Category', tags: 'Labels', status: 'Status' };
  const show = (v) => (Array.isArray(v) ? v.join(', ') : typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v ?? ''));
  const details = Object.entries(changed).map(([id, next]) => {
    const b = books.find((x) => x.file.id === id);
    const diff = Object.entries(next).filter(([k]) => k !== 'props').map(([k, v]) => [LABEL[k], k === 'status' ? nameOf(stateOf(b.status)) : show(b[k]), k === 'status' ? nameOf(v) : show(v)]);
    for (const [k, v] of Object.entries(next.props || {})) if (String(b.props?.[k] ?? '') !== String(v)) diff.push([k, show(b.props?.[k]), show(v)]);
    return { title: b.title, category: next.category ?? b.category, tags: next.tags && { from: b.tags, to: next.tags }, diff };
  });
  const titleOf = (id) => books.find((x) => x.file.id === id).title;
  const ignored = names.filter((n, i) => n && INFO.includes(lower[i]) && !['id', 'file'].includes(lower[i]));
  const ok = await preview({
    rows: rows.length, details, issues, ignored, removed, listsChanged,
    trash: toTrash.map(titleOf), restore: toRestore.map(titleOf),
    fresh: [['Statuses', added], ['Categories', newCategories], ['Labels', [...new Set(Object.values(changed).flatMap((c) => c.tags || []))].filter((t) => !known.has(t))], ['Properties', newFields.map((f) => f.name)]]
  });
  if (!ok) return;
  if (listsChanged) saveConfig({ states: finalStates, labels: finalLabels, categoryColors });
  setFields(list.map(({ added, ...f }) => f));
  lib.setCategories(categoryNames);
  delete ui.filters.category; delete ui.filters.tags; delete ui.filters.status;
  lib.state.filter = { type: 'all' };
  keep();
  if (toRestore.length) await window.files.restore(toRestore);
  const active = new Set(lib.state.files.map((f) => f.id));
  lib.updateMany(Object.entries(changed).filter(([id]) => active.has(id)));
  for (const [id, next] of Object.entries(changed)) {
    if (!active.has(id)) { // still in the Trash: keep the details, the name follows once it is restored
      const { title, ...rest } = next;
      lib.state.meta.books[id] = { ...lib.book(books.find((b) => b.file.id === id).file), ...rest, updatedAt: Date.now() };
      api.saveMeta(lib.state.meta);
    }
  }
  if (toTrash.length) await window.files.trash(toTrash, false);
  window.log('INFO', 'audit', `Import: ${count} updated, ${toTrash.length} trashed, ${toRestore.length} restored`);
  lib.render();
}
// Everything the import would do, shown before anything is touched. Resolves true only on "Apply".
function preview({ rows, details, issues, ignored, trash, restore, fresh, removed, listsChanged }) {
  const total = details.length + trash.length + restore.length + (listsChanged ? 1 : 0);
  const counts = {};
  for (const d of details) for (const [field] of d.diff) counts[field] = (counts[field] || 0) + 1;
  const created = fresh.filter(([, list]) => list.length);
  const newCount = created.reduce((n, [, list]) => n + list.length, 0);
  const badge = (text, kind = '') => h('span', { className: `ip-tag ${kind}`, textContent: text });

  // One changed field: labels show what is added and removed, other fields show old and new.
  const change = (d, [field, from, to]) => {
    let value;
    if (field === 'Labels' && d.tags) {
      const { from: old, to: now } = d.tags;
      value = [now.filter((t) => !old.includes(t)).map((t) => badge(`+ ${t}`, 'add')), old.filter((t) => !now.includes(t)).map((t) => badge(t, 'gone')), now.filter((t) => old.includes(t)).map((t) => badge(t))];
    } else value = [from ? [h('del', { textContent: from }), h('i', { textContent: '→', ariaLabel: 'becomes' })] : null, h('ins', { textContent: to || 'cleared' })];
    return h('div', { className: 'ip-field' }, h('dt', { textContent: field }), h('dd', {}, value));
  };
  const book = (d) => h('article', {}, h('h4', { textContent: d.title, dir: 'auto' }), h('dl', {}, d.diff.map((c) => change(d, c))));

  // Books grouped by the category they will be in, filtered by search text and changed field.
  let query = '', field = '';
  const results = h('div', { className: 'ip-results' });
  const draw = () => {
    const groups = new Map();
    for (const d of details) {
      if (field && !d.diff.some(([f]) => f === field)) continue;
      if (query && !d.title.toLowerCase().includes(query)) continue;
      const key = d.category || 'No category';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(d);
    }
    const sorted = [...groups].sort(([a], [b]) => (a === 'No category') - (b === 'No category') || a.localeCompare(b));
    results.replaceChildren(...(sorted.length ? sorted.map(([name, list]) => h('details', { className: 'ip-group', open: true },
      h('summary', {}, h('strong', { textContent: name }), h('em', { textContent: list.length })), list.map(book)))
      : [h('p', { className: 'ip-empty', textContent: 'No books match. Clear the search or choose All.' })]));
  };
  const filterButtons = [['', 'All', details.length], ...Object.entries(counts).map(([f, n]) => [f, f, n])].map(([key, label, n]) => {
    const button = h('button', { className: 'ip-filter', ariaPressed: String(!key), onclick: () => {
      field = key;
      for (const other of filterButtons) other.ariaPressed = String(other === button);
      draw();
    } }, label, h('em', { textContent: n }));
    return button;
  });

  const list = (title, hint, items, kind = '') => items.length ? h('section', { className: `ip-card ${kind}` },
    h('h3', {}, title, h('em', { textContent: items.length })), h('p', { textContent: hint }), h('ul', {}, items.map((t) => h('li', { textContent: t, dir: 'auto' })))) : null;
  const views = [
    details.length && ['Books', details.length, () => {
      draw();
      return [h('div', { className: 'ip-tools' },
        h('input', { type: 'search', placeholder: 'Search books', ariaLabel: 'Search books', value: query, oninput: (e) => { query = e.target.value.trim().toLowerCase(); draw(); } }),
        h('div', { className: 'ip-filters' }, filterButtons)), results];
    }],
    newCount && ['New items', newCount, () => created.map(([kind, items]) => h('section', { className: 'ip-card' },
      h('h3', {}, kind, h('em', { textContent: items.length })), h('div', { className: 'ip-tags' }, items.map((t) => badge(t, 'add')))))],
    (issues.length + trash.length + restore.length + removed.length) && ['Attention', issues.length + trash.length + restore.length + removed.length, () => [
      list('Removed from your lists', 'No book uses these any more.', removed, 'bad'),
      list('Warnings', 'Skipped or worth checking.', issues, 'warn'),
      list('Move to Trash', 'You can restore these later.', trash, 'bad'),
      list('Restore from Trash', 'These go back into the library.', restore)].filter(Boolean)]
  ].filter(Boolean);

  const body = h('div', { className: 'ip-body' });
  const tabs = views.map(([label, n, render]) => {
    const tab = h('button', { className: 'ip-tab', onclick: () => {
      for (const other of tabs) other.ariaPressed = String(other === tab);
      body.replaceChildren(...render());
      body.scrollTop = 0;
    } }, label, h('em', { textContent: n }));
    return tab;
  });

  return new Promise((resolve) => {
    const dialog = h('dialog', { className: 'import-preview' });
    const close = (value) => { dialog.close(); dialog.remove(); resolve(value); };
    dialog.oncancel = (e) => { e.preventDefault(); close(false); };
    dialog.append(
      h('header', {}, h('h2', { textContent: 'Review import' }),
        h('p', { textContent: total ? `${rows} rows read. Nothing changes until you apply.` : `${rows} rows read. There is nothing to change.` })),
      h('nav', { className: 'ip-tabbar' }, tabs),
      body,
      h('footer', {}, ignored.length ? h('small', { textContent: `Read-only columns, not imported: ${ignored.join(', ')}` }) : null,
        h('button', { textContent: total ? 'Cancel' : 'Close', onclick: () => close(false) }),
        total ? h('button', { className: 'primary', textContent: 'Apply import', onclick: () => close(true) }) : null));
    document.body.append(dialog);
    // With no book edits, the first tab that has something opens.
    if (tabs.length) tabs[0].click();
    else if (listsChanged) body.append(h('p', { className: 'ip-empty', textContent: 'Only names, colors, limits or order in your lists change.' }));
    dialog.showModal();
  });
}
function importFile() {
  const input = h('input', { type: 'file', accept: '.xlsx,.csv,.txt,text/csv' });
  input.onchange = () => input.files[0]?.arrayBuffer().then(async (data) => {
    const start = new Uint8Array(data);
    if (start[0] === 80 && start[1] === 75) { // a zip: an Excel workbook
      let book;
      try { book = await readXlsx(data); } catch { return window.tell('This Excel file could not be read. Save it as .xlsx and try again.'); }
      if (!book.Books) return window.tell('This workbook has no "Books" sheet. Export first and edit that file.');
      return importRows(book.Books, readLists(book));
    }
    let text;
    // Excel's plain "CSV" is not UTF-8 and would garble non-English titles, so it is refused.
    try { text = new TextDecoder(start[0] === 255 ? 'utf-16le' : 'utf-8', { fatal: true }).decode(data); }
    catch { return window.tell('This file is not UTF-8. In Excel, save it as .xlsx, then import again.'); }
    return importRows(parseCsv(text));
  });
  input.click();
}

const closePanel = () => { panel = ''; toolbar(); };
document.addEventListener('pointerdown', (e) => { if (panel && !e.target.closest('#tools, .dd')) closePanel(); });
document.addEventListener('keydown', (e) => { if (panel && e.key === 'Escape') closePanel(); });

/* ---------- list and board ---------- */
const openBtn = (b) => h('button', { className: 'link', textContent: 'Open', onclick: () => lib.open(b.file.id) });
const covers = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { covers.unobserve(e.target); e.target.load(); }
}, { rootMargin: '200px' });
// A redraw moves the same thumbnail element into the new row, so its picture is not painted again.
// One book cover, used here and on the Highlights page.
const makeThumb = (b) => {
  const n = h('span', { className: 'th', textContent: b.title.slice(0, 1).toUpperCase() });
  n.style.setProperty('--h', [...b.title].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 360, 7));
  n.load = () => api.getCover(b.file.id).then((url) => { if (url) { n.style.backgroundImage = `url("${url}")`; n.textContent = ''; } });
  const now = api.coverNow(b.file.id);
  if (now) { n.style.backgroundImage = `url("${now}")`; n.textContent = ''; } else covers.observe(n);
  return n;
};
const thumbs = new Map();
const thumb = (b) => {
  const kept = thumbs.get(b.file.id);
  if (kept && kept.title === b.title && !kept.used) { kept.used = true; return kept.node; }
  const n = makeThumb(b);
  thumbs.set(b.file.id, { node: n, title: b.title, used: true });
  return n;
};
const WIDTH = { title: 300, author: 140, tags: 180, status: 140, category: 140, progress: 130, pages: 110, time: 100, lastOpened: 130, added: 130 };
const widthOf = (c) => ui.widths[c.key] || WIDTH[c.key] || 130;
const shownColumns = () => {
  const rank = (c) => { const i = ui.order.indexOf(c.key); return i < 0 ? 999 : i; };
  return columns().filter((c) => c.key === 'title' || !ui.hidden.includes(c.key)).sort((a, b) => rank(a) - rank(b));
};
function cell(c, b) {
  if (c.key === 'tags') return h('button', { className: 'tagcell', title: b.tags.join(', ') || 'Add labels', ariaLabel: `Labels for ${b.title}`, onclick: () => openLabels(b.file.id) },
    b.tags.length > 0 && [b.tags.slice(0, 2).map(chip), b.tags.length > 2 && h('small', { textContent: `+${b.tags.length - 2}` })],
    h('span', { className: 'ghostlabel', textContent: b.tags.length ? '+' : '+ Label' }));
  if (c.key === 'title') return h('div', { className: 'titlecell' }, thumb(b), editor(c, b), openBtn(b));
  if (c.key === 'progress') {
    const bar = h('i');
    bar.style.width = `${val(c, b)}%`;
    return h('div', { className: 'prog' }, h('div', {}, bar), h('span', { textContent: `${val(c, b)}%` }));
  }
  const node = editor(c, b);
  if (c.key === 'status' || c.key === 'category') pill(node, c.key);
  return node;
}
// Columns share the table width as percentages, so no drag or resize can push one out of view.
function track(e, move, done) {
  e.preventDefault();
  const stop = (ev) => { removeEventListener('pointermove', move); removeEventListener('pointerup', stop); removeEventListener('pointercancel', stop); done(ev); };
  addEventListener('pointermove', move); addEventListener('pointerup', stop); addEventListener('pointercancel', stop);
}
function table(list) {
  const cols = shownColumns();
  const colEls = cols.map(() => h('col'));
  const size = () => { const sum = cols.reduce((n, c) => n + widthOf(c), 0); cols.forEach((c, i) => { colEls[i].style.width = `${(widthOf(c) / sum) * 100}%`; }); };
  size();
  const ths = cols.map((c) => h('th', {}, h('button', { className: 'colname', title: 'Click to sort, drag to move', textContent: c.label + (ui.sort === c.key ? (ui.dir > 0 ? ' ↑' : ' ↓') : '') }), filters.button(c)));
  const sortBy = (c) => { ui.dir = ui.sort === c.key ? -ui.dir : 1; ui.sort = c.key; apply(); };
  ths.forEach((th, i) => {
    const c = cols[i], name = th.firstChild;
    name.onclick = (e) => { if (!e.detail) sortBy(c); }; // keyboard
    name.onpointerdown = (e) => {
      const x0 = e.clientX;
      let ghost, to = i;
      const clear = () => ths.forEach((t) => t.classList.remove('before', 'after'));
      track(e, (ev) => {
        if (!ghost && Math.abs(ev.clientX - x0) < 6) return;
        const box = th.parentNode.getBoundingClientRect();
        if (!ghost) document.body.append((ghost = h('div', { className: 'ghost', textContent: c.label })));
        const x = Math.max(box.left, Math.min(ev.clientX, box.right - 1));
        ghost.style.left = `${Math.max(box.left, Math.min(x - ghost.offsetWidth / 2, box.right - ghost.offsetWidth))}px`;
        ghost.style.top = `${box.top + 4}px`;
        to = ths.findIndex((t) => x < t.getBoundingClientRect().right);
        if (to < 0) to = ths.length - 1;
        clear();
        if (to !== i) ths[to].classList.add(to < i ? 'before' : 'after');
      }, (ev) => {
        clear();
        if (!ghost) { if (ev.type === 'pointerup') sortBy(c); return; }
        ghost.remove();
        const keys = cols.map((x) => x.key);
        keys.splice(to, 0, ...keys.splice(i, 1));
        ui.order = keys;
        apply();
      });
    };
    if (i === cols.length - 1) return;
    th.append(h('span', { className: 'grip', title: 'Drag to resize', onpointerdown: (e) => {
      const next = cols[i + 1], x0 = e.clientX, a = widthOf(c), b = widthOf(next);
      const perPx = cols.reduce((n, x) => n + widthOf(x), 0) / th.parentNode.offsetWidth;
      const min = 60 * perPx;
      track(e, (ev) => {
        const d = Math.max(Math.min(min, a) - a, Math.min((ev.clientX - x0) * perPx, b - Math.min(min, b)));
        ui.widths[c.key] = a + d; ui.widths[next.key] = b - d;
        size();
      }, keep);
    } }));
  });
  const row = (b) => {
    const first = h('td', { className: 'pickcell' }, pick(b));
    first.dataset.key = 'pick';
    const tr = h('tr', { className: window.ux?.selected.has(b.file.id) ? 'selected' : '' }, first,
      cols.map((c) => { const td = h('td', {}, cell(c, b)); td.dataset.label = c.label; td.dataset.key = c.key; return td; }));
    tr.dataset.id = b.file.id;
    return tr;
  };
  const by = grouping(list);
  listBy = by;
  return h('div', { className: 'sheet' }, h('table', { className: by ? 'tree' : '' }, h('colgroup', {}, h('col', { className: 'pickcol' }), colEls), h('thead', {}, h('tr', {}, h('th', { className: 'pickcell' }, h('input', { type: 'checkbox', className: 'pickall', ariaLabel: 'Select all shown', onchange: (e) => (e.target.checked ? window.ux.selectAll() : window.ux.clear()) })), ths)),
    h('tbody', {}, grouped(list, by).filter(([, , books]) => books.length).map(([value, label, books]) => [
      by && inGroup(h('tr', { className: 'group' }, h('td', { colSpan: cols.length + 1 }, groupHead(by, value, label, books.map((b) => b.file.id)))), value),
      by && folded(by, value) ? [] : books.map((b) => {
        const tr = row(b);
        if (by) { tr.classList.add('kid'); inGroup(tr, value); }
        if (by?.key === 'status') tr.style.setProperty('--g', stateColor(value));
        return tr;
      })]))),
    list.length ? null : h('p', { className: 'muted', textContent: 'No books match. Change the filters or search.' }));
}
// Board columns are always the status; "Group by" splits each column into sections.
function move(b, status, by, from, to) {
  const changes = {};
  if (status !== b.status) changes.status = status;
  if (by && from !== to) {
    if (by.custom) changes.props = { ...b.props, [by.name]: to };
    else if (by.type === 'tags') changes.tags = to === '' ? [] : [...new Set([...b.tags.filter((t) => t !== from), to])];
    else changes[by.key] = to;
  }
  if (Object.keys(changes).length) { lib.update(b.file.id, changes); lib.render(); }
}
// A card dropped on a column changes its state; dropped on a section it also takes that group's value.
let boardBy = null, listBy = null;
// List and grid groups: a group's header and every book in it accept a drop.
const inGroup = (node, value) => { node.classList.add('drop-group'); node.groupValue = value; return node; };
function dropOnGroup(ids, target, from) {
  const to = target.groupValue, state = listBy?.key === 'status';
  for (const b of allBooks().filter((x) => ids.includes(x.file.id))) move(b, state ? to : b.status, state ? null : listBy, from, to);
}
function dropOnBoard(ids, target, from) {
  const status = target.closest('section').dataset.status, lane = target.closest('.lane');
  for (const b of allBooks().filter((x) => ids.includes(x.file.id))) move(b, status, lane ? boardBy : null, from, lane ? lane.laneValue : from);
}
// One book is one row. The arrow slides open the rest, which is only built when asked for.
const glyph = (path) => `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
const expanded = new Set(), limits = {};
const PAGE = 40, PEEK = 5, STEP = 20;
function boardCard(b, by, lane) {
  const id = b.file.id, pct = b.pages ? Math.round((b.page / b.pages) * 100) : 0, bar = h('i');
  bar.style.width = `${pct}%`;
  const card = h('article', { title: b.author ? `${b.title} - ${b.author}` : b.title });
  const drawer = () => h('div', { className: 'more' },
    (b.author || b.category) && h('small', { textContent: [b.author, b.category].filter(Boolean).join(' · ') }),
    h('small', { textContent: `${b.pages ? `Page ${b.page} of ${b.pages} · ` : ''}${clock(total(id))} read` }),
    h('div', { className: 'chips' }, b.tags.map(chip), manage(b)));
  const toggle = h('button', { className: 'fold', innerHTML: glyph('M9 6l6 6-6 6'), ariaLabel: `Details of ${b.title}` });
  const paint = () => {
    const on = expanded.has(id);
    card.classList.toggle('open', on);
    toggle.ariaExpanded = String(on);
    card.querySelector('.more')?.remove();
    if (on) card.append(drawer());
  };
  toggle.onclick = () => { expanded.has(id) ? expanded.delete(id) : expanded.add(id); paint(); };
  const act = (name, label, path, onclick) => h('button', { className: name, title: label, ariaLabel: `${label}: ${b.title}`, onclick, innerHTML: glyph(path) });
  const open = act('go', 'Open', 'M8 5l11 7-11 7z', () => lib.open(id));
  open.append(h('span', { textContent: 'Open' }));
  card.append(h('div', { className: 'row' },
    h('div', { className: 'art' }, thumb(b), pick(b)),
    h('div', { className: 'binfo' },
      h('strong', { textContent: b.title }),
      h('div', { className: 'foot' },
        h('div', { className: 'meta' },
          b.tags.length > 0 && h('span', { className: 'dots', title: b.tags.join(', ') }, b.tags.slice(0, 4).map(dot)),
          pct ? [h('div', { className: 'track' }, bar), h('small', { textContent: `${pct}%` })] : h('small', { className: 'fresh', textContent: 'Not started' })),
        h('div', { className: 'acts' }, open,
          act('del', 'Move to Trash', 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6', () => window.files?.trash([id])),
          act('dots3', 'More actions', 'M5 12h.01M12 12h.01M19 12h.01', (e) => card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY })))),
        toggle))));
  paint();
  card.ondblclick = (e) => { if (!e.target.closest('button, input, select, .more')) lib.open(id); };
  card.dataset.id = id;
  if (window.ux?.selected.has(id)) card.classList.add('selected');
  return card;
}
// Long columns are drawn in pages, so thousands of books stay quick.
function pageOf(books, key, by, lane) {
  const limit = limits[key] || (by ? PEEK : PAGE);
  return [books.slice(0, limit).map((b) => boardCard(b, by, lane)),
    books.length > limit && h('button', { className: 'showmore', textContent: `+ ${books.length - limit} more`, onclick: () => { limits[key] = limit + STEP; lib.render(); } })];
}
function board(list) {
  const by = grouping(list, 'status');
  boardBy = by;
  const lanes = by ? grouped(list, by).filter(([, , books]) => books.length) : [];
  const focus = lib.state.filter.type === 'status' ? lib.state.filter.value : '';
  const scroll = new Map([...document.querySelectorAll('#views .board section')].map((s) => [s.dataset.status, s.querySelector('.cards').scrollTop]));
  const left = $('#views .board')?.scrollLeft || 0;
  const node = h('div', { className: 'board' }, states().map(({ id: status, name: label, color, limit }) => {
    const books = list.filter((b) => stateOf(b.status) === status);
    const shut = ui.closed.includes(status) && focus !== status;
    const body = shut ? [] : !books.length ? h('p', { textContent: 'Drop a book here' }) : !by ? pageOf(books, status) : lanes.map(([value, name]) => {
      const inside = grouped(books, by).find(([k]) => k === value)?.[2] || [];
      return inside.length > 0 && h('div', { className: 'lane', laneValue: value }, groupHead(by, value, name, inside.map((b) => b.file.id), status), folded(by, value, status) ? [] : pageOf(inside, `${status}|${value}`, by, value));
    });
    const flip = () => { ui.closed = shut ? ui.closed.filter((k) => k !== status) : [...ui.closed, status]; if (focus === status && !shut) lib.state.filter = { type: 'all' }; apply(); };
    const held = lib.state.files.filter((f) => stateOf(lib.book(f).status) === status).length;
    const col = h('section', { className: `${books.length ? '' : 'empty '}${shut ? 'shut' : ''}${focus === status ? ' focus' : ''}` },
      h('h3', {}, h('button', { title: shut ? `Expand ${label}` : `Collapse ${label}`, ariaExpanded: String(!shut), onclick: flip }, h('i'), h('b', { textContent: label }), h('span', { textContent: limit ? `${held}/${limit}` : books.length, className: limit && held > limit ? 'over' : '', title: limit ? `Aim for ${limit} at most` : '' }))),
      status === 'unread' && !shut && books.length > 1 && hasState('someday') && h('button', { className: 'clearbox', textContent: `Move all ${books.length} to ${stateName('someday')}`, onclick: async () => {
        if (!await window.sure(`Move ${books.length} book(s) from ${label} to ${stateName('someday')}?`)) return;
        lib.updateMany(books.map((b) => [b.file.id, { status: 'someday' }]));
        lib.render();
      } }),
      h('div', { className: 'cards' }, body));
    col.style.setProperty('--c', color);
    col.dataset.status = status;
    col.dataset.type = 'status';
    col.dataset.value = status;
    return col;
  }));
  requestAnimationFrame(() => {
    node.scrollLeft = left;
    for (const s of node.querySelectorAll('section')) s.querySelector('.cards').scrollTop = scroll.get(s.dataset.status) || 0;
  });
  return node;
}

/* ---------- statistics ---------- */
function showStats(on) {
  ui.stats = on; keep();
  $('#library').classList.toggle('show-stats', on);
  $('#statsBtn').classList.toggle('on', on);
}
const hideLogs = window.hideLogs;
window.hideLogs = () => { hideLogs(); showStats(false); };
$('#statsBtn').prepend(h('span', { className: 'ic', innerHTML: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 20v-8m7 8V4m7 16v-5"/></svg>' }));
$('#statsBtn').onclick = () => { window.hideLogs(); showStats(true); $('#library').classList.remove('nav-open'); lib.render(); };
$('#open-logs').addEventListener('click', () => showStats(false));

for (const tab of document.querySelectorAll('#settings [data-tab]')) tab.onclick = () => {
  for (const t of document.querySelectorAll('#settings [data-tab]')) t.classList.toggle('on', t === tab);
  for (const p of document.querySelectorAll('#settings [data-pane]')) p.hidden = p.dataset.pane !== tab.dataset.tab;
};
const folder = () => api.cachedLibrary()?.folder || '';
$('#driveOpen').onclick = () => window.open(folder(), '_blank', 'noopener');
const noLink = () => lib.status('No Drive link yet. Deploy the new Code.gs, then press sync.');
$('#driveGo').onclick = () => (folder() ? window.open(folder(), '_blank', 'noopener') : noLink());
$('#driveLink').onclick = () => (folder() ? navigator.clipboard.writeText(folder()).then(() => window.shelf?.toast('Drive folder link copied'), () => window.tell(`Copy the folder link\n${folder()}`)) : noLink());
$('#driveCopy').onclick = () => navigator.clipboard.writeText(folder()).then(() => { $('#driveNote').textContent = 'Link copied.'; }, () => { $('#driveUrl').select(); $('#driveNote').textContent = 'Press Ctrl+C to copy.'; });

window.bookViews = {
  dot,
  foldBar,
  thumb: makeThumb,
  manageLabels: () => openLabels(),
  settings() {
    const url = folder();
    $('#driveUrl').value = url;
    $('#driveOpen').disabled = $('#driveCopy').disabled = !url;
    $('#driveNote').textContent = url ? '' : 'No link yet. Update Code.gs in Apps Script, deploy a new version, then press Refresh.';
  },
  mode: () => ui.mode,
  passes: (b) => filters.passes(b),
  sorted,
  exportCsv: exportBooks,
  dropOnBoard,
  dropOnGroup,
  unsort() { ui.sort = ''; keep(); },
  shownIds: () => shownNow,
  render(shown, all) {
    shownNow = shown.map((b) => b.file.id);
    shownBooks = shown;
    if (shown.length !== all.length) $('#viewSub').textContent = `${shown.length} of ${all.length} books`;
    showStats(ui.stats);
    toolbar();
    if (ui.mode === 'board' && lib.state.filter.type === 'status') $('#viewTitle').textContent = localStorage.getItem('bookslibrary.section') === 'docs' ? 'All documents' : 'All books';
    $('#library').dataset.mode = ui.mode;
    if (ui.stats) { $('#viewTitle').textContent = 'Statistics'; $('#viewSub').textContent = 'Where your reading time went, across your devices'; renderStats($('#stats'), { all: [...all, ...(lib.state.trash || []).map((f) => ({ file: f, ...lib.book(f) }))],
      records: Object.entries(lib.state.meta.books).filter(([k]) => k.startsWith('_time:')).map(([k, r]) => ({ ...r, device: k.slice(6) })),
      devices: Object.fromEntries(Object.entries(lib.state.meta.books).filter(([k]) => k.startsWith('_dev:')).map(([k, r]) => [k.slice(5), r])), redraw: lib.render, open: lib.open }); }
    // Syncs often change nothing you can see; keeping the rows then avoids a flash.
    const views = $('#views'), next = JSON.stringify([shown, ui, columns(), states(), limits, lib.state.meta.books._config, [...lib.state.offline], new Date().toDateString()]);
    if (next !== drawn || !views.firstChild) {
      drawn = next;
      for (const t of thumbs.values()) t.used = false;
      views.replaceChildren(...(ui.mode === 'list' ? [table(shown)] : ui.mode === 'board' ? [board(shown)] : []));
    }
    const byId = new Map(shown.map((b) => [b.file.id, b]));
    for (const card of document.querySelectorAll('#grid .card')) {
      const b = byId.get(card.dataset.id);
      if (!b) continue;
      card.append(pick(b));
      if (b.tags.length) card.querySelector('.info .foot').prepend(h('span', { className: 'dots', title: b.tags.join(', ') }, b.tags.slice(0, 4).map(dot)));
    }
    const by = ui.mode === 'grid' && grouping(shown);
    if (by) { // a book sits in its first group only
      const grid = $('#grid'), cards = new Map([...grid.querySelectorAll(':scope > .card')].map((n) => [n.dataset.id, n]));
      listBy = by;
      for (const [value, name, books] of grouped(shown, by)) {
        const mine = books.map((b) => cards.get(b.file.id)).filter(Boolean);
        if (!mine.length) continue;
        for (const b of books) cards.delete(b.file.id);
        grid.append(inGroup(groupHead(by, value, name, mine.map((n) => n.dataset.id)), value));
        mine.forEach((n) => inGroup(n, value));
        if (folded(by, value)) mine.forEach((n) => n.remove()); else grid.append(...mine);
      }
    }
    paintPickAll();
  }
};
