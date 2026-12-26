(() => {
// Drag a book out of the app as a real PDF (desktop: any app, including web chats; Chrome/Edge: folders). Phones: Share PDF.
const ready = new Map(), pending = new Map();
let draggedAt = 0;
const toast = (t) => window.shelf?.toast(t);
const fileOf = (id) => window.lib?.state.files.find((f) => f.id === id);
function prepare(id) {
  const file = fileOf(id);
  if (!file) return Promise.resolve();
  if (ready.get(id)?.name === file.name) return Promise.resolve();
  if (!pending.has(id)) pending.set(id, (async () => {
    const data = await window.api.getPdf(id);
    const item = { name: file.name, size: data.byteLength };
    if (window.desktop?.stage) await window.desktop.stage(id, file.name, data);
    else item.url = URL.createObjectURL(new Blob([data], { type: 'application/pdf' }));
    ready.set(id, item);
  })().catch((e) => toast(`Could not prepare the file: ${e.message}`)).finally(() => pending.delete(id)));
  return pending.get(id);
}
// No button: the book itself is what you drag. Books kept offline carry their PDF out of the app.
const ITEM = '#grid [data-id].card, #grid [data-id].hero, #views [data-id]';
document.addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'mouse') return;
  const item = e.target.closest?.(ITEM);
  if (!item) return;
  item.draggable = true;
  if (window.lib?.state.offline.has(item.dataset.id)) prepare(item.dataset.id);
});
// Text fields inside a row keep normal mouse selection.
document.addEventListener('pointerdown', (e) => {
  const item = e.target.closest?.(ITEM);
  if (item) item.draggable = !e.target.closest('input, select, textarea');
}, true);
document.addEventListener('dragstart', (e) => {
  const item = e.target.closest?.(ITEM);
  const id = item?.dataset.id;
  carrying = id && !ready.has(id) ? id : null;
  if (!id || !ready.has(id)) return;
  draggedAt = Date.now();
  if (window.desktop?.drag) { // desktop app: hold Ctrl to drag the file out, a plain drag still moves the book
    if (e.ctrlKey) { e.preventDefault(); e.stopImmediatePropagation(); window.desktop.drag([id]); }
    return;
  }
  const { name, url } = ready.get(id);
  e.dataTransfer.setData('DownloadURL', `application/pdf:${name.replace(/:/g, '-')}:${url}`);
});
// A book not yet on this device can't be handed over mid-drag. Leaving the window shows you want the file,
// so only then is it downloaded (moving books inside the app costs no bandwidth).
let carrying = null;
document.addEventListener('dragend', () => { carrying = null; });
document.addEventListener('dragleave', (e) => {
  if (e.relatedTarget || !carrying) return;
  const id = carrying;
  carrying = null;
  toast('Downloading this book. Drag it out again when it says ready.');
  prepare(id).then(() => { if (ready.has(id)) { toast('Ready. Drag the book out now.'); window.shelf?.refreshOffline(); } });
});
async function share(id) {
  await prepare(id);
  const file = fileOf(id);
  if (!file) return;
  try {
    const pdf = new File([await window.api.getPdf(id)], file.name, { type: 'application/pdf' });
    if (!navigator.canShare?.({ files: [pdf] })) return toast('Sharing files is not supported here.');
    await navigator.share({ files: [pdf] });
  } catch (e) { if (e.name !== 'AbortError') toast('The file is ready. Choose Share PDF again.'); }
}
// A file dragged out and released back on the app must not be uploaded again.
const isOwn = (f) => Date.now() - draggedAt < 60000 && [...ready.values()].some((r) => r.name === f.name && r.size === f.size);
window.dragOut = { share, isOwn };
})();
