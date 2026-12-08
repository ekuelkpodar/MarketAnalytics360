"""Bank for International Settlements: central bank policy rates and exchange rates against the
US dollar, monthly. No key needed.

BIS identifies areas by two-letter codes; they are matched to the country list, with the euro
area ('XM') mapped to the World Bank's euro area group. The API carries only current values, so
a revision appears as a new vintage dated the day we retrieve it.
"""

import csv
import io
from datetime import date

import httpx
import psycopg

from ..db import ingestion_run
from ..http import request
from ..store import Obs, SeriesDef, record_observations, save_raw, upsert_series

BASE_URL = "https://stats.bis.org/api/v2/data/dataflow/BIS"
EURO_AREA = ("XM", "EMU")
FLOWS = {
    # dataset id: (dataflow, key, measure, label)
    "bis-policy-rates": ("WS_CBPOL", "M.", "policy_rate", "Central bank policy rate"),
    "bis-fx": ("WS_XRU", "M...A", "usd_exchange_rate", "Exchange rate per US dollar"),
}


def parse(body: bytes, dataset_id: str, by_iso2: dict[str, tuple[str, str]]) -> tuple[list[SeriesDef], list[Obs]]:
    """Rows with no value, or flagged by BIS as missing, are skipped."""
    _, _, measure, label = FLOWS[dataset_id]
    defs: dict[str, SeriesDef] = {}
    obs: list[Obs] = []
    reader = csv.DictReader(io.StringIO(body.decode("utf-8-sig")))
    if not reader.fieldnames or "OBS_VALUE" not in reader.fieldnames or "REF_AREA" not in reader.fieldnames:
        raise RuntimeError("Unexpected BIS response; the format may have changed")
    for r in reader:
        value = (r["OBS_VALUE"] or "").strip()
        if r["FREQ"] != "M" or r["REF_AREA"] not in by_iso2 or value in ("", "NaN"):
            continue
        iso3, name = by_iso2[r["REF_AREA"]]
        currency = r.get("CURRENCY")
        key = f"{r['REF_AREA']}:{currency}" if currency else r["REF_AREA"]
        defs.setdefault(
            key,
            SeriesDef(
                key=key,
                name=f"{label}: {name}" + (f" ({currency})" if currency else ""),
                measure=measure,
                unit=f"{currency} per USD" if currency else "% per year",
                frequency="monthly",
                geography=name,
                country_iso3=iso3,
            ),
        )
        year, month = r["TIME_PERIOD"].split("-")
        obs.append(Obs(key, date(int(year), int(month), 1), value))
    return list(defs.values()), obs


def ingest(conn: psycopg.Connection, http: httpx.Client, dataset_id: str, start: str = "2000-01", today: date | None = None) -> dict:
    today = today or date.today()
    by_iso2 = {r[0]: (r[1], r[2]) for r in conn.execute("select iso2, iso3, name from countries where iso2 is not null")}
    if not by_iso2:
        raise SystemExit("Countries are not loaded. Run `m360 ingest countries` first.")
    euro = conn.execute("select iso3, name from countries where iso3 = %s", (EURO_AREA[1],)).fetchone()
    if euro:
        by_iso2[EURO_AREA[0]] = (euro[0], euro[1])
    flow, key, _, _ = FLOWS[dataset_id]
    with ingestion_run(conn, dataset_id, {"start": start}) as (run_id, stats):
        url = f"{BASE_URL}/{flow}/1.0/{key}?format=csv&startPeriod={start}"
        resp = request(http, "GET", url)
        resp.raise_for_status()
        defs, observations = parse(resp.content, dataset_id, by_iso2)
        if not observations:
            raise RuntimeError(f"BIS {flow} parsed to zero observations; the format may have changed")
        raw_id = save_raw(conn, dataset_id, run_id, url, resp.content, resp.headers.get("content-type"))
        ids = upsert_series(conn, dataset_id, defs)
        stats["raw_records"] += 1
        stats["observations_seen"] += len(observations)
        stats["observations_new"] += record_observations(conn, ids, observations, raw_id, today)
        conn.commit()
    return {"series": len(defs), **stats}
