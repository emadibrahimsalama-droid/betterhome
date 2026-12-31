// The warehouse report as a PDF and as a workbook. It reuses the takeoff
// report's renderer, so the two documents look like they came from the same
// program, and it is loaded on demand: the store screen itself never pays for
// the PDF code.

import { BRAND } from '../brand';
import {
  CONTENT_H,
  CONTENT_W,
  FONT,
  MARGIN,
  PAGE_H,
  PAGE_W,
  esc,
  jpegBytes,
  logoDataUri,
  measure,
  pdfFromPages,
  rasterize,
  sheetXml,
  zip,
} from './report';
import type { DailyReport, DailyReportItem, DailyReportMovement, DailyReportPermit } from '../data/warehouse';

export { saveBlob } from './report';

const KIND: Record<string, string> = { in: 'وارد', out: 'منصرف', void: 'إلغاء' };

function n(value: number): string {
  const rounded = Math.round((Number(value) || 0) * 1000) / 1000;
  return rounded.toLocaleString('en-US', { maximumFractionDigits: 3 });
}

function dayText(value: string): string {
  const date = new Date(value.length <= 10 ? `${value}T00:00:00` : value);
  try {
    return date.toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' });
  } catch {
    return value.slice(0, 10);
  }
}

function timeText(value: string): string {
  const date = new Date(value);
  try {
    return date.toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return value.slice(11, 16);
  }
}

function headHtml(report: DailyReport, logo: string): string {
  return `<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:14px;padding-bottom:10px;border-bottom:2px solid #0f6b5f">
      <div style="flex:1">
        <div style="font-size:19px;font-weight:bold;color:#1c1917">تقرير المخازن</div>
        <div style="font-size:11px;color:#5c4133;margin-top:4px">${esc(report.org)}</div>
        <div style="font-size:11px;color:#5c4133">${esc(BRAND.owner)} <span dir="ltr">${esc(BRAND.ownerPhone)}</span></div>
      </div>
      <div style="text-align:left">
        ${logo ? `<img src="${logo}" alt="" style="width:104px;height:auto;display:block;margin-bottom:4px" />` : ''}
        <div style="font-size:10px;color:#6b625c">${esc(dayText(report.date))}</div>
      </div>
    </div>`;
}

function summaryHtml(report: DailyReport): string {
  const cell = (label: string, value: string) =>
    `<div style="flex:1;padding:8px 10px;border:1px solid #e6e1dc;border-radius:6px;background:#f8f5f2">
        <div style="font-size:9.5px;color:#6b625c">${label}</div>
        <div style="font-size:15px;font-weight:bold;color:#0f6b5f" dir="ltr">${value}</div>
      </div>`;
  return `<div style="display:flex;gap:8px;margin-top:12px">
      ${cell('أصناف في المخزن', n(report.totals.items))}
      ${cell('حركات اليوم', n(report.totals.movements))}
      ${cell('وارد اليوم (حركات)', n(report.totals.in))}
      ${cell('منصرف اليوم (حركات)', n(report.totals.out))}
      ${cell('إلغاء', n(report.totals.void))}
      ${cell('أصناف اتجردت', n(report.totals.counted || 0))}
      ${cell('فروق في الجرد', n(report.totals.variances || 0))}
    </div>`;
}

function tableHead(title: string, columns: string[]): string {
  return `<div style="margin-top:16px;font-size:12px;font-weight:bold;color:#1c1917;padding-bottom:6px">${esc(title)}</div>
    <div style="display:flex;background:#0f6b5f;color:#fff;font-size:9.5px;font-weight:bold;padding:6px 8px;border-radius:4px 4px 0 0">
      ${columns.map((column) => `<div style="flex:1;text-align:center">${esc(column)}</div>`).join('')}
    </div>`;
}

