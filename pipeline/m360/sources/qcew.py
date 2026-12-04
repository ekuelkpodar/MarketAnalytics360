"""BLS Quarterly Census of Employment and Wages, national level, by NAICS industry and ownership.

Uses the QCEW open data files (no key): one CSV per quarter holds every industry for the U.S.
The files carry only the current values, so revisions are captured as new vintages dated the
day we retrieve them.
"""

import csv
import io
from datetime import date

import httpx
import psycopg

from ..db import ingestion_run
from ..http import request
from ..store import Obs, SeriesDef, record_observations, save_raw, upsert_series

DATASET_ID = "bls-qcew"
BASE_URL = "https://data.bls.gov/cew/data/api"
AREA = "US000"
OWNERSHIP = {"1": "Federal government", "2": "State government", "3": "Local government", "5": "Private"}
TOTAL_CODE = "10"  # QCEW's code for all industries combined


def url_for(year: int, quarter: int) -> str:
    return f"{BASE_URL}/{year}/{quarter}/area/{AREA}.csv"


def parse(body: bytes, naics_titles: dict[str, str]) -> tuple[list[SeriesDef], list[Obs]]:
    """Turn one quarterly file into series definitions and observations.

    Only rows with a blank disclosure code are kept. 'N' marks values BLS suppressed, and the
    files also carry an undocumented '-' on all-zero rows; both hold zeros that are not
    measurements. A value we cannot vouch for is unknown, not zero.
    """
    defs: dict[str, SeriesDef] = {}
    obs: list[Obs] = []
    for row in csv.DictReader(io.StringIO(body.decode("utf-8-sig"))):
        own, code = row["own_code"], row["industry_code"]
        if row["area_fips"] != AREA or own not in OWNERSHIP:
            continue
        if code != TOTAL_CODE and code not in naics_titles:
            continue  # QCEW supersector groupings such as '1011' are not NAICS codes
        if row["disclosure_code"].strip():
            continue
        year, qtr = int(row["year"]), int(row["qtr"])
        first_month = 3 * (qtr - 1) + 1
        quarter_start = date(year, first_month, 1)
        title = "All industries" if code == TOTAL_CODE else naics_titles[code]

        def series(measure: str, label: str, unit: str, frequency: str) -> str:
            key = f"{AREA}:{own}:{code}:{measure}"
            defs.setdefault(
                key,
                SeriesDef(
                    key=key,
                    name=f"{label}: {title} ({OWNERSHIP[own]})",
                    measure=measure,
                    unit=unit,
                    frequency=frequency,
                    geography="United States",
                    ownership=OWNERSHIP[own],
                    naics_version=None if code == TOTAL_CODE else 2022,
                    naics_code=None if code == TOTAL_CODE else code,
                ),
            )
            return key

        emp = series("employment", "Employment", "jobs", "monthly")
        for i in range(3):
            obs.append(Obs(emp, date(year, first_month + i, 1), int(row[f"month{i + 1}_emplvl"])))
        obs.append(Obs(series("establishments", "Establishments", "establishments", "quarterly"), quarter_start, int(row["qtrly_estabs"])))
        obs.append(Obs(series("avg_weekly_wage", "Average weekly wage", "USD per week", "quarterly"), quarter_start, int(row["avg_wkly_wage"])))
        obs.append(Obs(series("total_wages", "Total quarterly wages", "USD", "quarterly"), quarter_start, int(row["total_qtrly_wages"])))
    return list(defs.values()), obs


def quarters(start: tuple[int, int], end: tuple[int, int]) -> list[tuple[int, int]]:
    out, (y, q) = [], start
    while (y, q) <= end:
        out.append((y, q))
        y, q = (y, q + 1) if q < 4 else (y + 1, 1)
    return out


def ingest(
    conn: psycopg.Connection,
    http: httpx.Client,
    start: tuple[int, int],
    end: tuple[int, int] | None = None,
    today: date | None = None,
) -> dict:
    """Ingest quarters from `start` through `end`. With no `end`, continue until BLS has no file
    for the next quarter (HTTP 404), which is how the latest published quarter is found."""
    today = today or date.today()
    naics_titles = dict(conn.execute("select code, title from naics_codes where version = 2022").fetchall())
    if not naics_titles:
        raise SystemExit("NAICS codes are not loaded. Run `m360 setup` first.")
    last = end or (today.year, 4)
    loaded: list[str] = []
    with ingestion_run(conn, DATASET_ID, {"start": list(start), "end": list(end) if end else None}) as (run_id, stats):
        for year, qtr in quarters(start, last):
            url = url_for(year, qtr)
            resp = request(http, "GET", url)
            if resp.status_code == 404:
                if end is None and loaded:
                    break  # past the latest published quarter
                raise RuntimeError(f"QCEW has no file for {year} Q{qtr} ({url})")
            resp.raise_for_status()
            defs, observations = parse(resp.content, naics_titles)
            if not observations:
                raise RuntimeError(f"QCEW file for {year} Q{qtr} parsed to zero observations; the format may have changed")
            raw_id = save_raw(conn, DATASET_ID, run_id, url, resp.content, resp.headers.get("content-type"))
            ids = upsert_series(conn, DATASET_ID, defs)
            new = record_observations(conn, ids, observations, raw_id, today)
            conn.commit()
            stats["raw_records"] += 1
            stats["observations_seen"] += len(observations)
            stats["observations_new"] += new
            loaded.append(f"{year}Q{qtr}")
    return {"quarters": loaded, **stats}
