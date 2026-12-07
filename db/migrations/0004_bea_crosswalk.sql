-- BEA industry codes and how they relate to NAICS.
--
-- BEA publishes its industry accounts at four levels (sector, summary, underlying summary and
-- detail) under its own codes, for example '3361MV' for motor vehicles, bodies and trailers,
-- and parts. BEA states which 2017 NAICS codes each detail industry covers; the links at the
-- other levels, and to NAICS 2022, are derived from that table by the pipeline.
create table bea_industries (
  code         text primary key,
  title        text not null,
  -- When BEA uses one code at several levels (the industry is not subdivided), the broadest is kept.
  level        text not null check (level in ('sector', 'summary', 'underlying_summary', 'detail')),
  parent_code  text references bea_industries (code),
  note         text
);

-- The relation reads from the BEA side: what the BEA industry is, compared with the NAICS code.
--   'equivalent': both cover the same industries. Values can be compared directly.
--   'broader':    the BEA industry covers all of the NAICS code and more. A BEA value is an
--                 upper bound for the NAICS code, not a measure of it.
--   'narrower':   the BEA industry covers only part of the NAICS code.
--   'overlap':    they share some industries and each holds some the other does not.
-- No row means the two have nothing in common.
--
-- The comparison is of classification scope for privately owned establishments. BEA counts
-- government-run schools, hospitals, utilities and transit in its government industries, so a
-- BEA private industry excludes them even where the relation is 'equivalent'.
create table bea_naics (
  bea_code       text not null references bea_industries (code),
  naics_version  integer not null,
  naics_code     text not null,
  relation       text not null check (relation in ('equivalent', 'broader', 'narrower', 'overlap')),
  primary key (bea_code, naics_version, naics_code),
  foreign key (naics_version, naics_code) references naics_codes (version, code)
);
create index bea_naics_by_naics on bea_naics (naics_version, naics_code);

alter table bea_industries enable row level security;
alter table bea_naics      enable row level security;

-- Every BEA series against NAICS 2022. BEA series keys end in the BEA industry code
-- ('T1:A:3361MV'). Aggregates BEA defines outside this table, such as total GDP, have no rows.
create view bea_series_naics_2022 with (security_invoker = true) as
  select s.id as series_id, b.code as bea_code, b.title as bea_title, b.level as bea_level,
         l.naics_code as naics_2022, l.relation
  from series s
  join bea_industries b on b.code = split_part(s.key, ':', 3)
  join bea_naics l on l.bea_code = b.code and l.naics_version = 2022
  where s.dataset_id = 'bea-gdp-by-industry';
