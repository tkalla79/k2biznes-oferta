/**
 * GET /api/public/offers/[token]/pdf (BACKEND_SPEC.md v1.1.1, sekcja 9.1).
 *
 * Cache-or-render:
 * 1. Walidacja oferty po tokenie (status, expires, deleted).
 * 2. Klucz cache: `{offerNumber}_{pricingSnapshotHash}.pdf`.
 * 3. Hit → stream z bucket'u.
 * 4. Miss → render przez puppeteer (Vercel: sparticuz, dev: LOCAL_CHROME_PATH),
 *    zapis do bucket'u, stream do klienta.
 *
 * Event `pdf_downloaded` logujemy zawsze (cache hit/miss) — analytics ile razy
 * klient pobierał PDF.
 *
 * `?format=slides` (oferty dotacyjne i pożyczkowe): PDF 16:9 z trasy `/o/[token]/slajdy`,
 * jedna strona na slajd. Bez cache w buckecie: slajdy zależą od ustawień, FAQ,
 * kontaktu i nadpisań cennika, których klucz powyżej nie obejmuje, a nieaktualny
 * dokument handlowy jest niedopuszczalny. Treść niemieszcząca się na slajdzie
 * kończy się błędem 422, bez wysyłania PDF (patrz `lib/pdf/slides-check.ts`).
 */
import { NextResponse, type NextRequest } from 'next/server';
import { handleError, ApiError, Errors } from '@/lib/api/error';
import { fetchPublicOffer } from '@/lib/offers/public';
import { pricingSnapshotHash, pdfStorageKey } from '@/lib/pdf/hash';
import { getCachedPdf, putCachedPdf } from '@/lib/pdf/storage';
import { renderOfferPdf, renderSlidesPdf } from '@/lib/pdf/render';
import { checkSlides } from '@/lib/pdf/slides-check';
import { normalizeOfferKind } from '@/lib/offers/kind';
import type { OfferRow } from '@/lib/offers/mapper';
import { signPdfBypass } from '@/lib/pdf-bypass';
import { createAdminClient } from '@/lib/supabase/admin';
import { hashIp, getClientIp } from '@/lib/ip-hash';
import { isTeamViewer, requireSession } from '@/lib/auth/session';
import type { Json } from '@k2/database/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
// H9 audit (2026-04): na planie Hobby limit 10 s ucinał render (~17 s) → 503.
// Stan 2026-12: render na produkcji kończy się poprawnie (pierwszy render ok.
// 13 s, potem cache), więc limit 30 s jest honorowany. PDF jest linkowany w
// panelu („Pobierz PDF”); w UI klienta nadal nie (decyzja produktowa).
export const maxDuration = 30;

/**
 * PDF wersji roboczej — tylko dla zespołu (admin+, autor albo przypisany
 * konsultant), tak samo jak podgląd draftu na stronie oferty. Klient nigdy nie
 * dostaje draftu: bez `?draft=1` i bez sesji fetchPublicOffer zwraca 404.
 */
async function canDownloadDraft(offer: OfferRow): Promise<boolean> {
  try {
    const session = await requireSession();
    if (session.role === 'admin' || session.role === 'super_admin') return true;
    return offer.created_by === session.userId || offer.assigned_consultant_id === session.userId;
  } catch {
    return false;
  }
}

