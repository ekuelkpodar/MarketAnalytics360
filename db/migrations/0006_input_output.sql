-- BEA's detailed "use" table: what each industry buys from each commodity, and where each
-- commodity goes (industries, households, investment, exports, government). Published every
-- five years; values are millions of dollars for one benchmark year. This is a structure
-- table, not a time series, so it is stored whole and replaced when a new edition is loaded.

-- A user of commodities: an industry, or a final-use category such as household consumption.
create table io_users (
  year                integer not null,
  code                text not null,
  title               text not null,
  kind                text not null check (kind in ('industry', 'final')),
  total_output        numeric,   -- industries only
  total_intermediate  numeric,   -- industries only: everything the industry buys from other producers
  value_added         numeric,   -- industries only
  compensation        numeric,   -- industries only
  primary key (year, code)
);
alter table io_users enable row level security;

create table io_commodities (
  year                    integer not null,
  code                    text not null,
  title                   text not null,
  total_intermediate_use  numeric,   -- bought by industries
  total_use               numeric,   -- bought by anyone, including final users
  primary key (year, code)
);
alter table io_commodities enable row level security;

create table io_use (
  year            integer not null,
  commodity_code  text not null,
  user_code       text not null,
  value           numeric not null,
  raw_record_id   bigint not null references raw_records (id),
  primary key (year, user_code, commodity_code),
  foreign key (year, commodity_code) references io_commodities (year, code),
  foreign key (year, user_code) references io_users (year, code)
);
create index io_use_by_commodity on io_use (year, commodity_code);
alter table io_use enable row level security;
