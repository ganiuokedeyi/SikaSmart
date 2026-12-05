/* ==========================================================================
   SIKASMART — xlsx.js
   Builds a real Excel (.xlsx) file in the browser, with no library:
   a styled header row, sensible column widths, real dates, money with its
   currency symbol, a frozen header and filter buttons.

   An .xlsx file is a zip of small XML files, so this file also contains a
   tiny zip writer (no compression, which is fine for a spreadsheet this size).

   SikaXlsx.transactions(list, symbols) -> Uint8Array
   ========================================================================== */

(function (root) {
  'use strict';

  /* ---------- zip (stored, no compression) ---------- */
  var crcTable = null;
  function crc32(bytes) {
    if (!crcTable) {
      crcTable = [];
      for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  function utf8(str) { return new TextEncoder().encode(str); }
  function u16(v) { return [v & 255, (v >>> 8) & 255]; }
  function u32(v) { return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]; }

  function zip(files) {
    var parts = [], central = [], offset = 0;
    var dosTime = 0, dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;
    files.forEach(function (f) {
      var name = utf8(f.name), data = utf8(f.text), crc = crc32(data);
      var local = [].concat(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(dosTime), u16(dosDate), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0));
      parts.push(new Uint8Array(local), name, data);
      central.push(new Uint8Array([].concat(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(dosTime), u16(dosDate), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset))), name);
      offset += local.length + name.length + data.length;
    });
    var centralSize = 0; central.forEach(function (c) { centralSize += c.length; });
    var end = new Uint8Array([].concat(u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(centralSize), u32(offset), u16(0)));
    var all = parts.concat(central, [end]), total = 0;
    all.forEach(function (p) { total += p.length; });
    var out = new Uint8Array(total), at = 0;
    all.forEach(function (p) { out.set(p, at); at += p.length; });
    return out;
  }

  /* ---------- spreadsheet XML ---------- */
  function xml(text) {
    return String(text == null ? '' : text).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function colName(i) { return String.fromCharCode(65 + i); } // up to 26 columns is plenty here

  /* Excel counts days from 1899-12-30. */
  function serial(dateStr) {
    var p = String(dateStr).split('-');
    return Math.round((Date.UTC(+p[0], +p[1] - 1, +p[2]) - Date.UTC(1899, 11, 30)) / 86400000);
  }

  var MONEY_STYLE = { NGN: 4, USD: 5, GBP: 6, EUR: 7 };

  function stylesXml(symbols) {
    function fmt(code) { return '&quot;' + xml(symbols[code] || code + ' ') + '&quot;#,##0.00'; }
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<numFmts count="5"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/>' +
      '<numFmt numFmtId="165" formatCode="' + fmt('NGN') + '"/><numFmt numFmtId="166" formatCode="' + fmt('USD') + '"/>' +
      '<numFmt numFmtId="167" formatCode="' + fmt('GBP') + '"/><numFmt numFmtId="168" formatCode="' + fmt('EUR') + '"/></numFmts>' +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>' +
      '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FF0A6EA6"/><bgColor indexed="64"/></patternFill></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="8">' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
      '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="left"/></xf>' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
      '<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
      '<xf numFmtId="167" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
      '<xf numFmtId="168" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
      '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  }

  /* rows: arrays of { v: value, s: 'text' | 'date' | 'money', cur: 'NGN' } ; header: array of strings */
  function sheetXml(header, rows) {
    var widths = header.map(function (h) { return h.length + 4; });
    rows.forEach(function (r) {
      r.forEach(function (c, i) {
        var len = c.s === 'date' ? 12 : c.s === 'money' ? 16 : String(c.v).length + 2;
        if (len > widths[i]) widths[i] = len;
      });
    });
    var cols = widths.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + Math.max(10, Math.min(w, 48)) + '" customWidth="1"/>'; }).join('');
    var data = '<row r="1" ht="22" customHeight="1">' + header.map(function (h, i) { return '<c r="' + colName(i) + '1" s="1" t="inlineStr"><is><t>' + xml(h) + '</t></is></c>'; }).join('') + '</row>';
    rows.forEach(function (r, n) {
      var rn = n + 2;
      data += '<row r="' + rn + '">' + r.map(function (c, i) {
        var ref = colName(i) + rn;
        if (c.s === 'date') return '<c r="' + ref + '" s="2"><v>' + serial(c.v) + '</v></c>';
        if (c.s === 'money') return '<c r="' + ref + '" s="' + (MONEY_STYLE[c.cur] || 4) + '"><v>' + c.v + '</v></c>';
        if (c.v === '' || c.v == null) return '';
        return '<c r="' + ref + '" s="3" t="inlineStr"><is><t xml:space="preserve">' + xml(c.v) + '</t></is></c>';
      }).join('') + '</row>';
    });
    var last = colName(header.length - 1) + (rows.length + 1);
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:' + last + '"/>' +
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>' +
      '<sheetFormatPr defaultRowHeight="15"/><cols>' + cols + '</cols><sheetData>' + data + '</sheetData>' +
      '<autoFilter ref="A1:' + last + '"/></worksheet>';
  }

  function workbook(sheetName, header, rows, symbols) {
    var name = String(sheetName || 'Transactions').replace(/[\[\]:*?\/\\]/g, ' ').slice(0, 31);
    return zip([
      { name: '[Content_Types].xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
      { name: '_rels/.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="' + xml(name) + '" sheetId="1" r:id="rId1"/></sheets></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
      { name: 'xl/styles.xml', text: stylesXml(symbols) },
      { name: 'xl/worksheets/sheet1.xml', text: sheetXml(header, rows) }
    ]);
  }

  function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }

  /* list: SikaStore transactions; symbols: { NGN: '₦', ... }. Amounts are stored in minor units. */
  function transactions(list, symbols, sheetName) {
    var header = ['Date', 'Type', 'Description', 'Category', 'Currency', 'Amount', 'Note'];
    var rows = list.map(function (t) {
      return [
        { v: t.date, s: 'date' }, { v: cap(t.type), s: 'text' }, { v: t.name, s: 'text' }, { v: t.category, s: 'text' },
        { v: t.currency, s: 'text' }, { v: (t.amountMinor / 100).toFixed(2), s: 'money', cur: t.currency }, { v: t.note, s: 'text' }
      ];
    });
    return workbook(sheetName, header, rows, symbols || {});
  }

  root.SikaXlsx = { transactions: transactions };
})(typeof window !== 'undefined' ? window : globalThis);
