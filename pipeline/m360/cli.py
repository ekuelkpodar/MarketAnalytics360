import argparse
import json
from datetime import date

from . import db, registry
from .http import client
from .sources import bea, bea_io, bis, bis_banking, bls_timeseries, cbp, commodities, fred, history, imf_weo, industry_intl, qcew, sdmx_flows, wits, worldbank


def _quarter(text: str) -> tuple[int, int]:
    try:
        year, q = text.upper().split("Q")
        if int(q) not in (1, 2, 3, 4):
            raise ValueError
        return int(year), int(q)
    except ValueError:
        raise argparse.ArgumentTypeError("use the form 2024Q1") from None


def run_flows(conn, http, only=None) -> dict:
    """Every monthly and quarterly flow. One publisher being down must not stop the others."""
    result = {}
    for flow in only or sorted(sdmx_flows.FLOWS):
        try:
            result[flow] = sdmx_flows.ingest(conn, http, flow)
        except Exception as exc:
            conn.rollback()
            result[flow] = {"error": f"{type(exc).__name__}: {exc}"[:300]}
    if all("error" in r for r in result.values()):
        raise RuntimeError(f"Every flow failed: {result}")
    return result


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="m360", description="MarketAnalytics360 data pipeline")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("setup", help="apply migrations, then load the source registry, NAICS, the NAICS concordance, the BEA crosswalk and the industry mapping")
    sub.add_parser("status", help="show dataset freshness and row counts")

    ingest = sub.add_parser("ingest", help="ingest a dataset")
    which = ingest.add_subparsers(dest="dataset", required=True)
    q = which.add_parser("qcew", help="BLS QCEW employment and wages by NAICS (no key)")
    q.add_argument("--start", type=_quarter, help="first quarter, e.g. 2022Q1 (default: two years back)")
    q.add_argument("--end", type=_quarter, help="last quarter (default: latest published)")
    b = which.add_parser("bls", help="BLS headline macro series (no key)")
    b.add_argument("--start-year", type=int)
    f = which.add_parser("fred", help="FRED macro series with vintages (needs FRED_API_KEY)")
    f.add_argument("--series", nargs="+")
    c = which.add_parser("cbp", help="Census County Business Patterns by NAICS (needs CENSUS_API_KEY)")
    c.add_argument("--start-year", type=int, help="first year (default: five years back)")
    c.add_argument("--end-year", type=int, help="last year (default: latest published)")
    which.add_parser("bea", help="BEA value added by industry (needs BEA_API_KEY)")
    which.add_parser("io", help="BEA input-output use table, 2017 benchmark (no key)")
    which.add_parser("countries", help="World Bank country and country-group list (no key)")
    w = which.add_parser("wdi", help="World Bank World Development Indicators by country (no key)")
    w.add_argument("--start-year", type=int, default=2000)
    w.add_argument("--only", nargs="+", help="indicator ids from data/registry/global_indicators.json")
    which.add_parser("weo", help="IMF World Economic Outlook estimates and projections (no key)")
    which.add_parser("policy-rates", help="BIS central bank policy rates, monthly (no key)")
    which.add_parser("fx", help="BIS exchange rates against the US dollar, monthly (no key)")
    cm = which.add_parser("commodities", help="World Bank commodity prices, monthly (no key)")
    cm.add_argument("--start-year", type=int, default=2000, help="first year (the file goes back to 1960)")
    which.add_parser("history", help="long U.S. history for regime and portfolio research: FRED CSV, French library, AQR, Cboe VIX, commodity prices from 1960 (no key)")
    cur = which.add_parser("current", help="monthly and quarterly country data from BIS and the OECD (no key)")
    cur.add_argument("--only", nargs="+", choices=sorted(sdmx_flows.FLOWS))
    which.add_parser("industry-intl", help="employment by industry (ILOSTAT) and value added by industry (Eurostat), by country (no key)")
    which.add_parser("bank-links", help="cross-border bank lending between pairs of countries from the BIS (no key)")
    tr = which.add_parser("trade", help="goods trade by partner and product group from World Bank WITS (no key)")
    tr.add_argument("--years", nargs="+", type=int, help="years to try, newest wins per reporter (default: three and four years back)")
    tr.add_argument("--reporters", nargs="+", help="ISO3 codes (default: every reporter)")
    which.add_parser("global", help="countries, then every keyless global dataset")

    args = parser.parse_args(argv)
    with db.connect() as conn:
        if args.command == "setup":
            result = {"migrations": db.migrate(conn)}
            result["registry"] = registry.load_registry(conn)
            with db.ingestion_run(conn, "naics-2022", {"file": "data/taxonomy/naics_2022.csv"}) as (_, stats):
                result["naics_codes"] = stats["raw_records"] = registry.load_naics(conn)
            with db.ingestion_run(conn, "naics-2017", {"file": "data/taxonomy/naics_2017.csv"}) as (_, stats):
                result["naics_2017_codes"] = stats["raw_records"] = registry.load_naics(conn, 2017)
            with db.ingestion_run(conn, "naics-2017-2022-concordance", {"file": "data/taxonomy/naics_2017_to_2022.csv"}) as (_, stats):
                result["naics_concordance"] = registry.load_concordance(conn)
                stats["raw_records"] = result["naics_concordance"]["links"]
            with db.ingestion_run(conn, "bea-naics-crosswalk", {"file": "data/taxonomy/bea_naics_2017.csv"}) as (_, stats):
                result["bea_crosswalk"] = registry.load_bea_crosswalk(conn)
                stats["raw_records"] = result["bea_crosswalk"]["links"]
            with db.ingestion_run(conn, "isic-rev4", {"file": "data/taxonomy/isic_rev4.csv"}) as (_, stats):
                result["isic"] = registry.load_isic(conn)
                stats["raw_records"] = result["isic"]["isic_codes"]
            result["industry_mapping"] = registry.load_industry_mapping(conn)
            conn.commit()
        elif args.command == "status":
            rows = conn.execute(
                """select f.dataset_id, f.last_success, f.is_stale,
                          (select count(*) from series s where s.dataset_id = f.dataset_id),
                          (select count(*) from observations o join series s on s.id = o.series_id where s.dataset_id = f.dataset_id)
                   from dataset_freshness f order by 1"""
            ).fetchall()
            result = [
                {"dataset": r[0], "last_success": r[1].isoformat() if r[1] else None, "stale": r[2], "series": r[3], "observations": r[4]}
                for r in rows
            ]
        else:
            with client() as http:
                if args.dataset == "qcew":
                    start = args.start or (date.today().year - 2, 1)
                    result = qcew.ingest(conn, http, start, args.end)
                elif args.dataset == "bls":
                    result = bls_timeseries.ingest(conn, http, args.start_year)
                elif args.dataset == "cbp":
                    result = cbp.ingest(conn, http, args.start_year, args.end_year)
                elif args.dataset == "bea":
                    result = bea.ingest(conn, http)
                elif args.dataset == "io":
                    result = bea_io.ingest(conn, http)
                elif args.dataset == "countries":
                    result = worldbank.ingest_countries(conn, http)
                elif args.dataset == "wdi":
                    result = worldbank.ingest(conn, http, args.start_year, args.only)
                elif args.dataset == "weo":
                    result = imf_weo.ingest(conn, http)
                elif args.dataset == "policy-rates":
                    result = bis.ingest(conn, http, "bis-policy-rates")
                elif args.dataset == "fx":
                    result = bis.ingest(conn, http, "bis-fx")
                elif args.dataset == "commodities":
                    result = commodities.ingest(conn, http, args.start_year)
                elif args.dataset == "history":
                    result = history.ingest(conn, http)
                    try:
                        result["wb-commodities"] = commodities.ingest(conn, http, 1960)
                    except Exception as exc:
                        conn.rollback()
                        result["wb-commodities"] = {"error": f"{type(exc).__name__}: {exc}"[:300]}
                elif args.dataset == "current":
                    result = run_flows(conn, http, args.only)
                elif args.dataset == "industry-intl":
                    result = {"ilo": industry_intl.ingest_ilo(conn, http), "eurostat": industry_intl.ingest_eurostat(conn, http)}
                elif args.dataset == "bank-links":
                    result = bis_banking.ingest(conn, http)
                elif args.dataset == "trade":
                    result = wits.ingest(conn, http, args.years, [r.upper() for r in args.reporters] if args.reporters else None)
                elif args.dataset == "global":
                    result = {
                        "countries": worldbank.ingest_countries(conn, http),
                        "wdi": worldbank.ingest(conn, http),
                        "weo": imf_weo.ingest(conn, http),
                        "policy_rates": bis.ingest(conn, http, "bis-policy-rates"),
                        "fx": bis.ingest(conn, http, "bis-fx"),
                        "commodities": commodities.ingest(conn, http),
                        "current": run_flows(conn, http),
                    }
                else:
                    result = fred.ingest(conn, http, args.series)
    print(json.dumps(result, indent=2, default=str))


if __name__ == "__main__":
    main()
