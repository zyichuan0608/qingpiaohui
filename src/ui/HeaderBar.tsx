import { Check } from 'lucide-react';

export function HeaderBar() {
  return (
    <header className="border-b border-[#1A1917] bg-[#FCFBF8]">
      <div className="mx-auto flex max-w-[1380px] flex-wrap items-center justify-between gap-4 px-6 py-3">
        <div className="flex flex-wrap items-center gap-3.5">
          <div className="flex items-center gap-2.5">
            <div
              aria-hidden="true"
              className="font-editorial flex h-8 w-8 items-center justify-center rounded-[3px] border border-[#B8332A] bg-[#B8332A] text-[15px] font-bold text-[#FCFBF8]"
            >
              票
            </div>
            <div className="flex items-baseline gap-2.5">
              <span className="font-editorial text-xl font-bold tracking-tight text-[#1A1917]">
                轻票汇
              </span>
              <span className="text-[11px] font-semibold tracking-wider text-[#8A8378]">
                V1.1
              </span>
              <span className="hidden h-3.5 w-px bg-[#DFD9CC] sm:inline-block" />
              <span className="hidden text-xs text-[#57534E] sm:inline-block">
                本地电子发票混合报销台账
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-5">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-[#57534E]">
            <span className="h-2 w-2 rounded-full bg-[#1E4D45]" />
            <span>纯本地离线处理 · 断网可用 · 文件仅留本机</span>
          </div>

          <div
            data-testid="open-source-badge"
            className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#1E4D45]/40 bg-[#EDF4F2] px-3 py-1.5 text-xs font-semibold text-[#1E4D45]"
          >
            <Check className="h-3.5 w-3.5" />
            <span>AGPL-3.0 开源版 · 全功能无限制</span>
          </div>
        </div>
      </div>
    </header>
  );
}
