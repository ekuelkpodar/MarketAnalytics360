import json
from datetime import date
from decimal import Decimal

import httpx
import pytest

from m360 import config, registry
from m360.sources import bis_banking, industry_intl, sdmx_flows, wits

from test_global_sources import load_countries


def client(handler):
    return httpx.Client(transport=httpx.MockTransport(handler))


BIS_CPI = (
    "FREQ,REF_AREA,UNIT_MEASURE,TIME_PERIOD,OBS_VALUE\n"
    "M,US,771,2026-09,3.0\nM,US,771,2026-10,2.9\nM,XM,771,2026-10,2.1\nM,JP,771,2026-10,NaN\nM,ZZ,771,2026-10,9\nA,US,771,2025,3.1\n"
)
OECD_QNA = "FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE\nQ,USA,2026-Q2,0.6\nQ,DEU,2026-Q2,-0.1\nQ,EA20,2026-Q2,0.2\nQ,OECD,2026-Q2,0.4\n"


def test_monthly_and_quarterly_flows(conn):
    load_countries(conn)
    seen = []

    def handler(request):
        seen.append(str(request.url))
        return httpx.Response(200, text=BIS_CPI if "bis.org" in request.url.host else OECD_QNA)

    with client(handler) as http:
        cpi = sdmx_flows.ingest(conn, http, "bis-cpi", today=date(2026, 12, 1))
        sdmx_flows.ingest(conn, http, "oecd-qna", today=date(2026, 12, 1))
    assert (cpi["series"], cpi["observations_new"]) == (2, 3)
    assert "format=csv" in seen[0] and "startPeriod=2000" in seen[0] and "format=csvfile" in seen[1]
    rows = conn.execute(
        """select s.measure, s.country_iso3, s.frequency, o.period_start, o.value from observations o join series s on s.id = o.series_id
           order by 1, 2, 4"""
    ).fetchall()
    assert rows == [
        ("cpi_inflation", "EMU", "monthly", date(2026, 10, 1), Decimal("2.1")),  # BIS 'XM' is the euro area
        ("cpi_inflation", "USA", "monthly", date(2026, 9, 1), Decimal("3.0")),
        ("cpi_inflation", "USA", "monthly", date(2026, 10, 1), Decimal("2.9")),
        ("gdp_growth_quarterly", "DEU", "quarterly", date(2026, 4, 1), Decimal("-0.1")),
        ("gdp_growth_quarterly", "EMU", "quarterly", date(2026, 4, 1), Decimal("0.2")),  # the OECD's own groups are skipped
        ("gdp_growth_quarterly", "USA", "quarterly", date(2026, 4, 1), Decimal("0.6")),
    ]


def test_outlook_flow_marks_the_year_in_progress_and_later_as_projections(conn):
    load_countries(conn)
    body = "FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE\nA,USA,2025,2.3\nA,USA,2026,1.9\nA,USA,2027,1.7\nQ,USA,2026-Q1,0.4\nA,OECD,2026,1.8\n"
    with client(lambda request: httpx.Response(200, text=body)) as http:
        sdmx_flows.ingest(conn, http, "oecd-eo-growth", today=date(2026, 12, 1))
    rows = conn.execute(
        "select s.measure, s.frequency, o.period_start, o.value, o.status_code from observations o join series s on s.id = o.series_id order by 3"
    ).fetchall()
    assert rows == [
        ("oecd_gdp_growth", "annual", date(2025, 1, 1), Decimal("2.3"), None),
        ("oecd_gdp_growth", "annual", date(2026, 1, 1), Decimal("1.9"), "forecast"),
        ("oecd_gdp_growth", "annual", date(2027, 1, 1), Decimal("1.7"), "forecast"),
    ]


def test_debt_flows_read_the_borrower_country_column(conn):
    load_countries(conn)
    body = "FREQ,BORROWERS_CTY,TIME_PERIOD,OBS_VALUE\nQ,US,2026-Q2,14.2\nQ,5R,2026-Q2,11\n"
    with client(lambda request: httpx.Response(200, text=body)) as http:
        out = sdmx_flows.ingest(conn, http, "bis-debt-service", today=date(2026, 12, 1))
    assert (out["series"], out["observations_new"]) == (1, 1)
    assert conn.execute("select country_iso3, measure from series").fetchall() == [("USA", "debt_service_ratio")]


