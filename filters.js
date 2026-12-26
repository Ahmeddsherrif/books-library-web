// Excel-style column filters. One set of filters drives the list, grid and board views.
const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.flat(Infinity).filter((k) => k != null && k !== false)); return n; };
const BLANK = '(Blanks)';
const kind = (c) => (c.type === 'number' ? 'number' : c.type === 'date' ? 'date' : 'text');
const OPS = {
  text: [['has', 'contains'], ['hasnt', 'does not contain'], ['is', 'equals'], ['isnt', 'does not equal'], ['starts', 'begins with'], ['ends', 'ends with']],
  number: [['is', '='], ['isnt', '≠'], ['gt', '>'], ['gte', '≥'], ['lt', '<'], ['lte', '≤'], ['between', 'between']],
  date: [['is', 'on'], ['lt', 'before'], ['gt', 'after'], ['between', 'between']]
};
const SORTS = { text: ['Sort A → Z', 'Sort Z → A'], number: ['Sort smallest → largest', 'Sort largest → smallest'], date: ['Sort oldest → newest', 'Sort newest → oldest'] };

export function createFilters({ ui, columns, val, text, apply, found, groupable }) {
  ui.filters ||= {};
  // The values of one cell as the checklist shows them; a book with several labels has several.
  const keys = (c, b) => {
    const v = val(c, b);
    if (Array.isArray(v)) return v.length ? v : [''];
    return [v === '' || v == null ? '' : text(c, v)];
  };
  function test(c, b, { op, a, z }) {
    const raw = val(c, b), type = kind(c);
    if (type === 'text') {
      const list = keys(c, b).map((k) => k.toLowerCase()), q = a.toLowerCase();
      const hit = list.some((s) => (op === 'is' || op === 'isnt' ? s === q : op === 'starts' ? s.startsWith(q) : op === 'ends' ? s.endsWith(q) : s.includes(q)));
      return op === 'hasnt' || op === 'isnt' ? !hit : hit;
    }
    if (raw === '') return op === 'isnt';
    const [x, y, w] = type === 'number' ? [Number(raw), Number(a), Number(z)] : [raw, a, z];
    return op === 'is' ? x === y : op === 'isnt' ? x !== y : op === 'gt' ? x > y : op === 'gte' ? x >= y : op === 'lt' ? x < y : op === 'lte' ? x <= y : x >= y && x <= w;
  }
  function passes(b, except) {
    return Object.entries(ui.filters).every(([key, f]) => {
      const c = columns().find((x) => x.key === key);
      if (!c || key === except) return true;
      if (f.cond && !test(c, b, f.cond)) return false;
      if (!f.values) return true;
      const set = new Set(f.values);
      return keys(c, b).some((k) => (f.mode === 'in' ? set.has(k) : !set.has(k)));
    });
  }

  let pop = null;
  const close = () => { pop?.remove(); pop = null; };
  function open(c, anchor) {
    const again = pop?.dataset.key === c.key;
    close();
    if (again) return;
    const type = kind(c), f = ui.filters[c.key] || {};
    // Like Excel: the list offers what the other filters leave visible.
    const counts = new Map();
    for (const b of found().filter((x) => passes(x, c.key))) for (const k of new Set(keys(c, b))) counts.set(k, (counts.get(k) || 0) + 1);
    const all = [...counts.keys()].sort((a, b) => (a === '') - (b === '') || a.localeCompare(b, undefined, { numeric: true }));
    const stored = new Set(f.values || []);
    const checked = new Set(all.filter((k) => !f.values || (f.mode === 'in' ? stored.has(k) : !stored.has(k))));
    let visible = all, searching = false, found_ = new Set();
    const current = () => (searching ? found_ : checked);

    const search = h('input', { type: 'search', placeholder: 'Search values', ariaLabel: 'Search values' });
    const master = h('input', { type: 'checkbox', ariaLabel: 'Select all' });
    const masterText = h('span');
    const list = h('div', { className: 'xl-list' });
    const ok = h('button', { className: 'primary', textContent: 'OK', type: 'submit' });
    const sync = () => {
      const set = current(), n = visible.filter((k) => set.has(k)).length;
      master.checked = n > 0 && n === visible.length;
      master.indeterminate = n > 0 && n < visible.length;
      ok.disabled = searching ? !n : all.length > 0 && !checked.size;
    };
    const draw = () => {
      masterText.textContent = searching ? '(Select all search results)' : '(Select all)';
      list.replaceChildren(...visible.slice(0, 500).map((k) => h('label', {},
        h('input', { type: 'checkbox', checked: current().has(k), onchange: (e) => { e.target.checked ? current().add(k) : current().delete(k); sync(); } }),
        h('span', { textContent: k === '' ? BLANK : k, title: k }), h('small', { textContent: counts.get(k) }))));
      if (!visible.length) list.append(h('p', { className: 'muted', textContent: 'No matching values' }));
      sync();
    };
    master.onchange = () => { visible.forEach((k) => (master.checked ? current().add(k) : current().delete(k))); draw(); };
    search.oninput = () => {
      const q = search.value.trim().toLowerCase();
      searching = Boolean(q);
      visible = all.filter((k) => (k || BLANK).toLowerCase().includes(q));
      found_ = new Set(visible);
      draw();
    };

    const op = h('select', { ariaLabel: 'Condition' }, OPS[type].map(([v, t]) => h('option', { value: v, textContent: t })));
    op.value = f.cond?.op || OPS[type][0][0];
    const input = (value, label) => h('input', { type: type === 'text' ? 'text' : type, value: value || '', placeholder: c.key === 'time' ? 'Minutes' : label, ariaLabel: label });
    const a = input(f.cond?.a, 'Value'), z = input(f.cond?.z, 'And');
    z.hidden = op.value !== 'between';
    op.onchange = () => { z.hidden = op.value !== 'between'; };
    const conditions = h('details', { open: Boolean(f.cond) }, h('summary', { textContent: `${type === 'text' ? 'Text' : type === 'number' ? 'Number' : 'Date'} filters` }), h('div', {}, op, a, z));

    const item = (label, click, on) => h('button', { type: 'button', className: on ? 'xl-item on' : 'xl-item', textContent: label, onclick: () => { close(); click(); } });
    const sortBy = (dir) => () => { ui.sort = c.key; ui.dir = dir; apply(); };
    pop = h('form', { className: 'xl' },
      h('header', {}, h('strong', { textContent: c.label }), h('button', { type: 'button', textContent: '×', ariaLabel: 'Close', onclick: close })),
      item(`↑ ${SORTS[type][0]}`, sortBy(1), ui.sort === c.key && ui.dir > 0),
      item(`↓ ${SORTS[type][1]}`, sortBy(-1), ui.sort === c.key && ui.dir < 0),
      groupable().some((x) => x.key === c.key) && item(ui.group === c.key ? '▤ Ungroup' : '▤ Group by this column', () => { ui.group = ui.group === c.key ? '' : c.key; apply(); }),
      h('hr'),
      h('button', { type: 'button', className: 'xl-item', disabled: !ui.filters[c.key], textContent: '⌫ Clear filter from this column', onclick: () => { delete ui.filters[c.key]; close(); apply(); } }),
      conditions, search,
      h('label', { className: 'xl-all' }, master, masterText), list,
      h('footer', {}, h('button', { type: 'button', textContent: 'Cancel', onclick: close }), ok));
    pop.dataset.key = c.key;
    pop.onsubmit = (e) => {
      e.preventDefault();
      if (ok.disabled) return;
      const next = {};
      if (conditions.open && a.value.trim() && (op.value !== 'between' || z.value.trim())) next.cond = { op: op.value, a: a.value.trim(), z: z.value.trim() };
      if (searching) Object.assign(next, { mode: 'in', values: visible.filter((k) => found_.has(k)) });
      else {
        // Values hidden by other filters keep the choice they already had.
        const off = all.filter((k) => !checked.has(k));
        const hidden = f.mode === 'out' ? (f.values || []).filter((k) => !counts.has(k)) : [];
        if (off.length || hidden.length) Object.assign(next, off.length <= checked.size || f.mode === 'out'
          ? { mode: 'out', values: [...off, ...hidden] }
          : { mode: 'in', values: [...checked, ...[...stored].filter((k) => f.mode === 'in' && !counts.has(k))] });
      }
      if (next.cond || next.values) ui.filters[c.key] = next; else delete ui.filters[c.key];
      close();
      apply();
    };
    const box = anchor.getBoundingClientRect();
    document.body.append(pop);
    draw();
    pop.style.left = `${Math.max(8, Math.min(box.left, innerWidth - pop.offsetWidth - 8))}px`;
    pop.style.top = `${Math.max(8, Math.min(box.bottom + 4, innerHeight - pop.offsetHeight - 8))}px`;
    if (matchMedia('(pointer: fine)').matches) search.focus();
  }
  document.addEventListener('pointerdown', (e) => { if (pop && !e.target.closest('.xl, .dd, .fbtn')) close(); });
  document.addEventListener('keydown', (e) => { if (pop && e.key === 'Escape' && !document.querySelector('.dd')) { e.stopPropagation(); close(); } }, true);

  const funnel = 'M4 5h16l-6 7v6l-4 2v-8z';
  // The ▾ button that sits in every column header and in the grid and board filter bar.
  function button(c, label = '') {
    const on = Boolean(ui.filters[c.key]), sort = ui.sort === c.key ? (ui.dir > 0 ? '↑' : '↓') : '';
    const n = h('button', { type: 'button', className: `fbtn${on ? ' on' : ''}`, ariaLabel: `Filter ${c.label}`, title: `Filter and sort ${c.label}` },
      label && h('span', { textContent: `${label} ${sort}`.trim() }),
      h('span', { className: 'ic', innerHTML: on ? `<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="${funnel}"/></svg>` : '▾' }));
    n.onclick = (e) => { e.stopPropagation(); open(c, n); };
    return n;
  }
  function summary(c, f) {
    const parts = [];
    if (f.cond) parts.push(`${OPS[kind(c)].find(([v]) => v === f.cond.op)?.[1]} ${f.cond.a}${f.cond.op === 'between' ? ` and ${f.cond.z}` : ''}`);
    if (f.values) {
      const names = f.values.map((k) => k || BLANK);
      parts.push(`${f.mode === 'out' ? 'not ' : ''}${names.length > 2 ? `${names.length} values` : names.join(', ')}`);
    }
    return parts.join(' · ');
  }
  // Active filters and sort, each removable, shown in every view.
  function chips() {
    const chip = (label, click) => h('span', { className: 'fchip' }, h('span', { textContent: label }), h('button', { textContent: '×', ariaLabel: `Remove ${label}`, onclick: click }));
    const list = Object.entries(ui.filters).map(([key, f]) => {
      const c = columns().find((x) => x.key === key);
      return c && chip(`${c.label}: ${summary(c, f)}`, () => { delete ui.filters[key]; apply(); });
    }).filter(Boolean);
    const sorted = columns().find((x) => x.key === ui.sort);
    if (sorted) list.push(chip(`Sorted by ${sorted.label} ${ui.dir > 0 ? '↑' : '↓'}`, () => { ui.sort = ''; apply(); }));
    return list.length > 0 && h('div', { className: 'fchips' }, list, h('button', { className: 'ghostbtn', textContent: 'Clear all', onclick: () => { ui.filters = {}; ui.sort = ''; apply(); } }));
  }
  return { passes, button, chips, close, clear: () => { ui.filters = {}; apply(); } };
}
