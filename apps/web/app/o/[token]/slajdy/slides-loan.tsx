/**
 * Slajdy oferty pożyczkowej (offer_kind='loan') — te, których treść różni się od
 * dotacji: 02 (produkt i warunki finansowania) i 04 (cennik: opłata wstępna +
 * wynagrodzenie wynikowe). Reszta slajdów (okładka, 01, 03, 04b, 04c, 05, 06, 07, 08)
 * jest wspólna z dotacją, tylko z treścią pożyczki (page.tsx).
 *
 * Uwaga T. Kalla 2026-12-08: PDF pożyczki w układzie slajdów, jak w dotacjach —
 * spójna czcionka, sekcje niedzielone między strony, kontrola mieszczenia (checkSlides).
 */
import Slide, { SlideHead } from './Slide';
import { fmt } from './slides';

type Footer = { no: string; footer: string };

/** Warunek krótki (kwota, „2%”, „10 mies.”) — dużym szeryfem; dłuższy opis — krojem tekstowym. */
export const LOAN_TERM_SHORT_MAX = 24;

export type LoanProductData = {
  productLabel: string;
  terms: Array<{ label: string; value: string }>;
};

export function LoanProductSlide({ no, footer, d }: Footer & { d: LoanProductData }) {
  return (
    <Slide no={no} footerLabel={footer}>
      <SlideHead kicker="02 · PROPONOWANE ROZWIĄZANIE" big>
        Rekomendujemy
      </SlideHead>
      <div className="sl-prog">{d.productLabel}</div>
      <article className="sl-card sl-loan-card">
        <div className="sl-card-top">
          <span className="sl-badge">REKOMENDOWANY</span>
          <span className="sl-card-prog">Finansowanie zwrotne</span>
        </div>
        {d.terms.length > 0 && (
          <dl className="sl-loan-terms">
            {d.terms.map((t) => (
              <div key={t.label}>
                <dt className="sl-label">{t.label.toUpperCase()}</dt>
                <dd className={t.value.trim().length <= LOAN_TERM_SHORT_MAX ? 'sl-term-short' : 'sl-term-long'}>
                  {t.value}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </article>
    </Slide>
  );
}

export type LoanPricingData = {
  lead: string;
  loanAmount: number;
  baseFee: number;
  sfAmount: number;
  total: number;
  /** Opis pod wynagrodzeniem wynikowym (`resolveLoanSfNote`); '' = bez opisu. */
  sfNote: string;
  /** Zdanie o podstawie naliczenia — tylko gdy oferta nie podała własnej (jak w LoanPricing). */
  basisNote: string | null;
};

export function LoanPricingSlide({ no, footer, d }: Footer & { d: LoanPricingData }) {
  return (
    <Slide no={no} footerLabel={footer}>
      <div className="sl-pricing">
        <div className="sl-aside">
          <div className="sl-kicker">
            <span className="sl-rule" />
            04 · MODEL WYNAGRODZENIA
          </div>
          <h2 className="sl-title">
            Partnerski model: <em>success fee</em>
          </h2>
          <p className="sl-lead">{d.lead}</p>
          <div className="sl-assume">
            <span className="sl-label">ZAŁOŻENIA OFERTY</span>
            <div>
              <div>Wnioskowana kwota pożyczki</div>
              <div>{fmt(d.loanAmount)}</div>
            </div>
          </div>
        </div>
        <div className="sl-main">
          <div className="sl-loan-fee">
            <div className="sl-loan-row">
              <div>
                <strong>Opłata wstępna</strong>
                <span>jednorazowo, po podpisaniu umowy o współpracy</span>
              </div>
              <b>{fmt(d.baseFee)}</b>
            </div>
            <div className="sl-loan-row">
              <div>
                <strong>Wynagrodzenie wynikowe</strong>
                {d.sfNote !== '' && <span>{d.sfNote}</span>}
              </div>
              <b>{fmt(d.sfAmount)}</b>
            </div>
            <div className="sl-loan-row sl-loan-total">
              <div>
                <strong>Razem (szacunkowo)</strong>
                <span>przy pożyczce {fmt(d.loanAmount)}</span>
              </div>
              <b>{fmt(d.total)}</b>
            </div>
          </div>
          <p className="sl-vat">
            Wszystkie kwoty są kwotami netto, do faktur zostanie doliczony podatek VAT (23%).
            {d.basisNote ? ` ${d.basisNote}` : ''}
          </p>
        </div>
      </div>
    </Slide>
  );
}
