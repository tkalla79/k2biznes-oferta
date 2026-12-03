/**
 * Treść sekcji 03 (Zakres), 05 (Proces) i 07 (FAQ) nadpisywana per oferta —
 * tylko oferta pożyczkowa.
 *
 * Domyślne teksty w `staticContent.ts` są ogólne dla pożyczek i dla części
 * produktów są nietrafne. Pożyczka FENG.01.02 (PARP) ma po drodze Mapę
 * drogową / Audyt GOZ, weryfikację Eksperta PARP i Warunkową Dotację, a
 * domyślny zakres mówi o „analizie zdolności pożyczkowej", proces kończy się
 * „wnioskiem o pożyczkę", a FAQ obiecuje decyzję „szybszą niż w konkursach
 * dotacyjnych". Oferta pokazywała klientowi opis innej usługi niż ta, którą
 * sprzedajemy.
 *
 * Reguła dla każdej sekcji ta sama: puste albo brak pola → tekst domyślny,
 * więc istniejące oferty wyglądają jak dotąd. `content` to jsonb bez
 * gwarancji kształtu (wchodzi też z szablonów i Studio), dlatego każdą
 * pozycję zawężamy, a pustą wycinamy.
 */

export type LoanScopeItem = { t: string; d: string };
export type LoanFaqItem = { q: string; a: string };

export type LoanSections = {
  scope: {
    /** Tytuł bloku zakresu; `null` = domyślny. */
    title: string | null;
    /** Zdanie pod tytułem; `null` = domyślne. */
    intro: string | null;
    /** Pozycje zakresu; `null` = domyślna lista. */
    items: LoanScopeItem[] | null;
  };
  /** Kroki procesu; `null` = domyślne. */
  process: LoanScopeItem[] | null;
  /** Pytania i odpowiedzi; `null` = domyślne (zestaw z panelu albo wbudowany). */
  faq: LoanFaqItem[] | null;
};

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function pairs<K1 extends string, K2 extends string>(
  raw: unknown,
  k1: K1,
  k2: K2,
): Array<Record<K1 | K2, string>> | null {
  if (!Array.isArray(raw)) return null;
  const out = raw
    .filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null)
    .map((x) => ({ [k1]: str(x[k1]), [k2]: str(x[k2]) }) as Record<K1 | K2, string>)
    // Pozycja bez tytułu nie ma czego pokazać w akordeonie/osi — wycinamy.
    .filter((x) => x[k1] !== '');
  return out.length > 0 ? out : null;
}

export function resolveLoanSections(content: unknown): LoanSections {
  const c = (content ?? {}) as Record<string, unknown>;
  const scope = (c.loanScope ?? {}) as Record<string, unknown>;
  return {
    scope: {
      title: str(scope.title) || null,
      intro: str(scope.intro) || null,
      items: pairs(scope.items, 't', 'd'),
    },
    process: pairs(c.loanProcess, 't', 'd'),
    faq: pairs(c.loanFaq, 'q', 'a'),
  };
}
