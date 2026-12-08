"""IMF World Economic Outlook, through the IMF DataMapper API. No key needed.

The WEO mixes history, estimates and projections in one series and the API does not mark which
is which. Years from the publication year onward are stored with the status 'forecast'; earlier
years carry no status and may still be IMF estimates. Each WEO edition replaces the previous
one, so a changed value is stored as a new vintage dated the day we retrieve it, with the
edition's publication date as the release date.
"""

import json
import re
from datetime import date

import httpx
import psycopg

from ..db import ingestion_run
from ..http import request
from ..store import Obs, SeriesDef, record_observations, save_raw, upsert_series
from .worldbank import indicators

DATASET_ID = "imf-weo"
BASE_URL = "https://www.imf.org/external/datamapper/api/v1"
# The IMF's own code for the world, mapped to the World Bank's.
AREA = {"WEOWORLD": "WLD"}


def edition(meta_body: bytes, code: str) -> tuple[int, date | None, str]:
    """(publication year, last-modified date, edition label) for an indicator."""
    info = json.loads(meta_body)["indicators"].get(code)
    if not info:
        raise RuntimeError(f"The IMF no longer lists indicator {code}")
    m = re.search(r"\((?:\w+ )?(\d{4})\)", info.get("source") or "")
    if not m:
        raise RuntimeError(f"Cannot read the WEO edition from {info.get('source')!r}")
    modified = info.get("last-modified")
    return int(m.group(1)), date.fromisoformat(modified[:10]) if modified else None, info["source"]


def parse(body: bytes, indicator: dict, known: dict[str, str], publication_year: int, released: date | None) -> tuple[list[SeriesDef], list[Obs]]:
    values = json.loads(body).get("values", {}).get(indicator["sourceCode"])
    if not values:
        raise RuntimeError(f"IMF indicator {indicator['sourceCode']} returned no values; the format may have changed")
    defs, obs = [], []
    for area, by_year in values.items():
        iso3 = AREA.get(area, area)
        if iso3 not in known:
            continue  # IMF country groups that have no World Bank counterpart
        key = f"{indicator['sourceCode']}:{iso3}"
        defs.append(
            SeriesDef(key=key, name=f"{indicator['label']}: {known[iso3]}", measure=indicator["id"], unit=indicator["unit"],
                      frequency="annual", geography=known[iso3], country_iso3=iso3)
        )
        for year, value in by_year.items():
            if value is None:
                continue
            obs.append(Obs(key, date(int(year), 1, 1), value, status_code="forecast" if int(year) >= publication_year else None, release_date=released))
    return defs, obs


def ingest(conn: psycopg.Connection, http: httpx.Client, today: date | None = None) -> dict:
    today = today or date.today()
    known = dict(conn.execute("select iso3, name from countries").fetchall())
    if not known:
        raise SystemExit("Countries are not loaded. Run `m360 ingest countries` first.")
    with ingestion_run(conn, DATASET_ID, {}) as (run_id, stats):
        meta = request(http, "GET", f"{BASE_URL}/indicators")
        meta.raise_for_status()
        editions = set()
        for ind in indicators(DATASET_ID):
            year, released, label = edition(meta.content, ind["sourceCode"])
            editions.add(label)
            url = f"{BASE_URL}/{ind['sourceCode']}"
            resp = request(http, "GET", url)
            resp.raise_for_status()
            defs, observations = parse(resp.content, ind, known, year, released)
            raw_id = save_raw(conn, DATASET_ID, run_id, url, resp.content, resp.headers.get("content-type"))
            ids = upsert_series(conn, DATASET_ID, defs)
            stats["raw_records"] += 1
            stats["observations_seen"] += len(observations)
            stats["observations_new"] += record_observations(conn, ids, observations, raw_id, today)
            conn.commit()
    return {"editions": sorted(editions), **stats}
