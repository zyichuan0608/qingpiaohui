import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, FileText } from 'lucide-react';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

interface A4PreviewPaneProps {
  pdfBytes: Uint8Array | null;
  a4PageCount: number;
}

export function A4PreviewPane({ pdfBytes, a4PageCount }: A4PreviewPaneProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [rendering, setRendering] = useState(false);

  useEffect(() => {
    setCurrentPage(1);
  }, [pdfBytes]);

  useEffect(() => {
    let cancelled = false;
    async function renderPage() {
      if (!pdfBytes || !canvasRef.current) return;
      setRendering(true);
      try {
        const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
        if (typeof window !== 'undefined' && workerUrl) {
          pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
        }
        const task = pdfjs.getDocument({
          data: new Uint8Array(pdfBytes),
          useWorkerFetch: false,
          isEvalSupported: false,
          disableFontFace: true,
          verbosity: 0,
        });
        const doc = await task.promise;
        if (cancelled) {
          await doc.destroy();
          return;
        }
        const safePage = Math.min(Math.max(1, currentPage), doc.numPages);
        const page = await doc.getPage(safePage);
        const viewport = page.getViewport({ scale: 1.35 });
        const canvas = canvasRef.current;
        if (canvas) {
          const ctx = canvas.getContext('2d');
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          if (ctx) {
            await page.render({ canvasContext: ctx, viewport }).promise;
          }
        }
        await doc.destroy();
      } catch {
        // 测试或无 canvas 环境下安全静默
      } finally {
        if (!cancelled) setRendering(false);
      }
    }
    void renderPage();
    return () => {
      cancelled = true;
    };
  }, [pdfBytes, currentPage]);

  if (!pdfBytes) {
    return (
      <div className="flex h-[460px] flex-col items-center justify-center bg-[#FCFBF8] px-6 text-center">
        <FileText className="mb-3 h-9 w-9 text-[#C8C0B0]" strokeWidth={1.5} />
        <p className="font-editorial text-base font-bold text-[#1A1917]">A4 拼版校样台就绪</p>
        <p className="mt-1.5 text-xs text-[#57534E]">
          导入票据后，将在此呈现矢量高清 A4 拼版样张（含裁剪虚线与滴滴同页配对）。
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between border-b border-[#DFD9CC] bg-[#F7F4EC] px-4 py-2">
        <span className="tabular-nums text-xs font-semibold text-[#57534E]">
          A4 打印样张 · 第 {currentPage} / {Math.max(1, a4PageCount)} 页
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            className="inline-flex cursor-pointer items-center gap-1 rounded-[3px] border border-[#C8C0B0] bg-[#FCFBF8] px-2.5 py-1 text-xs font-semibold text-[#1A1917] transition-colors hover:border-[#1A1917] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            <span>上一页</span>
          </button>
          <button
            type="button"
            disabled={currentPage >= a4PageCount}
            onClick={() => setCurrentPage((p) => Math.min(a4PageCount, p + 1))}
            className="inline-flex cursor-pointer items-center gap-1 rounded-[3px] border border-[#C8C0B0] bg-[#FCFBF8] px-2.5 py-1 text-xs font-semibold text-[#1A1917] transition-colors hover:border-[#1A1917] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span>下一页</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="drafting-surface relative flex w-full justify-center overflow-auto p-6">
        {rendering && (
          <div className="absolute right-5 top-5 rounded-[3px] border border-[#C8C0B0] bg-[#FCFBF8] px-2.5 py-1 text-[11px] font-semibold text-[#57534E]">
            正在渲染样张...
          </div>
        )}
        <canvas
          ref={canvasRef}
          data-testid="a4-preview-canvas"
          className="max-h-[580px] w-auto border border-[#D4CCC0] bg-white shadow-[0_12px_32px_rgba(26,25,23,0.14)]"
        />
      </div>
    </div>
  );
}
