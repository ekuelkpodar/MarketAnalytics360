"""World Bank WITS TradeStats: annual goods trade by partner and by product group. No key needed.

The figures are what each reporting country declared to UN Comtrade, in thousands of US
dollars; they are stored in dollars. Product groups come in one request for all reporters;
partners need one request per reporter. Each reporter is loaded for its newest year among
those asked for. A year is replaced as a whole when it is re-loaded.
"""

import json
from datetime import date

import httpx
import psycopg

from ..db import ingestion_run
from ..http import request
from ..store import save_raw

DATASET_ID = "wits-trade"
BASE = "https://wits.worldbank.org/API/V1/SDMX/V21/datasource/tradestats-trade"
INDICATORS = {"export": "XPRT-TRD-VL", "import": "MPRT-TRD-VL"}
# Sector groups by HS chapter. WITS also returns overlapping groupings, which are left out.
SECTORS_PREFIX = tuple(f"{n:02d}-" for n in range(1, 100))


def parse(body: bytes) -> list[dict]:
    """Rows of {reporter, partner, product, product_name, year, value_usd}."""
    try:
        data = json.loads(body)
        dims = data["structure"]["dimensions"]
        names = [d["id"] for d in dims["series"]]
        values = {d["id"]: d["values"] for d in dims["series"]}
        years = [v["id"] for v in dims["observation"][0]["values"]]
        series = data["dataSets"][0]["series"]
    except (ValueError, KeyError, IndexError, TypeError):
        raise RuntimeError("Unexpected WITS response; the format may have changed") from None
    if not {"REPORTER", "PARTNER", "PRODUCTCODE"} <= set(names):
        raise RuntimeError("Unexpected WITS dimensions; the format may have changed")
    out = []
    for key, s in series.items():
        at = dict(zip(names, (int(i) for i in key.split(":"))))
        product = values["PRODUCTCODE"][at["PRODUCTCODE"]]
        for pos, cell in s["observations"].items():
            if cell and cell[0] is not None:
                out.append({
                    "reporter": values["REPORTER"][at["REPORTER"]]["id"], "partner": values["PARTNER"][at["PARTNER"]]["id"],
                    "product": product["id"], "product_name": product["name"], "year": int(years[int(pos)]),
                    "value_usd": round(float(cell[0]) * 1000, 2),
                })
    return out


def _get(http: httpx.Client, path: str) -> httpx.Response | None:
    """WITS answers 404 when it has no records for the query; that is not an error."""
    resp = request(http, "GET", f"{BASE}/{path}?format=JSON", timeout=180)
    if resp.status_code == 404:
        return None
    resp.raise_for_status()
    return resp


def ingest(conn: psycopg.Connection, http: httpx.Client, years: list[int] | None = None, reporters: list[str] | None = None) -> dict:
    years = sorted(years or [date.today().year - 3, date.today().year - 4], reverse=True)
    known = {r[0] for r in conn.execute("select iso3 from countries where not is_aggregate")}
    if not known:
        raise SystemExit("Countries are not loaded. Run `m360 ingest countries` first.")
    world = "WLD"
    counts = {"reporters": 0, "partner_rows": 0, "product_rows": 0, "skipped_requests": 0}
    with ingestion_run(conn, DATASET_ID, {"years": years, "reporters": reporters}) as (run_id, stats):
        newest: dict[str, int] = {}
        products: list[tuple] = []
        for year in years:
            for flow, indicator in INDICATORS.items():
                path = f"reporter/all/year/{year}/partner/wld/product/all/indicator/{indicator}"
                resp = _get(http, path)
                if resp is None:
                    continue
                raw_id = save_raw(conn, DATASET_ID, run_id, f"{BASE}/{path}", resp.content, resp.headers.get("content-type"))
                stats["raw_records"] += 1
                for r in parse(resp.content):
                    if r["reporter"] not in known or (reporters and r["reporter"] not in reporters):
                        continue
                    newest.setdefault(r["reporter"], year)  # years run newest first
                    if newest[r["reporter"]] == year and (r["product"] == "Total" or r["product"].startswith(SECTORS_PREFIX)):
                        products.append((year, r["reporter"], r["product"], r["product_name"], flow, r["value_usd"], raw_id))
        if not products:
            raise RuntimeError("WITS returned no product rows for the requested years; the format may have changed")

        partners: list[tuple] = []
        for reporter, year in sorted(newest.items()):
            for flow, indicator in INDICATORS.items():
                path = f"reporter/{reporter.lower()}/year/{year}/partner/all/product/Total/indicator/{indicator}"
                try:
                    resp = _get(http, path)
                except httpx.HTTPError:
                    resp = None  # one reporter failing must not lose the others
                if resp is None:
                    counts["skipped_requests"] += 1
                    continue
                raw_id = save_raw(conn, DATASET_ID, run_id, f"{BASE}/{path}", resp.content, resp.headers.get("content-type"))
                stats["raw_records"] += 1
                for r in parse(resp.content):
                    # Of the partner groups WITS returns, only the world total is kept.
                    if r["partner"] != reporter and (r["partner"] == world or r["partner"] in known):
                        partners.append((year, reporter, r["partner"], flow, r["value_usd"], raw_id))

        for reporter, year in newest.items():
            conn.execute("delete from trade_products where reporter_iso3 = %s", (reporter,))
            conn.execute("delete from trade_partners where reporter_iso3 = %s", (reporter,))
        with conn.cursor().copy("copy trade_products (year, reporter_iso3, product_code, product_name, flow, value_usd, raw_record_id) from stdin") as copy:
            for row in products:
                copy.write_row(row)
        with conn.cursor().copy("copy trade_partners (year, reporter_iso3, partner_iso3, flow, value_usd, raw_record_id) from stdin") as copy:
            for row in dict(((p[0], p[1], p[2], p[3]), p) for p in partners).values():
                copy.write_row(row)
        counts.update(reporters=len(newest), partner_rows=len(partners), product_rows=len(products))
        stats["observations_seen"] += len(partners) + len(products)
        stats["observations_new"] += len(partners) + len(products)
        conn.commit()
    return {**counts, **stats}
