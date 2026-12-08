-- Cross-border bank lending between pairs of countries, from the BIS locational banking statistics.

-- What banks located in the lender country are owed by residents of the borrower country, all
-- sectors and instruments, in US dollars at the end of a quarter. Lender 'WLD' is the total for
-- all reporting countries. Only about fifty countries report as lenders, and some pairs are
-- withheld as confidential, so a missing row does not mean no lending.
create table bank_claims (
  period_start   date not null,
  lender_iso3    text not null references countries (iso3),
  borrower_iso3  text not null references countries (iso3),
  value_usd      numeric not null,
  raw_record_id  bigint not null references raw_records (id),
  primary key (period_start, lender_iso3, borrower_iso3)
);
create index bank_claims_by_borrower on bank_claims (borrower_iso3, period_start);
alter table bank_claims enable row level security;
