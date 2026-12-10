import type { InvoiceRecord } from './types';

function makeFingerPrint(rec: InvoiceRecord): string | null {
  const cleanedNum = rec.invoiceNumber.trim();
  if (cleanedNum.length >= 6) {
    return `num:${rec.kind === 'didi_itinerary' ? 'itn' : 'inv'}:${cleanedNum}`;
  }
  if (rec.amount > 0 && rec.issueDate && rec.sellerName && rec.kind !== 'scanned_image') {
    return `meta:${rec.kind}:${rec.issueDate}:${rec.amount.toFixed(2)}:${rec.sellerName}`;
  }
  return null;
}

export function applyDeduplication(records: InvoiceRecord[]): InvoiceRecord[] {
  const seen = new Map<string, string>();
  return records.map((rec) => {
    const fp = makeFingerPrint(rec);
    if (!fp) {
      return {
        ...rec,
        isDuplicate: false,
        duplicateOfId: null,
        duplicateReason: null,
      };
    }
    const existingId = seen.get(fp);
    if (existingId && existingId !== rec.id) {
      return {
        ...rec,
        isDuplicate: true,
        duplicateOfId: existingId,
        duplicateReason: rec.invoiceNumber
          ? `与前票发票号 ${rec.invoiceNumber} 重复`
          : `与前票日期/金额/商户完全一致`,
      };
    }
    seen.set(fp, rec.id);
    return {
      ...rec,
      isDuplicate: false,
      duplicateOfId: null,
      duplicateReason: null,
    };
  });
}

export function excludeDuplicates(records: InvoiceRecord[]): InvoiceRecord[] {
  return records.map((rec) => (rec.isDuplicate ? { ...rec, selected: false } : rec));
}
