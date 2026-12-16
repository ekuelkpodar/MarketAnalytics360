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
import math
import os
import random

import httpx

from m360 import db, registry, store
from m360.sources import bea, cbp, qcew
from m360.store import Obs, SeriesDef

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


# Real NBER recession months (start, end inclusive); everything else in the history below is synthetic.
RECESSIONS = [((1953, 7), (1954, 5)), ((1957, 8), (1958, 4)), ((1960, 4), (1961, 2)), ((1969, 12), (1970, 11)), ((1973, 11), (1975, 3)),
              ((1980, 1), (1980, 7)), ((1981, 7), (1982, 11)), ((1990, 7), (1991, 3)), ((2001, 3), (2001, 11)), ((2007, 12), (2009, 6)), ((2020, 2), (2020, 4))]
FF49_NAMES = ["Agric", "Food", "Soda", "Beer", "Smoke", "Toys", "Fun", "Books", "Hshld", "Clths", "Hlth", "MedEq", "Drugs", "Chems", "Rubbr", "Txtls", "BldMt",
              "Cnstr", "Steel", "FabPr", "Mach", "ElcEq", "Autos", "Aero", "Ships", "Guns", "Gold", "Mines", "Coal", "Oil", "Util", "Telcm", "PerSv", "BusSv",
              "Hardw", "Softw", "Chips", "LabEq", "Paper", "Boxes", "Trans", "Whlsl", "Rtail", "Meals", "Banks", "Insur", "RlEst", "Fin", "Other"]


