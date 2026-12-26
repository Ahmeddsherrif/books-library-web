// The desktop app gets the phone design in a narrow window only; its wide layout never gets the iPad one.
const TOUCH = window.desktop ? 'not all' : '(any-pointer: coarse) and (max-width: 1366px)';
if (window.desktop) {
  const link = document.querySelector('link[href="mobile.css"]');
  const trim = () => {
    for (let i = link.sheet.cssRules.length - 1; i >= 0; i--) {
      const media = link.sheet.cssRules[i].media;
      if (!media?.mediaText.includes('any-pointer')) continue;
      if (media.mediaText.includes('(max-width: 640px),')) media.mediaText = '(max-width: 640px)';
      else link.sheet.deleteRule(i);
    }
  };
  if (link.sheet) trim(); else link.addEventListener('load', trim);
}

// Phone tab bar and Home screen. Tabs press the existing controls, so behaviour stays in one place.
(() => {
  const library = document.querySelector('#library'), main = library.querySelector('main');
  const make = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(Boolean)); return n; };
  const TABS = [
    ['home', 'Home', 'M3 11l9-8 9 8M5 10v10h14V10'],
    ['books', 'Books', 'M4 5h6a2 2 0 012 2v12a2 2 0 00-2-2H4zM20 5h-6a2 2 0 00-2 2v12a2 2 0 012-2h6z'],
    ['add', 'Add', 'M12 5v14M5 12h14'],
    ['history', 'History', 'M3 12a9 9 0 109-9 9 9 0 00-7 3.5M5 2v5h5M12 7v5l3 2'],
    ['browse', 'Browse', 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z']
  ];
  const bar = make('div', { id: 'mnav' });
  bar.setAttribute('role', 'navigation');
  bar.innerHTML = TABS.map(([go, label, d]) => `<button type="button" data-go="${go}" aria-label="${label}"><i><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg></i>${go === 'add' ? '' : `<span>${label}</span>`}</button>`).join('');
  const home = make('div', { id: 'mhome' });
  main.append(home);
  library.append(bar);
  library.classList.add('m-home');

  const press = (selector) => document.querySelector(selector)?.click();
  const setHome = (on) => library.classList.toggle('m-home', on);
  const actions = {
    home() { press('#filters .navbtn'); setHome(true); draw(); main.scrollTop = 0; },
    books() { press('#filters .navbtn'); setHome(false); main.scrollTop = 0; },
    browse() { library.classList.toggle('nav-open'); },
    add() { library.classList.remove('nav-open'); press('#upload'); },
    history() { setHome(false); if (library.dataset.page !== 'history') press('#historyBtn'); library.classList.remove('nav-open'); }
  };
  bar.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) actions[b.dataset.go](); });
  // Picking anything in the Browse sheet leaves Home.
  library.querySelector('aside').addEventListener('click', (e) => { if (e.target.closest('.navbtn')) setHome(false); });

  const mark = () => {
    const c = library.classList, page = library.dataset.page;
    const on = c.contains('nav-open') ? 'browse' : page === 'history' ? 'history' : page || c.contains('show-stats') || c.contains('show-logs') ? '' : c.contains('m-home') ? 'home' : 'books';
    for (const b of bar.children) b.classList.toggle('on', b.dataset.go === on);
  };
  new MutationObserver(mark).observe(library, { attributes: true, attributeFilter: ['class', 'data-page'] });
  mark();

  const cover = (b) => {
    const n = make('span', { className: 'mcover', textContent: b.title.slice(0, 1).toUpperCase() });
    window.api.getCover(b.id).then((url) => { if (url) { n.style.backgroundImage = `url("${url}")`; n.textContent = ''; } });
    return n;
  };
  const percent = (b) => (b.pages ? Math.round((b.page / b.pages) * 100) : 0);
  const where = (b) => (b.pages ? `Page ${b.page} of ${b.pages} \u00b7 ${percent(b)}%` : b.lastOpened ? `Page ${b.page}` : 'Not opened yet');
  const meter = (b) => { const i = make('i'); i.style.width = `${percent(b)}%`; return make('span', { className: 'mbar' }, i); };
  const card = (b, className, extra) => make('button', { type: 'button', className, onclick: () => window.lib.open(b.id) },
    cover(b), make('span', { className: 'mtext' }, make('strong', { textContent: b.title }), make('small', { textContent: where(b) + (window.lib.state.offline?.has(b.id) ? ' \u00b7 Saved offline' : '') }), meter(b), extra));

  let drawn = '';
  function draw() {
    if (!window.lib) return;
    const books = window.lib.state.files.map((f) => ({ id: f.id, created: f.created, ...window.lib.book(f) }));
    const read = books.filter((b) => b.lastOpened).sort((a, b) => b.lastOpened - a.lastOpened);
    const list = read.length ? read.slice(0, 12) : [...books].sort((a, b) => b.created - a.created).slice(0, 12);
    const key = JSON.stringify(list.map((b) => [b.id, b.title, b.page, b.pages, window.lib.state.offline?.has(b.id)]));
    if (key === drawn) return;
    drawn = key;
    if (!list.length) return home.replaceChildren(make('p', { className: 'mempty', textContent: 'No books yet. Tap + to add a PDF.' }));
    const first = read.find((b) => b.status !== 'done') || list[0];
    const rest = list.filter((b) => b.id !== first.id);
    home.replaceChildren(
      make('h3', { textContent: read.length ? 'Continue reading' : 'Start reading' }),
      card(first, 'mhero', make('span', { className: 'mgo', textContent: read.length ? 'Resume' : 'Open' })),
      ...(rest.length ? [make('div', { className: 'mhead' }, make('h3', { textContent: read.length ? 'Recent' : 'Recently added' }),
        make('button', { type: 'button', textContent: 'All history', onclick: actions.history })),
      make('div', { className: 'mlist' }, ...rest.map((b) => card(b, 'mrow')))] : []));
  }
  for (const type of ['rendered', 'meta']) document.addEventListener(type, draw);
  addEventListener('meta-synced', draw);
  // app.js finishes loading after this file, and a closed book changes the order.
  new MutationObserver(draw).observe(document.querySelector('#reader'), { attributes: true, attributeFilter: ['hidden'] });
  const wait = setInterval(() => { if (window.lib && window.api) { draw(); if (drawn) clearInterval(wait); } }, 250);
})();

