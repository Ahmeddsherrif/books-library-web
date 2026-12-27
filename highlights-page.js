// Every highlight of every book: books on the left, their quotes on the right, and a one-at-a-time review.
const lib = window.lib, api = window.api, hl = window.highlights;
const $ = (s) => document.querySelector(s);
const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.flat(Infinity).filter((k) => k || k === 0)); return n; };
const { states, stateOf, stateName, categoryColor } = await import('./states.js');

const svg = (d) => `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const ICONS = {
  mark: 'M9 11l-5 5v4h6l3-3m-4-6l7-7 6 6-7 7zM15 21h6', chevron: 'M9 6l6 6-6 6', plus: 'M12 5v14M5 12h14',
  open: 'M14 4h6v6M20 4l-9 9M18 14v5H5V6h5', edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4', copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6'
};
const icon = (name, label, onclick, extra = '') => h('button', { type: 'button', className: `hl-act ${extra}`, title: label, ariaLabel: label, innerHTML: svg(ICONS[name]), onclick: (e) => { e.stopPropagation(); onclick(); } });
const act = (text, onclick, className = '') => h('button', { type: 'button', textContent: text, onclick, className });

const view = h('div', { id: 'highlightsPage', className: 'page', hidden: true });
$('#library main').append(view);
const button = h('button', { className: 'navbtn', id: 'highlightsBtn', title: 'Highlights from all books' },
  h('span', { className: 'ic', innerHTML: svg(ICONS.mark) }), h('span', { className: 'label', textContent: 'Highlights' }));
$('#statsBtn').before(button);
button.onclick = () => { window.pages.show('highlights'); api.pull(3000); };

// The search box sits in the top bar, styled like the library's.
const search = h('input', { type: 'search', placeholder: 'Search all highlights, notes, books', ariaLabel: 'Search highlights' });
$('#library main > header .search').after(h('label', { className: 'search', id: 'hlSearch' }, search));

const prefs = (() => { try { return JSON.parse(localStorage.getItem('bookslibrary.hlView')) || {}; } catch { return {}; } })();
const filter = { group: 'category', folded: [], filters: false, sort: 'recent', color: '', category: '', label: '', state: '', ...prefs, search: '' };
if (!prefs.tree) Object.assign(filter, { tree: true, group: filter.group || 'category' }); // once: grouped, like the books list
const remember = () => { const { search: _, ...kept } = filter; localStorage.setItem('bookslibrary.hlView', JSON.stringify(kept)); };
const selected = new Set(); // ticked snippets
let shown = [], editing = null; // editing: { bookId, id (none for a new one), text, note, page, color, painted }

const books = () => [...lib.state.files.map((f) => [f, false]), ...(lib.state.trash || []).map((f) => [f, true])]
  .map(([file, trashed]) => ({ id: file.id, file, trashed, ...lib.book(file) }));
const newest = (b) => Math.max(0, ...b.all.map((m) => m.at));
const place = (a, b) => a.page - b.page || (a.rects[0]?.[1] || 0) - (b.rects[0]?.[1] || 0);
const SORTS = { recent: ['Recently highlighted', (a, b) => newest(b) - newest(a)], title: ['Title', (a, b) => a.title.localeCompare(b.title)],
  author: ['Author', (a, b) => (a.author || '').localeCompare(b.author || '')], count: ['Most highlights', (a, b) => b.all.length - a.all.length] };
const GROUPS = { category: ['Category', (b) => [b.category || 'Uncategorized']], label: ['Label', (b) => (b.tags?.length ? b.tags : ['No label'])], state: ['Status', (b) => [stateName(b.status)]] };
const date = (at) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

// Every search word must appear somewhere; each one is marked where it does.
const words = () => filter.search.split(/\s+/).filter(Boolean);
const matches = (text) => words().every((w) => text.toLowerCase().includes(w));
function marked(text) {
  const q = words().map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return q.length ? text.split(new RegExp(`(${q.join('|')})`, 'gi')).map((part, i) => (i % 2 ? h('mark', { textContent: part }) : part)) : [text];
}
const quote = (rows) => rows.map((r) => `> ${r.h.text}\n\n${r.h.note ? `${r.h.note}\n\n` : ''}— ${r.book.title}, p. ${r.h.page}`).join('\n\n');
const copy = async (rows) => { await navigator.clipboard.writeText(quote(rows)); window.shelf.toast(rows.length === 1 ? 'Copied' : `${rows.length} highlights copied`); };
function save(rows) {
  const url = URL.createObjectURL(new Blob([quote(rows)], { type: 'text/markdown' }));
  h('a', { href: url, download: 'highlights.md' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/* ---------- create and edit ---------- */
function edit(bookId, mark) {
  editing = { bookId, id: mark?.id, text: mark?.text || '', note: mark?.note || '', page: mark?.page || lib.book(books().find((b) => b.id === bookId).file).page || 1,
    color: mark?.color || hl.COLORS[0][1], painted: Boolean(mark?.rects.length) };
  current = bookId;
  inDetail = true;
  picking = false;
  list();
  view.querySelector('.hl-form textarea')?.focus();
}
function commit() {
  const { bookId, id, painted, ...values } = editing;
  values.text = values.text.trim();
  if (!values.text) return view.querySelector('.hl-form textarea').focus();
  values.note = values.note.trim();
  values.page = Math.max(1, Math.round(Number(values.page)) || 1);
  editing = null;
  if (id) hl.patch(bookId, [id], values);
  else {
    const at = Date.now();
    hl.change(bookId, (all) => [...all, { id: `${at.toString(36)}${Math.random().toString(36).slice(2, 6)}`, at, rects: [], ...values }]);
  }
  list();
}
function form() {
  const field = (tag, key, props) => {
    const n = h(tag, { ...props, value: editing[key] });
    n.oninput = () => { editing[key] = n.value; };
    n.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { editing = null; list(); } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || tag === 'input')) commit();
    };
    return n;
  };
  const dots = h('span', { className: 'hl-dots' }, hl.COLORS.map(([label, color]) => h('button', { type: 'button', className: `hl-dot ${color}${editing.color === color ? ' on' : ''}`, title: label, ariaLabel: label,
    onclick: (e) => { editing.color = color; for (const n of dots.children) n.classList.toggle('on', n === e.currentTarget); } })));
  return h('div', { className: 'hl-form' }, field('textarea', 'text', { placeholder: 'Snippet text', rows: 3, maxLength: 10000, ariaLabel: 'Snippet text' }),
    field('input', 'note', { placeholder: 'Note (optional)', maxLength: 1000, ariaLabel: 'Note' }),
    h('div', {}, dots, editing.painted ? null : h('label', {}, 'Page', field('input', 'page', { type: 'number', min: 1 })),
      h('span', { className: 'spacer' }), act('Cancel', () => { editing = null; list(); }), act('Save', commit, 'primary')));
}

/* ---------- which highlights are on screen ---------- */
let picking = false, current = '', inDetail = false; // selection mode; the open book ('' is all); phones show one pane at a time
const long = new Set(); // quotes shown in full
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const rail = h('nav', { className: 'hl-rail', ariaLabel: 'Books with highlights' }), main = h('section', { className: 'hl-main' });
const layout = h('div', { className: 'hl-layout' }, rail, main);
view.append(layout);
function go(id) { current = id; inDetail = true; list(); main.scrollTop = 0; }

/* ---------- books on the left ---------- */
const groupNames = (b) => (GROUPS[filter.group] ? GROUPS[filter.group][1](b) : ['']);
const folded = (name) => !filter.search && filter.folded.includes(`${filter.group}:${name}`);
const select = (value, options, label, onchange, className = '') => {
  const n = h('select', { ariaLabel: label, title: label, className }, options.map(([v, text]) => h('option', { value: v, textContent: text })));
  n.value = value;
  n.onchange = () => onchange(n.value);
  return n;
};
function entry(id, cover, title, sub, n) {
  return h('button', { type: 'button', className: `hl-entry${current === id ? ' on' : ''}`, ariaCurrent: String(current === id), onclick: () => go(id) },
    cover, h('span', { className: 'hl-name' }, h('strong', {}, title), sub ? h('small', {}, sub) : null), h('span', { className: 'hl-num', textContent: n }));
}
const bookEntry = (b) => entry(b.id, window.bookViews.thumb(b), marked(b.title), [b.author, b.trashed && 'In Trash'].filter(Boolean).join(' · '), b.list.length);
function paintRail() {
  const total = shown.reduce((n, b) => n + b.list.length, 0);
  const groups = new Map();
  for (const b of shown) for (const name of groupNames(b)) groups.set(name, [...(groups.get(name) || []), b]);
  const section = (name) => {
    const inside = groups.get(name);
    const head = window.bookViews.foldBar({ box: null, name, count: inside.length, open: !folded(name), toggle: () => {
      const key = `${filter.group}:${name}`;
      filter.folded = folded(name) ? filter.folded.filter((k) => k !== key) : [...filter.folded, key];
      remember(); list();
    } });
    return [head, folded(name) ? null : h('div', { className: 'hl-tree' }, inside.map(bookEntry))];
  };
  rail.replaceChildren(
    entry('', h('span', { className: 'th all', innerHTML: svg(ICONS.mark) }), 'All highlights', plural(shown.length, 'book'), total),
    h('label', { className: 'hl-groupby' }, 'Group by', select(filter.group, [['', 'Nothing'], ...Object.entries(GROUPS).map(([k, [label]]) => [k, label])], 'Group by', (v) => { filter.group = v; remember(); list(); })),
    ...(GROUPS[filter.group] ? [...groups.keys()].sort((a, b) => a.localeCompare(b)).flatMap(section) : shown.map(bookEntry)));
}

/* ---------- quotes on the right ---------- */
function card(b, m) {
  if (editing?.id === m.id) return h('article', { className: 'hl-card editing' }, form());
  const text = h('blockquote', {}, marked(m.text));
  // Long passages fold to a few lines; a search shows them whole so the match is visible.
  const big = m.text.length > 420 || m.text.split('\n').length > 7;
  const clamp = big && !long.has(m.id) && !filter.search;
  if (clamp) text.className = 'clamp';
  const flip = () => { selected[selected.has(m.id) ? 'delete' : 'add'](m.id); list(); };
  return h('article', { className: `hl-card ${m.color}${selected.has(m.id) ? ' selected' : ''}`, onclick: picking ? flip : null },
    text,
    big && !filter.search ? act(clamp ? 'Show more' : 'Show less', () => { long[clamp ? 'add' : 'delete'](m.id); list(); }, 'hl-more') : null,
    m.note ? h('p', { className: 'hl-note' }, marked(m.note)) : null,
    h('footer', {},
      h('small', {}, current ? null : h('button', { type: 'button', className: 'hl-from', textContent: b.title, onclick: () => go(b.id) }), h('span', { textContent: `Page ${m.page} · ${date(m.at)}` })),
      picking ? h('input', { type: 'checkbox', checked: selected.has(m.id), ariaLabel: 'Select highlight', onclick: (e) => e.stopPropagation(), onchange: flip })
        : h('div', { className: 'hl-btns' }, b.trashed ? null : icon('open', 'Open in book', () => hl.show(b.id, m)), icon('copy', 'Copy', () => copy([{ book: b, h: m }])),
          icon('edit', 'Edit', () => edit(b.id, m)), icon('trash', 'Delete', () => hl.remove([{ bookId: b.id, h: m }]), 'danger'))));
}

/* ---------- review: one insight at a time ---------- */
const review = h('dialog', { className: 'hl-review', ariaLabel: 'Review highlights' });
view.after(review);
let deck = [], at = 0;
function deal() {
  const { book: b, h: m } = deck[at];
  const nav = (text, step) => act(text, () => turn(step));
  review.replaceChildren(
    h('header', {}, h('small', { textContent: `${at + 1} of ${deck.length}` }), act('Close', () => review.close())),
    h('div', { className: `hl-slide ${m.color}` }, h('blockquote', { textContent: m.text, className: m.text.length > 280 ? 'long' : '' }),
      m.note ? h('p', { className: 'hl-note', textContent: m.note }) : null, h('cite', { textContent: `${b.title} · p. ${m.page}` })),
    h('footer', {}, nav('Previous', -1), b.trashed ? null : act('Open in book', () => { review.close(); hl.show(b.id, m); }), nav('Next', 1)));
  review.querySelector('.hl-slide').scrollTop = 0;
}
const turn = (step) => { at = (at + step + deck.length) % deck.length; deal(); };
function startReview() {
  deck = everything();
  if (!deck.length) return;
  for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  at = 0; deal(); review.showModal();
}
review.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'ArrowLeft') turn(-1); else if (e.key === 'ArrowRight') turn(1); };
let swipe = null;
review.ontouchstart = (e) => { swipe = [e.touches[0].clientX, e.touches[0].clientY]; };
review.ontouchend = (e) => {
  if (!swipe) return;
  const dx = e.changedTouches[0].clientX - swipe[0], dy = e.changedTouches[0].clientY - swipe[1];
  swipe = null;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 2) turn(dx < 0 ? 1 : -1);
};

/* ---------- heading, tools, drawing ---------- */
const scope = () => shown.filter((b) => !current || b.id === current);
const chosen = () => everything().filter((r) => selected.has(r.h.id));
const everything = () => scope().flatMap((b) => b.list.map((m) => ({ bookId: b.id, book: b, h: m })));
function heading() {
  const b = current && shown.find((x) => x.id === current), rows = everything();
  const add = select('', [['', '+ Add'], ...books().filter((x) => !x.trashed).sort((x, y) => x.title.localeCompare(y.title)).map((x) => [x.id, x.title])], 'Add a snippet to a book',
    (id) => { if (!id) return; filter.search = search.value = ''; filter.color = ''; edit(id); }, 'hl-add');
  const more = select('', [['', '···'], ['select', 'Select'], ['copy', 'Copy all'], ['export', 'Export all']], 'More actions', (v) => {
    more.value = '';
    if (v === 'select') { picking = true; list(); } else if (v === 'copy') copy(rows); else if (v === 'export') save(rows);
  }, 'hl-kebab');
  const chips = h('div', { className: 'hl-chips', role: 'group', ariaLabel: 'Color' }, [['All colors', ''], ...hl.COLORS].map(([label, c]) =>
    h('button', { type: 'button', className: `${c ? `hl-dot ${c}` : 'all'}${filter.color === c ? ' on' : ''}`, title: label, ariaLabel: label, ariaPressed: String(filter.color === c), textContent: c ? '' : 'All',
      onclick: () => { filter.color = c; remember(); list(); } })));
  const recolor = select('', [['', 'Color…'], ...hl.COLORS.map(([label, c]) => [c, label])], 'Change color', (color) => {
    const picks = chosen();
    for (const id of new Set(picks.map((r) => r.bookId))) hl.patch(id, picks.filter((r) => r.bookId === id).map((r) => r.h.id), { color });
  });
  const picks = chosen(), stop = () => { picking = false; selected.clear(); list(); };
  return h('header', { className: 'hl-head' },
    act('‹ Books', () => { inDetail = false; list(); }, 'hl-back'),
    h('div', { className: 'hl-title' }, b ? window.bookViews.thumb(b) : null,
      h('div', {}, h('h3', { textContent: b ? b.title : filter.search ? 'Search results' : 'All highlights' }),
        h('p', { textContent: [b?.author, plural(rows.length, 'highlight')].filter(Boolean).join(' · ') }))),
    h('div', { className: 'hl-tools' }, ...(picking
      ? [h('strong', { textContent: `${picks.length} selected` }), act('All', () => { for (const r of rows) selected.add(r.h.id); list(); }),
        picks.length ? [act('Copy', () => copy(picks)), act('Export', () => save(picks)), recolor, act('Delete', () => { picking = false; selected.clear(); hl.remove(picks); }, 'danger')] : null,
        h('span', { className: 'spacer' }), act('Done', stop, 'primary')]
      : [chips, h('span', { className: 'spacer' }),
        select(filter.sort, Object.entries(SORTS).map(([k, [label]]) => [k, label]), 'Sort books', (v) => { filter.sort = v; remember(); list(); }),
        add, more, act('Review', startReview, 'primary')])));
}
function list() {
  const q = filter.search, all = books().map((b) => ({ ...b, all: b.highlights || [] })).filter((b) => b.all.length || editing?.bookId === b.id);
  shown = all.map((b) => {
    const about = `${b.title} ${b.author || ''}`;
    return { ...b, list: b.all.filter((m) => (!filter.color || m.color === filter.color) && (!q || matches(`${about} ${m.text} ${m.note || ''}`))).sort(place) };
  }).filter((b) => b.list.length || editing?.bookId === b.id).sort(SORTS[filter.sort]?.[1] || SORTS.recent[1]);
  if (current && !shown.some((b) => b.id === current)) current = '';
  const ids = new Set(everything().map((r) => r.h.id));
  for (const id of selected) if (!ids.has(id)) selected.delete(id);
  const total = all.reduce((n, b) => n + b.all.length, 0);
  if (!view.hidden) $('#viewSub').textContent = `${plural(total, 'highlight')} · ${plural(all.length, 'book')}`;
  const adding = editing && !editing.id ? h('article', { className: 'hl-card editing' }, form()) : null;
  const cards = scope().flatMap((b) => b.list.map((m) => card(b, m)));
  layout.classList.toggle('detail', inDetail || Boolean(q));
  paintRail();
  main.replaceChildren(heading(), adding || cards.length ? h('div', { className: 'hl-cards' }, adding, cards)
    : h('p', { className: 'muted hl-empty', textContent: total ? 'No highlights match.' : 'No highlights yet. In a book, select text to highlight it, or use + Add.' }));
}
search.oninput = () => { filter.search = search.value.trim().toLowerCase(); current = ''; list(); };
search.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Escape') { search.value = ''; search.oninput(); search.blur(); } };
addEventListener('keydown', (e) => {
  if (e.key !== '/' || view.hidden || !$('#reader').hidden || e.target.matches?.('input, textarea')) return;
  e.preventDefault(); e.stopImmediatePropagation(); search.focus();
}, true);
// Redraws on changes, but never under your typing.
function draw() {
  if (view.hidden) return;
  if (view.contains(document.activeElement) && document.activeElement.closest('.hl-form')) return;
  list();
}
for (const type of ['highlights-changed', 'meta-synced', 'highlights-open']) addEventListener(type, () => queueMicrotask(draw));
document.addEventListener('rendered', draw);
