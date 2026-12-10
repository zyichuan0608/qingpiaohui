export type DocumentKind =
  | 'vat_invoice'
  | 'didi_invoice'
  | 'didi_itinerary'
  | 'train_ticket'
  | 'medical_receipt'
  | 'scanned_image'
  | 'unknown';

export type ExpenseCategory =
  | '交通出行'
  | '餐饮美食'
  | '住宿差旅'
  | '办公采购'
  | '医疗健康'
  | '其他';

export type ImpositionMode = '2up' | '4up' | 'didi-paired';

export type SupportedFileExt = 'pdf' | 'xml' | 'png' | 'jpg' | 'jpeg' | 'webp' | 'bmp';

export interface InvoiceRecord {
  id: string;
  fileName: string;
  fileExt: SupportedFileExt;
  fileSize: number;
  rawBytes: Uint8Array;
  sourcePageIndex?: number;
  ocrApplied?: boolean;
  kind: DocumentKind;
  kindLabel: string;
  invoiceNumber: string;
  invoiceCode: string;
  issueDate: string;
  sellerName: string;
  buyerName: string;
  amount: number;
  taxAmount: number;
  category: ExpenseCategory;
  isScanned: boolean;
  isDuplicate: boolean;
  duplicateOfId: string | null;
  duplicateReason: string | null;
  selected: boolean;
  pairId: string | null;
  notes: string;
}

export interface ParseIssue {
  fileName: string;
  reason: string;
}

export interface ParseBatchResult {
  records: InvoiceRecord[];
  issues: ParseIssue[];
}

export interface DidiPair {
  pairId: string;
  invoiceId: string;
  itineraryId: string;
  amount: number;
  dateDiffDays: number;
}

export interface PairingResult {
  pairs: DidiPair[];
  unpairedInvoiceIds: string[];
  unpairedItineraryIds: string[];
}

export type MatchStrategy = 'under_or_equal' | 'allow_slightly_over';

export interface MatchResult {
  matchedIds: string[];
  totalAmount: number;
  targetAmount: number;
  diffAmount: number;
  exact: boolean;
}
