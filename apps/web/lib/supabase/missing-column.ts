/**
 * Czy błąd Supabase/PostgREST oznacza brak kolumny w tabeli?
 *
 * Migracje bazy nie są wdrażane razem z kodem (Vercel wdraża tylko aplikację),
 * więc kod może trafić na produkcję przed migracją. Tak było z kolumną
 * `alt_programs.scope_variant` (migracja 20261020000001): każdy zapis w bibliotece
 * „Inne możliwości wsparcia” kończył się czerwonym błędem — zmiana terminu
 * naboru i dodanie programu (zgłoszenie M. Półtoraka 2026-12-18).
 *
 * PostgREST zwraca PGRST204 („Could not find the 'x' column … in the schema
 * cache”), a Postgres 42703 („column x does not exist”).
 */
export function isMissingColumn(
  error: { code?: string | null; message?: string | null } | null | undefined,
  column: string,
): boolean {
  if (!error) return false;
  if (error.code !== 'PGRST204' && error.code !== '42703') return false;
  return (error.message ?? '').includes(column);
}