def synthetic_history(start_year: int = 1950, end: tuple[int, int] = (2025, 12)) -> dict[str, dict[str, list[Obs] | list[SeriesDef]]]:
    """SYNTHETIC monthly U.S. history with a plausible shape (inflation eras, real recession dates,
    rates that follow inflation, equity returns that fall in recessions). Deterministic."""
    rng = random.Random(20261216)
    months = [(y, m) for y in range(start_year, end[0] + 1) for m in range(1, 13) if (y, m) <= end]
    in_rec = [any(a <= ym <= b for a, b in RECESSIONS) for ym in months]
    out: dict[str, dict] = {k: {"defs": [], "obs": []} for k in ["fred-history", "ff-industry-49", "ff-factors", "aqr-tsmom", "cboe-vix", "wb-commodities"]}

    def add(dataset: str, key: str, name: str, measure: str, unit: str, values: list[float | None]):
        out[dataset]["defs"].append(SeriesDef(key, f"SYNTHETIC {name}", measure, unit, "monthly", "United States", country_iso3="USA"))
        out[dataset]["obs"] += [Obs(key, date(y, m, 1), round(v, 6)) for (y, m), v in zip(months, values) if v is not None]

    def infl_mean(y: int) -> float:
        return 0.55 if 1966 <= y <= 1981 else 0.6 if 2021 <= y <= 2022 else 0.12 if y < 1966 else 0.22

    cpi, ip, pay, oil, m2, ppi, gold = [24.0], [20.0], [45000.0], [3.0], [200.0], [28.0], [35.0]
    ff, gs10 = [1.5], [2.5]
    mkt, rf = [], []
    for i, (y, m) in enumerate(months):
        r = in_rec[i]
        inf = infl_mean(y) + rng.gauss(0, 0.2)
        if i:
            cpi.append(cpi[-1] * (1 + inf / 100))
            ip.append(ip[-1] * (1 + (rng.gauss(-0.9, 0.7) if r else rng.gauss(0.28, 0.6)) / 100))
            pay.append(pay[-1] * (1 + (rng.gauss(-0.3, 0.1) if r else rng.gauss(0.15, 0.1)) / 100))
            oil.append(max(1.0, oil[-1] * math.exp(rng.gauss(0.004, 0.07))))
            m2.append(m2[-1] * (1 + rng.gauss(0.55, 0.3) / 100))
            ppi.append(ppi[-1] * (1 + (inf + rng.gauss(0, 0.4)) / 100))
            gold.append(gold[-1] if y < 1971 else max(30.0, gold[-1] * math.exp(rng.gauss(0.005, 0.045))))
            target = max(0.1, infl_mean(y) * 12 + 1.0 - (2.5 if r else 0))
            ff.append(max(0.05, ff[-1] + 0.15 * (target - ff[-1]) + rng.gauss(0, 0.2)))
            gs10.append(max(0.5, gs10[-1] + 0.08 * (ff[-1] + 1.5 - gs10[-1]) + rng.gauss(0, 0.15)))
        rf.append(ff[-1] / 12)
        mkt.append(rng.gauss(-1.2, 6.0) if r else rng.gauss(0.65, 4.0))
    add("fred-history", "CPIAUCNS", "consumer price index", "fred:CPIAUCNS", "index", cpi)
    add("fred-history", "INDPRO", "industrial production", "fred:INDPRO", "index", ip)
    add("fred-history", "PAYEMS", "payroll employment", "fred:PAYEMS", "thousands", pay)
    add("fred-history", "UNRATE", "unemployment rate", "fred:UNRATE", "%", [5.0 + (2.0 if r else 0) + rng.gauss(0, 0.2) for r in in_rec])
    add("fred-history", "FEDFUNDS", "federal funds rate", "fred:FEDFUNDS", "% per year", ff)
    add("fred-history", "TB3MS", "three-month bill rate", "fred:TB3MS", "% per year", [max(0.01, x - 0.15) for x in ff])
    add("fred-history", "GS10", "ten-year Treasury yield", "fred:GS10", "% per year", gs10)
    add("fred-history", "AAA", "Aaa corporate yield", "fred:AAA", "% per year", [g + 0.8 for g in gs10])
    add("fred-history", "BAA", "Baa corporate yield", "fred:BAA", "% per year", [g + 1.8 + (1.4 if r else 0) + rng.gauss(0, 0.1) for g, r in zip(gs10, in_rec)])
    add("fred-history", "USREC", "recession indicator (real NBER dates)", "fred:USREC", "0 or 1", [1.0 if r else 0.0 for r in in_rec])
    add("fred-history", "WTISPLC", "crude oil price", "fred:WTISPLC", "USD per barrel", oil)
    add("fred-history", "M2SL", "M2 money stock", "fred:M2SL", "billions of USD", m2)
    add("fred-history", "PPIACO", "producer price index", "fred:PPIACO", "index", ppi)
    add("ff-factors", "mkt_rf", "market minus bill", "ff_factor", "% per month", [x - f for x, f in zip(mkt, rf)])
    add("ff-factors", "rf", "one-month bill", "ff_factor", "% per month", rf)
    add("ff-factors", "smb", "size factor", "ff_factor", "% per month", [rng.gauss(0.2, 3) for _ in months])
    add("ff-factors", "hml", "value factor", "ff_factor", "% per month", [rng.gauss(0.3, 3) for _ in months])
    for name in FF49_NAMES:
        beta, alpha_rec = rng.uniform(0.6, 1.4), rng.uniform(-1.0, 1.0)
        add("ff-industry-49", f"ff49_{name.lower()}", f"industry portfolio {name}", "ff49_return_vw", "% per month",
            [f + beta * (x - f) + (alpha_rec if r else 0) + rng.gauss(0, 3) for x, f, r in zip(mkt, rf, in_rec)])
    for key in ["tsmom_all", "tsmom_commodities", "tsmom_equities", "tsmom_fixed_income", "tsmom_currencies"]:
        add("aqr-tsmom", key, f"time-series momentum {key}", "aqr_tsmom_excess_return", "% per month",
            [None if y < 1985 else rng.gauss(1.0 if r else 0.4, 3.0) for (y, _), r in zip(months, in_rec)])
    vix = [None if y < 1990 else max(9.0, 15 + (12 if r else 0) + abs(rng.gauss(0, 5))) for (y, _), r in zip(months, in_rec)]
    add("cboe-vix", "vix_month_end", "VIX month end", "vix", "index points", vix)
    add("cboe-vix", "vix_month_avg", "VIX month average", "vix", "index points", [None if v is None else v * 0.95 for v in vix])
    add("wb-commodities", "gold", "gold price", "commodity_price", "USD per troy ounce", gold)
    for key in ["crude_oil_wti", "copper", "wheat_us_hrw", "maize", "aluminum", "silver", "soybeans", "sugar_world", "natural_gas_us", "coffee_arabica", "cotton_a_index", "nickel"]:
        p = [50.0]
        for _ in months[1:]:
            p.append(max(0.5, p[-1] * math.exp(rng.gauss(0.002, 0.06))))
        add("wb-commodities", key, f"{key} price", "commodity_price", "USD", p)
    return out


def seed_history(conn) -> None:
    """Write the synthetic history through the normal store functions, one ingestion run per dataset."""
    for dataset, data in synthetic_history().items():
        with db.ingestion_run(conn, dataset, {"fixture": "synthetic_history"}) as (run_id, stats):
            raw_id = store.save_raw(conn, dataset, run_id, "fixture://synthetic_history", b"generated by seed_fixture.synthetic_history", "text/plain")
            ids = store.upsert_series(conn, dataset, data["defs"])
            stats["observations_new"] = store.record_observations(conn, ids, data["obs"], raw_id, date.today())
            conn.commit()
        print(dataset, "synthetic", len(data["obs"]))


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
        seed_history(conn)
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