// Phone toolbar: an Options sheet, grouped by purpose, and tap-to-open list rows.
(() => {
  const library = document.querySelector('#library'), tools = document.querySelector('#tools');
  const phone = matchMedia('(max-width: 640px)');
  const make = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const sheet = make('dialog', { id: 'mopts' });
  document.body.append(sheet);
  sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });

  // Close first: the control being pressed may open its own pop-up.
  const item = (label, run) => make('button', { type: 'button', textContent: label, onclick: () => { sheet.close(); setTimeout(run); } });
  const press = (selector) => () => tools.querySelector(selector)?.click();
  // A copy of a toolbar menu that writes back to the original, so its handler still does the work.
  const mirror = (label, source) => {
    const copy = source.cloneNode(true);
    copy.removeAttribute('id');
    copy.value = source.value;
    copy.onchange = () => { source.value = copy.value; source.dispatchEvent(new Event('change')); sheet.close(); };
    return make('label', {}, make('span', { textContent: label }), copy);
  };
  const section = (title, ...rows) => {
    const list = rows.filter(Boolean);
    return list.length ? [make('h3', { textContent: title }), make('div', { className: 'group' }, ...list)] : [];
  };
  function open() {
    const group = tools.querySelector('.groupbox select'), sort = tools.querySelector('.sortbox:not(.groupbox):not([hidden]) select');
    const fold = [...tools.querySelectorAll(':scope > .tool')].find((b) => !b.dataset.p);
    sheet.replaceChildren(
      ...section('Arrange',
        group && mirror('Group by', group),
        sort && mirror('Sort by', sort),
        fold && item(fold.textContent, () => fold.click()),
        item('Sorting and columns', press('[data-p="fields"]'))),
      ...section('Find',
        item('Filters', press('[data-p="filters"]')),
        item(library.classList.contains('picking') ? 'Done selecting' : 'Select books', () => {
          if (!library.classList.toggle('picking')) window.ux?.clear();
        })),
      ...section('Manage',
        item('Statuses, categories and labels', press('[data-p="labels"]')),
        item('Import, export and more', press('[data-p="more"]'))));
    sheet.showModal();
  }
  const addButton = () => {
    if (tools.querySelector(':scope > .opts')) return;
    const seg = tools.querySelector(':scope > .seg');
    seg?.after(make('button', { type: 'button', className: 'opts', textContent: 'Options', onclick: open }));
  };
  // Desktop widths never see the button.
  const sync = () => { if (phone.matches) addButton(); else { tools.querySelector(':scope > .opts')?.remove(); library.classList.remove('picking'); sheet.close(); } };
  new MutationObserver(sync).observe(tools, { childList: true });
  phone.addEventListener('change', sync);
  sync();

  document.querySelector('#views').addEventListener('click', (e) => {
    if (!(phone.matches || matchMedia(TOUCH).matches) || e.defaultPrevented) return;
    const row = e.target.closest('.sheet tbody tr[data-id]');
    if (!row || e.target.closest('button, select, a, input[type="checkbox"]') || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.stopPropagation();
    if (library.classList.contains('picking')) row.querySelector('input.pick')?.click();
    else row.querySelector('.link')?.click();
  }, true);
})();

