'use client';

/**
 * „Pobierz PDF” w nagłówku edycji oferty.
 *
 * Zwykły link otwierał endpoint w nowej karcie: przez ~15 s pierwszego renderu
 * nic się nie działo, a przy błędzie (422 slajdy się nie mieszczą, 503 render)
 * karta pokazywała surowy JSON. Tu pobieramy plik w tle: przycisk mówi, że
 * PDF się generuje, a błąd pokazuje komunikatem z serwera.
 *
 * `src=panel` oznacza pobranie w aktywności jako zespołowe; zalogowanego
 * zespołu i tak nie liczymy jako pobrania klienta (isTeamViewer).
 */
import { useState } from 'react';

export default function PdfDownloadButton({
  token,
  offerNumber,
  format,
  draft,
  label,
  suffix,
}: {
  token: string;
  offerNumber: string;
  /** `slides` = PDF 16:9 (dotacja i pożyczka; zakres 2 nie ma slajdów). */
  format?: 'slides';
  /** Wersja robocza — endpoint wymaga wtedy `draft=1` i sesji zespołu. */
  draft: boolean;
  label: string;
  /** Końcówka nazwy pliku; domyślnie `_slajdy` dla slajdów (pożyczka: slajdy są głównym PDF, więc ''). */
  suffix?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setBusy(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ src: 'panel' });
      if (format) qs.set('format', format);
      if (draft) qs.set('draft', '1');
      const res = await fetch(`/api/public/offers/${encodeURIComponent(token)}/pdf?${qs}`);
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        throw new Error(
          json?.error?.message ??
            (res.status === 503 || res.status === 504
              ? 'Generowanie PDF trwało za długo. Spróbuj ponownie za chwilę.'
              : `Nie udało się wygenerować PDF (błąd ${res.status}).`),
        );
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${offerNumber.replace(/[/\\?#]/g, '_')}${suffix ?? (format === 'slides' ? '_slajdy' : '')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start' }}>
      <button type="button" onClick={download} disabled={busy} style={busy ? btnBusy : btn}>
        {busy ? 'Generuję PDF… (do 20 s)' : label}
      </button>
      {error && <span style={errorText}>{error}</span>}
    </span>
  );
}

const btn: React.CSSProperties = {
  background: 'none',
  border: 'none',
  padding: 0,
  font: 'inherit',
  fontSize: 13,
  color: '#c92b3a',
  fontWeight: 600,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};
const btnBusy: React.CSSProperties = { ...btn, color: '#6b7a92', cursor: 'wait' };
const errorText: React.CSSProperties = {
  marginTop: 4,
  fontSize: 11,
  color: '#a3202b',
  maxWidth: 260,
  whiteSpace: 'normal',
};
