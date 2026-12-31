"""
scheduler.py
Runs once at startup then daily at 02:00 UTC:
  - Refresh prices, fundamentals and news for all tracked tickers
  - Score any unscored articles with Gemini
  - Save each day's average mood permanently
  - Log today's signals and judge the ones that are due
    (Yahoo can publish a close hours late: stocks without it are retried
    every 30 minutes until 13:00 UTC, before the US market opens)
  - Prune articles older than 30 days
"""

import time
import logging
from datetime import datetime, time as clock, timezone

import schedule

from analytics import binary_prediction
from daily_data import (
    fetch_daily_sentiment,
    fetch_price_rows,
    log_prediction,
    prune_articles,
    resolve_outcomes,
    rollup_daily_sentiment,
)
from database import close_pool, get_conn, init_pool, run_migrations
from fetch_market_data import last_finished_session, upsert_price_history, upsert_ticker
from fetch_news import fetch_for_ticker
from gemini_errors import is_account_problem
from sentiment_engine import make_client, score_unscored

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger(__name__)

# Top 25 S&P 500 companies by index weight + SPY benchmark
TRACKED_SYMBOLS = [
    "NVDA", "AAPL", "MSFT", "AMZN", "GOOGL", "GOOG", "AVGO", "META",
    "TSLA", "WMT", "BRK-B", "LLY", "JPM", "MU", "AMD", "XOM",
    "V", "INTC", "ORCL", "JNJ", "COST", "MA", "CAT", "BAC", "NFLX",
    "SPY",
]

PRICE_RETRY_MINUTES = 30
PRICE_RETRY_UNTIL = clock(13, 0)   # UTC; the US market opens at 13:30 or 14:30


def _step(name: str, symbol: str, fn):
    """Run one step for one ticker so a failure never stops the others."""
    try:
        with get_conn() as conn:
            return fn(conn)
    except Exception as exc:
        log.error("%s failed for %s: %s", name, symbol, exc)
        return None


def _score_all(client) -> None:
    for symbol in TRACKED_SYMBOLS:
        try:
            with get_conn() as conn:
                scored = score_unscored(conn, client, batch_size=100, ticker=symbol)
            log.info("scored %d articles for %s", scored, symbol)
        except Exception as exc:
            if is_account_problem(exc):
                log.error("Gemini account problem, scoring stopped for this run "
                          "(check credit, API key and model name): %s", exc)
                return
            log.error("scoring failed for %s: %s", symbol, exc)


def _predict(conn, symbol: str) -> None:
    result = binary_prediction(fetch_price_rows(conn, symbol), fetch_daily_sentiment(conn, symbol))
    if result.get("error"):
        log.warning("no signal for %s: %s", symbol, result["error"])
    elif log_prediction(conn, symbol, result):
        log.info("logged signal for %s: %s (p_up=%.2f, as of %s)",
                 symbol, result["signal"], result["prob_up"], result["as_of"])


def _has_latest_close(conn, symbol: str) -> bool:
    with conn.cursor() as cur:
        cur.execute("SELECT MAX(date) FROM price_history WHERE ticker = %s", (symbol,))
        latest = cur.fetchone()[0]
    return latest is not None and latest >= last_finished_session()


def _utc_time() -> clock:
    return datetime.now(timezone.utc).time()


def _log_signals(symbols: list[str]) -> list[str]:
    """
    Log a signal for each stock that has the latest close, then judge the ones
    that are due. Returns the stocks still waiting for a price. Past the cut-off
    nothing waits: signals use the last close we have, and say so in as_of_date.
    """
    waiting = []
    if _utc_time() < PRICE_RETRY_UNTIL:
        waiting = [s for s in symbols if not _step("price check", s, lambda conn: _has_latest_close(conn, s))]
    for symbol in symbols:
        if symbol not in waiting:
            _step("signal", symbol, lambda conn: _predict(conn, symbol))
    with get_conn() as conn:
        log.info("resolved %d signal result(s)", resolve_outcomes(conn))
    return waiting


def _retry_late_prices(symbols: list[str]) -> None:
    for symbol in symbols:
        _step("price refresh", symbol, lambda conn: upsert_price_history(conn, symbol))
    _wait_for_prices(_log_signals(symbols))


def _wait_for_prices(symbols: list[str]) -> None:
    """Replace any earlier retry with one for these stocks, or none if the list is empty."""
    schedule.clear("late-prices")
    if not symbols:
        return
    log.warning("no %s close yet for %d stock(s), trying again in %d minutes: %s",
                last_finished_session(), len(symbols), PRICE_RETRY_MINUTES, ", ".join(symbols))
    schedule.every(PRICE_RETRY_MINUTES).minutes.do(_retry_late_prices, symbols).tag("late-prices")


def daily_run():
    log.info("=== daily run started ===")

    # 1. Market data first: everything below depends on fresh prices
    for symbol in TRACKED_SYMBOLS:
        _step("price refresh", symbol, lambda conn: upsert_price_history(conn, symbol))
        _step("fundamentals refresh", symbol, lambda conn: upsert_ticker(conn, symbol))
        _step("news fetch", symbol, lambda conn: fetch_for_ticker(conn, symbol))

    # 2. Score new headlines, then save each day's average before anything is pruned
    try:
        _score_all(make_client())
    except Exception as exc:
        log.error("scoring unavailable: %s", exc)
    with get_conn() as conn:
        log.info("saved %d daily mood scores", rollup_daily_sentiment(conn))

    # 3. Log today's signals, then judge the ones that are due
    _wait_for_prices(_log_signals(TRACKED_SYMBOLS))

    # 4. Prune old articles (daily averages are kept)
    with get_conn() as conn:
        log.info("pruned %d scores and %d articles older than 30 days", *prune_articles(conn))

    log.info("=== daily run complete ===")


if __name__ == "__main__":
    init_pool(minconn=1, maxconn=5)
    try:
        log.info("migrations applied: %s", run_migrations() or "none")
        with get_conn() as conn:
            log.info("resolved %d signal result(s)", resolve_outcomes(conn))
        daily_run()
        schedule.every().day.at("02:00").do(daily_run)
        log.info("scheduler armed — next run at 02:00 UTC daily")
        while True:
            schedule.run_pending()
            time.sleep(60)
    finally:
        close_pool()
