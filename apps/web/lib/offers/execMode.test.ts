import { describe, it, expect } from 'vitest';
import { resolveExecMode } from './execMode';

describe('resolveExecMode', () => {
  it('czyta content.execMode', () => {
    expect(resolveExecMode({ execMode: 'later' })).toBe('later');
    expect(resolveExecMode({ execMode: 'included' })).toBe('included');
    expect(resolveExecMode({ execMode: 'separate', execIncluded: true })).toBe('separate');
  });
  it('oferty sprzed zmiany: execIncluded → included, reszta → separate', () => {
    expect(resolveExecMode({ execIncluded: true })).toBe('included');
    expect(resolveExecMode({})).toBe('separate');
    expect(resolveExecMode(null)).toBe('separate');
    expect(resolveExecMode({ execMode: 'cokolwiek' })).toBe('separate');
  });
});
