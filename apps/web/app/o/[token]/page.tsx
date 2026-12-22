/**
 * Public offer view (BACKEND_SPEC.md v1.1.1, sekcja 7.4).
 *
 * Design: Claude Design "Oferta K2Biznes" (corporate variant).
 * 11 sekcji: hero, intro, program, zakres, cennik, proces, after, onas
 * (zawiera logos), case, faq, akcept. Topnav + footer.
 *
 * Server-side rendering. Małe interaktywne komponenty client-side:
 * FaqAccordion, ScopeAccordion, ProcessTimeline, AcceptForm.
 */
import type { Metadata } from 'next';
import { resolveExecMode } from '@/lib/offers/execMode';
import { notFound } from 'next/navigation';
import { cookies } from 'next/headers';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { fetchPublicOffer } from '@/lib/offers/public';
import { toPublicOfferDto } from '@/lib/offers/mapper';
import { createAdminClient } from '@/lib/supabase/admin';
import { ApiError } from '@/lib/api/error';
import RevealOnScroll from './RevealOnScroll';
import ViewTracker from './ViewTracker';
import EngagementTracker from './EngagementTracker';
import FaqAccordion from './FaqAccordion';
import ScopeAccordion from './ScopeAccordion';
import ProcessTimeline from './ProcessTimeline';
import AcceptForm from './AcceptForm';
import PricingVariants from './PricingVariants';
import LoanPricing from './LoanPricing';
import ExecPricing from './ExecPricing';
import { sanitizeRichText, sanitizeProse } from '@/lib/richtext';
import { resolveLoanPricing, usesDefaultSfBasis } from '@/lib/pricing/loan';
import { resolveExecPricing } from '@/lib/pricing/exec';
import { normalizeOfferKind } from '@/lib/offers/kind';
import { isTeamViewer } from '@/lib/auth/session';
import { verifyPdfBypass } from '@/lib/pdf-bypass';
import { resolveLoanSections } from '@/lib/offers/loanSections';
import { formatPct } from '@/lib/format/percent';
import { applyOfferTokens, resolveOfferTokens } from '@/lib/offers/tokens';
import { resolveScopeVariant } from '@/lib/offers/scopeVariant';
import type { ExecPricingResult, LoanPricingResult } from '@/lib/pricing';
import {
  SCOPE_PREP,
  SCOPE_BY_VARIANT,
  SCOPE_EXEC,
  PROCESS,
  FAQ_ITEMS,
  LOAN_SCOPE_PREP,
  LOAN_PROCESS,
  loanFaqItems,
  LOAN_PRICING_LEAD,
  LOAN_PRICING_LEAD_CUSTOM_BASIS,
  EXEC_PROCESS,
  EXEC_FAQ_ITEMS,
  LOAN_SCOPE_INTRO,
  EXEC_SCOPE_INTRO,
  PROCESS_LEAD,
  EXEC_PROCESS_LEAD,
} from './staticContent';

/** Najdłuższy warunek pożyczki pisany dużym szeryfem (np. „2% w skali roku”). */
const LOAN_TERM_SHORT_MAX = 24;

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Props = {
  params: { token: string };
  searchParams: { print?: string; __preview?: string; __pdfBypass?: string; __pdfTs?: string };
};

/**
 * H14 audit: OG/Twitter metadata dla unfurl na Slack/Teams/email preview.
 * Klient wkleja link żeby skonsultować z zarządem → preview pokazuje nazwę
 * klienta + program zamiast gołego URL. `robots: noindex` — oferty nie do
 * indeksowania (token unguessable, ale prewencyjnie). Fetch jest cheap (1 query)
 * i Next dedupuje go z renderem page przez React cache.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const base = { robots: { index: false, follow: false } };
  try {
    const ctx = await fetchPublicOffer(params.token);
    const title = `Oferta K2Biznes — ${ctx.offer.client_name}`;
    const description = `Oferta doradcza: ${ctx.offer.program_label}. ${ctx.offer.offer_number}.`;
    return {
      title,
      description,
      ...base,
      openGraph: {
        title,
        description,
        type: 'website',
        locale: 'pl_PL',
        siteName: 'K2Biznes',
      },
      twitter: { card: 'summary', title, description },
    };
  } catch {
    // Token nieprawidłowy/wygasły — generic metadata, page-level obsłuży 404/410.
    return { title: 'Oferta K2Biznes', ...base };
  }
}

const fmt = (n: number) =>
  new Intl.NumberFormat('pl-PL', {
    style: 'currency',
    currency: 'PLN',
    maximumFractionDigits: 0,
  }).format(Math.round(n));
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('pl-PL');

/**
 * Auth gate dla preview draftu (sesja konsultanta lub admin).
 */
async function isAuthorizedPreview(offerCreatedBy: string | null): Promise<boolean> {
  const cookieStore = cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get: (name: string) => cookieStore.get(name)?.value,
        set: (_n: string, _v: string, _o: CookieOptions) => {},
        remove: (_n: string, _o: CookieOptions) => {},
      },
    },
  );
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const role = (user.app_metadata as { role?: string } | undefined)?.role;
  return role === 'admin' || role === 'super_admin' || user.id === offerCreatedBy;
}

