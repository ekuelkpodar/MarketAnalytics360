"""Seed an EMPTY database with the small real QCEW extract used by the tests, plus a SYNTHETIC
County Business Patterns extract and a SYNTHETIC BEA value added extract (invented numbers in
the publishers' layouts; no real extracts could be captured without API keys), plus a small
REAL extract of the country-level data (World Bank, IMF, BIS) for 13 economies and four groups,
as published on 2026-12-07.

For CI and local end-to-end tests only. It refuses to touch a database that already holds
observations, so it cannot overwrite real data.
"""

from datetime import date
from pathlib import Path

import csv
import json
import os

import httpx

from m360 import db, registry, store
from m360.sources import bea, cbp, qcew

FIXTURES = Path(__file__).resolve().parents[1] / "tests" / "fixtures"
FIXTURE = FIXTURES / "qcew_us_2025q1.csv"


def cbp_response(request: httpx.Request) -> httpx.Response:
    years = json.loads((FIXTURES / "cbp_us_synthetic.json").read_text())["years"]
    year = request.url.path.split("/")[2]
    if year not in years:
        return httpx.Response(404)
    if request.url.path.endswith("variables.json"):
        return httpx.Response(200, content=(FIXTURES / "cbp_variables_2023.json").read_bytes())
    return httpx.Response(200, json=years[year])


def bea_response(request: httpx.Request) -> httpx.Response:
    fixture = json.loads((FIXTURES / "bea_synthetic.json").read_text())
    return httpx.Response(200, json=fixture["tables" if request.url.params["method"] == "GetParameterValues" else "data"])


def seed_global(conn) -> None:
    """Countries and a real extract of the global datasets, written through the normal store functions."""
    with (FIXTURES / "global_countries.csv").open(newline="") as f:
        for r in csv.DictReader(f):
            conn.execute(
                "insert into countries (iso3, iso2, name, region, income_group, is_aggregate, latitude, longitude) values (%s,%s,%s,%s,%s,%s,%s,%s)",
                (r["iso3"], r["iso2"] or None, r["name"], r["region"] or None, r["income_group"] or None, r["is_aggregate"] == "t", r["latitude"] or None, r["longitude"] or None),
            )
    conn.commit()
    with (FIXTURES / "global_series.csv").open(newline="") as f:
        series = list(csv.DictReader(f))
    body = (FIXTURES / "global_observations.csv").read_bytes()
    observations = list(csv.DictReader(body.decode().splitlines()))
    for dataset in sorted({r["dataset_id"] for r in series}):
        with db.ingestion_run(conn, dataset, {"fixture": "global_observations.csv"}) as (run_id, stats):
            raw_id = store.save_raw(conn, dataset, run_id, "fixture://global_observations.csv", body, "text/csv")
            ids = store.upsert_series(
                conn,
                dataset,
                [
                    store.SeriesDef(r["key"], r["name"], r["measure"], r["unit"], r["frequency"], r["geography"], country_iso3=r["country_iso3"])
                    for r in series
                    if r["dataset_id"] == dataset
                ],
            )
            obs = [
                store.Obs(r["key"], date.fromisoformat(r["period_start"]), r["value"], r["status_code"] or None)
                for r in observations
                if r["dataset_id"] == dataset
            ]
            stats["observations_new"] = store.record_observations(conn, ids, obs, raw_id, date.today())
            print(dataset, stats["observations_new"])


def main() -> None:
    with db.connect() as conn:
        db.migrate(conn)
        if conn.execute("select count(*) from observations").fetchone()[0]:
            raise SystemExit("Refusing to seed: this database already holds observations.")
        registry.load_registry(conn)
        registry.load_naics(conn)
        registry.load_naics(conn, 2017)
        registry.load_concordance(conn)
        registry.load_bea_crosswalk(conn)
        registry.load_industry_mapping(conn)
        registry.load_isic(conn)
        conn.commit()
        seed_global(conn)
        transport = httpx.MockTransport(lambda request: httpx.Response(200, content=FIXTURE.read_bytes()))
        with httpx.Client(transport=transport) as http:
            print(qcew.ingest(conn, http, (2025, 1), (2025, 1), today=date.today()))
        os.environ.setdefault("CENSUS_API_KEY", "not-a-real-key")  # never sent anywhere: the transport below is local
        with httpx.Client(transport=httpx.MockTransport(cbp_response)) as http:
            print(cbp.ingest(conn, http, 2022, today=date.today()))
        os.environ.setdefault("BEA_API_KEY", "not-a-real-key")  # likewise never sent anywhere
        with httpx.Client(transport=httpx.MockTransport(bea_response)) as http:
            print(bea.ingest(conn, http, today=date.today()))


if __name__ == "__main__":
    main()
