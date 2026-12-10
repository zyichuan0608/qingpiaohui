import { PDFDocument, StandardFonts, rgb, type PDFEmbeddedPage, type PDFImage, type PDFPage } from 'pdf-lib';
import type { DidiPair, ImpositionMode, InvoiceRecord } from './types';

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const PAGE_MARGIN = 22;
const HEADER_GAP = 16;

interface SourceSlot {
  recordId: string;
  labelAscii: string;
  embedPdfBytes: Uint8Array | null;
  embedImageBytes: Uint8Array | null;
  embedImageType: 'png' | 'jpg' | null;
  pageIndex: number;
  fallbackTextLines: string[];
}

export interface ImpositionResult {
  pdfBytes: Uint8Array;
  a4PageCount: number;
  slotCount: number;
}

function drawSlotContent(
  page: PDFPage,
  embeddedPage: PDFEmbeddedPage | null,
  embeddedImage: PDFImage | null,
  fallbackLines: string[],
  font: Awaited<ReturnType<PDFDocument['embedFont']>>,
  box: { x: number; y: number; w: number; h: number },
) {
  if (embeddedPage) {
    const scale = Math.min(box.w / embeddedPage.width, box.h / embeddedPage.height);
    const drawW = embeddedPage.width * scale;
    const drawH = embeddedPage.height * scale;
    const drawX = box.x + (box.w - drawW) / 2;
    const drawY = box.y + (box.h - drawH) / 2;
    page.drawPage(embeddedPage, { x: drawX, y: drawY, width: drawW, height: drawH });
    return;
  }

  if (embeddedImage) {
    const scale = Math.min(box.w / embeddedImage.width, box.h / embeddedImage.height);
    const drawW = embeddedImage.width * scale;
    const drawH = embeddedImage.height * scale;
    const drawX = box.x + (box.w - drawW) / 2;
    const drawY = box.y + (box.h - drawH) / 2;
    page.drawImage(embeddedImage, { x: drawX, y: drawY, width: drawW, height: drawH });
    return;
  }

  page.drawRectangle({
    x: box.x + 8,
    y: box.y + 8,
    width: box.w - 16,
    height: box.h - 16,
    borderColor: rgb(0.75, 0.8, 0.86),
    borderWidth: 1,
    color: rgb(0.98, 0.99, 1),
  });
  fallbackLines.forEach((line, i) => {
    const safeLine = line.replace(/[^\x20-\x7E]/g, ' ').trim();
    if (!safeLine) return;
    page.drawText(safeLine, {
      x: box.x + 24,
      y: box.y + box.h - 42 - i * 20,
      size: 11,
      font,
      color: rgb(0.15, 0.2, 0.28),
    });
  });
}

function drawDashedCutLine(page: PDFPage, x1: number, y1: number, x2: number, y2: number) {
  page.drawLine({
    start: { x: x1, y: y1 },
    end: { x: x2, y: y2 },
    thickness: 0.75,
    color: rgb(0.65, 0.7, 0.76),
    dashArray: [5, 4],
  });
}

