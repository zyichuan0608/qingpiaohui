import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { parseChineseUppercaseAmount, toChineseUppercaseAmount } from '../src/core/chineseAmount';
import { applyDeduplication, excludeDuplicates } from '../src/core/dedup';
import { buildRenamedZipBytes, buildSummaryWorkbookBytes, sanitizeFilenamePart } from '../src/core/exporter';
import { generateImposedA4Pdf } from '../src/core/imposition';
import { findBestSubset } from '../src/core/matcher';
import { pairDidiDocuments } from '../src/core/pairing';
import { parseInvoiceFiles, parseInvoicePdfText, parseInvoiceText, parseInvoiceXmlText } from '../src/core/parser';

async function createSamplePdfBytes(asciiText: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 420]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText(asciiText, { x: 40, y: 340, size: 12, font });
  return doc.save();
}

describe('Core Invoice Processing Engine', () => {
  it('converts Chinese RMB uppercase amounts accurately across edge cases', () => {
    expect(toChineseUppercaseAmount(0)).toBe('零元整');
    expect(toChineseUppercaseAmount(1280.5)).toBe('壹仟贰佰捌拾元伍角整');
    expect(toChineseUppercaseAmount(10004.05)).toBe('壹万零肆元零伍分');
    expect(toChineseUppercaseAmount(64.5)).toBe('陆拾肆元伍角整');
    expect(parseChineseUppercaseAmount('壹拾捌元整')).toBe(18);
    expect(parseChineseUppercaseAmount('柒仟陆佰零肆元伍角')).toBe(7604.5);
    expect(parseChineseUppercaseAmount('壹万零肆元零伍分')).toBe(10004.05);
  });

  it('parses noisy Windows OCR text from scanned medical receipts and supports PNG image A4 imposition', async () => {
    const noisyPage1 = `
上 海 市
票 据 代 码 ： 31060126
票 据 号 码 .
· 0943446410
开 票 日 期 ： 2026 一 12 一 09
金 额 合 计 〔 大 写 ） 壹 拾 捌 元 整
（ 小 写 ） 1 & 00
个 人 现 金 支 付 ： 18 ． 00
收 款 单 位 （ 章 ） ： 上 海 市 徐 汇 区 牙 病 防 治 所 ）
`;
    const noisyPage2 = `
上 海 市
票 锯 号 码 .
- 0943447520
开 票 日 期 ： 2026 一 12 一 09
金 额 合 计 〔 大 写 ） 柒 仟 陆 佰 零 肆 元 伍 角
〈 小 写 ） 7 ， 60 生 50
个 人 现 金 支 付 ： 7604 ． 50
收 款 单 位 （ 章 ） ： 上 海 市 徐 汇 区 牙 病 防 治 所 ）
`;
    // Minimal valid 1x1 PNG bytes
    const pngBytes = Uint8Array.from(
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64',
      ),
    );
    const rec1 = parseInvoiceText(noisyPage1, '医疗票.pdf（第1页）', pngBytes, 'm1', {
      fileExt: 'png',
      ocrApplied: true,
    });
    const rec2 = parseInvoiceText(noisyPage2, '医疗票.pdf（第2页）', pngBytes, 'm2', {
      fileExt: 'png',
      ocrApplied: true,
    });

    expect(rec1.kind).toBe('medical_receipt');
    expect(rec1.category).toBe('医疗健康');
    expect(rec1.invoiceNumber).toBe('0943446410');
    expect(rec1.issueDate).toBe('2026-12-09');
    expect(rec1.amount).toBe(18);

    expect(rec2.invoiceNumber).toBe('0943447520');
    expect(rec2.issueDate).toBe('2026-12-09');
    expect(rec2.amount).toBe(7604.5);

    const imposed = await generateImposedA4Pdf([rec1, rec2], { mode: '2up', showCutLines: true });
    expect(imposed.a4PageCount).toBe(1);
    expect(imposed.slotCount).toBe(2);
    const outPdf = await PDFDocument.load(imposed.pdfBytes);
    expect(outPdf.getPageCount()).toBe(1);

    const zipBytes = await buildRenamedZipBytes([rec1, rec2]);
    const zip = await JSZip.loadAsync(zipBytes);
    expect(Object.keys(zip.files).length).toBe(2);
  });

  it('handles Chinese filenames, spaces, empty files, corrupted PDFs, and XML invoices cleanly', async () => {
    const validPdf = await createSamplePdfBytes('Invoice No 24317000001234567890 Date 2026-12-08 Amount 128.50');
    const xmlStr = `<?xml version="1.0" encoding="UTF-8"?>
<EInvoice>
  <Header><EInvoiceNumber>24312000009988776655</EInvoiceNumber><IssueTime>2026-12-09</IssueTime></Header>
  <SellerInformation><SellerName>上海云端办公用品有限公司</SellerName></SellerInformation>
  <BasicInformation><TotalTaxAm>13.00</TotalTaxAm><TotalTax-includedAmount>113.00</TotalTax-includedAmount></BasicInformation>
</EInvoice>`;
    const encoder = new TextEncoder();

    const { result, truncatedCount } = await parseInvoiceFiles(
      [
        { name: '2026 餐饮 报销发票.pdf', bytes: validPdf },
        { name: '空文件 测试.pdf', bytes: new Uint8Array(0) },
        { name: '损坏的发票 文件.pdf', bytes: encoder.encode('NOT_A_REAL_PDF_FILE') },
        { name: '数电票 办公采购.xml', bytes: encoder.encode(xmlStr) },
      ],
      10,
    );

    expect(truncatedCount).toBe(0);
    expect(result.issues.length).toBe(2);
    expect(result.records.length).toBe(2);
    expect(result.records[0].isScanned).toBe(false);
    expect(result.records[1].fileExt).toBe('xml');
    expect(result.records[1].invoiceNumber).toBe('24312000009988776655');
    expect(result.records[1].amount).toBe(113);
    expect(result.records[1].category).toBe('办公采购');
  });

  it('detects and excludes duplicate invoices and pairs Didi invoices with itineraries', async () => {
    const dummyBytes = await createSamplePdfBytes('Sample');
    const r1 = parseInvoicePdfText(
      '电子发票（普通发票） 发票号码：24317000000000001111 开票日期：2026年12月05日 销售方名称：杭州星选餐饮有限公司 价税合计（小写）￥268.00 税额 ¥15.17',
      '餐饮_1.pdf',
      dummyBytes,
      'id_1',
    );
    const r2Dup = parseInvoicePdfText(
      '电子发票（普通发票） 发票号码：24317000000000001111 开票日期：2026年12月05日 销售方名称：杭州星选餐饮有限公司 价税合计（小写）￥268.00 税额 ¥15.17',
      '餐饮_1_副本.pdf',
      dummyBytes,
      'id_2',
    );
    const didiInv = parseInvoicePdfText(
      '滴滴出行科技有限公司 电子发票 发票号码：24317000000000002222 开票日期：2026-12-06 运输服务*客运服务费 价税合计（小写）¥64.50 税额 ¥1.88',
      '滴滴电子发票.pdf',
      dummyBytes,
      'id_3',
    );
    const didiItn = parseInvoicePdfText(
      '滴滴出行-行程单 申请日期：2026-12-06 乘车日期：2026-12-06 共 1 笔行程 合计 64.50 元 ¥64.50',
      '滴滴出行行程报销单.pdf',
      dummyBytes,
      'id_4',
    );

    const deduped = applyDeduplication([r1, r2Dup, didiInv, didiItn]);
    expect(deduped.filter((r) => r.isDuplicate).length).toBe(1);
    expect(deduped[1].isDuplicate).toBe(true);

    const cleaned = excludeDuplicates(deduped);
    expect(cleaned[1].selected).toBe(false);

    const paired = pairDidiDocuments(cleaned);
    expect(paired.result.pairs.length).toBe(1);
    expect(paired.result.pairs[0].invoiceId).toBe('id_3');
    expect(paired.result.pairs[0].itineraryId).toBe('id_4');
    expect(paired.result.pairs[0].amount).toBe(64.5);
  });

  it('computes optimal subset sum for reimbursement quota matching', async () => {
    const dummyBytes = new Uint8Array([1]);
    const mk = (id: string, amount: number) => ({
      ...parseInvoicePdfText(
        `发票号码：243100000000000000${id} 开票日期：2026-12-01 销售方名称：测试商户${id} 价税合计（小写）¥${amount.toFixed(2)}`,
        `${id}.pdf`,
        dummyBytes,
        id,
      ),
    });
    const list = [mk('10', 120.5), mk('11', 280.0), mk('12', 499.5), mk('13', 310.0)];
    const res = findBestSubset(list, 620, 'under_or_equal');
    expect(res.exact).toBe(true);
    expect(res.totalAmount).toBe(620);
    expect(res.matchedIds).toEqual(['10', '12']);
  });

  it('generates valid A4 imposition PDF, 2-sheet Excel workbook, and sanitized ZIP archive', async () => {
    const pdfA = await createSamplePdfBytes('Didi Invoice A 64.50');
    const pdfB = await createSamplePdfBytes('Didi Itinerary A 64.50');
    const xmlC = parseInvoiceXmlText(
      '<EInvoice><EInvoiceNumber>24310000000000009999</EInvoiceNumber><IssueTime>2026-12-07</IssueTime><SellerName>测试/特殊:商户*店</SellerName><TotalTax-includedAmount>200.00</TotalTax-includedAmount></EInvoice>',
      'xml_test.xml',
      new TextEncoder().encode('<xml/>'),
      'xml_1',
    )!;

    const recA = {
      ...parseInvoicePdfText(
        '滴滴出行科技有限公司 发票号码：24310000000000007777 开票日期：2026-12-07 价税合计（小写）¥64.50',
        'didi_a.pdf',
        pdfA,
        'a',
      ),
      kind: 'didi_invoice' as const,
    };
    const recB = {
      ...parseInvoicePdfText(
        '滴滴出行-行程单 申请日期：2026-12-07 合计 ¥64.50',
        'didi_b.pdf',
        pdfB,
        'b',
      ),
      kind: 'didi_itinerary' as const,
    };

    const paired = pairDidiDocuments([recA, recB, xmlC]);
    const imposed = await generateImposedA4Pdf(paired.records, {
      mode: 'didi-paired',
      showCutLines: true,
      pairs: paired.result.pairs,
    });
    expect(imposed.a4PageCount).toBe(2);
    expect(imposed.slotCount).toBe(3);

    const outDoc = await PDFDocument.load(imposed.pdfBytes);
    expect(outDoc.getPageCount()).toBe(2);

    const xlsxBytes = buildSummaryWorkbookBytes(paired.records);
    const wb = XLSX.read(xlsxBytes, { type: 'array' });
    expect(wb.SheetNames).toEqual(['发票明细', '分类汇总']);
    const sheetRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['发票明细']);
    expect(sheetRows[sheetRows.length - 1]['序号']).toBe('合计');
    expect(sheetRows[sheetRows.length - 1]['价税合计(元)']).toBe(264.5);

    expect(sanitizeFilenamePart('测试/特殊:商户*店?')).toBe('测试_特殊_商户_店_');
    const zipBytes = await buildRenamedZipBytes(paired.records);
    const zip = await JSZip.loadAsync(zipBytes);
    const names = Object.keys(zip.files);
    expect(names.length).toBe(3);
    expect(names.some((n) => n.includes('64.50元') && n.includes('_行程单.pdf'))).toBe(true);
  });
});
