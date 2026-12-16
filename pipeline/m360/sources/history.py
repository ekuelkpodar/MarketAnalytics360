"""Long U.S. financial and economic history used by the regime and portfolio research engines.
None of these need a key.

- FRED, through its public CSV download (fredgraph.csv). This returns current values only, so a
  revision appears as a new vintage dated the day we retrieve it. The keyed `fred` job keeps the
  publisher's own real-time vintages (ALFRED) for the series it covers.
- Kenneth R. French Data Library: 49 industry portfolios (value-weighted, monthly) and the
  Fama-French factors, including the one-month Treasury bill return. Returns are in percent per
  month as published; missing months (-99.99 or -999) are left out, never filled.
- AQR Capital Management: time-series momentum factor returns (Moskowitz, Ooi and Pedersen,
  2012), monthly excess returns of long/short futures strategies. AQR's terms restrict
  redistribution, so the registry marks the source 'restricted': the values feed research
  calculations and are not served raw.
- Cboe: the VIX index, daily, reduced to the last published value of each month. VIX is an
  implied-volatility index, not an investable return series.
"""

import csv
import io
import zipfile
from dataclasses import dataclass
from datetime import date, datetime

import httpx
import openpyxl
import psycopg

from ..db import ingestion_run
from ..http import request
from ..store import Obs, SeriesDef, record_observations, save_raw, upsert_series

FRED_DATASET = "fred-history"
FRED_URL = "https://fred.stlouisfed.org/graph/fredgraph.csv?id={id}"


@dataclass(frozen=True)
class FredSeries:
    id: str
    name: str
    unit: str


FRED_SERIES: list[FredSeries] = [
    FredSeries("CPIAUCNS", "Consumer price index, all urban consumers, not seasonally adjusted", "index, 1982-84 = 100"),
    FredSeries("INDPRO", "Industrial production index", "index, 2017 = 100"),
    FredSeries("PAYEMS", "Nonfarm payroll employment", "thousands of persons"),
    FredSeries("UNRATE", "Unemployment rate", "% of labor force"),
    FredSeries("TB3MS", "Three-month Treasury bill, secondary market rate", "% per year"),
    FredSeries("GS10", "Ten-year Treasury, constant maturity yield", "% per year"),
    FredSeries("FEDFUNDS", "Federal funds effective rate", "% per year"),
    FredSeries("BAA", "Moody's Baa corporate bond yield", "% per year"),
    FredSeries("AAA", "Moody's Aaa corporate bond yield", "% per year"),
    FredSeries("USREC", "NBER recession indicator (1 = recession month)", "0 or 1"),
    FredSeries("WTISPLC", "West Texas Intermediate crude oil spot price", "USD per barrel"),
    FredSeries("M2SL", "M2 money stock", "billions of USD"),
    FredSeries("PPIACO", "Producer price index, all commodities", "index, 1982 = 100"),
]

FF_DATASET = "ff-industry-49"
FF_FACTORS_DATASET = "ff-factors"
FF_BASE = "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/"
FF_INDUSTRY_URL = FF_BASE + "49_Industry_Portfolios_CSV.zip"
FF_FACTORS_URL = FF_BASE + "F-F_Research_Data_Factors_CSV.zip"

AQR_DATASET = "aqr-tsmom"
AQR_URL = "https://www.aqr.com/-/media/AQR/Documents/Insights/Data-Sets/Time-Series-Momentum-Factors-Monthly.xlsx"
AQR_COLUMNS = {
    "TSMOM": ("tsmom_all", "Time-series momentum, all asset classes"),
    "TSMOM^CM": ("tsmom_commodities", "Time-series momentum, commodities"),
    "TSMOM^EQ": ("tsmom_equities", "Time-series momentum, equity indices"),
    "TSMOM^FI": ("tsmom_fixed_income", "Time-series momentum, fixed income"),
    "TSMOM^FX": ("tsmom_currencies", "Time-series momentum, currencies"),
}

VIX_DATASET = "cboe-vix"
VIX_URL = "https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv"

US = "USA"


def _month(year: int, month: int) -> date:
    return date(year, month, 1)


# ---------------------------------------------------------------- FRED


def parse_fred(body: bytes, series_id: str) -> list[Obs]:
    """fredgraph.csv: a header row (observation_date or DATE, then the id), one row per period.
    '.' marks a missing value and is skipped."""
    rows = list(csv.reader(io.StringIO(body.decode("utf-8-sig"))))
    if not rows or len(rows[0]) < 2 or rows[0][1].strip() != series_id:
        raise RuntimeError(f"FRED returned an unexpected file for {series_id}")
    out = []
    for r in rows[1:]:
        if len(r) < 2 or r[1].strip() in ("", "."):
            continue
        d = datetime.strptime(r[0].strip(), "%Y-%m-%d").date()
        out.append(Obs(series_id, d, float(r[1])))
    return out


