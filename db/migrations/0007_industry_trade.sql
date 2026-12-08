-- Industry series for countries other than the United States, and goods trade between countries.

-- International publishers classify industries by ISIC Rev. 4 (Eurostat's NACE Rev. 2 is the
-- same at the section and division level). A series may carry one ISIC code.
alter table series add column isic_code text references isic_codes (code);
create index series_isic on series (isic_code, country_iso3, dataset_id) where isic_code is not null;

-- Goods trade of a reporting country with each partner, in US dollars, for one year.
-- This is what the reporter declared; the partner's own figures for the same flow usually differ.
create table trade_partners (
  year           integer not null,
  reporter_iso3  text not null references countries (iso3),
  partner_iso3   text not null references countries (iso3),
  flow           text not null check (flow in ('export', 'import')),
  value_usd      numeric not null,
  raw_record_id  bigint not null references raw_records (id),
  primary key (year, reporter_iso3, flow, partner_iso3)
);
create index trade_partners_by_partner on trade_partners (year, partner_iso3, flow);
alter table trade_partners enable row level security;

-- Goods trade of a reporting country with the world, by broad product group.
create table trade_products (
  year           integer not null,
  reporter_iso3  text not null references countries (iso3),
  product_code   text not null,
  product_name   text not null,
  flow           text not null check (flow in ('export', 'import')),
  value_usd      numeric not null,
  raw_record_id  bigint not null references raw_records (id),
  primary key (year, reporter_iso3, flow, product_code)
);
alter table trade_products enable row level security;
