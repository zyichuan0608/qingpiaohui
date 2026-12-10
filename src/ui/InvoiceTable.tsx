import { useState } from 'react';
import { FileText } from 'lucide-react';
import type { ExpenseCategory, InvoiceRecord } from '../core/types';

export type EditableInvoicePatch = Partial<
  Pick<InvoiceRecord, 'amount' | 'category' | 'issueDate' | 'invoiceNumber' | 'sellerName'>
>;

interface InvoiceTableProps {
  records: InvoiceRecord[];
  onToggleSelect: (id: string) => void;
  onUpdateField: (id: string, patch: EditableInvoicePatch) => void;
}

const CATEGORIES: ExpenseCategory[] = ['交通出行', '餐饮美食', '住宿差旅', '办公采购', '医疗健康', '其他'];

type EditTarget = { id: string; field: 'sellerName' | 'invoiceNumber' | 'issueDate' | 'amount' } | null;

export function InvoiceTable({ records, onToggleSelect, onUpdateField }: InvoiceTableProps) {
  const [editing, setEditing] = useState<EditTarget>(null);
  const [draft, setDraft] = useState('');

  if (records.length === 0) {
    return (
      <div className="flex h-[460px] flex-col items-center justify-center bg-[#FCFBF8] px-6 text-center">
        <FileText className="mb-3 h-9 w-9 text-[#C8C0B0]" strokeWidth={1.5} />
        <p className="font-editorial text-base font-bold text-[#1A1917]">台账尚无凭证记录</p>
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#57534E]">
          支持直接拖入电子发票 PDF / XML、多页夸克扫描件 PDF 及发票照片（JPG/PNG），本地自动识图拆票、查重稽核与 A4 配对拼版，绝不上传云端。
        </p>
      </div>
    );
  }

  const sortedRecords = [...records].sort((a, b) => {
    if (a.isDuplicate !== b.isDuplicate) return a.isDuplicate ? -1 : 1;
    return 0;
  });

  const commitEdit = (rec: InvoiceRecord) => {
    if (!editing || editing.id !== rec.id) return;
    if (editing.field === 'amount') {
      const v = Number.parseFloat(draft);
      if (Number.isFinite(v) && v >= 0) {
        onUpdateField(rec.id, { amount: Math.round(v * 100) / 100 });
      }
    } else if (editing.field === 'sellerName') {
      const trimmed = draft.trim();
      if (trimmed) onUpdateField(rec.id, { sellerName: trimmed });
    } else if (editing.field === 'invoiceNumber') {
      onUpdateField(rec.id, { invoiceNumber: draft.trim() });
    } else if (editing.field === 'issueDate') {
      onUpdateField(rec.id, { issueDate: draft.trim() });
    }
    setEditing(null);
  };

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] border-collapse text-left text-xs">
        <thead className="border-b-[1.5px] border-[#1A1917] bg-[#F7F4EC] text-[11px] font-bold tracking-wide text-[#57534E]">
          <tr>
            <th className="w-10 px-3.5 py-2.5 text-center">选</th>
            <th className="px-3 py-2.5">销售方 / 凭证类型（双击可改）</th>
            <th className="px-3 py-2.5">发票/票据号码</th>
            <th className="px-3 py-2.5">开票日期</th>
            <th className="px-3 py-2.5">费用分类</th>
            <th className="px-3 py-2.5 text-right">价税合计</th>
            <th className="px-3.5 py-2.5 text-right">稽核状态</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#DFD9CC] bg-[#FCFBF8]">
          {sortedRecords.map((rec) => {
            const isEditing = (f: NonNullable<EditTarget>['field']) =>
              editing?.id === rec.id && editing.field === f;

            return (
              <tr
                key={rec.id}
                data-testid={`invoice-row-${rec.id}`}
                className={`transition-colors duration-100 ${
                  rec.isDuplicate
                    ? 'bg-[#FDF4F3] hover:bg-[#FAE9E7]'
                    : !rec.selected
                      ? 'bg-[#F7F4EC]/70 opacity-50'
                      : 'hover:bg-[#F7F4EC]/75'
                }`}
              >
                <td className="px-3.5 py-2.5 text-center">
                  <input
                    type="checkbox"
                    checked={rec.selected}
                    onChange={() => onToggleSelect(rec.id)}
                    className="h-3.5 w-3.5 cursor-pointer accent-[#1E4D45]"
                  />
                </td>
                <td
                  className="px-3 py-2.5"
                  onDoubleClick={() => {
                    setEditing({ id: rec.id, field: 'sellerName' });
                    setDraft(rec.sellerName);
                  }}
                >
                  {isEditing('sellerName') ? (
                    <input
                      type="text"
                      autoFocus
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onBlur={() => commitEdit(rec)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        if (e.key === 'Escape') setEditing(null);
                      }}
                      className="w-52 rounded-[2px] border border-[#1E4D45] bg-white px-1.5 py-0.5 text-xs outline-none"
                    />
                  ) : (
                    <div
                      className="max-w-[240px] cursor-text truncate font-semibold text-[#1A1917]"
                      title={`${rec.sellerName}（双击修改）`}
                    >
                      {rec.sellerName}
                    </div>
                  )}
                  <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[#8A8378]">
                    <span className="font-medium text-[#57534E]">{rec.kindLabel}</span>
                    <span>·</span>
                    <span className="max-w-[140px] truncate" title={rec.fileName}>
                      {rec.fileName}
                    </span>
                  </div>
                </td>

                <td
                  className="tabular-nums px-3 py-2.5 font-mono text-[11px] text-[#57534E]"
                  onDoubleClick={() => {
                    setEditing({ id: rec.id, field: 'invoiceNumber' });
                    setDraft(rec.invoiceNumber);
                  }}
                >
                  {isEditing('invoiceNumber') ? (
                    <input
                      type="text"
                      autoFocus
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onBlur={() => commitEdit(rec)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        if (e.key === 'Escape') setEditing(null);
                      }}
                      className="w-36 rounded-[2px] border border-[#1E4D45] bg-white px-1.5 py-0.5 font-mono text-[11px] outline-none"
                    />
                  ) : (
                    <span className="cursor-text" title="双击修改票号">
                      {rec.invoiceNumber || '—'}
                    </span>
                  )}
                </td>

                <td
                  className="tabular-nums px-3 py-2.5 text-[#57534E]"
                  onDoubleClick={() => {
                    setEditing({ id: rec.id, field: 'issueDate' });
                    setDraft(rec.issueDate);
                  }}
                >
                  {isEditing('issueDate') ? (
                    <input
                      type="text"
                      autoFocus
                      value={draft}
                      placeholder="YYYY-MM-DD"
                      onChange={(e) => setDraft(e.target.value)}
                      onBlur={() => commitEdit(rec)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        if (e.key === 'Escape') setEditing(null);
                      }}
                      className="w-24 rounded-[2px] border border-[#1E4D45] bg-white px-1.5 py-0.5 text-xs outline-none"
                    />
                  ) : (
                    <span className="cursor-text" title="双击修改日期">
                      {rec.issueDate || '—'}
                    </span>
                  )}
                </td>

                <td className="px-3 py-2.5">
                  <select
                    value={rec.category}
                    onChange={(e) =>
                      onUpdateField(rec.id, { category: e.target.value as ExpenseCategory })
                    }
                    className="cursor-pointer border-b border-transparent bg-transparent py-0.5 text-xs font-medium text-[#1A1917] outline-none hover:border-[#C8C0B0] focus:border-[#1E4D45]"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </td>

                <td
                  className="tabular-nums px-3 py-2.5 text-right font-bold text-[#1A1917]"
                  onDoubleClick={() => {
                    setEditing({ id: rec.id, field: 'amount' });
                    setDraft(rec.amount.toFixed(2));
                  }}
                >
                  {isEditing('amount') ? (
                    <input
                      type="number"
                      step="0.01"
                      autoFocus
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onBlur={() => commitEdit(rec)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        if (e.key === 'Escape') setEditing(null);
                      }}
                      className="w-20 rounded-[2px] border border-[#1E4D45] bg-white px-1.5 py-0.5 text-right text-xs outline-none"
                    />
                  ) : (
                    <span className="cursor-text" title="双击修改金额">
                      ¥{rec.amount.toFixed(2)}
                    </span>
                  )}
                </td>

                <td className="px-3.5 py-2.5 text-right">
                  {rec.isDuplicate ? (
                    <span
                      title={rec.duplicateReason ?? '重复票据'}
                      className="inline-block rounded-[2px] border border-[#B8332A] bg-[#FCFBF8] px-1.5 py-0.5 text-[11px] font-bold tracking-wider text-[#B8332A]"
                    >
                      重复拦截
                    </span>
                  ) : rec.pairId ? (
                    <span className="inline-block rounded-[2px] border border-[#1E4D45]/45 bg-[#EDF4F2] px-1.5 py-0.5 text-[11px] font-semibold text-[#1E4D45]">
                      滴滴同页
                    </span>
                  ) : rec.isScanned ? (
                    <span className="inline-block rounded-[2px] border border-[#C8C0B0] px-1.5 py-0.5 text-[11px] font-medium text-[#57534E]">
                      扫描待补
                    </span>
                  ) : rec.ocrApplied ? (
                    <span className="text-[11px] font-medium text-[#1E4D45]">OCR 已核</span>
                  ) : (
                    <span className="text-[11px] text-[#8A8378]">已核</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
