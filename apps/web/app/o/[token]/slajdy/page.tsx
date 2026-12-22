/**
 * PROTOTYP: oferta jako slajdy 16:9 (PDF 1280x720).
 *
 * Osobna trasa obok /o/[token]. Nie zmienia strony oferty ani produkcyjnego
 * PDF (/api/public/offers/[token]/pdf, lib/pdf/render.ts). PDF lokalnie:
 * scripts/render-slides-pdf.mjs.
 *
 * Ograniczenia:
 * - oferty dotacyjne i pożyczkowe (od 2026-12-08, uwaga T. Kalla: PDF pożyczki
 *   w układzie slajdów); zakres 2 (exec) dostaje komunikat,
 * - 12 slajdów (okładka, 01, 02, 03, 03b, 04, 04b, 04c, 05, 06, 07, 08); slajdy
 *   z tekstem konsultanta (01, 04b, 04c) są tylko wtedy, gdy oferta ma ten tekst,
 * - bez podglądu draftu i bez trackingu zdarzeń (nie ma ViewTracker),
 * - dane przygotowywane tu osobno od page.tsx. Gdy trasa wejdzie do
 *   produktu, wspólne przygotowanie danych trzeba wyciągnąć z page.tsx,
 *   żeby oba widoki się nie rozjechały.
 */
import type { Metadata } from 'next';
import { resolveExecMode } from '@/lib/offers/execMode';
import { notFound } from 'next/navigation';
import { fetchPublicOffer } from '@/lib/offers/public';
import { toPublicOfferDto } from '@/lib/offers/mapper';
import { createAdminClient } from '@/lib/supabase/admin';
import { ApiError } from '@/lib/api/error';
import { normalizeOfferKind } from '@/lib/offers/kind';
import { sanitizeRichText, sanitizeProse } from '@/lib/richtext';
import type { PricingVariant } from '@/lib/pricing';
import { applyOfferTokens, resolveOfferTokens } from '@/lib/offers/tokens';
import {
  PROCESS,
  FAQ_ITEMS,
  SCOPE_PREP_INTRO,
  SCOPE_EXEC_INTRO,
  LOAN_SCOPE_PREP,
  LOAN_SCOPE_INTRO,
  LOAN_PROCESS,
  LOAN_PRICING_LEAD,
  LOAN_PRICING_LEAD_CUSTOM_BASIS,
  loanFaqItems,
} from '../staticContent';
import { grantFaq, slideScope } from './prepare';
import {
  splitBullets,
  splitNotes,
  splitByWeight,
  SCOPE_PAGE_MAX,
  SCOPE_ITEM_OVERHEAD,
  FAQ_PAGE_MAX,
  FAQ_ITEM_OVERHEAD,
} from './paginate';
import { LoanProductSlide, LoanPricingSlide } from './slides-loan';
import { resolveLoanSections } from '@/lib/offers/loanSections';
import { resolveLoanPricing, resolveLoanSfNote, usesDefaultSfBasis } from '@/lib/pricing/loan';
import { verifyPdfBypass } from '@/lib/pdf-bypass';
import type { FaqRow } from './prepare';
import { CoverSlide, ProgramSlide, PricingSlide, ClosingSlide, statusBadge } from './slides';
import { ScopeSlide, ProcessSlide, FaqSlide } from './slides-info';
import { IntroSlide, BulletsSlide, NotesSlide, AboutSlide, resolveNotesExec } from './slides-text';
import './slajdy.css';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Props = {
  params: { token: string };
  searchParams: { __preview?: string; __pdfBypass?: string; __pdfTs?: string };
};

