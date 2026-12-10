import { toChineseUppercaseAmount } from '../core/chineseAmount';

interface KpiStripProps {
  totalCount: number;
  duplicateCount: number;
  validAmount: number;
  a4PageCount: number;
  selectedSlotCount: number;
  onExcludeDuplicates: () => void;
}

export function KpiStrip({
  totalCount,
  duplicateCount,
  validAmount,
  a4PageCount,
  selectedSlotCount,
  onExcludeDuplicates,
}: KpiStripProps) {
  const savedPct =
    selectedSlotCount > 0 && a4PageCount > 0
      ? Math.max(0, Math.round(((selectedSlotCount - a4PageCount) / selectedSlotCount) * 100))
      : 0;

  return (
    <section
      aria-label="台账汇总指标"
      className="grid grid-cols-2 border-b border-[#1A1917] bg-[#FCFBF8] md:grid-cols-4"
    >
      <div className="border-b border-r border-[#DFD9CC] px-5 py-3.5 md:border-b-0">
        <div className="text-[11px] font-semibold tracking-wide text-[#8A8378]">已载入票据</div>
        <div className="mt-1 flex items-baseline gap-1.5">
          <span data-testid="kpi-total-count" className="tabular-nums text-2xl font-bold text-[#1A1917]">
            {totalCount}
          </span>
          <span className="text-xs text-[#57534E]">份原始单据</span>
        </div>
        <div className="mt-0.5 text-[11px] text-[#8A8378]">PDF / XML / 扫描件 / 图片</div>
      </div>

      <div
        className={`border-b border-[#DFD9CC] px-5 py-3.5 md:border-b-0 md:border-r ${
          duplicateCount > 0 ? 'bg-[#FDF4F3]' : ''
        }`}
      >
        <div
          className={`text-[11px] font-semibold tracking-wide ${
            duplicateCount > 0 ? 'text-[#B8332A]' : 'text-[#8A8378]'
          }`}
        >
          重复票据稽核
        </div>
        <div className="mt-1 flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-1.5">
            <span
              data-testid="kpi-dup-count"
              className={`tabular-nums text-2xl font-bold ${
                duplicateCount > 0 ? 'text-[#B8332A]' : 'text-[#1A1917]'
              }`}
            >
              {duplicateCount}
            </span>
            <span className={`text-xs ${duplicateCount > 0 ? 'text-[#B8332A]' : 'text-[#57534E]'}`}>
              张重复
            </span>
          </div>

          {duplicateCount > 0 && (
            <button
              type="button"
              data-testid="exclude-dup-btn"
              onClick={onExcludeDuplicates}
              className="cursor-pointer rounded-[3px] bg-[#B8332A] px-2.5 py-1 text-xs font-bold text-white transition-colors duration-150 hover:bg-[#99261E]"
            >
              剔除重复
            </button>
          )}
        </div>
        <div className={`mt-0.5 text-[11px] ${duplicateCount > 0 ? 'text-[#B8332A]/90' : 'text-[#8A8378]'}`}>
          {duplicateCount > 0 ? '已标出同号重复票，建议剔除防退单' : '未检出同号或重复报销票据'}
        </div>
      </div>

      <div className="border-r border-[#DFD9CC] px-5 py-3.5">
        <div className="text-[11px] font-semibold tracking-wide text-[#8A8378]">有效报销总额</div>
        <div className="mt-1 flex items-baseline gap-1">
          <span className="text-sm font-bold text-[#1E4D45]">¥</span>
          <span data-testid="kpi-total-amount" className="tabular-nums text-2xl font-bold text-[#1A1917]">
            {validAmount.toFixed(2)}
          </span>
        </div>
        <div className="mt-0.5 truncate text-[11px] text-[#57534E]" title={toChineseUppercaseAmount(validAmount)}>
          大写：{toChineseUppercaseAmount(validAmount)}
        </div>
      </div>

      <div className="px-5 py-3.5">
        <div className="text-[11px] font-semibold tracking-wide text-[#8A8378]">A4 拼版输出</div>
        <div className="mt-1 flex items-baseline gap-2">
          <span data-testid="kpi-a4-pages" className="tabular-nums text-2xl font-bold text-[#1A1917]">
            {selectedSlotCount > 0 ? a4PageCount : 0}
          </span>
          <span className="text-xs text-[#57534E]">页 A4</span>
          {savedPct > 0 && (
            <span className="tabular-nums text-xs font-bold text-[#1E4D45]">· 省纸 {savedPct}%</span>
          )}
        </div>
        <div className="mt-0.5 text-[11px] text-[#8A8378]">
          {selectedSlotCount > 0 ? `共排入 ${selectedSlotCount} 个票面（带裁剪线）` : '导入票据后实时生成样张'}
        </div>
      </div>
    </section>
  );
}
