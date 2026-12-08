/**
 * Pipeline: szacunkowe wynagrodzenie z ofert w toku (wysłanych i otwartych).
 *
 * BŁĄD 2026-12: karta „Pipeline (SF Wariant I)” sumowała w SQL
 * `pricing_snapshot.variants[0].sfAmount`. Pożyczka i realizacja nie mają
 * wariantów, więc liczyły się jako 0 zł, a oferta z cennikiem ręcznym — według
 * siatki segmentów, nie według kwoty, którą klient widzi. Prognoza mnożyła tę
 * zaniżoną liczbę przez konwersję.
 *
 * Teraz każda oferta w toku liczy się tak, jakby klient zaakceptował ją dziś:
 * tą samą funkcją co prawdziwa akceptacja (`resolveAcceptedBreakdown`), więc
 * pipeline jest w tych samych jednostkach co „Revenue 30d” i baseline
 * prognozy (`offers.accepted_fee`):
 *  - dotacja: wynagrodzenie wynikowe pierwszego zaproponowanego wariantu,
 *    z cennikiem ręcznym,
 *  - pożyczka: opłata wstępna + wynagrodzenie wynikowe,
 *  - realizacja: stawka miesięczna × liczba miesięcy.
 */
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveAcceptedBreakdown } from '@/lib/pricing/accepted';
import { normalizeOfferKind, type OfferKind } from '@/lib/offers/kind';
import type { PricingVariantId } from '@/lib/pricing';

export type PipelineRow = {
  offer_kind: string | null;
  pricing_snapshot: unknown;
  pricing_override: unknown;
  offered_variants: PricingVariantId[] | null;
};

export type PipelineSummary = {
  total: number;
  count: number;
  byKind: Record<OfferKind, { total: number; count: number }>;
  /** Oferty w toku bez policzalnego cennika (np. brak snapshotu) — liczone jako 0 zł. */
  unpriced: number;
};

/** Szacunkowe wynagrodzenie jednej oferty w toku; `null`, gdy nie da się go policzyć. */
export function pipelineFee(row: PipelineRow): number | null {
  if (!row.pricing_snapshot) return null;
  const kind = normalizeOfferKind(row.offer_kind);
  try {
    const { fee } = resolveAcceptedBreakdown({
      snapshot: row.pricing_snapshot,
      override: row.pricing_override,
      variantId: kind === 'grant' ? (row.offered_variants?.[0] ?? 'I') : null,
    });
    return Number.isFinite(fee) ? fee : null;
  } catch {
    return null;
  }
}

export function summarizePipeline(rows: PipelineRow[]): PipelineSummary {
  const byKind: PipelineSummary['byKind'] = {
    grant: { total: 0, count: 0 },
    loan: { total: 0, count: 0 },
    exec: { total: 0, count: 0 },
  };
  let total = 0;
  let unpriced = 0;
  for (const row of rows) {
    const kind = normalizeOfferKind(row.offer_kind);
    const fee = pipelineFee(row);
    byKind[kind].count += 1;
    if (fee == null) {
      unpriced += 1;
      continue;
    }
    byKind[kind].total += fee;
    total += fee;
  }
  return { total: Math.round(total), count: rows.length, byKind, unpriced };
}

export async function fetchPipeline(): Promise<PipelineSummary> {
  const sb = createAdminClient();
  const { data, error } = await sb
    .from('offers')
    .select('offer_kind, pricing_snapshot, pricing_override, offered_variants')
    .is('deleted_at', null)
    .in('status', ['sent', 'viewed']);
  if (error) throw new Error(`pipeline query failed: ${error.message}`);
  return summarizePipeline((data ?? []) as PipelineRow[]);
}
