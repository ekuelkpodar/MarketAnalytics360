import json

from m360 import config, db, registry


def test_migrations_are_recorded_and_not_reapplied(conn):
    assert db.migrate(conn) == []
    assert conn.execute("select count(*) from schema_migrations").fetchone()[0] >= 1


def test_registry_loads_and_is_idempotent(conn):
    before = conn.execute("select count(*) from sources").fetchone()[0]
    registry.load_registry(conn)
    assert conn.execute("select count(*) from sources").fetchone()[0] == before
    # Every source states its redistribution position; nothing is ingested without one.
    assert conn.execute("select count(*) from sources where redistribution is null or license = ''").fetchone()[0] == 0
    assert conn.execute("select redistribution from sources where id = 'fred'").fetchone()[0] == "review"


def test_naics_hierarchy(conn):
    assert conn.execute("select count(*) from naics_codes").fetchone()[0] == 2125
    row = conn.execute("select title, level, parent_code from naics_codes where code = '3361'").fetchone()
    assert row == ("Motor Vehicle Manufacturing", 4, "336")
    assert conn.execute("select parent_code from naics_codes where code = '336'").fetchone()[0] == "31-33"
    # Every non-sector code has a parent that exists (also enforced by the foreign key).
    assert conn.execute("select count(*) from naics_codes where level > 2 and parent_code is null").fetchone()[0] == 0


def test_every_industry_is_mapped_or_explained(conn):
    industries = {i["id"] for i in json.loads(config.INDUSTRIES_FILE.read_text())}
    mapped = {r[0] for r in conn.execute("select distinct industry_id from industry_naics")}
    noted = {r[0] for r in conn.execute("select industry_id from industry_mapping_notes")}
    assert mapped | noted == industries
    assert len(industries - mapped) == 4  # no NAICS equivalent; each carries a note
    assert industries - mapped <= noted


def test_validate_mapping_reports_problems():
    mapping = [
        {"industryId": "a", "naicsVersion": 2022, "codes": [{"code": "999999", "fit": "exact"}]},
        {"industryId": "b", "naicsVersion": 2022, "codes": []},
        {"industryId": "ghost", "naicsVersion": 2022, "codes": [{"code": "11", "fit": "close"}]},
    ]
    problems = registry.validate_mapping(mapping, {"a", "b", "c"}, {"11"})
    text = "\n".join(problems)
    assert "999999 is not a NAICS" in text
    assert "b: no codes and no note" in text
    assert "ghost: not in data/industries.json" in text
    assert "unknown fit 'close'" in text
    assert "c: has no mapping entry" in text


def test_row_level_security_is_on_for_every_table(conn):
    """Supabase exposes the public schema over its Data API; RLS with no policy denies it."""
    unprotected = conn.execute(
        "select tablename from pg_tables where schemaname = 'public' and not rowsecurity"
    ).fetchall()
    assert unprotected == []
    views = dict(conn.execute("select relname, reloptions::text from pg_class where relkind = 'v' and relnamespace = 'public'::regnamespace").fetchall())
    assert all("security_invoker=true" in (opts or "") for opts in views.values()), views
    # Plain Postgres has no auth schema, so no profiles table is created here.
    assert conn.execute("select to_regclass('public.profiles')").fetchone()[0] is None
