import io
import json
from datetime import date
from decimal import Decimal

import httpx
import openpyxl
import pytest

from m360 import registry
from m360.sources import bis, commodities, imf_weo, worldbank


def wb_country(iso3, iso2, name, region="Europe & Central Asia", income="High income"):
    return {"id": iso3, "iso2Code": iso2, "name": name, "region": {"value": region}, "incomeLevel": {"value": income}, "latitude": "1.5", "longitude": ""}


COUNTRIES = [{"page": 1, "pages": 1}, [
    wb_country("USA", "US", "United States", "North America"),
    wb_country("DEU", "DE", "Germany"),
    wb_country("JPN", "JP", "Japan", "East Asia & Pacific"),
    wb_country("WLD", "1W", "World", "Aggregates", "Aggregates"),
    wb_country("EMU", "XC", "Euro area", "Aggregates", "Aggregates"),
]]


def load_countries(conn):
    for row in worldbank.parse_countries(json.dumps(COUNTRIES).encode()):
        conn.execute("insert into countries (iso3, iso2, name, region, income_group, is_aggregate, latitude, longitude) values (%s,%s,%s,%s,%s,%s,%s,%s)", row)
    conn.commit()


def test_countries_distinguish_groups_from_economies():
    rows = {r[0]: r for r in worldbank.parse_countries(json.dumps(COUNTRIES).encode())}
    assert rows["DEU"][3:6] == ("Europe & Central Asia", "High income", False)
    assert rows["WLD"][3:6] == (None, None, True)
    assert rows["USA"][6:] == (1.5, None)


def test_country_ingest_refuses_a_short_list(conn):
    with httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(200, json=COUNTRIES))) as http:
        with pytest.raises(RuntimeError, match="only 5 countries"):
            worldbank.ingest_countries(conn, http)
    assert conn.execute("select count(*) from countries").fetchone()[0] == 0


def wdi_page(usa_2024=2.8):
    def row(iso3, year, value):
        return {"indicator": {"id": "NY.GDP.MKTP.KD.ZG"}, "countryiso3code": iso3, "date": str(year), "value": value}

    return [{"page": 1, "pages": 1, "lastupdated": "2026-11-11"}, [row("USA", 2024, usa_2024), row("USA", 2025, None), row("DEU", 2024, -0.5), row("XXX", 2024, 9.9), row("", 2024, 1.0)]]


def test_wdi_keeps_revisions_and_skips_unpublished_values(conn):
    load_countries(conn)

    def run(payload, today):
        seen = []

        def handler(request):
            seen.append(str(request.url))
            return httpx.Response(200, json=payload)

        with httpx.Client(transport=httpx.MockTransport(handler)) as http:
            return worldbank.ingest(conn, http, 2020, ["gdp_growth"], today=today), seen

    first, seen = run(wdi_page(), date(2026, 12, 1))
    assert first["observations_new"] == 2  # the null and the unknown areas are skipped
    assert "NY.GDP.MKTP.KD.ZG" in seen[0] and "date=2020:2026" in seen[0] and len(seen) == 1
    second, _ = run(wdi_page(2.9), date(2027, 1, 15))
    assert second["observations_new"] == 1
    rows = conn.execute(
        """select o.vintage, o.value, o.release_date, s.country_iso3, s.measure from observations o join series s on s.id = o.series_id
           where s.key = 'NY.GDP.MKTP.KD.ZG:USA' order by 1"""
    ).fetchall()
    assert rows == [
        (date(2026, 12, 1), Decimal("2.8"), date(2026, 11, 11), "USA", "gdp_growth"),
        (date(2027, 1, 15), Decimal("2.9"), date(2026, 11, 11), "USA", "gdp_growth"),
    ]
    latest = conn.execute("select country_iso3, value from country_latest where measure = 'gdp_growth' and recency = 1 order by 1").fetchall()
    assert latest == [("DEU", Decimal("-0.5")), ("USA", Decimal("2.9"))]


