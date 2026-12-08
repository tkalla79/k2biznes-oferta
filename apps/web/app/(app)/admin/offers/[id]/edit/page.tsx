/**
 * Edycja oferty (BACKEND_SPEC.md v1.1.1, sekcja 5.3).
 *
 * Server component — pobiera ofertę + lookupy + walidu uprawnień (consultant
 * widzi tylko swoje, admin/super_admin wszystko). Render `OfferForm` w trybie
 * "edit". Submit hits PATCH /api/offers/[id].
 */
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireSession } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { toOfferDto } from '@/lib/offers/mapper';
import OfferForm from '../../OfferForm';
import OfferActions from '../../OfferActions';
import PdfDownloadButton from '../../PdfDownloadButton';
import { normalizeOfferKind } from '@/lib/offers/kind';
import { resolveAcceptedBreakdown } from '@/lib/pricing/accepted';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EditOfferPage({ params }: { params: { id: string } }) {
  if (!UUID_RE.test(params.id)) notFound();

  const session = await requireSession();
  const sb = createAdminClient();
  const isAdmin = session.role === 'admin' || session.role === 'super_admin';

  const [
    { data: offer },
    { data: programs },
    { data: caseStudies },
    { data: contactPersons },
    { data: altProgramLibrary },
    profilesRes,
  ] = await Promise.all([
    sb.from('offers').select('*').eq('id', params.id).is('deleted_at', null).maybeSingle(),
    sb.from('programs').select('id, label, group_name').eq('is_active', true).order('display_order'),
    sb.from('case_studies').select('id, client, title').eq('is_active', true).order('display_order'),
    // `email` — potrzebny do informacji, kto dostanie kopię (CC) maila z ofertą.
    sb
      .from('contact_persons')
      .select('id, name, role, email')
      .eq('is_active', true)
      .order('display_order'),
    sb.from('alt_programs').select('*').eq('is_active', true).order('display_order'),
    // assignedConsultantId select tylko dla admina; consultant nie może zmienić
    // właściciela. Pusta lista pomijana w UI.
    isAdmin
      ? sb
          .from('profiles')
          .select('id, full_name, email, role')
          .eq('is_active', true)
          .is('deleted_at', null)
          .order('full_name')
      : Promise.resolve({ data: [] as { id: string; full_name: string | null; email: string; role: string }[] }),
  ]);
  const profiles = profilesRes.data ?? [];

  if (!offer) notFound();

  // Ownership check (defense in depth — RLS też to zrobi)
  if (
    session.role === 'consultant' &&
    offer.created_by !== session.userId &&
    offer.assigned_consultant_id !== session.userId
  ) {
    notFound();
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
  const dto = toOfferDto(offer, appUrl);

  // Kopia maila z ofertą idzie do osoby wskazanej w ofercie do kontaktu.
  // Szukamy jej w liście aktywnych — osoba zdezaktywowana po wybraniu w ofercie
  // wypada z listy, a wtedy dialog uczciwie powie „bez kopii" zamiast obiecywać
  // wysyłkę na adres, którego nie zna.
  const offerContact = offer.contact_person_id
    ? (contactPersons ?? []).find((c) => c.id === offer.contact_person_id)
    : undefined;
  const ccRecipient = offerContact
    ? { name: offerContact.name, email: offerContact.email }
    : null;

  // Kto zatwierdził ofertę do wysyłki. Nazwisko bierzemy z listy profili, którą
  // ma tylko admin — konsultantowi wystarczy sam fakt zatwierdzenia, a osobne
  // zapytanie o profil tylko po to, by je pokazać, byłoby marnotrawstwem.
  const approver = offer.approved_by
    ? profiles.find((p) => p.id === offer.approved_by)
    : undefined;
  const approval = offer.approved_at
    ? {
        name: approver?.full_name || approver?.email || 'zatwierdzone',
        at: offer.approved_at,
      }
    : null;

  // Czy migawka decyzji zgadza się z dzisiejszym cennikiem oferty?
  // Liczymy tą samą funkcją co zapis decyzji, więc różnica oznacza realny
  // rozjazd, a nie inny sposób liczenia.
  const acceptedMismatch = (() => {
    if (offer.status !== 'accepted' || offer.accepted_fee == null) return null;
    try {
      const b = resolveAcceptedBreakdown({
        snapshot: offer.pricing_snapshot,
        override: offer.pricing_override,
        variantId: (offer.accepted_variant ?? offer.selected_variant) as 'I' | 'II' | 'III' | 'IV',
      });
      const stored = Number(offer.accepted_fee);
      return b.fee === stored
        ? null
        : { stored, current: b.fee, variant: offer.accepted_variant ?? offer.selected_variant };
    } catch {
      return null;
    }
  })();

  return (
    <main style={main}>
      <header style={topbar}>
        <div>
          <h1 style={h1}>{offer.client_name}</h1>
          <p style={subtitle}>
            <span style={offerNumber}>{offer.offer_number}</span> · status{' '}
            <strong>{offer.status}</strong>
          </p>
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'baseline' }}>
          {/* Link relatywny, NIE dto.clientUrl. clientUrl budowany jest z
              NEXT_PUBLIC_APP_URL, wiec na deploymencie preview kierowal na
              domene produkcyjna — konsultant testujacy nowa funkcje ogladal
              ofertę renderowaną STARYM kodem z main (2026-08-31: tak wygladal
              „crash" widoku oferty pożyczkowej). Podgląd musi zostać na tym
              samym hoście co panel; wersja absolutna zostaje w mailach. */}
          <a
            href={offer.status === 'draft' ? `/o/${offer.client_token}?__preview=1` : `/o/${offer.client_token}`}
            target="_blank"
            rel="noopener noreferrer"
            style={linkPreview}
          >
            {offer.status === 'draft' ? 'Podgląd (draft) ↗' : 'Podgląd klienta ↗'}
          </a>
          {/* PDF: wszystkie statusy, także wersja robocza (dla zespołu).
              Pożyczka — domyślnie slajdy 16:9 (uwaga T. Kalla 2026-12-08), A4 jako
              drugi przycisk. Dotacja — A4 i slajdy jak dotąd. Zakres 2 — tylko A4.
              Gdy treść nie mieści się na slajdzie, endpoint zwraca 422 — przycisk
              pokazuje komunikat zamiast surowego JSON. */}
          {normalizeOfferKind(offer.offer_kind) === 'loan' ? (
            <>
              <PdfDownloadButton
                token={offer.client_token}
                offerNumber={offer.offer_number}
                format="slides"
                draft={offer.status === 'draft'}
                label="Pobierz PDF"
                suffix=""
              />
              <PdfDownloadButton
                token={offer.client_token}
                offerNumber={offer.offer_number}
                draft={offer.status === 'draft'}
                label="PDF A4"
                suffix="_A4"
              />
            </>
          ) : (
            <>
              <PdfDownloadButton
                token={offer.client_token}
                offerNumber={offer.offer_number}
                draft={offer.status === 'draft'}
                label="Pobierz PDF"
              />
              {normalizeOfferKind(offer.offer_kind) === 'grant' && (
                <PdfDownloadButton
                  token={offer.client_token}
                  offerNumber={offer.offer_number}
                  format="slides"
                  draft={offer.status === 'draft'}
                  label="Pobierz PDF (slajdy)"
                />
              )}
            </>
          )}
          <Link href="/admin/offers" style={linkBack}>
            ← Lista
          </Link>
        </div>
      </header>

      {/* Migawka decyzji jest zamrożona w chwili akceptacji, a cennik oferty
          można później edytować (PATCH po wysyłce kasuje tylko zatwierdzenie).
          Gdy obie liczby się rozjadą, to, co widać w tabeli poniżej, NIE jest
          tym, na co zgodził się klient — i to ta kwota idzie do umowy.
          Rozjazd oznacza też ofertę zaakceptowaną przed poprawką z 2026-11-05,
          gdy kwota decyzji liczyła się z siatki segmentów zamiast z ręcznego
          cennika. */}
      {acceptedMismatch && (
        <div style={mismatchBox}>
          <strong>Zapisana kwota akceptacji różni się od obecnego cennika.</strong>{' '}
          Klient zaakceptował <strong>{fmtPLN(acceptedMismatch.stored)}</strong>, a z dzisiejszej
          tabeli wariantu {acceptedMismatch.variant} wychodzi{' '}
          <strong>{fmtPLN(acceptedMismatch.current)}</strong>. Do umowy i do CRM bierz kwotę
          z akceptacji; jeśli to ona jest błędna, popraw ją świadomie i odnotuj powód.
        </div>
      )}

      <OfferActions
        offerId={offer.id}
        offerNumber={offer.offer_number}
        clientToken={offer.client_token}
        clientName={offer.client_name}
        status={offer.status}
        canDelete={isAdmin}
        ccRecipient={ccRecipient}
        programLabel={offer.program_label}
        approval={approval}
        canApprove={isAdmin}
        offerKind={normalizeOfferKind(offer.offer_kind)}
        offeredVariants={offer.offered_variants}
        expiresAt={offer.expires_at}
      />

      <OfferForm
        mode="edit"
        offer={dto}
        programs={programs ?? []}
        caseStudies={caseStudies ?? []}
        contactPersons={contactPersons ?? []}
        profiles={profiles}
        canAssignConsultant={isAdmin}
        altProgramLibrary={altProgramLibrary ?? []}
      />
    </main>
  );
}