// Phone reader, preview style: the page fills the screen, a tap shows or hides the bars, tools sit at the bottom.
(() => {
  const reader = document.querySelector('#reader'), dock = document.querySelector('#dock'), pages = document.querySelector('#pages');
  const phone = matchMedia(`(max-width: 640px), ${TOUCH}`); // phones and iPad
  const press = (selector) => document.querySelector(selector)?.click();
  const tools = document.createElement('div');
  tools.id = 'mtools';
  const TOOLS = [
    ['Contents', 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01', 'tocPane'],
    ['Search', 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5', 'searchPane'],
    ['Pages', 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', 'thumbs'],
    ['Marks', 'M6 3h12v18l-6-4-6 4z', 'bookmarks'],
    ['Night', 'M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z', '']
  ];
  for (const [label, d, tab] of TOOLS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg><span>${label}</span>`;
    b.onclick = () => {
      if (!tab) return press('#dim');
      if (!reader.classList.contains('side-open')) press('#sideBtn');
      press(`#readerBody aside [data-tab="${tab}"]`);
    };
    tools.append(b);
  }
  dock.append(tools);

  let start = null;
  pages.addEventListener('pointerdown', (e) => { start = e.isPrimary ? { x: e.clientX, y: e.clientY, at: Date.now() } : null; });
  pages.addEventListener('pointerup', (e) => {
    const from = start;
    start = null;
    if (!phone.matches || !from || Date.now() - from.at > 300 || Math.hypot(e.clientX - from.x, e.clientY - from.y) > 8) return;
    if (e.target.closest('a, button, input') || String(getSelection())) return;
    if (reader.classList.contains('side-open')) reader.classList.remove('side-open');
    else reader.classList.toggle('m-bare');
  });
  // A tap replaces focus mode on phones, so leave it if it was remembered from earlier.
  new MutationObserver(() => {
    if (reader.hidden) { if (reader.classList.contains('m-bare')) reader.classList.remove('m-bare'); return; } // removing an absent class still re-triggers this observer
    if (phone.matches && reader.classList.contains('focus')) press('#focusBtn');
  }).observe(reader, { attributes: true, attributeFilter: ['class', 'hidden'] });
})();
