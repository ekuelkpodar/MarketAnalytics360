import json
from datetime import date
from decimal import Decimal
from pathlib import Path

import httpx
import pytest

from m360.sources import bea, cbp

CBP_VARIABLES = (Path(__file__).parent / "fixtures" / "cbp_variables_2023.json").read_bytes()
CBP_HEADER = ["NAICS2017", "NAICS2017_LABEL", "ESTAB", "ESTAB_F", "EMP", "EMP_F", "EMP_N", "PAYANN", "PAYANN_F", "PAYANN_N", "LFO", "EMPSZES", "us"]


def cbp_rows(emp="150000"):
    return [
        CBP_HEADER,
        ["00", "Total for all sectors", "8000000", None, "130000000", None, "G", "9000000000", None, "G", "001", "001", "1"],
        ["3361", "Motor vehicle manufacturing", "400", None, emp, None, "H", "12000000", None, "G", "001", "001", "1"],
        # Employment and payroll withheld: the zeros beside the flags are not measurements.
        ["336112", "Light truck and utility vehicle manufacturing", "60", None, "0", "D", "D", "0", "D", "D", "001", "001", "1"],
    ]


def cbp_transport(years: dict[int, list], seen: list | None = None):
    def handler(request: httpx.Request) -> httpx.Response:
        if seen is not None:
            seen.append(request.url)
        year = int(request.url.path.split("/")[2])
        if year not in years:
            return httpx.Response(404)
        if request.url.path.endswith("variables.json"):
            return httpx.Response(200, content=CBP_VARIABLES)
        return httpx.Response(200, json=years[year])

    return httpx.MockTransport(handler)


def test_cbp_reads_the_naics_vintage_from_the_variable_list():
    assert cbp.naics_variable(CBP_VARIABLES) == ("NAICS2017", 2017)
    with pytest.raises(RuntimeError, match="format may have changed"):
        cbp.naics_variable(json.dumps({"variables": {"ESTAB": {}, "EMP": {}, "PAYANN": {}}}).encode())


def test_cbp_parse_keeps_noise_flags_and_drops_withheld_cells():
    defs, obs = cbp.parse(json.dumps(cbp_rows()).encode(), 2023, "NAICS2017", 2017)
    by_key = {o.series_key: o for o in obs}
    assert by_key["US:2017:3361:employment_mid_march"].value == 150000
    assert by_key["US:2017:3361:employment_mid_march"].status_code == "H"
    assert by_key["US:2017:3361:establishments"].status_code is None
    assert all(o.period_start == date(2023, 1, 1) for o in obs)
    # The withheld industry keeps its establishment count and nothing else.
    assert [k for k in by_key if ":336112:" in k] == ["US:2017:336112:establishments"]
    d = {d.key: d for d in defs}
    assert (d["US:2017:3361:annual_payroll"].naics_version, d["US:2017:3361:annual_payroll"].naics_code) == (2017, "3361")
    assert d["US:2017:00:establishments"].naics_code is None


def test_cbp_rejects_a_non_data_response():
    with pytest.raises(RuntimeError, match="CENSUS_API_KEY"):
        cbp.parse(b"<html><title>Invalid Key</title></html>", 2023, "NAICS2017", 2017)


def test_cbp_requires_a_key(conn, monkeypatch):
    monkeypatch.delenv("CENSUS_API_KEY", raising=False)
    with httpx.Client(transport=cbp_transport({})) as http:
        with pytest.raises(SystemExit, match="CENSUS_API_KEY"):
            cbp.ingest(conn, http)


def test_cbp_ingest_stops_at_latest_year_keeps_revisions_and_hides_the_key(conn, monkeypatch):
    monkeypatch.setenv("CENSUS_API_KEY", "census-secret")
    seen = []
    with httpx.Client(transport=cbp_transport({2022: cbp_rows(), 2023: cbp_rows()}, seen)) as http:
        first = cbp.ingest(conn, http, 2022, today=date(2025, 6, 1))
    assert first["years"] == [2022, 2023]
    assert first["observations_new"] == first["observations_seen"] == 14
    data_calls = [u for u in seen if not u.path.endswith("variables.json")]
    assert data_calls[0].params["key"] == "census-secret" and data_calls[0].params["NAICS2017"] == "*"
    assert "census-secret" not in conn.execute("select string_agg(request_url, ' ') from raw_records").fetchone()[0]

    with httpx.Client(transport=cbp_transport({2022: cbp_rows(), 2023: cbp_rows("151000")})) as http:
        second = cbp.ingest(conn, http, 2022, today=date(2025, 9, 1))
    assert second["observations_new"] == 1
    history = conn.execute(
        """select o.vintage, o.value, o.vintage_basis from observations o join series s on s.id = o.series_id
           where s.key = 'US:2017:3361:employment_mid_march' and o.period_start = '2023-01-01' order by 1"""
    ).fetchall()
    assert history == [(date(2025, 6, 1), 150000, "retrieved"), (date(2025, 9, 1), 151000, "retrieved")]
    assert conn.execute("select is_stale from dataset_freshness where dataset_id = 'census-cbp'").fetchone()[0] is False