def test_bank_claims_published_in_millions_are_stored_in_dollars(conn):
    load_countries(conn)
    body = "FREQ,L_CP_COUNTRY,TIME_PERIOD,OBS_VALUE\nQ,US,2026-Q2,162663.725\nQ,5J,2026-Q2,9\n"
    with client(lambda request: httpx.Response(200, text=body)) as http:
        sdmx_flows.ingest(conn, http, "bis-cross-border-claims", today=date(2026, 12, 1))
    assert conn.execute("select s.country_iso3, s.unit, o.value from observations o join series s on s.id = o.series_id").fetchall() == [
        ("USA", "current USD", Decimal("162663725000"))
    ]


def test_daily_flow_keeps_the_last_published_day_of_each_month(conn):
    load_countries(conn)
    seen = []
    body = (
        "KEY,FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE\n"
        "k,D,US,2026-11-27,0.03\nk,D,US,2026-11-30,0.02\nk,D,US,2026-11-28,0.9\nk,D,US,2026-12-04,0.017\n"
        "k,D,U2,2026-12-04,0.031\nk,D,AT,2026-12-04,NaN\nk,M,US,2026-12,5\n"
    )

    def handler(request):
        seen.append(str(request.url))
        return httpx.Response(200, text=body)

    with client(handler) as http:
        sdmx_flows.ingest(conn, http, "ecb-ciss", today=date(2026, 12, 7))
    assert "format=csvdata" in seen[0] and "startPeriod=2005-01-01" in seen[0]
    rows = conn.execute(
        "select s.country_iso3, s.frequency, o.period_start, o.value from observations o join series s on s.id = o.series_id order by 1, 3"
    ).fetchall()
    assert rows == [
        ("EMU", "monthly", date(2026, 12, 1), Decimal("0.031")),  # the ECB's 'U2' is the euro area
        ("USA", "monthly", date(2026, 11, 1), Decimal("0.02")),
        ("USA", "monthly", date(2026, 12, 1), Decimal("0.017")),
    ]


BANKS = (
    "FREQ,L_REP_CTY,L_CP_COUNTRY,TIME_PERIOD,OBS_VALUE\n"
    "Q,5A,US,2026-Q2,1000\nQ,DE,US,2026-Q2,250.5\nQ,US,DE,2026-Q2,80\nQ,DE,DE,2026-Q2,5\n"
    "Q,DE,5J,2026-Q2,9999\nQ,4T,US,2026-Q2,7\nQ,DE,JP,2026-Q2,NaN\nQ,DE,JP,2026-Q1,0\nA,DE,US,2025,1\n"
)


def test_bank_lending_between_pairs_of_countries(conn):
    load_countries(conn)
    with client(lambda request: httpx.Response(200, text=BANKS)) as http:
        out = bis_banking.ingest(conn, http)
        assert (out["rows"], out["lenders"]) == (3, 3)
        bis_banking.ingest(conn, http)  # a quarter is replaced, not duplicated
    rows = conn.execute("select period_start, lender_iso3, borrower_iso3, value_usd from bank_claims order by 2, 3").fetchall()
    assert rows == [
        (date(2026, 4, 1), "DEU", "USA", Decimal("250500000")),  # published in millions
        (date(2026, 4, 1), "USA", "DEU", Decimal("80000000")),
        (date(2026, 4, 1), "WLD", "USA", Decimal("1000000000")),  # all reporting countries
    ]


def test_bank_lending_rejects_an_unexpected_response(conn):
    load_countries(conn)
    with client(lambda request: httpx.Response(200, text="FREQ,TIME_PERIOD\nQ,2026-Q2\n")) as http:
        with pytest.raises(RuntimeError, match="format may have changed"):
            bis_banking.ingest(conn, http)
    assert conn.execute("select count(*) from bank_claims").fetchone()[0] == 0


def test_flow_refuses_two_values_for_one_period(conn):
    load_countries(conn)
    body = "FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE\nM,US,2026-10,2.9\nM,US,2026-10,3.4\n"
    with client(lambda r: httpx.Response(200, text=body)) as http:
        with pytest.raises(RuntimeError, match="no longer selects one series"):
            sdmx_flows.ingest(conn, http, "bis-cpi")
    with client(lambda r: httpx.Response(200, text="<html>down</html>")) as http:
        with pytest.raises(RuntimeError, match="format may have changed"):
            sdmx_flows.ingest(conn, http, "bis-cpi")
    assert conn.execute("select count(*) from observations").fetchone()[0] == 0


