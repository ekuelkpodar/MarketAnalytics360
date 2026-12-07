import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS_DIR = REPO_ROOT / "db" / "migrations"
REGISTRY_FILE = REPO_ROOT / "data" / "registry" / "sources.json"
NAICS_FILE = REPO_ROOT / "data" / "taxonomy" / "naics_2022.csv"
NAICS_2017_FILE = REPO_ROOT / "data" / "taxonomy" / "naics_2017.csv"
NAICS_CONCORDANCE_FILE = REPO_ROOT / "data" / "taxonomy" / "naics_2017_to_2022.csv"
BEA_INDUSTRIES_FILE = REPO_ROOT / "data" / "taxonomy" / "bea_industries.csv"
BEA_NAICS_FILE = REPO_ROOT / "data" / "taxonomy" / "bea_naics_2017.csv"
INDUSTRY_NAICS_FILE = REPO_ROOT / "data" / "taxonomy" / "industry_naics.json"
INDUSTRIES_FILE = REPO_ROOT / "data" / "industries.json"

USER_AGENT = "m360-pipeline/0.1"


def database_url() -> str:
    url = os.environ.get("DATABASE_URL")
    if not url:
        raise SystemExit("DATABASE_URL is not set.")
    return url
