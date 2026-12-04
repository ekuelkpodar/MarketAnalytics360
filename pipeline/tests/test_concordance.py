import pytest

from m360 import registry
from m360.store import SeriesDef, upsert_series


def test_derive_concordance_classifies_each_level():
    parents17 = {"11": None, "111": "11", "112": "11", "1111": "111", "1112": "111", "1121": "112"}
    parents22 = {"11": None, "111": "11", "113": "11", "1111": "111", "1115": "111", "1131": "113", "1132": "113"}
    # 1111 unchanged; 1112 renumbered to 1115; 1121 split into 1131 and 1132.
    pairs = {("1111", "1111"), ("1112", "1115"), ("1121", "1131"), ("1121", "1132")}
    got = registry.derive_concordance(pairs, parents17, parents22)
    assert got == {
        ("1111", "1111"): "equivalent",
        ("1112", "1115"): "equivalent",
        ("1121", "1131"): "partial",
        ("1121", "1132"): "partial",
        ("111", "111"): "equivalent",
        ("112", "113"): "equivalent",  # the split stays inside the group, so the group is unchanged
        ("11", "11"): "equivalent",
    }


def test_derive_concordance_marks_a_group_partial_when_activity_crosses_it():
    parents17 = {"1": None, "11": "1", "12": "1"}
    parents22 = {"1": None, "11": "1", "12": "1"}
    got = registry.derive_concordance({("11", "11"), ("12", "12"), ("12", "11")}, parents17, parents22)
    assert got[("11", "11")] == got[("12", "12")] == got[("12", "11")] == "partial"
    assert got[("1", "1")] == "equivalent"


@pytest.fixture()
def full(conn):
    registry.load_naics(conn, 2017)
    counts = registry.load_concordance(conn)
    conn.commit()
    return conn, counts


def relation(conn, a, b):
    row = conn.execute(
        "select relation from naics_concordance where from_version = 2017 and from_code = %s and to_version = 2022 and to_code = %s", (a, b)
    ).fetchone()
    return row and row[0]


def test_official_concordance_loads_at_every_level(full):
    conn, counts = full
    assert conn.execute("select count(*) from naics_codes where version = 2017").fetchone()[0] == 2196
    assert conn.execute("select count(*) from naics_codes where version = 2017 and level > 2 and parent_code is null").fetchone()[0] == 0
    six = conn.execute(
        """select count(*) from naics_concordance c join naics_codes n on n.version = 2017 and n.code = c.from_code
           where c.from_version = 2017 and n.level = 6"""
    ).fetchone()[0]
    assert six == 1150  # the published 6-digit concordance
    assert counts["links"] == counts["equivalent"] + counts["partial"] > 1150
    # Stored in both directions.
    assert conn.execute("select count(*) from naics_concordance").fetchone()[0] == 2 * counts["links"]
    # Every code on both sides is linked to something.
    for a, b in ((2017, 2022), (2022, 2017)):
        orphans = conn.execute(
            """select count(*) from naics_codes n where n.version = %s and not exists
                 (select 1 from naics_concordance c where c.from_version = n.version and c.from_code = n.code and c.to_version = %s)""",
            (a, b),
        ).fetchone()[0]
        assert orphans == 0


def test_known_changes_between_2017_and_2022(full):
    conn, _ = full
    assert relation(conn, "111110", "111110") == "equivalent"  # unchanged
    assert relation(conn, "3361", "3361") == "equivalent"  # motor vehicle manufacturing, unchanged
    assert relation(conn, "517311", "517111") == "equivalent"  # wired telecom, renumbered
    assert relation(conn, "454110", "455110") == "partial"  # online retail was spread across store types
    assert relation(conn, "519130", "516210") == "partial"  # internet publishing was split up
    assert relation(conn, "44-45", "44-45") == "equivalent"  # retail was reorganised within the sector
    assert relation(conn, "51", "51") == "equivalent"
    assert relation(conn, "454", "455") == "partial"


def test_reloading_is_idempotent(full):
    conn, counts = full
    assert registry.load_concordance(conn) == counts
    assert conn.execute("select count(*) from naics_concordance").fetchone()[0] == 2 * counts["links"]


def test_series_coded_in_2017_are_read_against_2022(full):
    conn, _ = full

    def s(key, version, code):
        return SeriesDef(key=key, name=key, measure="employment", unit="employees", frequency="annual", geography="United States", naics_version=version, naics_code=code)

    ids = upsert_series(conn, "census-cbp", [s("a", 2017, "3361"), s("b", 2017, "517311"), s("c", 2017, "454110"), s("t", None, None)])
    ids |= upsert_series(conn, "bls-qcew", [s("q", 2022, "3361")])
    rows = conn.execute("select series_id, naics_2022, relation from series_naics_2022").fetchall()
    assert (ids["a"], "3361", "equivalent") in rows and (ids["q"], "3361", "equivalent") in rows
    assert (ids["b"], "517111", "equivalent") in rows
    online = [r for r in rows if r[0] == ids["c"]]
    assert len(online) == 42 and {r[2] for r in online} == {"partial"}
    assert not [r for r in rows if r[0] == ids["t"]]  # a total has no NAICS code