def ingest_fred(conn: psycopg.Connection, http: httpx.Client, today: date | None = None, only: list[str] | None = None) -> dict:
    today = today or date.today()
    wanted = [s for s in FRED_SERIES if not only or s.id in only]
    with ingestion_run(conn, FRED_DATASET, {"series": [s.id for s in wanted]}) as (run_id, stats):
        for s in wanted:
            url = FRED_URL.format(id=s.id)
            resp = request(http, "GET", url)
            resp.raise_for_status()
            obs = parse_fred(resp.content, s.id)
            if not obs:
                raise RuntimeError(f"FRED returned no observations for {s.id}")
            raw = save_raw(conn, FRED_DATASET, run_id, url, resp.content, resp.headers.get("content-type"))
            ids = upsert_series(conn, FRED_DATASET, [SeriesDef(s.id, s.name, f"fred:{s.id}", s.unit, "monthly", "United States", country_iso3=US)])
            stats["raw_records"] += 1
            stats["observations_seen"] += len(obs)
            stats["observations_new"] += record_observations(conn, ids, obs, raw, today)
        conn.commit()
    return {"series": len(wanted), **stats}


# ---------------------------------------------------------------- Kenneth French library


def _unzip_csv(body: bytes) -> str:
    try:
        with zipfile.ZipFile(io.BytesIO(body)) as z:
            name = next(n for n in z.namelist() if n.lower().endswith(".csv"))
            return z.read(name).decode("latin-1")
    except (zipfile.BadZipFile, StopIteration):
        raise RuntimeError("The French data library file is not the expected zipped CSV; the format may have changed") from None


def _monthly_block(text: str, title: str | None) -> tuple[list[str], list[list[str]]]:
    """The section that starts after `title` (or the first header row when None): a header row
    starting with ',' then rows starting with YYYYMM, ending at the first other row."""
    lines = text.splitlines()
    start = 0
    if title:
        start = next((i for i, l in enumerate(lines) if l.strip() == title), -1)
        if start < 0:
            raise RuntimeError(f"The French data file has no section {title!r}; the format may have changed")
    head = next((i for i in range(start, len(lines)) if lines[i].startswith(",")), None)
    if head is None:
        raise RuntimeError("The French data file has no header row; the format may have changed")
    names = [c.strip() for c in lines[head].split(",")[1:]]
    rows = []
    for l in lines[head + 1:]:
        cells = [c.strip() for c in l.split(",")]
        if not cells[0].isdigit() or len(cells[0]) != 6:
            break
        rows.append(cells)
    return names, rows


def _missing(v: str) -> bool:
    return v in ("", "-99.99", "-999", "-99.990")


def parse_ff_industries(text: str) -> tuple[list[SeriesDef], list[Obs]]:
    names, rows = _monthly_block(text, "Average Value Weighted Returns -- Monthly")
    if len(names) != 49:
        raise RuntimeError(f"Expected 49 industry portfolios, found {len(names)}")
    defs = [SeriesDef(f"ff49_{n.lower()}", f"Fama-French 49 industries: {n}, value-weighted total return", "ff49_return_vw",
                      "% per month", "monthly", "United States", country_iso3=US) for n in names]
    obs = []
    for r in rows:
        period = _month(int(r[0][:4]), int(r[0][4:]))
        for d, v in zip(defs, r[1:]):
            if not _missing(v):
                obs.append(Obs(d.key, period, float(v)))
    return defs, obs


FF_FACTOR_NAMES = {"Mkt-RF": ("mkt_rf", "Market return minus the one-month Treasury bill"),
                   "SMB": ("smb", "Small minus big"), "HML": ("hml", "High minus low book-to-market"),
                   "RF": ("rf", "One-month Treasury bill return")}


def parse_ff_factors(text: str) -> tuple[list[SeriesDef], list[Obs]]:
    names, rows = _monthly_block(text, None)
    if names[:4] != ["Mkt-RF", "SMB", "HML", "RF"]:
        raise RuntimeError(f"Unexpected Fama-French factor columns {names}")
    defs = [SeriesDef(FF_FACTOR_NAMES[n][0], f"Fama-French factor: {FF_FACTOR_NAMES[n][1]}", "ff_factor", "% per month",
                      "monthly", "United States", country_iso3=US) for n in names[:4]]
    obs = []
    for r in rows:
        period = _month(int(r[0][:4]), int(r[0][4:]))
        for d, v in zip(defs, r[1:5]):
            if not _missing(v):
                obs.append(Obs(d.key, period, float(v)))
    return defs, obs


