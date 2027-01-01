"""Shared fixtures: a real, throwaway PostgreSQL loaded with init_db.sql."""

import os
import sys
from datetime import date, timedelta
from pathlib import Path

import psycopg2
import pytest

ROOT = Path(__file__).parent.parent
sys.path.insert(0, str(ROOT))

import database  # noqa: E402


@pytest.fixture(scope="session")
def pg_url(tmp_path_factory):
    """TEST_DATABASE_URL in CI; an embedded server (pip install pgserver) elsewhere."""
    url = os.getenv("TEST_DATABASE_URL")
    if url:
        yield url
        return
    pgserver = pytest.importorskip("pgserver")
    server = pgserver.get_server(tmp_path_factory.mktemp("pg"), cleanup_mode="stop")
    yield server.get_uri()
    server.cleanup()


@pytest.fixture
def raw_db(pg_url, monkeypatch):
    """The schema as it was before this change, with the app's pool pointed at it."""
    admin = psycopg2.connect(pg_url)
    admin.autocommit = True
    with admin.cursor() as cur:
        # Refuse to wipe anything that is not an obvious test database
        cur.execute("SELECT COUNT(*) FROM pg_tables WHERE schemaname = 'public' AND tablename = 'tickers'")
        if cur.fetchone()[0]:
            cur.execute("SELECT COUNT(*) FROM tickers")
            assert cur.fetchone()[0] < 10, "this looks like a real database"
        cur.execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public; SET TIME ZONE 'UTC'")
        cur.execute((ROOT / "init_db.sql").read_text())
    admin.close()
    monkeypatch.setenv("RUN_MIGRATIONS", "1")
    monkeypatch.setattr(database, "_pool", psycopg2.pool.ThreadedConnectionPool(1, 5, pg_url))
    yield
    database.close_pool()


@pytest.fixture
def db(raw_db):
    """Migrated, but without the recovered mood history, so each test adds its own."""
    database.run_migrations()
    run_sql("DELETE FROM daily_sentiment")


def sessions(n: int, end: date = date(2026, 12, 24)) -> list[date]:
    """The last `n` weekdays up to and including `end`."""
    days, d = [], end
    while len(days) < n:
        if d.weekday() < 5:
            days.append(d)
        d -= timedelta(days=1)
    return days[::-1]


def run_sql(sql: str, params=None):
    with database.get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            rows = cur.fetchall() if cur.description else None
        conn.commit()
    return rows


def add_prices(ticker: str, closes: list[float], end: date = date(2026, 12, 24)) -> list[date]:
    days = sessions(len(closes), end)
    for d, c in zip(days, closes):
        run_sql("INSERT INTO price_history (ticker, date, close) VALUES (%s, %s, %s)", (ticker, d, c))
    return days


def add_article(ticker: str, published, score: int, url: str, headline: str = "h") -> None:
    run_sql("INSERT INTO tickers (symbol) VALUES (%s) ON CONFLICT DO NOTHING", (ticker,))
    art = run_sql("INSERT INTO rss_articles (ticker, headline, url, published_at, scored) "
                  "VALUES (%s, %s, %s, %s, TRUE) RETURNING id", (ticker, headline, url, published))[0][0]
    run_sql("INSERT INTO sentiment_results (article_id, ticker, score) VALUES (%s, %s, %s)", (art, ticker, score))