/**
 * Tytuł trafia do metadanych PDF (pole Title), więc zobaczy go klient w
 * czytniku. Jak na stronie oferty: nazwa klienta, a przy błędzie (zły token,
 * wygasła oferta) tytuł ogólny, bez żadnych danych.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const robots = { index: false, follow: false };
  try {
    const { offer } = await fetchPublicOffer(params.token);
    return { title: `Oferta K2Biznes · ${offer.client_name}`, robots };
  } catch {
    return { title: 'Oferta K2Biznes', robots };
  }
}

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('pl-PL');
const fmtPLN = (n: number) =>
  new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN', maximumFractionDigits: 0 }).format(Math.round(n));

export default async function SlidesPage({ params, searchParams }: Props) {
  // Draft i wygasła oferta dają 404, tak jak na stronie klienta. Wyjątek: PDF wersji
  // roboczej z panelu — trasa PDF sprawdza uprawnienia zespołu i wpuszcza Chromium
  // podpisem HMAC (`__preview=1` + `__pdfBypass`). Oferta zaakceptowana lub odrzucona
  // jest zwracana z isActive=false i dostaje oznaczenie na okładce.
  const draftAllowed =
    searchParams.__preview === '1' &&
    !!searchParams.__pdfBypass &&
    !!searchParams.__pdfTs &&
    (await verifyPdfBypass(params.token, searchParams.__pdfBypass, searchParams.__pdfTs).catch(() => false));
  const { offer, isActive } = await fetchPublicOffer(params.token, { allowDraft: draftAllowed }).catch((e) => {
    if (e instanceof ApiError && (e.status === 404 || e.status === 410)) notFound();
    throw e;
  });

  const sb = createAdminClient();
  const [contactRes, faqRes, statsRes, tokensRes] = await Promise.all([
    offer.contact_person_id
      ? sb.from('contact_persons').select('*').eq('id', offer.contact_person_id).maybeSingle()
      : Promise.resolve({ data: null }),
    // Jak w page.tsx: pytania z bazy (edytowalne w panelu), osobny zestaw dla każdego typu
    // oferty (`kind`, patrz grantFaq). `select('*')`, bo brak kolumny przed migracją nie
    // może wywalić renderu.
    sb
      .from('faq_items')
      .select('*')
      .is('deleted_at', null)
      .eq('is_active', true)
      .order('display_order'),
    // Statystyki firmowe z ustawień (edytowalne w /admin/ustawienia), jak w page.tsx.
    sb.from('app_settings').select('value').eq('key', 'company_stats').maybeSingle(),
    // Wartości podstawiane w treści oferty (`{{de_minimis}}`), jak w page.tsx.
    sb.from('app_settings').select('value').eq('key', 'offer_tokens').maybeSingle(),
  ]);
  const dto = toPublicOfferDto(offer, contactRes.data ?? null, null);

  const kind = normalizeOfferKind(dto.offerKind);
  if (kind !== 'grant' && kind !== 'loan') {
    return <div className="slajdy-note">Slajdy obsługują oferty dotacyjne i pożyczkowe.</div>;
  }

  // Podstawienia tokenów raz, na całym `content`, zanim cokolwiek go czyta (jak w page.tsx).
  const content = applyOfferTokens(dto.content ?? {}, resolveOfferTokens(tokensRes.data?.value)) as {
    programDescription?: string;
    altPrograms?: Array<{
      name: string;
      program?: string;
      nabor?: string;
      desc?: string;
      recommended?: boolean;
      // Wariant zakresu zapisany przy programie; brak pola = oferta sprzed migracji.
      scopeVariant?: string;
    }>;
    execIncluded?: boolean;
    recommendationBasis?: string;
    calcBullets?: unknown;
    notes?: unknown;
  };
  // Wspólne dla obu typów: teksty konsultanta, staty firmowe, stopka.
  const recommendationBasisHtml = sanitizeProse(content.recommendationBasis);
  const calcBullets = Array.isArray(content.calcBullets)
    ? content.calcBullets.filter((b): b is string => typeof b === 'string' && b.trim() !== '')
    : [];
  const notes = typeof content.notes === 'string' ? content.notes.trim() : '';
  // Staty firmowe z ustawień. Wartości zapasowe (gdy ustawień brak) to aktualne dane firmy: ponad 500 mln zł, ponad 254 projekty.
  // Zapasowe w page.tsx (475 mln zł, 288) są starsze; w produkcji rządzą ustawienia, więc tam nie wychodzą.
  const cs = (statsRes.data?.value ?? {}) as { funding?: string; projects?: string; since?: string };
  const companyStats = {
    funding: cs.funding || 'ponad 500 mln zł',
    projects: cs.projects || '254',
    since: cs.since || 'od 2015',
  };
  const footer = `Oferta ${dto.offerNumber} · ${dto.clientName}`;
  const validUntil = offer.expires_at ? fmtDate(offer.expires_at) : null;
  const cover = (execIncludedCover: boolean, chipLabel?: string) => (
    <CoverSlide
      d={{
        offerNumber: dto.offerNumber,
        dateLabel: fmtDate(offer.sent_at ?? offer.created_at),
        clientName: dto.clientName,
        programLabel: dto.programLabel,
        validUntil,
        execIncluded: execIncludedCover,
        status: statusBadge(dto.status, isActive),
        chipLabel,
      }}
    />
  );
  const bulletSlides = (no: string) =>
    calcBullets.length > 0 &&
    splitBullets(calcBullets).map((p, i) => (
      <BulletsSlide
        key={`b${i}`}
        no={i === 0 ? no : `${no} cd.`}
        footer={footer}
        bullets={p.bullets}
        offset={p.offset}
        cont={i > 0}
      />
    ));

  // ---------------------------------------------------------------------------
  // POŻYCZKA — sekcje 01–08 z treścią pożyczki: warunki produktu (02), zakres,
  // proces i FAQ nadpisane w ofercie (pola #125) albo domyślne, cennik opłata
  // wstępna + wynagrodzenie wynikowe. Zakres i FAQ dzielą się na slajdy
  // kontynuacji, gdy są dłuższe niż jeden slajd (splitByWeight).
  // ---------------------------------------------------------------------------
  if (kind === 'loan') {
    const loanContent = content as {
      loan?: { sfNote?: unknown; product?: Record<string, unknown> };
    };
    const pstr = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v));
    const product = loanContent.loan?.product ?? {};
    const rawSfNote = loanContent.loan?.sfNote;
    const sfNote = typeof rawSfNote === 'string' ? rawSfNote : undefined;
    const pricing = resolveLoanPricing(dto.pricingSnapshot, dto.projectValue);
    const sfPctLabel = `${(pricing.sfPct * 100).toFixed(2).replace(/\.?0+$/, '')}%`;
    const sections = resolveLoanSections(content);
    const terms = [
      { label: 'Kwota pożyczki', value: fmtPLN(dto.projectValue) },
      { label: 'Oprocentowanie', value: pstr(product.interestRate) },
      { label: 'Okres spłaty', value: pstr(product.termMonths) },
      { label: 'Karencja', value: pstr(product.graceMonths) },
      { label: 'Prowizja', value: pstr(product.commission) },
      { label: 'Wkład własny', value: pstr(product.ownContribution) },
    ].filter((t) => t.value.trim() !== '');
    const scopeItems = sections.scope.items ?? LOAN_SCOPE_PREP;
    const scopePages = splitByWeight(scopeItems, (x) => x.t.length + x.d.length + SCOPE_ITEM_OVERHEAD, SCOPE_PAGE_MAX);
    const loanTabs = [{ no: '01', label: sections.scope.title ?? 'Przygotowanie dokumentacji', tag: 'w cenie oferty' }];
    // FAQ: wpisane w ofercie → zestaw z panelu dla pożyczki → treść wbudowana (jak na stronie).
    const panelFaq = ((faqRes.data ?? []) as FaqRow[]).filter((f) => normalizeOfferKind(f.kind) === 'loan');
    const faqItems =
      sections.faq ??
      (panelFaq.length > 0 ? panelFaq.map((f) => ({ q: f.question, a: f.answer })) : loanFaqItems(sfNote));
    const faqPages = splitByWeight(faqItems, (x) => x.q.length + x.a.length + FAQ_ITEM_OVERHEAD, FAQ_PAGE_MAX);

    return (
      <main className="slajdy">
        {cover(false, 'PRODUKT:')}
        {recommendationBasisHtml && (
          <IntroSlide no="01" footer={footer} clientName={dto.clientName} html={recommendationBasisHtml} />
        )}
        <LoanProductSlide no="02" footer={footer} d={{ productLabel: dto.programLabel, terms }} />
        {scopePages.map((p, i) => (
          <ScopeSlide
            key={`s${i}`}
            no={i === 0 ? '03' : '03 cd.'}
            footer={footer}
            d={{
              headStart: 'Co dokładnie robimy ',
              headEm: 'dla Państwa projektu',
              lead: sections.scope.intro ?? LOAN_SCOPE_INTRO,
              tabs: loanTabs,
              active: 0,
              items: p.items,
              offset: p.offset,
            }}
          />
        ))}
        <LoanPricingSlide
          no="04"
          footer={footer}
          d={{
            lead: usesDefaultSfBasis(sfNote) ? LOAN_PRICING_LEAD : LOAN_PRICING_LEAD_CUSTOM_BASIS,
            loanAmount: pricing.loanAmount,
            baseFee: pricing.baseFee,
            sfAmount: pricing.sfAmount,
            total: pricing.total,
            sfNote: resolveLoanSfNote(sfNote, sfPctLabel),
            basisNote: usesDefaultSfBasis(sfNote)
              ? 'Wynagrodzenie wynikowe zależy od ostatecznej kwoty przyznanej pożyczki.'
              : null,
          }}
        />
        {bulletSlides('04b')}
        {notes &&
          splitNotes(notes, false).map((part, i) => (
            <NotesSlide
              key={`n${i}`}
              no={i === 0 ? '04c' : '04c cd.'}
              footer={footer}
              d={{ exec: null, notes: part }}
              cont={i > 0}
            />
          ))}
        <ProcessSlide no="05" footer={footer} steps={sections.process ?? LOAN_PROCESS} />
        <AboutSlide no="06" footer={footer} stats={companyStats} />
        {faqPages.map((p, i) => (
          <FaqSlide key={`f${i}`} no={i === 0 ? '07' : '07 cd.'} footer={footer} items={p.items} cont={i > 0} />
        ))}
        <ClosingSlide no="08" footer={footer} d={{ contact: dto.contactPerson, validUntil }} />
      </main>
    );
  }

  const reco = (Array.isArray(content.altPrograms) ? content.altPrograms : []).find((p) => p.recommended) ?? null;
  // Zakres prac i opłata wykonawcza z wariantu zadeklarowanego przy programie, jak w page.tsx
  // (program Kultura nie ma kafelka opłaty wykonawczej).
  const scope = slideScope(reco);

  const rawVariants = (dto.pricingSnapshot as { variants?: unknown }).variants;
  const variants = (Array.isArray(rawVariants) ? (rawVariants as PricingVariant[]) : []).filter((v) =>
    dto.offeredVariants.includes(v.id),
  );
  const funding =
    (dto.pricingSnapshot as { funding?: number }).funding ?? dto.projectValue * dto.fundingRate;

  // Oferta łączona: obsługa i rozliczanie w cenie, nie jako opcja.
  const execMode = resolveExecMode(content);
  const execIncluded = execMode === 'included';
  // Ten sam tekst co na stronie: w ofercie łączonej kicker bez dopisku „(opcjonalnie)".
  const execKicker = execIncluded
    ? dto.execFee.kicker.replace(/\s*\(opcjonalnie\)\s*$/i, '')
    : dto.execFee.kicker;

  // Zakres: dwa bloki jak w ScopeAccordion (przygotowanie + obsługa i rozliczanie).
  const { prep, exec } = scope;
  const tabs = [
    { no: '01', label: 'Przygotowanie dokumentacji', tag: 'w cenie oferty' },
    ...(exec.length > 0
      ? [{ no: '02', label: 'Obsługa i rozliczanie projektu', tag: execIncluded ? 'w cenie oferty' : 'opcjonalne' }]
      : []),
  ];
  const faq = grantFaq((faqRes.data ?? []) as FaqRow[], FAQ_ITEMS);
  const selected = variants.find((v) => v.id === dto.selectedVariant) ?? variants[0] ?? null;
  const notesData = {
    exec: resolveNotesExec({
      hidden: !scope.hasExecFee,
      selected,
      execMonthly: dto.execFee.monthly,
      pending: execMode === 'later',
      kicker: execKicker,
      desc: dto.execFee.desc,
    }),
    notes,
  };

  return (
    <main className="slajdy">
      {cover(execIncluded)}
      {recommendationBasisHtml && (
        <IntroSlide no="01" footer={footer} clientName={dto.clientName} html={recommendationBasisHtml} />
      )}
      <ProgramSlide
        no="02"
        footer={footer}
        d={{
          programLabel: dto.programLabel,
          reco,
          descriptionHtml: sanitizeRichText(content.programDescription),
        }}
      />
      <ScopeSlide
        no="03"
        footer={footer}
        d={{
          headStart: 'Co dokładnie robimy ',
          headEm: 'dla Państwa projektu',
          lead: SCOPE_PREP_INTRO,
          tabs,
          active: 0,
          items: prep,
        }}
      />
      {exec.length > 0 && (
        <ScopeSlide
          no="03b"
          footer={footer}
          d={{
            headStart: 'Obsługa i ',
            headEm: 'rozliczanie projektu',
            lead: SCOPE_EXEC_INTRO,
            tabs,
            active: 1,
            items: exec,
          }}
        />
      )}
      <PricingSlide
        no="04"
        footer={footer}
        d={{
          variants,
          selectedId: dto.selectedVariant,
          projectValue: dto.projectValue,
          fundingRate: dto.fundingRate,
          funding,
          execFee: scope.hasExecFee
            ? {
                label: `${execKicker}: ${dto.execFee.title}`,
                monthly: dto.execFee.monthly,
                pending: execMode === 'later',
              }
            : null,
        }}
      />
      {bulletSlides('04b')}
      {(notesData.exec || notesData.notes) &&
        splitNotes(notesData.notes, notesData.exec !== null).map((part, i) => (
          <NotesSlide
            key={i}
            no={i === 0 ? '04c' : '04c cd.'}
            footer={footer}
            d={{ exec: i === 0 ? notesData.exec : null, notes: part }}
            cont={i > 0}
          />
        ))}
      <ProcessSlide no="05" footer={footer} steps={PROCESS} />
      <AboutSlide no="06" footer={footer} stats={companyStats} />
      <FaqSlide no="07" footer={footer} items={faq} />
      <ClosingSlide no="08" footer={footer} d={{ contact: dto.contactPerson, validUntil }} />
    </main>
  );
}
