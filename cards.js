// Cards: anything you paste, drop or send from a book, as flashcards in decks, in the same list view as Highlights.
// They are kept like highlights, under one reserved id, so storage, pictures and sync are the same code (marks.js).
import { createListPage, h, act } from './listview.js';
const hl = window.highlights;
const $ = (s) => document.querySelector(s);
const ID = '_cards';
const all = () => window.marks.of(ID);
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const toast = (...a) => window.shelf.toast(...a);

/* ---------- saving ---------- */
function change(edit) {
  window.marks.set(ID, edit(all()));
  page.draw();
}
// The fields marks.js and the Drive file expect are filled in here; "chapter" is the deck, so the file is grouped by it.
const record = (values) => ({ id: uid(), at: Date.now(), page: 0, rects: [], color: hl.COLORS[0][1], title: '', text: '', note: '', deck: '', tags: [], source: '', ...values });
const filed = (c) => ({ ...c, chapter: c.deck || 'Unsorted' });
function add(values) {
  const card = filed(record({ ...values }));
  change((list) => [...list, card]);
  toast('Card added', ['Edit', () => editor(all().find((c) => c.id === card.id))]);
}
const patch = (id, values) => change((list) => list.map((c) => (c.id === id ? filed({ ...c, ...values }) : c)));
function remove(gone) {
  const ids = new Set(gone.map((c) => c.id));
  change((list) => list.filter((c) => !ids.has(c.id)));
  toast(gone.length === 1 ? 'Card deleted' : `${gone.length} cards deleted`, ['Undo', () => change((list) => [...list.filter((c) => !ids.has(c.id)), ...gone])]);
}

/* ---------- pictures and pasted things ---------- */
// Big enough to read a page of text, small enough to sync.
async function shrink(blob) {
  const bitmap = await createImageBitmap(blob), k = Math.min(1, 1600 / bitmap.width, 2000 / bitmap.height);
  const canvas = h('canvas', { width: Math.max(1, Math.round(bitmap.width * k)), height: Math.max(1, Math.round(bitmap.height * k)) });
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const webp = canvas.toDataURL('image/webp', 0.8);
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.85); // Safari cannot write WebP
}
async function take(files, text = '') {
  let taken = 0;
  for (const file of files) {
    try {
      if (file.type.startsWith('image/')) { add({ image: await shrink(file) }); taken++; }
      else if (file.type.startsWith('text/') || /\.(txt|md)$/i.test(file.name || '')) { add({ title: (file.name || '').replace(/\.\w+$/, ''), text: (await file.text()).slice(0, 10000) }); taken++; }
    } catch { toast('That file could not be read'); }
  }
  if (!taken && text.trim()) { add({ text: text.trim().slice(0, 10000) }); taken++; }
  if (!taken) toast('Only pictures and text can become cards');
}
async function pasteButton() {
  try {
    const items = await navigator.clipboard.read(), files = [];
    let text = '';
    for (const item of items) {
      const image = item.types.find((t) => t.startsWith('image/'));
      if (image) files.push(await item.getType(image));
      else if (item.types.includes('text/plain')) text += await (await item.getType('text/plain')).text();
    }
    await take(files, text);
  } catch { toast('Press Ctrl+V to paste'); }
}
const picker = h('input', { type: 'file', multiple: true, accept: 'image/*,.txt,.md', hidden: true, onchange: () => { take([...picker.files]); picker.value = ''; } });
document.body.append(picker);
document.addEventListener('paste', (e) => {
  if (page.view.hidden || !$('#reader').hidden || $('dialog[open]') || e.target.matches?.('input, textarea')) return;
  e.preventDefault();
  take([...e.clipboardData.files], e.clipboardData.getData('text/plain'));
});
const takeDrops = (view) => {
view.ondragstart = (e) => e.preventDefault(); // dragging a card's own picture is not a new card
view.ondragover = (e) => { e.preventDefault(); e.stopPropagation(); };
view.ondrop = (e) => { e.preventDefault(); e.stopPropagation(); take([...e.dataTransfer.files], e.dataTransfer.getData('text/plain')); };
};

/* ---------- from a book ---------- */
const bookTitle = (id) => { const f = window.lib.state.files.find((x) => x.id === id); return f ? window.lib.book(f).title : ''; };
// Where a card came from. The card itself stays free to edit: unlike a highlight, the book is not its source of truth.
const source = (bookId, p) => ({ from: bookId, fromPage: p, source: [bookTitle(bookId), `p. ${p}`].filter(Boolean).join(' · ') });
async function fromHighlight(bookId, m) {
  const image = m.img ? await window.marks.image(bookId, m) : '';
  if (m.img && !image) return toast('The picture is not on this device yet. Try again when online.');
  add({ deck: '', ...(image ? { image } : { text: m.text }), note: m.note || '', ...source(bookId, m.page) });
}
function fromPage(page) {
  const image = hl.snapshot(page);
  if (!image) return toast('This page is still loading. Try again.');
  add({ deck: '', image, ...source(window.reader.book().id, page) });
}
const fromText = (text, page) => add({ deck: '', text, ...source(window.reader.book().id, page) });
window.cards = { show: () => page.show(), add, fromHighlight, fromPage, fromText };

