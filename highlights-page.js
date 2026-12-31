// Every highlight of every book, in the shared list view. The book is the single source of truth.
import { createListPage, h, act, HEX } from './listview.js';
const lib = window.lib, api = window.api, hl = window.highlights;

const quote = (rows) => rows.map((r) => `**${hl.NAMES[r.h.color]}**\n\n> ${r.h.text || '[Snippet]'}\n\n${r.h.note ? `${r.h.note}\n\n` : ''}— ${r.book.title}, p. ${r.h.page}`).join('\n\n');
const copy = async (rows) => { await navigator.clipboard.writeText(quote(rows)); window.shelf.toast(rows.length === 1 ? 'Copied' : `${rows.length} highlights copied`); };
function save(rows) {
  const url = URL.createObjectURL(new Blob([quote(rows)], { type: 'text/markdown' }));
  h('a', { href: url, download: 'highlights.md' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

const place = (a, b) => a.page - b.page || (a.rects[0]?.[1] || 0) - (b.rects[0]?.[1] || 0);
const copyOne = (b, m) => (m.img ? hl.copyImage(m, b.id) : copy([{ book: b, h: m }]));
const open = (b, m) => hl.show(b.id, m);
const from = (p) => Math.floor((p - 1) / 25) * 25 + 1;
const tags = (r) => { const found = (r.h.note || '').match(/#[\p{L}\p{N}_-]+/gu) || []; return found.length ? [...new Set(found.map((t) => t.toLowerCase()))] : ['No tag']; };

function renameTypes(redraw) {
  const inputs = hl.COLORS.map(([name, color]) => [color, h('input', { value: name, maxLength: 30, ariaLabel: name })]);
  const box = h('dialog', { className: 'hl-types', ariaLabel: 'Rename highlight types', onclose: () => box.remove(), onkeydown: (e) => e.stopPropagation() },
    h('h3', { textContent: 'Highlight types' }), inputs.map(([color, input]) => h('label', {}, h('span', { className: `hl-dot ${color}` }), input)),
    h('footer', {}, act('Cancel', () => box.close()), act('Save', () => { hl.rename(Object.fromEntries(inputs.map(([c, i]) => [c, i.value.trim()]))); box.close(); redraw(); }, 'primary')));
  page.view.after(box);
  box.showModal();
}

const page = createListPage({
  id: 'highlightsPage', searchId: 'hlSearch', button: 'highlightsBtn', page: 'highlights', prefs: 'bookslibrary.hlView', group: 'category',
  name: 'Highlights', hint: 'Highlights from all books', icon: 'mark', noun: 'highlight', owner: 'book', owners: 'Books', all: 'All highlights',
  search: 'Search all highlights, notes, books', recent: 'Recently highlighted', colors: true, ownerFirst: true,
  empty: 'No highlights yet. In a book, select text or a rectangle to highlight it.',
  events: ['highlights-changed', 'meta-synced', 'highlights-open'], shown: () => api.pull(3000),
  // Highlights of anything in the Trash are hidden until it is restored.
  items: () => lib.state.files.map((file) => { const b = lib.book(file); return { ...b, id: file.id, file, all: b.highlights || [] }; }),
  order: place,
  text: (m) => `${m.text} ${m.note || ''}`,
  kind: (m) => hl.NAMES[m.color],
  arrange: [
    ['book', 'Chapter', (r, current) => [current ? '' : r.book.title, r.h.chapter || `Pages ${from(r.h.page)}–${from(r.h.page) + 24}`].filter(Boolean).join(' · ')],
    ['type', 'Type', (r) => hl.NAMES[r.h.color], (a, b) => hl.COLORS.findIndex((c) => c[1] === a.h.color) - hl.COLORS.findIndex((c) => c[1] === b.h.color)],
    ['date', 'Date', (r) => new Date(r.h.at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), (a, b) => b.h.at - a.h.at],
    ['tag', '#Tag', (r) => r.tag, (a, b) => a.tag.localeCompare(b.tag), tags]
  ],
  pageButton: (b, m) => h('button', { type: 'button', className: 'hl-page', textContent: `p. ${m.page}`, ariaLabel: `Open page ${m.page}`, onclick: () => open(b, m) }),
  buttons: (b, m) => [['copy', 'Copy', () => copyOne(b, m)], ['trash', 'Delete', () => hl.remove([{ bookId: b.id, h: m }]), 'danger']],
  open, jump: open, copy, save, copyOne,
  remove: (rows) => hl.remove(rows),
  menu: (e, b, m, before, extra) => hl.popup(e, hl.menu(b.id, m, { open: () => { before(); open(b, m); }, copy: () => copyOne(b, m), extra })),
  bulk: (picks, menuButton) => menuButton('Color', 'Change color', () => hl.COLORS.map(([label, color]) => [label, () => {
    for (const id of new Set(picks.map((r) => r.bookId))) hl.patch(id, picks.filter((r) => r.bookId === id).map((r) => r.h.id), { color });
  }, { color: HEX[color] }])),
  more: (redraw) => [['Rename types', () => renameTypes(redraw), { icon: 'edit' }]],
  where: (b, m) => [!b.title.includes(b.author) && b.author, `Page ${m.page}`].filter(Boolean).join(' · '),
  reviewButtons: (b, m, close, tool) => tool('open', 'Open in book', () => { close(); open(b, m); }, 'primary', 'Open in book')
});
