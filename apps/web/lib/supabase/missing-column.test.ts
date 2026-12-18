import { describe, expect, it } from 'vitest';
import { isMissingColumn } from './missing-column';

describe('isMissingColumn', () => {
  it('PostgREST PGRST204 i Postgres 42703 z nazwą kolumny', () => {
    expect(
      isMissingColumn(
        { code: 'PGRST204', message: "Could not find the 'scope_variant' column of 'alt_programs' in the schema cache" },
        'scope_variant',
      ),
    ).toBe(true);
    expect(isMissingColumn({ code: '42703', message: 'column "scope_variant" does not exist' }, 'scope_variant')).toBe(true);
  });

  it('inny błąd albo inna kolumna → false', () => {
    expect(isMissingColumn({ code: '23505', message: 'duplicate key scope_variant' }, 'scope_variant')).toBe(false);
    expect(isMissingColumn({ code: 'PGRST204', message: "Could not find the 'url' column" }, 'scope_variant')).toBe(false);
    expect(isMissingColumn(null, 'scope_variant')).toBe(false);
  });
});
