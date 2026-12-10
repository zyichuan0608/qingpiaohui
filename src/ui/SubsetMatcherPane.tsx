import { useState } from 'react';
import { Calculator, Check, Lock } from 'lucide-react';
import { findBestSubset } from '../core/matcher';
import type { InvoiceRecord, MatchResult, MatchStrategy } from '../core/types';

interface SubsetMatcherPaneProps {
  records: InvoiceRecord[];
  isPro: boolean;
  onOpenActivation: () => void;
  onApplyMatchedIds: (ids: string[]) => void;
}

export function SubsetMatcherPane({
  records,
  isPro,
  onOpenActivation,
  onApplyMatchedIds,
}: SubsetMatcherPaneProps) {
  const [targetInput, setTargetInput] = useState('1000');
  const [strategy, setStrategy] = useState<MatchStrategy>('under_or_equal');
  const [result, setResult] = useState<MatchResult | null>(null);

  const handleCompute = () => {
    if (!isPro) {
      onOpenActivation();
      return;
    }
    const target = Number.parseFloat(targetInput);
    if (!Number.isFinite(target) || target <= 0) return;
    setResult(findBestSubset(records, target, strategy));
  };

  const matchedRecords = result ? records.filter((r) => result.matchedIds.includes(r.id)) : [];

  return (
    <div className="space-y-4 p-5">
      <div className="border-b border-[#DFD9CC] pb-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[180px] flex-1">
            <label className="block text-xs font-bold text-[#1A1917]">本月报销限额（元）</label>
            <input
              type="number"
              min="1"
              step="0.01"
              value={targetInput}
              onChange={(e) => setTargetInput(e.target.value)}
              className="tabular-nums mt-1.5 w-full rounded-[4px] border border-[#C8C0B0] bg-white px-3 py-2 text-sm font-bold text-[#1A1917] outline-none focus:border-[#1E4D45]"
            />
          </div>

          <div className="min-w-[200px]">
            <label className="block text-xs font-bold text-[#1A1917]">凑票计算策略</label>
            <select
              value={strategy}
              onChange={(e) => setStrategy(e.target.value as MatchStrategy)}
              className="mt-1.5 w-full rounded-[4px] border border-[#C8C0B0] bg-white px-3 py-2 text-xs font-semibold text-[#1A1917] outline-none focus:border-[#1E4D45]"
            >
              <option value="under_or_equal">不超过限额且最接近</option>
              <option value="allow_slightly_over">允许小幅超出凑足</option>
            </select>
          </div>

          <button
            type="button"
            onClick={handleCompute}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[4px] bg-[#1E4D45] px-4 py-2.5 text-xs font-semibold text-[#FCFBF8] transition-colors hover:bg-[#173B35]"
          >
            {isPro ? <Calculator className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
            <span>{isPro ? '计算凑票组合' : '解锁 Pro 智能凑票'}</span>
          </button>
        </div>
      </div>

      {result && (
        <div className="rounded-[4px] border border-[#1E4D45]/40 bg-[#EDF4F2]/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DFD9CC] pb-3">
            <div>
              <div className="tabular-nums text-sm font-bold text-[#1A1917]">
                匹配 {matchedRecords.length} 张凭证 · 合计 ¥{result.totalAmount.toFixed(2)}
              </div>
              <div className="tabular-nums mt-0.5 text-xs text-[#57534E]">
                目标 ¥{result.targetAmount.toFixed(2)}，差额{' '}
                {result.diffAmount >= 0
                  ? `+¥${result.diffAmount.toFixed(2)}`
                  : `-¥${Math.abs(result.diffAmount).toFixed(2)}`}
                {result.exact && '（正好足额）'}
              </div>
            </div>
            <button
              type="button"
              disabled={matchedRecords.length === 0}
              onClick={() => onApplyMatchedIds(result.matchedIds)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[4px] bg-[#1E4D45] px-3.5 py-2 text-xs font-semibold text-[#FCFBF8] hover:bg-[#173B35] disabled:opacity-40"
            >
              <Check className="h-3.5 w-3.5" />
              <span>一键同步勾选到台账</span>
            </button>
          </div>

          {matchedRecords.length > 0 && (
            <div className="mt-3 max-h-60 divide-y divide-[#DFD9CC] overflow-auto border border-[#DFD9CC] bg-[#FCFBF8]">
              {matchedRecords.map((rec) => (
                <div key={rec.id} className="flex items-center justify-between px-3 py-2 text-xs">
                  <span className="truncate font-medium text-[#1A1917]">
                    {rec.issueDate || '未知日期'} · {rec.sellerName}
                  </span>
                  <span className="tabular-nums ml-3 shrink-0 font-bold text-[#1E4D45]">
                    ¥{rec.amount.toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