/* ---------- write and edit ---------- */
const tagList = (text) => [...new Set(text.split(/[,#]/).map((t) => t.trim()).filter(Boolean))];
const decks = () => [...new Set(all().map((c) => c.deck).filter(Boolean))].sort((a, b) => a.localeCompare(b));
function editor(card) {
  let image = '', drop = false;
  const field = (tag, value, label, props = {}) => h(tag, { value: value || '', placeholder: label, ariaLabel: label, ...props });
  const title = field('input', card?.title, 'Title (optional)', { maxLength: 200 });
  const text = field('textarea', card?.text, 'Front: text, or paste a picture here', { rows: 5, maxLength: 10000 });
  const back = field('textarea', card?.note, 'Back: answer or notes (optional)', { rows: 3, maxLength: 5000 });
  const deck = field('input', card ? card.deck : '', 'Deck', { maxLength: 60 });
  deck.setAttribute('list', 'cd-decks');
  const tags = field('input', card?.tags.join(', '), 'Tags, separated by commas', { maxLength: 200 });
  const preview = h('div', { className: 'cd-preview' });
  const paint = () => preview.replaceChildren(...(image ? [h('img', { src: image, alt: '' })] : card?.img && !drop ? [window.marks.shot(ID, card, 'cd-shot')] : []),
    ...(image || (card?.img && !drop) ? [h('button', { type: 'button', className: 'cd-btn', textContent: 'Remove picture', onclick: () => { image = ''; drop = true; paint(); } })] : []));
  paint();
  const save = async () => {
    const values = { title: title.value.trim(), text: text.value.trim(), note: back.value.trim(), deck: deck.value.trim(), tags: tagList(tags.value) };
    const keeps = image || (card?.img && !drop);
    if (!values.text && !values.title && !keeps) return text.focus();
    box.close();
    if (card && !image && !drop) return patch(card.id, values);
    if (!card) return add({ ...values, ...(image ? { image } : {}) });
    // A new picture needs a new id: a synced picture is never overwritten.
    const { id, img, ...rest } = card;
    change((list) => [...list.filter((c) => c.id !== id), filed(record({ ...rest, ...values, id: uid(), at: card.at, ...(image ? { image } : {}) }))]);
  };
  const box = h('dialog', { className: 'cd-editor', ariaLabel: card ? 'Edit card' : 'New card', onclose: () => box.remove(), onkeydown: (e) => { e.stopPropagation(); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save(); },
    onpaste: async (e) => { const file = [...e.clipboardData.files].find((f) => f.type.startsWith('image/')); if (!file) return; e.preventDefault(); image = await shrink(file); paint(); } },
    h('h3', { textContent: card ? 'Edit card' : 'New card' }), title, text, preview, back,
    h('div', { className: 'cd-row' }, deck, tags, h('datalist', { id: 'cd-decks' }, decks().map((d) => h('option', { value: d })))),
    h('footer', {}, h('button', { type: 'button', className: 'cd-btn', textContent: 'Cancel', onclick: () => box.close() }), h('button', { type: 'button', className: 'cd-btn primary', textContent: 'Save', onclick: save })));
  page.view.after(box);
  box.showModal();
  text.focus();
}

/* ---------- the page ---------- */
// The sources on the left: the book or document a card came from, or "Added by you".
function sources() {
  const files = window.lib.state.files.map((file) => ({ ...window.lib.book(file), id: file.id, file }));
  const byId = new Map(files.map((b) => [b.id, b])), byTitle = new Map(files.map((b) => [b.title, b]));
  const groups = new Map();
  for (const card of all()) {
    const old = /^(?:(.*?) · )?p\. (\d+)$/.exec(card.source || ''); // cards made before the book id was kept
    const title = old ? old[1] || '' : card.source || '';
    const book = byId.get(card.from) || byTitle.get(title);
    const key = book ? book.id : title || '_added';
    if (!groups.has(key)) groups.set(key, { ...(book || { loose: true, title: title || 'Added by you', thumb: () => h('span', { className: 'th all', textContent: '✎' }) }), id: key, all: [] });
    groups.get(key).all.push({ ...card, pageNo: card.fromPage || Number(old?.[2]) || 0 });
  }
  return [...groups.values()];
}
// Rows carry display fields; actions work on the stored card.
const stored = (m) => all().find((c) => c.id === m.id);
const quote = (rows) => rows.map(({ book, h: m }) => `${m.title ? `**${m.title}**\n\n` : ''}> ${m.text || '[Picture]'}\n\n${m.note ? `${m.note}\n\n` : ''}— ${book.title}${m.pageNo ? `, p. ${m.pageNo}` : ''}`).join('\n\n');
const copy = async (rows) => { await navigator.clipboard.writeText(quote(rows)); toast(rows.length === 1 ? 'Copied' : `${rows.length} cards copied`); };
function save(rows) {
  const url = URL.createObjectURL(new Blob([quote(rows)], { type: 'text/markdown' }));
  h('a', { href: url, download: 'cards.md' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
const copyOne = (b, m) => (m.img ? hl.copyImage(m, ID) : copy([{ book: b, h: m }]));
const jump = (b, m) => window.lib.open(b.id, m.pageNo);
const deckName = (m) => m.deck || 'Unsorted';
const tagsOf = (r) => (r.h.tags?.length ? r.h.tags.map((t) => `#${t}`) : ['No tag']);
const moveAll = (cards, deck) => { const ids = new Set(cards.map((c) => c.id)); change((list) => list.map((c) => (ids.has(c.id) ? filed({ ...c, deck }) : c))); };
const deckMenu = (cards, on) => [...['', ...decks()].map((d) => [d || 'Unsorted', () => moveAll(cards, d), { on: on === d, icon: 'folder' }]),
  ['New deck…', async () => { const name = await window.ux.ask('New deck'); if (name) moveAll(cards, name); }, { icon: 'plus' }]];

const page = createListPage({
  id: 'cardsPage', searchId: 'cdSearch', button: 'cardsBtn', page: 'cards', prefs: 'bookslibrary.cardsView', group: '',
  name: 'Cards', hint: 'Your cards: snippets and flashcards', icon: 'mark', noun: 'card', owner: 'source', owners: 'Sources', all: 'All cards',
  search: 'Search cards, decks, tags', recent: 'Recently added', flip: true, reviewClass: 'cd-review',
  empty: 'No cards yet. Paste with Ctrl+V, drop pictures here, or right-click a page in a book and choose "Add page to Cards".',
  events: ['marks-synced', 'meta-synced'], shown: () => window.marks.sync(),
  items: sources, store: () => ID,
  order: (a, b) => b.at - a.at,
  text: (m) => [m.title, m.text, m.note, m.deck, m.source, ...(m.tags || [])].join(' '),
  kind: deckName,
  arrange: [
    ['deck', 'Deck', (r) => deckName(r.h), (a, b) => deckName(a.h).localeCompare(deckName(b.h))],
    ['source', 'Source', (r) => r.book.title, (a, b) => a.book.title.localeCompare(b.book.title)],
    ['date', 'Date', (r) => new Date(r.h.at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), (a, b) => b.h.at - a.h.at],
    ['tag', '#Tag', (r) => r.tag, (a, b) => a.tag.localeCompare(b.tag), tagsOf]
  ],
  pageButton: (b, m) => (b.file && m.pageNo ? h('button', { type: 'button', className: 'hl-page', textContent: `p. ${m.pageNo}`, ariaLabel: `Open page ${m.pageNo}`, onclick: () => jump(b, m) }) : null),
  buttons: (b, m) => [['copy', 'Copy', () => copyOne(b, m)], ['edit', 'Edit', () => editor(stored(m))], ['trash', 'Delete', () => remove([stored(m)]), 'danger']],
  open: (b, m) => { const rows = page.rows(); page.review(rows, Math.max(0, rows.findIndex((r) => r.h.id === m.id))); },
  copy, save, copyOne,
  remove: (rows) => remove(rows.map((r) => stored(r.h))),
  menu: (e, b, m, before, extra) => hl.popup(e, [m.title || 'Card',
    b.file && m.pageNo && ['Open in book', () => { before(); jump(b, m); }, { icon: 'open' }],
    ['Edit', () => { before(); editor(stored(m)); }, { icon: 'edit' }],
    ['Move to deck', deckMenu([stored(m)], m.deck), { icon: 'folder' }],
    ['Copy', () => copyOne(b, m), { icon: 'copy' }],
    ...extra, '-', ['Delete card', () => { before(); remove([stored(m)]); }, { danger: true, icon: 'trash' }]].filter(Boolean)),
  bulk: (picks, menuButton) => menuButton('Move to deck', 'Move to deck', () => deckMenu(picks.map((r) => stored(r.h)))),
  tools: () => [act('+ New card', () => editor()), act('Paste', pasteButton), act('Add files', () => picker.click())],
  where: (b, m) => [b.author, m.pageNo && `Page ${m.pageNo}`].filter(Boolean).join(' · '),
  reviewButtons: (b, m, close, tool) => tool('edit', 'Edit', () => { close(); editor(stored(m)); }, '', 'Edit')
});
takeDrops(page.view);
