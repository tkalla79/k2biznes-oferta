/**
 * Testy schematów Zod dla `/api/offers/*`.
 *
 * Bez DB — czysta walidacja inputu. Pełny flow API testujemy w smoke test
 * (curl + lokalny Supabase) i Playwright (PR #4+).
 */
import { describe, it, expect } from 'vitest';
import {
  CreateOfferInput,
  UpdateOfferInput,
  ListOffersQuery,
  shouldRecalcSnapshot,
  pricingInputsChanged,
  OfferDecisionInput,
  SORT_FIELDS,
  clearsApproval,
} from './offers';

// =============================================================================
// CreateOfferInput
// =============================================================================

describe('CreateOfferInput', () => {
  const minimal = {
    clientName: 'Aqustec Sp. z o.o.',
    programLabel: 'FENG · Ścieżka SMART',
    projectValue: 4_000_000,
    fundingRate: 0.65,
  };

  it('akceptuje minimal valid', () => {
    const r = CreateOfferInput.parse(minimal);
    expect(r.clientName).toBe(minimal.clientName);
    expect(r.returningClient).toBe(false); // default
    expect(r.projectCount).toBe(1);
    expect(r.selectedVariant).toBe('I');
    expect(r.offeredVariants).toEqual(['I', 'II', 'III']);
    expect(r.content).toEqual({});
  });

  it('odrzuca pusty clientName', () => {
    expect(() => CreateOfferInput.parse({ ...minimal, clientName: '' })).toThrow();
  });

  it('odrzuca projectValue ≤ 0', () => {
    expect(() => CreateOfferInput.parse({ ...minimal, projectValue: 0 })).toThrow();
    expect(() => CreateOfferInput.parse({ ...minimal, projectValue: -1 })).toThrow();
  });

  it('odrzuca fundingRate poza [0.1, 0.95]', () => {
    expect(() => CreateOfferInput.parse({ ...minimal, fundingRate: 0.05 })).toThrow();
    expect(() => CreateOfferInput.parse({ ...minimal, fundingRate: 0.99 })).toThrow();
    expect(CreateOfferInput.parse({ ...minimal, fundingRate: 0.10 }).fundingRate).toBe(0.10);
    expect(CreateOfferInput.parse({ ...minimal, fundingRate: 0.95 }).fundingRate).toBe(0.95);
  });

  it('odrzuca NIP nie-10-cyfrowy', () => {
    expect(() => CreateOfferInput.parse({ ...minimal, clientNip: '123' })).toThrow();
    expect(() => CreateOfferInput.parse({ ...minimal, clientNip: '12345-67890' })).toThrow();
    expect(CreateOfferInput.parse({ ...minimal, clientNip: '1234567890' }).clientNip).toBe('1234567890');
  });

  it('odrzuca projectCount poza [1, 5]', () => {
    expect(() => CreateOfferInput.parse({ ...minimal, projectCount: 0 })).toThrow();
    expect(() => CreateOfferInput.parse({ ...minimal, projectCount: 6 })).toThrow();
    expect(() => CreateOfferInput.parse({ ...minimal, projectCount: 2.5 })).toThrow();
  });

  it('odrzuca companySize poza enum', () => {
    expect(() =>
      CreateOfferInput.parse({ ...minimal, clientCompanySize: 'huge' as unknown as 'large' }),
    ).toThrow();
  });

  it('akceptuje wszystkie offeredVariants', () => {
    expect(
      CreateOfferInput.parse({ ...minimal, offeredVariants: ['I', 'II', 'III', 'IV'] }).offeredVariants,
    ).toEqual(['I', 'II', 'III', 'IV']);
  });

  it('odrzuca pustą tablicę offeredVariants', () => {
    expect(() => CreateOfferInput.parse({ ...minimal, offeredVariants: [] })).toThrow();
  });
});

// =============================================================================
// UpdateOfferInput
// =============================================================================