async function buildSourceSlots(records: InvoiceRecord[], pairs: DidiPair[], mode: ImpositionMode): Promise<SourceSlot[]> {
  const active = records.filter((r) => r.selected);
  const byId = new Map(active.map((r) => [r.id, r]));
  const orderedRecords: InvoiceRecord[] = [];

  if (mode === 'didi-paired' && pairs.length > 0) {
    const pairedUsed = new Set<string>();
    for (const pair of pairs) {
      const inv = byId.get(pair.invoiceId);
      const itn = byId.get(pair.itineraryId);
      if (inv && itn) {
        orderedRecords.push(inv, itn);
        pairedUsed.add(inv.id);
        pairedUsed.add(itn.id);
      }
    }
    for (const rec of active) {
      if (!pairedUsed.has(rec.id)) {
        orderedRecords.push(rec);
      }
    }
  } else {
    orderedRecords.push(...active);
  }

  const slots: SourceSlot[] = [];
  for (const rec of orderedRecords) {
    if (rec.fileExt === 'pdf' && rec.rawBytes.byteLength > 0) {
      try {
        const srcDoc = await PDFDocument.load(rec.rawBytes, { ignoreEncryption: true });
        const count = srcDoc.getPageCount();
        if (rec.sourcePageIndex !== undefined && rec.sourcePageIndex >= 0 && rec.sourcePageIndex < count) {
          slots.push({
            recordId: rec.id,
            labelAscii: rec.invoiceNumber || rec.id,
            embedPdfBytes: rec.rawBytes,
            embedImageBytes: null,
            embedImageType: null,
            pageIndex: rec.sourcePageIndex,
            fallbackTextLines: [],
          });
        } else {
          for (let p = 0; p < count; p += 1) {
            slots.push({
              recordId: rec.id,
              labelAscii: rec.invoiceNumber || rec.id,
              embedPdfBytes: rec.rawBytes,
              embedImageBytes: null,
              embedImageType: null,
              pageIndex: p,
              fallbackTextLines: [],
            });
          }
        }
        continue;
      } catch {
        // 忽略损坏 PDF 占位
      }
    }

    if ((rec.fileExt === 'png' || rec.fileExt === 'jpg' || rec.fileExt === 'jpeg') && rec.rawBytes.byteLength > 0) {
      slots.push({
        recordId: rec.id,
        labelAscii: rec.invoiceNumber || rec.id,
        embedPdfBytes: null,
        embedImageBytes: rec.rawBytes,
        embedImageType: rec.fileExt === 'png' ? 'png' : 'jpg',
        pageIndex: 0,
        fallbackTextLines: [],
      });
      continue;
    }

    slots.push({
      recordId: rec.id,
      labelAscii: rec.invoiceNumber || rec.id,
      embedPdfBytes: null,
      embedImageBytes: null,
      embedImageType: null,
      pageIndex: 0,
      fallbackTextLines: [
        `E-Invoice Summary`,
        `Invoice No: ${rec.invoiceNumber || 'N/A'}`,
        `Issue Date: ${rec.issueDate || 'N/A'}`,
        `Amount (CNY): ${rec.amount.toFixed(2)}`,
      ],
    });
  }

  return slots;
}

