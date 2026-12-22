/**
 * Podłoga kwoty łącznej (2026-12) — przykłady z briefu OFERTY.
 *
 * Segmenty jak na produkcji w briefie: do 500 tys. opłata wstępna 8 000 zł
 * i SF 6/7/8%, 500 tys.–1 mln 10 000 zł i 5,5/6,5/7,5%. Dofinansowanie 70%.
 */
import { describe, it, expect } from 'vitest';
import { calcPricing, pickTotalFloor, type PricingConfig, type PricingSegment } from './index';
import { applyOverride } from './override';
import { parseTotalFloors } from './load';

const SEGMENTS: PricingSegment[] = [
  { id: 's500k', label: 'do 500 tys.', fundingMin: 0, fundingMax: 500_000, baseFee: 8_000, sfVariant1: 0.06, sfVariant2: 0.07, sfVariant3: 0.08, monthlyFee: 3_000, displayOrder: 1 },
  { id: 's1m', label: '500 tys. – 1M', fundingMin: 500_000, fundingMax: null, baseFee: 10_000, sfVariant1: 0.055, sfVariant2: 0.065, sfVariant3: 0.075, monthlyFee: 3_000, displayOrder: 2 },
];

const FLOORS = [
  { fundingMin: 0, fundingMax: 200_000, minTotal: 20_000, minTotalExecIncluded: 25_000 },
  { fundingMin: 200_000, fundingMax: 500_000, minTotal: 30_000, minTotalExecIncluded: 30_000 },
];

const CFG: PricingConfig = {
  loyaltyDiscount: 0.2,
  multiDiscount: 0.2,
  minSfAmount: 35_000,
  minBaseFee: 6_000,
  totalFloors: FLOORS,
};

const totals = (costs: number, cfg: PricingConfig = CFG, extra = {}) =>
  calcPricing({ projectValue: costs, fundingRate: 0.7, ...extra }, SEGMENTS, cfg).variants
    .slice(0, 3)
    .map((v) => Math.round(v.total));

describe('podłoga kwoty łącznej — przykłady z briefu', () => {
  it.each([
    [200_000, [20_000, 20_000, 20_000]],
    [300_000, [30_000, 30_000, 30_000]],
    [400_000, [30_000, 30_000, 30_400]],
    [500_000, [30_000, 32_500, 36_000]],
    [1_000_000, [48_500, 55_500, 62_500]],
  ])('koszty %d → %j', (costs, expected) => {
    expect(totals(costs)).toEqual(expected);
  });

  it('powyżej progów działa globalne minimum SF (750 tys. → 45 000)', () => {
    // Brief podaje 38 875 — wymaga progu 500 tys.+ z podłogą 0 (patrz niżej).
    expect(totals(750_000)).toEqual([45_000, 45_000, 49_375]);
  });

  it('próg 500 tys.+ z podłogą 0 wyłącza minimum SF (750 tys. → 38 875 jak w briefie)', () => {
    const cfg = {
      ...CFG,
      totalFloors: [...FLOORS, { fundingMin: 500_000, fundingMax: null, minTotal: 0, minTotalExecIncluded: 0 }],
    };
    expect(totals(750_000, cfg)).toEqual([38_875, 44_125, 49_375]);
  });

  it('bez progów (baza przed migracją) — zachowanie jak dotąd', () => {
    expect(totals(200_000, { ...CFG, totalFloors: [] })).toEqual([43_000, 43_000, 43_000]);
    expect(totals(200_000, { ...CFG, totalFloors: undefined })).toEqual([43_000, 43_000, 43_000]);
  });

  it('podłogę dopłacamy do success fee, opłata wstępna bez zmian', () => {
    const r = calcPricing({ projectValue: 200_000, fundingRate: 0.7 }, SEGMENTS, CFG);
    expect(r.base).toBe(8_000);
    expect(r.variants[0].sfAmount).toBe(12_000);
    expect(r.variants[0].floored).toBe(true);
    expect(r.totalFloor).toEqual({ minTotal: 20_000, discount: 0, effective: 20_000 });
  });

  it('wariant ponad podłogą nie jest oznaczony', () => {
    const r = calcPricing({ projectValue: 400_000, fundingRate: 0.7 }, SEGMENTS, CFG);
    expect(r.variants[2].floored).toBeUndefined();
  });

  it('rozliczanie w cenie → wyższa podłoga (25 000)', () => {
    expect(totals(200_000, CFG, { execIncluded: true })).toEqual([25_000, 25_000, 25_000]);
  });

  it('rabat obniża podłogę o swoją kwotę (stały klient: 20 000 − 1 600)', () => {
    const r = calcPricing(
      { projectValue: 200_000, fundingRate: 0.7, returningClient: true },
      SEGMENTS,
      CFG,
    );
    expect(r.base).toBe(6_400);
    expect(r.totalFloor).toEqual({ minTotal: 20_000, discount: 1_600, effective: 18_400 });
    expect(r.variants.slice(0, 3).map((v) => v.total)).toEqual([18_400, 18_400, 18_400]);
  });
});

describe('pickTotalFloor', () => {
  it('granica górna otwarta', () => {
    expect(pickTotalFloor(199_999, FLOORS)?.minTotal).toBe(20_000);
    expect(pickTotalFloor(200_000, FLOORS)?.minTotal).toBe(30_000);
    expect(pickTotalFloor(500_000, FLOORS)).toBeNull();
    expect(pickTotalFloor(100, undefined)).toBeNull();
  });
});

describe('parseTotalFloors', () => {
  it('pomija błędne wpisy, sortuje, uzupełnia wartość z rozliczaniem', () => {
    expect(
      parseTotalFloors([
        { fundingMin: 200000, fundingMax: null, minTotal: '30000' },
        { fundingMin: 0, fundingMax: 200000, minTotal: 20000, minTotalExecIncluded: 25000 },
        { fundingMin: 'x', minTotal: 1 },
        null,
      ]),
    ).toEqual([
      { fundingMin: 0, fundingMax: 200000, minTotal: 20000, minTotalExecIncluded: 25000 },
      { fundingMin: 200000, fundingMax: null, minTotal: 30000, minTotalExecIncluded: 30000 },
    ]);
    expect(parseTotalFloors(undefined)).toEqual([]);
    expect(parseTotalFloors('[]')).toEqual([]);
  });
});

describe('applyOverride nie gubi podłogi', () => {
  it('nadpisanie samego harmonogramu zostawia success fee ze snapshotu', () => {
    const snap = calcPricing({ projectValue: 200_000, fundingRate: 0.7 }, SEGMENTS, CFG);
    const r = applyOverride(snap, { variants: { I: { payment: [{ pct: 100, when: 'po umowie' }] } } });
    expect(r.variants[0].sfAmount).toBe(12_000);
    expect(r.variants[0].total).toBe(20_000);
  });
  it('nadpisany % przelicza success fee jak dotąd', () => {
    const snap = calcPricing({ projectValue: 200_000, fundingRate: 0.7 }, SEGMENTS, CFG);
    const r = applyOverride(snap, { variants: { I: { sfPct: 0.1 } } });
    expect(r.variants[0].sfAmount).toBe(14_000);
  });
});
