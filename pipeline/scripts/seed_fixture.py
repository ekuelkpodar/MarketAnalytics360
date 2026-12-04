"""Seed an EMPTY database with the small real QCEW extract used by the tests.

For CI and local end-to-end tests only. It refuses to touch a database that already holds
observations, so it cannot overwrite real data.
"""

from datetime import date
from pathlib import Path

import httpx

from m360 import db, registry
from m360.sources import qcew

FIXTURE = Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "qcew_us_2025q1.csv"


def main() -> None:
    with db.connect() as conn:
        db.migrate(conn)
        if conn.execute("select count(*) from observations").fetchone()[0]:
            raise SystemExit("Refusing to seed: this database already holds observations.")
        registry.load_registry(conn)
        registry.load_naics(conn)
        registry.load_industry_mapping(conn)
        conn.commit()
        transport = httpx.MockTransport(lambda request: httpx.Response(200, content=FIXTURE.read_bytes()))
        with httpx.Client(transport=transport) as http:
            print(qcew.ingest(conn, http, (2025, 1), (2025, 1), today=date.today()))


if __name__ == "__main__":
    main()
