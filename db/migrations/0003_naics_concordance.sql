-- Links NAICS codes across versions, so data a publisher codes in an older NAICS can be read
-- against the 2022 codes the industry mapping uses.
--
-- 'equivalent': the two codes cover exactly the same set of activities (often with the same
--   code, sometimes renumbered). Values can be compared directly.
-- 'partial': the codes overlap, but one holds activity the other does not. Values measure a
--   different set of businesses and must not be presented as the same series.
-- Rows exist at every level, 2-digit sector to 6-digit industry. Levels above 6 digits are
-- derived from the official 6-digit concordance by the pipeline.
create table naics_concordance (
  from_version  integer not null,
  from_code     text not null,
  to_version    integer not null,
  to_code       text not null,
  relation      text not null check (relation in ('equivalent', 'partial')),
  primary key (from_version, from_code, to_version, to_code),
  foreign key (from_version, from_code) references naics_codes (version, code),
  foreign key (to_version, to_code) references naics_codes (version, code)
);
create index naics_concordance_to on naics_concordance (to_version, to_code);
alter table naics_concordance enable row level security;

-- Every NAICS-coded series against NAICS 2022. A series already in 2022 maps to itself; an
-- older one appears once per 2022 code it touches, with the relation saying how far to trust it.
create view series_naics_2022 with (security_invoker = true) as
  select s.id as series_id, s.naics_code as naics_2022, s.naics_version as source_version,
         s.naics_code as source_code, 'equivalent'::text as relation
  from series s where s.naics_version = 2022
  union all
  select s.id, c.to_code, s.naics_version, s.naics_code, c.relation
  from series s
  join naics_concordance c
    on c.from_version = s.naics_version and c.from_code = s.naics_code and c.to_version = 2022
  where s.naics_version <> 2022;
