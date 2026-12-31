// The list view shared by Highlights and Cards: sources on the left, rows under foldable sections on the right,
// selection, search, and a one-at-a-time review. Each page only says where its items come from and what they do.
import { states, stateOf, stateName, categoryColor } from './states.js';
const $ = (s) => document.querySelector(s);
export const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.flat(Infinity).filter((k) => k || k === 0)); return n; };
const svg = (d) => `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const ICONS = {
  mark: 'M9 11l-5 5v4h6l3-3m-4-6l7-7 6 6-7 7zM15 21h6', chevron: 'M9 6l6 6-6 6', plus: 'M12 5v14M5 12h14',
  open: 'M14 4h6v6M20 4l-9 9M18 14v5H5V6h5', edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4', copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6', play: 'M8 5l11 7-11 7z', close: 'M6 6l12 12M18 6L6 18', shuffle: 'M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5', more: 'M5 12h.01M12 12h.01M19 12h.01'
};
const icon = (name, label, onclick, extra = '') => h('button', { type: 'button', className: `hl-act ${extra}`, title: label, ariaLabel: label, innerHTML: svg(ICONS[name]), onclick: (e) => { e.stopPropagation(); onclick(); } });
const act = (text, onclick, className = '') => h('button', { type: 'button', textContent: text, onclick, className });

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const GROUPS = { category: ['Category', (b) => [b.category || 'Uncategorized']], label: ['Label', (b) => (b.tags?.length ? b.tags : ['No label'])], state: ['Status', (b) => [stateName(b.status)]] };
const date = (at) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
export const HEX = { 'hl-yellow': '#ffd43b', 'hl-green': '#51cf66', 'hl-blue': '#4dabf7', 'hl-pink': '#f783ac' };
export { ICONS, svg, icon, act };

export function createListPage(cfg) {
const api = window.api, hl = window.highlights;
const view = h('div', { id: cfg.id, className: 'page', hidden: true });
$('#library main').append(view);
const button = h('button', { className: 'navbtn', id: cfg.button, title: cfg.hint },
  h('span', { className: 'ic', innerHTML: svg(ICONS[cfg.icon]) }), h('span', { className: 'label', textContent: cfg.name }));
$('#statsBtn').before(button);
const show = () => { window.pages.show(cfg.page); draw(); cfg.shown?.(); };
button.onclick = show;

// The search box sits in the top bar, styled like the library's.
const search = h('input', { type: 'search', placeholder: cfg.search, ariaLabel: cfg.search });
$('#library main > header .search').after(h('label', { className: 'search', id: cfg.searchId }, search));

const prefs = (() => { try { return JSON.parse(localStorage.getItem(cfg.prefs)) || {}; } catch { return {}; } })();
const filter = { arrange: cfg.arrange[0][0], group: cfg.group, folded: [], sort: 'recent', color: '', ...prefs, search: '' };
if (!cfg.arrange.some(([k]) => k === filter.arrange)) filter.arrange = cfg.arrange[0][0];
const remember = () => { const { search: _, ...kept } = filter; localStorage.setItem(cfg.prefs, JSON.stringify(kept)); };
const selected = new Set(); // ticked rows
let shown = [];
// Every search word must appear somewhere; each one is marked where it does.
const words = () => filter.search.split(/\s+/).filter(Boolean);
const matches = (text) => words().every((w) => text.toLowerCase().includes(w));
function marked(text) {
  const q = words().map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return q.length ? text.split(new RegExp(`(${q.join('|')})`, 'gi')).map((part, i) => (i % 2 ? h('mark', { textContent: part }) : part)) : [text];
}

let picking = false, current = '', inDetail = false, focused = ''; // selection mode; the open source ('' is all); phones show one pane at a time
const long = new Set(); // quotes shown in full
const rail = h('nav', { className: 'hl-rail', ariaLabel: cfg.name }), main = h('section', { className: 'hl-main' });
const layout = h('div', { className: 'hl-layout' }, rail, main);
view.append(layout);
function go(id) { current = id; inDetail = true; list(); main.scrollTop = 0; }

const groupNames = (b) => (GROUPS[filter.group] ? (b.loose ? ['Not from a book'] : GROUPS[filter.group][1](b)) : ['']);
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
const ownerEntry = (b) => entry(b.id, b.thumb ? b.thumb() : window.bookViews.thumb(b), marked(b.title), b.author, b.list.length);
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
    return [head, folded(name) ? null : h('div', { className: 'hl-tree' }, inside.map(ownerEntry))];
  };
  rail.replaceChildren(
    entry('', h('span', { className: 'th all', innerHTML: svg(ICONS[cfg.icon]) }), cfg.all, plural(shown.length, cfg.owner), total),
    h('label', { className: 'hl-groupby' }, 'Group by', select(filter.group, [['', 'Nothing'], ...Object.entries(GROUPS).map(([k, [label]]) => [k, label])], 'Group by', (v) => { filter.group = v; remember(); list(); })),
    ...(GROUPS[filter.group] ? [...groups.keys()].sort((a, b) => a.localeCompare(b)).flatMap(section) : shown.map(ownerEntry)));
}

// One panel per section: tap the name to fold it, or review just this part.
const shut = new Set();
function sections(rows, title) {
  const groups = new Map();
  for (const r of rows) groups.set(title(r), [...(groups.get(title(r)) || []), r]);
  return [...groups].map(([name, inside]) => {
    const key = `${current}|${filter.arrange}|${name}`, open = !shut.has(key) || Boolean(filter.search);
    return h('section', { className: `hl-panel ${filter.arrange === 'type' ? inside[0].h.color : ''}` },
      h('header', {}, h('button', { type: 'button', className: 'hl-fold', ariaExpanded: String(open), onclick: () => { shut[open ? 'add' : 'delete'](key); list(); } },
        h('span', { className: 'hl-arrow', innerHTML: svg(ICONS.chevron) }), h('span', { className: 'hl-sec', textContent: name }), h('small', { textContent: inside.length })),
        act('Review section', () => startReview(inside), 'hl-part')),
      open ? h('div', { className: 'hl-grid' }, inside.map((r) => row(r.book, r.h))) : null);
  });
}
// The sections of the summary; one tap jumps there.
function outline(names) {
  if (names.length < 2) return null;
  const counts = names.reduce((all, n) => all.set(n, (all.get(n) || 0) + 1), new Map());
  return h('nav', { className: 'hl-toc', ariaLabel: 'Sections' }, [...counts].map(([name, n]) => h('button', { type: 'button', onclick: () => {
    const find = () => [...main.querySelectorAll('.hl-sec')].find((x) => x.textContent === name);
    if (!find()) { limit = names.length; list(); }
    find()?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } }, h('span', { textContent: name }), h('small', { textContent: n }))));
}


let limit = 100, drawnFor = '';
// The rows under headings: whatever this page arranges by.
function arranged() {
  const rows = everything(), [, , title, sort, many] = cfg.arrange.find(([k]) => k === filter.arrange);
  // "many" puts a row under each of its names, so something with several tags appears under each.
  const items = many ? rows.flatMap((r) => many(r).map((tag) => ({ ...r, tag }))) : rows;
  if (sort) items.sort(sort);
  const view_ = JSON.stringify([current, filter.search, filter.color, filter.arrange]);
  if (view_ !== drawnFor) { drawnFor = view_; limit = 100; }
  const named = (r) => title(r, current);
  const panels = [outline(items.map(named).filter(Boolean)), ...sections(items.slice(0, limit), named)].filter(Boolean);
  if (items.length > limit) panels.push(act(`Show more (${items.length - limit} left)`, () => { limit += 200; list(); }, 'hl-more'));
  return panels;
}
function row(b, m) {
  const raw = m.text || '';
  // Long passages fold to a few lines; a search shows them whole so the match is visible.
  const big = !m.img && (raw.length > 420 || raw.split('\n').length > 7);
  const clamp = big && !long.has(m.id) && !filter.search;
  const text = m.img ? window.marks.shot(cfg.store?.(b) ?? b.id, m) : raw ? h('blockquote', { className: clamp ? 'clamp' : '' }, marked(raw)) : null;
  const flip = () => { selected[selected.has(m.id) ? 'delete' : 'add'](m.id); list(); };
  const node = h('article', { className: `hl-card hl-row ${m.color}${selected.has(m.id) ? ' selected' : ''}${focused === m.id ? ' focused' : ''}`, title: date(m.at), tabIndex: 0 },
    h('header', {}, h('span', { className: 'hl-kind', textContent: cfg.kind(m) }),
      current || filter.arrange === cfg.arrange[0][0] && cfg.ownerFirst ? null : h('button', { type: 'button', className: 'hl-from', textContent: b.title, onclick: () => go(b.id) }),
      picking ? h('input', { type: 'checkbox', checked: selected.has(m.id), ariaLabel: 'Select', onchange: flip }) : cfg.pageButton(b, m)),
    m.title ? h('strong', {}, marked(m.title)) : null, text,
    big && !filter.search ? act(clamp ? 'Show more' : 'Show less', () => { long[clamp ? 'add' : 'delete'](m.id); list(); }, 'hl-more') : null,
    m.note ? h('p', { className: 'hl-note' }, marked(m.note)) : null,
    picking ? null : h('div', { className: 'hl-btns' }, cfg.buttons(b, m).map(([glyph, label, run, extra]) => icon(glyph, label, run, extra))));
  // Click selects (ticks while selecting), double-click opens, right-click shows every action.
  const inner = (e) => e.target.closest('button, input, a');
  const focus = () => {
    focused = m.id;
    for (const n of main.querySelectorAll('.hl-card.focused')) n.classList.remove('focused');
    node.classList.add('focused');
  };
  node.onclick = (e) => { if (inner(e)) return; if (picking) flip(); else focus(); };
  node.ondblclick = (e) => { if (inner(e) || picking) return; getSelection().removeAllRanges(); cfg.open(b, m); };
  node.onkeydown = (e) => { if (e.key === 'Enter' && e.target === node) { e.preventDefault(); if (picking) flip(); else cfg.open(b, m); } };
  node.oncontextmenu = (e) => { if (!picking) focus(); menu(e, b, m); };
  return node;
}
function menu(e, b, m, close) {
  const before = close || (() => {});
  cfg.menu(e, b, m, before, [!current && [`Show this ${cfg.owner}`, () => { before(); go(b.id); }],
    !close && ['Select', () => { picking = true; selected.add(m.id); list(); }, { icon: 'check' }]]);
}

/* ---------- review: one at a time ---------- */
const review = h('dialog', { className: `hl-review ${cfg.reviewClass || ''}`, ariaLabel: `Review ${cfg.noun}s`, tabIndex: -1 });
view.after(review);
let deck = [], at = 0, flipped = false;
const shuffle = () => { for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; } };
const tool = (glyph, label, onclick, className = '', text = '') => h('button', { type: 'button', className, title: label, ariaLabel: label, onclick, innerHTML: `${svg(ICONS[glyph])}${text ? `<span>${text}</span>` : ''}` });
const hasBack = (m) => Boolean(cfg.flip && m.note);
function deal(step = 0) {
  const { book: b, h: m } = deck[at];
  const close = () => review.close();
  const length = (t) => (t.length > 420 ? 'long' : t.length > 160 ? 'medium' : '');
  const bar = h('i');
  bar.style.width = `${((at + 1) / deck.length) * 100}%`;
  const slide = h('div', { className: `hl-slide${step ? (step > 0 ? ' from-right' : ' from-left') : ''}` }, flipped
    ? h('blockquote', { textContent: m.note, className: length(m.note) })
    : [m.title ? h('h4', { textContent: m.title }) : null,
      m.img ? window.marks.shot(cfg.store?.(b) ?? b.id, m) : m.text ? h('blockquote', { textContent: m.text, className: length(m.text) }) : null,
      m.note && !cfg.flip ? h('p', { className: 'hl-note', textContent: m.note }) : null]);
  if (hasBack(m)) slide.onclick = turnOver;
  slide.ondblclick = () => { if (!cfg.jump || cfg.flip) return; getSelection().removeAllRanges(); close(); cfg.jump(b, m); };
  slide.oncontextmenu = (e) => menu(e, b, m, close);
  const arrow = (label, by) => { const n = tool('chevron', label, () => turn(by), `arrow${by < 0 ? ' back' : ''}`); n.disabled = deck.length < 2; return n; };
  review.style.setProperty('--c', HEX[m.color] && !cfg.flip ? HEX[m.color] : 'var(--accent)');
  review.replaceChildren(
    h('div', { className: 'hl-progress' }, bar),
    h('header', {}, h('span', { className: 'hl-tag', textContent: flipped ? 'Back' : cfg.kind(m) }), h('small', { textContent: `${at + 1} / ${deck.length}` }),
      tool('shuffle', 'Shuffle', () => { shuffle(); at = 0; flipped = false; deal(1); }, 'quiet'), tool('close', 'Close (Esc)', close, 'quiet')),
    slide,
    h('div', { className: 'hl-source' }, b.thumb ? b.thumb() : window.bookViews.thumb(b), h('div', {}, h('strong', { textContent: b.title }), h('small', { textContent: cfg.where(b, m) }))),
    h('footer', {}, arrow('Previous', -1),
      h('div', { className: 'hl-actions' }, tool('copy', 'Copy', async (e) => { const label = e.currentTarget.querySelector('span'); await cfg.copyOne(b, m); label.textContent = 'Copied'; }, '', 'Copy'),
        hasBack(m) ? tool('open', 'Flip (Space)', turnOver, 'primary', flipped ? 'Show front' : 'Flip') : null,
        cfg.reviewButtons?.(b, m, close, tool)),
      arrow('Next', 1)));
  review.focus(); // the old buttons are gone; keeps the arrow keys working
}
function turnOver() { flipped = !flipped; deal(); }
const turn = (step) => { if (deck.length < 2) return; at = (at + step + deck.length) % deck.length; flipped = false; deal(step); };
// Shuffled from the toolbar and sections; in list order when a row is opened.
function startReview(part, start) {
  deck = Array.isArray(part) ? [...part] : everything();
  if (!deck.length) return;
  if (start === undefined) shuffle();
  at = start || 0;
  flipped = false;
  if (!review.open) review.showModal();
  deal();
}
review.onkeydown = (e) => {
  e.stopPropagation();
  if (e.key === 'ArrowLeft') turn(-1);
  else if (e.key === 'ArrowRight') turn(1);
  else if (e.key === ' ' && e.target === review) { e.preventDefault(); if (hasBack(deck[at].h)) turnOver(); else turn(1); }
};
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
// A toolbar button that drops the app's own menu under itself.
function menuButton(label, title, items, { glyph, className = '' } = {}) {
  const n = h('button', { type: 'button', className: `hl-btn ${className}`, title, ariaLabel: title, ariaHasPopup: 'menu',
    innerHTML: `${glyph ? svg(ICONS[glyph]) : ''}<span></span>${label ? svg('M7 10l5 5 5-5') : ''}` });
  n.querySelector('span').textContent = label;
  n.onclick = () => { const r = n.getBoundingClientRect(); window.ux.openMenu(r.left, r.bottom + 6, items(), document.body); };
  return n;
}
const sorts = () => ({ recent: [cfg.recent, (a, b) => newest(b) - newest(a)], title: ['Title', (a, b) => a.title.localeCompare(b.title)],
  author: ['Author', (a, b) => (a.author || '').localeCompare(b.author || '')], count: [`Most ${cfg.noun}s`, (a, b) => b.all.length - a.all.length] });
const newest = (b) => Math.max(0, ...b.all.map((m) => m.at));
function heading() {
  const b = current && shown.find((x) => x.id === current), rows = everything();
  const more = menuButton('', 'More actions', () => [
    ['Select', () => { picking = true; list(); }, { icon: 'check' }],
    ['Copy all', () => cfg.copy(rows), { icon: 'copy' }],
    ['Export all', () => cfg.save(rows), { icon: 'down' }],
    ...(cfg.more?.(list) || [])], { glyph: 'more', className: 'round' });
  const chips = cfg.colors ? h('div', { className: 'hl-chips', role: 'group', ariaLabel: 'Color' }, [['All colors', ''], ...hl.COLORS].filter(([, c]) => !b || !c || filter.color === c || b.all.some((m) => m.color === c)).map(([label, c]) =>
    h('button', { type: 'button', className: `${c ? `hl-dot ${c}` : 'all'}${filter.color === c ? ' on' : ''}`, title: label, ariaLabel: label, ariaPressed: String(filter.color === c), textContent: `${c ? label : 'All'}${b ? ` ${b.all.filter((m) => !c || m.color === c).length}` : ''}`,
      onclick: () => { filter.color = c; remember(); list(); } }))) : null;
  const picks = chosen(), stop = () => { picking = false; selected.clear(); list(); };
  const SORTS = sorts();
  return h('header', { className: 'hl-head' },
    act(`‹ ${cfg.owners}`, () => { inDetail = false; list(); }, 'hl-back'),
    h('div', { className: 'hl-title' }, b ? (b.thumb ? b.thumb() : window.bookViews.thumb(b)) : null,
      h('div', {}, h('h3', { textContent: b ? b.title : filter.search ? 'Search results' : cfg.all }),
        h('p', { textContent: [b?.author, plural(rows.length, cfg.noun)].filter(Boolean).join(' · ') }))),
    h('div', { className: 'hl-tools' }, ...(picking
      ? [h('strong', { textContent: `${picks.length} selected` }), act('All', () => { for (const r of rows) selected.add(r.h.id); list(); }),
        picks.length ? [act('Copy', () => cfg.copy(picks)), act('Export', () => cfg.save(picks)), cfg.bulk(picks, menuButton), act('Delete', () => { picking = false; selected.clear(); cfg.remove(picks); }, 'danger')] : null,
        h('span', { className: 'spacer' }), act('Done', stop, 'primary')]
      : [chips, cfg.tools?.(), h('span', { className: 'spacer' }),
        h('div', { className: 'hl-seg', role: 'group', ariaLabel: `Arrange ${cfg.noun}s` }, cfg.arrange.map(([v, text]) =>
          h('button', { type: 'button', textContent: text, ariaPressed: String(filter.arrange === v), className: filter.arrange === v ? 'on' : '', onclick: () => { filter.arrange = v; remember(); list(); } }))),
        b ? null : menuButton((SORTS[filter.sort] || SORTS.recent)[0], 'Sort', () => Object.entries(SORTS).map(([k, [label]]) => [label, () => { filter.sort = k; remember(); list(); }, { on: filter.sort === k, icon: 'sort' }])),
        more, h('button', { type: 'button', className: 'hl-btn primary', title: 'Review one at a time', innerHTML: `${svg(ICONS.play)}<span>Review</span>`, onclick: () => startReview() })])));
}
function list() {
  const q = filter.search, all = cfg.items().filter((b) => b.all.length);
  const SORTS = sorts();
  shown = all.map((b) => {
    const about = `${b.title} ${b.author || ''}`;
    return { ...b, list: b.all.filter((m) => (!filter.color || !cfg.colors || m.color === filter.color) && (!q || matches(`${about} ${cfg.text(m)}`))).sort(cfg.order) };
  }).filter((b) => b.list.length).sort((SORTS[filter.sort] || SORTS.recent)[1]);
  if (current && !shown.some((b) => b.id === current)) current = '';
  const ids = new Set(everything().map((r) => r.h.id));
  for (const id of selected) if (!ids.has(id)) selected.delete(id);
  const total = all.reduce((n, b) => n + b.all.length, 0);
  if (!view.hidden) $('#viewSub').textContent = `${plural(total, cfg.noun)} · ${plural(all.length, cfg.owner)}`;
  const rows = arranged();
  layout.classList.toggle('detail', inDetail || Boolean(q));
  paintRail();
  main.classList.add('reading');
  main.replaceChildren(heading(), rows.length ? h('div', { className: 'hl-cards' }, rows)
    : h('p', { className: 'muted hl-empty', textContent: total ? `No ${cfg.noun}s match.` : cfg.empty }));
}
let typing = 0;
search.oninput = () => { clearTimeout(typing); typing = setTimeout(() => { filter.search = search.value.trim().toLowerCase(); current = ''; list(); }, 180); };
search.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Escape') { search.value = ''; search.oninput(); search.blur(); } };
addEventListener('keydown', (e) => {
  if (e.key !== '/' || view.hidden || !$('#reader').hidden || e.target.matches?.('input, textarea')) return;
  e.preventDefault(); e.stopImmediatePropagation(); search.focus();
}, true);
// Redraws on changes.
function draw() {
  if (view.hidden) return;
  list();
}
for (const type of cfg.events) addEventListener(type, () => queueMicrotask(draw));
document.addEventListener('rendered', draw);
return { view, show, draw, review: startReview, rows: everything };
}
