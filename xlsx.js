// A small Excel (.xlsx) writer and reader: styled sheets out, plain text cells back. No libraries.
const enc = new TextEncoder(), dec = new TextDecoder();
const esc = (v) => String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const columnName = (i) => (i < 26 ? '' : columnName(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (data) => { let c = ~0; for (const b of data) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0; };

function zip(files) {
  const parts = [], central = [];
  let offset = 0, size = 0;
  const bytes = (...fields) => { const out = []; for (const [n, len] of fields) for (let i = 0; i < len; i++) out.push((n >>> (8 * i)) & 255); return new Uint8Array(out); };
  for (const [path, text] of files) {
    const name = enc.encode(path), data = enc.encode(text), sum = crc(data);
    const shared = [[20, 2], [0x800, 2], [0, 2], [0, 2], [33, 2], [sum, 4], [data.length, 4], [data.length, 4], [name.length, 2], [0, 2]];
    parts.push(bytes([0x04034b50, 4], ...shared), name, data);
    const entry = [bytes([0x02014b50, 4], [20, 2], ...shared, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]), name];
    central.push(...entry);
    offset += 30 + name.length + data.length;
    size += 46 + name.length;
  }
  return [...parts, ...central, bytes([0x06054b50, 4], [0, 4], [files.length, 2], [files.length, 2], [size, 4], [offset, 4], [0, 2])];
}

// sheets: [{ name, widths, hidden: [column], rows: [[value | { v, f, fill, color, bold }]], freeze: [rows, cols], filter, lists: [{ ref, from }], bars: [ref], heat: [ref] }]
export function writeXlsx(sheets) {
  const fills = [], fonts = [], styles = [];
  const slot = (list, key) => { let i = list.indexOf(key); if (i < 0) i = list.push(key) - 1; return i; };
  const argb = (hex) => `FF${hex.slice(1).toUpperCase()}`;
  const styleOf = ({ fill, color = '#1f2430', bold }) => {
    const font = slot(fonts, `<font>${bold ? '<b/>' : ''}<sz val="11"/><color rgb="${argb(color)}"/><name val="Arial"/><family val="2"/></font>`) ;
    const bg = fill ? slot(fills, `<fill><patternFill patternType="solid"><fgColor rgb="${argb(fill)}"/></patternFill></fill>`) + 2 : 0;
    return slot(styles, `<xf numFmtId="0" fontId="${font}" fillId="${bg}" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>`);
  };
  styleOf({});
  const pages = sheets.map((s) => {
    const rows = s.rows.map((row, r) => `<row r="${r + 1}" ht="${r ? 20 : 24}" customHeight="1">${row.map((cell, c) => {
      const o = cell !== null && typeof cell === 'object' ? cell : { v: cell }, ref = `${columnName(c)}${r + 1}`, st = styleOf(o);
      if (o.f) return `<c r="${ref}" s="${st}"><f>${esc(o.f)}</f><v>${Number(o.v) || 0}</v></c>`;
      if (typeof o.v === 'number') return `<c r="${ref}" s="${st}"><v>${o.v}</v></c>`;
      return o.v === undefined || o.v === null || o.v === '' ? `<c r="${ref}" s="${st}"/>` : `<c r="${ref}" s="${st}" t="inlineStr"><is><t xml:space="preserve">${esc(String(o.v).slice(0, 32000))}</t></is></c>`;
    }).join('')}</row>`).join('');
    const [fr = 1, fc = 0] = s.freeze || [];
    const pane = `<pane ${fc ? `xSplit="${fc}" ` : ''}ySplit="${fr}" topLeftCell="${columnName(fc)}${fr + 1}" activePane="${fc ? 'bottomRight' : 'bottomLeft'}" state="frozen"/>`;
    const cols = s.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"${s.hidden?.includes(i) ? ' hidden="1"' : ''}/>`).join('');
    let priority = 1;
    const formats = [...(s.bars || []).map((ref) => `<conditionalFormatting sqref="${ref}"><cfRule type="dataBar" priority="${priority++}"><dataBar><cfvo type="num" val="0"/><cfvo type="max"/><color rgb="FF3FD0B6"/></dataBar></cfRule></conditionalFormatting>`),
      ...(s.heat || []).map((ref) => `<conditionalFormatting sqref="${ref}"><cfRule type="colorScale" priority="${priority++}"><colorScale><cfvo type="min"/><cfvo type="max"/><color rgb="FFFFFFFF"/><color rgb="FF7BDCCB"/></colorScale></cfRule></conditionalFormatting>`)].join('');
    const lists = s.lists?.length ? `<dataValidations count="${s.lists.length}">${s.lists.map((l) => `<dataValidation type="list" allowBlank="1" showErrorMessage="0" sqref="${l.ref}"><formula1>${esc(l.from)}</formula1></dataValidation>`).join('')}</dataValidations>` : '';
    return `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="20"/><cols>${cols}</cols><sheetData>${rows}</sheetData>${s.filter && s.rows.length ? `<autoFilter ref="A1:${columnName(s.rows[0].length - 1)}${s.rows.length}"/>` : ''}${formats}${lists}</worksheet>`;
  });
  const head = '<?xml version="1.0" encoding="UTF-8"?>', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const rels = (list) => `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${type}" Target="${target}"/>`).join('')}</Relationships>`;
  const line = '<left style="thin"><color rgb="FFE3E6EC"/></left><right style="thin"><color rgb="FFE3E6EC"/></right><top style="thin"><color rgb="FFE3E6EC"/></top><bottom style="thin"><color rgb="FFE3E6EC"/></bottom><diagonal/>';
  const files = [
    ['[Content_Types].xml', `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/>${pages.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${TYPE}.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', rels([['officeDocument', 'xl/workbook.xml']])],
    ['xl/workbook.xml', `${head}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', rels([...pages.map((_, i) => ['worksheet', `worksheets/sheet${i + 1}.xml`]), ['styles', 'styles.xml']])],
    ['xl/styles.xml', `${head}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length + 2}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fills.join('')}</fills><borders count="2"><border/><border>${line}</border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="${styles.length}">${styles.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ...pages.map((xml, i) => [`xl/worksheets/sheet${i + 1}.xml`, xml])
  ];
  return new Blob(zip(files), { type: `${TYPE}.sheet` });
}

