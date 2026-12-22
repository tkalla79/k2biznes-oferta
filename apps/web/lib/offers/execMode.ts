/**
 * Tryb obsługi i rozliczania projektu w ofercie dotacyjnej (`content.execMode`).
 *
 * - `included` — rozliczanie w cenie oferty (dawniej `content.execIncluded`).
 *   Nagłówek mówi o przygotowaniu ORAZ obsłudze, a podłoga kwoty łącznej
 *   bierze wartość „z rozliczaniem w cenie".
 * - `separate` — osobna, opcjonalna usługa ze stawką miesięczną (zachowanie
 *   wszystkich ofert sprzed 2026-12).
 * - `later` — opcja do uzgodnienia później: kafelek bez kwoty, tylko tekst.
 *   Domyślne dla nowych ofert (decyzja T. Kalla 2026-12).
 *
 * Stawka miesięczna nigdy nie wchodzi do sumy wariantu (total = base + SF).
 */
export type ExecMode = 'included' | 'separate' | 'later';

export const EXEC_MODES: readonly ExecMode[] = ['included', 'separate', 'later'];

/** Domyślny tryb nowej oferty. */
export const DEFAULT_EXEC_MODE: ExecMode = 'later';

/** Tekst zamiast kwoty w trybie `later`. */
export const EXEC_LATER_LABEL = 'do uzgodnienia';

/**
 * Tryb z treści oferty. Oferty sprzed 2026-12 nie mają `execMode`: z
 * `execIncluded: true` → `included`, w pozostałych → `separate` (tak, jak je
 * klient dotąd widział).
 */
export function resolveExecMode(content: unknown): ExecMode {
  const c = (content && typeof content === 'object' ? content : {}) as Record<string, unknown>;
  if (typeof c.execMode === 'string' && (EXEC_MODES as readonly string[]).includes(c.execMode)) {
    return c.execMode as ExecMode;
  }
  return c.execIncluded === true ? 'included' : 'separate';
}
