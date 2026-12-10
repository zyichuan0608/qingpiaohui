import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { toChineseUppercaseAmount } from './chineseAmount';
import type { InvoiceRecord } from './types';

export function buildSummaryWorkbookBytes(records: InvoiceRecord[]): Uint8Array {
  const active = records.filter((r) => r.selected);

  const detailRows = active.map((rec, idx) => ({
    序号: idx + 1,
    原文件名: rec.fileName,
    单据类型: rec.kindLabel,
    发票号码: rec.invoiceNumber || '-',
    开票日期: rec.issueDate || '-',
    费用分类: rec.category,
    销售方名称: rec.sellerName,
    '金额(元)': Number((rec.amount - rec.taxAmount).toFixed(2)),
    '税额(元)': Number(rec.taxAmount.toFixed(2)),
    '价税合计(元)': Number(rec.amount.toFixed(2)),
    查重与配对状态: rec.isDuplicate
      ? '⚠ 重复票据'
      : rec.pairId
        ? `滴滴已配对(${rec.pairId})`
        : '正常',
  }));

  // 合计行仅计入非行程单或未配对金额，避免滴滴发票与行程单金额重复加总
  const sumAmount = active.reduce((sum, rec) => {
    if (rec.kind === 'didi_itinerary' && rec.pairId) {
      return sum;
    }
    return sum + rec.amount;
  }, 0);
  const sumTax = active.reduce((sum, rec) => sum + rec.taxAmount, 0);

  const summaryRows = [
    ...detailRows,
    {
      序号: '合计',
      原文件名: `共 ${active.length} 份单据`,
      单据类型: '',
      发票号码: '',
      开票日期: '',
      费用分类: '人民币大写',
      销售方名称: toChineseUppercaseAmount(sumAmount),
      '金额(元)': Number((sumAmount - sumTax).toFixed(2)),
      '税额(元)': Number(sumTax.toFixed(2)),
      '价税合计(元)': Number(sumAmount.toFixed(2)),
      查重与配对状态: '',
    },
  ];

  const categoryTotals = new Map<string, { count: number; amount: number }>();
  for (const rec of active) {
    if (rec.kind === 'didi_itinerary' && rec.pairId) continue;
    const cur = categoryTotals.get(rec.category) ?? { count: 0, amount: 0 };
    cur.count += 1;
    cur.amount += rec.amount;
    categoryTotals.set(rec.category, cur);
  }

  const categoryRows = Array.from(categoryTotals.entries()).map(([category, info]) => ({
    费用分类: category,
    有效票据数: info.count,
    '合计金额(元)': Number(info.amount.toFixed(2)),
  }));

  const wb = XLSX.utils.book_new();
  const wsDetail = XLSX.utils.json_to_sheet(summaryRows);
  wsDetail['!cols'] = [
    { wch: 6 },
    { wch: 28 },
    { wch: 16 },
    { wch: 22 },
    { wch: 12 },
    { wch: 12 },
    { wch: 26 },
    { wch: 12 },
    { wch: 10 },
    { wch: 14 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDetail, '发票明细');

  const wsCategory = XLSX.utils.json_to_sheet(categoryRows);
  wsCategory['!cols'] = [{ wch: 16 }, { wch: 14 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, wsCategory, '分类汇总');

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Uint8Array(out);
}

export function sanitizeFilenamePart(raw: string, fallback = '未命名'): string {
  const cleaned = raw
    .replace(/[\\/:*?"<>|\r\n\t]+/g, '_')
    .replace(/\s+/g, '')
    .slice(0, 36);
  return cleaned || fallback;
}

export async function buildRenamedZipBytes(records: InvoiceRecord[]): Promise<Uint8Array> {
  const active = records.filter((r) => r.selected);
  const zip = new JSZip();
  const usedNames = new Map<string, number>();

  for (const rec of active) {
    const datePart = sanitizeFilenamePart(rec.issueDate || '未知日期', '未知日期');
    const catPart = sanitizeFilenamePart(rec.category, '其他');
    const amtPart = `${rec.amount.toFixed(2)}元`;
    const sellerPart = sanitizeFilenamePart(rec.sellerName, '未知商户');
    const suffix = rec.kind === 'didi_itinerary' ? '_行程单' : '';
    const pageTag = rec.sourcePageIndex !== undefined ? `_P${rec.sourcePageIndex + 1}` : '';
    const base = `${datePart}_${catPart}_${amtPart}_${sellerPart}${suffix}${pageTag}`;
    const ext = `.${rec.fileExt}`;

    const count = usedNames.get(`${base}${ext}`) ?? 0;
    usedNames.set(`${base}${ext}`, count + 1);
    const finalName = count === 0 ? `${base}${ext}` : `${base}_${count + 1}${ext}`;
    zip.file(finalName, Uint8Array.from(rec.rawBytes));
  }

  return zip.generateAsync({ type: 'uint8array' });
}