export async function GET(req: NextRequest, { params }: { params: { token: string } }) {
  try {
    const wantsDraft = req.nextUrl.searchParams.get('draft') === '1';
    const { offer } = await fetchPublicOffer(params.token, { allowDraft: wantsDraft });
    const isDraft = offer.status === 'draft';
    if (isDraft && !(await canDownloadDraft(offer))) {
      throw Errors.offerNotFound('Oferta jeszcze nie została wysłana.');
    }

    if (req.nextUrl.searchParams.get('format') === 'slides') {
      return await slidesPdf(req, params.token, offer);
    }

    const hash = pricingSnapshotHash(offer.pricing_snapshot, offer.content);
    const key = pdfStorageKey(offer.offer_number, hash);

    let bytes: ArrayBuffer | Uint8Array;
    let cacheHit = false;

    // Podgląd (preview) dzieli bucket z produkcją, a renderuje własny kod. Bez
    // cache na podglądzie: inaczej PDF z kodu PR-a trafiałby do produkcji pod tym
    // samym kluczem (i odwrotnie — podgląd pokazywał wydruk sprzed zmian).
    // Draft też bez cache: zmienia się co chwilę, a każda wersja zostawiałaby plik.
    const useCache = process.env.VERCEL_ENV !== 'preview' && !isDraft;
    const cached = useCache ? await getCachedPdf(key) : { exists: false as const };
    if (cached.exists) {
      bytes = cached.bytes;
      cacheHit = true;
    } else {
      // Render przez puppeteer. URL = nasz własny endpoint z print=true + HMAC bypass.
      const baseUrl = renderBaseUrl();
      const { sig, ts } = await signPdfBypass(params.token);
      const printUrl =
        `${baseUrl}/o/${encodeURIComponent(params.token)}` +
        `?print=true&__pdfBypass=${encodeURIComponent(sig)}&__pdfTs=${ts}` +
        (isDraft ? '&__preview=1' : '');

      try {
        bytes = await renderOfferPdf({ url: printUrl });
      } catch (e) {
        const msg = (e as Error).message;
        console.error('[pdf] render failed:', msg);
        // details.reason TYLKO dla kontrolowanych komunikatow PDF_NOT_CONFIGURED_*.
        // Raw Error.message (puppeteer/chromium internals, paths, etc.) NIE leakuje
        // do anonymous endpoint.
        const isControlled = msg.startsWith('PDF_NOT_CONFIGURED');
        throw new ApiError(
          'INTERNAL_ERROR',
          'Generowanie PDF jest tymczasowo niedostępne.',
          503,
          isControlled ? { reason: msg } : {},
        );
      }

      // Zapisz do cache (best-effort — błąd zapisu nie blokuje response).
      try {
        if (useCache) await putCachedPdf(key, bytes);
      } catch (e) {
        console.error('[pdf] cache put failed:', (e as Error).message);
      }
    }

    // Event log (best-effort, błąd zapisu jest łapany w logPdfEvent) — wzbogacony o cacheHit/byteSize.
    // Z await: bez niego zapis ginął po wysłaniu odpowiedzi na Vercelu (licznik pobrań zostawał 0).
    await logPdfEvent(req, offer.id, { cacheHit, bytes: (bytes as ArrayBuffer).byteLength });

    const buf =
      bytes instanceof Uint8Array
        ? Buffer.from(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength)
        : Buffer.from(bytes);

    return new NextResponse(buf, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Length': String(buf.byteLength),
        'Content-Disposition': `inline; filename="${offer.offer_number.replace(/[/\\?#]/g, '_')}.pdf"`,
        // Code review PR #4: `no-store` zamiast `private, max-age=300`. Stary header
        // pozwalał przeglądarce serwować nieaktualny PDF do 5 min po edycji oferty
        // (cache invalidation w bucket'cie był OK, ale browser cache przebijał).
        // Dla dokumentów handlowych z wymiarem prawnym (cennik, warunki) stale
        // content jest niedopuszczalny. Bucket cache po stronie serwera załatwia
        // performance — browser cache nie jest tu potrzebny.
        'Cache-Control': 'no-store, max-age=0',
        'X-Pdf-Cache': cacheHit ? 'hit' : 'miss',
      },
    });
  } catch (e) {
    return handleError(e);
  }
}

/**
 * Adres, pod którym Chromium otwiera stronę do renderu (PDF A4 i slajdy). Na
 * podglądzie (preview) NEXT_PUBLIC_APP_URL wskazuje domenę produkcyjną, więc PDF
 * powstawał z kodu PRODUKCJI, nie PR-a — zmian w wydruku nie dało się obejrzeć
 * przed merge'em (BŁĄD 2026-12-08, PR #127). Na podglądzie renderujemy z adresu
 * samego wdrożenia.
 */
