import { describe, expect, it } from 'vitest';
import { expiresAtSchema } from './shared';

describe('expiresAtSchema', () => {
  it('data z przeszłości → czytelny komunikat po polsku', () => {
    const r = expiresAtSchema.safeParse(new Date(Date.now() - 86_400_000).toISOString());
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].message).toContain('Data ważności oferty');
  });

  it('data za tydzień i brak daty (null) przechodzą', () => {
    expect(expiresAtSchema.safeParse(new Date(Date.now() + 7 * 86_400_000).toISOString()).success).toBe(true);
    expect(expiresAtSchema.safeParse(null).success).toBe(true);
  });
});