function itemRow(item: DailyReportItem): string {
  const cell = (value: string, strong = false) =>
    `<div style="flex:1;text-align:center;${strong ? 'font-weight:bold;' : ''}" dir="ltr">${value}</div>`;
  return `<div style="display:flex;align-items:center;padding:6px 8px;border:1px solid #e6e1dc;border-top:0;font-size:10px">
      <div style="flex:2;text-align:right;font-weight:bold">${esc(item.name)}</div>
      <div style="flex:0.6;text-align:center;color:#6b625c">${esc(item.unit)}</div>
      ${cell(n(item.opening))}
      ${cell(n(item.in))}
      ${cell(n(item.out))}
      ${cell(item.returned ? n(item.returned) : '—')}
      ${cell(item.cancelled ? n(item.cancelled) : '—')}
      ${cell(n(item.closing), true)}
      ${cell(item.counted === null || item.counted === void 0 ? '—' : n(item.counted))}
      ${cell(
        item.variance === null || item.variance === void 0
          ? '—'
          : `<span style="color:${item.variance === 0 ? '#0f6b5f' : '#a3432a'};font-weight:bold">${item.variance > 0 ? '+' : ''}${n(item.variance)}</span>`,
      )}
    </div>`;
}

function moveRow(move: DailyReportMovement): string {
  return `<div style="display:flex;align-items:flex-start;gap:6px;padding:6px 8px;border:1px solid #e6e1dc;border-top:0;font-size:9.5px">
      <div style="flex:0.8;text-align:center;font-weight:bold;color:${move.kind === 'in' ? '#0f6b5f' : move.kind === 'out' ? '#a3432a' : '#78716c'}">${KIND[move.kind] || move.kind}</div>
      <div style="flex:1.2;text-align:center" dir="ltr">${n(move.qty)} ${esc(move.unit)}</div>
      <div style="flex:2;text-align:right">
        <div style="font-weight:bold">${esc(move.item)}</div>
        <div style="color:#6b625c;margin-top:2px">
          ${esc(dayText(move.occurred_on))} ${esc(timeText(move.created_at))}
          ${move.engineer ? ` · استلم: ${esc(move.engineer)}` : ''}
          ${move.place ? ` · مكان الصرف: ${esc(move.place)}` : ''}
          ${move.supplier ? ` · المورد: ${esc(move.supplier)}` : ''}
          · سجّلها: ${esc(move.created_by_name || move.created_by_email || '—')}
        </div>
        ${move.note ? `<div style="color:#6b625c">${esc(move.note)}</div>` : ''}
        ${move.void_reason ? `<div style="color:#a3432a">سبب الإلغاء: ${esc(move.void_reason)}</div>` : ''}
      </div>
    </div>`;
}

// One permit in the appendix: the picture itself when it is an image, and a
// line with the file name when it is a PDF (a PDF cannot be printed inside the
// page, so it is named and left in the app).
function permitCard(permit: DailyReportPermit): { html: string; height: number } {
  const isImage = String(permit.mime_type || '').indexOf('image/') === 0 && permit.data_url;
  const head = `<div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:9.5px;color:#3d3733">
      <span style="font-weight:bold">${esc(permit.item)} · ${esc(KIND[permit.kind] || permit.kind)} ${n(permit.qty)} ${esc(permit.unit)}</span>
      <span style="color:#6b625c">${esc(dayText(permit.occurred_on))} · ${esc(permit.file_name)}</span>
    </div>`;
  if (isImage) {
    return {
      height: 268,
      html: `<div style="border:1px solid #e6e1dc;border-radius:6px;padding:6px;margin-top:6px">
          ${head}
          <div style="margin-top:4px;text-align:center"><img src="${permit.data_url}" alt="" style="max-width:100%;max-height:220px;object-fit:contain" /></div>
        </div>`,
    };
  }
  return {
    height: 44,
    html: `<div style="border:1px solid #e6e1dc;border-radius:6px;padding:8px;margin-top:6px">
        ${head}
        <div style="margin-top:3px;font-size:9px;color:#6b625c">مرفق ${String(permit.mime_type || '').indexOf('pdf') !== -1 ? 'PDF' : 'ملف'} — مفتوح من البرنامج</div>
      </div>`,
  };
}

function pageHtml(body: string, index: number, total: number, date: string): string {
  return `<div xmlns="http://www.w3.org/1999/xhtml" dir="rtl" style="position:relative;width:${PAGE_W}px;height:${PAGE_H}px;box-sizing:border-box;padding:${MARGIN}px;background:#ffffff;font-family:${FONT};color:#1c1917">
      ${body}
      <div style="position:absolute;bottom:18px;left:${MARGIN}px;right:${MARGIN}px;display:flex;justify-content:space-between;font-size:9px;color:#8a8078;border-top:1px solid #e6e1dc;padding-top:6px">
          <span dir="rtl">${esc(BRAND.owner)}</span>
          <span>تقرير المخازن · ${esc(dayText(date))}</span>
          <span dir="ltr">${index + 1} / ${total}</span>
      </div>
    </div>`;
}

