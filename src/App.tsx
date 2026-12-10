import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  FileSpreadsheet,
  Printer,
  Scissors,
  Trash2,
} from 'lucide-react';
import { applyDeduplication, excludeDuplicates } from './core/dedup';
import { buildRenamedZipBytes, buildSummaryWorkbookBytes } from './core/exporter';
import { generateImposedA4Pdf } from './core/imposition';
import { pairDidiDocuments } from './core/pairing';
import { parseInvoiceFiles } from './core/parser';
import type { DidiPair, ImpositionMode, InvoiceRecord, ParseIssue } from './core/types';
import { OPEN_FREE_STATE } from './license/entitlement';
import { A4PreviewPane } from './ui/A4PreviewPane';
import { DropZone } from './ui/DropZone';
import { HeaderBar } from './ui/HeaderBar';
import { InvoiceTable } from './ui/InvoiceTable';
import { KpiStrip } from './ui/KpiStrip';
import { SubsetMatcherPane } from './ui/SubsetMatcherPane';

function triggerBlobDownload(bytes: Uint8Array, fileName: string, mimeType: string) {
  const blob = new Blob([bytes as BlobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type ActiveTab = 'table' | 'preview' | 'matcher';

export function App() {
  const entitlement = OPEN_FREE_STATE;

  const [records, setRecords] = useState<InvoiceRecord[]>([]);
  const [pairs, setPairs] = useState<DidiPair[]>([]);
  const [issues, setIssues] = useState<ParseIssue[]>([]);
  const [loading, setLoading] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  const [activeTab, setActiveTab] = useState<ActiveTab>('table');
  const [impositionMode, setImpositionMode] = useState<ImpositionMode>('didi-paired');
  const [showCutLines, setShowCutLines] = useState(true);
  const [previewPdfBytes, setPreviewPdfBytes] = useState<Uint8Array | null>(null);
  const [a4PageCount, setA4PageCount] = useState(0);
  const [selectedSlotCount, setSelectedSlotCount] = useState(0);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((prev) => (prev === msg ? '' : prev)), 4000);
  }, []);

  const recomputePipeline = useCallback((rawList: InvoiceRecord[]) => {
    const deduped = applyDeduplication(rawList);
    const paired = pairDidiDocuments(deduped);
    setRecords(paired.records);
    setPairs(paired.result.pairs);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function refreshPdf() {
      if (records.length === 0) {
        setPreviewPdfBytes(null);
        setA4PageCount(0);
        setSelectedSlotCount(0);
        return;
      }
      const res = await generateImposedA4Pdf(records, {
        mode: impositionMode,
        showCutLines,
        pairs,
      });
      if (!cancelled) {
        setPreviewPdfBytes(res.pdfBytes);
        setA4PageCount(res.a4PageCount);
        setSelectedSlotCount(res.slotCount);
      }
    }
    void refreshPdf();
    return () => {
      cancelled = true;
    };
  }, [records, impositionMode, showCutLines, pairs]);

  const handleFilesAdded = async (files: File[]) => {
    setLoading(true);
    try {
      const inputs = await Promise.all(
        files.map(async (f) => ({
          name: f.name,
          bytes: new Uint8Array(await f.arrayBuffer()),
        })),
      );

      const { result } = await parseInvoiceFiles(inputs, Number.POSITIVE_INFINITY, {
        enableOcr: true,
        onProgress: (msg) => setProgressMsg(msg),
      });
      const merged = [...records, ...result.records];
      recomputePipeline(merged);
      setIssues((prev) => [...prev, ...result.issues]);

      if (result.records.length > 0) {
        showToast(`已本地解析 ${result.records.length} 条票据明细，仅在本机浏览器处理`);
      }
    } finally {
      setLoading(false);
      setProgressMsg('');
    }
  };

  const duplicateCount = useMemo(() => records.filter((r) => r.isDuplicate).length, [records]);
  const validAmount = useMemo(() => {
    return records
      .filter((r) => r.selected)
      .reduce((acc, r) => {
        if (r.kind === 'didi_itinerary' && r.pairId) return acc;
        return acc + r.amount;
      }, 0);
  }, [records]);

  const handleExcludeDuplicates = () => {
    const cleaned = excludeDuplicates(records);
    recomputePipeline(cleaned);
    showToast('已剔除全部重复票据，防止重复报销退单');
  };

  const handleExportExcel = () => {
    if (records.filter((r) => r.selected).length === 0) return;
    const bytes = buildSummaryWorkbookBytes(records);
    triggerBlobDownload(
      bytes,
      `轻票汇_报销汇总表_${new Date().toISOString().slice(0, 10)}.xlsx`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    showToast('已导出《报销汇总表.xlsx》（含明细与人民币大写合计）');
  };

  const handleExportPdf = async () => {
    if (!previewPdfBytes || selectedSlotCount === 0) return;
    triggerBlobDownload(
      previewPdfBytes,
      `轻票汇_A4拼版打印_${new Date().toISOString().slice(0, 10)}.pdf`,
      'application/pdf',
    );
    showToast('已导出《A4合并打印版.pdf》（保留高清二维码与裁剪线）');
  };

  const handleExportZip = async () => {
    if (records.filter((r) => r.selected).length === 0) return;
    const zipBytes = await buildRenamedZipBytes(records);
    triggerBlobDownload(
      zipBytes,
      `轻票汇_规范重命名原件_${new Date().toISOString().slice(0, 10)}.zip`,
      'application/zip',
    );
    showToast('已按「日期_分类_金额_销售方」批量重命名并打包 ZIP');
  };

  const modeOptions: { id: ImpositionMode; label: string; testId?: string }[] = [
    { id: '2up', label: 'A4 2 合 1 标准拼版' },
    { id: 'didi-paired', label: '滴滴发票 + 行程单同页配对', testId: 'mode-didi-paired' },
    { id: '4up', label: 'A4 4 合 1 省纸四宫格' },
  ];

  return (
    <div className="min-h-screen bg-[#F2EFE8] text-[#1A1917]">
      <HeaderBar />

      <main className="mx-auto max-w-[1380px] px-4 py-5 sm:px-6">
        <div className="overflow-hidden rounded-[6px] border border-[#C8C0B0] bg-[#FCFBF8] shadow-[0_2px_12px_rgba(26,25,23,0.05)]">
          <KpiStrip
            totalCount={records.length}
            duplicateCount={duplicateCount}
            validAmount={validAmount}
            a4PageCount={a4PageCount}
            selectedSlotCount={selectedSlotCount}
            onExcludeDuplicates={handleExcludeDuplicates}
          />

          <div className="grid grid-cols-1 lg:grid-cols-12">
            <aside className="divide-y divide-[#DFD9CC] border-b border-[#DFD9CC] bg-[#FCFBF8] lg:col-span-4 lg:border-b-0 lg:border-r xl:col-span-3">
              <div className="p-4">
                <DropZone
                  loading={loading}
                  progressMsg={progressMsg}
                  onFilesAdded={(f) => void handleFilesAdded(f)}
                />

                {issues.length > 0 && (
                  <div className="mt-3 rounded-[3px] border border-[#C8C0B0] bg-[#F7F4EC] p-2.5 text-xs text-[#57534E]">
                    <div className="font-bold text-[#1A1917]">已安全跳过异常文件（{issues.length}）：</div>
                    <ul className="mt-1 max-h-20 space-y-0.5 overflow-auto text-[11px]">
                      {issues.map((it, idx) => (
                        <li key={`${it.fileName}-${idx}`}>
                          {it.fileName}：{it.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="p-4">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="text-xs font-bold tracking-wide text-[#1A1917]">A4 拼版规格</span>
                  {pairs.length > 0 && (
                    <span className="tabular-nums text-[11px] font-bold text-[#1E4D45]">
                      已配对 {pairs.length} 组滴滴
                    </span>
                  )}
                </div>

                <div className="divide-y divide-[#DFD9CC] rounded-[4px] border border-[#DFD9CC]">
                  {modeOptions.map((opt) => {
                    const active = impositionMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={opt.testId}
                        onClick={() => setImpositionMode(opt.id)}
                        className={`flex w-full cursor-pointer items-center justify-between px-3 py-2.5 text-left text-xs transition-colors duration-150 ${
                          active
                            ? 'bg-[#EDF4F2] font-bold text-[#1E4D45]'
                            : 'bg-[#FCFBF8] font-medium text-[#1A1917] hover:bg-[#F7F4EC]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span
                            className={`inline-block h-2.5 w-2.5 rounded-full border ${
                              active
                                ? 'border-[#1E4D45] bg-[#1E4D45]'
                                : 'border-[#8A8378] bg-transparent'
                            }`}
                          />
                          <span>{opt.label}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                <label className="mt-3 flex cursor-pointer items-center justify-between py-1 text-xs font-medium text-[#57534E]">
                  <span className="inline-flex items-center gap-1.5">
                    <Scissors className="h-3.5 w-3.5" />
                    <span>打印页面保留裁剪虚线</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={showCutLines}
                    onChange={(e) => setShowCutLines(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#1E4D45]"
                  />
                </label>
              </div>

              <div className="space-y-2 p-4">
                <div className="mb-1 text-xs font-bold tracking-wide text-[#1A1917]">导出与归档</div>
                <button
                  type="button"
                  data-testid="export-excel-btn"
                  disabled={records.length === 0}
                  onClick={handleExportExcel}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-[4px] bg-[#1E4D45] px-4 py-2.5 text-xs font-semibold text-[#FCFBF8] transition-colors hover:bg-[#173B35] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>导出《报销明细汇总表.xlsx》</span>
                </button>

                <button
                  type="button"
                  data-testid="export-pdf-btn"
                  disabled={selectedSlotCount === 0}
                  onClick={() => void handleExportPdf()}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-[4px] border border-[#1E4D45] bg-[#FCFBF8] px-4 py-2 text-xs font-semibold text-[#1E4D45] transition-colors hover:bg-[#EDF4F2] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Printer className="h-4 w-4" />
                  <span>下载《A4合并打印版.pdf》</span>
                </button>

                <button
                  type="button"
                  data-testid="export-zip-btn"
                  disabled={records.length === 0}
                  onClick={() => void handleExportZip()}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-[4px] border border-[#C8C0B0] bg-[#FCFBF8] px-4 py-2 text-xs font-semibold text-[#1A1917] transition-colors hover:border-[#1A1917] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Archive className="h-4 w-4 text-[#57534E]" />
                  <span>按规则重命名打包 ZIP</span>
                </button>

                {records.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setRecords([]);
                      setPairs([]);
                      setIssues([]);
                    }}
                    className="flex w-full cursor-pointer items-center justify-center gap-1 pt-2 text-[11px] font-medium text-[#8A8378] hover:text-[#B8332A]"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>清空当前台账</span>
                  </button>
                )}
              </div>
            </aside>

            <section className="bg-[#FCFBF8] lg:col-span-8 xl:col-span-9">
              <div className="flex items-center justify-between border-b border-[#DFD9CC] px-5">
                <div className="flex gap-6">
                  <button
                    type="button"
                    data-testid="tab-table"
                    onClick={() => setActiveTab('table')}
                    className={`cursor-pointer border-b-2 py-3 text-xs font-bold transition-colors ${
                      activeTab === 'table'
                        ? 'border-[#1A1917] text-[#1A1917]'
                        : 'border-transparent text-[#8A8378] hover:text-[#1A1917]'
                    }`}
                  >
                    票据明细台账（{records.length}）
                  </button>
                  <button
                    type="button"
                    data-testid="tab-preview"
                    onClick={() => setActiveTab('preview')}
                    className={`cursor-pointer border-b-2 py-3 text-xs font-bold transition-colors ${
                      activeTab === 'preview'
                        ? 'border-[#1A1917] text-[#1A1917]'
                        : 'border-transparent text-[#8A8378] hover:text-[#1A1917]'
                    }`}
                  >
                    A4 打印样张（{selectedSlotCount > 0 ? `${a4PageCount} 页` : '0 页'}）
                  </button>
                  <button
                    type="button"
                    data-testid="tab-matcher"
                    onClick={() => setActiveTab('matcher')}
                    className={`cursor-pointer border-b-2 py-3 text-xs font-bold transition-colors ${
                      activeTab === 'matcher'
                        ? 'border-[#1A1917] text-[#1A1917]'
                        : 'border-transparent text-[#8A8378] hover:text-[#1A1917]'
                    }`}
                  >
                    智能凑票计算器
                  </button>
                </div>
              </div>

              {activeTab === 'table' && (
                <InvoiceTable
                  records={records}
                  onToggleSelect={(id) => {
                    const next = records.map((r) =>
                      r.id === id ? { ...r, selected: !r.selected } : r,
                    );
                    recomputePipeline(next);
                  }}
                  onUpdateField={(id, patch) => {
                    const next = records.map((r) =>
                      r.id === id
                        ? {
                            ...r,
                            ...patch,
                            isScanned:
                              patch.amount !== undefined || patch.invoiceNumber !== undefined
                                ? false
                                : r.isScanned,
                          }
                        : r,
                    );
                    recomputePipeline(next);
                  }}
                />
              )}

              {activeTab === 'preview' && (
                <A4PreviewPane pdfBytes={previewPdfBytes} a4PageCount={a4PageCount} />
              )}

              {activeTab === 'matcher' && (
                <SubsetMatcherPane
                  records={records}
                  isPro={entitlement.isPro}
                  onOpenActivation={() => {}}
                  onApplyMatchedIds={(ids) => {
                    const setIds = new Set(ids);
                    const next = records.map((r) => ({ ...r, selected: setIds.has(r.id) }));
                    recomputePipeline(next);
                    setActiveTab('table');
                    showToast(`已将凑票选中的 ${ids.length} 张发票同步勾选到台账`);
                  }}
                />
              )}
            </section>
          </div>
        </div>
      </main>

      <footer className="mx-auto max-w-[1380px] border-t border-[#DFD9CC] px-4 py-4 text-center text-[11px] leading-relaxed text-[#8A8378] sm:px-6">
        <p>
          轻票汇 V1.1 全能识图开源版 · GNU AGPL-3.0 开源协议（数据仅在当前浏览器本地处理，不上传远端服务器）
        </p>
        <p className="mt-0.5">
          免责提示：本工具仅提供本地票据文本提取、查重提示与打印排版辅助，不替代企业财务审核、官方发票真伪查验及税务申报，最终结果请以贵司财务制度及税务官方核验为准。
        </p>
      </footer>

      {toastMsg && (
        <div
          data-testid="toast-banner"
          className="fixed bottom-5 right-5 z-40 rounded-[4px] border border-[#1A1917] bg-[#1A1917] px-4 py-2.5 text-xs font-semibold text-[#FCFBF8] shadow-lg"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}
export default App;
