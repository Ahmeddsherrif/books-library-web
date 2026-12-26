// One manager for statuses, categories and labels. Each kind only says how to read and change its items.
const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.flat(Infinity).filter((k) => k != null && k !== false)); return n; };
const BIN = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>';

export function createManager({ kinds, palette, track, closed }) {
  const dialog = h('dialog', { id: 'manager', className: 'manager' });
  document.body.append(dialog);
  dialog.onclose = closed;
  // `id` picks the tab; with a book, each row also applies the item to that book.
  return function open(id = 'status', bookId) {
    const all = kinds(bookId);
    let kind = all[id];
    const search = h('input', { maxLength: 40 });
    const color = h('input', { type: 'color', ariaLabel: 'New color' });
    const create = h('button', { className: 'primary', textContent: '+ Add' });
    const rows = h('div', { className: 'lrows' });
    const title = h('small'), extra = h('div');
    const same = (a, b) => a.toLowerCase() === b.toLowerCase();
    const nextColor = () => palette[kind.items().length % palette.length];
    const move = (key, to) => {
      const from = kind.items().findIndex((x) => x.key === key);
      if (from < 0 || to < 0 || to >= kind.items().length || from === to) return;
      kind.move(from, to);
      draw();
    };
    const rename = async (item, input) => {
      const name = kind.clean(input.value.trim());
      const other = kind.items().find((x) => x.key !== item.key && same(x.name, name));
      const ok = name && name !== item.name && (!other || (kind.merge && await window.sure(`"${other.name}" already exists. Merge "${item.name}" into it?`)));
      if (ok) kind.rename(item.key, other ? other.name : name, Boolean(other));
      draw();
    };
    const row = (item, index) => {
      const grip = h('button', { className: 'grip2', textContent: '⠿', title: 'Drag to reorder (or use the arrow keys)', ariaLabel: `Move ${item.name}`,
        onkeydown: (e) => {
          const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
          if (!step) return;
          e.preventDefault();
          move(item.key, index + step);
          rows.querySelector(`[data-key="${CSS.escape(item.key)}"] .grip2`)?.focus();
        } });
      const apply = kind.assign && h('input', { type: kind.assign.one ? 'radio' : 'checkbox', className: 'apply', name: 'apply', checked: kind.assign.has(item.key), ariaLabel: `Apply ${item.name}`,
        onchange: (e) => { kind.assign.set(item.key, e.target.checked); draw(); } });
      const node = h('div', { className: 'lrow' }, grip, apply,
        h('input', { type: 'color', value: item.color, ariaLabel: `Color of ${item.name}`, onchange: (e) => { kind.recolor(item.key, e.target.value); draw(); } }),
        h('input', { className: 'lname', value: item.name, maxLength: 40, ariaLabel: `Name of ${item.name}`,
          onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }, onchange: (e) => rename(item, e.target) }),
        h('small', { textContent: kind.count(item.key), title: 'Books' }),
        kind.limit && h('input', { type: 'number', className: 'max', min: 0, value: item.limit || '', placeholder: 'max', title: 'Warn above this many books', ariaLabel: `Limit of ${item.name}`,
          onchange: (e) => { kind.limit(item.key, Math.max(0, Math.floor(Number(e.target.value))) || 0); draw(); } }),
        h('button', { className: 'bin', innerHTML: BIN, title: 'Delete', ariaLabel: `Delete ${item.name}`, disabled: kind.items().length <= (kind.keep || 0), onclick: async () => { await kind.remove(item.key); draw(); } }));
      node.dataset.key = item.key;
      grip.onpointerdown = (e) => {
        let over;
        track(e, (ev) => {
          over?.classList.remove('over');
          over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('#manager .lrow');
          over?.classList.add('over');
        }, () => {
          over?.classList.remove('over');
          if (over) move(item.key, kind.items().findIndex((x) => x.key === over.dataset.key));
        });
      };
      return node;
    };
    function draw() {
      const items = kind.items(), q = search.value.trim().toLowerCase();
      create.disabled = !q || items.some((x) => same(x.name, q));
      title.textContent = kind.assign ? `For ${kind.assign.title}` : 'All books';
      rows.replaceChildren(...items.map((item, i) => item.name.toLowerCase().includes(q) && row(item, i)).filter(Boolean));
      if (!rows.children.length) rows.append(h('p', { className: 'muted', textContent: q ? 'No match. Press Enter to add it.' : `No ${kind.tab.toLowerCase()} yet. Type a name above.` }));
      extra.replaceChildren(...[kind.extra?.(draw)].filter(Boolean));
    }
    const tabs = Object.entries(all).map(([key, value]) => h('button', { type: 'button', textContent: value.tab, onclick: () => show(key) }));
    function show(key) {
      kind = all[key];
      Object.keys(all).forEach((k, i) => { tabs[i].ariaPressed = String(k === key); });
      search.value = '';
      search.placeholder = `Search or add a ${kind.noun}`;
      search.ariaLabel = search.placeholder;
      color.value = nextColor();
      draw();
    }
    const add = (e) => {
      e.preventDefault();
      const name = kind.clean(search.value.trim());
      if (!name) return search.focus();
      const found = kind.items().find((x) => same(x.name, name));
      const key = found ? found.key : kind.add(name, color.value);
      if (kind.assign) kind.assign.set(key, true);
      search.value = '';
      color.value = nextColor();
      draw();
    };
    search.oninput = draw;
    dialog.replaceChildren(
      h('header', {}, h('div', {}, h('strong', { textContent: 'Manage' }), title), h('button', { textContent: '×', ariaLabel: 'Close', onclick: () => dialog.close() })),
      h('div', { className: 'mtabs' }, tabs),
      h('form', { onsubmit: add }, search, color, create), rows, extra);
    show(id);
    dialog.showModal();
  };
}
