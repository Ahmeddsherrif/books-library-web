// Desktop app only: keeps data\library equal to the books in Drive, downloading whatever is missing.
import './marks.js';
import { highlightFiles, kindNames } from './hl-files.js';
const api = window.api, mirror = window.desktop?.mirror;
let running = false, again = false, timer = 0, done = '';

async function update() {
  if (running) { again = true; return; }
  const list = api.cachedLibrary();
  if (!list) return; // signed out: the copies stay
  const entry = (trashed) => (f) => ({ id: f.id, name: f.name, size: f.size, version: f.md5 || `${f.size}:${f.updated}`, trashed });
  const books = [...list.files.map(entry(false)), ...(list.trash || []).map(entry(true))];
  const signature = JSON.stringify(books);
  if (signature === done) return; // nothing changed in Drive
  running = true;
  try {
    let complete = true;
    // One book at a time; getPdf writes each download into the folder.
    const plan = await mirror.plan(books);
    const stored = (k, d) => { try { return JSON.parse(localStorage.getItem(`bookslibrary.${k}`)) ?? d; } catch { return d; } };
    for (const [i, id] of plan.entries()) {
      if (!navigator.onLine || again) { complete = false; break; } // a newer list is waiting: plan again first
      const held = stored('downloadHeld', {});
      dispatchEvent(new CustomEvent('mirror-plan', { detail: plan.slice(i).filter((x) => !held[x]) }));
      if (stored('downloadsPaused', false) || held[id]) { complete = false; continue; }
      try { await api.getPdf(id); } catch (e) { complete = false; window.log?.('WARN', 'sync', `Local copy failed: ${e.message}`); }
    }
    if (complete) dispatchEvent(new CustomEvent('mirror-plan', { detail: [] }));
    for (const f of list.files) await api.getCover(f.id).catch(() => {}); // covers ready before you scroll
    if (complete) done = signature;
  } catch (e) { window.log?.('WARN', 'sync', `Local library folder: ${e.message}`); }
  running = false;
  if (again) { again = false; schedule(); }
}
// library\Highlights\<Category>\<Book>: rewritten from this device's copy, so it works offline too.
let filed = '', filing = 0;
async function fileHighlights() {
  await window.marks.ready;
  const list = api.cachedLibrary();
  if (!list || !mirror.highlights) return;
  const books = list.files.map((f) => {
    const b = list.meta.books[f.id] || {};
    return { id: f.id, title: b.title || f.name.replace(/(\s*\[[^\[\]]*\])?\.pdf$/i, ''), author: b.author, category: b.category, kind: b.kind, highlights: window.marks.of(f.id) };
  });
  const files = highlightFiles(books, kindNames()), signature = JSON.stringify(files);
  if (signature === filed) return;
  try {
    const missing = new Set(await mirror.highlights(files));
    let complete = true;
    const wanted = files.filter((f) => missing.has(f.path));
    for (let i = 0; i < wanted.length; i += 40) {
      const got = await Promise.all(wanted.slice(i, i + 40).map(async (f) => ({ ...f, b64: (await window.marks.image(f.book, { id: f.id })).split(',')[1] })));
      if (got.some((f) => !f.b64)) complete = false;
      await mirror.highlights(files.map((f) => got.find((g) => g.path === f.path && g.b64) || f));
    }
    if (complete) filed = signature;
  } catch (e) { window.log?.('WARN', 'sync', `Highlights folder: ${e.message}`); }
}
const refile = () => { clearTimeout(filing); filing = setTimeout(fileHighlights, 2000); };

const schedule = () => { clearTimeout(timer); timer = setTimeout(update, 2000); };

if (mirror) {
  for (const event of ['drive-checked', 'drive-activity', 'files-changed', 'online', 'downloads-resumed']) addEventListener(event, schedule);
  schedule();
  for (const event of ['marks-synced', 'highlights-changed', 'meta-synced', 'settings-synced', 'files-changed', 'drive-checked']) addEventListener(event, refile);
  refile();
}