describe('UpdateOfferInput', () => {
  it('wszystkie pola opcjonalne', () => {
    expect(UpdateOfferInput.parse({})).toEqual({});
  });

  it('akceptuje partial update', () => {
    const r = UpdateOfferInput.parse({ clientName: 'Nowa nazwa', fundingRate: 0.7 });
    expect(r.clientName).toBe('Nowa nazwa');
    expect(r.fundingRate).toBe(0.7);
  });

  it('akceptuje status enum', () => {
    expect(UpdateOfferInput.parse({ status: 'sent' }).status).toBe('sent');
    expect(() => UpdateOfferInput.parse({ status: 'foo' })).toThrow();
  });

  it('akceptuje expiresAt jako ISO datetime w przyszlosci lub null', () => {
    const inFuture = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    expect(UpdateOfferInput.parse({ expiresAt: inFuture })).toBeDefined();
    expect(UpdateOfferInput.parse({ expiresAt: null })).toBeDefined();
    expect(() => UpdateOfferInput.parse({ expiresAt: 'invalid' })).toThrow();
  });

  it('odrzuca expiresAt w przeszlosci (bug 2026-05-29)', () => {
    // Test regression: konsultant wybral "dzis 18:34" w UI picker, wyslal za
    // 35 sekund → oferta natychmiast expired → klient 404 na linku z maila.
    const past = new Date(Date.now() - 60 * 1000).toISOString();
    expect(() => UpdateOfferInput.parse({ expiresAt: past })).toThrow();

    const now = new Date().toISOString();
    expect(() => UpdateOfferInput.parse({ expiresAt: now })).toThrow();

    const in30min = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    expect(() => UpdateOfferInput.parse({ expiresAt: in30min })).toThrow();
  });

  it('odrzuca expiresAt dalej niz 365 dni w przyszlosci', () => {
    const tooFar = new Date(Date.now() + 400 * 24 * 60 * 60 * 1000).toISOString();
    expect(() => UpdateOfferInput.parse({ expiresAt: tooFar })).toThrow();
  });
});

// =============================================================================
// shouldRecalcSnapshot
// =============================================================================

describe('shouldRecalcSnapshot', () => {
  it('true gdy projectValue / fundingRate / returningClient / projectCount się zmienia', () => {
    expect(shouldRecalcSnapshot({ projectValue: 5_000_000 })).toBe(true);
    expect(shouldRecalcSnapshot({ fundingRate: 0.7 })).toBe(true);
    expect(shouldRecalcSnapshot({ returningClient: true })).toBe(true);
    expect(shouldRecalcSnapshot({ projectCount: 3 })).toBe(true);
  });

  it('false dla zmian czysto kosmetycznych', () => {
    expect(shouldRecalcSnapshot({ clientName: 'Foo' })).toBe(false);
    expect(shouldRecalcSnapshot({ programLabel: 'Bar' })).toBe(false);
    expect(shouldRecalcSnapshot({ content: { intro: 'x' } })).toBe(false);
    expect(shouldRecalcSnapshot({ selectedVariant: 'II' })).toBe(false);
  });
});

// =============================================================================
// ListOffersQuery
// =============================================================================

describe('ListOffersQuery', () => {
  it('parsuje defaulty', () => {
    const r = ListOffersQuery.parse({});
    expect(r.page).toBe(1);
    expect(r.pageSize).toBe(50);
    expect(r.sort).toEqual([{ field: 'createdAt', dir: 'desc' }]);
  });

  it('coerce page i pageSize z stringów (URL params)', () => {
    const r = ListOffersQuery.parse({ page: '3', pageSize: '20' });
    expect(r.page).toBe(3);
    expect(r.pageSize).toBe(20);
  });

  it('parsuje status jako CSV', () => {
    const r = ListOffersQuery.parse({ status: 'draft,sent,viewed' });
    expect(r.status).toEqual(['draft', 'sent', 'viewed']);
  });

  it('odrzuca status spoza enum', () => {
    expect(() => ListOffersQuery.parse({ status: 'draft,foo' })).toThrow();
  });

  it('parsuje sort multi-field', () => {
    const r = ListOffersQuery.parse({ sort: 'clientName:asc,projectValue:desc' });
    expect(r.sort).toEqual([
      { field: 'clientName', dir: 'asc' },
      { field: 'projectValue', dir: 'desc' },
    ]);
  });

  it('clamp pageSize do 100', () => {
    expect(() => ListOffersQuery.parse({ pageSize: '200' })).toThrow();
  });

  it('odrzuca page=0', () => {
    expect(() => ListOffersQuery.parse({ page: '0' })).toThrow();
  });
});