def test_every_flow_has_a_dataset_and_an_indicator(conn):
    datasets = {r[0] for r in conn.execute("select id from datasets")}
    catalog = {i["id"]: i for i in json.loads((config.REGISTRY_FILE.parent / "global_indicators.json").read_text())["indicators"]}
    for dataset, flow in sdmx_flows.FLOWS.items():
        assert dataset in datasets
        assert catalog[flow.measure]["dataset"] == dataset


ILO = (
    "ref_area,source,indicator,sex,classif1,time,obs_value,obs_status,note_source\n"
    "DEU,x,EMP,SEX_T,ECO_ISIC4_TOTAL,2024,43000.5,,\n"
    "DEU,x,EMP,SEX_T,ECO_ISIC4_C,2024,8100.2,B,\n"
    "DEU,x,EMP,SEX_T,ECO_ISIC4_X,2024,12,,\n"
    "DEU,x,EMP,SEX_T,ECO_SECTOR_IND,2024,11000,,\n"
    "JPN,x,EMP,SEX_T,ECO_ISIC4_C,2024,,,\n"
    "X01,x,EMP,SEX_T,ECO_ISIC4_C,2024,5,,\n"
)


def eurostat(values, status=None):
    return {
        "id": ["freq", "unit", "nace_r2", "na_item", "geo", "time"], "size": [1, 1, 4, 1, 3, 2], "value": values, "status": status or {},
        "dimension": {
            "freq": {"category": {"index": {"A": 0}}}, "unit": {"category": {"index": {"CP_MEUR": 0}}},
            "nace_r2": {"category": {"index": {"TOTAL": 0, "C": 1, "C29": 2, "C10-C12": 3}}},
            "na_item": {"category": {"index": {"B1G": 0}}},
            "geo": {"category": {"index": {"DE": 0, "EL": 1, "EU27_2020": 2}}},
            "time": {"category": {"index": {"2023": 0, "2024": 1}}},
        },
    }


def test_industry_data_by_country_is_stored_against_isic(conn):
    load_countries(conn)
    conn.execute("insert into countries (iso3, iso2, name, is_aggregate) values ('GRC', 'GR', 'Greece', false)")
    registry.load_isic(conn)
    # Flat index = nace * 6 + geo * 2 + time.
    payload = eurostat({"0": 3800000.0, "6": 760000.5, "7": 770000, "13": 150000, "8": 9000, "18": 1, "10": 5, "9": None}, {"7": "p"})

    def handler(request):
        if "ilo.org" in request.url.host:
            return httpx.Response(200, text=ILO)
        return httpx.Response(200, json=payload)

    with client(handler) as http:
        ilo = industry_intl.ingest_ilo(conn, http, today=date(2026, 12, 1))
        eu = industry_intl.ingest_eurostat(conn, http, today=date(2026, 12, 1))
    assert (ilo["series"], ilo["observations_new"]) == (2, 2)
    assert eu["raw_records"] == 2
    rows = conn.execute(
        """select s.dataset_id, s.country_iso3, s.measure, s.isic_code, s.unit, o.period_start, o.value, o.status_code
           from observations o join series s on s.id = o.series_id
           where s.dataset_id = 'ilo-employment-industry' or s.measure like 'industry_value_added%%' order by 1, 2, 4 nulls first, 6"""
    ).fetchall()
    unit = "million EUR, current prices"
    assert rows == [
        ("eurostat-industry", "DEU", "industry_value_added_total", None, unit, date(2023, 1, 1), Decimal("3800000.0"), None),
        ("eurostat-industry", "DEU", "industry_value_added", "29", unit, date(2024, 1, 1), Decimal("150000"), None),
        ("eurostat-industry", "DEU", "industry_value_added", "C", unit, date(2023, 1, 1), Decimal("760000.5"), None),
        ("eurostat-industry", "DEU", "industry_value_added", "C", unit, date(2024, 1, 1), Decimal("770000"), "p"),
        ("eurostat-industry", "GRC", "industry_value_added", "C", unit, date(2023, 1, 1), Decimal("9000"), None),  # Eurostat 'EL'
        ("ilo-employment-industry", "DEU", "industry_employment_total", None, "thousand persons", date(2024, 1, 1), Decimal("43000.5"), None),
        ("ilo-employment-industry", "DEU", "industry_employment", "C", "thousand persons", date(2024, 1, 1), Decimal("8100.2"), "B"),
    ]


