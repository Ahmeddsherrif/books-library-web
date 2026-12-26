// In-app replacements for confirm() and alert(), so every pop-up matches the app.
(() => {
  const open = (message, cancel) => new Promise((resolve) => {
    const [title, ...rest] = String(message).split(/(?<=\?)\s+|\n/);
    const danger = /delete|trash|remove|clear|lost|reset|sign out/i.test(title);
    const make = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
    const box = make('dialog', { className: 'ask' });
    const ok = make('button', { type: 'button', className: danger ? 'yes danger' : 'yes', textContent: 'OK', onclick: () => box.close('ok') });
    const no = cancel && make('button', { type: 'button', textContent: 'Cancel', onclick: () => box.close() });
    box.append(make('h2', { textContent: title }), make('p', { textContent: rest.join('\n'), hidden: !rest.length }), make('menu', {}, ...(no ? [no, ok] : [ok])));
    box.onclose = () => { box.remove(); resolve(box.returnValue === 'ok'); };
    document.body.append(box);
    box.showModal();
    (danger && no ? no : ok).focus(); // Enter never destroys anything by accident
  });
  window.sure = (message) => open(message, true);
  window.tell = (message) => open(message, false);
})();