def test_wdi_error_payload_is_raised(conn):
    load_countries(conn)
    error = [{"message": [{"id": "120", "value": "Invalid value"}]}]
    with httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(200, json=error))) as http:
        with pytest.raises(RuntimeError, match="Unexpected World Bank response"):
            worldbank.ingest(conn, http, 2020, ["gdp_growth"])


WEO_META = {"indicators": {c: {"label": c, "source": "World Economic Outlook (October 2026)", "last-modified": "2026-10-08 14:43:32"} for c in ["NGDP_RPCH", "PCPIPCH", "LUR", "BCA_NGDPD", "GGXWDG_NGDP", "GGXCNL_NGDP"]}}


def test_weo_marks_projection_years_as_forecasts(conn):
    load_countries(conn)
    assert imf_weo.edition(json.dumps(WEO_META).encode(), "NGDP_RPCH") == (2026, date(2026, 10, 8), "World Economic Outlook (October 2026)")

    def handler(request):
        if request.url.path.endswith("/indicators"):
            return httpx.Response(200, json=WEO_META)
        code = request.url.path.rsplit("/", 1)[1]
        return httpx.Response(200, json={"values": {code: {"USA": {"2025": 2.0, "2026": 2.3, "2027": 2.1}, "WEOWORLD": {"2026": 3.1}, "ADVEC": {"2026": 1.7}}}})

    with httpx.Client(transport=httpx.MockTransport(handler)) as http:
        result = imf_weo.ingest(conn, http, today=date(2026, 12, 1))
    assert result["editions"] == ["World Economic Outlook (October 2026)"]
    rows = conn.execute(
        """select s.country_iso3, o.period_start, o.status_code, o.release_date from observations o join series s on s.id = o.series_id
           where s.measure = 'weo_gdp_growth' order by 1, 2"""
    ).fetchall()
    assert rows == [
        ("USA", date(2025, 1, 1), None, date(2026, 10, 8)),
        ("USA", date(2026, 1, 1), "forecast", date(2026, 10, 8)),
        ("USA", date(2027, 1, 1), "forecast", date(2026, 10, 8)),
        ("WLD", date(2026, 1, 1), "forecast", date(2026, 10, 8)),  # the IMF's world total; its other groups are skipped
    ]


def test_weo_fails_when_the_edition_cannot_be_read():
    with pytest.raises(RuntimeError, match="Cannot read the WEO edition"):
        imf_weo.edition(json.dumps({"indicators": {"NGDP_RPCH": {"source": "IMF staff"}}}).encode(), "NGDP_RPCH")


BIS_RATES = "FREQ,REF_AREA,TITLE,TIME_PERIOD,OBS_VALUE,OBS_STATUS\nM,US,x,2026-10,4.125,A\nM,US,x,2026-11,3.875,A\nM,XM,x,2026-11,2.5,A\nM,JP,x,2026-11,NaN,M\nM,ZZ,x,2026-11,9,A\nD,US,x,2026-11,1,A\n"
BIS_FX = "FREQ,REF_AREA,CURRENCY,COLLECTION,TIME_PERIOD,OBS_VALUE\nM,JP,JPY,A,2026-11,155.2\nM,XM,EUR,A,2026-11,0.9\n"


def test_bis_policy_rates_and_exchange_rates(conn):
    load_countries(conn)
    for dataset, body in (("bis-policy-rates", BIS_RATES), ("bis-fx", BIS_FX)):
        with httpx.Client(transport=httpx.MockTransport(lambda r, body=body: httpx.Response(200, text=body))) as http:
            bis.ingest(conn, http, dataset, today=date(2026, 12, 1))
    rows = conn.execute(
        """select s.measure, s.country_iso3, s.unit, o.period_start, o.value from observations o join series s on s.id = o.series_id
           where s.dataset_id like 'bis-%' order by 1, 2, 4"""
    ).fetchall()
    assert rows == [
        ("policy_rate", "EMU", "% per year", date(2026, 11, 1), Decimal("2.5")),  # BIS 'XM' is the euro area
        ("policy_rate", "USA", "% per year", date(2026, 10, 1), Decimal("4.125")),
        ("policy_rate", "USA", "% per year", date(2026, 11, 1), Decimal("3.875")),
        ("usd_exchange_rate", "EMU", "EUR per USD", date(2026, 11, 1), Decimal("0.9")),
        ("usd_exchange_rate", "JPN", "JPY per USD", date(2026, 11, 1), Decimal("155.2")),
    ]


