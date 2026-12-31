// Duplicates: the same book twice in Drive, its Trash, or this computer's library folder, and what to do about it.
const api = window.api, lib = window.lib, mirror = window.desktop?.mirror;
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const size = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.ceil((b || 0) / 1024)} KB`);
const plural = (n, word) => `${n} ${n === 1 ? word : word.replace(/y$/, 'ie') + 's'}`;

const copies = () => {
  const cached = api.cachedLibrary();
  if (!cached) return [];
  return [...cached.files.map((f) => ({ ...f, trashed: false })), ...(cached.trash || []).map((f) => ({ ...f, trashed: true }))].map((f) => ({ ...f, book: lib.book(f) }));
};
const groupBy = (list, key) => {
  const map = new Map();
  for (const x of list) { const k = key(x); if (k) map.set(k, [...(map.get(k) || []), x]); }
  return [...map.values()].filter((g) => g.length > 1);
};
// The copy worth keeping: not in Trash, then the one carrying your reading, then the older and cleaner one.
const worth = ({ trashed, name, book: b }) => (trashed ? -1e9 : 0) + (b.highlights?.length || 0) * 100 + (b.bookmarks?.length || 0) * 50
  + (b.page > 1 ? 200 : 0) + (b.lastOpened ? 100 : 0) + (b.named ? 20 : 0) + (b.tags?.length || 0) * 10 + (b.category ? 5 : 0) + (b.author ? 5 : 0) - (/oceanofpdf|copy|\(\d\)/i.test(name) ? 3 : 0);
const rank = (g) => [...g].sort((a, b) => worth(b) - worth(a) || (a.created || 0) - (b.created || 0));
const exact = () => groupBy(copies(), (f) => f.md5).map(rank);
const likely = () => groupBy(copies().filter((f) => !f.trashed), (f) => api.titleKey(f.name)).filter((g) => new Set(g.map((f) => f.md5)).size > 1).map(rank);
const count = () => exact().length;

// Before a copy goes, what you did in it moves to the one that stays.
function merge(keep, others) {
  if (keep.trashed) return;
  const b = lib.book(keep), changes = {};
  const union = (field, key) => {
    const all = new Map([...others.flatMap((o) => o.book[field] || []), ...(b[field] || [])].map((x) => [key(x), x]));
    if (all.size > (b[field]?.length || 0)) changes[field] = [...all.values()];
  };
  union('tags', (x) => x); union('bookmarks', (x) => x.page); union('highlights', (x) => x.id);
  if (!b.favorite && others.some((o) => o.book.favorite)) changes.favorite = true;
  const read = others.map((o) => o.book).sort((x, y) => (y.lastOpened || 0) - (x.lastOpened || 0))[0];
  if (read && b.page <= 1 && read.page > 1) Object.assign(changes, { page: read.page, pos: read.pos, pages: read.pages, lastOpened: read.lastOpened });
  for (const field of ['author', 'category']) { const v = !b[field] && others.find((o) => o.book[field])?.book[field]; if (v) changes[field] = v; }
  const status = b.status === 'unread' && others.find((o) => o.book.status !== 'unread')?.book.status;
  if (status) changes.status = status;
  if (changes.highlights) { window.marks.set(keep.id, changes.highlights); delete changes.highlights; }
  if (Object.keys(changes).length) lib.update(keep.id, changes);
}
const checked = (r) => { if (r.failed.length) throw new Error(`${plural(r.failed.length, 'copy')} could not be changed: ${r.failed[0].error}`); };
// sets: [{ keep, others }]. Moves the others to Trash, and deletes them for good when asked.
async function clear(sets, forever) {
  const others = sets.flatMap((s) => s.others);
  if (forever && !await window.sure(`Delete ${plural(others.length, 'extra copy')} forever?\nThe copy you keep is not touched. This cannot be undone.`)) return false;
  for (const s of sets) merge(s.keep, s.others);
  const live = others.filter((o) => !o.trashed).map((o) => o.id);
  if (live.length) checked(await api.trash(live, true));
  if (forever) checked(await api.purge(others.map((o) => o.id)));
  window.log('INFO', 'audit', `Duplicates: ${others.length} ${forever ? 'deleted' : 'moved to Trash'}`);
  dispatchEvent(new Event('drive-changed'));
  return true;
}

const button = (text, onclick, kind = '') => el('button', { type: 'button', textContent: text, onclick, className: kind });
let dialog = null;
async function open() {
  if (!dialog) {
    dialog = el('dialog', { className: 'dupes' });
    dialog.onclose = () => { dialog.remove(); dialog = null; };
    document.body.append(dialog);
    dialog.showModal();
  }
  const run = (job) => async (e) => {
    const buttons = dialog.querySelectorAll('button');
    buttons.forEach((b) => { b.disabled = true; });
    e.target.textContent = 'Working…';
    try { await job(); } catch (err) { await window.tell(`Could not clear the duplicates.\n${err.message}`); }
    if (dialog) open();
  };
  dialog.replaceChildren(el('div', { className: 'body', textContent: 'Looking for duplicates…' }));
  const same = exact(), alike = likely();
  const extras = mirror?.extras ? await mirror.extras().catch(() => []) : [];
  if (!dialog) return;
  const have = new Set(copies().map((f) => f.md5)), seen = new Set();
  // A file of yours in the folder is surplus when Drive has the same content, or it repeats another.
  const surplus = extras.filter((x) => have.has(x.md5) || seen.has(x.md5) || !seen.add(x.md5));

  const where = (f) => (f.trashed ? 'In Trash' : mirror ? 'On Drive and in the library folder' : 'On Drive');
  const state = ({ book: b }) => [b.page > 1 ? `page ${b.page}` : 'not started', b.highlights?.length ? plural(b.highlights.length, 'highlight') : '', b.bookmarks?.length ? plural(b.bookmarks.length, 'bookmark') : ''].filter(Boolean).join(' · ');
  const row = (f, lead, badge) => el('label', { className: 'copy' }, ...(lead ? [lead] : []),
    el('div', {}, el('strong', { textContent: f.name }), el('small', { textContent: `${where(f)} · ${size(f.size)} · ${state(f)}` })), ...(badge ? [el('span', { className: 'badge', textContent: badge })] : []));
  const chosen = same.map((g) => ({ keep: g[0], others: g.slice(1) }));
  const exactSet = (g, i) => el('div', { className: 'set' }, ...g.map((f, n) => row(f, el('input', { type: 'radio', name: `keep${i}`, checked: n === 0, title: 'Keep this one', onchange: () => { chosen[i].keep = f; chosen[i].others = g.filter((x) => x !== f); } }), n === 0 ? 'Recommended keep' : '')),
    el('div', { className: 'acts' }, button('Delete the others forever', run(() => clear([chosen[i]], true)), 'risk'),
      ...(chosen[i].others.some((o) => !o.trashed) ? [button('Move the others to Trash', run(() => clear([chosen[i]], false)), 'yes')] : [])));
  const likelySet = (g) => el('div', { className: 'set' }, ...g.map((f, n) => {
    const line = row(f, null, n === 0 ? 'Suggested keep' : '');
    line.append(button('Move to Trash', run(() => clear([{ keep: g.find((x) => x !== f), others: [f] }], false))));
    return line;
  }));
  const trashAll = chosen.filter((s) => s.others.some((o) => !o.trashed));
  const nothing = !same.length && !alike.length && !surplus.length;

  dialog.replaceChildren(
    el('div', { className: 'top' }, el('div', {}, el('h2', { textContent: 'Duplicates' }),
      el('p', { textContent: nothing ? 'No duplicates. Every book exists once.' : 'Recommended: move the extra exact copies to Trash, check your books, then delete those copies forever. Highlights, bookmarks and tags move to the copy you keep.' })),
      button('Close', () => dialog.close())),
    el('div', { className: 'body' },
      ...(same.length ? [el('h3', { textContent: `Identical files (${same.length})` }), ...same.map(exactSet)] : []),
      ...(surplus.length ? [el('h3', { textContent: `Extra files in the library folder (${surplus.length})` }), el('p', { textContent: 'You added these to the folder yourself and the same content already exists. Recommended: send them to the Recycle Bin.' }),
        el('div', { className: 'set' }, ...surplus.map((x) => el('div', { className: 'copy' }, el('div', {}, el('strong', { textContent: x.rel }), el('small', { textContent: size(x.size) })),
          button('Recycle', run(() => mirror.discard(x.rel))))))] : []),
      ...(alike.length ? [el('h3', { textContent: `Same title, different contents (${alike.length})` }), el('p', { textContent: 'These may be other editions or scans, so nothing is removed automatically. Open them and keep the better one.' }), ...alike.map(likelySet)] : [])),
    ...(trashAll.length || surplus.length ? [el('div', { className: 'bottom' }, button(`Apply recommendation (${trashAll.reduce((n, s) => n + s.others.filter((o) => !o.trashed).length, 0) + surplus.length})`, run(async () => {
      if (trashAll.length) await clear(trashAll, false);
      for (const x of surplus) await mirror.discard(x.rel);
    }), 'yes'))] : []));
}

// After an upload that was refused: say why, and what to do with the file you tried to add.
async function report(list) {
  const lines = list.map((d) => `• "${d.name}" ${d.likely ? 'looks like' : 'is the same file as'} "${d.as}"${d.trashed ? ' (in Trash)' : ''}`);
  const trashed = list.filter((d) => d.trashed && d.id);
  const head = `${list.length === 1 ? 'This file was' : `${list.length} files were`} not uploaded: already in your library.`;
  if (trashed.length) {
    if (await window.sure(`Restore from Trash instead?\n${head}\n\n${lines.join('\n')}`)) {
      await api.trash([...new Set(trashed.map((d) => d.id))], false);
      dispatchEvent(new Event('drive-changed'));
    }
  } else await window.tell(`${head}\n${lines.join('\n')}\n\nRecommended: keep the book you already have, and delete the new file from your computer if it is only a spare copy.`);
}

window.dupes = { open, report, count };

// Copies added straight into Drive cannot be blocked: say so as soon as they appear.
let known = -1;
addEventListener('drive-checked', () => setTimeout(() => {
  const n = count();
  if (n && n > known) window.shelf?.toast(`${plural(n, 'book')} stored more than once`, ['Review', open]);
  known = n;
}, 1500));
