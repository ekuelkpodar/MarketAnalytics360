"""Writes to the bronze (raw_records) and silver (series, observations) layers."""

import hashlib
from dataclasses import dataclass
from datetime import date

import psycopg


@dataclass(frozen=True)
class SeriesDef:
    key: str
    name: str
    measure: str
    unit: str
    frequency: str
    geography: str
    ownership: str | None = None
    naics_version: int | None = None
    naics_code: str | None = None
    seasonal_adjustment: str = "not seasonally adjusted"
    country_iso3: str | None = None
    isic_code: str | None = None


@dataclass(frozen=True)
class Obs:
    series_key: str
    period_start: date
    value: float | int | str
    status_code: str | None = None
    # Set only when the source publishes its own vintages.
    vintage: date | None = None
    release_date: date | None = None


def save_raw(conn: psycopg.Connection, dataset_id: str, run_id: int, url: str, body: bytes, content_type: str | None) -> int:
    """Store a payload once. A byte-identical re-download returns the existing record."""
    digest = hashlib.sha256(body).hexdigest()
    row = conn.execute(
        """insert into raw_records (dataset_id, run_id, request_url, sha256, content_type, body)
           values (%s, %s, %s, %s, %s, %s)
           on conflict (dataset_id, request_url, sha256) do nothing returning id""",
        (dataset_id, run_id, url, digest, content_type, body),
    ).fetchone()
    if row:
        return row[0]
    return conn.execute(
        "select id from raw_records where dataset_id = %s and request_url = %s and sha256 = %s", (dataset_id, url, digest)
    ).fetchone()[0]


def upsert_series(conn: psycopg.Connection, dataset_id: str, defs: list[SeriesDef]) -> dict[str, int]:
    conn.execute(
        """create temp table if not exists _series_in (
             key text, name text, measure text, unit text, frequency text, geography text, ownership text,
             naics_version integer, naics_code text, seasonal_adjustment text, country_iso3 text, isic_code text) on commit drop"""
    )
    conn.execute("truncate _series_in")
    with conn.cursor().copy(
        "copy _series_in (key, name, measure, unit, frequency, geography, ownership, naics_version, naics_code, seasonal_adjustment, country_iso3, isic_code) from stdin"
    ) as copy:
        for d in defs:
            copy.write_row(
                (d.key, d.name, d.measure, d.unit, d.frequency, d.geography, d.ownership, d.naics_version, d.naics_code, d.seasonal_adjustment, d.country_iso3, d.isic_code)
            )
    conn.execute(
        """insert into series (dataset_id, key, name, measure, unit, frequency, geography, ownership,
                               naics_version, naics_code, seasonal_adjustment, country_iso3, isic_code)
           select %s, key, name, measure, unit, frequency, geography, ownership, naics_version, naics_code, seasonal_adjustment, country_iso3, isic_code
           from _series_in
           on conflict (dataset_id, key) do update set name = excluded.name, country_iso3 = excluded.country_iso3, isic_code = excluded.isic_code""",
        (dataset_id,),
    )
    return dict(
        conn.execute(
            "select s.key, s.id from series s join _series_in i on i.key = s.key where s.dataset_id = %s", (dataset_id,)
        ).fetchall()
    )


def record_observations(
    conn: psycopg.Connection, series_ids: dict[str, int], observations: list[Obs], raw_record_id: int, retrieved: date
) -> int:
    """Insert observations, keeping history. Returns the number of new rows.

    Source-vintaged values are inserted as-is. For other sources a row is added only when the
    value (or its status code) differs from the latest one on file, with today's date as the
    vintage, so a revision appears as a new vintage and the old value is kept.
    """
    conn.execute(
        """create temp table if not exists _obs_in (
             series_id bigint, period_start date, value numeric, status_code text, vintage date, release_date date
           ) on commit drop"""
    )
    conn.execute("truncate _obs_in")
    with conn.cursor().copy("copy _obs_in (series_id, period_start, value, status_code, vintage, release_date) from stdin") as copy:
        for o in observations:
            copy.write_row((series_ids[o.series_key], o.period_start, o.value, o.status_code, o.vintage, o.release_date))

    sourced = conn.execute(
        """insert into observations (series_id, period_start, vintage, vintage_basis, value, release_date, status_code, raw_record_id)
           select series_id, period_start, vintage, 'source', value, release_date, status_code, %s
           from _obs_in where vintage is not null
           on conflict (series_id, period_start, vintage) do nothing""",
        (raw_record_id,),
    ).rowcount
    retrieved_rows = conn.execute(
        """insert into observations (series_id, period_start, vintage, vintage_basis, value, release_date, status_code, raw_record_id)
           select i.series_id, i.period_start, %s, 'retrieved', i.value, i.release_date, i.status_code, %s
           from _obs_in i
           left join latest_observations l on l.series_id = i.series_id and l.period_start = i.period_start
           where i.vintage is null
             and (l.series_id is null or l.value <> i.value or l.status_code is distinct from i.status_code)
           on conflict (series_id, period_start, vintage) do update
             set value = excluded.value, status_code = excluded.status_code,
                 raw_record_id = excluded.raw_record_id, ingested_at = now()""",
        (retrieved, raw_record_id),
    ).rowcount
    return sourced + retrieved_rows
