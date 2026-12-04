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
    with {2022: config.NAICS_FILE, 2017: config.NAICS_2017_FILE}[version].open(newline="") as f:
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


def derive_concordance(pairs: set[tuple[str, str]], parents_from: dict[str, str | None], parents_to: dict[str, str | None]) -> dict[tuple[str, str], str]:
    """Extend a 6-digit concordance to every level and classify each link.

    Each 6-digit pair is lifted to its ancestors at the same level. A link is 'equivalent' only
    when each code's sole counterpart is the other, which means no activity moved in or out of
    either one; any other link is 'partial'.
    """

    def lineage(code: str, parents: dict[str, str | None]) -> list[str]:
        out = [code]
        while parents[out[-1]]:
            out.append(parents[out[-1]])
        return out  # 6-digit code first, sector last

    links: set[tuple[str, str]] = set()
    for a, b in pairs:
        la, lb = lineage(a, parents_from), lineage(b, parents_to)
        if len(la) != len(lb):
            raise ValueError(f"{a} and {b} sit at different depths")
        links.update(zip(la, lb))
    partners_from: dict[str, set[str]] = {}
    partners_to: dict[str, set[str]] = {}
    for a, b in links:
        partners_from.setdefault(a, set()).add(b)
        partners_to.setdefault(b, set()).add(a)
    return {(a, b): "equivalent" if len(partners_from[a]) == 1 and len(partners_to[b]) == 1 else "partial" for a, b in links}


def load_concordance(conn: psycopg.Connection) -> dict:
    """Load the official 2017 to 2022 concordance, in both directions, at every level."""
    with config.NAICS_CONCORDANCE_FILE.open(newline="") as f:
        pairs = {(r["naics_2017"], r["naics_2022"]) for r in csv.DictReader(f)}
    parents = {
        v: dict(conn.execute("select code, parent_code from naics_codes where version = %s", (v,)).fetchall()) for v in (2017, 2022)
    }
    relations = derive_concordance(pairs, parents[2017], parents[2022])
    conn.execute("delete from naics_concordance where (from_version, to_version) in ((2017, 2022), (2022, 2017))")
    with conn.cursor().copy("copy naics_concordance (from_version, from_code, to_version, to_code, relation) from stdin") as copy:
        for (a, b), relation in sorted(relations.items()):
            copy.write_row((2017, a, 2022, b, relation))
            copy.write_row((2022, b, 2017, a, relation))
    counts = {"links": len(relations), "equivalent": sum(r == "equivalent" for r in relations.values())}
    counts["partial"] = counts["links"] - counts["equivalent"]
    return counts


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