def test_bis_rejects_an_unexpected_response(conn):
    load_countries(conn)
    with httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(200, text="<html>maintenance</html>"))) as http:
        with pytest.raises(RuntimeError, match="format may have changed"):
            bis.ingest(conn, http, "bis-policy-rates")


def pink_sheet() -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Monthly Prices"
    for row in [
        ["World Bank Commodity Price Data (The Pink Sheet)"],
        ["Updated on December 02, 2026"],
        [None, "Crude oil, Brent", "Coal, South African **", "Copper"],
        [None, "($/bbl)", "($/mt)", "($/mt)"],
        ["1999M12", 25.0, 30.0, 1800.0],
        ["2026M10", 94.1, "…", 13001.5],
        ["2026M11", 95.3, None, 13109.0],
    ]:
        ws.append(row)
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def test_commodity_prices_follow_the_link_and_skip_blank_cells(conn):
    load_countries(conn)
    link = "https://thedocs.worldbank.org/en/doc/abc-0050012026/related/CMO-Historical-Data-Monthly.xlsx"

    def handler(request):
        if request.url.host == "www.worldbank.org":
            return httpx.Response(200, text=f'<a href="{link}">Monthly prices</a>')
        assert str(request.url) == link
        return httpx.Response(200, content=pink_sheet())

    with httpx.Client(transport=httpx.MockTransport(handler)) as http:
        result = commodities.ingest(conn, http, 2000, today=date(2026, 12, 3))
    assert (result["file"], result["edition"], result["series"]) == (link, "Updated on December 02, 2026", 2)  # coal has no values
    rows = conn.execute(
        "select s.key, s.unit, s.country_iso3, o.period_start, o.value from observations o join series s on s.id = o.series_id order by 1, 4"
    ).fetchall()
    assert rows == [
        ("copper", "USD per mt", "WLD", date(2026, 10, 1), Decimal("13001.5")),
        ("copper", "USD per mt", "WLD", date(2026, 11, 1), Decimal("13109.0")),
        ("crude_oil_brent", "USD per bbl", "WLD", date(2026, 10, 1), Decimal("94.1")),
        ("crude_oil_brent", "USD per bbl", "WLD", date(2026, 11, 1), Decimal("95.3")),
    ]


def test_commodity_job_fails_when_the_link_is_gone():
    with pytest.raises(RuntimeError, match="no longer links"):
        commodities.find_link(b"<html>nothing here</html>")
    with pytest.raises(RuntimeError, match="could not be read"):
        commodities.parse(b"not a workbook", 2000)


def test_isic_loads_with_its_link_to_naics(conn):
    counts = registry.load_isic(conn)
    assert counts == {"isic_codes": 766, "naics_links": 1709}
    assert conn.execute("select title, level, parent_code from isic_codes where code = '2910'").fetchone() == ("Manufacture of motor vehicles", 4, "291")
    assert conn.execute("select parent_code from isic_codes where code = '29'").fetchone()[0] == "C"
    assert conn.execute("select count(*) from isic_codes where level > 1 and parent_code is null").fetchone()[0] == 0
    # Automobile manufacturing is one of several NAICS industries inside ISIC 2910.
    assert conn.execute("select isic_code, part_of_naics, part_of_isic from naics_isic where naics_code = '336110'").fetchall() == [("2910", False, True)]
    unlinked = conn.execute(
        """select count(*) from naics_codes n where n.version = 2022 and n.level = 6
           and not exists (select 1 from naics_isic l where l.naics_version = 2022 and l.naics_code = n.code)"""
    ).fetchone()[0]
    assert unlinked == 0
    assert registry.load_isic(conn) == counts