describe('SORT_FIELDS whitelist', () => {
  it('zawiera podstawowe pola', () => {
    for (const f of ['createdAt', 'updatedAt', 'clientName', 'projectValue', 'status']) {
      expect(SORT_FIELDS.has(f)).toBe(true);
    }
  });

  it('NIE zawiera niebezpiecznych pól (np. created_by, client_token)', () => {
    expect(SORT_FIELDS.has('createdBy')).toBe(false);
    expect(SORT_FIELDS.has('clientToken')).toBe(false);
    expect(SORT_FIELDS.has('pricingSnapshot')).toBe(false);
  });
});

describe('shouldRecalcSnapshot — zmiana typu oferty', () => {
  it('zmiana offerKind wymusza przeliczenie snapshotu', () => {
    expect(shouldRecalcSnapshot({ offerKind: 'loan' })).toBe(true);
    expect(shouldRecalcSnapshot({ offerKind: 'grant' })).toBe(true);
    expect(shouldRecalcSnapshot({ offerKind: 'exec' })).toBe(true);
  });

  it('zmiana danych pożyczki wymusza przeliczenie', () => {
    expect(shouldRecalcSnapshot({ loan: { baseFee: 2000, sfPct: 0.02 } })).toBe(true);
  });

  it('zmiana stawki albo okresu zakresu 2 wymusza przeliczenie', () => {
    // Bez tego zmiana okresu obsługi zostawiłaby w snapshocie starą sumę,
    // a klient zobaczyłby inną kwotę niż wpisana w formularzu.
    expect(shouldRecalcSnapshot({ exec: { monthlyFee: 2500, months: 24 } })).toBe(true);
  });

  it('zmiana samej treści nie wymusza przeliczenia', () => {
    expect(shouldRecalcSnapshot({ content: { notes: 'x' } })).toBe(false);
  });
});

describe('clearsApproval — co unieważnia wewnętrzną akceptację', () => {
  it('podmiana kwot przez pricingOverride kasuje akceptację', () => {
    // Serce tej reguly: bez tego mozna zatwierdzic czysta oferte, podmienic
    // kwoty w tabeli wariantow i wyslac ja jako zatwierdzona.
    expect(clearsApproval({ pricingOverride: { variants: {} } as never })).toBe(true);
  });

  it('zmiana treści oferty kasuje akceptację', () => {
    expect(clearsApproval({ content: { notes: 'rabat 10%' } })).toBe(true);
  });

  it('zmiana wartości, wariantu i typu oferty kasuje akceptację', () => {
    expect(clearsApproval({ projectValue: 1_000_000 })).toBe(true);
    expect(clearsApproval({ selectedVariant: 'II' })).toBe(true);
    expect(clearsApproval({ offerKind: 'exec' })).toBe(true);
    expect(clearsApproval({ exec: { monthlyFee: 2500, months: 24 } })).toBe(true);
  });

  it('zmiana terminu ważności kasuje akceptację — klient widzi tę datę w ofercie', () => {
    expect(clearsApproval({ expiresAt: '2027-01-01T00:00:00.000Z' })).toBe(true);
  });

  it('przepisanie oferty na innego konsultanta NIE kasuje akceptacji', () => {
    // Klient tego nie widzi, a kasowanie akceptacji przy kazdej zmianie
    // wlasciciela zmuszaloby do ponownego zatwierdzania bez powodu.
    expect(
      clearsApproval({ assignedConsultantId: '00000000-0000-0000-0000-000000000001' }),
    ).toBe(false);
  });

  it('sama zmiana statusu NIE kasuje akceptacji', () => {
    expect(clearsApproval({ status: 'sent' })).toBe(false);
  });

  it('pusty patch niczego nie kasuje', () => {
    expect(clearsApproval({})).toBe(false);
  });
});

// =============================================================================
// pricingInputsChanged — zamrożenie cennika po wysyłce ma chronić kwoty, nie
// zdania. Formularz wysyła cały obiekt `loan`/`exec` przy każdym zapisie.
// =============================================================================

