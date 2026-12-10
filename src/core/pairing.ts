import type { DidiPair, InvoiceRecord, PairingResult } from './types';

function dateDiffInDays(dateA: string, dateB: string): number {
  if (!dateA || !dateB) return 999;
  const ta = Date.parse(dateA);
  const tb = Date.parse(dateB);
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return 999;
  return Math.abs(Math.round((ta - tb) / 86_400_000));
}

export function pairDidiDocuments(records: InvoiceRecord[]): {
  records: InvoiceRecord[];
  result: PairingResult;
} {
  const active = records.filter((r) => r.selected);
  const invoices = active.filter((r) => r.kind === 'didi_invoice' && r.amount > 0);
  const itineraries = active.filter((r) => r.kind === 'didi_itinerary' && r.amount > 0);

  const usedItineraries = new Set<string>();
  const pairs: DidiPair[] = [];
  const pairMap = new Map<string, string>();

  for (const inv of invoices) {
    let bestItn: InvoiceRecord | null = null;
    let bestDiff = Number.POSITIVE_INFINITY;

    for (const itn of itineraries) {
      if (usedItineraries.has(itn.id)) continue;
      if (Math.abs(inv.amount - itn.amount) > 0.01) continue;
      const diffDays = dateDiffInDays(inv.issueDate, itn.issueDate);
      if (diffDays < bestDiff) {
        bestDiff = diffDays;
        bestItn = itn;
      }
    }

    if (bestItn) {
      usedItineraries.add(bestItn.id);
      const pairId = `didi_pair_${pairs.length + 1}`;
      pairs.push({
        pairId,
        invoiceId: inv.id,
        itineraryId: bestItn.id,
        amount: inv.amount,
        dateDiffDays: Number.isFinite(bestDiff) ? bestDiff : 0,
      });
      pairMap.set(inv.id, pairId);
      pairMap.set(bestItn.id, pairId);
    }
  }

  const updated = records.map((rec) => ({
    ...rec,
    pairId: pairMap.get(rec.id) ?? null,
  }));

  const pairedInvIds = new Set(pairs.map((p) => p.invoiceId));
  return {
    records: updated,
    result: {
      pairs,
      unpairedInvoiceIds: invoices.filter((i) => !pairedInvIds.has(i.id)).map((i) => i.id),
      unpairedItineraryIds: itineraries.filter((i) => !usedItineraries.has(i.id)).map((i) => i.id),
    },
  };
}
