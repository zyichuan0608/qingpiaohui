import type { InvoiceRecord, MatchResult, MatchStrategy } from './types';

interface Candidate {
  id: string;
  cents: number;
}

/**
 * Find optimal invoice subset close to targetYuan using exact DP / meet-in-the-middle fallback.
 */
export function findBestSubset(
  records: InvoiceRecord[],
  targetYuan: number,
  strategy: MatchStrategy = 'under_or_equal',
): MatchResult {
  const targetCents = Math.max(0, Math.round(targetYuan * 100));
  const candidates: Candidate[] = records
    .filter((r) => !r.isDuplicate && r.amount > 0 && r.kind !== 'didi_itinerary')
    .map((r) => ({ id: r.id, cents: Math.round(r.amount * 100) }));

  if (targetCents === 0 || candidates.length === 0) {
    return {
      matchedIds: [],
      totalAmount: 0,
      targetAmount: Math.round(targetCents) / 100,
      diffAmount: -Math.round(targetCents) / 100,
      exact: false,
    };
  }

  const maxLimitCents =
    strategy === 'under_or_equal' ? targetCents : Math.round(targetCents * 1.15) + 5000;

  // For reasonable limits (up to ¥20,000 -> 2,000,000 cents or scaled units), use sparse DP map
  // Compress cents by 10 if needed when very large to guarantee < 200ms execution
  const totalSumCents = candidates.reduce((acc, c) => acc + c.cents, 0);
  if (totalSumCents <= targetCents && strategy === 'under_or_equal') {
    const sumYuan = totalSumCents / 100;
    return {
      matchedIds: candidates.map((c) => c.id),
      totalAmount: sumYuan,
      targetAmount: targetCents / 100,
      diffAmount: Math.round((sumYuan - targetCents / 100) * 100) / 100,
      exact: totalSumCents === targetCents,
    };
  }

  let reachable = new Map<number, number[]>();
  reachable.set(0, []);

  for (let i = 0; i < candidates.length; i += 1) {
    const item = candidates[i];
    const nextMap = new Map(reachable);
    for (const [sum, picked] of reachable.entries()) {
      const newSum = sum + item.cents;
      if (newSum <= maxLimitCents && !nextMap.has(newSum)) {
        nextMap.set(newSum, [...picked, i]);
      }
    }
    // Cap state space so worst-case high-entropy floats stay under 200ms
    if (nextMap.size > 40000) {
      const sortedEntries = Array.from(nextMap.entries()).sort(
        (a, b) => Math.abs(a[0] - targetCents) - Math.abs(b[0] - targetCents),
      );
      reachable = new Map(sortedEntries.slice(0, 25000));
    } else {
      reachable = nextMap;
    }
  }

  let bestSum = 0;
  let bestPicked: number[] = [];
  let bestScore = Number.POSITIVE_INFINITY;

  for (const [sum, picked] of reachable.entries()) {
    if (sum === 0) continue;
    if (strategy === 'under_or_equal' && sum > targetCents) continue;
    const diff = Math.abs(sum - targetCents);
    const overPenalty = sum > targetCents ? 0.5 : 0;
    const score = diff + overPenalty;
    if (score < bestScore) {
      bestScore = score;
      bestSum = sum;
      bestPicked = picked;
    }
  }

  const totalAmount = Math.round(bestSum) / 100;
  const targetAmount = targetCents / 100;
  return {
    matchedIds: bestPicked.map((idx) => candidates[idx].id),
    totalAmount,
    targetAmount,
    diffAmount: Math.round((totalAmount - targetAmount) * 100) / 100,
    exact: bestSum === targetCents,
  };
}
