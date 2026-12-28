"""
database.py
Thread-safe psycopg2 connection pool for the FastAPI backend.
Call init_pool() once at startup (via FastAPI lifespan), then use
get_conn() as a context manager anywhere you need a DB connection.
"""

import os
from contextlib import contextmanager
from pathlib import Path

from psycopg2 import pool
from dotenv import load_dotenv

load_dotenv()

_pool: pool.ThreadedConnectionPool | None = None

MIGRATIONS_DIR = Path(__file__).parent / "migrations"
_MIGRATION_LOCK = 7_301_001  # any constant; stops API workers and scheduler racing


def init_pool(minconn: int = 2, maxconn: int = 10) -> None:
    global _pool
    _pool = pool.ThreadedConnectionPool(
        minconn,
        maxconn,
        host=os.getenv("POSTGRES_HOST", "127.0.0.1"),
        port=int(os.getenv("POSTGRES_PORT", "5432")),
        user=os.getenv("POSTGRES_USER"),
        password=os.getenv("POSTGRES_PASSWORD"),
        dbname=os.getenv("POSTGRES_DB"),
    )


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.closeall()
        _pool = None


@contextmanager
def get_conn():
    if _pool is None:
        raise RuntimeError("Connection pool not initialised — call init_pool() first.")
    conn = _pool.getconn()
    try:
        yield conn
    except Exception:
        conn.rollback()
        raise
    finally:
        _pool.putconn(conn)


def _applied_migrations(cur) -> set[str]:
    cur.execute("SELECT to_regclass('schema_migrations') IS NOT NULL")
    if not cur.fetchone()[0]:
        return set()
    cur.execute("SELECT name FROM schema_migrations")
    return {r[0] for r in cur.fetchall()}


def run_migrations() -> list[str]:
    """
    Apply each new migrations/*.sql file once, in name order. Returns those applied.

    Only changes the database when RUN_MIGRATIONS=1, which docker-compose.yml sets
    on the server. Anywhere else, such as a laptop tunnelled to the production
    database, it refuses to start rather than change data ahead of a deploy.
    """
    files = sorted(MIGRATIONS_DIR.glob("*.sql"))
    if not files:
        raise RuntimeError(f"No migrations found in {MIGRATIONS_DIR} — is it in the Docker image?")
    with get_conn() as conn:
        with conn.cursor() as cur:
            pending = [f for f in files if f.name not in _applied_migrations(cur)]
            if not pending:
                conn.rollback()
                return []
            if os.getenv("RUN_MIGRATIONS") != "1":
                raise RuntimeError(
                    f"The database is missing {', '.join(f.name for f in pending)}. Nothing was changed. "
                    "Deploy first, or set RUN_MIGRATIONS=1 if this is your own test database."
                )
            cur.execute("SELECT pg_advisory_xact_lock(%s)", (_MIGRATION_LOCK,))
            cur.execute(
                "CREATE TABLE IF NOT EXISTS schema_migrations "
                "(name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"
            )
            # Another process may have finished while we waited. Read the table itself:
            # to_regclass can still answer from a lookup cached before the wait.
            cur.execute("SELECT name FROM schema_migrations")
            done = {r[0] for r in cur.fetchall()}
            applied = []
            for f in pending:
                if f.name not in done:
                    cur.execute(f.read_text())
                    cur.execute("INSERT INTO schema_migrations (name) VALUES (%s)", (f.name,))
                    applied.append(f.name)
        conn.commit()
    return applied