export default async function OfferPage({ params, searchParams }: Props) {
  const wantsPreview = searchParams.__preview === '1';
  let offer;
  let isActive: boolean;
  let isPreview = false;
  try {
    const ctx = await fetchPublicOffer(params.token, { allowDraft: wantsPreview });
    offer = ctx.offer;
    isActive = ctx.isActive;
    if (offer.status === 'draft') {
      // PDF wersji roboczej: Chromium nie ma sesji zespołu, więc wpuszczamy go po
      // podpisie HMAC wystawionym przez trasę PDF — ta sama trasa sprawdziła
      // wcześniej, że PDF draftu pobiera ktoś uprawniony.
      const ok =
        (searchParams.print === 'true' &&
          !!searchParams.__pdfBypass &&
          !!searchParams.__pdfTs &&
          (await verifyPdfBypass(params.token, searchParams.__pdfBypass, searchParams.__pdfTs).catch(
            () => false,
          ))) ||
        (await isAuthorizedPreview(offer.created_by));
      if (!ok) notFound();
      isPreview = true;
    }
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 410)) notFound();
    throw e;
  }

  // Link klienta otwarty przez kogoś z zespołu (np. „Podgląd klienta" z panelu).
  // Wcześniej takie otwarcie liczyło się jako aktywność klienta: zdarzenia
  // `viewed` / `scroll_depth` z `actor_type='client'`, a pierwsze otwarcie
  // przestawiało ofertę na „obejrzana". Dla zespołu nie montujemy trackerów,
  // a formularz akceptacji jest tylko podglądem. Druk (puppeteer PDF) nie ma
  // sesji, więc tam nie pytamy.
  const isTeamView = !isPreview && searchParams.print !== 'true' && (await isTeamViewer());

  const sb = createAdminClient();
  const [contactRes, caseRes, gdprRes, faqRes, statsRes, tokensRes] = await Promise.all([
    offer.contact_person_id
      ? sb.from('contact_persons').select('*').eq('id', offer.contact_person_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    offer.case_study_id
      ? sb.from('case_studies').select('*').eq('id', offer.case_study_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    sb.from('gdpr_clauses').select('version, text').eq('is_current', true).maybeSingle(),
    // `select('*')` zamiast listy kolumn: `kind` doszedł migracją
    // 20261016000001 i brak tej kolumny nie może wywalić renderu oferty
    // klientowi, jeśli kod pojedzie przed migracją.
    sb
      .from('faq_items')
      .select('*')
      .is('deleted_at', null)
      .eq('is_active', true)
      .order('display_order'),
    // Uwaga PDF #1: globalne staty firmowe (edytowalne w /admin/ustawienia).
    sb.from('app_settings').select('value').eq('key', 'company_stats').maybeSingle(),
    // Wartości podstawiane w treści (`{{de_minimis}}`) — jedno miejsce zamiast
    // kwoty przepisanej ręcznie do każdego szablonu.
    sb.from('app_settings').select('value').eq('key', 'offer_tokens').maybeSingle(),
  ]);

  // Staty firmowe z settings, fallback do obecnych wartości.
  const cs = (statsRes.data?.value ?? {}) as { funding?: string; projects?: string; since?: string };
  const companyStats = {
    funding: cs.funding || '475 mln zł',
    projects: cs.projects || '288',
    since: cs.since || 'od 2015',
  };

  const offerTokens = resolveOfferTokens(tokensRes.data?.value);

  const dto = toPublicOfferDto(offer, contactRes.data ?? null, caseRes.data ?? null);
  const faqRows = (faqRes.data ?? []) as Array<{
    id: string;
    question: string;
    answer: string;
    kind?: string | null;
  }>;
  const isPrint = searchParams.print === 'true';

  // Typ oferty: dotacja (segmenty + warianty), pożyczka (opłata wstępna + % od
  // kwoty) albo sam zakres 2 (stawka miesięczna za realizację i rozliczenie
  // projektu, który ma już decyzję o dofinansowaniu).
  const offerKind = normalizeOfferKind(dto.offerKind);
  const isLoan = offerKind === 'loan';
  const isExec = offerKind === 'exec';
  // Wspólne dla obu typów bez wariantów — używane tam, gdzie liczy się tylko
  // „czy jest z czego wybierać", a nie który to dokładnie model.
  const isGrant = offerKind === 'grant';

  // FAQ: panel trzyma osobny zestaw dla każdego typu oferty (kolumna `kind`).
  // Wiersz bez `kind` (stan sprzed migracji) liczy się jako dotacyjny — tylko
  // ten typ czytał tę tabelę wcześniej. Pusty zestaw → wracamy do treści
  // zaszytej w kodzie, żeby oferta nigdy nie wyszła bez FAQ.
  const faqForKind = faqRows.filter((f) => normalizeOfferKind(f.kind) === offerKind);
  // Zrodlem prawdy o typie oferty jest `offer_kind`, nie ksztalt snapshotu.
  // Snapshot pozyczkowy moze byc niekompletny (starsza oferta, przelaczenie typu,
  // reczna edycja w Studio), wiec brakujace liczby odtwarzamy z wartosci oferty
  // i stawek domyslnych. Wczesniej poleganie na samym `kind` konczylo sie albo
  // crashem na `variants.filter`, albo oferta bez cennika.
  const loanPricing: LoanPricingResult | null = isLoan
    ? resolveLoanPricing(dto.pricingSnapshot, dto.projectValue)
    : null;
  // Ta sama zasada co przy pożyczce: snapshot bywa niekompletny, a oferta bez
  // cennika jest gorsza niż cennik odtworzony z wartości domyślnych.
  const execPricing: ExecPricingResult | null = isExec
    ? resolveExecPricing(dto.pricingSnapshot, dto.projectValue)
    : null;

  // Snapshot dotacyjny ma `variants`, pożyczkowy nie. Czytamy defensywnie: przy
  // niespójności offer_kind vs kształt snapshotu (np. oferta przełączona między
  // typami) render nie może się wywalić na undefined.variants — pokazujemy tyle,
  // ile da się odczytać, zamiast całej strony błędu u klienta.
  const snapshotVariants = Array.isArray(
    (dto.pricingSnapshot as { variants?: unknown }).variants,
  )
    ? dto.pricingSnapshot.variants
    : [];

  // Variants — z pricing_snapshot, filtrowane przez offered_variants. Wybrany na końcu.
  // Pożyczka nie ma wariantów: budujemy jeden pseudo-wariant, żeby sekcja akceptacji
  // (AcceptForm + endpoint, które są wariantowe) działała bez zmian kontraktu.
  const variants = execPricing
    ? [
        {
          id: 'I' as const,
          name: 'Wynagrodzenie',
          tag: '',
          sfPct: 0,
          sfAmount: 0,
          base: 0,
          monthly: execPricing.monthlyFee,
          total: execPricing.total,
          payment: [],
        },
      ]
    : loanPricing
      ? [
        {
          id: 'I' as const,
          name: 'Wynagrodzenie',
          tag: '',
          sfPct: loanPricing.sfPct,
          sfAmount: loanPricing.sfAmount,
          base: loanPricing.baseFee,
          monthly: 0,
          total: loanPricing.total,
          payment: [],
        },
      ]
      : snapshotVariants.filter((v) => dto.offeredVariants.includes(v.id));
  const selectedVariant =
    variants.find((v) => v.id === dto.selectedVariant) ?? variants[0] ?? null;
  const funding = loanPricing
    ? loanPricing.loanAmount
    : (dto.pricingSnapshot.funding ?? dto.projectValue * dto.fundingRate);

  // Treść z offer.content (intro/footer textareas z OfferForm) lub default.
  // Podstawienia robimy RAZ, na całym `content`, zanim cokolwiek go czyta —
  // inaczej każde nowe pole trzeba by pamiętać dopisać do listy.
  const content = applyOfferTokens(dto.content ?? {}, offerTokens) as {
    intro?: string;
    footer?: string;
    programDescription?: string;
    altPrograms?: Array<{
      name: string;
      program: string;
      nabor: string;
      desc: string;
      url: string;
      recommended?: boolean;
      // Snapshot wariantu zakresu z biblioteki. Brak pola = oferta sprzed
      // migracji 20261020000001; patrz `resolveScopeVariant`.
      scopeVariant?: string;
    }>;
    // Etap 2 (edytowalność per-oferta): needs/programReason/notes — fallback do staticContent.
    needs?: Array<{ k: string; v: string }>;
    programReason?: string;
    notes?: string;
    // Uwaga pilotaż 2026-07 (#5C): punktory w kafelku „Założenia oferty".
    calcBullets?: string[];
    /**
     * Oferta łączona: przygotowanie wniosku ORAZ obsługa i rozliczanie, z
     * rozliczaniem w cenie, nie jako opcja. Znacznik jest jawny, bo wyliczyć
     * się tego nie da — każdy segment cennika ma `monthly_fee = 3000`, więc
     * „niezerowa stawka miesięczna" jest prawdą dla KAŻDEJ oferty dotacyjnej
     * i przemianowałaby wszystkie.
     */
    execIncluded?: boolean;
    // Uwaga pilotaż 2026-07 (#3): zdiagnozowane potrzeby i podstawa rekomendacji
    // (tekst na 2 kolumny, sekcja 02, pod „Rekomendujemy", nad alternatywami).
    recommendationBasis?: string;
    // Pożyczka (offer_kind='loan'): stawki + parametry produktu ustawiane per oferta.
    loan?: {
      baseFee?: number;
      sfPct?: number;
      // Opis wynagrodzenia wynikowego w cenniku. Brak pola → zdanie domyślne,
      // `''` → wiersz opisu znika. Patrz LoanPricing.
      sfNote?: string;
      product?: {
        name?: string;
        interestRate?: string;
        termMonths?: string;
        graceMonths?: string;
        commission?: string;
        ownContribution?: string;
      };
    };
  };
  // Parametry produktu pożyczkowego — pokazujemy tylko te uzupełnione.
  // `content` to jsonb bez gwarancji typów po stronie bazy (dane mogą wejść też
  // przez Studio albo szablon, gdzie Zod nie chroni), więc normalizujemy każde
  // pole do stringa. Inaczej liczba w polu produktu wysadza render na `.trim()`.
  const rawLoanProduct = (content.loan?.product ?? {}) as Record<string, unknown>;
  const pstr = (v: unknown): string =>
    typeof v === 'string' ? v : v == null ? '' : String(v);
  // `sfNote` celowo NIE przez `pstr` — rozróżniamy brak pola (zdanie domyślne)
  // od pustego stringa (brak opisu), a `pstr` sklejałby oba do `''`.
  const rawSfNote: unknown = content.loan?.sfNote;
  const loanSfNote = typeof rawSfNote === 'string' ? rawSfNote : undefined;
  // Sekcje 03/05/07 nadpisane per oferta — tylko pożyczka. `null` w każdym
  // polu = tekst domyślny, więc oferty bez nadpisań wyglądają jak dotąd.
  const loanSections = isLoan ? resolveLoanSections(content) : null;
  const loanProduct = {
    interestRate: pstr(rawLoanProduct.interestRate),
    termMonths: pstr(rawLoanProduct.termMonths),
    graceMonths: pstr(rawLoanProduct.graceMonths),
    commission: pstr(rawLoanProduct.commission),
    ownContribution: pstr(rawLoanProduct.ownContribution),
  };
  const loanTerms: Array<{ label: string; value: string }> = isLoan
    ? [
        { label: 'Kwota pożyczki', value: fmt(dto.projectValue) },
        { label: 'Oprocentowanie', value: loanProduct.interestRate },
        { label: 'Okres spłaty', value: loanProduct.termMonths },
        { label: 'Karencja', value: loanProduct.graceMonths },
        { label: 'Prowizja', value: loanProduct.commission },
        { label: 'Wkład własny', value: loanProduct.ownContribution },
      ].filter((t) => t.value.trim() !== '')
    : [];
  // Warunek pożyczki „krótki” (kwota, „2%”, „10 mies.”) idzie dużym szeryfem jak
  // liczby w ofercie dotacyjnej. Dłuższy opis tym krojem rozlewał się w wąskie,
  // wysokie kolumny (oferta K2/2026/12/002), więc dostaje mniejszy krój tekstowy,
  // a w kafelkach sekcji 04 w ogóle się nie powtarza — pełny opis jest w 02.
  const isShortTerm = (v: string) => v.trim().length <= LOAN_TERM_SHORT_MAX;
  // Punktory kafelka (sekcja 04) — renderowane tylko gdy niepuste.
  const calcBullets = Array.isArray(content.calcBullets)
    ? content.calcBullets.filter((b) => typeof b === 'string' && b.trim() !== '')
    : [];
  const programDescriptionHtml = sanitizeRichText(content.programDescription);
  // Sekcja 01: akapity + wyroznienia. Wczesniej jeden <p> z pre-wrap wpadal w
  // `columns: 2`, wiec dluzszy opis lamal sie w polowie zdania na dwie kolumny
  // i czytal sie jak sciana prozy (uwagi z pilotazu 2026-08).
  const recommendationBasisHtml = sanitizeProse(content.recommendationBasis);
  // INCYDENT 2026-09-03 (ta sama klasa co PROGRAM_BULLETS): gdy konsultant nie
  // dodal zadnej pozycji z biblioteki, ten fallback pokazywal klientowi cztery
  // zaszyte w kodzie programy razem z terminami naborow ("IV kw. 2026").
  // Klient czytal to jako rekomendacje dla siebie, choc nikt mu ich nie dal,
  // a daty starzaly sie w repo. Pusta biblioteka = brak blokow alternatyw.
  const altPrograms = Array.isArray(content.altPrograms) ? content.altPrograms : [];
  // Uwaga pilotaż 2026-07 (#2): jeden z altPrograms może być oznaczony jako
  // rekomendowany — jego nazwa/termin/opis zasilają blok „Rekomendujemy".
  // Backward-compat: gdy żaden nieoznaczony (stare oferty / domyślne) —
  // recommendedAlt=null, program_label z oferty, wszystkie alt jako alternatywy.
  const recommendedAlt = altPrograms.find((p) => (p as { recommended?: boolean }).recommended) ?? null;
  const alternativeAlts = altPrograms.filter((p) => !(p as { recommended?: boolean }).recommended);
  // Zakres prac (sekcja 03) bierze się z wariantu zadeklarowanego przy
  // rekomendowanym programie, a nie z dopasowania jego nazwy do wzorca. Oferty
  // sprzed tej zmiany nie mają pola w snapshocie — dla nich `resolveScopeVariant`
  // wraca do reguły po nazwie, żeby żywej ofercie nie podmienić zakresu pod
  // działającym linkiem.
  //
  // Tylko dotacja: pożyczka nie ma biblioteki programów, a oferta na sam zakres 2
  // dostaje nazwę naboru wpisaną ręcznie (bez rekomendowanej pozycji), więc jedna
  // i druga trafiłaby tu przypadkiem, gdyby szablon niósł stare alt-programy.
  const scopeVariant = isGrant ? resolveScopeVariant(recommendedAlt) : 'standard';
  const scope = SCOPE_BY_VARIANT[scopeVariant];
  // Tryb obsługi i rozliczania — patrz `lib/offers/execMode.ts`.
  const execMode = isGrant ? resolveExecMode(content) : 'separate';
  const execIncluded = execMode === 'included';
  // N1/N2 (2026-07-15): sekcja 01 to teraz „podstawa rekomendacji" (bez punktów),
  // sekcja 02 bez „Dlaczego ten nabór" — `needs`/`hasNeeds`/`programReason` usunięte.

  // Zdarzenia aktywności zapisujemy tylko dla klienta oglądającego aktywną
  // ofertę — nie dla druku, podglądu draftu ani zespołu (patrz `isTeamView`).
  const tracking = !isPrint && !isPreview && !isTeamView && isActive;

  // Status / preview banners
  // W PDF wersji roboczej zamiast przyklejonego paska (w druku powtarzałby się na
  // każdej stronie, przykrywając treść) jedna wyraźna adnotacja na początku.
  const previewBanner = isPreview && isPrint ? (
    <div
      style={{
        margin: '0 0 12px',
        padding: '8px 12px',
        border: '1px dashed #c92b3a',
        borderRadius: 6,
        color: '#c92b3a',
        fontSize: '10pt',
        fontWeight: 600,
        textAlign: 'center',
      }}
    >
      WERSJA ROBOCZA — oferta nie została jeszcze wysłana klientowi.
    </div>
  ) : isPreview ? (
    <div className="fixed-banner banner-preview">
      Podgląd wersji roboczej — klient nie widzi tej oferty dopóki nie zostanie wysłana.
    </div>
  ) : null;
  const teamBanner = isTeamView ? (
    <div className="fixed-banner banner-preview">
      Oglądasz jako zespół K2 — to otwarcie nie trafia do aktywności klienta i nie zmienia
      statusu oferty.
    </div>
  ) : null;
  const statusBanner =
    !isActive &&
    (dto.status === 'accepted' || dto.status === 'rejected' || dto.status === 'expired') ? (
      <div className={`fixed-banner banner-${dto.status}`}>
        {dto.status === 'accepted' && 'Oferta zaakceptowana — dziękujemy.'}
        {dto.status === 'rejected' && 'Oferta odrzucona.'}
        {dto.status === 'expired' && 'Oferta wygasła.'}
      </div>
    ) : null;

  return (
    <>
      {tracking && <ViewTracker token={params.token} />}
      {/* Audyt 2026-07 pkt 6: scroll_depth per sekcja → dashboard aktywności. */}
      {tracking && <EngagementTracker token={params.token} />}
      {!isPrint && <RevealOnScroll />}
      {previewBanner}
      {!isPrint && teamBanner}
      {statusBanner}

      {/* ==================== TOP NAV ==================== */}
      {!isPrint && (
        <nav className="topnav">
          <div className="topnav-inner">
            <a href="#hero" className="brand">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/branding-v2/k2-logo.png" alt="K2 Biznes" />
            </a>
            <ul>
              <li><a href="#intro">Wprowadzenie</a></li>
              <li><a href="#program">Program</a></li>
              <li><a href="#zakres">Zakres</a></li>
              <li><a href="#cennik">Wycena</a></li>
              <li><a href="#proces">Proces</a></li>
              <li><a href="#onas">O nas</a></li>
              {dto.caseStudy && <li><a href="#case">Referencje</a></li>}
              <li><a href="#faq">FAQ</a></li>
            </ul>
            {isActive && (
              <a href="#akcept" className="cta-mini">
                Akceptuję ofertę →
              </a>
            )}
          </div>
        </nav>
      )}

      <main className="app">
        {/* ==================== 01. HERO ==================== */}
        <section id="hero" className="hero">
          <div className="hero-bg">
            <div className="hero-rings float-1" aria-hidden>
              {/* H13 audit: ring-gap.png 184KB → webp 28KB (dekoracja opacity .18). */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/branding-v2/ring-gap.webp" alt="" width={1200} height={1168} fetchPriority="low" />
            </div>
          </div>
          <div className="hero-content">
            {/* Logo firmy na stronie tytułowej PDF (uwaga 7 — w UI topnav ma logo,
                ale topnav jest ukryty w print). Tylko w trybie print. */}
            {isPrint && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src="/branding-v2/k2-logo.png" alt="K2 Biznes" className="hero-print-logo" />
            )}
            <div className="hero-eyebrow">
              <span className="dot" /> {dto.offerNumber} ·{' '}
              {fmtDate(offer.sent_at ?? offer.created_at)}
            </div>
            <h1 className="hero-title">
              Wsparcie doradcze<br />
              {isExec ? (
                <>
                  w zakresie realizacji<br />
                  <em>i rozliczania projektu</em>
                </>
              ) : execIncluded ? (
                <>
                  w zakresie przygotowania projektu<br />
                  <em>oraz jego obsługi i rozliczania</em>
                </>
              ) : (
                <>
                  w zakresie przygotowania<br />
                  <em>dokumentacji projektu</em>
                </>
              )}
            </h1>
            <div className="hero-for">
              Oferta przygotowana dla
              <span className="hero-client">{dto.clientName}</span>
            </div>
            <div className="hero-program">
              <span>{isLoan ? 'Produkt:' : 'Program:'}</span>
              <strong>{dto.programLabel}</strong>
            </div>
            {/* Termin związania ofertą (audyt 2026-07: wymóg formalny + pilność).
                expires_at jest opcjonalne — bez daty nie renderujemy. */}
            {offer.expires_at && (
              <div className="hero-validity">
                Oferta ważna do <strong>{fmtDate(offer.expires_at)}</strong>
              </div>
            )}
            {!isPrint && (
              <a href="#intro" className="hero-scroll">
                <span>Przewiń ofertę</span>
                <svg width="14" height="22" viewBox="0 0 14 22" fill="none">
                  <rect x="1" y="1" width="12" height="20" rx="6" stroke="currentColor" strokeWidth="1.5" />
                  <circle cx="7" cy="7" r="1.5" fill="currentColor">
                    <animate attributeName="cy" values="6;14;6" dur="1.8s" repeatCount="indefinite" />
                  </circle>
                </svg>
              </a>
            )}
          </div>
        </section>

        {/* ==================== 02. INTRO ==================== */}
        <section id="intro" className="section intro reveal">
          <div className="section-head">
            <div className="section-kicker">01 · Wprowadzenie</div>
            <h2>
              Wsparcie doradcze szyte na miarę <em>{dto.clientName}</em>
            </h2>
          </div>
          {/* N1 (2026-07-15): sekcja 01 = „Zdiagnozowane potrzeby i podstawa
              rekomendacji" na 2 kolumny. Powitanie (intro) i 4 punkty usunięte. */}
          {recommendationBasisHtml && (
            <div
              className="reco-basis"
              dangerouslySetInnerHTML={{ __html: recommendationBasisHtml }}
            />
          )}
        </section>

        {/* ==================== 03. PROGRAM ==================== */}
        <section id="program" className="section program reveal">
          <div className="section-head">
            <div className="section-kicker">02 · Proponowane rozwiązanie</div>
            <h2>Rekomendujemy</h2>
            <h2 style={{ marginTop: 16 }}>
              <em>{dto.programLabel}</em>
            </h2>
          </div>
          {/* Pożyczka: karta produktu z warunkami finansowania (parametry per-oferta)
              zamiast biblioteki programów i alternatyw. */}
          {isLoan && (
            <div className="reco-card">
              <article className="alt-card alt-card--reco">
                <span className="reco-badge">Rekomendowany</span>
                <div className="alt-program">Finansowanie zwrotne</div>
                <h4>{dto.programLabel}</h4>
                {loanTerms.length > 0 && (
                  <dl className="loan-terms">
                    {loanTerms.map((t) => (
                      <div key={t.label}>
                        <dt>{t.label}</dt>
                        <dd className={isShortTerm(t.value) ? undefined : 'is-long'}>{t.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </article>
            </div>
          )}
          {/* N2 (2026-07-15): kafelek rekomendowanego programu — ten sam layout co
              alt-card (pierwszy pod nagłówkiem). Dla starych ofert (brak recommendedAlt)
              kafelek się nie pokazuje — nagłówek „Rekomendujemy {label}" wystarcza. */}
          {!isLoan && recommendedAlt && (
            <div className="reco-card">
              <article className="alt-card alt-card--reco">
                <span className="reco-badge">Rekomendowany</span>
                {recommendedAlt.program && <div className="alt-program">{recommendedAlt.program}</div>}
                <h4>{recommendedAlt.name}</h4>
                {recommendedAlt.nabor && (
                  <p className="alt-nabor">
                    Nabór: <strong>{recommendedAlt.nabor}</strong>
                  </p>
                )}
                {recommendedAlt.desc && <p className="alt-desc">{recommendedAlt.desc}</p>}
                {recommendedAlt.url && (
                  <a href={recommendedAlt.url} target="_blank" rel="noopener noreferrer" className="alt-link">
                    Dowiedz się więcej →
                  </a>
                )}
              </article>
            </div>
          )}
          {/* N2: opis rekomendowanego programu POD kafelkiem (nasza diagnoza + program).
              Puste = brak bloku.

              INCYDENT 2026-09-03: gdy opis programu byl pusty, ten blok
              renderowal PROGRAM_BULLETS - cztery zaszyte w kodzie zdania
              ("intensywnosc pomocy", "refundacja do 80% kosztow
              kwalifikowanych", "sciezka zaakceptowana przez BGK"). Klient
              widzial je jako nasze twierdzenia o SWOIM finansowaniu, mimo ze
              nikt ich nie napisal i dla wiekszosci ofert byly nieprawdziwe -
              w ofercie pozyczkowej (Fundacja Rozwoju Slaska, 2% w skali roku,
              finansowanie do 100% wartosci brutto) kazde z osobna.
              Aplikacja nie wymysla tresci za konsultanta: brak opisu =
              brak bloku. */}
          {programDescriptionHtml && (
            <div className="program-hero">
              <div
                className="program-description"
                dangerouslySetInnerHTML={{ __html: programDescriptionHtml }}
              />
            </div>
          )}
          {/* Uwaga pilotaż 2026-07 (#2): tylko pozycje alternatywne (bez rekomendowanej);
              ukryte gdy brak alternatyw. */}
          {!isLoan && alternativeAlts.length > 0 && (
            <>
              <div className="alt-header">
                <h3>Inne możliwości wsparcia</h3>
                <p>Alternatywne programy, które możemy rozważyć równolegle lub jako backup.</p>
              </div>
              <div className="alt-grid">
                {alternativeAlts.map((p, i) => (
                  <article key={i} className="alt-card">
                    <div className="alt-program">{p.program}</div>
                    <h4>{p.name}</h4>
                    <p className="alt-nabor">
                      Nabór: <strong>{p.nabor}</strong>
                    </p>
                    <p className="alt-desc">{p.desc}</p>
                    {p.url && (
                      <a href={p.url} target="_blank" rel="noopener noreferrer" className="alt-link">
                        Dowiedz się więcej →
                      </a>
                    )}
                  </article>
                ))}
              </div>
            </>
          )}
        </section>

        {/* ==================== 04. ZAKRES ==================== */}
        <section id="zakres" className="section zakres reveal">
          <div className="section-head">
            <div className="section-kicker">03 · Zakres usługi doradczej</div>
            <h2>
              Co dokładnie robimy <em>dla Państwa projektu</em>
            </h2>
          </div>
          {/* Pożyczka: zakres do decyzji pożyczkowej; brak etapu rozliczania
              (nie ma części miesięcznej w modelu wynagrodzenia). */}
          <ScopeAccordion
            prep={
              isExec
                ? SCOPE_EXEC
                : isLoan
                  ? (loanSections?.scope.items ?? LOAN_SCOPE_PREP)
                  : scope.prep
            }
            exec={isGrant ? scope.exec : []}
            execTag={execIncluded ? 'w cenie oferty' : 'opcjonalne'}
            print={isPrint}
            {...(isExec
              ? {
                  prepLabel: 'Obsługa i rozliczanie projektu',
                  prepTag: 'w cenie oferty',
                  prepIntro: EXEC_SCOPE_INTRO,
                }
              : {})}
            {...(loanSections?.scope.title ? { prepLabel: loanSections.scope.title } : {})}
            {...(isLoan ? { prepIntro: loanSections?.scope.intro ?? LOAN_SCOPE_INTRO } : {})}
          />
        </section>

        {/* ==================== 05. CENNIK ==================== */}
        <section id="cennik" className="section cennik reveal">
          <div className="section-head">
            <div className="section-kicker">04 · Model wynagrodzenia</div>
            <h2>
              {isExec ? (
                <>
                  Przejrzysty model: <em>stawka miesięczna</em>
                </>
              ) : (
                <>
                  Partnerski model: <em>success fee</em>
                </>
              )}
            </h2>
            <p className="section-lead">
              {isExec
                ? 'Projekt ma już decyzję o dofinansowaniu, więc nie ma tu wynagrodzenia wynikowego ani opłaty wstępnej — jest stała stawka miesięczna za prowadzenie i rozliczanie projektu.'
                : isLoan
                  ? usesDefaultSfBasis(loanSfNote)
                    ? LOAN_PRICING_LEAD
                    : LOAN_PRICING_LEAD_CUSTOM_BASIS
                  : 'Współpracę proponujemy w modelu opartym na opłacie wstępnej oraz wynagrodzeniu wynikowym. Nasz sukces zależy od sukcesu Państwa projektu.'}
            </p>
          </div>

          <div className="calc">
            {/* Uwaga pilotaż 2026-07 (#5A): zdublowany chip „Wartość dofinansowania"
                usunięty — kwota jest w 3. karcie (na czerwono, #5B). */}
            <div className="calc-head">
              <div>
                <div className="calc-kicker">Założenia oferty</div>
                <h3>Wartości przyjęte w tej ofercie</h3>
              </div>
            </div>
            {isExec && execPricing ? (
              <div className="calc-readonly">
                <div className="cr-item">
                  <div className="cr-label">Kwota przyznanego dofinansowania</div>
                  <div className="cr-val cr-val-accent">{fmt(execPricing.grantAmount)}</div>
                </div>
                <div className="cr-item">
                  <div className="cr-label">Okres obsługi</div>
                  <div className="cr-val">{execPricing.months} mies.</div>
                </div>
                <div className="cr-item">
                  <div className="cr-label">Stawka miesięczna</div>
                  <div className="cr-val">{fmt(execPricing.monthlyFee)}</div>
                </div>
              </div>
            ) : isLoan ? (
              <div className="calc-readonly">
                <div className="cr-item">
                  <div className="cr-label">Wnioskowana kwota pożyczki</div>
                  <div className="cr-val cr-val-accent">{fmt(dto.projectValue)}</div>
                </div>
                {loanProduct.interestRate.trim() !== '' && isShortTerm(loanProduct.interestRate) && (
                  <div className="cr-item">
                    <div className="cr-label">Oprocentowanie</div>
                    <div className="cr-val">{loanProduct.interestRate}</div>
                  </div>
                )}
                {loanProduct.termMonths.trim() !== '' && isShortTerm(loanProduct.termMonths) && (
                  <div className="cr-item">
                    <div className="cr-label">Okres spłaty</div>
                    <div className="cr-val">{loanProduct.termMonths}</div>
                  </div>
                )}
              </div>
            ) : (
              <div className="calc-readonly">
                <div className="cr-item">
                  <div className="cr-label">Wartość projektu (netto)</div>
                  <div className="cr-val">{fmt(dto.projectValue)}</div>
                </div>
                <div className="cr-item">
                  <div className="cr-label">Intensywność dofinansowania</div>
                  <div className="cr-val">{formatPct(dto.fundingRate)}%</div>
                </div>
                <div className="cr-item">
                  <div className="cr-label">Szacowana wartość dofinansowania</div>
                  <div className="cr-val cr-val-accent">{fmt(funding)}</div>
                </div>
              </div>
            )}
            {/* Uwaga pilotaż 2026-07 (#5C): edytowalne punktory w kafelku
                (zastępują usunięte „Podsumowanie"). */}
            {calcBullets.length > 0 && (
              <ul className="calc-bullets">
                {calcBullets.map((b, i) => (
                  <li key={i}>
                    <span className="marker">›</span>
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {execPricing ? (
            <ExecPricing pricing={execPricing} />
          ) : loanPricing ? (
            <LoanPricing pricing={loanPricing} sfNote={loanSfNote} />
          ) : (
            <PricingVariants
              variants={variants}
              initialSelected={dto.selectedVariant ?? ''}
              execFee={
                !scope.hasExecFee
                  ? null
                  : {
                      // Przy ofercie łączonej domyślny kicker („…(opcjonalnie)")
                      // przeczyłby zakresowi i cennikowi obok.
                      kicker: execIncluded
                        ? dto.execFee.kicker.replace(/\s*\(opcjonalnie\)\s*$/i, '')
                        : dto.execFee.kicker,
                      title: dto.execFee.title,
                      desc: dto.execFee.desc,
                      monthly: dto.execFee.monthly ?? null,
                      pending: execMode === 'later',
                    }
              }
              trackToken={tracking ? params.token : undefined}
            />
          )}

          {/* Uwaga 6b: pole „uwagi" (np. rabat) — wyróżniony box. */}
          {content.notes && (
            <div className="cennik-notes">
              <p style={{ whiteSpace: 'pre-wrap' }}>{content.notes}</p>
            </div>
          )}
          {/* Uwaga pilotaż 2026-07 (#5E): pole „Podsumowanie (footer)" usunięte —
              zastąpione punktorami w kafelku „Założenia oferty" (#5C). */}
        </section>

        {/* ==================== 06. PROCES ==================== */}
        <section id="proces" className="section proces reveal">
          <div className="section-head">
            <div className="section-kicker">05 · Schemat procesu</div>
            <h2>
              {isExec ? (
                <>
                  Od spotkania <em>do startu obsługi</em>
                </>
              ) : (
                <>
                  Od spotkania <em>do umowy</em>
                </>
              )}
            </h2>
            <p className="section-lead">{isExec ? EXEC_PROCESS_LEAD : PROCESS_LEAD}</p>
          </div>
          <ProcessTimeline
            steps={
              isExec ? EXEC_PROCESS : isLoan ? (loanSections?.process ?? LOAN_PROCESS) : PROCESS
            }
            print={isPrint}
          />
        </section>

        {/* ==================== 07. ONAS ==================== */}
        {/* Sekcja 06 (after — oś czasu po podpisaniu) usunięta na życzenie biznesu. */}
        <section id="onas" className="section onas reveal">
          <div className="section-head">
            <div className="section-kicker">06 · Dlaczego K2Biznes</div>
            <h2>
              Dwie energie, <em>jedna misja</em>
            </h2>
          </div>
          <div className="onas-quote">
            <p>Pomagając tworzyć i rozwijając Twój biznes, doskonalimy siebie.</p>
          </div>
          <div className="energies">
            <div className="energy e-navy">
              <div className="e-label">Niebieska</div>
              <div className="e-desc">Zaufanie, planowanie i wieloletnie doświadczenie.</div>
            </div>
            <div className="energy-plus">+</div>
            <div className="energy e-red">
              <div className="e-label">Czerwona</div>
              <div className="e-desc">Pasja i nowa energia dla projektów naszych klientów.</div>
            </div>
          </div>
          <div className="stats">
            {/* Uwaga PDF #1: staty z globalnych settings (app_settings company_stats),
                edytowalne w /admin/ustawienia. Statyczne wartości — spójne z hero +
                poprawne w PDF (CountUp animacja nie odpalała się w wydruku). */}
            <div className="stat">
              <div className="stat-num">{companyStats.funding}</div>
              <div className="stat-lbl">pozyskanego dofinansowania dla klientów</div>
            </div>
            <div className="stat">
              <div className="stat-num">ponad {companyStats.projects}</div>
              <div className="stat-lbl">skutecznie zrealizowanych projektów</div>
            </div>
            <div className="stat">
              <div className="stat-num">{companyStats.since}</div>
              <div className="stat-lbl">doświadczenia w pozyskiwaniu środków UE</div>
            </div>
          </div>
          {/* Uwaga Karolina 2026-07: sekcja „Zaufali nam" (case study) scalona
              tutaj z „Dlaczego K2Biznes" — case study zamyka argument „dlaczego my"
              jako dowód. id="case" zachowane jako kotwica nawigacji („Referencje"). */}
          {/* Bez wybranego case study nie podstawiamy tekstu zastępczego — placeholder
              był notatką dla konsultanta („Konsultant wybiera szablon w panelu",
              kafelek „— wybierz w panelu —") i trafiał wprost do klienta. Case study
              jest polem opcjonalnym, więc dotyczyło to każdej oferty wystawionej bez
              niego. Reszta sekcji 06 („Dlaczego K2Biznes" + statystyki) zostaje. */}
          {dto.caseStudy && (
            <div id="case" className="onas-case">
              <div className="onas-case-head">
                <div className="section-kicker">Zaufali nam</div>
                <h3>
                  Case study: <em>{dto.caseStudy.client}</em>
                </h3>
              </div>
              <div className="case-wrap">
              <div className="case-story">
                {dto.caseStudy.tag && <div className="case-tag">{dto.caseStudy.tag}</div>}
                <h3>{dto.caseStudy.title}</h3>
                {dto.caseStudy.paragraph1 && <p>{dto.caseStudy.paragraph1}</p>}
                {dto.caseStudy.paragraph2 && <p>{dto.caseStudy.paragraph2}</p>}
                {dto.caseStudy.industries.length > 0 && (
                  /* Uwaga PDF (12.06): label „branża" raz, nie pod każdą pozycją. */
                  <div className="case-industries">
                    <span className="case-industries-label">
                      {dto.caseStudy.industries.length > 1 ? 'Branże' : 'Branża'}
                    </span>
                    <div className="case-industries-list">
                      {dto.caseStudy.industries.map((ind, i) => (
                        <span key={i} className="case-industry-tag">{ind}</span>
                      ))}
                    </div>
                  </div>
                )}
                {/* Uwaga pilotaż 2026-07 (#7): link do pełnego opisu projektu na K2. */}
                {dto.caseStudy.url && (
                  <a
                    href={dto.caseStudy.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="case-link"
                  >
                    Zobacz pełny opis projektu →
                  </a>
                )}
              </div>
              <div className="case-visual">
                <div className="case-frame">
                  <div className="case-img-overlay" />
                  {/* Uwaga PDF (12.06): "Do usunięcia te koła w tle" — dekoracyjne
                      pierścienie usunięte. */}
                  <div className="case-logo">
                    {dto.caseStudy.logoBig ? (
                      // H13 audit: loading=lazy (poniżej fold) — Supabase URL, więc
                      // bez next/image (uniknięcie remotePatterns config). maxW/H w style.
                      // W PDF (isPrint) eager — puppeteer nie scrolluje, więc lazy
                      // obrazki poniżej folda nigdy się nie ładują (pusta ramka).
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={dto.caseStudy.logoBig}
                        alt={dto.caseStudy.client}
                        loading={isPrint ? 'eager' : 'lazy'}
                        style={{ maxWidth: '160px', maxHeight: '120px', objectFit: 'contain' }}
                      />
                    ) : (
                      <div className="case-logo-big">{dto.caseStudy.client}</div>
                    )}
                  </div>
                </div>
              </div>
            </div>
            </div>
          )}
        </section>

        {/* ==================== 07. FAQ ==================== */}
        <section id="faq" className="section faq reveal">
          <div className="section-head">
            <div className="section-kicker">07 · FAQ</div>
            <h2>
              Najczęstsze <em>pytania</em>
            </h2>
          </div>
          {/* Zestaw z panelu dla tego typu oferty; gdy pusty — treść zaszyta
              w kodzie. Pożyczka i zakres 2 mają własny język (decyzja
              pożyczkowa, karencja / projekt już przyznany), więc nigdy nie
              dostają zestawu dotacyjnego jako zastępnika. */}
          <FaqAccordion
            items={
              // Najbardziej szczegółowe wygrywa: FAQ wpisane w tej ofercie →
              // zestaw z panelu dla typu oferty → treść wbudowana.
              loanSections?.faq
                ? loanSections.faq
                : faqForKind.length > 0
                ? faqForKind.map((f) => ({ q: f.question, a: f.answer }))
                : isLoan
                  ? loanFaqItems(loanSfNote)
                  : isExec
                    ? EXEC_FAQ_ITEMS
                    : FAQ_ITEMS
            }
            print={isPrint}
          />
        </section>

        {/* ==================== 11. AKCEPT ==================== */}
        {selectedVariant && (
          <section id="akcept" className="section akcept reveal">
            {/* Sekcja 09 (nagłówek + formularz/podsumowanie) pomijana w PDF —
                w druku nie znamy wyboru klienta; zostaje tylko karta kontaktowa
                jako zakończenie oferty (uwaga 2026-06-15). */}
            {!isPrint && (
            <>
            <div className="section-head">
              <div className="section-kicker">08 · Akceptacja oferty</div>
              <h2>
                Gotowi, by <em>zacząć</em>?
              </h2>
              <p className="section-lead">
                {isActive && isTeamView
                  ? 'Podgląd zespołu: formularz jest wyłączony. Decyzję klienta zgłoszoną mailem lub telefonicznie zapisz w panelu oferty („Zmień status").'
                  : isActive
                  ? 'Wybierz wariant i potwierdź. Skontaktujemy się w ciągu 1 dnia roboczego.'
                  : isPreview
                    ? 'Podsumowanie wybranego wariantu. W trybie klienta będzie tu formularz akceptacji.'
                    : `Status: ${dto.status}. Akceptacja niedostępna.`}
                {isActive && offer.expires_at && (
                  <> Oferta ważna do <strong>{fmtDate(offer.expires_at)}</strong>.</>
                )}
              </p>
            </div>

            <div className="accept-grid">
              {(isActive || isPreview) && gdprRes.data ? (
                <AcceptForm
                  token={params.token}
                  isLoan={isLoan}
                  // Pożyczka i zakres 2: jeden pseudo-wariant 'I' → select
                  // wariantu się nie pokazuje (nie ma z czego wybierać).
                  hideVariants={!isGrant}
                  execSummary={
                    execPricing
                      ? {
                          monthlyFee: execPricing.monthlyFee,
                          months: execPricing.months,
                          total: execPricing.total,
                        }
                      : null
                  }
                  offeredVariants={isGrant ? dto.offeredVariants : ['I']}
                  defaultVariant={isGrant ? dto.selectedVariant : 'I'}
                  variants={variants.map((v) => ({
                    id: v.id,
                    base: v.base,
                    sfAmount: v.sfAmount,
                    total: v.total,
                    monthly: v.monthly,
                  }))}
                  summary={{
                    clientName: dto.clientName,
                    offerNumber: dto.offerNumber,
                    projectValue: dto.projectValue,
                    fundingRate: dto.fundingRate,
                    funding,
                  }}
                  gdprClauseVersion={gdprRes.data.version}
                  gdprText={gdprRes.data.text}
                  previewOnly={(!isActive && isPreview) || isTeamView}
                  previewMessage={
                    isTeamView
                      ? 'Jesteś zalogowany jako zespół K2 — formularz klienta jest wyłączony. Decyzję klienta zapisz w panelu oferty („Zmień status").'
                      : undefined
                  }
                />
              ) : (
                <div className="accept-card">
                  <h3>Podsumowanie</h3>
                  <dl>
                    <div>
                      <dt>Klient</dt>
                      <dd>{dto.clientName}</dd>
                    </div>
                    <div>
                      <dt>Numer oferty</dt>
                      <dd>{dto.offerNumber}</dd>
                    </div>
                    <div>
                      <dt>Wybrany wariant</dt>
                      <dd>Wariant {selectedVariant.id}</dd>
                    </div>
                    <div className="total">
                      <dt>Razem (szacunkowo)</dt>
                      <dd>{fmt(selectedVariant.total)}</dd>
                    </div>
                  </dl>
                </div>
              )}
            </div>
            </>
            )}

            {/* Karta kontaktowa — zostaje też w PDF (zakończenie oferty) */}
            {dto.contactPerson && (
              <div className="contact-card">
                <div className="contact-portrait">
                  {dto.contactPerson.photoUrl ? (
                    // H13 audit: loading=lazy (poniżej fold). Supabase URL → bez next/image.
                    // W PDF (isPrint) eager — inaczej lazy obrazek się nie ładuje (pusty krążek).
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={dto.contactPerson.photoUrl}
                      alt={dto.contactPerson.name}
                      loading={isPrint ? 'eager' : 'lazy'}
                    />
                  ) : (
                    <div className="contact-placeholder">{dto.contactPerson.name.charAt(0)}</div>
                  )}
                </div>
                <div className="contact-info">
                  <div className="ck">Twoja osoba kontaktowa</div>
                  <div className="cname">{dto.contactPerson.name}</div>
                  <div className="crole">{dto.contactPerson.role}</div>
                  <div className="cmethods">
                    {dto.contactPerson.phone && (
                      <a href={`tel:${dto.contactPerson.phone}`}>{dto.contactPerson.phone}</a>
                    )}
                    {dto.contactPerson.email && (
                      <a href={`mailto:${dto.contactPerson.email}`}>{dto.contactPerson.email}</a>
                    )}
                  </div>
                </div>
              </div>
            )}
          </section>
        )}
      </main>

      {/* ==================== FOOTER ==================== */}
      <footer className="footer">
        <div className="f-top">
          <div>
            <img src="/branding-v2/k2-logo.png" alt="K2" className="f-logo" />
            <p className="f-tag">
              Projekty badawczo-rozwojowe · Projekty inwestycyjne · Ulga B+R i&nbsp;IP&nbsp;BOX
            </p>
          </div>
          <div className="f-cols">
            <div>
              <div className="f-h">Siedziba</div>
              <p>
                45-835 Opole
                <br />
                ul. Wrocławska 156a/319
              </p>
            </div>
            <div>
              <div className="f-h">Kontakt</div>
              <p>
                <a href="tel:+48784377277">+48 784 377 277</a>
                <br />
                <a href="mailto:kontakt@k2biznes.pl">kontakt@k2biznes.pl</a>
              </p>
            </div>
            <div>
              <div className="f-h">Spółka</div>
              <p>
                NIP 7543090519
                <br />
                REGON 360850700
                <br />
                KRS 0001008787
              </p>
            </div>
          </div>
        </div>
        <div className="f-bot">
          <span>© K2Biznes Sp. z&nbsp;o.o.</span>
          <a href="https://www.k2biznes.pl" target="_blank" rel="noopener noreferrer">
            www.k2biznes.pl
          </a>
        </div>
      </footer>
    </>
  );
}
