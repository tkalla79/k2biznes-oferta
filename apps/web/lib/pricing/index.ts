/**
 * K2Biznes pricing engine — port z BACKEND_SPEC.md v1.1.1 sekcja 6
 * (+ Appendix C.4 multi-project clamp Wariant A).
 *
 * Pure function — żadnych side-effects, żadnego I/O. Konsumuje SEGMENTS i
 * CONFIG przekazane z DB przez `load.ts`. Wynik (`PricingResult`) jest
 * zamrażany jako `offers.pricing_snapshot` (sekcja 3.2.3) — re-kalkulacja
 * tylko przez `POST /api/offers/:id/recalculate`.
 */
import type {
  PricingConfig,
  PricingInput,
  PricingResult,
  PricingSegment,
  PricingVariant,
  TotalFloorTier,
} from './types';

export * from './types';

/**
 * Pick segmentu po wartości dofinansowania.
 * - `funding < segment.fundingMax` (exclusive) — granica górna otwarta.
 * - `fundingMax === null` traktowane jako infinity → ostatni segment łapie wszystko.
 * - Fallback: gdy nic nie pasuje, ostatni segment (zachowanie defensive).
 */
export function pickSegment(funding: number, segments: PricingSegment[]): PricingSegment {
  if (segments.length === 0) {
    throw new Error('pickSegment: empty segments — Appendix C wymaga seedu');
  }
  const sorted = [...segments].sort((a, b) => a.displayOrder - b.displayOrder);
  return (
    sorted.find((s) => funding >= s.fundingMin && (s.fundingMax == null || funding < s.fundingMax)) ??
    sorted[sorted.length - 1]
  );
}

/** Próg podłogi kwoty łącznej dla danego dofinansowania (granica górna otwarta). */
export function pickTotalFloor(
  funding: number,
  tiers: TotalFloorTier[] | undefined,
): TotalFloorTier | null {
  if (!tiers || tiers.length === 0) return null;
  return (
    tiers.find((t) => funding >= t.fundingMin && (t.fundingMax == null || funding < t.fundingMax)) ??
    null
  );
}

/**
 * Liczba projektów wyższa niż 1 daje rabat na `base`. Spec Appendix C.4 ma dwa
 * warianty:
 *   A (rekomendowany): liniowy, clampowany do (n-1) ≤ 3 → max 60% redukcji
 *   B: geometryczny `pow(1 - d, n-1)` → max 41% redukcji dla n=5
 *
 * Implementujemy A.
 */
function multiDiscountFactor(projectCount: number, multiDiscount: number): number {
  const n = Math.max(1, Math.min(5, projectCount));
  const cappedSteps = Math.min(n - 1, 3);
  return 1 - multiDiscount * cappedSteps;
}

const VARIANT_TEMPLATE: Array<{
  id: PricingVariant['id'];
  name: string;
  tag: string;
  payment: PricingVariant['payment'];
}> = [
  {
    id: 'I',
    name: 'Wariant I',
    tag: 'Szybka płatność',
    payment: [
      { pct: 50, when: 'po ogłoszeniu wyników' },
      { pct: 50, when: 'po podpisaniu umowy' },
    ],
  },
  {
    id: 'II',
    name: 'Wariant II',
    tag: 'Rozłożony SF',
    // Kolejnosc chronologiczna: umowa o dofinansowanie jest podpisywana PRZED
    // zaliczka i refundacja, bo to ona je uruchamia. Wczesniej rata "przy
    // zaliczce / refundacji" stala przed rata "po podpisaniu umowy", co
    // sugerowalo klientowi niemozliwa sekwencje (uwaga z pilotazu 2026-08).
    payment: [
      { pct: 50, when: 'po ogłoszeniu wyników' },
      { pct: 25, when: 'po podpisaniu umowy' },
      { pct: 25, when: 'przy zaliczce / refundacji' },
    ],
  },
  {
    id: 'III',
    name: 'Wariant III',
    tag: '12 rat',
    payment: [
      { pct: 25, when: 'po ogłoszeniu wyników' },
      { pct: 25, when: 'po podpisaniu umowy' },
      { pct: 50, when: 'w 12 ratach po umowie' },
    ],
  },
];

