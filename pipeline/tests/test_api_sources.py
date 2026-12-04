import json
from datetime import date

import httpx
import pytest

from m360.sources import bls_timeseries, fred


def bls_payload(value="159000", footnotes=None):
    def series(sid):
        return {
            "seriesID": sid,
            "data": [
                {"year": "2026", "period": "M02", "value": value, "footnotes": footnotes or [{}]},
                {"year": "2026", "period": "M01", "value": "-", "footnotes": [{}]},
                {"year": "2025", "period": "M13", "value": "1", "footnotes": [{}]},
            ],
        }

    return {"status": "REQUEST_SUCCEEDED", "message": [], "Results": {"series": [series(s) for s in bls_timeseries.SERIES]}}


def test_bls_parse_skips_missing_months_and_annual_averages():
    obs = bls_timeseries.parse(json.dumps(bls_payload(footnotes=[{"code": "P", "text": "preliminary"}])).encode())
    assert len(obs) == len(bls_timeseries.SERIES)
    assert all(o.period_start == date(2026, 2, 1) and o.status_code == "P" for o in obs)


def test_bls_quota_error_is_raised_and_recorded(conn):
    body = {"status": "REQUEST_NOT_PROCESSED", "message": ["daily threshold reached"], "Results": {}}
    with httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(200, json=body))) as http:
        with pytest.raises(RuntimeError, match="daily threshold"):
            bls_timeseries.ingest(conn, http, today=date(2026, 3, 10))
    assert conn.execute("select status from ingestion_runs where dataset_id = 'bls-timeseries'").fetchone()[0] == "failed"


def test_bls_ingest_records_preliminary_then_final_as_two_vintages(conn, monkeypatch):
    monkeypatch.setenv("BLS_API_KEY", "bls-secret")
    sent = []

    def handler(payload):
        def h(request):
            sent.append(json.loads(request.content))
            return httpx.Response(200, json=payload)

        return httpx.MockTransport(h)

    with httpx.Client(transport=handler(bls_payload("159000", [{"code": "P", "text": "preliminary"}]))) as http:
        bls_timeseries.ingest(conn, http, today=date(2026, 3, 10))
    with httpx.Client(transport=handler(bls_payload("159120"))) as http:
        result = bls_timeseries.ingest(conn, http, today=date(2026, 4, 10))
    assert result["observations_new"] == len(bls_timeseries.SERIES)
    rows = conn.execute(
        """select o.vintage, o.value, o.status_code from observations o join series s on s.id = o.series_id
           where s.key = 'CES0000000001' order by 1"""
    ).fetchall()
    assert rows == [(date(2026, 3, 10), 159000, "P"), (date(2026, 4, 10), 159120, None)]
    assert sent[0]["registrationkey"] == "bls-secret"
    assert "bls-secret" not in conn.execute("select string_agg(request_url, ' ') from raw_records").fetchone()[0]


FRED_SERIES = {"seriess": [{"id": "GDPC1", "title": "Real Gross Domestic Product", "units": "Billions of Chained 2017 Dollars", "frequency": "Quarterly", "seasonal_adjustment": "Seasonally Adjusted Annual Rate"}]}
FRED_OBS = {
    "count": 3,
    "observations": [
        {"realtime_start": "2025-04-30", "realtime_end": "2025-05-28", "date": "2025-01-01", "value": "23526.1"},
        {"realtime_start": "2025-05-29", "realtime_end": "9999-12-31", "date": "2025-01-01", "value": "23528.0"},
        {"realtime_start": "2025-07-30", "realtime_end": "9999-12-31", "date": "2025-04-01", "value": "."},
    ],
}


def test_fred_requires_a_key(conn, monkeypatch):
    monkeypatch.delenv("FRED_API_KEY", raising=False)
    with httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(500))) as http:
        with pytest.raises(SystemExit, match="FRED_API_KEY"):
            fred.ingest(conn, http)


def test_fred_stores_source_vintages_and_never_the_key(conn, monkeypatch):
    monkeypatch.setenv("FRED_API_KEY", "fred-secret")

    def handler(request):
        assert request.url.params["api_key"] == "fred-secret"
        return httpx.Response(200, json=FRED_SERIES if request.url.path.endswith("/series") else FRED_OBS)

    with httpx.Client(transport=httpx.MockTransport(handler)) as http:
        result = fred.ingest(conn, http, ["GDPC1"], today=date(2026, 1, 1))
        assert result["observations_new"] == 2  # the '.' value is missing, not zero
        assert fred.ingest(conn, http, ["GDPC1"], today=date(2026, 1, 2))["observations_new"] == 0

    rows = conn.execute("select period_start, vintage, vintage_basis, value::float from observations order by vintage").fetchall()
    assert rows == [
        (date(2025, 1, 1), date(2025, 4, 30), "source", 23526.1),
        (date(2025, 1, 1), date(2025, 5, 29), "source", 23528.0),
    ]
    # What was known on 2025-05-01 is the first estimate, not the revision.
    known = conn.execute(
        "select value from observations where vintage <= '2025-05-01' order by vintage desc limit 1"
    ).fetchone()[0]
    assert float(known) == pytest.approx(23526.1)
    unit, freq = conn.execute("select unit, frequency from series where key = 'GDPC1'").fetchone()
    assert (unit, freq) == ("Billions of Chained 2017 Dollars", "quarterly")
    stored = conn.execute("select string_agg(request_url, ' ') from raw_records").fetchone()[0]
    assert "fred-secret" not in stored
