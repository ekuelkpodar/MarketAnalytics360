"""Monthly and quarterly country series from two SDMX services that answer in CSV without a
key: the Bank for International Settlements and the OECD.

Each flow is one request for every area at once. Areas are matched to the country list (BIS
uses two-letter codes, the OECD three-letter codes); areas that are not in the list, such as
publisher-specific groups, are skipped. Both services carry only current values, so a revision
appears as a new vintage dated the day we retrieve it.
"""

import csv
from decimal import Decimal
import io
from dataclasses import dataclass
from datetime import date

import httpx
import psycopg

from ..db import ingestion_run
from ..http import request
from ..store import Obs, SeriesDef, record_observations, save_raw, upsert_series

BIS = "https://stats.bis.org/api/v2/data/dataflow/BIS"
OECD = "https://sdmx.oecd.org/public/rest/data"
ECB = "https://data-api.ecb.europa.eu/service/data"
EURO_AREA = {"XM": "EMU", "EA20": "EMU", "EA19": "EMU", "U2": "EMU"}


@dataclass(frozen=True)
class Flow:
    url: str  # without the start period
    measure: str
    label: str
    unit: str
    frequency: str  # monthly, quarterly or annual
    area_column: str = "REF_AREA"
    start: str = "2000"
    # A publisher's outlook: years from the retrieval year onward are its projections.
    outlook: bool = False
    # Multiply published values by this, for sources that publish in millions.
    scale: int = 1
    # The publisher's series is daily; the last published day of each month is kept.
    daily: bool = False

    def request_url(self) -> str:
        if self.url.startswith(BIS):
            return f"{self.url}?format=csv&startPeriod={self.start}"
        if self.url.startswith(ECB):
            return f"{self.url}?format=csvdata&startPeriod={self.start}-01-01"
        return f"{self.url}?startPeriod={self.start}&format=csvfile"


FLOWS: dict[str, Flow] = {
    "bis-cpi": Flow(f"{BIS}/WS_LONG_CPI/1.0/M..771", "cpi_inflation", "Consumer prices, change on a year earlier", "% per year", "monthly"),
    "bis-reer": Flow(f"{BIS}/WS_EER/1.0/M.R.B.", "real_effective_exchange_rate", "Real effective exchange rate, broad basket", "index, 2020 = 100", "monthly"),
    "bis-property": Flow(f"{BIS}/WS_SPP/1.0/Q..R.628", "real_house_prices", "Residential property prices, adjusted for inflation", "index, 2010 = 100", "quarterly"),
    "bis-credit": Flow(f"{BIS}/WS_TC/2.0/Q..P.A.M.770.A", "private_credit_gdp", "Credit to the private non-financial sector", "% of GDP", "quarterly", area_column="BORROWERS_CTY"),
    "oecd-qna": Flow(f"{OECD}/OECD.SDD.NAD,DSD_NAMAIN1@DF_QNA_EXPENDITURE_GROWTH_OECD,/Q...S1..B1GQ......G1.", "gdp_growth_quarterly", "Real GDP, change on the previous quarter", "% per quarter", "quarterly", start="2000-Q1"),
    "oecd-cli": Flow(f"{OECD}/OECD.SDD.STES,DSD_STES@DF_CLI,/.M.LI...AA...H", "leading_indicator", "Composite leading indicator", "index, long-term trend = 100", "monthly", start="2000-01"),
    "oecd-unemployment": Flow(f"{OECD}/OECD.SDD.TPS,DSD_LFS@DF_IALFS_UNE_M,/..._Z.Y._T.Y_GE15..M", "unemployment_monthly", "Unemployment rate, seasonally adjusted", "% of labor force", "monthly", start="2000-01"),
    "oecd-industrial-production": Flow(f"{OECD}/OECD.SDD.STES,DSD_STES@DF_INDSERV,/.M.PRVM.IX.BTE.Y...", "industrial_production", "Industrial production, seasonally adjusted", "index, 2015 = 100", "monthly", start="2000-01"),
    "oecd-bond-yields": Flow(f"{OECD}/OECD.SDD.STES,DSD_STES@DF_FINMARK,/.M.IRLT......", "bond_yield_10y", "Long-term government bond yield", "% per year", "monthly", start="2000-01"),
    "oecd-short-rates": Flow(f"{OECD}/OECD.SDD.STES,DSD_STES@DF_FINMARK,/.M.IR3TIB......", "short_rate_3m", "Three-month interbank rate", "% per year", "monthly", start="2000-01"),
    "oecd-share-prices": Flow(f"{OECD}/OECD.SDD.STES,DSD_STES@DF_FINMARK,/.M.SHARE......", "share_prices", "Share prices", "index, 2015 = 100", "monthly", start="2000-01"),
    "bis-debt-service": Flow(f"{BIS}/WS_DSR/1.0/Q..P", "debt_service_ratio", "Debt service ratio, private non-financial sector", "% of income", "quarterly", area_column="BORROWERS_CTY"),
    "bis-credit-households": Flow(f"{BIS}/WS_TC/2.0/Q..H.A.M.770.A", "household_debt_gdp", "Credit to households", "% of GDP", "quarterly", area_column="BORROWERS_CTY"),
    "bis-credit-companies": Flow(f"{BIS}/WS_TC/2.0/Q..N.A.M.770.A", "corporate_debt_gdp", "Credit to non-financial companies", "% of GDP", "quarterly", area_column="BORROWERS_CTY"),
    "bis-credit-government": Flow(f"{BIS}/WS_TC/2.0/Q..G.A.N.770.A", "government_debt_gdp", "Credit to general government, nominal value", "% of GDP", "quarterly", area_column="BORROWERS_CTY"),
    # Claims of banks in all reporting countries on residents of each country, all sectors and instruments, amounts outstanding.
    "bis-cross-border-claims": Flow(f"{BIS}/WS_LBS_D_PUB/1.0/Q.S.C.A.TO1.A.5J.A.5A.A..N", "cross_border_bank_claims", "Foreign banks' cross-border claims", "current USD", "quarterly",
                                    area_column="L_CP_COUNTRY", start="2005", scale=1_000_000),
    "ecb-ciss": Flow(f"{ECB}/CISS/D..Z0Z.4F.EC.SS_CIN.IDX", "financial_stress", "Composite indicator of systemic stress", "index, 0 to 1", "monthly", start="2005", daily=True),
    "oecd-eo-growth": Flow(f"{OECD}/OECD.ECO.MAD,DSD_EO@DF_EO,/.GDPV_ANNPCT.A", "oecd_gdp_growth", "Real GDP growth, OECD estimate and projection", "% per year", "annual", start="2015", outlook=True),
    "oecd-eo-inflation": Flow(f"{OECD}/OECD.ECO.MAD,DSD_EO@DF_EO,/.CPI_YTYPCT.A", "oecd_inflation", "Consumer price inflation, OECD estimate and projection", "% per year", "annual", start="2015", outlook=True),
    "oecd-eo-unemployment": Flow(f"{OECD}/OECD.ECO.MAD,DSD_EO@DF_EO,/.UNR.A", "oecd_unemployment", "Unemployment rate, OECD estimate and projection", "% of labor force", "annual", start="2015", outlook=True),
}


