'use client';

/**
 * Ręczna zmiana statusu oferty (admin+): okno z formularzem i przycisk, który
 * je otwiera. Używane w widoku oferty, na liście ofert i na dashboardzie.
 *
 * Przejścia i ich skutki liczy `lib/offers/statusChange.ts` — ta sama funkcja
 * co na serwerze, więc okno pokazuje dokładnie to, co się stanie. Akceptacja i
 * odmowa idą przez `POST /api/offers/:id/decision`, reszta przez `/status`.
 */
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { Database } from '@k2/database/types';
import {
  allTargetsFrom,
  planStatusChange,
  type DecisionTarget,
  type ManualStatusTarget,
} from '@/lib/offers/statusChange';

type OfferStatus = Database['public']['Enums']['offer_status'];
type Variant = 'I' | 'II' | 'III' | 'IV';

export type StatusTarget = {
  offerId: string;
  offerNumber: string;
  clientName: string;
  status: OfferStatus;
  expiresAt: string | null;
  offerKind: 'grant' | 'loan' | 'exec';
  offeredVariants: Variant[];
};

/**
 * Kompaktowy przycisk „Status ▾” do wiersza tabeli. Po zapisie odświeża
 * stronę; komunikat pokazuje pod przyciskiem.
 */
export function StatusButton(props: StatusTarget) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  if (allTargetsFrom(props.status).length === 0) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setMsg(null);
          setOpen(true);
        }}
        style={btnRow}
        title="Zmień status: decyzja klienta poza ofertą, cofnięcie decyzji, zamknięcie lub wznowienie oferty"
      >
        Status ▾
      </button>
      {msg && <div style={okInline}>{msg}</div>}
      {open && (
        <StatusDialog
          {...props}
          onClose={() => setOpen(false)}
          onSaved={(text) => {
            setOpen(false);
            setMsg(text);
            startTransition(() => router.refresh());
          }}
        />
      )}
    </>
  );
}

// -----------------------------------------------------------------------------
// StatusDialog — ręczna zmiana statusu (w tym decyzja klienta spoza systemu)
// -----------------------------------------------------------------------------

const CHANNELS = [
  { v: 'email', label: 'E-mail' },
  { v: 'phone', label: 'Telefon' },
  { v: 'meeting', label: 'Spotkanie' },
  { v: 'other', label: 'Inny' },
] as const;

const STATUS_LABELS: Record<ManualStatusTarget | DecisionTarget, string> = {
  accepted: 'Zaakceptowana — klient potwierdził poza ofertą',
  rejected: 'Odrzucona — klient odmówił poza ofertą',
  sent: 'Wysłana — klient jeszcze nie otworzył',
  viewed: 'Obejrzana — otwarta, bez decyzji',
  expired: 'Wygasła — zamknij ofertę',
};

const isDecision = (t: string): t is DecisionTarget => t === 'accepted' || t === 'rejected';