const main: React.CSSProperties = {
  maxWidth: 980,
  margin: '0 auto',
  padding: 32,
  fontFamily: 'system-ui, sans-serif',
};
const topbar: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'baseline',
  marginBottom: 24,
};
const h1: React.CSSProperties = { fontSize: 24, margin: 0, marginBottom: 4 };
const subtitle: React.CSSProperties = { color: '#6b7a92', fontSize: 13, margin: 0 };
const offerNumber: React.CSSProperties = {
  fontFamily: 'JetBrains Mono, ui-monospace, monospace',
  fontSize: 12,
};
const linkBack: React.CSSProperties = { fontSize: 13, color: '#6b7a92', textDecoration: 'none' };
const linkPreview: React.CSSProperties = {
  fontSize: 13,
  color: '#c92b3a',
  textDecoration: 'none',
  fontWeight: 500,
};

const fmtPLN = (n: number) =>
  new Intl.NumberFormat('pl-PL', {
    style: 'currency',
    currency: 'PLN',
    maximumFractionDigits: 0,
  }).format(Math.round(n));

const mismatchBox: React.CSSProperties = {
  background: '#fff8e6',
  border: '1px solid #f0d08a',
  color: '#7a5a12',
  borderRadius: 8,
  padding: '12px 16px',
  marginBottom: 16,
  fontSize: 13,
  lineHeight: 1.6,
};
