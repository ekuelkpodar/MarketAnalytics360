"""World Bank: the country list and World Development Indicators. No key needed.

Countries and country groups come from the World Bank's country API. Indicators are listed in
data/registry/global_indicators.json. The API carries only current values, so a revision
appears as a new vintage dated the day we retrieve it; the database's last-updated date is
recorded as the release date.
"""

import json
from datetime import date

import httpx
import psycopg

from .. import config
from ..db import ingestion_run
from ..http import request
from ..store import Obs, SeriesDef, record_observations, save_raw, upsert_series

DATASET_ID = "wb-wdi"
COUNTRIES_DATASET_ID = "wb-countries"
BASE_URL = "https://api.worldbank.org/v2"
PER_PAGE = 20000


def indicators(dataset_id: str) -> list[dict]:
    return [i for i in json.loads(config.GLOBAL_INDICATORS_FILE.read_text())["indicators"] if i["dataset"] == dataset_id]


def _payload(body: bytes) -> tuple[dict, list[dict]]:
    data = json.loads(body)
    if not isinstance(data, list) or len(data) != 2 or "message" in data[0]:
        raise RuntimeError(f"Unexpected World Bank response: {str(data)[:200]}")
    return data[0], data[1] or []


def parse_countries(body: bytes) -> list[tuple]:
    _, rows = _payload(body)
    out = []
    for c in rows:
        aggregate = c["region"]["value"].strip() == "Aggregates"
        num = lambda v: float(v) if v not in (None, "") else None
        out.append(
            (
                c["id"],
                c["iso2Code"] or None,
                c["name"].strip(),
                None if aggregate else c["region"]["value"].strip(),
                None if aggregate else c["incomeLevel"]["value"].strip(),
                aggregate,
                num(c.get("latitude")),
                num(c.get("longitude")),
            )
        )
    return out


def ingest_countries(conn: psycopg.Connection, http: httpx.Client) -> dict:
    with ingestion_run(conn, COUNTRIES_DATASET_ID, {}) as (run_id, stats):
        url = f"{BASE_URL}/country?format=json&per_page=400"
        resp = request(http, "GET", url)
        resp.raise_for_status()
        countries = parse_countries(resp.content)
        if len(countries) < 200:
            raise RuntimeError(f"World Bank returned only {len(countries)} countries; the format may have changed")
        save_raw(conn, COUNTRIES_DATASET_ID, run_id, url, resp.content, resp.headers.get("content-type"))
        for row in countries:
            conn.execute(
                """insert into countries (iso3, iso2, name, region, income_group, is_aggregate, latitude, longitude)
                   values (%s, %s, %s, %s, %s, %s, %s, %s)
                   on conflict (iso3) do update set iso2 = excluded.iso2, name = excluded.name, region = excluded.region,
                     income_group = excluded.income_group, is_aggregate = excluded.is_aggregate,
                     latitude = excluded.latitude, longitude = excluded.longitude""",
                row,
            )
        stats["raw_records"] = 1
        conn.commit()
    return {"countries": len(countries), "aggregates": sum(1 for c in countries if c[5])}


def parse_indicator(body: bytes, indicator: dict, known: dict[str, str]) -> tuple[list[SeriesDef], list[Obs], int]:
    """One page of an indicator. Null values are skipped: no value published is not zero."""
    meta, rows = _payload(body)
    released = date.fromisoformat(meta["lastupdated"]) if meta.get("lastupdated") else None
    defs: dict[str, SeriesDef] = {}
    obs: list[Obs] = []
    for r in rows:
        iso3 = r["countryiso3code"]
        if r["value"] is None or iso3 not in known or not str(r["date"]).isdigit():
            continue
        key = f"{indicator['sourceCode']}:{iso3}"
        defs.setdefault(
            key,
            SeriesDef(
                key=key,
                name=f"{indicator['label']}: {known[iso3]}",
                measure=indicator["id"],
                unit=indicator["unit"],
                frequency="annual",
                geography=known[iso3],
                country_iso3=iso3,
            ),
        )
        obs.append(Obs(key, date(int(r["date"]), 1, 1), r["value"], release_date=released))
    return list(defs.values()), obs, int(meta["pages"])


def ingest(conn: psycopg.Connection, http: httpx.Client, start_year: int = 2000, only: list[str] | None = None, today: date | None = None) -> dict:
    today = today or date.today()
    known = dict(conn.execute("select iso3, name from countries").fetchall())
    if not known:
        raise SystemExit("Countries are not loaded. Run `m360 ingest countries` first.")
    wanted = [i for i in indicators(DATASET_ID) if not only or i["id"] in only]
    with ingestion_run(conn, DATASET_ID, {"start_year": start_year, "indicators": [i["id"] for i in wanted]}) as (run_id, stats):
        for ind in wanted:
            page, pages = 1, 1
            while page <= pages:
                url = f"{BASE_URL}/country/all/indicator/{ind['sourceCode']}?format=json&per_page={PER_PAGE}&date={start_year}:{today.year}&page={page}"
                resp = request(http, "GET", url)
                resp.raise_for_status()
                defs, observations, pages = parse_indicator(resp.content, ind, known)
                if page == 1 and not observations:
                    raise RuntimeError(f"World Bank indicator {ind['sourceCode']} returned no values; the format may have changed")
                raw_id = save_raw(conn, DATASET_ID, run_id, url, resp.content, resp.headers.get("content-type"))
                ids = upsert_series(conn, DATASET_ID, defs)
                stats["raw_records"] += 1
                stats["observations_seen"] += len(observations)
                stats["observations_new"] += record_observations(conn, ids, observations, raw_id, today)
                conn.commit()
                page += 1
    return dict(stats)