export async function buildWarehousePdf(report: DailyReport): Promise<Blob> {
  const logo = await logoDataUri(BRAND.logo);
  const blocks: { html: string; height: number; kind: string }[] = [];
  const push = (html: string, kind: string) => blocks.push({ html, height: measure(html), kind });

  push(headHtml(report, logo), 'head');
  push(summaryHtml(report), 'summary');
  push(tableHead('أرصدة الأصناف والجرد', ['الصنف', 'الوحدة', 'أول اليوم', 'وارد', 'منصرف', 'مرتجع', 'ملغي', 'آخر اليوم', 'الجرد', 'الفرق']), 'thead');
  if (report.items.length === 0) {
    push('<div style="padding:10px;font-size:10px;color:#6b625c;border:1px solid #e6e1dc;border-top:0">مفيش أصناف مسجلة.</div>', 'row');
  }
  report.items.forEach((item) => push(itemRow(item), 'row'));

  if (report.movements.length) {
    push(tableHead('حركات اليوم بالتفصيل', ['النوع', 'الكمية', 'الصنف والتفاصيل']), 'thead');
    report.movements.forEach((move) => push(moveRow(move), 'row'));
  }

  // the permits come last, as an appendix, one card each
  if ((report.permits || []).length) {
    push(tableHead('أذون اليوم (مرفقات الحركات)', ['الإذن', '', 'الحركة']), 'thead');
    (report.permits || []).forEach((permit) => {
      const card = permitCard(permit);
      blocks.push({ html: card.html, height: card.height, kind: 'row' });
    });
  }

  const pages: string[][] = [];
  let current: string[] = [];
  let used = 0;
  blocks.forEach((block) => {
    if (used + block.height > CONTENT_H && current.length) {
      pages.push(current);
      current = [];
      used = 0;
      if (block.kind === 'row') {
        const head = blocks.find((entry) => entry.kind === 'thead' && entry.height > 0);
        if (head) {
          current.push(head.html);
          used += head.height;
        }
      }
    }
    current.push(block.html);
    used += block.height;
  });
  if (current.length) pages.push(current);

  const images = [];
  for (let index = 0; index < pages.length; index += 1) {
    const canvas = await rasterize(pageHtml(pages[index].join(''), index, pages.length, report.date));
    images.push({ bytes: jpegBytes(canvas), width: canvas.width, height: canvas.height });
  }
  return new Blob([pdfFromPages(images) as unknown as BlobPart], { type: 'application/pdf' });
}

