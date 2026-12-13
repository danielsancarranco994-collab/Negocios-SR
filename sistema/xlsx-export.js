'use strict';

const zlib = require('node:zlib');

// --- CRC32 (works on Node 18+) ---
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// --- Minimal ZIP builder (deflate) ---
function buildZip(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const dataBuf = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data, 'utf8');
    const compressed = zlib.deflateRawSync(dataBuf);
    const crc = crc32(dataBuf);

    // Local file header
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0, 6);  // flags
    localHeader.writeUInt16LE(8, 8);  // method: deflate
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0x21, 12); // mod date
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra length

    localParts.push(localHeader, nameBuf, compressed);

    // Central directory header
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0, 8);  // flags
    centralHeader.writeUInt16LE(8, 10); // method: deflate
    centralHeader.writeUInt16LE(0, 12); // mod time
    centralHeader.writeUInt16LE(0x21, 14); // mod date
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra length
    centralHeader.writeUInt16LE(0, 32); // comment length
    centralHeader.writeUInt16LE(0, 34); // disk number
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuf, eocd]);
}

function xmlEscape(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
}

function colIndexToLetter(index) {
  let col = index + 1;
  let letters = '';
  while (col > 0) {
    const rem = (col - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    col = Math.floor((col - 1) / 26);
  }
  return letters;
}

// Style indices matching STYLES_XML below
const S = {
  DEFAULT: 0,
  HEADER: 1,
  TITLE: 2,
  SUBTITLE: 3,
  TEXT: 4,
  CENTER: 5,
  MONEY: 6,
  INT: 7,
  PERCENT: 8,
  TOTAL_TEXT: 9,
  TOTAL_MONEY: 10,
  TOTAL_INT: 11,
  MONEY_POS: 12,
  MONEY_NEG: 13
};

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="3">
    <numFmt numFmtId="164" formatCode="&quot;S/ &quot;#,##0.00"/>
    <numFmt numFmtId="165" formatCode="#,##0"/>
    <numFmt numFmtId="166" formatCode="0.0%"/>
  </numFmts>
  <fonts count="6">
    <font><sz val="10"/><name val="Calibri"/><color rgb="FF1F2937"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>
    <font><b/><sz val="14"/><name val="Calibri"/><color rgb="FF1E3A5F"/></font>
    <font><i/><sz val="9.5"/><name val="Calibri"/><color rgb="FF6B7280"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF111827"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF047857"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E3A5F"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEEF2F7"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFD1D5DB"/></left>
      <right style="thin"><color rgb="FFD1D5DB"/></right>
      <top style="thin"><color rgb="FFD1D5DB"/></top>
      <bottom style="thin"><color rgb="FFD1D5DB"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FFD1D5DB"/></left>
      <right style="thin"><color rgb="FFD1D5DB"/></right>
      <top style="thin"><color rgb="FF1E3A5F"/></top>
      <bottom style="double"><color rgb="FF1E3A5F"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="14">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="166" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="164" fontId="4" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="4" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="164" fontId="5" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="164" fontId="4" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;

function renderCell(colIdx, rowNum, cell) {
  const ref = `${colIndexToLetter(colIdx)}${rowNum}`;
  if (cell === null || cell === undefined) {
    return `<c r="${ref}" s="${S.TEXT}" t="inlineStr"><is><t></t></is></c>`;
  }
  const value = (typeof cell === 'object' && !Array.isArray(cell)) ? cell.v : cell;
  const style = (typeof cell === 'object' && !Array.isArray(cell) && cell.s !== undefined) ? cell.s : S.TEXT;

  if (typeof value === 'number' && Number.isFinite(value)) {
    return `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
  }
  const str = String(value ?? '');
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(str)}</t></is></c>`;
}

function buildWorksheetXml({ title, subtitle, headers, rows, totalRow, colWidths }) {
  const numCols = headers.length;
  const lastCol = colIndexToLetter(numCols - 1);
  const headerRowNum = 4;

  // Auto column widths
  const computedWidths = headers.map((h, i) => {
    if (colWidths && colWidths[i]) return colWidths[i];
    let maxLen = String(h).length;
    for (const r of rows) {
      const c = r[i];
      const v = (c && typeof c === 'object') ? c.v : c;
      const len = String(v ?? '').length;
      if (len > maxLen) maxLen = len;
    }
    return Math.min(Math.max(maxLen + 4, 11), 46);
  });

  const colsXml = computedWidths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join('');

  const sheetRows = [];
  sheetRows.push(`<row r="1" ht="24" customHeight="1"><c r="A1" s="${S.TITLE}" t="inlineStr"><is><t>${xmlEscape(title)}</t></is></c></row>`);
  sheetRows.push(`<row r="2" ht="18" customHeight="1"><c r="A2" s="${S.SUBTITLE}" t="inlineStr"><is><t>${xmlEscape(subtitle)}</t></is></c></row>`);
  sheetRows.push(`<row r="3" ht="8" customHeight="1"/>`);

  // Header row
  const headerCells = headers.map((h, i) => renderCell(i, headerRowNum, { v: h, s: S.HEADER })).join('');
  sheetRows.push(`<row r="${headerRowNum}" ht="26" customHeight="1">${headerCells}</row>`);

  // Data rows
  rows.forEach((row, rIdx) => {
    const rowNum = headerRowNum + 1 + rIdx;
    const cellsXml = row.map((cell, cIdx) => renderCell(cIdx, rowNum, cell)).join('');
    sheetRows.push(`<row r="${rowNum}" ht="20">${cellsXml}</row>`);
  });

  // Total row
  if (totalRow) {
    const totalRowNum = headerRowNum + 1 + rows.length;
    const cellsXml = totalRow.map((cell, cIdx) => renderCell(cIdx, totalRowNum, cell)).join('');
    sheetRows.push(`<row r="${totalRowNum}" ht="22" customHeight="1">${cellsXml}</row>`);
  }

  const lastFilterRow = Math.max(headerRowNum, headerRowNum + rows.length);

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView workbookViewId="0">
      <pane ySplit="${headerRowNum}" topLeftCell="A${headerRowNum + 1}" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <cols>${colsXml}</cols>
  <sheetData>${sheetRows.join('')}</sheetData>
  <autoFilter ref="A${headerRowNum}:${lastCol}${lastFilterRow}"/>
  <mergeCells count="2">
    <mergeCell ref="A1:${lastCol}1"/>
    <mergeCell ref="A2:${lastCol}2"/>
  </mergeCells>
</worksheet>`;
}

function buildWorkbookBuffer(sheets) {
  const files = [];

  const overrides = sheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');

  files.push({
    name: '[Content_Types].xml',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${overrides}
</Types>`
  });

  files.push({
    name: '_rels/.rels',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
  });

  const sheetEntries = sheets
    .map((s, i) => `<sheet name="${xmlEscape(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join('');

  files.push({
    name: 'xl/workbook.xml',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${sheetEntries}</sheets>
</workbook>`
  });

  const relEntries = sheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    )
    .join('');

  files.push({
    name: 'xl/_rels/workbook.xml.rels',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${relEntries}
  <Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
  });

  files.push({ name: 'xl/styles.xml', data: STYLES_XML });

  sheets.forEach((sheet, i) => {
    files.push({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      data: buildWorksheetXml(sheet)
    });
  });

  return buildZip(files);
}

