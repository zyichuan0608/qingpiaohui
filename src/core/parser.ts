import type { PDFPageProxy } from 'pdfjs-dist/types/src/display/api';
import { parseChineseUppercaseAmount } from './chineseAmount';
import { convertImageBytesToPng, isLocalOcrAvailable, recognizeImageLocally } from './ocrClient';
import type {
  DocumentKind,
  ExpenseCategory,
  InvoiceRecord,
  ParseBatchResult,
  ParseIssue,
  SupportedFileExt,
} from './types';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

let pdfjsPromise: Promise<typeof import('pdfjs-dist/legacy/build/pdf.mjs')> | null = null;

async function getPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist/legacy/build/pdf.mjs').then((mod) => {
      const isVitest = typeof process !== 'undefined' && Boolean(process.env?.VITEST);
      if (!isVitest && typeof window !== 'undefined' && workerUrl) {
        mod.GlobalWorkerOptions.workerSrc = workerUrl;
      }
      return mod;
    });
  }
  return pdfjsPromise;
}

export interface RawInputFile {
  name: string;
  bytes: Uint8Array;
}

export interface ParseInvoiceOptions {
  enableOcr?: boolean;
  onProgress?: (message: string) => void;
}

/**
 * Clean Windows OCR noise: remove redundant spaces between CJK chars & digits, normalize punctuation.
 */
