import pytest

from m360 import registry
from m360.store import SeriesDef, upsert_series

# A toy NAICS: one sector, two groups, four 6-digit industries. Identical in both versions
# except that 2022 renumbers 100002 to 100009.
NAICS_2017 = {"10": None, "101": "10", "102": "10", "100001": "101", "100002": "101", "100003": "102", "100004": "102"}
NAICS_2022 = {"10": None, "101": "10", "102": "10", "100001": "101", "100009": "101", "100003": "102", "100004": "102"}
CONCORDANCE = {("100001", "100001"), ("100002", "100009"), ("100003", "100003"), ("100004", "100004")}


def derive(bea_parents, detail_naics):
    return registry.derive_bea_links(bea_parents, detail_naics, {2017: NAICS_2017, 2022: NAICS_2022}, CONCORDANCE)


def test_relations_are_read_from_the_bea_side():
    # BEA groups 100001-100003 into 'A' and leaves 100004 as 'B'.
    bea = {"S": None, "A": "S", "B": "S", "a1": "A", "a2": "A", "b1": "B"}
    got = derive(bea, [("a1", "101"), ("a2", "100003"), ("b1", "100004")])
    assert got[("A", 2017, "101")] == "broader"  # all of 101, plus 100003
    assert got[("A", 2017, "102")] == "overlap"  # shares 100003, lacks 100004, holds 101
    assert got[("A", 2017, "10")] == "narrower"
    assert got[("a1", 2017, "101")] == "equivalent"
    assert got[("a1", 2017, "100001")] == "broader"
    assert got[("S", 2017, "10")] == "equivalent"
    assert ("B", 2017, "101") not in got  # nothing in common
    # The renumbered industry is followed into 2022.
    assert got[("a1", 2022, "101")] == "equivalent"
    assert got[("a1", 2022, "100009")] == "broader"
    assert ("a1", 2022, "100002") not in got


def test_an_industry_bea_splits_is_not_wholly_in_either_half():
    bea = {"S": None, "x": "S", "y": "S"}
    got = derive(bea, [("x", "101"), ("y", "101"), ("y", "102")])
    assert got[("x", 2017, "101")] == "narrower"  # x is inside 101 but does not hold all of it
    assert got[("y", 2017, "101")] == "overlap"
    assert got[("y", 2017, "102")] == "broader"
    assert got[("S", 2017, "101")] == "broader"  # together they do hold all of it


def test_content_outside_naics_rules_out_equivalent_and_narrower():
    # 'h' has no NAICS codes, as with owner-occupied housing.
    bea = {"S": None, "A": "S", "a1": "A", "h": "A"}
    got = derive(bea, [("a1", "10")])
    assert got[("a1", 2017, "10")] == "equivalent"
    assert got[("A", 2017, "10")] == "broader"
    assert got[("A", 2017, "101")] == "broader"
    assert not [k for k in got if k[0] == "h"]


@pytest.fixture()
def full(conn):
    registry.load_naics(conn, 2017)
    registry.load_concordance(conn)
    counts = registry.load_bea_crosswalk(conn)
    conn.commit()
    return conn, counts


def relation(conn, bea, version, naics):
    row = conn.execute(
        "select relation from bea_naics where bea_code = %s and naics_version = %s and naics_code = %s", (bea, version, naics)
    ).fetchone()
    return row and row[0]


def test_official_table_loads(full):
    conn, counts = full
    assert counts["industries"] == 582
    levels = dict(conn.execute("select level, count(*) from bea_industries group by 1").fetchall())
    assert levels == {"sector": 23, "summary": 65, "underlying_summary": 94, "detail": 400}
    assert conn.execute("select count(*) from bea_industries where level <> 'sector' and parent_code is null").fetchone()[0] == 0
    assert conn.execute("select count(*) from bea_naics").fetchone()[0] == counts["links"]
    assert counts["links"] == counts["equivalent"] + counts["broader"] + counts["narrower"] + counts["overlap"]
    # BEA's table accounts for every 2017 industry except public administration (sector 92).
    unlinked = conn.execute(
        """select distinct left(n.code, 2) from naics_codes n where n.version = 2017 and n.level = 6
           and not exists (select 1 from bea_naics l where l.naics_version = 2017 and l.naics_code = n.code)"""
    ).fetchall()
    assert unlinked == [("92",)]


@pytest.mark.parametrize(
    "bea, version, naics, expected",
    [
        ("211", 2017, "211", "equivalent"),  # oil and gas extraction
        ("211", 2022, "211", "equivalent"),
        ("3361MV", 2022, "3361", "broader"),  # motor vehicles, bodies and trailers, and parts
        ("3361MV", 2022, "3363", "broader"),
        ("3361MV", 2022, "336", "narrower"),
        ("3364OT", 2022, "3364", "broader"),  # BEA groups aerospace with other transportation equipment
        ("3364", 2022, "3364", "equivalent"),  # the underlying summary level is aerospace alone
        ("44RT", 2022, "44-45", "equivalent"),
        ("4A0", 2022, "4582", "broader"),  # shoe retailers sit inside 'other retail' in both NAICS versions
        ("42", 2017, "42", "broader"),  # BEA wholesale also holds customs duties
        ("53", 2017, "53", "broader"),  # BEA real estate also holds owner-occupied housing
        ("HS", 2017, "531", "overlap"),  # housing: part of real estate, plus owner-occupied housing
        ("ORE", 2017, "531", "narrower"),
        ("23", 2022, "23", "equivalent"),
        ("233210", 2022, "23", "narrower"),  # BEA construction detail is by type of structure
        ("233210", 2022, "236", "overlap"),
        ("511", 2022, "513", "narrower"),  # NAICS 2022 publishing took in internet publishing
        ("513", 2022, "517", "broader"),  # BEA broadcasting and telecommunications
        ("GFE", 2017, "491", "broader"),  # the postal service is a federal government enterprise
        ("211", 2022, "212", None),
    ],
)
def test_known_relations(full, bea, version, naics, expected):
    assert relation(full[0], bea, version, naics) == expected


def test_reloading_is_idempotent(full):
    conn, counts = full
    assert registry.load_bea_crosswalk(conn) == counts
    assert conn.execute("select count(*) from bea_industries").fetchone()[0] == 582


def test_bea_series_are_read_against_naics_2022(full):
    conn, _ = full

    def s(code):
        return SeriesDef(key=f"T1:A:{code}", name=code, measure="value_added", unit="Billions of dollars", frequency="annual", geography="United States")

    ids = upsert_series(conn, "bea-gdp-by-industry", [s("3361MV"), s("211"), s("GDP")])
    rows = conn.execute("select series_id, naics_2022, relation, bea_level from bea_series_naics_2022").fetchall()
    assert (ids["T1:A:3361MV"], "3361", "broader", "summary") in rows
    assert (ids["T1:A:211"], "211", "equivalent", "summary") in rows
    assert not [r for r in rows if r[0] == ids["T1:A:GDP"]]  # total GDP is not an industry in BEA's table