export async function buildWarehouseXlsx(report: DailyReport): Promise<Blob> {
  const encoder = new TextEncoder();
  const round = (value: number) => Math.round((Number(value) || 0) * 1000) / 1000;

  const balanceRows: any[] = [];
  balanceRows.push([null, null, { v: `تقرير المخازن — ${dayText(report.date)}`, s: 2 }]);
  balanceRows.push([null, null, { v: report.org, s: 1 }]);
  balanceRows.push([null, null, { v: BRAND.owner, s: 4 }]);
  balanceRows.push([]);
  balanceRows.push(['الصنف', 'الوحدة', 'أول اليوم', 'وارد', 'منصرف', 'مرتجع بإلغاء', 'وارد ملغي', 'آخر اليوم', 'الجرد', 'الفرق', 'ملاحظة الجرد'].map((label) => ({ v: label, s: 3 })));
  report.items.forEach((item) => {
    balanceRows.push([
      { v: item.name },
      { v: item.unit },
      { v: round(item.opening) },
      { v: round(item.in) },
      { v: round(item.out) },
      { v: round(item.returned) },
      { v: round(item.cancelled) },
      { v: round(item.closing) },
      { v: item.counted === null || item.counted === void 0 ? null : round(item.counted) },
      { v: item.variance === null || item.variance === void 0 ? null : round(item.variance) },
      { v: item.count_note || '' },
    ]);
  });

  const moveRows: any[] = [];
  moveRows.push([null, null, { v: `حركات ${dayText(report.date)}`, s: 2 }]);
  moveRows.push([]);
  moveRows.push(['الصنف', 'الوحدة', 'النوع', 'الكمية', 'المهندس', 'مكان الصرف', 'المورد', 'التاريخ', 'الوقت', 'سجلها', 'ملاحظات', 'الأذون'].map((label) => ({ v: label, s: 3 })));
  const permitsByMovement = new Map<string, DailyReportPermit[]>();
  (report.permits || []).forEach((permit) => {
    const list = permitsByMovement.get(permit.movement_id) || [];
    list.push(permit);
    permitsByMovement.set(permit.movement_id, list);
  });
  report.movements.forEach((move) => {
    moveRows.push([
      { v: move.item },
      { v: move.unit },
      { v: KIND[move.kind] || move.kind },
      { v: round(move.qty) },
      { v: move.engineer || '' },
      { v: move.place || '' },
      { v: move.supplier || '' },
      { v: move.occurred_on },
      { v: timeText(move.created_at) },
      { v: move.created_by_name || move.created_by_email || '' },
      { v: move.note || (move.void_reason ? `سبب الإلغاء: ${move.void_reason}` : '') },
      { v: (permitsByMovement.get(move.id) || []).map((permit) => permit.file_name).join(' · ') },
    ]);
  });

  // a sheet of their own for the permits, so the file names survive a filter
  const permitRows: any[] = [];
  permitRows.push([null, null, { v: `أذون ${dayText(report.date)}`, s: 2 }]);
  permitRows.push([]);
  permitRows.push(['الصنف', 'الحركة', 'الكمية', 'الوحدة', 'التاريخ', 'نوع الإذن', 'اسم الملف'].map((label) => ({ v: label, s: 3 })));
  (report.permits || []).forEach((permit) => {
    const type = String(permit.mime_type || '');
    permitRows.push([
      { v: permit.item },
      { v: KIND[permit.kind] || permit.kind },
      { v: round(permit.qty) },
      { v: permit.unit },
      { v: permit.occurred_on },
      { v: type.indexOf('image/') === 0 ? 'صورة' : type.indexOf('pdf') !== -1 ? 'PDF' : 'ملف' },
      { v: permit.file_name },
    ]);
  });
  if (!(report.permits || []).length) permitRows.push([{ v: 'مفيش أذون مرفقة على حركات اليوم.' }]);

  const sheet1 = sheetXml(balanceRows, [28, 10, 12, 12, 12, 14, 14, 12, 12, 12, 26], { freeze: 5, print: true });
  const sheet2 = sheetXml(moveRows, [28, 10, 10, 12, 20, 24, 18, 12, 10, 26, 26, 30], { freeze: 3, print: true });
  const sheet3 = sheetXml(permitRows, [28, 10, 12, 10, 12, 10, 40], { freeze: 3, print: true });
  const files = [
    {
      name: '[Content_Types].xml',
      data: encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`),
    },
    {
      name: '_rels/.rels',
      data: encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    },
    {
      name: 'xl/workbook.xml',
      data: encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="الأرصدة" sheetId="1" r:id="rId1"/><sheet name="الحركات" sheetId="2" r:id="rId2"/><sheet name="الأذون" sheetId="3" r:id="rId4"/></sheets></workbook>`),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/></Relationships>`),
    },
    {
      name: 'xl/styles.xml',
      data: encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="5"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font><font><b/><sz val="14"/><name val="Arial"/></font><font><b/><sz val="16"/><color rgb="FF2A1810"/><name val="Arial"/></font><font><b/><sz val="12"/><color rgb="FF2A1810"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF2EDE7"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFD8D0C8"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/><xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`),
    },
    { name: 'xl/worksheets/sheet1.xml', data: encoder.encode(sheet1) },
    { name: 'xl/worksheets/sheet2.xml', data: encoder.encode(sheet2) },
    { name: 'xl/worksheets/sheet3.xml', data: encoder.encode(sheet3) },
  ];
  const bytes = zip(files);
  return new Blob([bytes as unknown as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export const WAREHOUSE_CONTENT_WIDTH = CONTENT_W;
