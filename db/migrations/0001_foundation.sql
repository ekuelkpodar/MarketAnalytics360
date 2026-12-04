-- Phase 1 foundation: source registry, observation model with vintages, taxonomy, audit log.
-- Layers: bronze = raw_records (immutable source payloads); silver = series + observations;
-- gold = the views at the bottom.

create table sources (
  id               text primary key,
  name             text not null,
  publisher        text not null,
  url              text not null,
  access_method    text not null,
  requires_key     boolean not null,
  cost             text not null,
  coverage         text not null,
  license          text not null,
  -- 'allowed' | 'restricted' | 'review': whether values may be shown to customers.
  redistribution   text not null check (redistribution in ('allowed', 'restricted', 'review')),
  attribution      text not null,
  notes            text,
  -- 'active' sources have a working ingestion job; 'planned' are registered only.
  status           text not null check (status in ('active', 'planned'))
);

create table datasets (
  id                text primary key,
  source_id         text not null references sources(id),
  name              text not null,
  description       text not null,
  refresh_cadence   text not null,
  -- A dataset is flagged stale when its last successful ingestion is older than this.
  stale_after_days  integer not null check (stale_after_days > 0),
  methodology_url   text
);

create table ingestion_runs (
  id            bigserial primary key,
  dataset_id    text not null references datasets(id),
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  status        text not null default 'running' check (status in ('running', 'succeeded', 'failed')),
  params        jsonb not null default '{}',
  raw_records   integer not null default 0,
  observations_seen integer not null default 0,
  observations_new  integer not null default 0,
  error         text
);
create index ingestion_runs_dataset on ingestion_runs (dataset_id, finished_at desc);

-- Bronze. One row per distinct payload; identical re-downloads are not stored twice.
create table raw_records (
  id           bigserial primary key,
  dataset_id   text not null references datasets(id),
  run_id       bigint not null references ingestion_runs(id),
  request_url  text not null,
  fetched_at   timestamptz not null default now(),
  sha256       text not null,
  content_type text,
  body         bytea not null,
  unique (dataset_id, request_url, sha256)
);

create table naics_codes (
  version      integer not null,
  code         text not null,
  title        text not null,
  level        integer not null check (level between 2 and 6),
  parent_code  text,
  primary key (version, code),
  foreign key (version, parent_code) references naics_codes (version, code)
);

-- Maps the app's industry profiles to NAICS. An industry with no row has no NAICS equivalent.
create table industry_naics (
  industry_id    text not null,
  naics_version  integer not null,
  naics_code     text not null,
  fit            text not null check (fit in ('exact', 'partial', 'proxy')),
  position       integer not null,
  primary key (industry_id, naics_version, naics_code),
  foreign key (naics_version, naics_code) references naics_codes (version, code)
);

create table industry_mapping_notes (
  industry_id  text primary key,
  note         text not null
);

create table series (
  id          bigserial primary key,
  dataset_id  text not null references datasets(id),
  -- Stable key within the dataset, e.g. 'US000:5:3361:employment'.
  key         text not null,
  name        text not null,
  measure     text not null,
  unit        text not null,
  frequency   text not null check (frequency in ('monthly', 'quarterly', 'annual')),
  geography   text not null,
  ownership   text,
  naics_version integer,
  naics_code    text,
  seasonal_adjustment text not null default 'not seasonally adjusted',
  unique (dataset_id, key)
);
create index series_naics on series (naics_code, dataset_id);

-- Silver. Every value keeps the vintage it was published in, so a backtest can ask
-- "what was known on date D" and never see later revisions.
create table observations (
  series_id      bigint not null references series(id),
  period_start   date not null,
  -- First date this value was known to us. For sources that publish vintages (ALFRED) this
  -- is the source's own real-time start; otherwise it is the date we first retrieved it.
  vintage        date not null,
  vintage_basis  text not null check (vintage_basis in ('source', 'retrieved')),
  value          numeric not null,
  -- Publisher's release date when the source states one. Null means not stated.
  release_date   date,
  -- Source footnote or status code (for example 'P' = preliminary).
  status_code    text,
  raw_record_id  bigint not null references raw_records(id),
  ingested_at    timestamptz not null default now(),
  primary key (series_id, period_start, vintage)
);

create table audit_log (
  id      bigserial primary key,
  at      timestamptz not null default now(),
  actor   text not null,
  action  text not null,
  entity  text not null,
  detail  jsonb not null default '{}'
);

-- Gold.
create view latest_observations as
select distinct on (series_id, period_start)
  series_id, period_start, vintage, vintage_basis, value, release_date, status_code, raw_record_id, ingested_at,
  count(*) over (partition by series_id, period_start) as vintage_count
from observations
order by series_id, period_start, vintage desc;

create view dataset_freshness as
select
  d.id as dataset_id,
  d.name,
  d.stale_after_days,
  r.last_success,
  r.last_success is null or r.last_success < now() - make_interval(days => d.stale_after_days) as is_stale
from datasets d
left join (
  select dataset_id, max(finished_at) as last_success
  from ingestion_runs where status = 'succeeded' group by dataset_id
) r on r.dataset_id = d.id;
