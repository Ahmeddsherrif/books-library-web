// Phone tab bar. Each tab presses the existing control, so behaviour stays in one place.
(() => {
  const library = document.querySelector('#library');
  const TABS = [
    ['home', 'Library', 'M4 5h6a2 2 0 012 2v12a2 2 0 00-2-2H4zM20 5h-6a2 2 0 00-2 2v12a2 2 0 012-2h6z'],
    ['browse', 'Browse', 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z'],
    ['add', 'Add', 'M12 5v14M5 12h14'],
    ['stats', 'Stats', 'M5 20v-8m7 8V4m7 16v-5'],
    ['settings', 'Settings', 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4']
  ];
  const bar = document.createElement('div');
  bar.id = 'mnav';
  bar.setAttribute('role', 'navigation');
  bar.innerHTML = TABS.map(([go, label, d]) => `<button type="button" data-go="${go}" aria-label="${label}"><i><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg></i>${go === 'add' ? '' : `<span>${label}</span>`}</button>`).join('');
  library.append(bar);

  const press = (selector) => document.querySelector(selector)?.click();
  const actions = {
    home() { press('#filters .navbtn'); library.classList.remove('nav-open'); document.querySelector('#library main').scrollTop = 0; },
    browse() { library.classList.toggle('nav-open'); },
    add() { library.classList.remove('nav-open'); press('#upload'); },
    stats() { press('#statsBtn'); },
    settings() { library.classList.remove('nav-open'); press('#settingsBtn'); }
  };
  bar.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) actions[b.dataset.go](); });

  const mark = () => {
    const on = library.classList.contains('nav-open') ? 'browse' : library.classList.contains('show-stats') ? 'stats'
      : library.classList.contains('show-logs') || library.dataset.page ? '' : 'home';
    for (const b of bar.children) b.classList.toggle('on', b.dataset.go === on);
  };
  new MutationObserver(mark).observe(library, { attributes: true, attributeFilter: ['class', 'data-page'] });
  mark();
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
    if (!phone.matches || e.defaultPrevented) return;
    const row = e.target.closest('.sheet tbody tr[data-id]');
    if (!row || e.target.closest('button, select, a, input[type="checkbox"]') || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.stopPropagation();
    if (library.classList.contains('picking')) row.querySelector('input.pick')?.click();
    else row.querySelector('.link')?.click();
  }, true);
})();
