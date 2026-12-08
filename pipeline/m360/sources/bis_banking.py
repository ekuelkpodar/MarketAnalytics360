"""BIS locational banking statistics: cross-border bank claims between pairs of countries. No key needed.

One request returns, for each country whose banks report, what those banks are owed by residents
of every other country (all sectors, all instruments, amounts outstanding, in millions of US
dollars; stored in dollars). 'All reporting countries' is kept as the lender WLD. A quarter is
replaced as a whole when it is re-loaded.
"""

import csv
import io
from datetime import date
from decimal import Decimal, InvalidOperation

import httpx
import psycopg

from ..db import ingestion_run
from ..http import request
from ..store import save_raw
from .sdmx_flows import BIS, area_lookup, period_start

DATASET_ID = "bis-bank-links"
URL = f"{BIS}/WS_LBS_D_PUB/1.0/Q.S.C.A.TO1.A.5J.A..A..N"
ALL_REPORTERS = "5A"
QUARTERS = 4


def parse(body: bytes, areas: dict[str, tuple[str, str]]) -> list[tuple[date, str, str, Decimal]]:
    """Rows of (quarter, lender, borrower, dollars). Groups of countries are skipped, on either side."""
    reader = csv.DictReader(io.StringIO(body.decode("utf-8-sig")))
    if not reader.fieldnames or not {"L_REP_CTY", "L_CP_COUNTRY", "TIME_PERIOD", "OBS_VALUE", "FREQ"} <= set(reader.fieldnames):
        raise RuntimeError("Unexpected response; the format may have changed")
    out: dict[tuple[date, str, str], Decimal] = {}
    for r in reader:
        when = period_start(r["TIME_PERIOD"], "quarterly")
        lender = "WLD" if r["L_REP_CTY"] == ALL_REPORTERS else areas.get(r["L_REP_CTY"], (None,))[0]
        borrower = areas.get(r["L_CP_COUNTRY"], (None,))[0]
        try:
            value = Decimal((r["OBS_VALUE"] or "").strip())
        except InvalidOperation:
            continue
        if r["FREQ"] != "Q" or when is None or not lender or not borrower or lender == borrower or not value.is_finite() or value <= 0:
            continue
        key = (when, lender, borrower)
        if key in out and out[key] != value * 1_000_000:
            raise RuntimeError(f"Two different values for {lender} on {borrower} {r['TIME_PERIOD']}; the query no longer selects one series per pair")
        out[key] = value * 1_000_000
    return [(when, lender, borrower, value) for (when, lender, borrower), value in out.items()]


def ingest(conn: psycopg.Connection, http: httpx.Client) -> dict:
    # Country codes only: the BIS's two-letter codes for groups of countries must not be read as countries.
    areas = {code: v for code, v in area_lookup(conn).items() if len(code) == 2 and code.isalpha()}
    aggregates = {r[0] for r in conn.execute("select iso3 from countries where is_aggregate")}
    areas = {code: v for code, v in areas.items() if v[0] not in aggregates}
    if not areas:
        raise SystemExit("Countries are not loaded. Run `m360 ingest countries` first.")
    with ingestion_run(conn, DATASET_ID, {"quarters": QUARTERS}) as (run_id, stats):
        url = f"{URL}?format=csv&lastNObservations={QUARTERS}"
        resp = request(http, "GET", url, timeout=180)
        resp.raise_for_status()
        rows = parse(resp.content, areas)
        if not rows:
            raise RuntimeError("BIS banking statistics parsed to zero rows; the format may have changed")
        raw_id = save_raw(conn, DATASET_ID, run_id, url, resp.content, resp.headers.get("content-type"))
        stats["raw_records"] += 1
        quarters = sorted({r[0] for r in rows})
        with conn.cursor() as cur:
            cur.execute("delete from bank_claims where period_start = any(%s)", (quarters,))
            cur.executemany(
                "insert into bank_claims (period_start, lender_iso3, borrower_iso3, value_usd, raw_record_id) values (%s,%s,%s,%s,%s)",
                [(*r, raw_id) for r in rows],
            )
        stats["observations_seen"] += len(rows)
        stats["observations_new"] += len(rows)
        conn.commit()
    return {"quarters": [q.isoformat() for q in quarters], "lenders": len({r[1] for r in rows}), "rows": len(rows), **stats}