def test_cbp_missing_first_year_fails_and_is_recorded(conn, monkeypatch):
    monkeypatch.setenv("CENSUS_API_KEY", "census-secret")
    with httpx.Client(transport=cbp_transport({})) as http:
        with pytest.raises(RuntimeError, match="no dataset for 2022"):
            cbp.ingest(conn, http, 2022, today=date(2025, 6, 1))
    assert conn.execute("select status from ingestion_runs where dataset_id = 'census-cbp'").fetchone()[0] == "failed"


BEA_KEY = "ABCDEF12-3456-7890-ABCD-EF1234567890"
BEA_TABLES = {"BEAAPI": {"Results": {"ParamValue": [{"Key": "1", "Desc": "Value Added by Industry (A) (Q)"}, {"Key": "5", "Desc": "Value added by Industry as a Percentage of Gross Domestic Product (A) (Q)"}]}}}


def bea_data(motor="180.5"):
    def row(year, code, desc, value, table="1", freq="A"):
        return {"TableID": table, "Frequency": freq, "Year": year, "Quarter": year, "Industry": code, "IndustrYDescription": desc, "DataValue": value, "NoteRef": "1"}

    return {
        "BEAAPI": {
            "Request": {"RequestParam": [{"ParameterName": "USERID", "ParameterValue": BEA_KEY}]},
            "Results": [
                {
                    "Data": [
                        row("2023", "GDP", "Gross domestic product", "27,720.7"),
                        row("2023", "3361MV", "Motor vehicles, bodies and trailers, and parts", motor),
                        row("2022", "3361MV", "Motor vehicles, bodies and trailers, and parts", "165.2"),
                        row("2023", "ORE", "Other real estate", "(D)"),
                        row("2023", "3361MV", "Motor vehicles, bodies and trailers, and parts", "44.0", freq="Q"),
                    ],
                    "Notes": [{"NoteRef": "1", "NoteText": "[Billions of dollars]"}],
                }
            ],
        }
    }


def bea_transport(data, tables=BEA_TABLES, seen: list | None = None):
    def handler(request: httpx.Request) -> httpx.Response:
        if seen is not None:
            seen.append(request.url)
        return httpx.Response(200, json=tables if request.url.params["method"] == "GetParameterValues" else data)

    return httpx.MockTransport(handler)


def test_bea_parse_reads_annual_values_and_skips_unpublished_ones():
    defs, obs = bea.parse(json.dumps(bea_data()).encode())
    assert sorted(d.key for d in defs) == ["T1:A:3361MV", "T1:A:GDP"]
    assert all(d.naics_code is None and d.unit == "Billions of dollars" for d in defs)
    assert sorted((o.series_key, o.period_start, o.value) for o in obs) == [
        ("T1:A:3361MV", date(2022, 1, 1), "165.2"),
        ("T1:A:3361MV", date(2023, 1, 1), "180.5"),
        ("T1:A:GDP", date(2023, 1, 1), "27720.7"),
    ]


def test_bea_in_band_error_is_raised():
    body = {"BEAAPI": {"Results": {"Error": {"APIErrorCode": "1", "APIErrorDescription": "Invalid Request - Invalid API UserId."}}}}
    with pytest.raises(RuntimeError, match="Invalid API UserId"):
        bea.parse(json.dumps(body).encode())


def test_bea_requires_a_key(conn, monkeypatch):
    monkeypatch.delenv("BEA_API_KEY", raising=False)
    with httpx.Client(transport=bea_transport(bea_data())) as http:
        with pytest.raises(SystemExit, match="BEA_API_KEY"):
            bea.ingest(conn, http)


def test_bea_refuses_to_read_a_table_that_changed_meaning(conn, monkeypatch):
    monkeypatch.setenv("BEA_API_KEY", BEA_KEY)
    moved = {"BEAAPI": {"Results": {"ParamValue": [{"Key": "1", "Desc": "Real Value Added by Industry (A) (Q)"}]}}}
    with httpx.Client(transport=bea_transport(bea_data(), moved)) as http:
        with pytest.raises(RuntimeError, match="described as"):
            bea.ingest(conn, http, today=date(2025, 10, 1))
    assert conn.execute("select count(*) from observations").fetchone()[0] == 0


def test_bea_ingest_keeps_revisions_and_never_stores_the_key(conn, monkeypatch):
    monkeypatch.setenv("BEA_API_KEY", BEA_KEY)
    seen = []
    with httpx.Client(transport=bea_transport(bea_data(), seen=seen)) as http:
        first = bea.ingest(conn, http, today=date(2025, 10, 1))
    assert first["observations_new"] == 3
    assert seen[1].params["UserID"] == BEA_KEY and seen[1].params["TableID"] == "1"
    url, body = conn.execute("select request_url, body from raw_records where dataset_id = 'bea-gdp-by-industry'").fetchone()
    assert BEA_KEY not in url and BEA_KEY.encode() not in bytes(body) and b"REDACTED" in bytes(body)

    with httpx.Client(transport=bea_transport(bea_data("182.1"))) as http:
        second = bea.ingest(conn, http, today=date(2026, 10, 1))
    assert second["observations_new"] == 1
    history = conn.execute(
        """select o.vintage, o.value from observations o join series s on s.id = o.series_id
           where s.key = 'T1:A:3361MV' and o.period_start = '2023-01-01' order by 1"""
    ).fetchall()
    assert history == [(date(2025, 10, 1), Decimal("180.5")), (date(2026, 10, 1), Decimal("182.1"))]
