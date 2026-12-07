"""World Bank commodity prices (the "Pink Sheet"): monthly prices in nominal US dollars.
No key needed.

The workbook's address changes with each edition, so the job reads the World Bank's commodity
markets page and follows the link to the current monthly file. The file carries only current
values, so a revision appears as a new vintage dated the day we retrieve it.
"""

import io
import re
from datetime import date

import httpx
import openpyxl
import psycopg

from ..db import ingestion_run
from ..http import request
from ..store import Obs, SeriesDef, record_observations, save_raw, upsert_series

DATASET_ID = "wb-commodities"
PAGE_URL = "https://www.worldbank.org/en/research/commodity-markets"
LINK = re.compile(r'https://thedocs\.worldbank\.org/[^"\']*CMO-Historical-Data-Monthly\.xlsx')
WORLD = "WLD"


def find_link(page: bytes) -> str:
    m = LINK.search(page.decode("utf-8", "replace"))
    if not m:
        raise RuntimeError("The World Bank commodity page no longer links to the monthly price file")
    return m.group(0)


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")


def parse(body: bytes, start_year: int) -> tuple[list[SeriesDef], list[Obs], str]:
    """Read the 'Monthly Prices' sheet: a row of names, a row of units, then one row per month.
    Cells the World Bank leaves as '…' or blank are skipped."""
    try:
        sheet = openpyxl.load_workbook(io.BytesIO(body), read_only=True)["Monthly Prices"]
    except Exception as exc:
        raise RuntimeError(f"The commodity price file could not be read ({type(exc).__name__}); the format may have changed") from None
    rows = list(sheet.iter_rows(values_only=True))
    first = next((i for i, r in enumerate(rows) if isinstance(r[0], str) and re.fullmatch(r"\d{4}M\d{2}", r[0])), None)
    if first is None or first < 2:
        raise RuntimeError("The commodity price sheet has no monthly rows; the format may have changed")
    names, units = rows[first - 2], rows[first - 1]
    updated = next((str(r[0]) for r in rows[:first] if r[0] and "pdated" in str(r[0])), "")
    defs: dict[int, SeriesDef] = {}
    for col in range(1, len(names)):
        if names[col] and units[col]:
            name = " ".join(str(names[col]).replace("*", "").split())
            unit = "USD per " + str(units[col]).strip("()$/ ").strip()
            defs[col] = SeriesDef(key=slug(name), name=f"{name}, world price", measure="commodity_price", unit=unit,
                                  frequency="monthly", geography="World", country_iso3=WORLD)
    obs: list[Obs] = []
    for r in rows[first:]:
        if not isinstance(r[0], str) or int(r[0][:4]) < start_year:
            continue
        period = date(int(r[0][:4]), int(r[0][5:]), 1)
        for col, d in defs.items():
            if isinstance(r[col], (int, float)):
                obs.append(Obs(d.key, period, round(float(r[col]), 6)))
    used = {o.series_key for o in obs}
    return [d for d in defs.values() if d.key in used], obs, updated


def ingest(conn: psycopg.Connection, http: httpx.Client, start_year: int = 2000, today: date | None = None) -> dict:
    today = today or date.today()
    if conn.execute("select 1 from countries where iso3 = %s", (WORLD,)).fetchone() is None:
        raise SystemExit("Countries are not loaded. Run `m360 ingest countries` first.")
    with ingestion_run(conn, DATASET_ID, {"start_year": start_year}) as (run_id, stats):
        page = request(http, "GET", PAGE_URL)
        page.raise_for_status()
        url = find_link(page.content)
        resp = request(http, "GET", url)
        resp.raise_for_status()
        defs, observations, updated = parse(resp.content, start_year)
        if not observations:
            raise RuntimeError("The commodity price file parsed to zero observations; the format may have changed")
        raw_id = save_raw(conn, DATASET_ID, run_id, url, resp.content, resp.headers.get("content-type"))
        ids = upsert_series(conn, DATASET_ID, defs)
        stats["raw_records"] += 1
        stats["observations_seen"] += len(observations)
        stats["observations_new"] += record_observations(conn, ids, observations, raw_id, today)
        conn.commit()
    return {"file": url, "edition": updated, "series": len(defs), **stats}