function renderBaseUrl(): string {
  if (process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
}

async function slidesPdf(req: NextRequest, token: string, offer: OfferRow): Promise<NextResponse> {
  // Slajdy: dotacja i (od 2026-12-08) pożyczka. Zakres 2 nie ma szablonu slajdów.
  const kind = normalizeOfferKind(offer.offer_kind);
  if (kind !== 'grant' && kind !== 'loan') {
    throw new ApiError(
      'PDF_SLIDES_UNSUPPORTED',
      'PDF slajdów jest dostępny dla ofert dotacyjnych i pożyczkowych.',
      422,
    );
  }
  // Wersja robocza: uprawnienia zespołu sprawdził już GET (canDownloadDraft), trasa
  // slajdów wpuszcza draft tylko z `__preview=1` i ważnym podpisem HMAC.
  const { sig, ts } = await signPdfBypass(token);
  const slidesUrl =
    `${renderBaseUrl()}/o/${encodeURIComponent(token)}/slajdy` +
    `?__pdfBypass=${encodeURIComponent(sig)}&__pdfTs=${ts}` +
    (offer.status === 'draft' ? '&__preview=1' : '');

  let rendered: Awaited<ReturnType<typeof renderSlidesPdf>>;
  try {
    rendered = await renderSlidesPdf({ url: slidesUrl });
  } catch (e) {
    const msg = (e as Error).message;
    console.error('[pdf] slides render failed:', msg);
    const isControlled = msg.startsWith('PDF_NOT_CONFIGURED');
    throw new ApiError(
      'INTERNAL_ERROR',
      'Generowanie PDF jest tymczasowo niedostępne.',
      503,
      isControlled ? { reason: msg } : {},
    );
  }

  const check = checkSlides(rendered.slides, rendered.pages);
  if (!check.ok) {
    console.error('[pdf] slides check failed:', check.reason, check.details.join('; '));
    throw new ApiError(
      'PDF_SLIDES_NOT_SENDABLE',
      check.reason === 'OVERFLOW'
        ? 'Treść nie mieści się na części slajdów. PDF nie został wygenerowany.'
        : 'Nie udało się poprawnie złożyć slajdów w PDF.',
      422,
      { reason: check.reason, slides: check.details },
    );
  }

  // Z await: bez niego zapis ginął po wysłaniu odpowiedzi na Vercelu (licznik pobrań zostawał 0).
  await logPdfEvent(req, offer.id, {
    cacheHit: false,
    bytes: rendered.bytes.byteLength,
    format: 'slides',
    source: req.nextUrl.searchParams.get('src') === 'panel' ? 'panel' : 'link',
  });

  const buf = Buffer.from(rendered.bytes.buffer as ArrayBuffer, rendered.bytes.byteOffset, rendered.bytes.byteLength);
  return new NextResponse(buf, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Length': String(buf.byteLength),
      'Content-Disposition': `inline; filename="${offer.offer_number.replace(/[/\\?#]/g, '_')}_slajdy.pdf"`,
      'Cache-Control': 'no-store, max-age=0',
      'X-Pdf-Format': 'slides',
    },
  });
}

async function logPdfEvent(
  req: NextRequest,
  offerId: string,
  payload: { cacheHit: boolean; bytes: number; format?: 'slides'; source?: 'panel' | 'link' },
): Promise<void> {
  try {
    // PDF pobrany przez zespół (przycisk w panelu albo z podglądu linku) nie
    // jest aktywnością klienta. Wcześniej zapisywał się jako `actor_type =
    // 'client'` także z `src=panel` — w aktywności wyglądało to tak, jakby
    // klient pobierał ofertę.
    if (await isTeamViewer()) return;

    const sb = createAdminClient();
    const { hash, version } = await hashIp(getClientIp(req.headers));
    await sb.from('offer_events').insert({
      offer_id: offerId,
      type: 'pdf_downloaded',
      payload: payload as unknown as Json,
      actor_id: null,
      actor_type: 'client',
      ip_hash: hash,
      ip_salt_version: version,
      user_agent: req.headers.get('user-agent') ?? null,
    });
  } catch (e) {
    console.error('[pdf] event log failed:', (e as Error).message);
  }
}