describe('pricingInputsChanged', () => {
  const loanBefore = {
    offer_kind: 'loan',
    project_value: '500000',
    funding_rate: null,
    returning_client: false,
    project_count: 1,
    content: { loan: { baseFee: 4000, sfPct: 0.015, sfNote: 'stary opis' } },
  };

  it('sam opis wynagrodzenia nie jest zmianą finansową', () => {
    // To jest przypadek, przez który nie dało się poprawić zdania o podstawie
    // naliczenia na ofercie już wysłanej.
    expect(
      pricingInputsChanged(
        { loan: { baseFee: 4000, sfPct: 0.015, sfNote: '2% kwoty umorzenia kapitału' } },
        loanBefore,
      ),
    ).toBe(false);
  });

  it('zmiana stawki pożyczkowej jest zmianą finansową', () => {
    expect(
      pricingInputsChanged({ loan: { baseFee: 4000, sfPct: 0.02 } }, loanBefore),
    ).toBe(true);
    expect(
      pricingInputsChanged({ loan: { baseFee: 5000, sfPct: 0.015 } }, loanBefore),
    ).toBe(true);
  });

  it('zmiana kwoty oferty liczy się w każdym typie', () => {
    expect(pricingInputsChanged({ projectValue: 600_000 }, loanBefore)).toBe(true);
  });

  it('zmiana typu oferty przestawia cały model cennika', () => {
    expect(pricingInputsChanged({ offerKind: 'grant' }, loanBefore)).toBe(true);
  });

  const grantBefore = {
    offer_kind: 'grant',
    project_value: 3_000_000,
    funding_rate: '0.7',
    returning_client: false,
    project_count: 1,
    content: {},
  };

  it('dotacja: te same wartości = brak zmiany, inne = zmiana', () => {
    expect(
      pricingInputsChanged(
        { projectValue: 3_000_000, fundingRate: 0.7, returningClient: false, projectCount: 1 },
        grantBefore,
      ),
    ).toBe(false);
    expect(pricingInputsChanged({ returningClient: true }, grantBefore)).toBe(true);
    expect(pricingInputsChanged({ fundingRate: 0.8 }, grantBefore)).toBe(true);
  });

  const execBefore = {
    offer_kind: 'exec',
    project_value: 1_000_000,
    funding_rate: null,
    returning_client: false,
    project_count: 1,
    content: { exec: { monthlyFee: 3000, months: 12 } },
  };

  it('zakres 2: liczy się stawka i okres obsługi', () => {
    expect(pricingInputsChanged({ exec: { monthlyFee: 3000, months: 12 } }, execBefore)).toBe(
      false,
    );
    expect(pricingInputsChanged({ exec: { monthlyFee: 3000, months: 24 } }, execBefore)).toBe(true);
  });
});

// =============================================================================
// OfferDecisionInput — decyzja klienta zgłoszona mailem lub telefonicznie
// =============================================================================

describe('OfferDecisionInput', () => {
  const base = { decision: 'accepted', channel: 'phone', confirmedBy: 'Jan Kowalski' };

  it('przyjmuje minimalną decyzję', () => {
    const r = OfferDecisionInput.parse(base);
    expect(r.decision).toBe('accepted');
    expect(r.channel).toBe('phone');
    expect(r.variant).toBeUndefined();
  });

  it('wymaga wskazania, kto przekazał decyzję', () => {
    // Bez tego w audycie zostaje „ktoś powiedział, że klient się zgodził".
    expect(() => OfferDecisionInput.parse({ ...base, confirmedBy: '' })).toThrow();
  });

  it('odrzuca kanał i decyzję spoza listy', () => {
    expect(() => OfferDecisionInput.parse({ ...base, channel: 'sms' })).toThrow();
    expect(() => OfferDecisionInput.parse({ ...base, decision: 'maybe' })).toThrow();
  });

  it('wariant tylko z I–IV', () => {
    expect(OfferDecisionInput.parse({ ...base, variant: 'III' }).variant).toBe('III');
    expect(() => OfferDecisionInput.parse({ ...base, variant: 'V' })).toThrow();
  });
});

describe('pricingInputsChanged — tryb rozliczania (podłoga kwoty łącznej)', () => {
  const grant = {
    offer_kind: 'grant',
    project_value: 200_000,
    funding_rate: 0.7,
    returning_client: false,
    project_count: 1,
    content: { execMode: 'later' },
  };
  it('przejście na „w cenie” zmienia cennik', () => {
    expect(pricingInputsChanged({ content: { execMode: 'included' } }, grant)).toBe(true);
  });
  it('„do uzgodnienia” ↔ „osobno” nie zmienia cennika', () => {
    expect(pricingInputsChanged({ content: { execMode: 'separate' } }, grant)).toBe(false);
  });
  it('stara oferta z execIncluded zapisana z formularza jako „w cenie” — bez zmiany', () => {
    expect(
      pricingInputsChanged(
        { content: { execMode: 'included', execIncluded: true } },
        { ...grant, content: { execIncluded: true } },
      ),
    ).toBe(false);
  });
});
