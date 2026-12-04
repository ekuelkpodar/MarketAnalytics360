from datetime import date
from pathlib import Path

import httpx
import pytest

from m360.sources import qcew

FIXTURE = (Path(__file__).parent / "fixtures" / "qcew_us_2025q1.csv").read_bytes()
KEY = "US000:5:3361:employment"


def latest(conn, key):
    return conn.execute(
        """select o.period_start, o.value, o.vintage, o.vintage_basis, o.vintage_count
           from latest_observations o join series s on s.id = o.series_id where s.key = %s order by 1""",
        (key,),
    ).fetchall()


def transport(files: dict[tuple[int, int], bytes]):
    def handler(request: httpx.Request) -> httpx.Response:
        parts = request.url.path.split("/")
        body = files.get((int(parts[-4]), int(parts[-3])))
        return httpx.Response(200, content=body, headers={"content-type": "text/csv"}) if body else httpx.Response(404)

    return httpx.MockTransport(handler)


def test_parse_keeps_naics_industries_and_skips_undisclosed():
    titles = {"3361": "Motor Vehicle Manufacturing", "336": "Transportation Equipment Manufacturing", "3254": "Pharma", "61": "Educational Services", "423850": "x"}
    defs, obs = qcew.parse(FIXTURE, titles)
    keys = {d.key for d in defs}
    assert KEY in keys
    assert "US000:5:10:employment" in keys  # all industries, private
    assert "US000:3:61:employment" in keys  # local government education
    assert not any(":1011:" in k for k in keys)  # QCEW supersector, not a NAICS code
    assert not any(":0:" in k for k in keys)  # 'all ownerships' total is not loaded
    assert not any(":423850:" in k for k in keys)  # undisclosed ('-') row: unknown, not zero

    emp = sorted((o.period_start, o.value) for o in obs if o.series_key == KEY)
    assert emp == [(date(2025, 1, 1), 281065), (date(2025, 2, 1), 292414), (date(2025, 3, 1), 294467)]
    wage = [o for o in obs if o.series_key == "US000:5:3361:avg_weekly_wage"]
    assert len(wage) == 1 and wage[0].period_start == date(2025, 1, 1)


def test_parse_skips_suppressed_rows():
    suppressed = FIXTURE.replace(b'"US000","5","3361","16","0","2025","1",""', b'"US000","5","3361","16","0","2025","1","N"')
    assert suppressed != FIXTURE
    defs, _ = qcew.parse(suppressed, {"3361": "Motor Vehicle Manufacturing"})
    assert not any(":3361:" in d.key for d in defs)


def test_ingest_is_idempotent_and_keeps_revisions_as_vintages(conn):
    with httpx.Client(transport=transport({(2025, 1): FIXTURE})) as http:
        first = qcew.ingest(conn, http, (2025, 1), today=date(2025, 9, 1))
        assert first["quarters"] == ["2025Q1"] and first["observations_new"] == first["observations_seen"] > 0
        again = qcew.ingest(conn, http, (2025, 1), today=date(2025, 9, 2))
        assert again["observations_new"] == 0
    assert conn.execute("select count(*) from raw_records").fetchone()[0] == 1  # identical payload stored once

    # BLS revises January employment. The old value stays; the new one is a later vintage.
    revised = FIXTURE.replace(b",281065,", b",281900,")
    assert revised != FIXTURE
    with httpx.Client(transport=transport({(2025, 1): revised})) as http:
        third = qcew.ingest(conn, http, (2025, 1), today=date(2025, 12, 1))
    assert third["observations_new"] == 1
    jan = latest(conn, KEY)[0]
    assert (jan[1], jan[2], jan[3], jan[4]) == (281900, date(2025, 12, 1), "retrieved", 2)
    history = conn.execute(
        "select o.vintage, o.value from observations o join series s on s.id = o.series_id where s.key = %s and o.period_start = '2025-01-01' order by 1",
        (KEY,),
    ).fetchall()
    assert history == [(date(2025, 9, 1), 281065), (date(2025, 12, 1), 281900)]
    assert conn.execute("select count(*) from raw_records").fetchone()[0] == 2

    runs = conn.execute("select status from ingestion_runs where dataset_id = 'bls-qcew'").fetchall()
    assert runs == [("succeeded",)] * 3
    assert conn.execute("select is_stale from dataset_freshness where dataset_id = 'bls-qcew'").fetchone()[0] is False


def test_ingest_stops_at_latest_published_quarter(conn):
    q2 = FIXTURE.replace(b'"2025","1"', b'"2025","2"')
    with httpx.Client(transport=transport({(2025, 1): FIXTURE, (2025, 2): q2})) as http:
        result = qcew.ingest(conn, http, (2025, 1), today=date(2025, 12, 1))
    assert result["quarters"] == ["2025Q1", "2025Q2"]
    assert [r[0] for r in latest(conn, KEY)] == [date(2025, m, 1) for m in range(1, 7)]


def test_failed_run_is_recorded_and_writes_nothing(conn):
    with httpx.Client(transport=transport({})) as http:
        with pytest.raises(RuntimeError, match="no file for 2025 Q1"):
            qcew.ingest(conn, http, (2025, 1), today=date(2025, 12, 1))
    status, error = conn.execute("select status, error from ingestion_runs where dataset_id = 'bls-qcew'").fetchone()
    assert status == "failed" and "no file" in error
    assert conn.execute("select count(*) from observations").fetchone()[0] == 0
    assert conn.execute("select is_stale from dataset_freshness where dataset_id = 'bls-qcew'").fetchone()[0] is True


def test_format_change_fails_loudly(conn):
    with httpx.Client(transport=transport({(2025, 1): b'"area_fips","own_code","industry_code","disclosure_code","year","qtr"\n'})) as http:
        with pytest.raises(RuntimeError, match="zero observations"):
            qcew.ingest(conn, http, (2025, 1), (2025, 1), today=date(2025, 12, 1))
