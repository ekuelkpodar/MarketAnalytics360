"""Industry data for countries other than the United States. No keys needed.

- ILOSTAT: employment by ISIC Rev. 4 section, for most countries, from labor force surveys.
- Eurostat: gross value added and employment by NACE Rev. 2 industry for European countries.
  NACE Rev. 2 matches ISIC Rev. 4 at the section and division level, so single sections
  ('C') and single divisions ('C29') are stored against the ISIC code; Eurostat's combined
  branches ('C10-C12') have no single ISIC code and are skipped.

Both carry only current values, so a revision appears as a new vintage dated the day we
retrieve it.
"""

import csv
import io
import json
import re
from datetime import date

import httpx
import psycopg

from ..db import ingestion_run
from ..http import request
from ..store import Obs, SeriesDef, record_observations, save_raw, upsert_series

ILO_DATASET = "ilo-employment-industry"
ILO_URL = "https://rplumber.ilo.org/data/indicator/?id=EMP_TEMP_SEX_ECO_NB_A&sex=SEX_T&timefrom={start}&format=.csv"
EUROSTAT_DATASET = "eurostat-industry"
EUROSTAT_URL = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/{table}?format=JSON&unit={unit}&na_item={item}&sinceTimePeriod={start}"
EUROSTAT_TABLES = [
    # table, unit, item, measure, unit text, label
    ("nama_10_a64", "CP_MEUR", "B1G", "industry_value_added", "million EUR, current prices", "Gross value added"),
    ("nama_10_a64_e", "THS_PER", "EMP_DC", "industry_employment", "thousand persons", "Employment"),
]
# Eurostat's own country codes where they differ from ISO.
EUROSTAT_GEO = {"EL": "GR", "UK": "GB"}
TOTAL = "TOTAL"


def _lookups(conn: psycopg.Connection) -> tuple[dict[str, tuple[str, str]], dict[str, str]]:
    rows = conn.execute("select iso2, iso3, name from countries where not is_aggregate").fetchall()
    if not rows:
        raise SystemExit("Countries are not loaded. Run `m360 ingest countries` first.")
    isic = dict(conn.execute("select code, title from isic_codes").fetchall())
    if not isic:
        raise SystemExit("ISIC is not loaded. Run `m360 setup` first.")
    areas = {r[1]: (r[1], r[2]) for r in rows}
    areas.update({r[0]: (r[1], r[2]) for r in rows if r[0]})
    return areas, isic


def parse_ilo(body: bytes, areas: dict[str, tuple[str, str]], isic: dict[str, str]) -> tuple[list[SeriesDef], list[Obs]]:
    reader = csv.DictReader(io.StringIO(body.decode("utf-8-sig")))
    if not reader.fieldnames or not {"ref_area", "classif1", "time", "obs_value", "obs_status"} <= set(reader.fieldnames):
        raise RuntimeError("Unexpected ILOSTAT response; the format may have changed")
    defs: dict[str, SeriesDef] = {}
    obs: list[Obs] = []
    for r in reader:
        m = re.fullmatch(r"ECO_ISIC4_([A-U]|TOTAL)", r["classif1"])
        if not m or r["ref_area"] not in areas or not r["obs_value"] or not r["time"].isdigit():
            continue
        code = m.group(1)
        iso3, name = areas[r["ref_area"]]
        total = code == TOTAL
        key = f"{iso3}:{code}"
        defs.setdefault(key, SeriesDef(
            key=key,
            name=f"Employment, {'all industries' if total else isic[code]}: {name}",
            measure="industry_employment_total" if total else "industry_employment",
            unit="thousand persons", frequency="annual", geography=name, country_iso3=iso3, isic_code=None if total else code,
        ))
        # ILOSTAT flags: B break in series, U unreliable. Kept with the flag so the reader can see it.
        obs.append(Obs(key, date(int(r["time"]), 1, 1), r["obs_value"], r["obs_status"] or None))
    return list(defs.values()), obs