export function calcPricing(
  input: PricingInput,
  segments: PricingSegment[],
  config: PricingConfig,
): PricingResult {
  const {
    projectValue,
    fundingRate,
    returningClient = false,
    projectCount = 1,
    execIncluded = false,
  } = input;

  if (!Number.isFinite(projectValue) || projectValue <= 0) {
    throw new Error('calcPricing: projectValue must be > 0');
  }
  if (!Number.isFinite(fundingRate) || fundingRate <= 0 || fundingRate > 1) {
    throw new Error('calcPricing: fundingRate must be in (0, 1]');
  }

  const funding = projectValue * fundingRate;
  const segment = pickSegment(funding, segments);

  // base fee z rabatami + floor
  let base = segment.baseFee;
  if (returningClient) base *= 1 - config.loyaltyDiscount;
  if (projectCount > 1) base *= multiDiscountFactor(projectCount, config.multiDiscount);
  base = Math.max(config.minBaseFee, Math.round(base / 100) * 100);

  // Podłoga kwoty łącznej (2026-12). Rabat (stały klient / kilka projektów)
  // obniża też podłogę o tę samą kwotę — inaczej przy małych grantach podłoga
  // zjadałaby rabat w całości (decyzja T. Kalla: „podłoga minus rabat").
  const tier = pickTotalFloor(funding, config.totalFloors);
  const discount = Math.max(0, segment.baseFee - base);
  const totalFloor = tier
    ? (() => {
        const minTotal = execIncluded ? tier.minTotalExecIncluded : tier.minTotal;
        return { minTotal, discount, effective: Math.max(0, minTotal - discount) };
      })()
    : null;

  const sfPctByVariant: Record<PricingVariant['id'], number> = {
    I: segment.sfVariant1,
    II: segment.sfVariant2,
    III: segment.sfVariant3,
    IV: 0, // sekcja 3.2.7 nie definiuje sf_variant_4 — IV poza tabelą cenową
  };

  const variants: PricingVariant[] = VARIANT_TEMPLATE.map((tpl) => {
    const sfPct = sfPctByVariant[tpl.id];
    const sfRaw = funding * sfPct;
    // W progu podłoga zastępuje globalne minimum SF; brakującą do podłogi
    // kwotę dokładamy do success fee (opłata wstępna zostaje bez zmian).
    const sfAmount = totalFloor
      ? Math.max(sfRaw, totalFloor.effective - base)
      : Math.max(config.minSfAmount, sfRaw);
    const floored = totalFloor != null && sfAmount > sfRaw;
    return {
      id: tpl.id,
      name: tpl.name,
      tag: tpl.tag,
      sfPct,
      sfAmount,
      base,
      monthly: segment.monthlyFee,
      total: base + sfAmount,
      payment: tpl.payment,
      ...(floored ? { floored: true } : {}),
    };
  });

  return { funding, segment, base, variants, ...(totalFloor ? { totalFloor } : {}) };
}

/**
 * Expected value (EV) wariantu — używane w simulator (sekcja 5.2 + admin dashboard).
 *
 *   EV = base + sfAmount * P + monthlyFee * monthsExec * P
 *
 * `base` zawsze otrzymujemy (kontrakt), `sfAmount` i `monthly` warunkowo
 * od sukcesu projektu (probability `P`).
 */
export function expectedValue(args: {
  variant: PricingVariant;
  probability: number;
  monthsExec?: number;
}): number {
  const { variant, probability, monthsExec = 18 } = args;
  if (probability < 0 || probability > 1) {
    throw new Error('expectedValue: probability must be in [0, 1]');
  }
  return variant.base + variant.sfAmount * probability + (variant.monthly ?? 0) * monthsExec * probability;
}
