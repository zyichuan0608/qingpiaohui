export const IS_OPEN_FREE_EDITION = true;

export type LicenseTier = 'pro';

export type ProFeature =
  | 'unlimited_batch'
  | 'layout_4up'
  | 'didi_pairing'
  | 'subset_matcher'
  | 'rename_zip';

export interface EntitlementState {
  tier: LicenseTier;
  isPro: boolean;
  maxBatchFiles: number;
  kid: string | null;
}

export const OPEN_FREE_STATE: EntitlementState = {
  tier: 'pro',
  isPro: true,
  maxBatchFiles: Number.POSITIVE_INFINITY,
  kid: 'AGPL-3.0',
};

export function hasFeature(_state: EntitlementState, _feature: ProFeature): boolean {
  return true;
}

export async function loadEntitlement(): Promise<EntitlementState> {
  return OPEN_FREE_STATE;
}
