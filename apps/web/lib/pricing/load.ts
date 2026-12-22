/**
 * Loader: pobiera SEGMENTS + CONFIG z Supabase (server-side only).
 *
 * Engine `calcPricing()` jest pure — ten loader to single point of contact z DB.
 * Cachowanie pamięcioweksze 5 minut żeby nie odpytywać DB przy każdej kalkulacji
 * (segmenty zmieniają się rzadko — super_admin przez admin UI).
 */
import { createAdminClient } from '@/lib/supabase/admin';
import type { PricingConfig, PricingSegment, TotalFloorTier } from './types';

type Cache = {
  segments: PricingSegment[];
  config: PricingConfig;
  loadedAt: number;
};

const TTL_MS = 5 * 60 * 1000;
let cache: Cache | null = null;

export async function loadPricing(opts: { forceRefresh?: boolean } = {}): Promise<{
  segments: PricingSegment[];
  config: PricingConfig;
}> {
  if (!opts.forceRefresh && cache && Date.now() - cache.loadedAt < TTL_MS) {
    return { segments: cache.segments, config: cache.config };
  }

  const sb = createAdminClient();
  const [segRes, cfgRes] = await Promise.all([
    sb.from('pricing_segments').select('*').order('display_order', { ascending: true }),
    sb.from('pricing_config').select('*').eq('id', 'global').single(),
  ]);

  if (segRes.error) throw new Error(`pricing_segments load failed: ${segRes.error.message}`);
  if (cfgRes.error) throw new Error(`pricing_config load failed: ${cfgRes.error.message}`);
  if (!segRes.data || segRes.data.length === 0) {
    throw new Error('pricing_segments empty — uruchom seed.sql (Appendix C)');
  }
  if (!cfgRes.data) {
    throw new Error("pricing_config 'global' not found — uruchom seed.sql");
  }

  const segments: PricingSegment[] = segRes.data.map((r) => ({
    id: r.id,
    label: r.label,
    fundingMin: Number(r.funding_min),
    fundingMax: r.funding_max == null ? null : Number(r.funding_max),
    baseFee: Number(r.base_fee),
    sfVariant1: Number(r.sf_variant_1),
    sfVariant2: Number(r.sf_variant_2),
    sfVariant3: Number(r.sf_variant_3),
    monthlyFee: Number(r.monthly_fee),
    displayOrder: r.display_order,
  }));

  const config: PricingConfig = {
    loyaltyDiscount: Number(cfgRes.data.loyalty_discount),
    multiDiscount: Number(cfgRes.data.multi_discount),
    minSfAmount: Number(cfgRes.data.min_sf_amount),
    minBaseFee: Number(cfgRes.data.min_base_fee),
    // Kolumna z migracji 20261222000001 — bez niej (lub przy błędnym JSON)
    // brak podłogi, czyli zachowanie sprzed zmiany.
    totalFloors: parseTotalFloors((cfgRes.data as Record<string, unknown>).total_floors),
  };

  cache = { segments, config, loadedAt: Date.now() };
  return { segments, config };
}

/** Odczyt `pricing_config.total_floors` (jsonb). Wpisy niepoprawne pomijamy. */
export function parseTotalFloors(value: unknown): TotalFloorTier[] {
  if (!Array.isArray(value)) return [];
  const n = (v: unknown) => (v == null || v === '' ? NaN : Number(v));
  return value
    .map((t): TotalFloorTier | null => {
      if (!t || typeof t !== 'object') return null;
      const r = t as Record<string, unknown>;
      const fundingMin = n(r.fundingMin);
      const fundingMax = r.fundingMax == null ? null : n(r.fundingMax);
      const minTotal = n(r.minTotal);
      const inc = r.minTotalExecIncluded == null ? minTotal : n(r.minTotalExecIncluded);
      if (![fundingMin, minTotal, inc].every(Number.isFinite)) return null;
      if (fundingMax !== null && !Number.isFinite(fundingMax)) return null;
      return { fundingMin, fundingMax, minTotal, minTotalExecIncluded: inc };
    })
    .filter((t): t is TotalFloorTier => t !== null)
    .sort((a, b) => a.fundingMin - b.fundingMin);
}

/**
 * Invaliduj cache — wołane po `update pricing_*` przez super_admina (sekcja 4.4).
 */
export function invalidatePricingCache() {
  cache = null;
}
