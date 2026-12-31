// Highlight types, and how they are filed: one Highlights/<Book>.md per book. Code.gs writes the same in Drive.
export const KINDS = [['hl-yellow', 'Key idea'], ['hl-green', 'Example'], ['hl-blue', 'Reference'], ['hl-pink', 'To act on']];
export const NAMES_KEY = 'bookslibrary.hlNames';
export function kindNames() {
  let own = {};
  try { own = JSON.parse(localStorage.getItem(NAMES_KEY)) || {}; } catch { /* defaults */ }
  return Object.fromEntries(KINDS.map(([color, name]) => [color, own[color] || name]));
}
const safe = (s) => String(s || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-').slice(0, 80).replace(/^[. ]+|[. ]+$/g, '') || 'Untitled';
const order = (a, b) => a.page - b.page || (a.rects?.[0]?.[1] || 0) - (b.rects?.[0]?.[1] || 0);

const imageName = (b, h) => `${b.id.slice(-6)}-p${String(h.page).padStart(4, '0')}-${String(h.id).replace(/[^\w-]/g, '')}.${h.img === 'webp' ? 'webp' : 'jpg'}`;

/** One markdown file per book or document, in Books/ or Documents/, pictures in images/ beside them. Answers [{ path, text } | { path, book, id }] (a picture). */
export function highlightFiles(books, names) {
  const out = [], used = new Set();
  for (const b of [...books].sort((x, y) => x.id.localeCompare(y.id))) {
    if (!b.highlights?.length) continue;
    let file = safe(b.title).replace(/^(con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i, '_$1');
    const dir = b.kind === 'doc' ? 'Documents' : 'Books';
    if (used.has(`${dir}/${file}`.toLowerCase())) file += ` (${b.id.slice(-6).replace(/[^\w-]/g, '')})`;
    used.add(`${dir}/${file}`.toLowerCase());
    const marks = [...b.highlights].sort(order), chapters = new Map(), tags = new Map();
    for (const h of marks) {
      const title = h.chapter || 'Other pages';
      chapters.set(title, [...(chapters.get(title) || []), h]);
      for (const t of h.note?.match(/#[^\s#.,;:!?()]+/g) || []) tags.set(t.toLowerCase(), [...(tags.get(t.toLowerCase()) || []), h.page]);
    }
    const pages = (list) => [...new Set(list)].map((p) => `p. ${p}`).join(', ');
    const lines = [`# ${b.title}`, [b.author && `**Author:** ${b.author}`, `**Category:** ${b.category || 'Uncategorized'}`, `**Highlights:** ${marks.length}`].filter(Boolean).join(' · ')];
    if (chapters.size > 1) lines.push('## Contents', [...chapters].map(([t, list]) => `- ${t} (${list.length})`).join('\n'));
    const types = KINDS.map(([c]) => [names[c], marks.filter((h) => h.color === c)]).filter(([, l]) => l.length).map(([n, l]) => `- **${n}** (${l.length}): ${pages(l.map((h) => h.page))}`);
    if (types.length) lines.push('## By type', types.join('\n'));
    if (tags.size) lines.push('## By tag', [...tags.keys()].sort().map((t) => `- **${t}**: ${pages(tags.get(t))}`).join('\n'));
    for (const [title, list] of chapters) {
      lines.push(`## ${title}`);
      for (const h of list) {
        lines.push(`### p. ${h.page} · ${names[h.color] || 'Highlight'}`);
        if (h.img) {
          out.push({ path: `${dir}/images/${imageName(b, h)}`, book: b.id, id: h.id });
          lines.push(`![Snippet](images/${imageName(b, h)})`);
        }
        if (h.text) lines.push(`> ${h.text.replace(/\n/g, '\n> ')}`);
        if (h.note) lines.push(`**Note:** ${h.note}`);
      }
    }
    out.push({ path: `${dir}/${file}.md`, text: `${lines.filter(Boolean).join('\n\n')}\n` });
  }
  return out;
}
