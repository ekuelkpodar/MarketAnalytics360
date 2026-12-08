"""FRED macro series with ALFRED vintages. Requires FRED_API_KEY.

Each observation is requested across the full real-time range, so every published revision is
stored with the date FRED first showed it. That is what makes vintage-aware backtests possible.

NOTE: implemented against FRED's documented API and tested with fixtures only; it has not been
run against the live service.
"""

import json
import os
from datetime import date

import httpx
import psycopg

from ..db import ingestion_run
from ..http import request
from ..store import Obs, SeriesDef, record_observations, save_raw, upsert_series

DATASET_ID = "fred-macro"
BASE_URL = "https://api.stlouisfed.org/fred"
DEFAULT_SERIES = ["GDPC1", "INDPRO", "FEDFUNDS", "PCEPI"]
FREQUENCY = {"Monthly": "monthly", "Quarterly": "quarterly", "Annual": "annual"}
PAGE = 100000


def parse_series(body: bytes) -> SeriesDef:
    s = json.loads(body)["seriess"][0]
    if s["frequency"] not in FREQUENCY:
        raise RuntimeError(f"{s['id']}: frequency {s['frequency']!r} is not supported yet")
    return SeriesDef(
        key=s["id"],
        name=s["title"],
        measure=s["id"].lower(),
        unit=s["units"],
        frequency=FREQUENCY[s["frequency"]],
        geography="United States",
        seasonal_adjustment=s["seasonal_adjustment"].lower(),
    )


def parse_observations(series_id: str, body: bytes) -> tuple[list[Obs], int]:
    payload = json.loads(body)
    obs = [
        Obs(series_id, date.fromisoformat(o["date"]), o["value"], vintage=date.fromisoformat(o["realtime_start"]))
        for o in payload["observations"]
        if o["value"] != "."  # FRED's marker for a missing value
    ]
    return obs, int(payload["count"])


def ingest(conn: psycopg.Connection, http: httpx.Client, series_ids: list[str] | None = None, today: date | None = None) -> dict:
    key = os.environ.get("FRED_API_KEY")
    if not key:
        raise SystemExit("FRED_API_KEY is not set. Get a free key at https://fred.stlouisfed.org/docs/api/api_key.html")
    today = today or date.today()
    series_ids = series_ids or DEFAULT_SERIES
    with ingestion_run(conn, DATASET_ID, {"series": series_ids}) as (run_id, stats):
        for sid in series_ids:
            meta = request(http, "GET", f"{BASE_URL}/series", params={"series_id": sid, "api_key": key, "file_type": "json"})
            meta.raise_for_status()
            ids = upsert_series(conn, DATASET_ID, [parse_series(meta.content)])
            offset = 0
            while True:
                # The key is passed separately and never stored with the raw record.
                public = {"series_id": sid, "file_type": "json", "realtime_start": "1776-07-04", "realtime_end": "9999-12-31", "limit": PAGE, "offset": offset}
                resp = request(http, "GET", f"{BASE_URL}/series/observations", params={**public, "api_key": key})
                resp.raise_for_status()
                observations, total = parse_observations(sid, resp.content)
                raw_id = save_raw(conn, DATASET_ID, run_id, f"{BASE_URL}/series/observations?{json.dumps(public, sort_keys=True)}", resp.content, resp.headers.get("content-type"))
                stats["raw_records"] += 1
                stats["observations_seen"] += len(observations)
                stats["observations_new"] += record_observations(conn, ids, observations, raw_id, today)
                offset += PAGE
                if offset >= total:
                    break
            conn.commit()
    return dict(stats)
