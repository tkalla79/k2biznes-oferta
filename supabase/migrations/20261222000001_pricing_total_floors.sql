-- Podłoga kwoty łącznej oferty dotacyjnej (opłata wstępna + success fee).
--
-- Progi wg wysokości dofinansowania, niezależne od segmentów (segment s500k
-- obejmuje granty 0–500 tys., a podłoga zmienia się przy 200 tys.).
-- W progu podłoga ZASTĘPUJE globalne min_sf_amount; poza progami działa
-- min_sf_amount jak dotąd. Rabat obniża podłogę o swoją kwotę.
-- Decyzje: T. Kalla 2026-12. Istniejące oferty mają zamrożony snapshot —
-- migracja ich nie zmienia.
--
-- Uruchomić ręcznie w Supabase (SQL editor). Idempotentna.

alter table pricing_config
  add column if not exists total_floors jsonb not null default '[]'::jsonb;

update pricing_config
set total_floors = '[
  {"fundingMin": 0,      "fundingMax": 200000, "minTotal": 20000, "minTotalExecIncluded": 25000},
  {"fundingMin": 200000, "fundingMax": 500000, "minTotal": 30000, "minTotalExecIncluded": 30000}
]'::jsonb
where id = 'global' and total_floors = '[]'::jsonb;

select id, min_sf_amount, total_floors from pricing_config;
