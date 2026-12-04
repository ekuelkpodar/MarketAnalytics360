import csv
import json

import psycopg

from . import config
from .db import audit

FITS = {"exact", "partial", "proxy"}


def load_registry(conn: psycopg.Connection) -> dict:
    data = json.loads(config.REGISTRY_FILE.read_text())
    for s in data["sources"]:
        conn.execute(
            """insert into sources (id, name, publisher, url, access_method, requires_key, cost, coverage,
                                    license, redistribution, attribution, notes, status)
               values (%(id)s, %(name)s, %(publisher)s, %(url)s, %(accessMethod)s, %(requiresKey)s, %(cost)s,
                       %(coverage)s, %(license)s, %(redistribution)s, %(attribution)s, %(notes)s, %(status)s)
               on conflict (id) do update set
                 name = excluded.name, publisher = excluded.publisher, url = excluded.url,
                 access_method = excluded.access_method, requires_key = excluded.requires_key,
                 cost = excluded.cost, coverage = excluded.coverage, license = excluded.license,
                 redistribution = excluded.redistribution, attribution = excluded.attribution,
                 notes = excluded.notes, status = excluded.status""",
            {"notes": None, **s},
        )
    for d in data["datasets"]:
        conn.execute(
            """insert into datasets (id, source_id, name, description, refresh_cadence, stale_after_days, methodology_url)
               values (%(id)s, %(sourceId)s, %(name)s, %(description)s, %(refreshCadence)s, %(staleAfterDays)s, %(methodologyUrl)s)
               on conflict (id) do update set
                 source_id = excluded.source_id, name = excluded.name, description = excluded.description,
                 refresh_cadence = excluded.refresh_cadence, stale_after_days = excluded.stale_after_days,
                 methodology_url = excluded.methodology_url""",
            {"methodologyUrl": None, **d},
        )
    return {"sources": len(data["sources"]), "datasets": len(data["datasets"])}


def load_naics(conn: psycopg.Connection, version: int = 2022) -> int:
    with config.NAICS_FILE.open(newline="") as f:
        rows = list(csv.DictReader(f))
    # Parents first, so the self-referencing foreign key holds.
    rows.sort(key=lambda r: int(r["level"]))
    for r in rows:
        conn.execute(
            """insert into naics_codes (version, code, title, level, parent_code) values (%s, %s, %s, %s, %s)
               on conflict (version, code) do update set title = excluded.title, level = excluded.level,
                 parent_code = excluded.parent_code""",
            (version, r["code"], r["title"], int(r["level"]), r["parent_code"] or None),
        )
    return len(rows)


def validate_mapping(mapping: list[dict], industry_ids: set[str], naics: set[str]) -> list[str]:
    """Return a list of problems; empty means the mapping is consistent."""
    problems = []
    seen = set()
    for entry in mapping:
        iid = entry["industryId"]
        if iid in seen:
            problems.append(f"{iid}: listed twice")
        seen.add(iid)
        if iid not in industry_ids:
            problems.append(f"{iid}: not in data/industries.json")
        if not entry["codes"] and not entry.get("note"):
            problems.append(f"{iid}: no codes and no note explaining why")
        codes = [c["code"] for c in entry["codes"]]
        if len(codes) != len(set(codes)):
            problems.append(f"{iid}: duplicate code")
        for c in entry["codes"]:
            if c["code"] not in naics:
                problems.append(f"{iid}: {c['code']} is not a NAICS {entry['naicsVersion']} code")
            if c["fit"] not in FITS:
                problems.append(f"{iid}: unknown fit {c['fit']!r}")
    for missing in sorted(industry_ids - seen):
        problems.append(f"{missing}: has no mapping entry")
    return problems


def load_industry_mapping(conn: psycopg.Connection) -> dict:
    mapping = json.loads(config.INDUSTRY_NAICS_FILE.read_text())
    industry_ids = {i["id"] for i in json.loads(config.INDUSTRIES_FILE.read_text())}
    naics = {r[0] for r in conn.execute("select code from naics_codes where version = 2022")}
    problems = validate_mapping(mapping, industry_ids, naics)
    if problems:
        raise SystemExit("Industry mapping is invalid:\n  " + "\n  ".join(problems))

    conn.execute("delete from industry_naics")
    conn.execute("delete from industry_mapping_notes")
    rows = 0
    for entry in mapping:
        for position, c in enumerate(entry["codes"]):
            conn.execute(
                "insert into industry_naics (industry_id, naics_version, naics_code, fit, position) values (%s, %s, %s, %s, %s)",
                (entry["industryId"], entry["naicsVersion"], c["code"], c["fit"], position),
            )
            rows += 1
        if entry.get("note"):
            conn.execute(
                "insert into industry_mapping_notes (industry_id, note) values (%s, %s)", (entry["industryId"], entry["note"])
            )
    unmapped = sum(1 for e in mapping if not e["codes"])
    audit(conn, "load", "industry_naics", {"rows": rows, "unmapped": unmapped})
    return {"industries": len(mapping), "rows": rows, "unmapped": unmapped}
