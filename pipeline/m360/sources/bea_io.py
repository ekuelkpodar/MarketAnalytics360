"""BEA input-output accounts: the detailed "use" table for the latest benchmark year. No key needed.

Each column is an industry (or a final-use category) and each row a commodity; a cell is what
that user bought of that commodity, in millions of dollars. The table is published about every
five years. It is stored whole and replaced when re-loaded; the downloaded file is kept as the
raw record.
"""

import io

import httpx
import openpyxl
import psycopg

from ..db import ingestion_run
from ..http import request
from ..store import save_raw

DATASET_ID = "bea-io-use"
YEAR = 2017
URL = f"https://apps.bea.gov/industry/xls/io-annual/Use_SUT_Framework_{YEAR}_DET.xlsx"
INTERMEDIATE_TOTAL, USE_TOTAL = "T001", "T019"
# Rows below the commodities that describe each industry.
INDUSTRY_ROWS = {"T005": "total_intermediate", "V00100": "compensation", "VABAS": "value_added", "T018": "total_output"}


def number(cell) -> float | None:
    if cell is None or cell == "":
        return None
    try:
        return float(cell)
    except (TypeError, ValueError):
        return None


def parse(body: bytes, year: int = YEAR) -> dict:
    try:
        sheet = openpyxl.load_workbook(io.BytesIO(body), read_only=True)[str(year)]
    except Exception as exc:
        raise RuntimeError(f"The use table could not be read ({type(exc).__name__}); the format may have changed") from None
    rows = list(sheet.iter_rows(values_only=True))
    head = next((i for i, r in enumerate(rows) if r and r[0] == "Code"), None)
    if head is None or head == 0 or INTERMEDIATE_TOTAL not in rows[head] or USE_TOTAL not in rows[head]:
        raise RuntimeError("The use table has no 'Code' header row with its totals; the format may have changed")
    codes, titles = rows[head], rows[head - 1]
    mid, end = codes.index(INTERMEDIATE_TOTAL), codes.index(USE_TOTAL)
    users = {
        col: {"code": str(codes[col]), "title": " ".join(str(titles[col]).split()), "kind": "industry" if col < mid else "final"}
        for col in range(2, end)
        if col != mid and codes[col]
    }
    commodities, cells = [], []
    stop = next((i for i in range(head + 1, len(rows)) if rows[i] and rows[i][0] == "T005"), None)
    if stop is None:
        raise RuntimeError("The use table has no 'Total intermediate inputs' row; the format may have changed")
    for r in rows[head + 1 : stop]:
        if not r or not r[0]:
            continue
        code = str(r[0])
        commodities.append({"code": code, "title": " ".join(str(r[1]).split()), "total_intermediate_use": number(r[mid]), "total_use": number(r[end])})
        for col, user in users.items():
            value = number(r[col])
            if value:
                cells.append((code, user["code"], value))
    for r in rows[stop:]:
        field = INDUSTRY_ROWS.get(str(r[0])) if r and r[0] else None
        if field:
            for col, user in users.items():
                if user["kind"] == "industry":
                    user[field] = number(r[col])
    return {"users": list(users.values()), "commodities": commodities, "cells": cells}


def ingest(conn: psycopg.Connection, http: httpx.Client, year: int = YEAR) -> dict:
    with ingestion_run(conn, DATASET_ID, {"year": year}) as (run_id, stats):
        resp = request(http, "GET", URL)
        resp.raise_for_status()
        table = parse(resp.content, year)
        industries = [u for u in table["users"] if u["kind"] == "industry"]
        if len(table["cells"]) < 100 and len(industries) > 50 or not table["cells"] or any(u.get("total_output") is None for u in industries[:1]):
            raise RuntimeError("The use table parsed to too little data; the format may have changed")
        raw_id = save_raw(conn, DATASET_ID, run_id, URL, resp.content, resp.headers.get("content-type"))
        conn.execute("delete from io_use where year = %s", (year,))
        conn.execute("delete from io_users where year = %s", (year,))
        conn.execute("delete from io_commodities where year = %s", (year,))
        for u in table["users"]:
            conn.execute(
                "insert into io_users (year, code, title, kind, total_output, total_intermediate, value_added, compensation) values (%s,%s,%s,%s,%s,%s,%s,%s)",
                (year, u["code"], u["title"], u["kind"], u.get("total_output"), u.get("total_intermediate"), u.get("value_added"), u.get("compensation")),
            )
        for c in table["commodities"]:
            conn.execute(
                "insert into io_commodities (year, code, title, total_intermediate_use, total_use) values (%s,%s,%s,%s,%s)",
                (year, c["code"], c["title"], c["total_intermediate_use"], c["total_use"]),
            )
        with conn.cursor().copy("copy io_use (year, commodity_code, user_code, value, raw_record_id) from stdin") as copy:
            for commodity, user, value in table["cells"]:
                copy.write_row((year, commodity, user, value, raw_id))
        stats["raw_records"] += 1
        stats["observations_seen"] += len(table["cells"])
        stats["observations_new"] += len(table["cells"])
        conn.commit()
    return {"year": year, "industries": len(industries), "commodities": len(table["commodities"]), "cells": len(table["cells"]), **stats}
