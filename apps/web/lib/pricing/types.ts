/**
 * Pricing types — domena (BACKEND_SPEC.md v1.1.1, sekcja 6 + Appendix C).
 *
 * Te typy są lekkie i niezależne od Supabase — engine `calcPricing()` jest
 * pure function, dostaje SEGMENTS + CONFIG jako argumenty. Mapowanie z
 * `Database['public']['Tables']['pricing_segments']['Row']` (camelCase) do
 * tych typów odbywa się w `lib/pricing/load.ts`.
 */

export type PricingVariantId = 'I' | 'II' | 'III' | 'IV';

export type PricingSegment = {
  id: string;
  label: string;
  fundingMin: number;
  fundingMax: number | null; // null = infinity
  baseFee: number;
  sfVariant1: number;
  sfVariant2: number;
  sfVariant3: number;
  monthlyFee: number;
  displayOrder: number;
};

/**
 * Próg minimalnej kwoty łącznej (opłata wstępna + success fee) wg wysokości
 * dofinansowania. Progi są niezależne od segmentów: segment s500k obejmuje
 * granty 0–500 tys., a podłoga zmienia się już przy 200 tys.
 *
 * W progu, który obejmuje dofinansowanie, podłoga ZASTĘPUJE globalne
 * `minSfAmount` (decyzja T. Kalla 2026-12). Poza progami działa `minSfAmount`.
 */
export type TotalFloorTier = {
  fundingMin: number;
  fundingMax: number | null; // null = infinity
  /** Minimalna kwota łączna wariantu. */
  minTotal: number;
  /** Minimalna kwota łączna, gdy obsługa i rozliczanie są w cenie oferty. */
  minTotalExecIncluded: number;
};

export type PricingConfig = {
  loyaltyDiscount: number; // 0.20 = 20%
  multiDiscount: number;
  minSfAmount: number;
  minBaseFee: number;
  /** Puste / brak = brak podłogi (zachowanie sprzed 2026-12). */
  totalFloors?: TotalFloorTier[];
};

export type PricingInput = {
  projectValue: number;
  fundingRate: number; // 0..1
  returningClient?: boolean;
  projectCount?: number; // 1..5
  /** Obsługa i rozliczanie w cenie oferty — wybiera wyższą podłogę progu. */
  execIncluded?: boolean;
};

export type PaymentMilestone = {
  pct: number;
  when: string;
};

export type PricingVariant = {
  id: PricingVariantId;
  name: string;
  tag: string;
  sfPct: number;
  sfAmount: number;
  base: number;
  monthly: number;
  total: number;
  payment: PaymentMilestone[];
  /** true = success fee podniesione do podłogi kwoty łącznej. */
  floored?: boolean;
};

export type PricingResult = {
  funding: number;
  segment: PricingSegment;
  base: number;
  variants: PricingVariant[];
  /**
   * Zastosowana podłoga kwoty łącznej (po odjęciu kwoty rabatu od opłaty
   * wstępnej). Brak = oferta poza progami albo snapshot sprzed 2026-12.
   */
  totalFloor?: { minTotal: number; discount: number; effective: number };
};

// =============================================================================
// Pożyczki (tryb `loan`) — opłata wstępna + % od kwoty pożyczki, bez wariantów.
// =============================================================================

export type LoanPricingInput = {
  loanAmount: number;
  baseFee?: number; // domyślnie LOAN_BASE_FEE (4000)
  sfPct?: number; // 0..1, domyślnie LOAN_SF_PCT (0.015)
};

export type LoanPricingResult = {
  kind: 'loan';
  loanAmount: number;
  baseFee: number;
  sfPct: number;
  sfAmount: number; // sfPct * loanAmount
  total: number; // baseFee + sfAmount
};

// =============================================================================
// Sam zakres 2 (tryb `exec`) — realizacja i rozliczenie już przyznanego
// projektu. Sama stawka miesięczna: bez opłaty wstępnej, bez wariantów,
// bez success fee.
// =============================================================================

export type ExecPricingInput = {
  /** Kwota przyznanego dofinansowania — tło oferty, nie podstawa naliczania. */
  grantAmount: number;
  monthlyFee?: number; // domyślnie EXEC_MONTHLY_FEE (3000)
  months?: number; // domyślnie EXEC_MONTHS (12)
};

export type ExecPricingResult = {
  kind: 'exec';
  grantAmount: number;
  monthlyFee: number;
  months: number;
  total: number; // monthlyFee * months
};

/** Snapshot cennika oferty: dotacyjny (segmentowy), pożyczkowy albo zakres 2. */
export type OfferPricingResult = PricingResult | LoanPricingResult | ExecPricingResult;
