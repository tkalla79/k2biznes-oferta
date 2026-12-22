'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { OfferDto } from '@/lib/offers/mapper';
import {
  DEFAULT_PAYMENT_MILESTONES,
  type PricingOverride,
  type VariantOverride,
} from '@/lib/pricing/override';
import type { PaymentMilestone } from '@/lib/pricing/types';
import { extractTemplate, applyTemplate } from '@/lib/offers/template';
import { formatApiError } from '@/lib/api/issues';
import RichTextEditor from '@/components/RichTextEditor';
import {
  NEEDS as DEFAULT_NEEDS,
  LOAN_SCOPE_PREP,
  LOAN_SCOPE_INTRO,
  LOAN_PROCESS,
  loanFaqItems,
} from '@/app/o/[token]/staticContent';
import PairListEditor, { type PairItem } from './PairListEditor';
import { usePromptDialog } from '@/components/PromptDialog';
import { resolveLoanSections } from '@/lib/offers/loanSections';
import { resolveExecMode, DEFAULT_EXEC_MODE, type ExecMode } from '@/lib/offers/execMode';
import {
  normalizeScopeVariant,
  legacyScopeVariantFromName,
  SCOPE_VARIANT_LABELS,
  type ScopeVariant,
} from '@/lib/offers/scopeVariant';

/** Świeże kopie domyślnych potrzeb (mutowalne w formularzu — WYSIWYG prefill). */
function defaultNeeds(): { k: string; v: string }[] {
  return DEFAULT_NEEDS.map((n) => ({ k: n.k, v: n.v }));
}

type ProgramOpt = { id: string; label: string; group_name: string };
type CaseStudyOpt = { id: string; client: string; title: string };
type ContactPersonOpt = { id: string; name: string; role: string };
type ProfileOpt = { id: string; full_name: string | null; email: string; role: string };
type Variant = 'I' | 'II' | 'III' | 'IV';

const ALL_VARIANTS: Variant[] = ['I', 'II', 'III', 'IV'];
const COMPANY_SIZES = [
  { value: '', label: '— nie wybrano —' },
  { value: 'micro', label: 'Mikro (<10)' },
  { value: 'small', label: 'Mała (10-49)' },
  { value: 'medium', label: 'Średnia (50-249)' },
  { value: 'large', label: 'Duża (250+)' },
];

// 16 województw PL — sortowane alfabetycznie. Plus "ogólnopolski" dla projektów
// rozproszonych. Wartości po polsku (lowercase, bez polskich znaków) — używane
// w filtrach + audycie.
const VOIVODESHIPS = [
  { value: '', label: '— nie wybrano —' },
  { value: 'dolnoslaskie', label: 'Dolnośląskie' },
  { value: 'kujawsko-pomorskie', label: 'Kujawsko-pomorskie' },
  { value: 'lubelskie', label: 'Lubelskie' },
  { value: 'lubuskie', label: 'Lubuskie' },
  { value: 'lodzkie', label: 'Łódzkie' },
  { value: 'malopolskie', label: 'Małopolskie' },
  { value: 'mazowieckie', label: 'Mazowieckie' },
  { value: 'opolskie', label: 'Opolskie' },
  { value: 'podkarpackie', label: 'Podkarpackie' },
  { value: 'podlaskie', label: 'Podlaskie' },
  { value: 'pomorskie', label: 'Pomorskie' },
  { value: 'slaskie', label: 'Śląskie' },
  { value: 'swietokrzyskie', label: 'Świętokrzyskie' },
  { value: 'warminsko-mazurskie', label: 'Warmińsko-mazurskie' },
  { value: 'wielkopolskie', label: 'Wielkopolskie' },
  { value: 'zachodniopomorskie', label: 'Zachodniopomorskie' },
  { value: 'ogolnopolski', label: 'Ogólnopolski (cała PL)' },
];

type VariantOverrideUI = {
  base: string; // input as text — '' = use auto-calc
  sfPct: string; // wpisywany jako % (np. "5" = 5% = 0.05)
  monthly: string;
  payment: PaymentMilestone[];
};

type ExecFeeUI = {
  kicker: string;
  title: string;
  desc: string;
  monthly: string; // '' = use selectedVariant.monthly
};

/**
 * Założenia symulatora EV. Były wpisane dwa razy — w wywołaniu
 * `/api/simulator/pricing` i nigdzie indziej, bo kolumna EV brała gotową
 * liczbę z odpowiedzi. Odkąd liczymy EV także dla cennika ręcznego, muszą być
 * nazwane w jednym miejscu, inaczej obie wartości rozjechałyby się po cichu.
 */
const SIM_PROBABILITY = 0.5;
const SIM_MONTHS_EXEC = 18;

type AltProgramUI = {
  name: string;
  program: string;
  nabor: string;
  desc: string;
  url: string;
  // Uwaga pilotaż 2026-07 (#2): dokładnie jedna pozycja rekomendowana (reszta = alternatywne).
  recommended: boolean;
  // Wariant zakresu prac przeniesiony z biblioteki. Trzymamy snapshot, a nie
  // odwołanie do `alt_programs`: oferta ma pokazywać to, co klient zobaczył,
  // nawet jeśli ktoś później poprawi bibliotekę.
  scopeVariant: ScopeVariant;
};

// Feature #2: pozycja biblioteki alt-programów (do szybkiego dodania do listy).
type AltProgramOpt = {
  id: string;
  name: string;
  program: string;
  nabor: string | null;
  desc: string | null;
  url: string | null;
  scope_variant?: string | null;
};

// Feature #1: pozycja listy szablonów (lekka — pełne dane przez GET [id]).
type TemplateOpt = {
  id: string;
  name: string;
};

type FormState = {
  // Klient
  clientName: string;
  clientNip: string;
  clientIndustry: string;
  clientCompanySize: string;
  clientVoivodeship: string;
  /** Ważność oferty (YYYY-MM-DD, puste = bezterminowo). Zapis tylko w edit —
      CreateOfferInput nie przyjmuje expiresAt. Audyt 2026-07 pkt 1. */
  expiresAt: string;
  // Typ oferty
  offerKind: 'grant' | 'loan' | 'exec';
  // Sam zakres 2 (exec) — stawka miesięczna za realizację i rozliczenie projektu,
  // który ma już decyzję o dofinansowaniu.
  execMonthlyFee: number; // zł / mies.
  execMonths: number; // okres obsługi
  execProgramName: string; // program, w ramach którego przyznano dofinansowanie
  // Pożyczka (loan) — cennik: opłata wstępna + % od kwoty pożyczki; parametry produktu per-oferta.
  loanBaseFee: number; // opłata wstępna (zł)
  loanSfPct: number; // wynagrodzenie wynikowe (%) — np. 1.5
  // Opis wynagrodzenia wynikowego w cenniku. Pusty = wiersz bez opisu (sama
  // nazwa i kwota); domyślne zdanie o „% wartości pożyczki" nie pasuje do
  // każdego produktu, więc nie podstawiamy go tu z automatu.
  loanSfNote: string;
  loanProductName: string;
  loanInterestRate: string;
  loanTermMonths: string;
  loanGraceMonths: string;
  loanCommission: string;
  loanOwnContribution: string;
  // Program
  programId: string;
  programLabel: string;
  programCustomName: string;
  // Finanse
  projectValue: number;
  fundingRate: number;
  returningClient: boolean;
  projectCount: number;
  // Warianty
  offeredVariants: Variant[];
  selectedVariant: Variant;
  // Załączniki
  caseStudyId: string;
  contactPersonId: string;
  // Treść (rich text — start prosty: dwa textareas)
  contentIntro: string;
  // Uwaga pilotaż 2026-07 (#5C): „Podsumowanie (footer)" zastąpione punktorami
  // w kafelku „Założenia oferty" (sekcja 04). Textarea: jeden punkt = jedna linia.
  calcBullets: string;
  /**
   * Pożyczka: sekcje 03 (Zakres), 05 (Proces) i 07 (FAQ) nadpisane per oferta.
   * Puste = tekst domyślny. FAQ trzymamy w tym samym kształcie co pary
   * tytuł/opis (t = pytanie, d = odpowiedź), żeby jeden edytor obsłużył trzy
   * listy; na `{q, a}` zamieniamy dopiero przy zapisie.
   */
  loanScopeTitle: string;
  loanScopeIntro: string;
  loanScopeItems: PairItem[];
  loanProcess: PairItem[];
  loanFaq: PairItem[];
  /**
   * Obsługa i rozliczanie: w cenie / osobno z kwotą / do uzgodnienia później.
   * Znacznik musi być jawny — każdy segment cennika ma stawkę miesięczną,
   * więc „niezerowa stawka" nie odróżnia oferty łączonej od zwykłej dotacyjnej.
   */
  execMode: ExecMode;
  // PR-D: edytowalne sekcje oferty
  programDescription: string; // HTML z Tiptapa
  altPrograms: AltProgramUI[]; // alternatywne programy (per oferta)
  // Etap 2: edytowalność per-oferta (uwagi PDF #3, #4, #6b)
  needs: { k: string; v: string }[]; // potrzeby klienta (sekcja intro)
  programReason: string; // uzasadnienie wyboru naboru (sekcja program)
  recommendationBasis: string; // zdiagnozowane potrzeby i podstawa rekomendacji (#3, sekcja 02)
  contentNotes: string; // uwagi/rabat (sekcja wynagrodzenia)
  // Ownership (admin only)
  assignedConsultantId: string;
  // Pricing override (sekcja 6.5 spec / PR #29)
  pricingMode: 'auto' | 'manual';
  overrides: Record<Variant, VariantOverrideUI>;
  execFee: ExecFeeUI;
};

type SimulatorResult = {
  funding: number;
  segment: { id: string; label: string };
  variants: Array<{
    id: Variant;
    name: string;
    base: number;
    sfAmount: number;
    monthly: number;
    total: number;
    expectedValue: number;
    breakEvenProbability: number;
  }>;
  recommendedVariantId: string;
};

