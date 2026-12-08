-- Countries, the international industry classification, and country-level series.

-- Countries and country groups, as published by the World Bank. Groups (regions, income
-- groups, the world) are kept in the same table and flagged, because publishers report
-- series for them under the same kind of code.
create table countries (
  iso3          text primary key,
  iso2          text,
  name          text not null,
  region        text,
  income_group  text,
  is_aggregate  boolean not null default false,
  latitude      numeric,
  longitude     numeric
);
create unique index countries_iso2 on countries (iso2) where iso2 is not null;
alter table countries enable row level security;

-- A series is either about one country (or country group) or has no country at all.
alter table series add column country_iso3 text references countries (iso3);
create index series_country on series (country_iso3, dataset_id, measure);
create index series_measure on series (dataset_id, measure);

-- ISIC Rev. 4, the United Nations classification that international publishers use.
-- Levels: 1 section (a letter), 2 division, 3 group, 4 class.
create table isic_codes (
  code         text primary key,
  title        text not null,
  level        integer not null check (level between 1 and 4),
  parent_code  text references isic_codes (code)
);
alter table isic_codes enable row level security;

-- The U.S. Census Bureau's concordance between 6-digit NAICS 2022 and ISIC Rev. 4. The ISIC
-- side is a class or, where NAICS is coarser, a group. The two flags are the publisher's:
-- when one is set, only part of that industry belongs to the link, so values cannot be
-- carried across it without knowing how the industry divides.
create table naics_isic (
  naics_version  integer not null,
  naics_code     text not null,
  isic_code      text not null references isic_codes (code),
  part_of_naics  boolean not null,
  part_of_isic   boolean not null,
  note           text,
  primary key (naics_version, naics_code, isic_code),
  foreign key (naics_version, naics_code) references naics_codes (version, code)
);
create index naics_isic_by_isic on naics_isic (isic_code);
alter table naics_isic enable row level security;

-- The latest value of every country-level series, with the value one period earlier. Used
-- by the world views, which compare many countries on one measure.
create view country_latest with (security_invoker = true) as
  select s.dataset_id, s.measure, s.country_iso3, s.unit, s.frequency, s.id as series_id,
         l.period_start, l.value, l.status_code, l.vintage, l.release_date, l.vintage_count,
         row_number() over (partition by s.id order by l.period_start desc) as recency
  from series s
  join latest_observations l on l.series_id = s.id
  where s.country_iso3 is not null;
