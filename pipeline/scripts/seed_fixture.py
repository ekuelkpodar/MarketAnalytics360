"""Seed an EMPTY database with the small real QCEW extract used by the tests, plus a SYNTHETIC
County Business Patterns extract and a SYNTHETIC BEA value added extract (invented numbers in
the publishers' layouts; no real extracts could be captured without API keys).

For CI and local end-to-end tests only. It refuses to touch a database that already holds
observations, so it cannot overwrite real data.
"""

from datetime import date
from pathlib import Path

import json
import os

import httpx

from m360 import db, registry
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
        conn.commit()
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
