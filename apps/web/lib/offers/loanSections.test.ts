import { describe, expect, it } from 'vitest';
import { resolveLoanSections } from './loanSections';

describe('resolveLoanSections', () => {
  it('brak pól = wszystko domyślne (istniejące oferty bez zmian)', () => {
    expect(resolveLoanSections({})).toEqual({
      scope: { title: null, intro: null, items: null },
      process: null,
      faq: null,
    });
    expect(resolveLoanSections(null).process).toBeNull();
  });

  it('czyta nadpisania', () => {
    const r = resolveLoanSections({
      loanScope: {
        title: 'Mapa drogowa i wniosek',
        intro: 'Zakres dla FENG.01.02.',
        items: [{ t: 'Audyt GOZ', d: 'Przygotowanie audytu.' }],
      },
      loanProcess: [{ t: 'Weryfikacja Eksperta PARP', d: 'Ocena Mapy.' }],
      loanFaq: [{ q: 'Co to Warunkowa Dotacja?', a: 'Część pożyczki umarzana.' }],
    });
    expect(r.scope).toEqual({
      title: 'Mapa drogowa i wniosek',
      intro: 'Zakres dla FENG.01.02.',
      items: [{ t: 'Audyt GOZ', d: 'Przygotowanie audytu.' }],
    });
    expect(r.process).toEqual([{ t: 'Weryfikacja Eksperta PARP', d: 'Ocena Mapy.' }]);
    expect(r.faq).toEqual([{ q: 'Co to Warunkowa Dotacja?', a: 'Część pożyczki umarzana.' }]);
  });

  it('puste pozycje i pusta lista = domyślne, nie pusta sekcja', () => {
    const r = resolveLoanSections({
      loanScope: { title: '  ', items: [{ t: '', d: 'bez tytułu' }] },
      loanProcess: [],
      loanFaq: [{ q: '   ', a: 'x' }],
    });
    expect(r.scope).toEqual({ title: null, intro: null, items: null });
    expect(r.process).toBeNull();
    expect(r.faq).toBeNull();
  });

  it('śmieci w jsonb nie wywracają renderu', () => {
    const r = resolveLoanSections({
      loanScope: 'tekst zamiast obiektu',
      loanProcess: [null, 7, { t: 42, d: null }, { t: 'Krok', d: 7 }],
      loanFaq: { q: 'nie tablica' },
    });
    expect(r.scope.items).toBeNull();
    expect(r.process).toEqual([{ t: 'Krok', d: '' }]);
    expect(r.faq).toBeNull();
  });
});
