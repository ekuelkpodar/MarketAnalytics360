"""The long-history job. Every payload here is synthetic and only mimics the publishers' layouts."""

import io
import zipfile
from datetime import date, datetime
from decimal import Decimal

import httpx
import openpyxl
import pytest

from m360.sources import history

from test_global_sources import load_countries

FF_INDUSTRY = (
    "This file was created using the 202610 CRSP database.\n\n"
    "Missing data are indicated by -99.99 or -999.\n\n\n"
    "  Average Value Weighted Returns -- Monthly\n"
    "," + ",".join(f"I{i:02d}" for i in range(49)) + "\n"
    "192607," + ",".join(["1.00"] * 48 + ["-99.99"]) + "\n"
    "192608," + ",".join(["-2.50"] * 49) + "\n"
    "\n  Average Equal Weighted Returns -- Monthly\n"
    "," + ",".join(f"I{i:02d}" for i in range(49)) + "\n"
    "192607," + ",".join(["9.00"] * 49) + "\n"
)
FF_FACTORS = "Header text\n\n,Mkt-RF,SMB,HML,RF\n192607,   2.89,  -2.42,  -2.75,   0.22\n192608,   2.64,  -1.44,   4.13,   0.25\n\n Annual Factors: January-December\n,Mkt-RF,SMB,HML,RF\n1927,  29.47,  -2.04,  -3.54,   3.12\n"
FRED_CPI = "observation_date,CPIAUCNS\n1913-01-01,9.800\n1913-02-01,.\n1913-03-01,9.800\n"
VIX = "DATE,OPEN,HIGH,LOW,CLOSE\n01/02/1990,17.24,17.24,17.24,17.24\n01/31/1990,20.0,20.0,20.0,20.0\n02/01/1990,21.0,21.0,21.0,22.0\n"


def zipped(name: str, text: str) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr(name, text)
    return buf.getvalue()


def aqr_workbook() -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "TSMOM Factors"
    ws.append(["AQR Capital Management, LLC — Time Series Momentum: Factors, Monthly"])
    ws.append([])
    ws.append([None, "TSMOM", "TSMOM^CM", "TSMOM^EQ", "TSMOM^FI", "TSMOM^FX"])
    ws.append([datetime(1985, 1, 31), 0.01, -0.02, 0.03, None, 0.05])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_french_industries_take_the_value_weighted_monthly_block_and_skip_missing():
    defs, obs = history.parse_ff_industries(FF_INDUSTRY)
    assert len(defs) == 49 and defs[0].key == "ff49_i00" and defs[0].measure == "ff49_return_vw"
    assert len(obs) == 48 + 49  # the -99.99 cell is left out, the equal-weighted block is ignored
    assert {o.value for o in obs} == {1.0, -2.5}


def test_french_factors_stop_before_the_annual_block():
    defs, obs = history.parse_ff_factors(FF_FACTORS)
    assert [d.key for d in defs] == ["mkt_rf", "smb", "hml", "rf"]
    assert len(obs) == 8 and max(o.period_start for o in obs) == date(1926, 8, 1)


def test_fred_csv_skips_missing_values_and_rejects_a_wrong_file():
    obs = history.parse_fred(FRED_CPI.encode(), "CPIAUCNS")
    assert [(o.period_start, o.value) for o in obs] == [(date(1913, 1, 1), 9.8), (date(1913, 3, 1), 9.8)]
    with pytest.raises(RuntimeError):
        history.parse_fred(FRED_CPI.encode(), "INDPRO")


def test_vix_keeps_month_end_and_monthly_average():
    defs, obs = history.parse_vix(VIX.encode())
    got = {(o.series_key, o.period_start): o.value for o in obs}
    assert got[("vix_month_end", date(1990, 1, 1))] == 20.0
    assert got[("vix_month_avg", date(1990, 1, 1))] == pytest.approx(18.62)
    assert got[("vix_month_end", date(1990, 2, 1))] == 22.0


def test_aqr_returns_are_stored_in_percent_and_blank_cells_skipped():
    defs, obs = history.parse_aqr(aqr_workbook())
    assert {d.key for d in defs} == {"tsmom_all", "tsmom_commodities", "tsmom_equities", "tsmom_fixed_income", "tsmom_currencies"}
    got = {o.series_key: o.value for o in obs}
    assert got["tsmom_commodities"] == pytest.approx(-2.0) and "tsmom_fixed_income" not in got


def test_history_job_stores_every_dataset_and_survives_one_failure(conn):
    load_countries(conn)

    def handler(request):
        url = str(request.url)
        if "fredgraph" in url:
            sid = url.split("id=")[1]
            return httpx.Response(200, text=f"observation_date,{sid}\n1950-01-01,1.5\n")
        if "49_Industry" in url:
            return httpx.Response(200, content=zipped("49_Industry_Portfolios.csv", FF_INDUSTRY))
        if "Factors" in url and "dartmouth" in url:
            return httpx.Response(200, content=zipped("F-F_Research_Data_Factors.csv", FF_FACTORS))
        if "aqr.com" in url:
            return httpx.Response(404)
        return httpx.Response(200, text=VIX)

    with httpx.Client(transport=httpx.MockTransport(handler)) as http:
        result = history.ingest(conn, http, today=date(2026, 12, 1))
    assert "error" in result["aqr-tsmom"]
    assert result["fred-history"]["series"] == len(history.FRED_SERIES)
    assert result["ff-industry-49"]["observations_new"] == 97
    rows = dict(conn.execute(
        "select s.dataset_id, count(*) from observations o join series s on s.id = o.series_id group by 1"
    ).fetchall())
    assert rows == {"fred-history": len(history.FRED_SERIES), "ff-industry-49": 97, "ff-factors": 8, "cboe-vix": 4}
    rf = conn.execute("select o.value from observations o join series s on s.id = o.series_id where s.key = 'rf' order by o.period_start").fetchall()
    assert rf == [(Decimal("0.22"),), (Decimal("0.25"),)]