def period_start(text: str, frequency: str) -> date | None:
    try:
        if frequency == "annual":
            return date(int(text), 1, 1)
        if frequency == "quarterly":
            year, quarter = text.split("-Q")
            return date(int(year), (int(quarter) - 1) * 3 + 1, 1)
        year, month = text.split("-")
        return date(int(year), int(month), 1)
    except (ValueError, TypeError):
        return None


def parse(body: bytes, flow: Flow, areas: dict[str, tuple[str, str]], today: date | None = None) -> tuple[list[SeriesDef], list[Obs]]:
    """Rows with no value, in another frequency, or for an area not in the country list are skipped."""
    reader = csv.DictReader(io.StringIO(body.decode("utf-8-sig")))
    needed = {"OBS_VALUE", "TIME_PERIOD", "FREQ", flow.area_column}
    if not reader.fieldnames or not needed <= set(reader.fieldnames):
        raise RuntimeError("Unexpected response; the format may have changed")
    want = "D" if flow.daily else {"monthly": "M", "quarterly": "Q", "annual": "A"}[flow.frequency]
    first_projection = (today or date.today()).year if flow.outlook else None
    defs: dict[str, SeriesDef] = {}
    seen: dict[tuple[str, date], str] = {}
    last_day: dict[tuple[str, date], str] = {}
    for r in reader:
        value = (r["OBS_VALUE"] or "").strip()
        area = r[flow.area_column]
        when = period_start(r["TIME_PERIOD"][:7] if flow.daily else r["TIME_PERIOD"], flow.frequency)
        if r["FREQ"] != want or area not in areas or value in ("", "NaN") or when is None:
            continue
        iso3, name = areas[area]
        defs.setdefault(iso3, SeriesDef(key=iso3, name=f"{flow.label}: {name}", measure=flow.measure, unit=flow.unit,
                                        frequency=flow.frequency, geography=name, country_iso3=iso3))
        if flow.daily:
            if r["TIME_PERIOD"] >= last_day.get((iso3, when), ""):
                last_day[(iso3, when)] = r["TIME_PERIOD"]
                seen[(iso3, when)] = value
            continue
        if (iso3, when) in seen and seen[(iso3, when)] != value:
            raise RuntimeError(f"Two different values for {iso3} {r['TIME_PERIOD']}; the query no longer selects one series per area")
        seen[(iso3, when)] = value
    if flow.scale != 1:
        seen = {k: str(Decimal(v) * flow.scale) for k, v in seen.items()}
    status = lambda when: "forecast" if first_projection is not None and when.year >= first_projection else None  # noqa: E731
    return list(defs.values()), [Obs(iso3, when, value, status(when)) for (iso3, when), value in seen.items()]


def area_lookup(conn: psycopg.Connection) -> dict[str, tuple[str, str]]:
    rows = conn.execute("select iso2, iso3, name from countries").fetchall()
    by_iso3 = {r[1]: (r[1], r[2]) for r in rows}
    out = dict(by_iso3)
    out.update({r[0]: (r[1], r[2]) for r in rows if r[0]})
    for code, iso3 in EURO_AREA.items():
        if iso3 in by_iso3:
            out[code] = by_iso3[iso3]
    return out


def ingest(conn: psycopg.Connection, http: httpx.Client, dataset_id: str, today: date | None = None) -> dict:
    today = today or date.today()
    flow = FLOWS[dataset_id]
    areas = area_lookup(conn)
    if not areas:
        raise SystemExit("Countries are not loaded. Run `m360 ingest countries` first.")
    with ingestion_run(conn, dataset_id, {"start": flow.start}) as (run_id, stats):
        url = flow.request_url()
        resp = request(http, "GET", url)
        resp.raise_for_status()
        defs, observations = parse(resp.content, flow, areas, today)
        if not observations:
            raise RuntimeError(f"{dataset_id} parsed to zero observations; the format may have changed")
        raw_id = save_raw(conn, dataset_id, run_id, url, resp.content, resp.headers.get("content-type"))
        ids = upsert_series(conn, dataset_id, defs)
        stats["raw_records"] += 1
        stats["observations_seen"] += len(observations)
        stats["observations_new"] += record_observations(conn, ids, observations, raw_id, today)
        conn.commit()
    return {"series": len(defs), **stats}