async function unzip(buffer) {
  const data = new Uint8Array(buffer), view = new DataView(buffer), files = new Map();
  let end = data.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not an Excel file');
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    const method = view.getUint16(at + 10, true), size = view.getUint32(at + 20, true), local = view.getUint32(at + 42, true), length = view.getUint16(at + 28, true);
    const name = dec.decode(data.subarray(at + 46, at + 46 + length));
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true), raw = data.subarray(start, start + size);
    files.set(name, async () => (method ? new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : dec.decode(raw)));
    at += 46 + length + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return files;
}

// Returns { sheetName: rows of strings }.
export async function readXlsx(buffer) {
  const files = await unzip(buffer);
  const xml = async (path) => new DOMParser().parseFromString(files.has(path) ? await files.get(path)() : '<none/>', 'application/xml');
  const all = (node, tag) => [...node.getElementsByTagNameNS('*', tag)];
  const textOf = (node) => all(node, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('');
  const strings = all(await xml('xl/sharedStrings.xml'), 'si').map(textOf);
  const targets = new Map(all(await xml('xl/_rels/workbook.xml.rels'), 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Target')]));
  const book = {};
  for (const sheet of all(await xml('xl/workbook.xml'), 'sheet')) {
    const target = targets.get(sheet.getAttribute('r:id'));
    if (!target) continue;
    const rows = [];
    for (const row of all(await xml(target.startsWith('/') ? target.slice(1) : `xl/${target}`), 'row')) {
      const cells = [];
      let next = 0;
      for (const c of all(row, 'c')) {
        const letters = c.getAttribute('r')?.match(/^[A-Z]+/)?.[0];
        const i = letters ? [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : next;
        next = i + 1;
        const type = c.getAttribute('t'), v = all(c, 'v')[0]?.textContent ?? '';
        cells[i] = type === 's' ? strings[Number(v)] || '' : type === 'inlineStr' ? textOf(c) : type === 'b' ? (v === '1' ? 'yes' : 'no') : v;
      }
      const filled = Array.from(cells, (x) => x ?? '');
      if (filled.some((x) => x.trim())) rows.push(filled);
    }
    book[sheet.getAttribute('name')] = rows;
  }
  return book;
}