export async function generateImposedA4Pdf(
  records: InvoiceRecord[],
  options: {
    mode: ImpositionMode;
    showCutLines?: boolean;
    pairs?: DidiPair[];
  },
): Promise<ImpositionResult> {
  const showCutLines = options.showCutLines ?? true;
  const slots = await buildSourceSlots(records, options.pairs ?? [], options.mode);
  const outDoc = await PDFDocument.create();
  const font = await outDoc.embedFont(StandardFonts.Helvetica);

  if (slots.length === 0) {
    const emptyPage = outDoc.addPage([A4_WIDTH, A4_HEIGHT]);
    emptyPage.drawText('No selected PDF/XML/Image records for A4 imposition.', {
      x: 110,
      y: A4_HEIGHT / 2,
      size: 14,
      font,
      color: rgb(0.4, 0.45, 0.52),
    });
    return {
      pdfBytes: await outDoc.save(),
      a4PageCount: 1,
      slotCount: 0,
    };
  }

  const embeddedPageMap = new Map<string, PDFEmbeddedPage>();
  const embeddedImgMap = new Map<string, PDFImage>();

  for (let i = 0; i < slots.length; i += 1) {
    const slot = slots[i];
    const key = `${slot.recordId}#${slot.pageIndex}`;
    if (slot.embedPdfBytes && !embeddedPageMap.has(key)) {
      const srcDoc = await PDFDocument.load(slot.embedPdfBytes, { ignoreEncryption: true });
      const [embeddedPage] = await outDoc.embedPdf(srcDoc, [slot.pageIndex]);
      embeddedPageMap.set(key, embeddedPage);
    } else if (slot.embedImageBytes && slot.embedImageType && !embeddedImgMap.has(key)) {
      try {
        const img =
          slot.embedImageType === 'png'
            ? await outDoc.embedPng(slot.embedImageBytes)
            : await outDoc.embedJpg(slot.embedImageBytes);
        embeddedImgMap.set(key, img);
      } catch {
        // Ignore invalid image bytes
      }
    }
  }

  const perPage = options.mode === '4up' ? 4 : 2;
  const contentW = A4_WIDTH - PAGE_MARGIN * 2;
  const contentH = A4_HEIGHT - PAGE_MARGIN * 2 - HEADER_GAP;

  const totalPages = Math.ceil(slots.length / perPage);
  for (let pageIdx = 0; pageIdx < totalPages; pageIdx += 1) {
    const page = outDoc.addPage([A4_WIDTH, A4_HEIGHT]);
    const batch = slots.slice(pageIdx * perPage, (pageIdx + 1) * perPage);

    if (perPage === 2) {
      const slotH = (contentH - 12) / 2;
      const topBox = { x: PAGE_MARGIN, y: PAGE_MARGIN + HEADER_GAP + slotH + 12, w: contentW, h: slotH };
      const botBox = { x: PAGE_MARGIN, y: PAGE_MARGIN + HEADER_GAP, w: contentW, h: slotH };
      const boxes = [topBox, botBox];
      batch.forEach((slot, idx) => {
        const key = `${slot.recordId}#${slot.pageIndex}`;
        drawSlotContent(
          page,
          embeddedPageMap.get(key) ?? null,
          embeddedImgMap.get(key) ?? null,
          slot.fallbackTextLines,
          font,
          boxes[idx],
        );
      });
      if (showCutLines) {
        drawDashedCutLine(page, PAGE_MARGIN, PAGE_MARGIN + HEADER_GAP + slotH + 6, A4_WIDTH - PAGE_MARGIN, PAGE_MARGIN + HEADER_GAP + slotH + 6);
      }
    } else {
      const cellW = (contentW - 12) / 2;
      const cellH = (contentH - 12) / 2;
      const boxes = [
        { x: PAGE_MARGIN, y: PAGE_MARGIN + HEADER_GAP + cellH + 12, w: cellW, h: cellH },
        { x: PAGE_MARGIN + cellW + 12, y: PAGE_MARGIN + HEADER_GAP + cellH + 12, w: cellW, h: cellH },
        { x: PAGE_MARGIN, y: PAGE_MARGIN + HEADER_GAP, w: cellW, h: cellH },
        { x: PAGE_MARGIN + cellW + 12, y: PAGE_MARGIN + HEADER_GAP, w: cellW, h: cellH },
      ];
      batch.forEach((slot, idx) => {
        const key = `${slot.recordId}#${slot.pageIndex}`;
        drawSlotContent(
          page,
          embeddedPageMap.get(key) ?? null,
          embeddedImgMap.get(key) ?? null,
          slot.fallbackTextLines,
          font,
          boxes[idx],
        );
      });
      if (showCutLines) {
        drawDashedCutLine(page, PAGE_MARGIN, PAGE_MARGIN + HEADER_GAP + cellH + 6, A4_WIDTH - PAGE_MARGIN, PAGE_MARGIN + HEADER_GAP + cellH + 6);
        drawDashedCutLine(page, PAGE_MARGIN + cellW + 6, PAGE_MARGIN + HEADER_GAP, PAGE_MARGIN + cellW + 6, A4_HEIGHT - PAGE_MARGIN);
      }
    }

    page.drawText(`Invoice-Kit Local A4 Layout | Page ${pageIdx + 1} / ${totalPages}`, {
      x: PAGE_MARGIN,
      y: 12,
      size: 8.5,
      font,
      color: rgb(0.48, 0.54, 0.62),
    });
  }

  return {
    pdfBytes: await outDoc.save(),
    a4PageCount: totalPages,
    slotCount: slots.length,
  };
}