export function StatusDialog({
  offerId,
  offerNumber,
  clientName,
  status,
  expiresAt,
  offerKind,
  offeredVariants,
  onClose,
  onSaved,
}: {
  offerId: string;
  offerNumber: string;
  clientName: string;
  status: OfferStatus;
  expiresAt: string | null;
  offerKind: 'grant' | 'loan' | 'exec';
  offeredVariants: Array<'I' | 'II' | 'III' | 'IV'>;
  onClose: () => void;
  onSaved: (text: string) => void;
}) {
  const targets = allTargetsFrom(status);
  const [target, setTarget] = useState<ManualStatusTarget | DecisionTarget>(targets[0]);
  const needsVariant = offerKind === 'grant';
  const [channel, setChannel] = useState<(typeof CHANNELS)[number]['v']>('email');
  const [confirmedBy, setConfirmedBy] = useState(clientName);
  const [variant, setVariant] = useState<'I' | 'II' | 'III' | 'IV' | ''>(
    offeredVariants.length === 1 ? offeredVariants[0] : '',
  );
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Skutki przejścia liczone tą samą funkcją co na serwerze — dialog pokazuje
  // dokładnie to, co się stanie, zanim admin kliknie.
  const plan = isDecision(target)
    ? null
    : planStatusChange({ from: status, to: target, expiresAt });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (isDecision(target)) {
      if (!confirmedBy.trim()) {
        setError('Podaj, kto po stronie klienta przekazał decyzję.');
        return;
      }
      if (target === 'accepted' && needsVariant && !variant) {
        setError('Wskaż wariant, który klient wybrał.');
        return;
      }
    } else if (note.trim().length < 3) {
      setError('Podaj powód zmiany statusu — to jedyny ślad, dlaczego status jest ręczny.');
      return;
    }

    setBusy(true);
    try {
      const res = isDecision(target)
        ? await fetch(`/api/offers/${offerId}/decision`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              decision: target,
              channel,
              confirmedBy: confirmedBy.trim(),
              ...(target === 'accepted' && needsVariant ? { variant } : {}),
              ...(note.trim() ? { note: note.trim() } : {}),
            }),
          })
        : await fetch(`/api/offers/${offerId}/status`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ to: target, reason: note.trim() }),
          });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? 'Zmiana statusu nie powiodła się.');
      onSaved(
        target === 'accepted'
          ? `Oferta ${offerNumber} oznaczona jako zaakceptowana${
              json?.data?.variant ? ` (wariant ${json.data.variant})` : ''
            }.`
          : target === 'rejected'
            ? `Oferta ${offerNumber} oznaczona jako odrzucona.`
            : `Status oferty ${offerNumber}: ${STATUS_LABELS[target].split(' — ')[0].toLowerCase()}.`,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={overlay} onClick={onClose}>
      <div style={modal} onClick={(e) => e.stopPropagation()}>
        <header style={modalHeader}>
          <h3 style={{ margin: 0, fontSize: 18 }}>Zmiana statusu — {offerNumber}</h3>
          <button type="button" onClick={onClose} style={closeBtn} aria-label="Zamknij">
            ×
          </button>
        </header>

        <form onSubmit={submit} style={{ display: 'grid', gap: 12 }}>
          <Field label="Nowy status">
            <select
              value={target}
              onChange={(e) => setTarget(e.target.value as ManualStatusTarget | DecisionTarget)}
              style={input}
            >
              {targets.map((t) => (
                <option key={t} value={t}>
                  {STATUS_LABELS[t]}
                </option>
              ))}
            </select>
          </Field>

          {isDecision(target) ? (
            <>
              <p style={{ fontSize: 13, color: '#6b7a92', margin: 0 }}>
                Dla decyzji przekazanej poza ofertą — mailem, telefonicznie albo na spotkaniu.
                Zapis ustawia status, wariant i kwotę wynagrodzenia dokładnie tak, jak zrobiłby to
                formularz klienta.
              </p>

              {target === 'accepted' && needsVariant && (
                <Field label="Wybrany wariant *">
                  <select
                    value={variant}
                    onChange={(e) => setVariant(e.target.value as typeof variant)}
                    style={input}
                  >
                    <option value="">— wybierz —</option>
                    {offeredVariants.map((v) => (
                      <option key={v} value={v}>
                        Wariant {v}
                      </option>
                    ))}
                  </select>
                </Field>
              )}

              <Field label="Kanał">
                <select
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as typeof channel)}
                  style={input}
                >
                  {CHANNELS.map((c) => (
                    <option key={c.v} value={c.v}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Kto przekazał decyzję *">
                <input
                  type="text"
                  maxLength={200}
                  value={confirmedBy}
                  onChange={(e) => setConfirmedBy(e.target.value)}
                  placeholder="Imię i nazwisko albo rola osoby po stronie klienta"
                  style={input}
                />
              </Field>

              <Field label={target === 'accepted' ? 'Notatka' : 'Powód odmowy'}>
                <textarea
                  maxLength={2000}
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="np. cytat z maila, data i godzina rozmowy"
                  style={{ ...input, lineHeight: 1.5, resize: 'vertical' }}
                />
              </Field>

              <p style={noticeBox}>
                Zgoda RODO zostaje pusta — klient nie zaakceptował klauzuli w systemie i nie
                wpisujemy jej za niego. Jeśli zgoda jest potrzebna, zbierz ją osobno.
              </p>
            </>
          ) : (
            <>
              {plan && plan.effects.length > 0 && (
                <ul style={{ ...noticeBox, paddingLeft: 26 }}>
                  {plan.effects.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              )}
              {(status === 'accepted' || status === 'rejected') && (
                <p style={noticeBox}>
                  CRM nie dostaje informacji o cofnięciu decyzji — jeśli deal był już oznaczony,
                  popraw go tam ręcznie.
                </p>
              )}
              <Field label="Powód zmiany *">
                <textarea
                  maxLength={1000}
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="np. ofertę otworzył ktoś z zespołu, nie klient"
                  style={{ ...input, lineHeight: 1.5, resize: 'vertical' }}
                />
              </Field>
            </>
          )}

          {error && <div style={errBox}>{error}</div>}

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" onClick={onClose} style={btnSecondary} disabled={busy}>
              Anuluj
            </button>
            <button type="submit" style={btnPrimary} disabled={busy}>
              {busy ? 'Zapisuję…' : 'Zmień status'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

const noticeBox: React.CSSProperties = {
  fontSize: 12,
  color: '#8a6d1f',
  background: '#fff8e6',
  border: '1px solid #f0e0b0',
  borderRadius: 6,
  padding: '8px 10px',
  margin: 0,
  lineHeight: 1.5,
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'block' }}>
      <div style={{ fontSize: 12, color: '#6b7a92', marginBottom: 4 }}>{label}</div>
      {children}
    </label>
  );
}

const btnBase: React.CSSProperties = {
  padding: '10px 16px',
  fontSize: 14,
  fontWeight: 600,
  border: 'none',
  borderRadius: 6,
  cursor: 'pointer',
};
const btnPrimary: React.CSSProperties = { ...btnBase, background: '#c92b3a', color: '#fff' };
const btnSecondary: React.CSSProperties = {
  ...btnBase,
  background: '#fff',
  color: '#1B2A4A',
  border: '1px solid #e4e9f2',
};
// Rozmiar jak „Usuń” w wierszu listy (OfferRowActions).
const btnRow: React.CSSProperties = {
  display: 'inline-block',
  padding: '5px 10px',
  fontSize: 12,
  fontWeight: 600,
  lineHeight: 1.2,
  borderRadius: 6,
  cursor: 'pointer',
  border: '1px solid #e4e9f2',
  background: '#fff',
  color: '#1B2A4A',
  whiteSpace: 'nowrap',
};
const okInline: React.CSSProperties = {
  marginTop: 4,
  fontSize: 11,
  color: '#1f7a4c',
  maxWidth: 220,
  whiteSpace: 'normal',
};
const errBox: React.CSSProperties = {
  padding: 10,
  background: '#fae8ea',
  border: '1px solid #c92b3a',
  borderRadius: 6,
  color: '#c92b3a',
  fontSize: 13,
};
const overlay: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(27, 42, 74, 0.5)',
  display: 'grid',
  placeItems: 'center',
  padding: 20,
  zIndex: 1000,
};
const modal: React.CSSProperties = {
  background: '#fff',
  borderRadius: 8,
  padding: 24,
  width: '100%',
  maxWidth: 520,
  maxHeight: '90vh',
  overflow: 'auto',
  boxShadow: '0 10px 40px rgba(0,0,0,0.2)',
  textAlign: 'left',
  whiteSpace: 'normal',
};
const modalHeader: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  marginBottom: 16,
};
const closeBtn: React.CSSProperties = {
  background: 'none',
  border: 'none',
  fontSize: 28,
  cursor: 'pointer',
  color: '#6b7a92',
  lineHeight: 1,
  padding: 0,
};
const input: React.CSSProperties = {
  width: '100%',
  padding: '8px 10px',
  fontSize: 14,
  border: '1px solid #e4e9f2',
  borderRadius: 4,
  fontFamily: 'inherit',
  boxSizing: 'border-box',
};