def _ingest_text(conn, http, dataset: str, url: str, parser, today: date) -> dict:
    with ingestion_run(conn, dataset, {"url": url}) as (run_id, stats):
        resp = request(http, "GET", url)
        resp.raise_for_status()
        defs, obs = parser(resp.content)
        if not obs:
            raise RuntimeError(f"{dataset} parsed to zero observations; the format may have changed")
        raw = save_raw(conn, dataset, run_id, url, resp.content, resp.headers.get("content-type"))
        ids = upsert_series(conn, dataset, defs)
        stats["raw_records"] += 1
        stats["observations_seen"] += len(obs)
        stats["observations_new"] += record_observations(conn, ids, obs, raw, today)
        conn.commit()
    return {"series": len(defs), **stats}


# ---------------------------------------------------------------- AQR


def parse_aqr(body: bytes) -> tuple[list[SeriesDef], list[Obs]]:
    try:
        sheet = openpyxl.load_workbook(io.BytesIO(body), read_only=True, data_only=True)["TSMOM Factors"]
    except Exception as exc:
        raise RuntimeError(f"The AQR file could not be read ({type(exc).__name__}); the format may have changed") from None
    rows = list(sheet.iter_rows(values_only=True))
    head = next((i for i, r in enumerate(rows) if r and "TSMOM" in [str(c) for c in r if c]), None)
    if head is None:
        raise RuntimeError("The AQR file has no TSMOM header row; the format may have changed")
    cols = {i: AQR_COLUMNS[str(c)] for i, c in enumerate(rows[head]) if str(c) in AQR_COLUMNS}
    defs = [SeriesDef(key, f"AQR {label} (excess return)", "aqr_tsmom_excess_return", "% per month", "monthly",
                      "Global futures markets") for key, label in cols.values()]
    obs = []
    for r in rows[head + 1:]:
        if not isinstance(r[0], datetime):
            continue
        period = _month(r[0].year, r[0].month)
        for i, (key, _) in cols.items():
            if isinstance(r[i], (int, float)):
                obs.append(Obs(key, period, round(float(r[i]) * 100, 8)))
    return defs, obs


# ---------------------------------------------------------------- Cboe VIX


def parse_vix(body: bytes) -> tuple[list[SeriesDef], list[Obs]]:
    """DATE (MM/DD/YYYY), OPEN, HIGH, LOW, CLOSE. Keeps the last close of each month and the
    month's average close."""
    rows = list(csv.reader(io.StringIO(body.decode("utf-8-sig"))))
    if not rows or [c.strip().upper() for c in rows[0][:5]] != ["DATE", "OPEN", "HIGH", "LOW", "CLOSE"]:
        raise RuntimeError("The Cboe VIX file has unexpected columns; the format may have changed")
    last: dict[date, tuple[date, float]] = {}
    sums: dict[date, list[float]] = {}
    for r in rows[1:]:
        try:
            d = datetime.strptime(r[0].strip(), "%m/%d/%Y").date()
            v = float(r[4])
        except (ValueError, IndexError):
            continue
        m = _month(d.year, d.month)
        if m not in last or d > last[m][0]:
            last[m] = (d, v)
        sums.setdefault(m, []).append(v)
    defs = [SeriesDef("vix_month_end", "Cboe VIX index, last close of the month", "vix", "index points (annualized % volatility)", "monthly", "United States", country_iso3=US),
            SeriesDef("vix_month_avg", "Cboe VIX index, average close of the month", "vix", "index points (annualized % volatility)", "monthly", "United States", country_iso3=US)]
    obs = [Obs("vix_month_end", m, v) for m, (_, v) in sorted(last.items())]
    obs += [Obs("vix_month_avg", m, round(sum(vs) / len(vs), 4)) for m, vs in sorted(sums.items())]
    return defs, obs


def ingest(conn: psycopg.Connection, http: httpx.Client, today: date | None = None) -> dict:
    """Every history dataset. One publisher being down must not stop the others."""
    today = today or date.today()
    jobs = {
        FRED_DATASET: lambda: ingest_fred(conn, http, today),
        FF_DATASET: lambda: _ingest_text(conn, http, FF_DATASET, FF_INDUSTRY_URL, lambda b: parse_ff_industries(_unzip_csv(b)), today),
        FF_FACTORS_DATASET: lambda: _ingest_text(conn, http, FF_FACTORS_DATASET, FF_FACTORS_URL, lambda b: parse_ff_factors(_unzip_csv(b)), today),
        AQR_DATASET: lambda: _ingest_text(conn, http, AQR_DATASET, AQR_URL, parse_aqr, today),
        VIX_DATASET: lambda: _ingest_text(conn, http, VIX_DATASET, VIX_URL, parse_vix, today),
    }
    result = {}
    for name, job in jobs.items():
        try:
            result[name] = job()
        except Exception as exc:
            conn.rollback()
            result[name] = {"error": f"{type(exc).__name__}: {exc}"[:300]}
    if all("error" in r for r in result.values()):
        raise RuntimeError(f"Every history dataset failed: {result}")
    return result