function fmtDate(iso) {
  if (!iso) return '';
  const d = String(iso).slice(0, 10);
  const [y, m, day] = d.split('-');
  if (!y || !m || !day) return d;
  return `${day}/${m}/${y}`;
}

function fmtTime(iso) {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
}

function round2(n) {
  return Number((Number(n) || 0).toFixed(2));
}

/**
 * Generates an organized multi-sheet Excel (.xlsx) workbook buffer
 * containing all sales, daily financials, line items, catalog, expenses, and customers.
 */
function generateSalesExcel(db, analytics) {
  const generatedAt = new Date().toLocaleString('es-PE');
  const subtitle = `Generado el ${generatedAt} — Negocios & S.R | Creado por Alexander S.R`;

  // 1. Resumen Diario
  const dailyRows = (analytics.days || []).map((d) => [
    { v: fmtDate(d.date), s: S.CENTER },
    { v: d.ordersCount, s: S.INT },
    { v: round2(d.revenue), s: S.MONEY },
    { v: round2(d.productCost), s: S.MONEY },
    { v: round2(d.grossProfit), s: S.MONEY },
    { v: round2(d.expensesAndLosses), s: S.MONEY },
    { v: round2(d.netProfit), s: d.netProfit >= 0 ? S.MONEY_POS : S.MONEY_NEG },
    { v: d.netProfit >= 0 ? 'Ganancia' : 'Pérdida', s: S.CENTER }
  ]);
  const t = analytics.totals || {};
  const dailyTotal = [
    { v: 'TOTAL', s: S.TOTAL_TEXT },
    { v: Number(t.ordersCount) || 0, s: S.TOTAL_INT },
    { v: round2(t.revenue), s: S.TOTAL_MONEY },
    { v: round2(t.productCost), s: S.TOTAL_MONEY },
    { v: round2(t.grossProfit), s: S.TOTAL_MONEY },
    { v: round2(t.expensesAndLosses), s: S.TOTAL_MONEY },
    { v: round2(t.netProfit), s: S.TOTAL_MONEY },
    { v: (Number(t.netProfit) || 0) >= 0 ? 'Ganancia' : 'Pérdida', s: S.TOTAL_TEXT }
  ];

  // 2. Ventas y Pedidos
  const sortedOrders = [...(db.orders || [])].sort((a, b) =>
    String(b.createdAt || b.date || '').localeCompare(String(a.createdAt || a.date || ''))
  );
  let sumOrdQty = 0;
  let sumOrdRev = 0;
  let sumOrdCost = 0;
  let sumOrdProfit = 0;

  const orderRows = sortedOrders.map((o) => {
    const items = Array.isArray(o.items) ? o.items : [];
    const qty = items.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
    const productsSummary = items.map((it) => `${it.quantity}x ${it.name}`).join(', ');
    const isCanceled = o.status === 'cancelado';
    if (!isCanceled) {
      sumOrdQty += qty;
      sumOrdRev += Number(o.totalRevenue) || 0;
      sumOrdCost += Number(o.totalCost) || 0;
      sumOrdProfit += Number(o.grossProfit) || 0;
    }
    return [
      { v: o.id || '', s: S.CENTER },
      { v: fmtDate(o.date || o.createdAt), s: S.CENTER },
      { v: fmtTime(o.createdAt), s: S.CENTER },
      { v: o.customerName || '', s: S.TEXT },
      { v: o.customerPhone || '', s: S.CENTER },
      { v: o.paymentMethodLabel || o.paymentMethodId || 'No especificado', s: S.CENTER },
      { v: o.paymentReference || '', s: S.CENTER },
      { v: o.status || '', s: S.CENTER },
      { v: productsSummary, s: S.TEXT },
      { v: qty, s: S.INT },
      { v: round2(o.totalRevenue), s: S.MONEY },
      { v: round2(o.totalCost), s: S.MONEY },
      { v: round2(o.grossProfit), s: S.MONEY },
      { v: o.paymentReceipt && o.paymentReceipt.url ? 'Sí' : 'No', s: S.CENTER }
    ];
  });
  const orderTotal = [
    { v: 'TOTAL VÁLIDOS', s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: 'Sin pedidos cancelados', s: S.TOTAL_TEXT },
    { v: sumOrdQty, s: S.TOTAL_INT },
    { v: round2(sumOrdRev), s: S.TOTAL_MONEY },
    { v: round2(sumOrdCost), s: S.TOTAL_MONEY },
    { v: round2(sumOrdProfit), s: S.TOTAL_MONEY },
    { v: '', s: S.TOTAL_TEXT }
  ];

  // 3. Detalle por Producto Vendido
  const lineRows = [];
  let sumLineQty = 0;
  let sumLineRev = 0;
  let sumLineCost = 0;
  let sumLineProfit = 0;

  for (const o of sortedOrders) {
    const isCanceled = o.status === 'cancelado';
    for (const it of o.items || []) {
      const qty = Number(it.quantity) || 0;
      const unitPrice = Number(it.unitPrice) || 0;
      const unitCost = Number(it.unitCost) || 0;
      const subRev = round2(unitPrice * qty);
      const subCost = round2(unitCost * qty);
      const subProfit = round2(subRev - subCost);
      if (!isCanceled) {
        sumLineQty += qty;
        sumLineRev += subRev;
        sumLineCost += subCost;
        sumLineProfit += subProfit;
      }
      lineRows.push([
        { v: o.id || '', s: S.CENTER },
        { v: fmtDate(o.date || o.createdAt), s: S.CENTER },
        { v: o.status || '', s: S.CENTER },
        { v: o.customerName || '', s: S.TEXT },
        { v: it.name || '', s: S.TEXT },
        { v: it.referenceCode || '', s: S.CENTER },
        { v: qty, s: S.INT },
        { v: round2(unitPrice), s: S.MONEY },
        { v: round2(unitCost), s: S.MONEY },
        { v: subRev, s: S.MONEY },
        { v: subCost, s: S.MONEY },
        { v: subProfit, s: S.MONEY }
      ]);
    }
  }
  const lineTotal = [
    { v: 'TOTAL VÁLIDOS', s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: sumLineQty, s: S.TOTAL_INT },
    { v: '', s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: round2(sumLineRev), s: S.TOTAL_MONEY },
    { v: round2(sumLineCost), s: S.TOTAL_MONEY },
    { v: round2(sumLineProfit), s: S.TOTAL_MONEY }
  ];

  // 4. Catálogo de Productos
  let sumStock = 0;
  let sumStockValue = 0;
  const productRows = (db.products || []).map((p) => {
    const price = Number(p.price) || 0;
    const cost = Number(p.cost) || 0;
    const unitProfit = round2(price - cost);
    const margin = price > 0 ? unitProfit / price : 0;
    const stock = Number(p.stock) || 0;
    const stockValue = round2(stock * cost);
    sumStock += stock;
    sumStockValue += stockValue;
    return [
      { v: p.id || '', s: S.TEXT },
      { v: p.name || '', s: S.TEXT },
      { v: p.category || '', s: S.CENTER },
      { v: p.referenceCode || '', s: S.CENTER },
      { v: round2(price), s: S.MONEY },
      { v: round2(cost), s: S.MONEY },
      { v: unitProfit, s: S.MONEY },
      { v: margin, s: S.PERCENT },
      { v: stock, s: S.INT },
      { v: stockValue, s: S.MONEY }
    ];
  });
  const productTotal = [
    { v: 'TOTAL', s: S.TOTAL_TEXT },
    { v: `${productRows.length} productos`, s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: sumStock, s: S.TOTAL_INT },
    { v: round2(sumStockValue), s: S.TOTAL_MONEY }
  ];

  // 5. Gastos y Pérdidas
  const sortedExpenses = [...(db.expenses || [])].sort((a, b) =>
    String(b.date || b.createdAt || '').localeCompare(String(a.date || a.createdAt || ''))
  );
  let sumExpenses = 0;
  const expenseRows = sortedExpenses.map((e) => {
    const amount = round2(e.amount);
    sumExpenses += amount;
    return [
      { v: e.id || '', s: S.CENTER },
      { v: fmtDate(e.date || e.createdAt), s: S.CENTER },
      { v: e.type === 'perdida' ? 'Pérdida' : 'Gasto', s: S.CENTER },
      { v: e.category || '', s: S.TEXT },
      { v: e.description || '', s: S.TEXT },
      { v: amount, s: S.MONEY }
    ];
  });
  const expenseTotal = [
    { v: 'TOTAL', s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: `${expenseRows.length} registros`, s: S.TOTAL_TEXT },
    { v: round2(sumExpenses), s: S.TOTAL_MONEY }
  ];

  // 6. Clientes Registrados
  let sumCustOrders = 0;
  let sumCustSpent = 0;
  const customerRows = (db.customers || []).map((c) => {
    const custOrders = (db.orders || []).filter((o) => o.customerId === c.id && o.status !== 'cancelado');
    const ordersCount = custOrders.length;
    const totalSpent = round2(custOrders.reduce((s, o) => s + (Number(o.totalRevenue) || 0), 0));
    sumCustOrders += ordersCount;
    sumCustSpent += totalSpent;
    return [
      { v: c.id || '', s: S.TEXT },
      { v: c.name || '', s: S.TEXT },
      { v: c.username ? `@${c.username}` : '', s: S.CENTER },
      { v: c.phone || '', s: S.CENTER },
      { v: ordersCount, s: S.INT },
      { v: totalSpent, s: S.MONEY },
      { v: fmtDate(c.createdAt), s: S.CENTER }
    ];
  });
  const customerTotal = [
    { v: 'TOTAL', s: S.TOTAL_TEXT },
    { v: `${customerRows.length} clientes`, s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: '', s: S.TOTAL_TEXT },
    { v: sumCustOrders, s: S.TOTAL_INT },
    { v: round2(sumCustSpent), s: S.TOTAL_MONEY },
    { v: '', s: S.TOTAL_TEXT }
  ];

  return buildWorkbookBuffer([
    {
      name: 'Resumen Diario',
      title: 'Resumen Financiero Diario (Ganancias y Pérdidas)',
      subtitle,
      headers: [
        'Fecha',
        'Pedidos Válidos',
        'Ingresos Ventas',
        'Costo Productos',
        'Ganancia Bruta',
        'Gastos / Pérdidas',
        'Balance Neto',
        'Resultado'
      ],
      rows: dailyRows,
      totalRow: dailyTotal,
      colWidths: [14, 16, 18, 18, 18, 18, 18, 14]
    },
    {
      name: 'Ventas y Pedidos',
      title: 'Registro Completo de Ventas y Pedidos',
      subtitle,
      headers: [
        'ID Pedido',
        'Fecha',
        'Hora',
        'Cliente',
        'Teléfono',
        'Método Pago',
        'Ref. Pago',
        'Estado',
        'Productos Vendidos',
        'Cant. Ítems',
        'Ingresos',
        'Costo',
        'Ganancia Bruta',
        'Comprobante'
      ],
      rows: orderRows,
      totalRow: orderTotal,
      colWidths: [13, 13, 10, 24, 17, 15, 16, 13, 38, 12, 15, 15, 15, 14]
    },
    {
      name: 'Detalle Productos',
      title: 'Detalle de Productos Vendidos por Pedido',
      subtitle,
      headers: [
        'ID Pedido',
        'Fecha',
        'Estado',
        'Cliente',
        'Producto',
        'Referencia',
        'Cantidad',
        'Precio Unit.',
        'Costo Unit.',
        'Subtotal Venta',
        'Subtotal Costo',
        'Ganancia'
      ],
      rows: lineRows,
      totalRow: lineTotal,
      colWidths: [13, 13, 13, 24, 30, 15, 11, 14, 14, 15, 15, 15]
    },
    {
      name: 'Productos',
      title: 'Catálogo e Inventario de Productos',
      subtitle,
      headers: [
        'ID',
        'Nombre del Producto',
        'Categoría',
        'Referencia',
        'Precio Venta',
        'Costo Unit.',
        'Ganancia Unit.',
        'Margen %',
        'Stock',
        'Valor en Costo'
      ],
      rows: productRows,
      totalRow: productTotal,
      colWidths: [20, 30, 16, 15, 15, 15, 15, 12, 10, 16]
    },
    {
      name: 'Gastos y Pérdidas',
      title: 'Registro de Gastos Operativos y Pérdidas',
      subtitle,
      headers: ['ID', 'Fecha', 'Tipo', 'Categoría', 'Descripción', 'Monto'],
      rows: expenseRows,
      totalRow: expenseTotal,
      colWidths: [18, 13, 12, 22, 42, 15]
    },
    {
      name: 'Clientes',
      title: 'Clientes Registrados y Compras',
      subtitle,
      headers: ['ID', 'Nombre', 'Usuario', 'Teléfono / WhatsApp', 'Pedidos Válidos', 'Total Comprado', 'Fecha Registro'],
      rows: customerRows,
      totalRow: customerTotal,
      colWidths: [18, 28, 16, 19, 15, 17, 15]
    }
  ]);
}

module.exports = { generateSalesExcel };
