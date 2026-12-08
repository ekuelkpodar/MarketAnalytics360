"""BEA GDP by industry: annual value added by industry, national level. Requires BEA_API_KEY.

Industries carry BEA's own codes (for example '3361MV' for motor vehicles), which are based on
NAICS but are not NAICS codes, so the series carry no NAICS code. They are read against NAICS
through BEA's own industry table (the bea_naics table and bea_series_naics_2022 view). BEA's API returns only current estimates, so a revision appears as a new
vintage dated the day we retrieve it.

NOTE: BEA's error format was checked against the live API; the data request and response
handling follow the API user guide and are tested with fixtures only. Before reading data the
job confirms with BEA that the table it asks for is the one it expects.
"""

import json
import os
from datetime import date

import httpx
import psycopg

from ..db import ingestion_run
from ..http import request
from ..store import Obs, SeriesDef, record_observations, save_raw, upsert_series

DATASET_ID = "bea-gdp-by-industry"
BASE_URL = "https://apps.bea.gov/api/data"
TABLE_ID = "1"
TABLE_NAME = "Value Added by Industry"
MEASURE = "value_added"
UNIT = "Billions of dollars"


def redact(body: bytes, key: str) -> bytes:
    """BEA echoes the request, key included, in every response. Remove it before storing."""
    for form in {key, key.upper(), key.lower()}:
        body = body.replace(form.encode(), b"REDACTED")
    return body


def _results(body: bytes) -> list[dict]:
    """The result blocks of a response, raising on BEA's in-band errors (it answers 200 for them)."""
    try:
        api = json.loads(body)["BEAAPI"]
    except (ValueError, KeyError, TypeError):
        raise RuntimeError("The BEA API returned something other than its JSON envelope") from None
    results = api.get("Results", {})
    blocks = results if isinstance(results, list) else [results]
    for holder in [api, *blocks]:
        if "Error" in holder:
            err = holder["Error"]
            raise RuntimeError(f"BEA API error {err.get('APIErrorCode')}: {err.get('APIErrorDescription')}")
    return blocks


def check_table(body: bytes) -> None:
    """Confirm BEA still describes TABLE_ID as the table this job was written for."""
    for block in _results(body):
        for row in block.get("ParamValue", []):
            if str(row.get("Key")) == TABLE_ID:
                desc = str(row.get("Desc", "")).lower()
                if not desc.startswith(TABLE_NAME.lower()) or "percent" in desc or "component" in desc:
                    raise RuntimeError(f"BEA table {TABLE_ID} is described as {row.get('Desc')!r}, not {TABLE_NAME!r}")
                return
    raise RuntimeError(f"BEA no longer lists table {TABLE_ID} in GDPbyIndustry")


def parse(body: bytes) -> tuple[list[SeriesDef], list[Obs]]:
    defs: dict[str, SeriesDef] = {}
    obs: list[Obs] = []
    for block in _results(body):
        for raw in block.get("Data", []):
            row = {k.lower(): v for k, v in raw.items()}  # BEA spells one field 'IndustrYDescription'
            if str(row.get("tableid")) != TABLE_ID or row.get("frequency") != "A":
                continue
            value = str(row.get("datavalue", "")).replace(",", "").strip()
            try:
                float(value)
            except ValueError:
                continue  # BEA uses text such as '(D)' or '...' where it publishes no value
            code = row["industry"]
            key = f"T{TABLE_ID}:A:{code}"
            defs.setdefault(
                key,
                SeriesDef(
                    key=key,
                    name=f"Value added: {row['industrydescription'].strip()}",
                    measure=MEASURE,
                    unit=UNIT,
                    frequency="annual",
                    geography="United States",
                ),
            )
            obs.append(Obs(key, date(int(row["year"]), 1, 1), value))
    return list(defs.values()), obs


def ingest(conn: psycopg.Connection, http: httpx.Client, years: str = "ALL", today: date | None = None) -> dict:
    key = os.environ.get("BEA_API_KEY")
    if not key:
        raise SystemExit("BEA_API_KEY is not set. Get a free key at https://apps.bea.gov/API/signup/")
    today = today or date.today()
    with ingestion_run(conn, DATASET_ID, {"table": TABLE_ID, "years": years}) as (run_id, stats):
        tables = request(http, "GET", BASE_URL, params={"UserID": key, "method": "GetParameterValues", "DataSetName": "GDPbyIndustry", "ParameterName": "TableID", "ResultFormat": "JSON"})
        tables.raise_for_status()
        check_table(tables.content)
        # The key is passed separately and never stored with the raw record.
        public = {"method": "GetData", "DataSetName": "GDPbyIndustry", "TableID": TABLE_ID, "Frequency": "A", "Year": years, "Industry": "ALL", "ResultFormat": "JSON"}
        resp = request(http, "GET", BASE_URL, params={**public, "UserID": key})
        resp.raise_for_status()
        defs, observations = parse(resp.content)
        if not observations:
            raise RuntimeError("BEA GDP by industry parsed to zero observations; the format may have changed")
        raw_id = save_raw(conn, DATASET_ID, run_id, f"{BASE_URL}?{json.dumps(public, sort_keys=True)}", redact(resp.content, key), resp.headers.get("content-type"))
        ids = upsert_series(conn, DATASET_ID, defs)
        stats["raw_records"] += 1
        stats["observations_seen"] += len(observations)
        stats["observations_new"] += record_observations(conn, ids, observations, raw_id, today)
        conn.commit()
    return dict(stats)
