"""Census County Business Patterns: establishments, mid-March employment and annual payroll by
NAICS industry, national level. Requires CENSUS_API_KEY.

Each year is its own API dataset, and the NAICS vintage it is coded in is read from that year's
variable list rather than assumed. The API carries only current values, so a revision appears
as a new vintage dated the day we retrieve it.

NOTE: the variable lists were checked against the live API (they need no key); the data
request is implemented from the API documentation and tested with fixtures only.
"""

import json
import os
import re
from datetime import date

import httpx
import psycopg

from ..db import ingestion_run
from ..http import request
from ..store import Obs, SeriesDef, record_observations, save_raw, upsert_series

DATASET_ID = "census-cbp"
BASE_URL = "https://api.census.gov/data"
TOTAL_CODE = "00"
# (variable, measure, label, unit, noise-flag variable or None)
MEASURES = [
    ("ESTAB", "establishments", "Establishments", "establishments", None),
    ("EMP", "employment_mid_march", "Employment, pay period including March 12", "employees", "EMP_N"),
    ("PAYANN", "annual_payroll", "Annual payroll", "thousand USD", "PAYANN_N"),
]


def naics_variable(variables_body: bytes) -> tuple[str, int]:
    """The industry variable for a year, e.g. ('NAICS2017', 2017)."""
    names = json.loads(variables_body)["variables"]
    found = sorted(n for n in names if re.fullmatch(r"NAICS\d{4}", n))
    if len(found) != 1 or any(v not in names for v, *_ in MEASURES):
        raise RuntimeError(f"Unexpected County Business Patterns variables (industry variables: {found}); the format may have changed")
    return found[0], int(found[0][5:])


def parse(body: bytes, year: int, naics_var: str, naics_version: int) -> tuple[list[SeriesDef], list[Obs]]:
    """Turn one year's response (a JSON table, header row first) into series and observations.

    A value is kept only when its `_F` flag is empty: a flag marks a cell Census withheld or
    could not publish, and whatever number sits beside it is not a measurement. The noise
    range Census applied to a published value is kept as the observation's status code
    (G: under 2%, H: 2% to under 5%, J: 5% or more).
    """
    if not body.lstrip().startswith(b"["):
        raise RuntimeError("The Census API did not return data. Check that CENSUS_API_KEY is valid.")
    header, *rows = json.loads(body)
    defs: dict[str, SeriesDef] = {}
    obs: list[Obs] = []
    for raw in rows:
        row = dict(zip(header, raw))
        code = row[naics_var]
        title = row.get(f"{naics_var}_LABEL") or code
        for var, measure, label, unit, noise_var in MEASURES:
            if row.get(f"{var}_F") or row.get(var) in (None, ""):
                continue
            key = f"US:{naics_version}:{code}:{measure}"
            defs.setdefault(
                key,
                SeriesDef(
                    key=key,
                    name=f"{label}: {title}",
                    measure=measure,
                    unit=unit,
                    frequency="annual",
                    geography="United States",
                    naics_version=None if code == TOTAL_CODE else naics_version,
                    naics_code=None if code == TOTAL_CODE else code,
                ),
            )
            obs.append(Obs(key, date(year, 1, 1), int(row[var]), status_code=(row.get(noise_var) or None) if noise_var else None))
    return list(defs.values()), obs


def ingest(conn: psycopg.Connection, http: httpx.Client, start_year: int | None = None, end_year: int | None = None, today: date | None = None) -> dict:
    """Ingest years from `start_year` through `end_year`. With no `end_year`, continue until
    Census has no dataset for the next year (HTTP 404), which is how the latest year is found."""
    key = os.environ.get("CENSUS_API_KEY")
    if not key:
        raise SystemExit("CENSUS_API_KEY is not set. Get a free key at https://api.census.gov/data/key_signup.html")
    today = today or date.today()
    start_year = start_year or today.year - 5
    loaded: list[int] = []
    with ingestion_run(conn, DATASET_ID, {"start_year": start_year, "end_year": end_year}) as (run_id, stats):
        for year in range(start_year, (end_year or today.year) + 1):
            base = f"{BASE_URL}/{year}/cbp"
            meta = request(http, "GET", f"{base}/variables.json")
            if meta.status_code == 404:
                if end_year is None and loaded:
                    break  # past the latest published year
                raise RuntimeError(f"County Business Patterns has no dataset for {year} ({base})")
            meta.raise_for_status()
            naics_var, naics_version = naics_variable(meta.content)
            columns = [naics_var, f"{naics_var}_LABEL"]
            for var, _, _, _, noise_var in MEASURES:
                columns += [var, f"{var}_F"] + ([noise_var] if noise_var else [])
            # All establishments: every legal form (LFO 001) and every size class (EMPSZES 001).
            public = {"get": ",".join(columns), "for": "us:*", naics_var: "*", "LFO": "001", "EMPSZES": "001"}
            # The key is passed separately and never stored with the raw record.
            resp = request(http, "GET", base, params={**public, "key": key})
            resp.raise_for_status()
            defs, observations = parse(resp.content, year, naics_var, naics_version)
            if not observations:
                raise RuntimeError(f"County Business Patterns {year} parsed to zero observations; the format may have changed")
            raw_id = save_raw(conn, DATASET_ID, run_id, f"{base}?{json.dumps(public, sort_keys=True)}", resp.content, resp.headers.get("content-type"))
            ids = upsert_series(conn, DATASET_ID, defs)
            stats["raw_records"] += 1
            stats["observations_seen"] += len(observations)
            stats["observations_new"] += record_observations(conn, ids, observations, raw_id, today)
            conn.commit()
            loaded.append(year)
    return {"years": loaded, **stats}