export function normalizeOcrText(raw: string): string {
  let s = raw
    .replace(/\u00a0/g, ' ')
    .replace(/[：]/g, ':')
    .replace(/[（〔〈]/g, '(')
    .replace(/[）〕〉]/g, ')')
    .replace(/[．。]/g, '.')
    .replace(/[，]/g, ',')
    .replace(/[；]/g, ';');

  // Remove whitespace between CJK characters (Windows OCR inserts spaces between every Chinese char)
  s = s.replace(/([\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/g, '$1');
  s = s.replace(/([\u4e00-\u9fff])\s+([:().,、])/g, '$1$2');
  s = s.replace(/([:().,、])\s+([\u4e00-\u9fff])/g, '$1$2');

  // Fix date separators like 2026一12一09 or 2026 — 12 — 09
  s = s.replace(/(20\d{2})\s*[一—–-]\s*(\d{1,2})\s*[一—–-]\s*(\d{1,2})/g, '$1-$2-$3');

  // Fix spaces inside decimal numbers like "18 . 00" or "7, 604 . 50"
  s = s.replace(/(\d)\s*,\s*(\d)/g, '$1,$2');
  s = s.replace(/(\d)\s*\.\s*(\d{2})/g, '$1.$2');
  s = s.replace(/[ \t]+/g, ' ');
  return s;
}

function normalizeDate(raw: string): string {
  const m = raw.match(/(20\d{2})\s*[年\-/.一—]\s*(\d{1,2})\s*[月\-/.一—]\s*(\d{1,2})/);
  if (!m) return '';
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

function parseMoney(raw: string): number {
  const cleaned = raw.replace(/[¥￥,\s元]/g, '');
  const val = Number.parseFloat(cleaned);
  return Number.isFinite(val) ? Math.round(val * 100) / 100 : 0;
}

export function inferExpenseCategory(text: string, kind: DocumentKind, fileName: string): ExpenseCategory {
  const combined = `${text} ${fileName}`;
  if (
    kind === 'medical_receipt' ||
    /医疗|门诊|医院|牙病|诊察费|西药费|卫生材料|手术费|检查费|医保|财政部全国财政电子票据/.test(combined)
  ) {
    return '医疗健康';
  }
  if (
    kind === 'didi_invoice' ||
    kind === 'didi_itinerary' ||
    kind === 'train_ticket' ||
    /滴滴|出行|网约车|出租车|铁路|火车|高铁|客票|机票|航空|地铁|高速通行/.test(combined)
  ) {
    return '交通出行';
  }
  if (/餐饮|餐费|美食|咖啡|星巴克|瑞幸|肯德基|麦当劳|海底捞|外卖/.test(combined)) {
    return '餐饮美食';
  }
  if (/酒店|住宿|宾馆|旅馆|民宿|房费|亚朵|全季|如家|汉庭/.test(combined)) {
    return '住宿差旅';
  }
  if (/办公|文具|打印|耗材|设备|电子产品|纸张|墨盒|软件|图书/.test(combined)) {
    return '办公采购';
  }
  return '其他';
}

export function kindToLabel(kind: DocumentKind): string {
  switch (kind) {
    case 'didi_invoice':
      return '滴滴电子发票';
    case 'didi_itinerary':
      return '滴滴行程单';
    case 'train_ticket':
      return '铁路/出行票据';
    case 'medical_receipt':
      return '财政医疗票据';
    case 'vat_invoice':
      return '增值税/数电发票';
    case 'scanned_image':
      return '扫描/图片(待补)';
    default:
      return '其他票据';
  }
}

function extractTagValue(xml: string, tagNames: string[]): string {
  for (const tag of tagNames) {
    const re = new RegExp(`<${tag}[^>]*>([^<]+)</${tag}>`, 'i');
    const m = xml.match(re);
    if (m && m[1]) {
      return m[1].trim();
    }
  }
  return '';
}

export function parseInvoiceXmlText(xmlText: string, fileName: string, rawBytes: Uint8Array, id: string): InvoiceRecord | null {
  if (!/<(EInvoice|Invoice|Fpxx|TaxSupervisionInfo)/i.test(xmlText) && !/InvoiceNumber|Fphm/i.test(xmlText)) {
    return null;
  }

  const invoiceNumber =
    extractTagValue(xmlText, ['InvoiceNumber', 'Fphm', 'EInvoiceNumber']) ||
    (xmlText.match(/\b(\d{20}|\d{8})\b/)?.[1] ?? '');
  const invoiceCode = extractTagValue(xmlText, ['InvoiceCode', 'Fpdm']);
  const issueDateRaw = extractTagValue(xmlText, ['IssueTime', 'Kprq', 'IssueDate']);
  const issueDate = normalizeDate(issueDateRaw);
  const sellerName = extractTagValue(xmlText, ['SellerName', 'XsfMc', 'XfMc']) || '未知销售方';
  const buyerName = extractTagValue(xmlText, ['BuyerName', 'GmfMc', 'GfMc']);
  const totalRaw = extractTagValue(xmlText, ['TotalTax-includedAmount', 'TotalAmountAndTax', 'Jshj', 'Amount']);
  const taxRaw = extractTagValue(xmlText, ['TotalTaxAm', 'TotalTax', 'Se']);
  const amount = parseMoney(totalRaw);
  const taxAmount = parseMoney(taxRaw);
  const isDidi = /滴滴|小桔/.test(`${sellerName} ${fileName}`);
  const kind: DocumentKind = isDidi ? 'didi_invoice' : 'vat_invoice';

  return {
    id,
    fileName,
    fileExt: 'xml',
    fileSize: rawBytes.byteLength,
    rawBytes,
    kind,
    kindLabel: kindToLabel(kind),
    invoiceNumber,
    invoiceCode,
    issueDate,
    sellerName,
    buyerName,
    amount,
    taxAmount,
    category: inferExpenseCategory(`${sellerName} ${xmlText}`, kind, fileName),
    isScanned: false,
    isDuplicate: false,
    duplicateOfId: null,
    duplicateReason: null,
    selected: true,
    pairId: null,
    notes: 'XML 数电票本地解析',
  };
}

export function parseInvoiceText(
  rawText: string,
  fileName: string,
  rawBytes: Uint8Array,
  id: string,
  options?: { fileExt?: SupportedFileExt; sourcePageIndex?: number; ocrApplied?: boolean },
): InvoiceRecord {
  const normalized = normalizeOcrText(rawText);
  const compactChars = normalized.replace(/\s+/g, '').length;
  const isScanned = compactChars < 15;
  const fileExt: SupportedFileExt = options?.fileExt ?? 'pdf';

  const isMedicalReceipt =
    /医疗|门诊|医院|牙病防治所|财政部全国财政电子票据|医疗机构类型|诊察费|西药费/.test(
      `${normalized} ${fileName}`,
    );

  const isDidiItinerary =
    /滴滴出行.*行程单|网约车.*行程单|行程报销单|行程起止日期/.test(normalized) ||
    (/行程单/.test(fileName) && /滴滴|出行/.test(`${normalized} ${fileName}`));

  const isDidiInvoice =
    !isDidiItinerary &&
    (/滴滴出行科技有限公司|小桔科技|运输服务\*客运服务费/.test(normalized) ||
      (/滴滴/.test(fileName) && /发票号码|价税合计/.test(normalized)));

  const isTrainTicket =
    /铁路电子客票|中国铁路|电子客票号|G\d+|D\d+|C\d+/.test(normalized) && !isDidiItinerary;

  let kind: DocumentKind = 'vat_invoice';
  if (isScanned) {
    kind = 'scanned_image';
  } else if (isMedicalReceipt) {
    kind = 'medical_receipt';
  } else if (isDidiItinerary) {
    kind = 'didi_itinerary';
  } else if (isDidiInvoice) {
    kind = 'didi_invoice';
  } else if (isTrainTicket) {
    kind = 'train_ticket';
  }

  // Invoice / receipt number matching (handles VAT 20-digit/8-digit and multi-line OCR medical receipts)
  const num20Match = normalized.match(/发票号码[\s\S]{0,20}?(\d{20})/);
  const numVatMatch = normalized.match(/发票号码[\s\S]{0,20}?(\d{8,12})/);
  const numReceiptMatch =
    normalized.match(/票[据锯居]号[码吗][\s\S]{0,48}?(?<!\d)(\d{10,20})(?!\d)/) ??
    normalized.match(/票[据锯居]号[码吗][\s\S]{0,28}?(?<!\d)(\d{8,9})(?!\d)/);
  const ticketMatch = normalized.match(/电子客票号\s*[:：]?\s*([A-Z0-9]{10,24})/i);
  const itineraryOrderMatch = normalized.match(/(?:行程单号|申请日期|订单号)\s*[:：]?\s*([A-Z0-9-]{6,24})/i);

  let invoiceNumber =
    num20Match?.[1] ??
    numVatMatch?.[1] ??
    numReceiptMatch?.[1] ??
    ticketMatch?.[1] ??
    '';
  if (!invoiceNumber && !isDidiItinerary) {
    const fallback20 = normalized.match(/\b(\d{20})\b/);
    invoiceNumber = fallback20?.[1] ?? '';
  }
  if (isDidiItinerary && !invoiceNumber) {
    invoiceNumber = itineraryOrderMatch?.[1] ?? '';
  }

  const codeMatch = normalized.match(/(?:发票代码|票[据锯居]代码)\s*[:：]?\s*(\d{8,12})/);
  const invoiceCode = codeMatch?.[1] ?? '';

  const issueDateMatch =
    normalized.match(/开票日期[^\d]{0,12}(20\d{2}\s*[年\-/.一—]\s*\d{1,2}\s*[月\-/.一—]\s*\d{1,2})/) ??
    normalized.match(/就诊日期[^\d]{0,12}(20\d{2}\s*[年\-/.一—]\s*\d{1,2}\s*[月\-/.一—]\s*\d{1,2})/) ??
    normalized.match(/乘车日期[^\d]{0,12}(20\d{2}\s*[年\-/.一—]\s*\d{1,2}\s*[月\-/.一—]\s*\d{1,2})/) ??
    normalized.match(/申请日期[^\d]{0,12}(20\d{2}\s*[年\-/.一—]\s*\d{1,2}\s*[月\-/.一—]\s*\d{1,2})/) ??
    normalized.match(/(20\d{2}\s*[年\-/.一—]\s*\d{1,2}\s*[月\-/.一—]\s*\d{1,2})/);
  const issueDate = issueDateMatch ? normalizeDate(issueDateMatch[1]) : '';

  // Amount parsing: cross-check uppercase Chinese RMB text vs lowercase/numeric fields
  const cnAmountMatch = normalized.match(
    /(?:价税合计|金额合计|合计)[^()\n]{0,12}\(?大写\)?\s*[:：]?\s*([零壹贰貳叁參肆伍陆陸柒捌玖拾佰仟万亿圆元角分整]+)/,
  );
  const cnParsedAmount = cnAmountMatch ? parseChineseUppercaseAmount(cnAmountMatch[1]) : null;

  const totalMatch =
    normalized.match(
      /(?:价税合计|金额合计|合\s*计\s*金\s*额|总金额|共\s*\d+\s*笔行程\s*合计)[^\d¥￥\n]{0,24}\(小写\)\s*[:：]?\s*[¥￥]?\s*([\d,]+\.\d{2})/,
    ) ??
    normalized.match(/\(小写\)\s*[¥￥]?\s*([\d,]+\.\d{2})/) ??
    normalized.match(/个人现金支付\s*[:：]?\s*[¥￥]?\s*([\d,]+\.\d{2})/) ??
    normalized.match(/(?:票价|合计|总计|金额)\s*[:：]?\s*[¥￥]\s*([\d,]+\.\d{2})/) ??
    normalized.match(/[¥￥]\s*([\d,]+\.\d{2})/);

  const numericParsedAmount = totalMatch ? parseMoney(totalMatch[1]) : 0;

  let amount = 0;
  if (cnParsedAmount !== null && cnParsedAmount > 0) {
    amount = cnParsedAmount;
  } else if (numericParsedAmount > 0) {
    amount = numericParsedAmount;
  } else if (!isScanned) {
    const moneyCandidates = Array.from(normalized.matchAll(/[¥￥]\s*([\d,]+\.\d{2})/g)).map((m) =>
      parseMoney(m[1]),
    );
    if (moneyCandidates.length > 0) {
      amount = Math.max(...moneyCandidates);
    }
  }

  const taxMatch = normalized.match(/(?:税额|合计税额)\s*[:：]?\s*[¥￥]?\s*([\d,]+\.\d{2})/);
  const taxAmount = taxMatch ? parseMoney(taxMatch[1]) : 0;

  let sellerName = '';
  const sellerLabeled = normalized.match(
    /(?:销售方|售方)[\s\S]{0,16}?名称\s*[:：]?\s*([^\s\n]+?(?:有限公司|有眼公司|公司|店|中心|医院|防治所|院|局|社|厂))/,
  );
  const receiverLabeled = normalized.match(
    /收款单位(?:\(章\))?\s*[:：]?\s*([^\n]{2,40})/,
  );
  if (sellerLabeled && sellerLabeled[1]) {
    sellerName = sellerLabeled[1].replace(/有眼公司$/, '有限公司').trim();
  } else if (receiverLabeled && receiverLabeled[1]) {
    const rawOrg = receiverLabeled[1].split(/(?:门诊号|医保|复核人|收款人|自负|http)/)[0] ?? '';
    const cleanedOrg = rawOrg
      .replace(/[^\u4e00-\u9fffA-Za-z0-9()（）]/g, '')
      .replace(/^.*?上+市/, '上海市')
      .trim();
    if (cleanedOrg.length >= 5 && !/^上海市$/.test(cleanedOrg)) {
      sellerName = cleanedOrg;
    }
  }

  if (!sellerName && isMedicalReceipt) {
    const cleanedForOrg = normalized.replace(/医疗机构类型\s*[:：]?\s*[^\s\n]+/g, '');
    const medOrgMatch = cleanedForOrg.match(
      /([\u4e00-\u9fff]{2,14}(?:口腔医院|牙病防治所|人民医院|中心医院|第一医院|第二医院|医院|防治所|卫生服务中心))/,
    );
    if (medOrgMatch && medOrgMatch[1]) {
      sellerName = medOrgMatch[1]
        .replace(/^.*?(?:上市|上、?市|上海[市]?)/, '上海市')
        .replace(/^.*?(?=徐汇区|静安区|黄浦区|浦东|长宁区|普陀区|虹口区|杨浦区|闵行区)/, '上海市')
        .trim();
    }
  }

  if (!sellerName) {
    const allNames = normalized.match(
      /名称\s*[:：]\s*([^\s\n]+(?:科技有限公司|有限公司|有眼公司|有限责任公司|股份有限公司|医院|防治所))/g,
    );
    if (allNames && allNames.length > 0) {
      const last = allNames[allNames.length - 1];
      sellerName = last.replace(/^名称\s*[:：]\s*/, '').replace(/有眼公司$/, '有限公司').trim();
    }
  }

  if (!sellerName) {
    if (isDidiItinerary || isDidiInvoice) {
      sellerName = '滴滴出行';
    } else if (isTrainTicket) {
      sellerName = '中国铁路';
    } else {
      sellerName = fileName.replace(/\.(pdf|xml|png|jpg|jpeg|webp|bmp)$/i, '');
    }
  }

  const buyerMatch = normalized.match(/(?:购买方[\s\S]{0,20}?名称|交款人)\s*[:：]?\s*([^\s\n]+)/);
  const buyerName = buyerMatch?.[1]?.trim() ?? '';

  return {
    id,
    fileName,
    fileExt,
    fileSize: rawBytes.byteLength,
    rawBytes,
    sourcePageIndex: options?.sourcePageIndex,
    ocrApplied: options?.ocrApplied,
    kind,
    kindLabel: kindToLabel(kind),
    invoiceNumber,
    invoiceCode,
    issueDate,
    sellerName,
    buyerName,
    amount,
    taxAmount,
    category: inferExpenseCategory(normalized, kind, fileName),
    isScanned,
    isDuplicate: false,
    duplicateOfId: null,
    duplicateReason: null,
    selected: true,
    pairId: null,
    notes: isScanned
      ? '未能提取文本，请双击补充金额并可直接拼版'
      : options?.ocrApplied
        ? '已通过本机离线 OCR 识图提取'
        : '',
  };
}

/**
 * Backward-compatible alias kept for unit tests and direct callers.
 */
export function parseInvoicePdfText(text: string, fileName: string, rawBytes: Uint8Array, id: string): InvoiceRecord {
  return parseInvoiceText(text, fileName, rawBytes, id, { fileExt: 'pdf' });
}

async function renderPdfPageToPngBytes(page: PDFPageProxy): Promise<Uint8Array | null> {
  if (typeof document === 'undefined') return null;
  try {
    const baseViewport = page.getViewport({ scale: 1 });
    const targetScale = Math.min(2.8, Math.max(1.8, 1800 / Math.max(1, baseViewport.width)));
    const viewport = page.getViewport({ scale: targetScale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png'),
    );
    if (!blob) return null;
    return new Uint8Array(await blob.arrayBuffer());
  } catch {
    return null;
  }
}

interface ExtractedPdfPage {
  pageNumber: number;
  text: string;
  ocrApplied: boolean;
}

async function extractPagesFromPdfBytes(
  rawBytes: Uint8Array,
  fileName: string,
  allowOcr: boolean,
  onProgress?: (msg: string) => void,
): Promise<ExtractedPdfPage[]> {
  const pdfjs = await getPdfJs();
  const dataCopy = new Uint8Array(rawBytes);
  const loadingTask = pdfjs.getDocument({
    data: dataCopy,
    useWorkerFetch: false,
    isEvalSupported: false,
    disableFontFace: true,
    verbosity: 0,
  });
  const doc = await loadingTask.promise;
  const pages: ExtractedPdfPage[] = [];

  for (let p = 1; p <= doc.numPages; p += 1) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    let pageText = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .filter(Boolean)
      .join(' ');
    let ocrApplied = false;

    if (pageText.replace(/\s+/g, '').length < 15 && allowOcr) {
      onProgress?.(`正在本机离线识图「${fileName}」（第 ${p} / ${doc.numPages} 页）...`);
      const pngBytes = await renderPdfPageToPngBytes(page);
      if (pngBytes) {
        const ocr = await recognizeImageLocally(pngBytes, 'image/png');
        if (ocr.ok && ocr.text.trim().length > 0) {
          pageText = ocr.text;
          ocrApplied = true;
        }
      }
    }

    pages.push({ pageNumber: p, text: pageText, ocrApplied });
  }

  await doc.destroy();
  return pages;
}

function shouldSplitMultiPagePdf(parsedPages: InvoiceRecord[]): boolean {
  if (parsedPages.length <= 1) return false;
  const distinctNumbers = new Set(
    parsedPages.map((p) => p.invoiceNumber).filter((n) => n.length >= 6),
  );
  if (distinctNumbers.size >= 2) return true;
  const pagesWithAmounts = parsedPages.filter((p) => p.amount > 0).length;
  return pagesWithAmounts >= 2;
}

function makeRecordId(fileName: string, index: number, pageSuffix = ''): string {
  const base = fileName.slice(0, 12).replace(/\s+/g, '_');
  return pageSuffix ? `rec_${index}_${pageSuffix}_${base}` : `rec_${index}_${base}`;
}

const IMAGE_MIME_MAP: Record<string, { ext: SupportedFileExt; mime: string }> = {
  '.png': { ext: 'png', mime: 'image/png' },
  '.jpg': { ext: 'jpg', mime: 'image/jpeg' },
  '.jpeg': { ext: 'jpeg', mime: 'image/jpeg' },
  '.webp': { ext: 'webp', mime: 'image/webp' },
  '.bmp': { ext: 'bmp', mime: 'image/bmp' },
};

export async function parseInvoiceFiles(
  inputs: RawInputFile[],
  maxFiles: number = Number.POSITIVE_INFINITY,
  options?: ParseInvoiceOptions,
): Promise<{ result: ParseBatchResult; truncatedCount: number }> {
  const truncatedCount = Math.max(0, inputs.length - maxFiles);
  const toProcess = inputs.slice(0, maxFiles);
  const records: InvoiceRecord[] = [];
  const issues: ParseIssue[] = [];

  const enableOcr = options?.enableOcr ?? true;
  const ocrAvailable = enableOcr ? await isLocalOcrAvailable() : false;

  for (let idx = 0; idx < toProcess.length; idx += 1) {
    const input = toProcess[idx];
    const lowerName = input.name.toLowerCase();

    if (input.bytes.byteLength === 0) {
      issues.push({ fileName: input.name, reason: '文件为空（0 字节），已自动跳过' });
      continue;
    }

    if (lowerName.endsWith('.xml')) {
      const xmlStr = new TextDecoder('utf-8').decode(input.bytes);
      const parsed = parseInvoiceXmlText(xmlStr, input.name, input.bytes, makeRecordId(input.name, idx));
      if (!parsed) {
        issues.push({ fileName: input.name, reason: 'XML 非标准数电票结构，已跳过' });
      } else {
        records.push(parsed);
      }
      continue;
    }

    if (lowerName.endsWith('.pdf')) {
      try {
        const extractedPages = await extractPagesFromPdfBytes(
          input.bytes,
          input.name,
          ocrAvailable,
          options?.onProgress,
        );

        if (extractedPages.length <= 1) {
          const single = extractedPages[0];
          records.push(
            parseInvoiceText(single?.text ?? '', input.name, input.bytes, makeRecordId(input.name, idx), {
              fileExt: 'pdf',
              sourcePageIndex: 0,
              ocrApplied: single?.ocrApplied ?? false,
            }),
          );
        } else {
          const perPageParsed = extractedPages.map((pg) =>
            parseInvoiceText(
              pg.text,
              `${input.name}（第${pg.pageNumber}页）`,
              input.bytes,
              makeRecordId(input.name, idx, `p${pg.pageNumber}`),
              {
                fileExt: 'pdf',
                sourcePageIndex: pg.pageNumber - 1,
                ocrApplied: pg.ocrApplied,
              },
            ),
          );

          if (shouldSplitMultiPagePdf(perPageParsed)) {
            records.push(...perPageParsed);
          } else {
            const combinedText = extractedPages.map((p) => p.text).join('\n');
            const anyOcr = extractedPages.some((p) => p.ocrApplied);
            records.push(
              parseInvoiceText(combinedText, input.name, input.bytes, makeRecordId(input.name, idx), {
                fileExt: 'pdf',
                ocrApplied: anyOcr,
              }),
            );
          }
        }
      } catch {
        issues.push({ fileName: input.name, reason: 'PDF 文件已损坏或已加密，无法读取，已安全跳过' });
      }
      continue;
    }

    const matchedImgExt = Object.keys(IMAGE_MIME_MAP).find((ext) => lowerName.endsWith(ext));
    if (matchedImgExt) {
      const info = IMAGE_MIME_MAP[matchedImgExt];
      let text = '';
      let ocrApplied = false;
      if (ocrAvailable) {
        options?.onProgress?.(`正在本机离线识图「${input.name}」...`);
        const ocr = await recognizeImageLocally(input.bytes, info.mime);
        if (ocr.ok && ocr.text.trim()) {
          text = ocr.text;
          ocrApplied = true;
        }
      }

      let storedBytes = input.bytes;
      let storedExt: SupportedFileExt = info.ext;
      if (info.ext === 'webp' || info.ext === 'bmp') {
        const pngBytes = await convertImageBytesToPng(input.bytes, info.mime);
        if (pngBytes) {
          storedBytes = pngBytes;
          storedExt = 'png';
        }
      }

      records.push(
        parseInvoiceText(text, input.name, storedBytes, makeRecordId(input.name, idx), {
          fileExt: storedExt,
          ocrApplied,
        }),
      );
      continue;
    }

    issues.push({ fileName: input.name, reason: '仅支持 .pdf、.xml 或 .jpg/.png/.webp/.bmp 票据文件' });
  }

  return {
    result: { records, issues },
    truncatedCount,
  };
}
