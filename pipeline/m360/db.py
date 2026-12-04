import json
from contextlib import contextmanager

import psycopg

from . import config


def connect(url: str | None = None) -> psycopg.Connection:
    return psycopg.connect(url or config.database_url())


def migrate(conn: psycopg.Connection) -> list[str]:
    """Apply any migration files not yet recorded. Each file runs in its own transaction."""
    with conn.transaction():
        conn.execute(
            "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())"
        )
    done = {r[0] for r in conn.execute("select name from schema_migrations")}
    applied = []
    for path in sorted(config.MIGRATIONS_DIR.glob("*.sql")):
        if path.name in done:
            continue
        with conn.transaction():
            conn.execute(path.read_text())
            conn.execute("insert into schema_migrations (name) values (%s)", (path.name,))
        applied.append(path.name)
    return applied


def audit(conn: psycopg.Connection, action: str, entity: str, detail: dict | None = None, actor: str = "pipeline") -> None:
    conn.execute(
        "insert into audit_log (actor, action, entity, detail) values (%s, %s, %s, %s)",
        (actor, action, entity, json.dumps(detail or {})),
    )


@contextmanager
def ingestion_run(conn: psycopg.Connection, dataset_id: str, params: dict):
    """Record a run. A failure is committed with its error so it is visible, then re-raised."""
    if conn.execute("select 1 from datasets where id = %s", (dataset_id,)).fetchone() is None:
        raise SystemExit(f"Dataset {dataset_id!r} is not in the source registry. Run `m360 setup` first.")
    run_id = conn.execute(
        "insert into ingestion_runs (dataset_id, params) values (%s, %s) returning id",
        (dataset_id, json.dumps(params)),
    ).fetchone()[0]
    conn.commit()
    stats = {"raw_records": 0, "observations_seen": 0, "observations_new": 0}
    try:
        yield run_id, stats
    except BaseException as exc:
        conn.rollback()
        conn.execute(
            "update ingestion_runs set status = 'failed', finished_at = now(), error = %s where id = %s",
            (f"{type(exc).__name__}: {exc}"[:2000], run_id),
        )
        conn.commit()
        raise
    conn.execute(
        """update ingestion_runs set status = 'succeeded', finished_at = now(),
           raw_records = %s, observations_seen = %s, observations_new = %s where id = %s""",
        (stats["raw_records"], stats["observations_seen"], stats["observations_new"], run_id),
    )
    audit(conn, "ingest", dataset_id, {"run_id": run_id, **stats})
    conn.commit()