def test_industry_jobs_reject_unexpected_responses(conn):
    load_countries(conn)
    registry.load_isic(conn)
    with client(lambda r: httpx.Response(200, text="<html>down</html>")) as http:
        with pytest.raises(RuntimeError, match="Unexpected ILOSTAT response"):
            industry_intl.ingest_ilo(conn, http)
        with pytest.raises(RuntimeError, match="Unexpected Eurostat response"):
            industry_intl.ingest_eurostat(conn, http)


def wits_payload(reporters, partners, products, cells, year="2023"):
    """cells: {(reporter index, partner index, product index): value in US$ thousand}."""
    dims = [("FREQ", [{"id": "A", "name": "Annual"}]), ("REPORTER", reporters), ("PARTNER", partners), ("PRODUCTCODE", products), ("INDICATOR", [{"id": "X", "name": "x"}])]
    return {
        "structure": {"dimensions": {"series": [{"id": k, "values": v} for k, v in dims], "observation": [{"id": "TIME_PERIOD", "values": [{"id": year}]}]}},
        "dataSets": [{"series": {f"0:{r}:{p}:{c}:0": {"observations": {"0": [value, 0]}} for (r, p, c), value in cells.items()}}],
    }


def named(*ids):
    return [{"id": i, "name": i.title()} for i in ids]


def test_trade_by_product_and_partner(conn):
    load_countries(conn)
    products = named("Total", "27-27_Fuels", "84-85_MachElec", "manuf")
    seen = []

    def handler(request):
        path = request.url.path
        seen.append(path)
        export = path.endswith("XPRT-TRD-VL")
        if "/reporter/all/" in path:
            if "/year/2023/" not in path:
                # Japan has not reported 2023 yet; Germany's 2022 figures must be ignored.
                return httpx.Response(200, json=wits_payload(named("DEU", "JPN"), named("WLD"), products, {(0, 0, 0): 1.0, (1, 0, 0): 700.0, (1, 0, 1): 10.0}, "2022"))
            if not export:
                return httpx.Response(404)
            return httpx.Response(200, json=wits_payload(named("DEU", "XXX"), named("WLD"), products, {(0, 0, 0): 1500.0, (0, 0, 1): 40.5, (0, 0, 2): 600.0, (0, 0, 3): 1300.0, (1, 0, 0): 5.0}))
        if "/reporter/deu/" in path and export:
            return httpx.Response(200, json=wits_payload(named("DEU"), named("WLD", "USA", "ECS", "DEU", "UNS"), named("Total"), {(0, 0, 0): 1500.0, (0, 1, 0): 160.0, (0, 2, 0): 900.0, (0, 3, 0): 1.0, (0, 4, 0): 2.0}))
        return httpx.Response(404)

    with client(handler) as http:
        result = wits.ingest(conn, http, [2022, 2023])
    assert result["reporters"] == 2 and result["skipped_requests"] == 3
    assert conn.execute("select year, reporter_iso3, product_code, flow, value_usd from trade_products order by 2, 4, 5 desc").fetchall() == [
        (2023, "DEU", "Total", "export", Decimal("1500000.00")),
        (2023, "DEU", "84-85_MachElec", "export", Decimal("600000.00")),
        (2023, "DEU", "27-27_Fuels", "export", Decimal("40500.00")),  # the overlapping 'manuf' group is left out
        (2022, "JPN", "Total", "export", Decimal("700000.00")),
        (2022, "JPN", "27-27_Fuels", "export", Decimal("10000.00")),
        (2022, "JPN", "Total", "import", Decimal("700000.00")),
        (2022, "JPN", "27-27_Fuels", "import", Decimal("10000.00")),
    ]
    # Regional groups, the reporter itself and unknown areas are not partners.
    assert conn.execute("select year, reporter_iso3, partner_iso3, flow, value_usd from trade_partners order by 5 desc").fetchall() == [
        (2023, "DEU", "WLD", "export", Decimal("1500000.00")),
        (2023, "DEU", "USA", "export", Decimal("160000.00")),
    ]
    assert conn.execute("select status from ingestion_runs where dataset_id = 'wits-trade'").fetchone()[0] == "succeeded"


def test_trade_rejects_an_unexpected_response(conn):
    load_countries(conn)
    with client(lambda r: httpx.Response(200, json={"message": "maintenance"})) as http:
        with pytest.raises(RuntimeError, match="Unexpected WITS response"):
            wits.ingest(conn, http, [2023])
    assert conn.execute("select count(*) from trade_products").fetchone()[0] == 0