const fmtPLN = (n: number) =>
  n.toLocaleString('pl-PL', { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + ' zł';

function emptyVariantOverride(): VariantOverrideUI {
  return { base: '', sfPct: '', monthly: '', payment: [...DEFAULT_PAYMENT_MILESTONES] };
}

function emptyOverrides(): Record<Variant, VariantOverrideUI> {
  return {
    I: emptyVariantOverride(),
    II: emptyVariantOverride(),
    III: emptyVariantOverride(),
    IV: emptyVariantOverride(),
  };
}

function emptyExecFee(): ExecFeeUI {
  return { kicker: '', title: '', desc: '', monthly: '' };
}

function overridesFromOffer(offer: OfferDto): Record<Variant, VariantOverrideUI> {
  const ov = offer.pricingOverride;
  const snap = offer.pricingSnapshot;
  const out = emptyOverrides();
  for (const id of ALL_VARIANTS) {
    const ovV = ov?.variants?.[id] ?? null;
    const snapV = snap?.variants?.find((x) => x.id === id);
    out[id] = {
      base: ovV?.base != null ? String(ovV.base) : snapV ? String(snapV.base) : '',
      sfPct:
        ovV?.sfPct != null
          ? String(Math.round(ovV.sfPct * 10000) / 100)
          : snapV
            ? String(Math.round(snapV.sfPct * 10000) / 100)
            : '',
      monthly: ovV?.monthly != null ? String(ovV.monthly) : snapV ? String(snapV.monthly) : '',
      payment:
        ovV?.payment ??
        (snapV?.payment && snapV.payment.length > 0
          ? snapV.payment
          : [...DEFAULT_PAYMENT_MILESTONES]),
    };
  }
  return out;
}

function execFeeFromOffer(offer: OfferDto): ExecFeeUI {
  const ex = offer.pricingOverride?.execFee;
  return {
    kicker: ex?.kicker ?? '',
    title: ex?.title ?? '',
    desc: ex?.desc ?? '',
    monthly: ex?.monthly != null ? String(ex.monthly) : '',
  };
}

function pricingModeFromOffer(offer: OfferDto): 'auto' | 'manual' {
  const variants = offer.pricingOverride?.variants;
  if (!variants) return 'auto';
  const hasAny = Object.values(variants).some((v) => v && Object.keys(v).length > 0);
  return hasAny ? 'manual' : 'auto';
}

function initialFromOffer(offer: OfferDto): FormState {
  const c = offer.content as
    | {
        intro?: unknown;
        programDescription?: unknown;
        altPrograms?: unknown;
        needs?: unknown;
        programReason?: unknown;
        notes?: unknown;
        calcBullets?: unknown;
        execIncluded?: unknown;
        recommendationBasis?: unknown;
        loan?: unknown;
        exec?: unknown;
      }
    | null;
  const loan =
    c?.loan && typeof c.loan === 'object' ? (c.loan as Record<string, unknown>) : null;
  const execData =
    c?.exec && typeof c.exec === 'object'
      ? (c.exec as { monthlyFee?: unknown; months?: unknown })
      : null;
  const loanProduct =
    loan?.product && typeof loan.product === 'object'
      ? (loan.product as Record<string, unknown>)
      : null;
  const lstr = (v: unknown) => (typeof v === 'string' ? v : '');
  const altPrograms = Array.isArray(c?.altPrograms)
    ? (c!.altPrograms as unknown[])
        .filter((p): p is Record<string, unknown> => typeof p === 'object' && p !== null)
        .map((p) => ({
          name: typeof p.name === 'string' ? p.name : '',
          program: typeof p.program === 'string' ? p.program : '',
          nabor: typeof p.nabor === 'string' ? p.nabor : '',
          desc: typeof p.desc === 'string' ? p.desc : '',
          url: typeof p.url === 'string' ? p.url : '',
          recommended: p.recommended === true,
          // Oferta sprzed migracji 20261020000001 nie ma tego pola — wracamy
          // do reguły po nazwie, tej samej, którą stosuje widok klienta.
          scopeVariant:
            typeof p.scopeVariant === 'string'
              ? normalizeScopeVariant(p.scopeVariant)
              : legacyScopeVariantFromName(
                  typeof p.name === 'string' ? p.name : '',
                  typeof p.program === 'string' ? p.program : '',
                ),
        }))
    : [];
  const parsedNeeds = Array.isArray(c?.needs)
    ? (c!.needs as unknown[])
        .filter((n): n is Record<string, unknown> => typeof n === 'object' && n !== null)
        .map((n) => ({
          k: typeof n.k === 'string' ? n.k : '',
          v: typeof n.v === 'string' ? n.v : '',
        }))
    : [];
  // WYSIWYG (uwaga 2026-07): pusta lista = oferta pokazywała niewidoczny w
  // formularzu fallback (stary tekst "Kredyt Ekologiczny"). Prefill domyślnymi,
  // żeby konsultant widział i edytował dokładnie to, co trafi do oferty.
  const needs = parsedNeeds.length > 0 ? parsedNeeds : defaultNeeds();
  return {
    clientName: offer.clientName,
    clientNip: offer.clientNip ?? '',
    clientIndustry: offer.clientIndustry ?? '',
    clientCompanySize: offer.clientCompanySize ?? '',
    clientVoivodeship: offer.clientVoivodeship ?? '',
    // toLocaleDateString('sv-SE') = YYYY-MM-DD w lokalnej strefie (format input[date])
    expiresAt: offer.expiresAt ? new Date(offer.expiresAt).toLocaleDateString('sv-SE') : '',
    offerKind:
      offer.offerKind === 'loan' ? 'loan' : offer.offerKind === 'exec' ? 'exec' : 'grant',
    execMonthlyFee: typeof execData?.monthlyFee === 'number' ? execData.monthlyFee : 3000,
    execMonths: typeof execData?.months === 'number' ? execData.months : 12,
    execProgramName: offer.offerKind === 'exec' ? offer.programLabel : '',
    loanBaseFee: typeof loan?.baseFee === 'number' ? loan.baseFee : 4000,
    loanSfPct:
      typeof loan?.sfPct === 'number' ? Math.round(loan.sfPct * 10000) / 100 : 1.5,
    loanSfNote: typeof loan?.sfNote === 'string' ? loan.sfNote : '',
    loanProductName: lstr(loanProduct?.name) || offer.programLabel,
    loanInterestRate: lstr(loanProduct?.interestRate),
    loanTermMonths: lstr(loanProduct?.termMonths),
    loanGraceMonths: lstr(loanProduct?.graceMonths),
    loanCommission: lstr(loanProduct?.commission),
    loanOwnContribution: lstr(loanProduct?.ownContribution),
    programId: offer.programId ?? '',
    programLabel: offer.programLabel,
    programCustomName: offer.programCustomName ?? '',
    projectValue: offer.projectValue,
    fundingRate: offer.fundingRate,
    returningClient: offer.returningClient,
    projectCount: offer.projectCount,
    offeredVariants: offer.offeredVariants as Variant[],
    selectedVariant: offer.selectedVariant as Variant,
    caseStudyId: offer.caseStudyId ?? '',
    contactPersonId: offer.contactPersonId ?? '',
    contentIntro: typeof c?.intro === 'string' ? c.intro : '',
    execMode: resolveExecMode(c),
    calcBullets: Array.isArray(c?.calcBullets)
      ? (c!.calcBullets as unknown[]).filter((b) => typeof b === 'string').join('\n')
      : '',
    programDescription: typeof c?.programDescription === 'string' ? c.programDescription : '',
    ...loanSectionsToForm(offer.content),
    altPrograms,
    needs,
    programReason: typeof c?.programReason === 'string' ? c.programReason : '',
    recommendationBasis: typeof c?.recommendationBasis === 'string' ? c.recommendationBasis : '',
    contentNotes: typeof c?.notes === 'string' ? c.notes : '',
    assignedConsultantId: offer.assignedConsultantId ?? '',
    pricingMode: pricingModeFromOffer(offer),
    overrides: overridesFromOffer(offer),
    execFee: execFeeFromOffer(offer),
  };
}

/** Sekcje pożyczki z `offer.content` do stanu formularza. Brak = puste listy. */
function loanSectionsToForm(content: unknown): Pick<
  FormState,
  'loanScopeTitle' | 'loanScopeIntro' | 'loanScopeItems' | 'loanProcess' | 'loanFaq'
> {
  const r = resolveLoanSections(content);
  return {
    loanScopeTitle: r.scope.title ?? '',
    loanScopeIntro: r.scope.intro ?? '',
    loanScopeItems: r.scope.items ?? [],
    loanProcess: r.process ?? [],
    loanFaq: (r.faq ?? []).map((f) => ({ t: f.q, d: f.a })),
  };
}

/** Stan formularza do `content` — tylko pola, które coś niosą. */
function loanSectionsToContent(form: FormState): Record<string, unknown> {
  const clean = (items: PairItem[]) =>
    items
      .map((i) => ({ t: i.t.trim(), d: i.d.trim() }))
      .filter((i) => i.t !== '');
  const out: Record<string, unknown> = {};
  const scopeItems = clean(form.loanScopeItems);
  const scope: Record<string, unknown> = {};
  if (form.loanScopeTitle.trim()) scope.title = form.loanScopeTitle.trim();
  if (form.loanScopeIntro.trim()) scope.intro = form.loanScopeIntro.trim();
  if (scopeItems.length > 0) scope.items = scopeItems;
  if (Object.keys(scope).length > 0) out.loanScope = scope;
  const process = clean(form.loanProcess);
  if (process.length > 0) out.loanProcess = process;
  const faq = clean(form.loanFaq).map((i) => ({ q: i.t, a: i.d }));
  if (faq.length > 0) out.loanFaq = faq;
  return out;
}

function blankInitial(): FormState {
  return {
    clientName: '',
    clientNip: '',
    clientIndustry: '',
    clientCompanySize: '',
    clientVoivodeship: '',
    expiresAt: '',
    offerKind: 'grant',
    execMonthlyFee: 3000,
    execMonths: 12,
    execProgramName: '',
    loanBaseFee: 4000,
    loanSfPct: 1.5,
    loanSfNote: '',
    loanProductName: '',
    loanInterestRate: '',
    loanTermMonths: '',
    loanGraceMonths: '',
    loanCommission: '',
    loanOwnContribution: '',
    programId: '',
    programLabel: '',
    programCustomName: '',
    projectValue: 3_000_000,
    fundingRate: 0.7,
    returningClient: false,
    projectCount: 1,
    offeredVariants: ['I', 'II', 'III'],
    selectedVariant: 'I',
    caseStudyId: '',
    contactPersonId: '',
    contentIntro: '',
    execMode: DEFAULT_EXEC_MODE,
    calcBullets: '',
    programDescription: '',
    loanScopeTitle: '',
    loanScopeIntro: '',
    loanScopeItems: [],
    loanProcess: [],
    loanFaq: [],
    altPrograms: [],
    needs: defaultNeeds(),
    programReason: '',
    recommendationBasis: '',
    contentNotes: '',
    assignedConsultantId: '',
    pricingMode: 'auto',
    overrides: emptyOverrides(),
    execFee: emptyExecFee(),
  };
}

type Props =
  | {
      mode: 'create';
      offer?: undefined;
      programs: ProgramOpt[];
      caseStudies: CaseStudyOpt[];
      contactPersons: ContactPersonOpt[];
      profiles: ProfileOpt[];
      canAssignConsultant: boolean;
      altProgramLibrary?: AltProgramOpt[];
      templates?: TemplateOpt[];
    }
  | {
      mode: 'edit';
      offer: OfferDto;
      programs: ProgramOpt[];
      caseStudies: CaseStudyOpt[];
      contactPersons: ContactPersonOpt[];
      profiles: ProfileOpt[];
      canAssignConsultant: boolean;
      altProgramLibrary?: AltProgramOpt[];
      templates?: TemplateOpt[];
    };

export default function OfferForm({
  mode,
  offer,
  caseStudies,
  contactPersons,
  profiles,
  canAssignConsultant,
  altProgramLibrary = [],
  templates = [],
}: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [form, setForm] = useState<FormState>(
    mode === 'edit' ? initialFromOffer(offer) : blankInitial(),
  );
  // Data ważności z chwili otwarcia formularza. Wysyłamy ją tylko, gdy ktoś ją
  // zmienił: serwer odrzuca datę z przeszłości, więc oferta z przeterminowaną
  // ważnością nie dawała się zapisać w ogóle — nawet przy dodaniu naboru
  // (zgłoszenie M. Półtoraka 2026-12-17).
  const [initialExpiresAt] = useState(form.expiresAt);
  const [pricing, setPricing] = useState<SimulatorResult | null>(null);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  // AI-DRAFT: wypełnianie z transkrypcji spotkania.
  const [draftOpen, setDraftOpen] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [draftFileName, setDraftFileName] = useState('');
  const draftFileRef = useRef<HTMLInputElement>(null);
  const [draftBusy, setDraftBusy] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [aiFilled, setAiFilled] = useState<Set<string>>(new Set());
  const withAI = (key: string, base: React.CSSProperties): React.CSSProperties =>
    aiFilled.has(key) ? { ...base, boxShadow: '0 0 0 2px #ffd54a', borderColor: '#f0b400' } : base;
  // Ten sam marker „uzupelnione przez AI" dla pol, ktore nie sa <input> —
  // RichTextEditor nie przyjmuje `style`, wiec podswietlamy jego wrapper.
  const aiHighlight: React.CSSProperties = {
    boxShadow: '0 0 0 2px #ffd54a',
    borderRadius: 8,
  };
  // Wynik ostatniej ekstrakcji do panelu podsumowania (transparentność „sprawdź").
  const [draftResult, setDraftResult] = useState<{
    filled: string[];
    warnings: string[];
    suggestedProjectValue: number | null;
    programMsg: string | null;
  } | null>(null);

  async function runDraft() {
    setDraftBusy(true);
    setDraftError(null);
    try {
      const file = draftFileRef.current?.files?.[0] ?? null;
      let res: Response;
      if (file) {
        const fd = new FormData();
        if (draftText.trim()) fd.append('transcript', draftText);
        fd.append('file', file);
        res = await fetch('/api/admin/offer-draft', { method: 'POST', body: fd });
      } else {
        if (draftText.trim().length < 20) {
          throw new Error('Wklej transkrypcję (min. 20 znaków) albo wgraj plik .docx/.txt.');
        }
        res = await fetch('/api/admin/offer-draft', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ transcript: draftText }),
        });
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? 'Analiza transkrypcji nie powiodła się.');

      const d = json.data as {
        fields: {
          clientName: string | null;
          clientNip: string | null;
          clientIndustry: string | null;
          clientCompanySize: string | null;
          clientVoivodeship: string | null;
          recommendationBasis: string | null;
          projectValue: number | null;
        };
        suggestedProgram: { id: string; name: string; program: string; nabor: string | null; desc: string | null } | null;
        warnings: string[];
      };

      const labels: Record<string, string> = {
        clientName: 'Nazwa firmy',
        clientNip: 'NIP',
        clientIndustry: 'Branża',
        clientCompanySize: 'Wielkość firmy',
        clientVoivodeship: 'Województwo',
        recommendationBasis: 'Wprowadzenie (sekcja 01)',
      };
      const filledKeys = new Set<string>();
      const filledLabels: string[] = [];

      setForm((f) => {
        const next = { ...f };
        const fillText = (key: keyof FormState, val: string | null) => {
          if (!val) return;
          if (String(next[key] ?? '').trim() !== '') return; // fill-empty-only
          (next[key] as string) = val;
          filledKeys.add(key as string);
          if (labels[key as string]) filledLabels.push(labels[key as string]);
        };
        fillText('clientName', d.fields.clientName);
        fillText('clientNip', d.fields.clientNip);
        fillText('clientIndustry', d.fields.clientIndustry);
        fillText('clientCompanySize', d.fields.clientCompanySize);
        fillText('clientVoivodeship', d.fields.clientVoivodeship);
        fillText('recommendationBasis', d.fields.recommendationBasis);

        // Program: dodaj jako rekomendowany tylko gdy lista jest pusta (fill-empty-only).
        if (d.suggestedProgram && next.altPrograms.length === 0) {
          next.altPrograms = [
            {
              name: d.suggestedProgram.name,
              program: d.suggestedProgram.program,
              nabor: d.suggestedProgram.nabor ?? '',
              desc: d.suggestedProgram.desc ?? '',
              url: '',
              recommended: true,
              // Podpowiedź AI nie pochodzi z biblioteki, więc nie niesie
              // zadeklarowanego wariantu. Zgadujemy po nazwie i zostawiamy do
              // sprawdzenia — pole jest widoczne w formularzu.
              scopeVariant: legacyScopeVariantFromName(
                d.suggestedProgram.name,
                d.suggestedProgram.program,
              ),
            },
          ];
          filledKeys.add('altPrograms');
        }
        return next;
      });

      let programMsg: string | null = null;
      if (d.suggestedProgram) {
        programMsg = filledKeys.has('altPrograms')
          ? `Dodano rekomendowany program: „${d.suggestedProgram.name}".`
          : `Sugestia programu: „${d.suggestedProgram.name}" — masz już programy na liście, dodaj ręcznie, jeśli chcesz.`;
      }

      setAiFilled(filledKeys);
      setDraftResult({
        filled: filledLabels,
        warnings: d.warnings ?? [],
        suggestedProjectValue: d.fields.projectValue,
        programMsg,
      });
      setDraftOpen(false);
      setDraftText('');
      setDraftFileName('');
      if (draftFileRef.current) draftFileRef.current.value = '';
    } catch (e) {
      setDraftError((e as Error).message);
    } finally {
      setDraftBusy(false);
    }
  }

  // Feature #1: pre-fill z szablonu (tryb create). Pobiera pełny template_data
  // (lista jest lekka) i nakłada na blank — pola klienta zostają puste.
  const [tplLoading, setTplLoading] = useState(false);
  const { ask, dialog: promptDialog } = usePromptDialog();
  async function applyTemplateById(id: string) {
    if (!id) return;
    setTplLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/offer-templates/${id}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? 'Nie udało się wczytać szablonu.');
      const data = (json.data?.template_data ?? {}) as Record<string, unknown>;
      setForm((f) => {
        const next = applyTemplate(blankInitial(), { ...extractTemplate(f), ...data }) as FormState;
        // Stare szablony (sprzed WYSIWYG-prefill) mają needs: [] — pusta lista
        // renderowałaby na ofercie niewidoczny fallback. Przywracamy prefill.
        if (next.needs.length === 0) next.needs = defaultNeeds();
        return next;
      });
      setSuccess('Szablon wczytany — uzupełnij dane klienta.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setTplLoading(false);
    }
  }

  // Feature #1: zapis obecnego formularza jako szablon (bez danych klienta).
  async function saveAsTemplate() {
    const name = await ask({
      title: 'Zapisz jako szablon',
      label: 'Nazwa szablonu',
      hint: 'Szablon zapisuje strukturę oferty bez danych klienta.',
      placeholder: 'np. FENG SMART — produkcja',
      required: true,
      confirmLabel: 'Zapisz szablon',
    });
    if (!name || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/offer-templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          template_data: extractTemplate(form as unknown as Record<string, unknown>),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? 'Zapis szablonu nie powiódł się.');
      setSuccess(`Szablon „${name.trim()}" zapisany.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // Pilotaż 2026-07 (#2): katalog „Programy" wygaszony — selectProgram usunięty.

  // Live pricing preview — debounced 400ms na zmianach finansów.
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      void fetchPricing();
    }, 400);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.projectValue, form.fundingRate, form.returningClient, form.projectCount]);

  async function fetchPricing() {
    // Pożyczka (opłata + %) i zakres 2 (stawka × miesiące) liczą się lokalnie —
    // symulator dotyczy wyłącznie segmentowego cennika dotacyjnego.
    if (form.offerKind !== 'grant') return;
    if (form.projectValue <= 0 || form.fundingRate <= 0) return;
    try {
      const res = await fetch('/api/simulator/pricing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectValue: form.projectValue,
          fundingRate: form.fundingRate,
          probability: SIM_PROBABILITY,
          returningClient: form.returningClient,
          projectCount: form.projectCount,
          monthsExec: SIM_MONTHS_EXEC,
        }),
      });
      const json = await res.json();
      if (res.ok) setPricing(json.data);
    } catch {
      // Silent — preview is non-critical.
    }
  }

  function toggleOffered(v: Variant) {
    const next = form.offeredVariants.includes(v)
      ? form.offeredVariants.filter((x) => x !== v)
      : [...form.offeredVariants, v];
    if (next.length === 0) return; // co najmniej 1
    setForm((f) => ({
      ...f,
      offeredVariants: next,
      selectedVariant: next.includes(f.selectedVariant) ? f.selectedVariant : next[0],
    }));
  }

  // Toggle Auto/Ręczne — przy włączaniu Manual prefillujemy override z bieżącego
  // simulator pricingu (lub snapshotu), żeby konsultant edytował od realnych
  // wartości a nie pustych pól.
  function setPricingMode(next: 'auto' | 'manual') {
    setForm((f) => {
      if (next === f.pricingMode) return f;
      if (next === 'auto') return { ...f, pricingMode: 'auto' };
      // → manual: prefill z pricing (jeśli jest), inaczej zostaw obecne overrides
      const overrides = { ...f.overrides };
      if (pricing) {
        for (const id of ALL_VARIANTS) {
          const pv = pricing.variants.find((x) => x.id === id);
          if (!pv) continue;
          const cur = overrides[id];
          overrides[id] = {
            base: cur.base !== '' ? cur.base : String(pv.base),
            sfPct:
              cur.sfPct !== ''
                ? cur.sfPct
                : pv.total > 0 && pv.base >= 0
                  ? // sfAmount/funding ≈ sfPct, ale simulator zwraca już sfAmount —
                    // odzyskujemy % z (sfAmount/funding) * 100
                    String(Math.round((pv.sfAmount / Math.max(1, pricing.funding)) * 10000) / 100)
                  : '',
            monthly: cur.monthly !== '' ? cur.monthly : String(pv.monthly),
            payment: cur.payment.length > 0 ? cur.payment : [...DEFAULT_PAYMENT_MILESTONES],
          };
        }
      }
      return { ...f, pricingMode: 'manual', overrides };
    });
  }

  function updateOverride(id: Variant, key: keyof VariantOverrideUI, value: string) {
    setForm((f) => ({
      ...f,
      overrides: { ...f.overrides, [id]: { ...f.overrides[id], [key]: value } },
    }));
  }

  function updatePayment(id: Variant, idx: number, key: 'pct' | 'when', value: string) {
    setForm((f) => {
      const list = [...f.overrides[id].payment];
      list[idx] = { ...list[idx], [key]: key === 'pct' ? Number(value) : value };
      return {
        ...f,
        overrides: { ...f.overrides, [id]: { ...f.overrides[id], payment: list } },
      };
    });
  }

  function addPayment(id: Variant) {
    setForm((f) => {
      const list = [...f.overrides[id].payment, { pct: 0, when: '' }];
      return {
        ...f,
        overrides: { ...f.overrides, [id]: { ...f.overrides[id], payment: list } },
      };
    });
  }

  function removePayment(id: Variant, idx: number) {
    setForm((f) => {
      const list = f.overrides[id].payment.filter((_, i) => i !== idx);
      return {
        ...f,
        overrides: { ...f.overrides, [id]: { ...f.overrides[id], payment: list } },
      };
    });
  }

  function updateExecFee<K extends keyof ExecFeeUI>(key: K, value: ExecFeeUI[K]) {
    setForm((f) => ({ ...f, execFee: { ...f.execFee, [key]: value } }));
  }

  // Buduje pricingOverride do wysłania w body PATCH/POST.
  // Auto mode + brak exec-fee → {} (czyści override).
  // Manual mode → variants per offered + execFee fields jeśli wypełnione.
  function buildPricingOverride(): PricingOverride {
    const out: PricingOverride = {};
    if (form.pricingMode === 'manual') {
      const variants: NonNullable<PricingOverride['variants']> = {};
      for (const id of form.offeredVariants) {
        const o = form.overrides[id];
        const v: VariantOverride = {};
        if (o.base !== '' && !Number.isNaN(Number(o.base))) v.base = Number(o.base);
        if (o.sfPct !== '' && !Number.isNaN(Number(o.sfPct))) v.sfPct = Number(o.sfPct) / 100;
        if (o.monthly !== '' && !Number.isNaN(Number(o.monthly))) v.monthly = Number(o.monthly);
        const cleanPayment = o.payment.filter((p) => p.when.trim() !== '' && p.pct >= 0);
        if (cleanPayment.length > 0) v.payment = cleanPayment;
        if (Object.keys(v).length > 0) variants[id] = v;
      }
      if (Object.keys(variants).length > 0) out.variants = variants;
    }
    const ex: NonNullable<PricingOverride['execFee']> = {};
    if (form.execFee.kicker.trim()) ex.kicker = form.execFee.kicker.trim();
    if (form.execFee.title.trim()) ex.title = form.execFee.title.trim();
    if (form.execFee.desc.trim()) ex.desc = form.execFee.desc.trim();
    if (form.execFee.monthly !== '' && !Number.isNaN(Number(form.execFee.monthly))) {
      ex.monthly = Number(form.execFee.monthly);
    }
    if (Object.keys(ex).length > 0) out.execFee = ex;
    return out;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    // Uwaga pilotaż 2026-07 (#2): nazwa programu pochodzi z pozycji oznaczonej
    // jako REKOMENDOWANA na liście „Inne możliwości wsparcia" (scalenie katalogów).
    const isLoan = form.offerKind === 'loan';
    const isExec = form.offerKind === 'exec';
    const recommendedAlt = form.altPrograms.find((p) => p.recommended && p.name.trim() !== '');
    const recommendedLabel = recommendedAlt?.name.trim() ?? '';
    if (!form.clientName.trim()) {
      setError('Nazwa klienta jest wymagana.');
      return;
    }
    if (isLoan) {
      if (!form.loanProductName.trim()) {
        setError('Podaj nazwę produktu pożyczkowego.');
        return;
      }
      if (!(form.projectValue > 0)) {
        setError('Podaj kwotę pożyczki.');
        return;
      }
    } else if (isExec) {
      if (!form.execProgramName.trim()) {
        setError('Podaj program, w ramach którego przyznano dofinansowanie.');
        return;
      }
      if (!(form.projectValue > 0)) {
        setError('Podaj kwotę przyznanego dofinansowania.');
        return;
      }
      if (!Number.isInteger(form.execMonths) || form.execMonths < 1 || form.execMonths > 120) {
        setError('Okres obsługi musi być liczbą całkowitą miesięcy z zakresu 1–120.');
        return;
      }
    } else {
      if (!recommendedLabel) {
        setError('Oznacz jeden program na liście „Inne możliwości wsparcia" jako rekomendowany (to on trafia do nagłówka „Rekomendujemy").');
        return;
      }
      if (!form.offeredVariants.includes(form.selectedVariant)) {
        setError('Wybrany wariant musi być w zaznaczonych ofertowych.');
        return;
      }
    }
    if (form.clientNip && !/^\d{10}$/.test(form.clientNip)) {
      setError('NIP musi mieć 10 cyfr.');
      return;
    }

    setBusy(true);
    const content: Record<string, unknown> = {};
    if (form.contentIntro.trim()) content.intro = form.contentIntro.trim();
    // Uwaga pilotaż 2026-07 (#5C): punktory kafelka — jeden punkt = jedna linia.
    const calcBullets = form.calcBullets
      .split('\n')
      .map((s) => s.trim())
      .filter((s) => s !== '');
    if (calcBullets.length > 0) content.calcBullets = calcBullets;
    if (form.offerKind === 'grant') {
      content.execMode = form.execMode;
      // Starsze odczyty (np. integracje) znają tylko znacznik logiczny.
      if (form.execMode === 'included') content.execIncluded = true;
    }
    // Pożyczka: sekcje 03/05/07 per oferta. Zapisujemy tylko to, co wypełnione —
    // brak klucza oznacza tekst domyślny (patrz resolveLoanSections).
    if (form.offerKind === 'loan') Object.assign(content, loanSectionsToContent(form));
    if (form.programDescription.trim()) content.programDescription = form.programDescription;
    const cleanAlts = form.altPrograms.filter(
      (p) => p.name.trim() !== '' || p.desc.trim() !== '' || p.program.trim() !== '',
    );
    if (cleanAlts.length > 0) content.altPrograms = cleanAlts;

    // Uwaga pilotaż 2026-07 (#1A): content.needs zapisujemy ZAWSZE (też pustą listę)
    // — usunięcie wszystkich punktów w panelu ma dać pustą sekcję w ofercie, a nie
    // fallback do domyślnych. Fallback (render) działa tylko gdy klucz nigdy nie powstał.
    const cleanNeeds = form.needs.filter((n) => n.k.trim() !== '' || n.v.trim() !== '');
    content.needs = cleanNeeds.map((n) => ({ k: n.k.trim(), v: n.v.trim() }));
    if (form.programReason.trim()) content.programReason = form.programReason.trim();
    if (form.recommendationBasis.trim()) content.recommendationBasis = form.recommendationBasis.trim();
    if (form.contentNotes.trim()) content.notes = form.contentNotes.trim();

    const baseBody = {
      clientName: form.clientName.trim(),
      // Ważność: tylko edit (create nie przyjmuje). Koniec dnia lokalnie → ISO;
      // walidacja backendu wymaga min +1h / max +365 dni. null = bezterminowo.
      ...(mode === 'edit' && form.expiresAt !== initialExpiresAt
        ? {
            expiresAt: form.expiresAt
              ? new Date(`${form.expiresAt}T23:59:00`).toISOString()
              : null,
          }
        : {}),
      clientNip: form.clientNip.trim() || undefined,
      clientIndustry: form.clientIndustry.trim() || undefined,
      clientCompanySize: form.clientCompanySize || undefined,
      clientVoivodeship: form.clientVoivodeship.trim() || undefined,
      programId: undefined,
      programCustomName: form.programCustomName.trim() || undefined,
      projectValue: form.projectValue,
      caseStudyId: form.caseStudyId || undefined,
      contactPersonId: form.contactPersonId || undefined,
      assignedConsultantId:
        canAssignConsultant && form.assignedConsultantId ? form.assignedConsultantId : undefined,
      content,
    };

    const body = isExec
      ? {
          ...baseBody,
          offerKind: 'exec' as const,
          // Zakres 2: nagłówek oferty niesie nazwę programu, w ramach którego
          // przyznano dofinansowanie.
          programLabel: form.execProgramName.trim(),
          exec: { monthlyFee: form.execMonthlyFee, months: form.execMonths },
        }
      : isLoan
      ? {
          ...baseBody,
          offerKind: 'loan' as const,
          // Pożyczka: nazwa produktu trafia jako programLabel (nagłówek oferty).
          programLabel: form.loanProductName.trim(),
          loan: {
            baseFee: form.loanBaseFee,
            sfPct: form.loanSfPct / 100, // % → ułamek
            // Zawsze wysyłamy stringa (także pustego): `''` to świadome
            // „bez opisu", nie brak danych — stąd brak `|| undefined`.
            sfNote: form.loanSfNote.trim(),
            product: {
              name: form.loanProductName.trim() || undefined,
              interestRate: form.loanInterestRate.trim() || undefined,
              termMonths: form.loanTermMonths.trim() || undefined,
              graceMonths: form.loanGraceMonths.trim() || undefined,
              commission: form.loanCommission.trim() || undefined,
              ownContribution: form.loanOwnContribution.trim() || undefined,
            },
          },
        }
      : {
          ...baseBody,
          offerKind: 'grant' as const,
          // #2: brak katalogu „Programy" — programId nie ustawiany; label z rekomendowanej pozycji.
          programLabel: recommendedLabel,
          fundingRate: form.fundingRate,
          returningClient: form.returningClient,
          projectCount: form.projectCount,
          selectedVariant: form.selectedVariant,
          offeredVariants: form.offeredVariants,
          pricingOverride: buildPricingOverride(),
        };

    try {
      const url = mode === 'create' ? '/api/offers' : `/api/offers/${offer!.id}`;
      const method = mode === 'create' ? 'POST' : 'PATCH';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) {
        // 422 z API niesie details.issues — bez tego konsultant widzial samo
        // "Nieprawidlowe dane wejsciowe." i nie wiedzial, ktore pole poprawic.
        setError(formatApiError(json, `${method} failed.`));
        return;
      }
      if (mode === 'create') {
        const id = json.data?.id;
        startTransition(() => {
          if (id) router.push(`/admin/offers/${id}/edit`);
          else router.push('/admin/offers');
          router.refresh();
        });
      } else {
        setSuccess('Zapisano.');
        startTransition(() => router.refresh());
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }


  const isEditingSentOffer = mode === 'edit' && offer!.status !== 'draft';

  return (
    <form onSubmit={submit} style={formStyle}>
      {promptDialog}
      {isEditingSentOffer && (
        <div style={warnBox}>
          <strong>Uwaga:</strong> oferta ma status <code>{offer!.status}</code>. Zmiany finansów
          spowodują rekalkulację snapshotu i unieważnienie cache PDF.
        </div>
      )}

      {/* Feature #1: wybór szablonu (tylko nowa oferta). Pre-fill wszystkich pól
          oprócz danych klienta. */}
      {mode === 'create' && templates.length > 0 && (
        <div style={{ marginBottom: 20, padding: 14, background: '#f2f5fa', border: '1px solid #e4e9f2', borderRadius: 10 }}>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#3a4254', marginBottom: 6 }}>
            Zacznij od szablonu (opcjonalnie)
          </label>
          <select
            defaultValue=""
            disabled={tplLoading}
            onChange={(e) => applyTemplateById(e.target.value)}
            style={{ width: '100%', maxWidth: 420, padding: '8px 10px', border: '1px solid #d4dae6', borderRadius: 6, fontSize: 14 }}
          >
            <option value="">— bez szablonu (pusty formularz) —</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
          {tplLoading && <span style={{ marginLeft: 10, fontSize: 13, color: '#6b7a92' }}>wczytuję…</span>}
        </div>
      )}

      {/* AI-DRAFT: wypełnianie z transkrypcji spotkania */}
      <div style={{ marginBottom: 20 }}>
        <button
          type="button"
          onClick={() => { setDraftError(null); setDraftOpen(true); }}
          style={btnDraft}
          title="Wklej lub wgraj transkrypcję spotkania — Claude wypełni wstępnie dane klienta, wprowadzenie i podpowie program"
        >
          ✨ Wypełnij z transkrypcji spotkania
        </button>
        <span style={{ marginLeft: 10, fontSize: 12, color: '#6b7a92' }}>
          Uzupełnia tylko puste pola. Wszystko do sprawdzenia — nic nie wysyłamy.
        </span>
      </div>

      {draftResult && (
        <div style={draftPanel}>
          <button type="button" onClick={() => { setDraftResult(null); setAiFilled(new Set()); }}
            style={draftPanelClose} title="Zamknij podsumowanie">×</button>
          <strong style={{ color: '#1f6f3f' }}>Wypełniono z transkrypcji — sprawdź podświetlone pola.</strong>
          {draftResult.filled.length > 0 ? (
            <p style={{ margin: '6px 0 0', fontSize: 13 }}>Uzupełnione: {draftResult.filled.join(', ')}.</p>
          ) : (
            <p style={{ margin: '6px 0 0', fontSize: 13 }}>Nie uzupełniono żadnego pustego pola (mogły być już wypełnione).</p>
          )}
          {draftResult.programMsg && <p style={{ margin: '6px 0 0', fontSize: 13 }}>{draftResult.programMsg}</p>}
          {draftResult.suggestedProjectValue !== null && (
            <p style={{ margin: '8px 0 0', fontSize: 13 }}>
              Wartość projektu z rozmowy: <strong>{fmtPLN(draftResult.suggestedProjectValue)}</strong> —{' '}
              <button
                type="button"
                onClick={() => {
                  update('projectValue', draftResult.suggestedProjectValue!);
                  setAiFilled((s) => new Set(s).add('projectValue'));
                  setDraftResult((r) => (r ? { ...r, suggestedProjectValue: null } : r));
                }}
                style={btnInlineAccent}
              >
                wstaw kwotę
              </button>{' '}
              (potwierdź — steruje cennikiem).
            </p>
          )}
          {draftResult.warnings.length > 0 && (
            <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 12.5, color: '#8a6d1f' }}>
              {draftResult.warnings.map((w, i) => <li key={i}>{w}</li>)}
            </ul>
          )}
        </div>
      )}

      {draftOpen && (
        <div style={modalOverlay} onClick={() => !draftBusy && setDraftOpen(false)}>
          <div style={modalBox} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 4px', fontSize: 18 }}>Wypełnij z transkrypcji spotkania</h3>
            <p style={{ margin: '0 0 14px', fontSize: 13, color: '#6b7a92' }}>
              Wklej transkrypcję albo wgraj plik (.docx / .txt). Claude wyciągnie nazwę podmiotu,
              zdiagnozowane potrzeby, województwo, branżę i podpowie program. Kwotę projektu potwierdzasz ręcznie.
              Transkryptu nie zapisujemy.
            </p>
            <textarea
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              rows={10}
              placeholder="Wklej tutaj transkrypcję rozmowy…"
              style={{ ...textarea, width: '100%', boxSizing: 'border-box' }}
            />
            <div style={{ margin: '10px 0', fontSize: 13 }}>
              <label style={{ fontWeight: 600, color: '#3a4254' }}>…albo wgraj plik: </label>
              <input
                ref={draftFileRef}
                type="file"
                accept=".docx,.txt"
                onChange={(e) => setDraftFileName(e.target.files?.[0]?.name ?? '')}
              />
              {draftFileName && <span style={{ color: '#6b7a92' }}> {draftFileName}</span>}
            </div>
            {draftError && <div style={{ ...warnBox, background: '#fdecec', borderColor: '#f5c2c2' }}>{draftError}</div>}
            <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
              <button type="button" onClick={runDraft} disabled={draftBusy} style={btnDraft}>
                {draftBusy ? 'Analizuję…' : 'Analizuj i wypełnij'}
              </button>
              <button type="button" onClick={() => setDraftOpen(false)} disabled={draftBusy} style={btnSecondaryAction}>
                Anuluj
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 0: Typ oferty — steruje cennikiem i widokiem klienta */}
      <Section title="Typ oferty">
        <div style={modeToggleRow}>
          <label style={radioRow}>
            <input
              type="radio"
              name="offerKind"
              checked={form.offerKind === 'grant'}
              onChange={() => update('offerKind', 'grant')}
            />
            <span>Dotacja (segmenty, warianty I–IV)</span>
          </label>
          <label style={radioRow}>
            <input
              type="radio"
              name="offerKind"
              checked={form.offerKind === 'loan'}
              onChange={() => update('offerKind', 'loan')}
            />
            <span>Pożyczka (opłata wstępna + % od kwoty pożyczki)</span>
          </label>
          <label style={radioRow}>
            <input
              type="radio"
              name="offerKind"
              checked={form.offerKind === 'exec'}
              onChange={() => update('offerKind', 'exec')}
            />
            <span>Realizacja i rozliczenie (sam zakres 2, stawka miesięczna)</span>
          </label>
        </div>
        <p style={hint}>
          {form.offerKind === 'loan'
            ? 'Pożyczka: jedno wynagrodzenie (opłata wstępna + success fee od kwoty pożyczki), bez wariantów i bez części miesięcznej. Parametry produktu ustawiasz poniżej — dotyczą tylko tej oferty.'
            : form.offerKind === 'exec'
              ? 'Realizacja i rozliczenie: dla klienta, który MA JUŻ decyzję o dofinansowaniu i szuka wyłącznie obsługi projektu. Sama stawka miesięczna — bez opłaty wstępnej, bez wariantów i bez wynagrodzenia wynikowego (nie ma czego pozyskiwać).'
              : 'Dotacja: cennik z konfiguracji segmentów, warianty I–IV, wynagrodzenie wykonawcze (miesięczne).'}
        </p>
      </Section>

      {/* SECTION 1: Klient */}
      <Section title="Klient">
        <Grid2>
          <Field label="Nazwa firmy *">
            <input
              type="text"
              required
              maxLength={200}
              value={form.clientName}
              onChange={(e) => update('clientName', e.target.value)}
              style={withAI('clientName', input)}
            />
          </Field>
          <Field label="NIP (10 cyfr)">
            <input
              type="text"
              inputMode="numeric"
              pattern="\d{10}"
              maxLength={10}
              value={form.clientNip}
              onChange={(e) => update('clientNip', e.target.value.replace(/\D/g, ''))}
              style={withAI('clientNip', input)}
            />
          </Field>
          <Field label="Branża">
            <input
              type="text"
              maxLength={200}
              value={form.clientIndustry}
              onChange={(e) => update('clientIndustry', e.target.value)}
              style={withAI('clientIndustry', input)}
            />
          </Field>
          <Field label="Wielkość firmy">
            <select
              value={form.clientCompanySize}
              onChange={(e) => update('clientCompanySize', e.target.value)}
              style={withAI('clientCompanySize', input)}
            >
              {COMPANY_SIZES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Województwo">
            <select
              value={form.clientVoivodeship}
              onChange={(e) => update('clientVoivodeship', e.target.value)}
              style={withAI('clientVoivodeship', input)}
            >
              {VOIVODESHIPS.map((v) => (
                <option key={v.value} value={v.value}>
                  {v.label}
                </option>
              ))}
            </select>
          </Field>
        </Grid2>
        {/* Audyt 2026-07 pkt 1: badge "Oferta ważna do" na ofercie/PDF czyta
            expires_at — dotąd nie było pola w UI (tylko API). Create nie
            przyjmuje expiresAt, stąd pole dopiero w edycji. */}
        {mode === 'edit' && (
          <Field label="Ważność oferty (do kiedy) — puste = bezterminowo, bez badge na ofercie">
            {/* Zakres jak walidacja serwera (dziś … za rok), żeby kalendarz nie
                proponował dat, których zapis i tak się nie uda. */}
            <input
              type="date"
              value={form.expiresAt}
              min={new Date().toLocaleDateString('sv-SE')}
              max={new Date(Date.now() + 364 * 24 * 60 * 60 * 1000).toLocaleDateString('sv-SE')}
              onChange={(e) => update('expiresAt', e.target.value)}
              style={input}
            />
            <p style={hint}>
              Klient zobaczy „Oferta ważna do {'{data}'}” w nagłówku oferty i na okładce PDF.
              Po tej dacie link wygasa (410).
            </p>
          </Field>
        )}
      </Section>

      {/* SECTION 01 (reorg 2026-07-15): Wprowadzenie — zdiagnozowane potrzeby i podstawa rekomendacji */}
      <Section title="Wprowadzenie — zdiagnozowane potrzeby i podstawa rekomendacji (sekcja 01)">
        {/* Podpowiedź przy pierwszym polu tekstowym — wartość tokenu stoi w
            ustawieniach, więc zmiana przepisu nie wymaga ruszania szablonów. */}
        <p style={hint}>
          W polach tekstowych możesz użyć <code>{'{{de_minimis}}'}</code> — oferta podstawi
          aktualny limit pomocy de minimis z Ustawień firmowych.
        </p>
        <Field label="Zdiagnozowane potrzeby i podstawa rekomendacji (sekcja 01) — puste = pusta sekcja 01">
          {/* Edytor tekstu zamiast textarea: sekcja 01 potrzebowala akapitow i
              pogrubien (uwagi z pilotazu 2026-08). Stare oferty z czystym
              tekstem renderuja sie dalej poprawnie — patrz sanitizeProse. */}
          <div style={aiFilled.has('recommendationBasis') ? aiHighlight : undefined}>
            <RichTextEditor
              value={form.recommendationBasis}
              onChange={(html) => update('recommendationBasis', html)}
              placeholder="Opisz realne, zdiagnozowane potrzeby klienta i merytoryczną podstawę, z której wynika rekomendacja działania — pogrub to, co ma wpaść w oko."
              minHeight={200}
            />
          </div>
        </Field>
      </Section>

      {/* SECTION 02-exec: Zakres 2 — program przyznany + stawka i okres obsługi */}
      {form.offerKind === 'exec' && (
        <Section title="Realizacja i rozliczenie (sekcja 02)">
          <p style={hint}>
            Oferta dla klienta, który ma już decyzję o dofinansowaniu. Nazwa programu trafia
            do nagłówka oferty, a stawka i okres — do cennika. Wszystkie wartości dotyczą
            tylko tej oferty.
          </p>
          <Grid2>
            <Field label="Program, w ramach którego przyznano dofinansowanie *">
              <input
                type="text"
                maxLength={200}
                value={form.execProgramName}
                onChange={(e) => update('execProgramName', e.target.value)}
                style={input}
                placeholder="np. FENG 2.33 Zielony Fundusz Gwarancyjny"
              />
            </Field>
            <Field label="Stawka miesięczna (PLN netto)">
              <input
                type="number"
                min={0}
                max={1_000_000}
                step="any"
                value={form.execMonthlyFee}
                onChange={(e) => update('execMonthlyFee', Number(e.target.value))}
                style={input}
              />
            </Field>
            <Field label="Okres obsługi (miesiące)">
              <input
                type="number"
                min={1}
                max={120}
                step={1}
                value={form.execMonths}
                onChange={(e) => update('execMonths', Math.round(Number(e.target.value)))}
                style={input}
              />
            </Field>
          </Grid2>
          <p style={hint}>
            Razem:{' '}
            <strong>
              {(form.execMonthlyFee * form.execMonths).toLocaleString('pl-PL')} zł netto
            </strong>{' '}
            za {form.execMonths} mies. Klient widzi tę kwotę jako {'„Razem za cały okres”'} —
            rozliczenie jest miesięczne, więc zmiana okresu realizacji zmieni sumę.
          </p>
        </Section>
      )}

      {/* SECTION 02-loan: Produkt pożyczkowy — parametry ustawiane per oferta */}
      {form.offerKind === 'loan' && (
        <Section title="Produkt pożyczkowy (sekcja 02)">
          <p style={hint}>
            Parametry dotyczą tylko tej oferty (brak katalogu produktów). Pola opisowe — wpisz tak,
            jak mają się pokazać klientowi, np. „od 2% w skali roku”, „do 84 mies.”.
          </p>
          <Grid2>
            <Field label="Nazwa produktu *">
              <input
                type="text"
                maxLength={200}
                value={form.loanProductName}
                onChange={(e) => update('loanProductName', e.target.value)}
                placeholder="np. Pożyczka na inwestycje w MŚP"
                style={input}
              />
            </Field>
            <Field label="Oprocentowanie">
              <input
                type="text"
                maxLength={120}
                value={form.loanInterestRate}
                onChange={(e) => update('loanInterestRate', e.target.value)}
                placeholder="np. od 2% w skali roku"
                style={input}
              />
            </Field>
            <Field label="Okres spłaty">
              <input
                type="text"
                maxLength={120}
                value={form.loanTermMonths}
                onChange={(e) => update('loanTermMonths', e.target.value)}
                placeholder="np. do 84 mies."
                style={input}
              />
            </Field>
            <Field label="Karencja">
              <input
                type="text"
                maxLength={120}
                value={form.loanGraceMonths}
                onChange={(e) => update('loanGraceMonths', e.target.value)}
                placeholder="np. do 12 mies."
                style={input}
              />
            </Field>
            <Field label="Prowizja">
              <input
                type="text"
                maxLength={120}
                value={form.loanCommission}
                onChange={(e) => update('loanCommission', e.target.value)}
                placeholder="np. 0 zł"
                style={input}
              />
            </Field>
            <Field label="Wkład własny">
              <input
                type="text"
                maxLength={120}
                value={form.loanOwnContribution}
                onChange={(e) => update('loanOwnContribution', e.target.value)}
                placeholder="np. brak wymogu"
                style={input}
              />
            </Field>
          </Grid2>
        </Section>
      )}

      {/* SECTION 02a (reorg): Programy wsparcia — rekomendowany + alternatywne (tylko dotacja) */}
      {form.offerKind === 'grant' && (
      <Section title="Programy wsparcia (Inne możliwości wsparcia)">
        <p style={hint}>
          Wybierz programy z biblioteki (<em>/admin/alt-programs</em>) i{' '}
          <strong>oznacz jeden jako rekomendowany</strong> — jego nazwa, termin i opis trafią
          do nagłówka „Rekomendujemy”, reszta jako alternatywy. Pusta lista = domyślne 4 programy.
        </p>

        {/* Wariant A (2026-07-15): dodawanie TYLKO z biblioteki przez listę rozwijaną
            (bez edycji ad-hoc). Nowy program dodajesz najpierw w /admin/alt-programs. */}
        <Field label="Dodaj program z biblioteki">
          <select
            value=""
            onChange={(e) => {
              const lib = altProgramLibrary.find((l) => l.id === e.target.value);
              if (!lib) return;
              update('altPrograms', [
                ...form.altPrograms,
                {
                  name: lib.name,
                  program: lib.program,
                  nabor: lib.nabor ?? '',
                  desc: lib.desc ?? '',
                  url: lib.url ?? '',
                  recommended: false,
                  scopeVariant: normalizeScopeVariant(lib.scope_variant),
                },
              ]);
            }}
            style={input}
          >
            <option value="">— wybierz program z biblioteki —</option>
            {altProgramLibrary
              .filter(
                (lib) =>
                  !form.altPrograms.some(
                    (p) => p.name === lib.name && p.program === lib.program,
                  ),
              )
              .map((lib) => (
                <option key={lib.id} value={lib.id}>
                  {lib.name} — {lib.program}
                </option>
              ))}
          </select>
        </Field>

        {form.altPrograms.length === 0 ? (
          <p style={hint}>
            Brak wybranych programów — dodaj z listy powyżej. Pusta lista = domyślne 4 programy z szablonu.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
            {form.altPrograms.map((p, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '10px 14px',
                  border: '1px solid #e4e6ec',
                  borderRadius: 8,
                  background: p.recommended ? '#fff5f5' : '#fff',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, color: '#2a324b' }}>{p.name || '—'}</div>
                  <div style={{ fontSize: 12, color: '#6b7a92' }}>
                    {p.program}
                    {p.nabor ? ` · nabór: ${p.nabor}` : ''}
                  </div>
                  {/* Zakres pokazujemy tylko przy pozycji rekomendowanej — to
                      ona decyduje o sekcji 03. Przy pozostałych byłby szumem. */}
                  {p.recommended && (
                    <div style={{ fontSize: 12, color: '#6b7a92', marginTop: 4 }}>
                      Zakres prac: <strong>{SCOPE_VARIANT_LABELS[p.scopeVariant]}</strong>{' '}
                      <span style={{ opacity: 0.75 }}>
                        (z biblioteki programów — zmiana w /admin/alt-programs)
                      </span>
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexShrink: 0 }}>
                  {/* Dokładnie jedna pozycja rekomendowana. */}
                  <label
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      color: p.recommended ? '#d91e18' : '#6b7a92',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <input
                      type="radio"
                      name="alt-recommended"
                      checked={p.recommended}
                      onChange={() =>
                        update(
                          'altPrograms',
                          form.altPrograms.map((x, i) => ({ ...x, recommended: i === idx })),
                        )
                      }
                    />
                    Rekomendowany
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      update('altPrograms', form.altPrograms.filter((_, i) => i !== idx))
                    }
                    style={btnSmallGhost}
                  >
                    Usuń
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>
      )}

      {/* SECTION 02b (reorg): Opis rekomendowanego programu (tylko dotacja) */}
      {form.offerKind === 'grant' && (
      <Section title="Opis rekomendowanego programu (na ofercie)">
        <p style={hint}>
          Pojawia się w sekcji „Rekomendujemy: <em>{form.altPrograms.find((p) => p.recommended)?.name || '<oznacz program jako rekomendowany>'}</em>”.
          Pozostaw puste, by użyć opisu z biblioteki (rekomendowanej pozycji). Bez opisu i bez pozycji z biblioteki blok się nie pojawi — nie wstawiamy klientowi treści domyślnych.
        </p>
        <RichTextEditor
          value={form.programDescription}
          onChange={(html) => update('programDescription', html)}
          placeholder="Wpisz dlaczego ten program jest najlepszy dla klienta — możesz użyć list, pogrubień, cytatów."
          minHeight={180}
        />
      </Section>
      )}

      {/* SECTION 04a (reorg): Finanse */}
      <Section
        title={
          form.offerKind === 'loan'
            ? 'Finansowanie (pożyczka)'
            : form.offerKind === 'exec'
              ? 'Projekt do obsługi'
              : 'Finanse projektu'
        }
      >
        <Grid2>
          <Field
            label={
              form.offerKind === 'loan'
                ? 'Kwota pożyczki (PLN) *'
                : form.offerKind === 'exec'
                  ? 'Kwota przyznanego dofinansowania (PLN) *'
                  : 'Wartość projektu (PLN) *'
            }
          >
            <input
              type="number"
              required
              min={1}
              max={1_000_000_000}
              step="any"
              value={form.projectValue}
              onChange={(e) => update('projectValue', Number(e.target.value))}
              style={withAI('projectValue', input)}
              placeholder={
                form.offerKind === 'grant' ? 'np. 3500000 lub 3500000.50' : 'np. 500000'
              }
            />
          </Field>
          {form.offerKind === 'grant' && (
          <Field label={`Intensywność: ${(form.fundingRate * 100).toFixed(0)}%`}>
            <input
              type="range"
              min={0.1}
              max={0.95}
              step={0.05}
              value={form.fundingRate}
              onChange={(e) => update('fundingRate', Number(e.target.value))}
              style={{ width: '100%' }}
            />
          </Field>
          )}
          {form.offerKind === 'grant' && (
          <Field label="Liczba projektów">
            <select
              value={form.projectCount}
              onChange={(e) => update('projectCount', Number(e.target.value))}
              style={input}
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </Field>
          )}
          {form.offerKind === 'grant' && (
          <Field label="Klient powracający">
            <label style={checkboxRow}>
              <input
                type="checkbox"
                checked={form.returningClient}
                onChange={(e) => update('returningClient', e.target.checked)}
              />
              <span>Tak — rabat 20% na base fee</span>
            </label>
          </Field>
          )}
        </Grid2>
      </Section>

      {/* SECTION 04b-loan: Wynagrodzenie za pożyczkę (live) */}
      {form.offerKind === 'loan' && (
        <Section title="Wynagrodzenie (pożyczka)">
          <p style={hint}>
            Opłata wstępna + wynagrodzenie wynikowe liczone od kwoty przyznanej pożyczki.
            Bez wariantów i bez części miesięcznej. Domyślnie 4 000 zł + 1,5%. Jeśli
            w danym produkcie wynagrodzenie liczy się inaczej (np. od kwoty umorzenia)
            albo jest płatne w transzach — opisz to w polu poniżej; puste pole zostawia
            w ofercie samą nazwę i kwotę, bez zdania o podstawie naliczenia.
          </p>
          <Grid2>
            <Field label="Opłata wstępna (PLN)">
              <input
                type="number"
                min={0}
                step="any"
                value={form.loanBaseFee}
                onChange={(e) => update('loanBaseFee', Number(e.target.value))}
                style={input}
              />
            </Field>
            <Field label="Wynagrodzenie wynikowe (%)">
              <input
                type="number"
                min={0}
                max={100}
                step="any"
                value={form.loanSfPct}
                onChange={(e) => update('loanSfPct', Number(e.target.value))}
                style={input}
              />
            </Field>
          </Grid2>
          <Field label="Opis wynagrodzenia wynikowego (puste = bez opisu)">
            <input
              type="text"
              maxLength={200}
              value={form.loanSfNote}
              onChange={(e) => update('loanSfNote', e.target.value)}
              placeholder="np. 2% kwoty umorzenia kapitału — płatne po decyzji o umorzeniu"
              style={input}
            />
          </Field>
          <table style={tablePricing}>
            <thead>
              <tr>
                <th style={thLeft}>Składnik</th>
                <th style={thRight}>Kwota netto</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={td}>Opłata wstępna</td>
                <td style={tdRight}>{fmtPLN(form.loanBaseFee || 0)}</td>
              </tr>
              <tr>
                <td style={td}>
                  Wynagrodzenie wynikowe ({(form.loanSfPct || 0).toFixed(2)}% z{' '}
                  {fmtPLN(form.projectValue || 0)})
                </td>
                <td style={tdRight}>
                  {fmtPLN(Math.round(((form.projectValue || 0) * (form.loanSfPct || 0)) / 100))}
                </td>
              </tr>
              <tr style={rowSelected}>
                <td style={td}>
                  <strong>Razem</strong>
                </td>
                <td style={tdRight}>
                  <strong>
                    {fmtPLN(
                      (form.loanBaseFee || 0) +
                        Math.round(((form.projectValue || 0) * (form.loanSfPct || 0)) / 100),
                    )}
                  </strong>
                </td>
              </tr>
            </tbody>
          </table>
        </Section>
      )}

      {/* Pożyczka: sekcje 03/05/07 per oferta. Domyślne teksty są ogólne dla
          pożyczek i dla części produktów nietrafne (np. FENG.01.02 z Mapą
          drogową / Audytem GOZ i Warunkową Dotacją). Pusta lista = tekst
          domyślny, więc istniejące oferty się nie zmieniają. */}
      {form.offerKind === 'loan' && (
        <Section title="Zakres, proces i FAQ (sekcje 03, 05, 07) — pożyczka">
          <p style={hint}>
            Wypełnij tylko to, co dla tego produktu ma brzmieć inaczej niż tekst domyślny. Puste
            pole lub lista = tekst domyślny. „Wczytaj tekst domyślny” daje punkt startu do
            poprawek. Te pola zapisują się też w szablonie.
          </p>

          <h3 style={subHead}>03 · Zakres usługi</h3>
          <Grid2>
            <Field label="Tytuł bloku (puste = „Przygotowanie dokumentacji”)">
              <input
                type="text"
                maxLength={200}
                value={form.loanScopeTitle}
                onChange={(e) => update('loanScopeTitle', e.target.value)}
                placeholder="np. Mapa drogowa / Audyt GOZ i wniosek"
                style={input}
              />
            </Field>
            <Field label="Zdanie pod tytułem (puste = domyślne)">
              <input
                type="text"
                maxLength={500}
                value={form.loanScopeIntro}
                onChange={(e) => update('loanScopeIntro', e.target.value)}
                placeholder={LOAN_SCOPE_INTRO}
                style={input}
              />
            </Field>
          </Grid2>
          <p style={hint}>Znacznik „w cenie oferty” przy bloku zostaje bez zmian.</p>
          <div style={{ marginTop: 10 }}>
            <PairListEditor
              items={form.loanScopeItems}
              onChange={(v) => update('loanScopeItems', v)}
              firstLabel="Tytuł pozycji"
              secondLabel="Opis pozycji"
              addLabel="Dodaj pozycję zakresu"
              defaults={LOAN_SCOPE_PREP}
              emptyHint={`Oferta pokazuje domyślny zakres pożyczkowy (${LOAN_SCOPE_PREP.length} pozycji).`}
            />
          </div>

          <h3 style={subHead}>05 · Schemat procesu</h3>
          <PairListEditor
            items={form.loanProcess}
            onChange={(v) => update('loanProcess', v)}
            firstLabel="Nazwa kroku"
            secondLabel="Opis kroku"
            addLabel="Dodaj krok"
            defaults={LOAN_PROCESS}
            emptyHint={`Oferta pokazuje domyślny proces pożyczkowy (${LOAN_PROCESS.length} kroków).`}
          />

          <h3 style={subHead}>07 · FAQ</h3>
          <PairListEditor
            items={form.loanFaq}
            onChange={(v) => update('loanFaq', v)}
            firstLabel="Pytanie"
            secondLabel="Odpowiedź"
            addLabel="Dodaj pytanie"
            // Ten sam wariant FAQ, który pokaże oferta po zapisie — zależy od
            // opisu wynagrodzenia wynikowego (patrz loanFaqItems).
            defaults={loanFaqItems(form.loanSfNote).map((f) => ({ t: f.q, d: f.a }))}
            emptyHint="Oferta pokazuje FAQ pożyczkowe z panelu (Ustawienia → FAQ, zakładka Pożyczka), a gdy tam pusto — wbudowane."
          />
        </Section>
      )}

      {/* SECTION 04b: Pricing (live preview) — tylko dotacja */}
      {form.offerKind === 'grant' && (
      <Section title="Pricing (live preview)">
        <div style={modeToggleRow}>
          <span style={{ fontSize: 13, color: '#6b7a92', fontWeight: 600 }}>Tryb cennika:</span>
          <label style={radioRow}>
            <input
              type="radio"
              name="pricingMode"
              checked={form.pricingMode === 'auto'}
              onChange={() => setPricingMode('auto')}
            />
            <span>Auto-calc (z konfiguracji segmentów)</span>
          </label>
          <label style={radioRow}>
            <input
              type="radio"
              name="pricingMode"
              checked={form.pricingMode === 'manual'}
              onChange={() => setPricingMode('manual')}
            />
            <span>Ręczne (negocjacje)</span>
          </label>
        </div>
        {form.pricingMode === 'manual' && (
          <p style={hint}>
            Tryb ręczny: wartości poniżej są wpisane przez Ciebie i będą zapisane w ofercie.
            Auto-calc nie nadpisze ich. Aby wrócić do auto, przełącz wyżej — override zostanie
            wyczyszczony przy zapisie.
          </p>
        )}
        {pricing ? (
          <div>
            <p style={pricingSummary}>
              Funding: <strong>{fmtPLN(pricing.funding)}</strong> · Segment{' '}
              <strong>{pricing.segment.label}</strong> · Rekomendowany wariant{' '}
              <strong>{pricing.recommendedVariantId}</strong>
            </p>
            <table style={tablePricing}>
              <thead>
                <tr>
                  <th style={thLeft}></th>
                  <th style={thCell}>Wariant</th>
                  <th style={thRight}>Opłata wstępna</th>
                  <th style={thRight}>SF %</th>
                  <th style={thRight}>Wynagrodzenie wynikowe</th>
                  <th style={thRight}>Razem</th>
                  <th style={thRight}>Mies. (exec)</th>
                  <th
                    style={thRight}
                    title={`Wartość oczekiwana z wartości w tym wierszu: opłata wstępna + wynagrodzenie wynikowe × P + stawka miesięczna × ${SIM_MONTHS_EXEC} mies. × P, przy P = ${SIM_PROBABILITY * 100}%`}
                  >
                    EV ⓘ
                  </th>
                </tr>
              </thead>
              <tbody>
                {pricing.variants.map((v) => {
                  const offered = form.offeredVariants.includes(v.id);
                  const selected = form.selectedVariant === v.id;
                  const ov = form.overrides[v.id];
                  // W manual mode wartości pokazujemy z override (z fallbackiem do
                  // simulator). W auto mode — tylko z simulatora.
                  const sfPctNum =
                    form.pricingMode === 'manual' && ov.sfPct !== ''
                      ? Number(ov.sfPct) / 100
                      : pricing.funding > 0
                        ? v.sfAmount / pricing.funding
                        : 0;
                  const baseNum =
                    form.pricingMode === 'manual' && ov.base !== '' ? Number(ov.base) : v.base;
                  const monthlyNum =
                    form.pricingMode === 'manual' && ov.monthly !== ''
                      ? Number(ov.monthly)
                      : v.monthly;
                  const sfAmount = Math.round(pricing.funding * sfPctNum);
                  const totalNum = baseNum + sfAmount;
                  return (
                    <tr
                      key={v.id}
                      style={selected ? rowSelected : offered ? undefined : rowMuted}
                    >
                      <td style={td}>
                        <input
                          type="checkbox"
                          checked={offered}
                          onChange={() => toggleOffered(v.id)}
                        />
                      </td>
                      <td style={td}>
                        <strong>{v.id}</strong> — {v.name}
                        {v.id === pricing.recommendedVariantId && (
                          <span style={recoTag}>★</span>
                        )}
                      </td>
                      <td style={tdRight}>
                        {form.pricingMode === 'manual' ? (
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={ov.base}
                            onChange={(e) => updateOverride(v.id, 'base', e.target.value)}
                            placeholder={String(v.base)}
                            style={cellInput}
                          />
                        ) : (
                          fmtPLN(v.base)
                        )}
                      </td>
                      <td style={tdRight}>
                        {form.pricingMode === 'manual' ? (
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step="any"
                            value={ov.sfPct}
                            onChange={(e) => updateOverride(v.id, 'sfPct', e.target.value)}
                            placeholder={(sfPctNum * 100).toFixed(2)}
                            style={cellInput}
                          />
                        ) : (
                          `${(sfPctNum * 100).toFixed(2)}%`
                        )}
                      </td>
                      <td style={tdRight}>{fmtPLN(sfAmount)}</td>
                      <td style={tdRight}>{fmtPLN(totalNum)}</td>
                      <td style={tdRight}>
                        {form.pricingMode === 'manual' ? (
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={ov.monthly}
                            onChange={(e) => updateOverride(v.id, 'monthly', e.target.value)}
                            placeholder={String(v.monthly)}
                            style={cellInput}
                          />
                        ) : (
                          fmtPLN(v.monthly)
                        )}
                      </td>
                      {/* EV z liczb TEGO wiersza. Wcześniej brało `v.expectedValue`
                          prosto z symulatora, więc w trybie ręcznym kolumna
                          przeczyła sąsiednim komórkom: pokazywała wartość
                          oczekiwaną z siatki segmentów obok ręcznych kwot. */}
                      <td style={{ ...tdRight, fontWeight: 600 }}>
                        {fmtPLN(
                          baseNum +
                            sfAmount * SIM_PROBABILITY +
                            monthlyNum * SIM_MONTHS_EXEC * SIM_PROBABILITY,
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {form.pricingMode === 'manual' && (
              <div style={{ marginTop: 16 }}>
                <h3 style={subH3}>Harmonogram płatności (per wariant)</h3>
                {form.offeredVariants.map((id) => (
                  <div key={id} style={paymentBlock}>
                    <div style={paymentBlockHead}>Wariant {id}</div>
                    <div style={paymentList}>
                      {form.overrides[id].payment.map((p, idx) => (
                        <div key={idx} style={paymentRow}>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step={1}
                            value={p.pct}
                            onChange={(e) => updatePayment(id, idx, 'pct', e.target.value)}
                            style={{ ...cellInput, width: 60 }}
                            aria-label="Procent"
                          />
                          <span style={{ fontSize: 13, color: '#6b7a92' }}>%</span>
                          <input
                            type="text"
                            maxLength={120}
                            value={p.when}
                            onChange={(e) => updatePayment(id, idx, 'when', e.target.value)}
                            placeholder="np. po podpisaniu umowy"
                            style={{ ...cellInput, flex: 1 }}
                            aria-label="Kiedy płatne"
                          />
                          <button
                            type="button"
                            onClick={() => removePayment(id, idx)}
                            style={btnSmallGhost}
                          >
                            ×
                          </button>
                        </div>
                      ))}
                      <button type="button" onClick={() => addPayment(id)} style={btnSmall}>
                        + dodaj ratę
                      </button>
                    </div>
                  </div>
                ))}
                <p style={hint}>
                  Suma % nie musi być 100 — zachowujesz dowolność (np. zaliczka + finalizacja).
                  Pole „kiedy płatne” pojawi się dosłownie w ofercie pod paskiem.
                </p>
              </div>
            )}

            <div style={{ marginTop: 12, display: 'flex', gap: 12, alignItems: 'center' }}>
              <span style={{ fontSize: 13, color: '#6b7a92' }}>Wariant rekomendowany dla klienta:</span>
              {form.offeredVariants.map((v) => (
                <label key={v} style={radioRow}>
                  <input
                    type="radio"
                    name="selectedVariant"
                    value={v}
                    checked={form.selectedVariant === v}
                    onChange={() => update('selectedVariant', v)}
                  />
                  <span>{v}</span>
                </label>
              ))}
            </div>
          </div>
        ) : (
          <p style={{ color: '#6b7a92', fontSize: 13 }}>Liczę pricing…</p>
        )}
      </Section>
      )}

      {/* SECTION 04c: Wynagrodzenie wykonawcze — tylko dotacja (pożyczka nie ma części miesięcznej) */}
      {form.offerKind === 'grant' && (
      <Section title="Wynagrodzenie wykonawcze (exec-fee)">
        <p style={hint}>
          Pojawia się pod tabelą wariantów na ofercie. Jeśli chcesz zachować
          domyślne brzmienie, zostaw pola puste — pojawi się tekst standardowy. Pole „kwota
          miesięczna” puste = używamy <code>monthly</code> z wybranego wariantu.
        </p>
        <Field label="Obsługa i rozliczanie projektu">
          <select
            value={form.execMode}
            onChange={(e) => update('execMode', e.target.value as ExecMode)}
            style={input}
          >
            <option value="later">Opcja do uzgodnienia później (bez kwoty)</option>
            <option value="separate">Osobno, z kwotą miesięczną (opcjonalne)</option>
            <option value="included">W cenie oferty</option>
          </select>
        </Field>
        <p style={hint}>
          <strong>Do uzgodnienia</strong>: kafelek pod wariantami pokazuje tekst{' '}
          {'„do uzgodnienia”'} zamiast kwoty. <strong>Osobno</strong>: kafelek z kwotą
          miesięczną, poza sumą wariantu. <strong>W cenie</strong>: nagłówek mówi o
          przygotowaniu <em>oraz</em> obsłudze i rozliczaniu, zakładka w sekcji 03 ma tag{' '}
          {'„w cenie oferty”'}, a minimalna kwota łączna bierze wartość {'„z rozliczaniem”'}{' '}
          z cennika. Stawka miesięczna nigdy nie wchodzi do sumy wariantu.
        </p>
        <Grid2>
          <Field label="Kicker (mała etykieta nad tytułem)">
            <input
              type="text"
              maxLength={200}
              value={form.execFee.kicker}
              onChange={(e) => updateExecFee('kicker', e.target.value)}
              placeholder="Obsługa i rozliczanie projektu (opcjonalnie)"
              style={input}
            />
          </Field>
          <Field label="Tytuł">
            <input
              type="text"
              maxLength={200}
              value={form.execFee.title}
              onChange={(e) => updateExecFee('title', e.target.value)}
              placeholder="Wynagrodzenie miesięczne"
              style={input}
            />
          </Field>
        </Grid2>
        <Field label="Opis">
          <textarea
            rows={2}
            maxLength={2000}
            value={form.execFee.desc}
            onChange={(e) => updateExecFee('desc', e.target.value)}
            placeholder="Po pozytywnej decyzji, jeśli zdecydują się Państwo kontynuować współpracę przy obsłudze projektu."
            style={textarea}
          />
        </Field>
        <Field label="Kwota miesięczna (PLN, opcjonalnie)">
          <input
            type="number"
            min={0}
            step="any"
            value={form.execFee.monthly}
            onChange={(e) => updateExecFee('monthly', e.target.value)}
            placeholder="np. 6000 — puste = z wariantu"
            style={input}
          />
        </Field>
      </Section>
      )}

      {/* SECTION 04d (reorg): kafelek „Założenia oferty” i uwagi do wyceny */}
      <Section title="Kafelek „Założenia oferty” i uwagi do wyceny (sekcja 04)">
        <Field label="Punktory w kafelku Założenia oferty (sekcja 04) — jeden punkt = jedna linia">
          <textarea
            value={form.calcBullets}
            onChange={(e) => update('calcBullets', e.target.value)}
            style={textarea}
            rows={4}
            maxLength={2000}
            placeholder={'Np.\nPełen zakres usług, harmonogram i warunki płatności precyzuje załączony dokument oferty.\nWszystkie kwoty netto; szczegóły rozliczeń ustalamy indywidualnie.'}
          />
        </Field>

        <Field label="Uwagi do wyceny (np. rabat) — wyróżniony box w sekcji wynagrodzenia">
          <textarea
            value={form.contentNotes}
            onChange={(e) => update('contentNotes', e.target.value)}
            style={textarea}
            rows={2}
            maxLength={1000}
            placeholder="Np. Oferta zawiera rabat 15% — cena standardowa opłaty wstępnej to 18 000 zł."
          />
        </Field>
      </Section>


      {/* SECTION 6: Załączniki */}
      <Section title="Załączniki w ofercie">
        <Grid2>
          <Field label="Osoba kontaktowa">
            <select
              value={form.contactPersonId}
              onChange={(e) => update('contactPersonId', e.target.value)}
              style={input}
            >
              <option value="">— bez osoby kontaktowej —</option>
              {contactPersons.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.role})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Case study">
            <select
              value={form.caseStudyId}
              onChange={(e) => update('caseStudyId', e.target.value)}
              style={input}
            >
              <option value="">— bez case study —</option>
              {caseStudies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.client} — {c.title}
                </option>
              ))}
            </select>
          </Field>
        </Grid2>
      </Section>

      {/* SECTION 7: Ownership (admin only) */}
      {canAssignConsultant && profiles.length > 0 && (
        <Section title="Właściciel oferty (admin)">
          <Field label="Przypisany konsultant">
            <select
              value={form.assignedConsultantId}
              onChange={(e) => update('assignedConsultantId', e.target.value)}
              style={input}
            >
              <option value="">— bez przypisania (zostaje przy autorze) —</option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name ?? p.email} ({p.role})
                </option>
              ))}
            </select>
          </Field>
          <p style={hint}>
            Reassign zmienia kto widzi i edytuje ofertę. Autor (created_by) nie zmienia się.
          </p>
        </Section>
      )}

      {/* Actions */}
      <div style={actions}>
        <button type="submit" disabled={busy || pending} style={btnPrimary}>
          {busy ? 'Zapisuję…' : mode === 'create' ? 'Stwórz ofertę' : 'Zapisz zmiany'}
        </button>
        {/* Feature #1: zapis rozpiski jako szablon (bez danych klienta). */}
        <button type="button" onClick={saveAsTemplate} disabled={busy} style={btnSecondaryAction}
          title="Zapisz obecne ustawienia (program, warianty, treści) jako szablon — bez danych klienta">
          Zapisz jako szablon
        </button>
        {error && <div style={errorBox}>{error}</div>}
        {success && <div style={successBox}>{success}</div>}
      </div>
    </form>
  );
}

// -----------------------------------------------------------------------------
// Sub-komponenty
// -----------------------------------------------------------------------------

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={sectionStyle}>
      <h2 style={h2}>{title}</h2>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'block' }}>
      <div style={labelText}>{label}</div>
      {children}
    </label>
  );
}

function Grid2({ children }: { children: React.ReactNode }) {
  return <div style={grid2}>{children}</div>;
}

// -----------------------------------------------------------------------------
// Styles
// -----------------------------------------------------------------------------

const formStyle: React.CSSProperties = { display: 'grid', gap: 20 };
const sectionStyle: React.CSSProperties = {
  background: '#fff',
  border: '1px solid #e4e9f2',
  borderRadius: 8,
  padding: 20,
};
const h2: React.CSSProperties = { fontSize: 16, marginTop: 0, marginBottom: 12, color: '#1B2A4A' };
const grid2: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
  gap: 12,
};
const labelText: React.CSSProperties = { fontSize: 12, color: '#6b7a92', marginBottom: 4 };
const input: React.CSSProperties = {
  width: '100%',
  padding: '8px 10px',
  fontSize: 14,
  border: '1px solid #e4e9f2',
  borderRadius: 4,
  background: '#fff',
  fontFamily: 'inherit',
  boxSizing: 'border-box',
};
const textarea: React.CSSProperties = {
  ...input,
  resize: 'vertical',
  lineHeight: 1.5,
  padding: 10,
};
const subHead: React.CSSProperties = {
  fontSize: 14,
  fontWeight: 700,
  color: '#1B2A4A',
  margin: '20px 0 8px',
};
const hint: React.CSSProperties = {
  fontSize: 12,
  color: '#6b7a92',
  margin: '8px 0 0',
  lineHeight: 1.4,
};
const checkboxRow: React.CSSProperties = {
  display: 'flex',
  gap: 8,
  alignItems: 'center',
  fontSize: 14,
  paddingTop: 6,
};
const radioRow: React.CSSProperties = {
  display: 'flex',
  gap: 4,
  alignItems: 'center',
  fontSize: 14,
};
const pricingSummary: React.CSSProperties = {
  fontSize: 13,
  color: '#6b7a92',
  margin: '0 0 12px',
};
const tablePricing: React.CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: 14,
};
const thLeft: React.CSSProperties = { width: 32 };
const thCell: React.CSSProperties = {
  textAlign: 'left',
  padding: '8px 0',
  fontSize: 11,
  color: '#6b7a92',
  textTransform: 'uppercase',
  borderBottom: '2px solid #e4e9f2',
};
const thRight: React.CSSProperties = { ...thCell, textAlign: 'right' };
const td: React.CSSProperties = { padding: '8px 0', borderBottom: '1px solid #eef1f7' };
const tdRight: React.CSSProperties = {
  ...td,
  textAlign: 'right',
  fontVariantNumeric: 'tabular-nums',
};
const rowSelected: React.CSSProperties = { background: '#dff3e8' };
const rowMuted: React.CSSProperties = { opacity: 0.5 };
const recoTag: React.CSSProperties = { marginLeft: 6, fontSize: 11, color: '#1f7a4c' };

const actions: React.CSSProperties = {
  display: 'flex',
  gap: 16,
  alignItems: 'center',
  flexWrap: 'wrap',
  marginTop: 8,
};
const btnPrimary: React.CSSProperties = {
  padding: '12px 24px',
  background: '#c92b3a',
  color: '#fff',
  border: 'none',
  borderRadius: 6,
  fontSize: 15,
  fontWeight: 600,
  cursor: 'pointer',
};
const btnSecondaryAction: React.CSSProperties = {
  padding: '12px 20px',
  background: 'transparent',
  color: '#3a4254',
  border: '1px solid #d4dae6',
  borderRadius: 6,
  fontSize: 14,
  fontWeight: 600,
  cursor: 'pointer',
};
// AI-DRAFT: style
const btnDraft: React.CSSProperties = {
  padding: '10px 18px',
  background: '#2b2f6b',
  color: '#fff',
  border: 'none',
  borderRadius: 6,
  fontSize: 14,
  fontWeight: 600,
  cursor: 'pointer',
};
const btnInlineAccent: React.CSSProperties = {
  background: 'none',
  border: 'none',
  padding: 0,
  color: '#c92b3a',
  fontWeight: 700,
  fontSize: 13,
  cursor: 'pointer',
  textDecoration: 'underline',
};
const draftPanel: React.CSSProperties = {
  position: 'relative',
  marginBottom: 20,
  padding: '14px 34px 14px 14px',
  background: '#eefaf1',
  border: '1px solid #bfe6cc',
  borderRadius: 10,
};
const draftPanelClose: React.CSSProperties = {
  position: 'absolute',
  top: 8,
  right: 10,
  background: 'none',
  border: 'none',
  fontSize: 20,
  lineHeight: 1,
  color: '#6b7a92',
  cursor: 'pointer',
};
const modalOverlay: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(20,24,40,0.45)',
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'center',
  padding: '6vh 16px',
  zIndex: 1000,
};
const modalBox: React.CSSProperties = {
  width: '100%',
  maxWidth: 640,
  background: '#fff',
  borderRadius: 12,
  padding: 22,
  boxShadow: '0 12px 40px rgba(0,0,0,0.25)',
  maxHeight: '88vh',
  overflowY: 'auto',
};
const errorBox: React.CSSProperties = {
  padding: 10,
  background: '#fae8ea',
  border: '1px solid #c92b3a',
  borderRadius: 6,
  color: '#c92b3a',
  fontSize: 13,
};
const successBox: React.CSSProperties = {
  padding: 10,
  background: '#dff3e8',
  border: '1px solid #1f7a4c',
  borderRadius: 6,
  color: '#1f7a4c',
  fontSize: 13,
};
const warnBox: React.CSSProperties = {
  padding: 12,
  background: '#fef3c7',
  border: '1px solid #d97706',
  borderRadius: 6,
  color: '#92400e',
  fontSize: 13,
};
const modeToggleRow: React.CSSProperties = {
  display: 'flex',
  gap: 16,
  alignItems: 'center',
  flexWrap: 'wrap',
  padding: '8px 12px',
  marginBottom: 12,
  background: '#f7f9fc',
  border: '1px solid #e4e9f2',
  borderRadius: 6,
};
const cellInput: React.CSSProperties = {
  width: 110,
  padding: '4px 6px',
  fontSize: 13,
  border: '1px solid #e4e9f2',
  borderRadius: 4,
  background: '#fff',
  fontFamily: 'inherit',
  fontVariantNumeric: 'tabular-nums',
  textAlign: 'right',
  boxSizing: 'border-box',
};
const subH3: React.CSSProperties = {
  fontSize: 13,
  fontWeight: 600,
  color: '#1B2A4A',
  margin: '0 0 8px',
  textTransform: 'uppercase',
  letterSpacing: 0.4,
};
const paymentBlock: React.CSSProperties = {
  marginBottom: 12,
  padding: 10,
  background: '#f7f9fc',
  border: '1px solid #e4e9f2',
  borderRadius: 6,
};
const paymentBlockHead: React.CSSProperties = {
  fontSize: 12,
  fontWeight: 600,
  color: '#6b7a92',
  marginBottom: 6,
};
const paymentList: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
};
const paymentRow: React.CSSProperties = {
  display: 'flex',
  gap: 8,
  alignItems: 'center',
};
const btnSmall: React.CSSProperties = {
  alignSelf: 'flex-start',
  padding: '4px 10px',
  fontSize: 12,
  background: '#fff',
  border: '1px solid #c92b3a',
  color: '#c92b3a',
  borderRadius: 4,
  cursor: 'pointer',
};
const btnSmallGhost: React.CSSProperties = {
  padding: '2px 8px',
  fontSize: 14,
  background: 'transparent',
  border: '1px solid #e4e9f2',
  color: '#6b7a92',
  borderRadius: 4,
  cursor: 'pointer',
};
const altCardStyle: React.CSSProperties = {
  padding: 12,
  marginBottom: 12,
  background: '#f7f9fc',
  border: '1px solid #e4e9f2',
  borderRadius: 6,
};
const altCardHead: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  fontSize: 12,
  fontWeight: 600,
  color: '#6b7a92',
  textTransform: 'uppercase',
  letterSpacing: 0.4,
  marginBottom: 8,
};
