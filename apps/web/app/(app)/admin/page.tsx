/**
 * Admin dashboard — overview + per-consultant + forecast (BACKEND_SPEC.md v1.1.1, sekcja 5.2).
 *
 * Server component — fetch przez service role z gating'iem na auth.is_admin()
 * (RLS blokuje gdy ktoś trafi z anon). UI minimal, bez chart libs.
 */
import Link from 'next/link';
import { fetchOverview, fetchConsultantBreakdown } from '@/lib/stats/overview';
import { fetchForecast } from '@/lib/stats/forecast';
import { fetchPipeline, pipelineFee, type PipelineRow } from '@/lib/stats/pipeline';
import { requireAdmin } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { normalizeOfferKind } from '@/lib/offers/kind';
import SimulatorPanel from './SimulatorPanel';
import { StatusButton } from './offers/StatusChange';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const fmtPLN = (n: number) =>
  n.toLocaleString('pl-PL', { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + ' zł';
const fmtPct = (x: number) => `${(x * 100).toFixed(1)}%`;
const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—';

const KIND_LABEL = { grant: 'Dotacja', loan: 'Pożyczka', exec: 'Realizacja' } as const;
const PENDING_LIMIT = 15;

/** Oferty wysłane i otwarte — najdłużej czekające na decyzję klienta najpierw. */
async function fetchPending() {
  const sb = createAdminClient();
  const { data, count, error } = await sb
    .from('offers')
    .select(
      'id, offer_number, client_name, status, sent_at, last_viewed_at, view_count, expires_at, offer_kind, offered_variants, pricing_snapshot, pricing_override',
      { count: 'exact' },
    )
    .is('deleted_at', null)
    .in('status', ['sent', 'viewed'])
    .order('sent_at', { ascending: true, nullsFirst: false })
    .limit(PENDING_LIMIT);
  if (error) throw new Error(`pending offers query failed: ${error.message}`);
  return { rows: data ?? [], total: count ?? 0 };
}

export default async function AdminDashboard() {
  await requireAdmin();
  const pipeline = await fetchPipeline();
  const [overview, byConsultant, forecast, pending] = await Promise.all([
    fetchOverview(),
    fetchConsultantBreakdown(),
    fetchForecast(12, pipeline.total),
    fetchPending(),
  ]);
  const conversion = overview.conversion.viewed_to_accepted || 0;

  return (
    <main style={{ maxWidth: 1100, margin: '0 auto', padding: 32, fontFamily: 'system-ui, sans-serif' }}>
      <h1 style={{ fontSize: 28, marginBottom: 8 }}>Dashboard</h1>
      <p style={{ color: '#6b7a92', fontSize: 13, marginTop: 0 }}>
        Computed at {new Date(overview.computed_at).toLocaleString('pl-PL')}
      </p>

      <nav style={{ display: 'flex', gap: 16, marginTop: 12, fontSize: 13, flexWrap: 'wrap' }}>
        <Link href="/admin/offers" style={{ color: '#c92b3a', textDecoration: 'none', fontWeight: 600 }}>
          → Oferty
        </Link>
        {/* Pilotaż 2026-07 (#2): katalog „Programy" wygaszony — rekomendowany program
            wybiera się na liście „Inne możliwości wsparcia" w edytorze oferty. */}
        <Link href="/admin/case-studies" style={{ color: '#6b7a92', textDecoration: 'none' }}>
          Case studies
        </Link>
        <Link href="/admin/contact-persons" style={{ color: '#6b7a92', textDecoration: 'none' }}>
          Osoby kontaktowe
        </Link>
        <Link href="/admin/alt-programs" style={{ color: '#6b7a92', textDecoration: 'none' }}>
          Inne możliwości wsparcia
        </Link>
        <Link href="/admin/templates" style={{ color: '#6b7a92', textDecoration: 'none' }}>
          Szablony ofert
        </Link>
        <Link href="/admin/faq" style={{ color: '#6b7a92', textDecoration: 'none' }}>
          FAQ
        </Link>
        <Link href="/admin/pricing" style={{ color: '#6b7a92', textDecoration: 'none' }}>
          Cennik
        </Link>
        <Link href="/admin/users" style={{ color: '#6b7a92', textDecoration: 'none' }}>
          Użytkownicy
        </Link>
        <Link href="/admin/gdpr" style={{ color: '#6b7a92', textDecoration: 'none' }}>
          RODO
        </Link>
        <Link href="/admin/ustawienia" style={{ color: '#6b7a92', textDecoration: 'none' }}>
          Ustawienia
        </Link>
      </nav>

      {/* KPI cards */}
      <section style={grid4}>
        <Card
          title="Aktywne oferty"
          value={String(overview.totals.active)}
          hint="Wysłane i otwarte, bez decyzji klienta."
          href="/admin/offers?status=sent,viewed"
        />
        <Card
          title="Zaakceptowane"
          value={String(overview.totals.closed_won)}
          accent="#1f7a4c"
          hint="Wszystkie zaakceptowane, od początku."
          href="/admin/offers?status=accepted"
        />
        <Card
          title="Pipeline"
          value={fmtPLN(pipeline.total)}
          accent="#c92b3a"
          hint={
            `Szacunkowe wynagrodzenie z ${pipeline.count} ofert w toku, jakby klient zaakceptował je dziś` +
            (pipeline.unpriced > 0 ? ` (${pipeline.unpriced} bez cennika = 0 zł)` : '') +
            '.'
          }
        />
        <Card
          title="Revenue 30d"
          value={fmtPLN(overview.revenue.accepted_fee_last_30d)}
          hint="Kwoty akceptacji z ostatnich 30 dni."
        />
      </section>

      <details style={explainBox}>
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Jak liczone są te wartości</summary>
        <ul style={{ margin: '8px 0 0', paddingLeft: 18, lineHeight: 1.6 }}>
          <li>
            <strong>Pipeline</strong> — każda oferta wysłana lub otwarta liczy się tak, jakby klient
            zaakceptował ją dziś, z cennikiem ręcznym, jeśli jest: dotacja — wynagrodzenie wynikowe
            pierwszego zaproponowanego wariantu; pożyczka — opłata wstępna + wynagrodzenie wynikowe;
            realizacja — stawka miesięczna × miesiące. Teraz: dotacje{' '}
            {fmtPLN(pipeline.byKind.grant.total)} ({pipeline.byKind.grant.count}), pożyczki{' '}
            {fmtPLN(pipeline.byKind.loan.total)} ({pipeline.byKind.loan.count}), realizacje{' '}
            {fmtPLN(pipeline.byKind.exec.total)} ({pipeline.byKind.exec.count}).
          </li>
          <li>
            <strong>Revenue</strong> i baseline prognozy — kwota zapisana przy akceptacji, w tych
            samych jednostkach co pipeline (dotacja bez opłaty wstępnej i części miesięcznej).
          </li>
          <li>
            <strong>Konwersja otwarta → zaakceptowana</strong> — zaakceptowane / (otwarte +
            zaakceptowane + odrzucone), za cały okres. Oferty „otwarte” tylko przez zespół, sprzed
            blokady z listopada 2026, mogą ją zaniżać.
          </li>
          <li>
            <strong>Prognoza</strong> — średni miesięczny revenue z ukończonych miesięcy (do 12
            wstecz) + pipeline × konwersja ({fmtPLN(pipeline.total)} × {fmtPct(conversion)}),
            rozłożone po równo na 3 najbliższe miesiące.
          </li>
          <li>
            Parametrów tego modelu nie ma w panelu. Stawki ofert ustawia{' '}
            <Link href="/admin/pricing" style={{ color: '#c92b3a' }}>Cennik</Link>.
          </li>
        </ul>
      </details>

      {/* Czekają na decyzję — szybka zmiana statusu bez wchodzenia w ofertę */}
      <section style={panel}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
          <h2 style={h2}>Czekają na decyzję</h2>
          {pending.total > pending.rows.length && (
            <Link href="/admin/offers?status=sent,viewed" style={{ fontSize: 13, color: '#c92b3a' }}>
              Wszystkie ({pending.total}) →
            </Link>
          )}
        </div>
        {pending.rows.length === 0 ? (
          <p style={{ color: '#6b7a92', margin: 0 }}>Brak ofert wysłanych bez decyzji.</p>
        ) : (
          <table style={tableFull}>
            <thead>
              <tr style={th}>
                <th style={thCell}>Nr / Klient</th>
                <th style={thCell}>Typ</th>
                <th style={thCell}>Status</th>
                <th style={thCell}>Wysłana</th>
                <th style={thCell}>Ważna do</th>
                <th style={thCellRight}>Szac. wynagrodzenie</th>
                <th style={thCellRight}></th>
              </tr>
            </thead>
            <tbody>
              {pending.rows.map((o) => {
                const fee = pipelineFee(o as PipelineRow);
                const kind = normalizeOfferKind(o.offer_kind);
                return (
                  <tr key={o.id}>
                    <td style={td}>
                      <Link href={`/admin/offers/${o.id}/edit`} style={{ color: '#1B2A4A', fontWeight: 600, textDecoration: 'none' }}>
                        {o.offer_number}
                      </Link>
                      <div style={{ fontSize: 12, color: '#6b7a92' }}>{o.client_name}</div>
                    </td>
                    <td style={tdMuted}>{KIND_LABEL[kind]}</td>
                    <td style={tdMuted}>
                      {o.status === 'viewed' ? `otwarta (${o.view_count}×)` : 'wysłana, nieotwarta'}
                    </td>
                    <td style={tdMuted}>{fmtDate(o.sent_at)}</td>
                    <td style={tdMuted}>{fmtDate(o.expires_at)}</td>
                    <td style={tdRight}>{fee == null ? '—' : fmtPLN(fee)}</td>
                    <td style={{ ...tdRight, whiteSpace: 'nowrap' }}>
                      <StatusButton
                        offerId={o.id}
                        offerNumber={o.offer_number}
                        clientName={o.client_name}
                        status={o.status}
                        expiresAt={o.expires_at}
                        offerKind={kind}
                        offeredVariants={o.offered_variants}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      {/* Konwersja */}
      <section style={panel}>
        <h2 style={h2}>Konwersja</h2>
        <table style={table}>
          <tbody>
            <Row label="sent → viewed" value={fmtPct(overview.conversion.sent_to_viewed)} />
            <Row label="viewed → accepted" value={fmtPct(overview.conversion.viewed_to_accepted)} />
            <Row label="ø czas sent → viewed (h)" value={String(overview.avg_time_hours.sent_to_viewed)} />
            <Row label="ø czas viewed → accepted (h)" value={String(overview.avg_time_hours.viewed_to_accepted)} />
          </tbody>
        </table>
      </section>

      {/* Per-consultant */}
      <section style={panel}>
        <h2 style={h2}>Konsultanci</h2>
        {byConsultant.length === 0 ? (
          <p style={{ color: '#6b7a92' }}>Brak danych.</p>
        ) : (
          <table style={tableFull}>
            <thead>
              <tr style={th}>
                <th style={thCell}>Imię</th>
                <th style={thCell}>Email</th>
                <th style={thCellRight}>Ofert</th>
                <th style={thCellRight}>Aktywne</th>
                <th style={thCellRight}>Accepted</th>
                <th style={thCellRight}>Rejected</th>
                <th style={thCellRight}>Revenue</th>
              </tr>
            </thead>
            <tbody>
              {byConsultant.map((c) => (
                <tr key={c.consultant_id}>
                  <td style={td}>{c.full_name ?? '—'}</td>
                  <td style={tdMuted}>{c.email ?? '—'}</td>
                  <td style={tdRight}>{c.total}</td>
                  <td style={tdRight}>{c.active}</td>
                  <td style={{ ...tdRight, color: '#1f7a4c' }}>{c.accepted}</td>
                  <td style={{ ...tdRight, color: '#8a5a00' }}>{c.rejected}</td>
                  <td style={tdRight}>{fmtPLN(c.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* Forecast */}
      <section style={panel}>
        <h2 style={h2}>Prognoza 12 miesięcy</h2>
        <p style={{ fontSize: 13, color: '#6b7a92', marginTop: 0 }}>
          Baseline: ø {forecast.baseline.avg_monthly_accepted} accepted/mies., {fmtPLN(forecast.baseline.avg_monthly_revenue)}
          /mies. (z {forecast.baseline.months_used} miesięcy historii). Pending uplift rozłożony na 3 najbliższe miesiące.
        </p>
        <table style={tableFull}>
          <thead>
            <tr style={th}>
              <th style={thCell}>Miesiąc</th>
              <th style={thCellRight}>Expected accepted</th>
              <th style={thCellRight}>Expected revenue</th>
              <th style={thCellRight}>z czego pending uplift</th>
            </tr>
          </thead>
          <tbody>
            {forecast.forecast.map((f) => (
              <tr key={f.month}>
                <td style={td}>{f.month}</td>
                <td style={tdRight}>{f.expected_accepted}</td>
                <td style={tdRight}>{fmtPLN(f.expected_revenue)}</td>
                <td style={{ ...tdRight, color: '#6b7a92' }}>
                  {f.pipeline_pending_revenue > 0 ? fmtPLN(f.pipeline_pending_revenue) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Simulator */}
      <section style={panel}>
        <h2 style={h2}>Symulator EV</h2>
        <SimulatorPanel />
      </section>
    </main>
  );
}

// -----------------------------------------------------------------------------
// Helpery / styles
// -----------------------------------------------------------------------------

function Card({
  title,
  value,
  accent,
  hint,
  href,
}: {
  title: string;
  value: string;
  accent?: string;
  hint?: string;
  /** Karta jako link do przefiltrowanej listy ofert. */
  href?: string;
}) {
  const body = (
    <>
      <div style={{ fontSize: 12, color: '#6b7a92', textTransform: 'uppercase', letterSpacing: 1 }}>{title}</div>
      <div style={{ fontSize: 28, fontWeight: 600, color: accent ?? '#1B2A4A', marginTop: 4 }}>{value}</div>
      {hint && <div style={{ fontSize: 12, color: '#6b7a92', marginTop: 6, lineHeight: 1.4 }}>{hint}</div>}
    </>
  );
  return href ? (
    <Link href={href} style={{ ...card, display: 'block', textDecoration: 'none' }}>
      {body}
    </Link>
  ) : (
    <div style={card}>{body}</div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <tr>
      <td style={{ padding: '6px 0', color: '#6b7a92', borderBottom: '1px solid #eef1f7', width: 280 }}>{label}</td>
      <td style={{ padding: '6px 0', textAlign: 'right', borderBottom: '1px solid #eef1f7', fontWeight: 500 }}>{value}</td>
    </tr>
  );
}

const grid4: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
  gap: 12,
  margin: '24px 0',
};
const card: React.CSSProperties = {
  background: '#fff',
  border: '1px solid #e4e9f2',
  borderRadius: 8,
  padding: '16px 20px',
};
const panel: React.CSSProperties = {
  background: '#fff',
  border: '1px solid #e4e9f2',
  borderRadius: 8,
  padding: 20,
  marginTop: 24,
};
const explainBox: React.CSSProperties = {
  background: '#f8f9fc',
  border: '1px solid #e4e9f2',
  borderRadius: 8,
  padding: '12px 16px',
  fontSize: 13,
  color: '#3d4a63',
};
const h2: React.CSSProperties = { fontSize: 18, marginTop: 0, marginBottom: 12 };
const table: React.CSSProperties = { width: '100%', borderCollapse: 'collapse', fontSize: 14 };
const tableFull: React.CSSProperties = { width: '100%', borderCollapse: 'collapse', fontSize: 14 };
const th: React.CSSProperties = { borderBottom: '2px solid #e4e9f2' };
const thCell: React.CSSProperties = { textAlign: 'left', padding: '8px 0', fontWeight: 600, fontSize: 12, color: '#6b7a92', textTransform: 'uppercase' };
const thCellRight: React.CSSProperties = { ...thCell, textAlign: 'right' };
const td: React.CSSProperties = { padding: '8px 0', borderBottom: '1px solid #eef1f7' };
const tdRight: React.CSSProperties = { ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' };
const tdMuted: React.CSSProperties = { ...td, color: '#6b7a92' };
