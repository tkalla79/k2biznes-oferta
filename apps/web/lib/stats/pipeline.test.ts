/**
 * Pipeline liczy każdą ofertę w toku tak, jakby klient zaakceptował ją dziś —
 * także pożyczki, realizacje i oferty z cennikiem ręcznym, które dawna karta
 * „Pipeline (SF Wariant I)” liczyła jako 0 zł albo według siatki.
 */
import { describe, expect, it } from 'vitest';
import { pipelineFee, summarizePipeline, type PipelineRow } from './pipeline';

const variant = (id: 'I' | 'II' | 'III', sfPct: number) => ({
  id,
  name: `Wariant ${id}`,
  tag: '',
  sfPct,
  sfAmount: Math.round(1_000_000 * sfPct),
  base: 10_000,
  monthly: 3_000,
  total: 10_000 + Math.round(1_000_000 * sfPct),
  payment: [],
});

const grantSnapshot = {
  funding: 1_000_000,
  segment: { id: 'seg', label: '1M – 2M' },
  base: 10_000,
  variants: [variant('I', 0.05), variant('II', 0.06), variant('III', 0.07)],
};

const grant = (over: Partial<PipelineRow> = {}): PipelineRow => ({
  offer_kind: 'grant',
  pricing_snapshot: grantSnapshot,
  pricing_override: null,
  offered_variants: ['I', 'II', 'III'],
  ...over,
});

const loan: PipelineRow = {
  offer_kind: 'loan',
  pricing_snapshot: { kind: 'loan', loanAmount: 2_000_000, baseFee: 4_000, sfPct: 0.015, sfAmount: 30_000, total: 34_000 },
  pricing_override: null,
  offered_variants: [],
};

const exec: PipelineRow = {
  offer_kind: 'exec',
  pricing_snapshot: { kind: 'exec', grantAmount: 500_000, monthlyFee: 3_000, months: 12, total: 36_000 },
  pricing_override: null,
  offered_variants: [],
};

describe('pipelineFee', () => {
  it('dotacja: wynagrodzenie wynikowe pierwszego zaproponowanego wariantu', () => {
    expect(pipelineFee(grant())).toBe(50_000);
    expect(pipelineFee(grant({ offered_variants: ['II', 'III'] }))).toBe(60_000);
  });

  it('dotacja: cennik ręczny wygrywa z siatką segmentów', () => {
    expect(pipelineFee(grant({ pricing_override: { variants: { I: { sfPct: 0.03 } } } }))).toBe(30_000);
  });

  it('pożyczka i realizacja: całe wynagrodzenie (dawniej 0 zł)', () => {
    expect(pipelineFee(loan)).toBe(34_000);
    expect(pipelineFee(exec)).toBe(36_000);
  });

  it('brak snapshotu albo wariantu → nie da się policzyć', () => {
    expect(pipelineFee(grant({ pricing_snapshot: null }))).toBeNull();
    expect(pipelineFee(grant({ offered_variants: ['IV' as never] }))).toBeNull();
  });
});

describe('summarizePipeline', () => {
  it('sumuje wszystkie typy i liczy oferty bez cennika osobno', () => {
    const s = summarizePipeline([grant(), loan, exec, grant({ pricing_snapshot: null })]);
    expect(s.total).toBe(50_000 + 34_000 + 36_000);
    expect(s.count).toBe(4);
    expect(s.unpriced).toBe(1);
    expect(s.byKind.grant).toEqual({ total: 50_000, count: 2 });
    expect(s.byKind.loan).toEqual({ total: 34_000, count: 1 });
    expect(s.byKind.exec).toEqual({ total: 36_000, count: 1 });
  });

  it('pusta lista → zera', () => {
    expect(summarizePipeline([]).total).toBe(0);
  });
});
