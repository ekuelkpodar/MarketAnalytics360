import os

import psycopg
import pytest

from m360 import db, registry

TEST_URL = os.environ.get("TEST_DATABASE_URL", "postgresql://m360:m360@localhost:5432/m360_test")


@pytest.fixture()
def conn():
    """A freshly migrated database with the registry, NAICS and mapping loaded."""
    with psycopg.connect(TEST_URL) as c:
        c.execute("drop schema public cascade; create schema public;")
        c.commit()
        db.migrate(c)
        registry.load_registry(c)
        registry.load_naics(c)
        registry.load_industry_mapping(c)
        c.commit()
        yield c
