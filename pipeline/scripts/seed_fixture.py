"""Seed an EMPTY database with the small real QCEW extract used by the tests, plus a SYNTHETIC
County Business Patterns extract and a SYNTHETIC BEA value added extract (invented numbers in
the publishers' layouts; no real extracts could be captured without API keys), plus a small
REAL extract of the country-level data (World Bank, IMF, BIS) for 13 economies and four groups,
as published on 2026-12-07, plus a REAL extract of BEA's 2017 use table (every industry and
commodity total, and the cells for motor vehicle and aerospace manufacturing).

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
                    store.SeriesDef(r["key"], r["name"], r["measure"], r["unit"], r["frequency"], r["geography"], country_iso3=r["country_iso3"], isic_code=r["isic_code"] or None)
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


def seed_trade(conn) -> None:
    """A real extract of goods trade for the fixture economies; partners outside the fixture are left out."""
    body = (FIXTURES / "trade_partners.csv").read_bytes()
    with db.ingestion_run(conn, "wits-trade", {"fixture": "trade_partners.csv"}) as (run_id, stats):
        raw_id = store.save_raw(conn, "wits-trade", run_id, "fixture://trade_partners.csv", body, "text/csv")
        with (FIXTURES / "trade_products.csv").open(newline="") as f:
            for r in csv.DictReader(f):
                conn.execute(
                    "insert into trade_products (year, reporter_iso3, product_code, product_name, flow, value_usd, raw_record_id) values (%s,%s,%s,%s,%s,%s,%s)",
                    (r["year"], r["reporter_iso3"], r["product_code"], r["product_name"], r["flow"], r["value_usd"], raw_id),
                )
        rows = list(csv.DictReader(body.decode().splitlines()))
        for r in rows:
            conn.execute(
                "insert into trade_partners (year, reporter_iso3, partner_iso3, flow, value_usd, raw_record_id) values (%s,%s,%s,%s,%s,%s)",
                (r["year"], r["reporter_iso3"], r["partner_iso3"], r["flow"], r["value_usd"], raw_id),
            )
        stats["observations_new"] = len(rows)
        print("wits-trade", len(rows))


def seed_input_output(conn) -> None:
    def rows(name):
        with (FIXTURES / name).open(newline="") as f:
            return list(csv.DictReader(f))

    n = lambda v: v or None  # noqa: E731
    body = (FIXTURES / "io_use_2017_extract.csv").read_bytes()
    with db.ingestion_run(conn, "bea-io-use", {"fixture": "io_use_2017_extract.csv"}) as (run_id, stats):
        raw_id = store.save_raw(conn, "bea-io-use", run_id, "fixture://io_use_2017_extract.csv", body, "text/csv")
        for r in rows("io_users_2017.csv"):
            conn.execute(
                "insert into io_users (year, code, title, kind, total_output, total_intermediate, value_added, compensation) values (2017,%s,%s,%s,%s,%s,%s,%s)",
                (r["code"], r["title"], r["kind"], n(r["total_output"]), n(r["total_intermediate"]), n(r["value_added"]), n(r["compensation"])),
            )
        for r in rows("io_commodities_2017.csv"):
            conn.execute(
                "insert into io_commodities (year, code, title, total_intermediate_use, total_use) values (2017,%s,%s,%s,%s)",
                (r["code"], r["title"], n(r["total_intermediate_use"]), n(r["total_use"])),
            )
        cells = rows("io_use_2017_extract.csv")
        for r in cells:
            conn.execute(
                "insert into io_use (year, commodity_code, user_code, value, raw_record_id) values (2017,%s,%s,%s,%s)",
                (r["commodity_code"], r["user_code"], r["value"], raw_id),
            )
        stats["observations_new"] = len(cells)
        print("bea-io-use", len(cells))


def seed_bank_claims(conn) -> None:
    """A real extract of cross-border bank lending between the fixture economies, with the all-reporters total."""
    body = (FIXTURES / "bank_claims.csv").read_bytes()
    with db.ingestion_run(conn, "bis-bank-links", {"fixture": "bank_claims.csv"}) as (run_id, stats):
        raw_id = store.save_raw(conn, "bis-bank-links", run_id, "fixture://bank_claims.csv", body, "text/csv")
        rows = list(csv.DictReader(body.decode().splitlines()))
        for r in rows:
            conn.execute(
                "insert into bank_claims (period_start, lender_iso3, borrower_iso3, value_usd, raw_record_id) values (%s,%s,%s,%s,%s)",
                (r["period_start"], r["lender_iso3"], r["borrower_iso3"], r["value_usd"], raw_id),
            )
        stats["observations_new"] = len(rows)
        print("bis-bank-links", len(rows))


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
        seed_trade(conn)
        seed_bank_claims(conn)
        seed_input_output(conn)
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
