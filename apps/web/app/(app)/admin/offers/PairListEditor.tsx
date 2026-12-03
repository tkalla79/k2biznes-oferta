'use client';

/**
 * Edytor listy par tytuł/opis — pozycje zakresu, kroki procesu, pytania FAQ.
 *
 * Kolejność ma znaczenie (numeracja zakresu, kolejne kroki procesu), stąd
 * przesuwanie w górę i w dół. Pusta lista oznacza tekst domyślny oferty,
 * więc „Wczytaj tekst domyślny" daje punkt startu do poprawek zamiast
 * przepisywania wszystkiego od zera.
 */

export type PairItem = { t: string; d: string };

export default function PairListEditor({
  items,
  onChange,
  firstLabel,
  secondLabel,
  addLabel,
  defaults,
  emptyHint,
}: {
  items: PairItem[];
  onChange: (next: PairItem[]) => void;
  firstLabel: string;
  secondLabel: string;
  addLabel: string;
  /** Tekst, który oferta pokazuje przy pustej liście. */
  defaults: PairItem[];
  emptyHint: string;
}) {
  const set = (i: number, patch: Partial<PairItem>) =>
    onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  return (
    <div>
      {items.length === 0 ? (
        <p style={emptyBox}>{emptyHint}</p>
      ) : (
        <ol style={list}>
          {items.map((it, i) => (
            <li key={i} style={row}>
              <div style={num}>{i + 1}</div>
              <div style={{ display: 'grid', gap: 6, minWidth: 0 }}>
                <input
                  type="text"
                  aria-label={`${firstLabel} ${i + 1}`}
                  placeholder={firstLabel}
                  maxLength={300}
                  value={it.t}
                  onChange={(e) => set(i, { t: e.target.value })}
                  style={input}
                />
                <textarea
                  aria-label={`${secondLabel} ${i + 1}`}
                  placeholder={secondLabel}
                  maxLength={3000}
                  rows={2}
                  value={it.d}
                  onChange={(e) => set(i, { d: e.target.value })}
                  style={{ ...input, resize: 'vertical', lineHeight: 1.5 }}
                />
              </div>
              <div style={tools}>
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} style={btn} title="W górę">
                  ↑
                </button>
                <button
                  type="button"
                  onClick={() => move(i, 1)}
                  disabled={i === items.length - 1}
                  style={btn}
                  title="W dół"
                >
                  ↓
                </button>
                <button
                  type="button"
                  onClick={() => onChange(items.filter((_, j) => j !== i))}
                  style={btn}
                  title="Usuń pozycję"
                >
                  ✕
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}

      <div style={actions}>
        <button type="button" onClick={() => onChange([...items, { t: '', d: '' }])} style={btnAction}>
          + {addLabel}
        </button>
        {items.length === 0 ? (
          <button
            type="button"
            onClick={() => onChange(defaults.map((d) => ({ ...d })))}
            style={btnAction}
          >
            Wczytaj tekst domyślny do edycji
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              if (confirm('Usunąć wszystkie pozycje? Oferta wróci do tekstu domyślnego.')) onChange([]);
            }}
            style={btnAction}
          >
            Wyczyść (wróć do tekstu domyślnego)
          </button>
        )}
      </div>
    </div>
  );
}

const list: React.CSSProperties = { listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 };
const row: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '28px 1fr auto',
  gap: 10,
  alignItems: 'start',
  padding: 10,
  background: '#f7f9fc',
  border: '1px solid #e4e9f2',
  borderRadius: 6,
};
const num: React.CSSProperties = {
  fontWeight: 700,
  color: '#6b7a92',
  fontSize: 13,
  paddingTop: 8,
  textAlign: 'right',
};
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
const tools: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4 };
const btn: React.CSSProperties = {
  padding: '2px 8px',
  fontSize: 13,
  background: '#fff',
  border: '1px solid #e4e9f2',
  color: '#6b7a92',
  borderRadius: 4,
  cursor: 'pointer',
};
const actions: React.CSSProperties = { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 };
const btnAction: React.CSSProperties = {
  padding: '6px 12px',
  fontSize: 13,
  fontWeight: 600,
  background: '#fff',
  border: '1px solid #dbe2ee',
  color: '#1B2A4A',
  borderRadius: 6,
  cursor: 'pointer',
};
const emptyBox: React.CSSProperties = {
  margin: 0,
  padding: '10px 12px',
  fontSize: 13,
  color: '#6b7a92',
  background: '#f7f9fc',
  border: '1px dashed #dbe2ee',
  borderRadius: 6,
  lineHeight: 1.5,
};