def parse_eurostat(body: bytes, measure: str, unit: str, label: str, areas: dict[str, tuple[str, str]], isic: dict[str, str]) -> tuple[list[SeriesDef], list[Obs]]:
    try:
        data = json.loads(body)
        dims, sizes, values = data["id"], data["size"], data["value"]
        index = {d: data["dimension"][d]["category"]["index"] for d in dims}
    except (ValueError, KeyError, TypeError):
        raise RuntimeError("Unexpected Eurostat response; the format may have changed") from None
    if not {"nace_r2", "geo", "time"} <= set(dims):
        raise RuntimeError("Unexpected Eurostat dimensions; the format may have changed")
    status = data.get("status", {})
    strides = [1] * len(dims)
    for i in range(len(dims) - 2, -1, -1):
        strides[i] = strides[i + 1] * sizes[i + 1]
    position = {d: {pos: code for code, pos in index[d].items()} for d in dims}
    defs: dict[str, SeriesDef] = {}
    obs: list[Obs] = []
    for flat, value in values.items():
        if value is None:
            continue
        coords, rest = {}, int(flat)
        for d, stride in zip(dims, strides):
            coords[d] = position[d][rest // stride]
            rest %= stride
        nace, geo, year = coords["nace_r2"], coords["geo"], coords["time"]
        geo = EUROSTAT_GEO.get(geo, geo)
        if geo not in areas or not year.isdigit():
            continue
        if nace == TOTAL:
            code = None
        elif re.fullmatch(r"[A-U]", nace):
            code = nace
        elif re.fullmatch(r"[A-U]\d\d", nace):
            code = nace[1:]
        else:
            continue  # a combined branch with no single ISIC code
        if code is not None and code not in isic:
            continue
        iso3, name = areas[geo]
        key = f"{iso3}:{nace}:{measure}"
        defs.setdefault(key, SeriesDef(
            key=key,
            name=f"{label}, {'all industries' if code is None else isic[code]}: {name}",
            measure=f"{measure}_total" if code is None else measure,
            unit=unit, frequency="annual", geography=name, country_iso3=iso3, isic_code=code,
        ))
        # Eurostat flags such as 'p' (provisional) are kept with the value.
        obs.append(Obs(key, date(int(year), 1, 1), value, status.get(flat) or None))
    return list(defs.values()), obs


def _store(conn, dataset_id, run_id, stats, url, resp, defs, observations, today):
    if not observations:
        raise RuntimeError(f"{dataset_id} parsed to zero observations; the format may have changed")
    raw_id = save_raw(conn, dataset_id, run_id, url, resp.content, resp.headers.get("content-type"))
    ids = upsert_series(conn, dataset_id, defs)
    stats["raw_records"] += 1
    stats["observations_seen"] += len(observations)
    stats["observations_new"] += record_observations(conn, ids, observations, raw_id, today)
    conn.commit()
    return len(defs)


def ingest_ilo(conn: psycopg.Connection, http: httpx.Client, start_year: int = 2010, today: date | None = None) -> dict:
    areas, isic = _lookups(conn)
    with ingestion_run(conn, ILO_DATASET, {"start_year": start_year}) as (run_id, stats):
        url = ILO_URL.format(start=start_year)
        resp = request(http, "GET", url, timeout=300)
        resp.raise_for_status()
        defs, observations = parse_ilo(resp.content, areas, isic)
        series = _store(conn, ILO_DATASET, run_id, stats, url, resp, defs, observations, today or date.today())
    return {"series": series, **stats}


def ingest_eurostat(conn: psycopg.Connection, http: httpx.Client, start_year: int = 2010, today: date | None = None) -> dict:
    areas, isic = _lookups(conn)
    series = 0
    with ingestion_run(conn, EUROSTAT_DATASET, {"start_year": start_year}) as (run_id, stats):
        for table, unit_code, item, measure, unit, label in EUROSTAT_TABLES:
            url = EUROSTAT_URL.format(table=table, unit=unit_code, item=item, start=start_year)
            resp = request(http, "GET", url, timeout=300)
            resp.raise_for_status()
            defs, observations = parse_eurostat(resp.content, measure, unit, label, areas, isic)
            series += _store(conn, EUROSTAT_DATASET, run_id, stats, url, resp, defs, observations, today or date.today())
    return {"series": series, **stats}
