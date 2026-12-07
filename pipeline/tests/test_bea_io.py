import io

import httpx
import openpyxl
import pytest

from m360.sources import bea_io


def workbook(header="Code") -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "2017"
    for row in [
        ["The Use Table (synthetic test values)"],
        ["Commodities/Industries", None, "Farms", "Car  makers", "Total Intermediate", "Personal consumption", "Exports", "Total use of products"],
        [header, "Commodity Description", "111000", "336111", "T001", "F01000", "F04000", "T019"],
        ["111000", "Farm products", "10", None, "10", "70", "20", "100"],
        ["336111", "Cars", "5", "15", "20", "150", "-", "200"],
        ["S00300", "Noncomparable imports", None, "3", "3", None, None, "3"],
        ["T005", "Total intermediate inputs", "15", "18", None, None, None, None],
        ["V00100", "Compensation of employees", "30", "40", None, None, None, None],
        ["VABAS", "Value added (basic value)", "85", "182", None, None, None, None],
        ["T018", "Total industry output (basic value)", "100", "200", None, None, None, None],
        ["Note. Detail may not add to totals."],
    ]:
        ws.append(row)
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def test_parse_separates_industries_final_users_and_totals():
    table = bea_io.parse(workbook())
    assert [(u["code"], u["title"], u["kind"]) for u in table["users"]] == [
        ("111000", "Farms", "industry"), ("336111", "Car makers", "industry"), ("F01000", "Personal consumption", "final"), ("F04000", "Exports", "final"),
    ]
    cars = table["users"][1]
    assert (cars["total_output"], cars["total_intermediate"], cars["value_added"], cars["compensation"]) == (200, 18, 182, 40)
    assert "total_output" not in table["users"][2]
    assert table["commodities"][1] == {"code": "336111", "title": "Cars", "total_intermediate_use": 20, "total_use": 200}
    # Empty and non-numeric cells are not stored; the total columns are not users.
    assert sorted(table["cells"]) == [
        ("111000", "111000", 10), ("111000", "F01000", 70), ("111000", "F04000", 20),
        ("336111", "111000", 5), ("336111", "336111", 15), ("336111", "F01000", 150), ("S00300", "336111", 3),
    ]


def test_ingest_replaces_the_table_and_keeps_the_file(conn):
    def run(body):
        with httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(200, content=body))) as http:
            return bea_io.ingest(conn, http)

    first = run(workbook())
    assert (first["industries"], first["commodities"], first["cells"]) == (2, 3, 7)
    run(workbook())
    assert conn.execute("select count(*) from io_use").fetchone()[0] == 7
    assert conn.execute("select count(*) from raw_records where dataset_id = 'bea-io-use'").fetchone()[0] == 1
    assert conn.execute("select total_output, kind from io_users where code = '336111'").fetchone() == (200, "industry")


def test_a_changed_layout_is_an_error_not_an_empty_table(conn):
    with pytest.raises(RuntimeError, match="format may have changed"):
        bea_io.parse(workbook(header="Kode"))
    with pytest.raises(RuntimeError, match="could not be read"):
        bea_io.parse(b"not a workbook")
    with httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(200, content=workbook(header="Kode")))) as http:
        with pytest.raises(RuntimeError):
            bea_io.ingest(conn, http)
    assert conn.execute("select status from ingestion_runs where dataset_id = 'bea-io-use'").fetchone()[0] == "failed"
