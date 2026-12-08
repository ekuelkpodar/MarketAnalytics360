"""Headline national series from the BLS public data API (v2).

Works without a key within BLS's unregistered limits (25 queries a day, 10 years per query).
Set BLS_API_KEY to raise them. The API returns current values only, so revisions are captured
as new vintages dated the day we retrieve them.
"""

import json
import os
from datetime import date

import httpx
import psycopg

from ..db import ingestion_run
from ..http import request
from ..store import Obs, SeriesDef, record_observations, save_raw, upsert_series

DATASET_ID = "bls-timeseries"
URL = "https://api.bls.gov/publicAPI/v2/timeseries/data/"

SA = "seasonally adjusted"
SERIES: dict[str, SeriesDef] = {
    d.key: d
    for d in [
        SeriesDef("CES0000000001", "Total nonfarm payroll employment", "employment", "thousands of jobs", "monthly", "United States", seasonal_adjustment=SA),
        SeriesDef("LNS14000000", "Unemployment rate", "unemployment_rate", "percent", "monthly", "United States", seasonal_adjustment=SA),
        SeriesDef("CUUR0000SA0", "Consumer Price Index for All Urban Consumers, all items", "cpi", "index, 1982-84 = 100", "monthly", "United States"),
        SeriesDef("CES0500000003", "Average hourly earnings, private employees", "avg_hourly_earnings", "USD per hour", "monthly", "United States", seasonal_adjustment=SA),
    ]
}


def parse(body: bytes) -> list[Obs]:
    payload = json.loads(body)
    if payload.get("status") != "REQUEST_SUCCEEDED":
        raise RuntimeError(f"BLS API error: {payload.get('status')}: {'; '.join(payload.get('message', []))}")
    obs: list[Obs] = []
    for s in payload["Results"]["series"]:
        if s["seriesID"] not in SERIES:
            continue
        for d in s["data"]:
            period = d["period"]
            if not (period.startswith("M") and period != "M13"):
                continue  # M13 is an annual average, not an observation of a month
            try:
                value = float(d["value"])
            except ValueError:
                continue  # BLS publishes '-' where a month was not collected; unknown stays unknown
            codes = sorted({f["code"] for f in d.get("footnotes", []) if f and f.get("code")})
            obs.append(Obs(s["seriesID"], date(int(d["year"]), int(period[1:]), 1), d["value"], ",".join(codes) or None))
    return obs


def ingest(conn: psycopg.Connection, http: httpx.Client, start_year: int | None = None, today: date | None = None) -> dict:
    today = today or date.today()
    start_year = start_year or today.year - 9
    body = {"seriesid": list(SERIES), "startyear": str(start_year), "endyear": str(today.year)}
    key = os.environ.get("BLS_API_KEY")
    with ingestion_run(conn, DATASET_ID, {"start_year": start_year, "series": list(SERIES)}) as (run_id, stats):
        resp = request(http, "POST", URL, json={**body, **({"registrationkey": key} if key else {})})
        resp.raise_for_status()
        observations = parse(resp.content)
        missing = set(SERIES) - {o.series_key for o in observations}
        if missing:
            raise RuntimeError(f"BLS returned no data for: {', '.join(sorted(missing))}")
        # The stored request description never includes the key.
        raw_id = save_raw(conn, DATASET_ID, run_id, f"{URL}?{json.dumps(body, sort_keys=True)}", resp.content, resp.headers.get("content-type"))
        ids = upsert_series(conn, DATASET_ID, list(SERIES.values()))
        stats["raw_records"] = 1
        stats["observations_seen"] = len(observations)
        stats["observations_new"] = record_observations(conn, ids, observations, raw_id, today)
    return dict(stats)
