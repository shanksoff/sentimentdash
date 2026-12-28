"""
daily_data.py
Shared reads and writes for daily price and mood data, plus signal results.
Used by both the API (main.py) and the scheduler so they cannot disagree.
"""

from datetime import date, timedelta

import psycopg2.extras

ARTICLE_RETENTION_DAYS = 30


def fetch_price_rows(conn, symbol: str) -> list:
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(
            "SELECT date, open, high, low, close, volume "
            "FROM price_history WHERE ticker = %s ORDER BY date ASC",
            (symbol,),
        )
        return cur.fetchall()


def fetch_daily_sentiment(conn, symbol: str) -> list[dict]:
    """Permanent daily mood history, shaped like article rows for analytics.py."""
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(
            "SELECT date AS published_at, avg_score AS score, article_count "
            "FROM daily_sentiment WHERE ticker = %s ORDER BY date ASC",
            (symbol,),
        )
        return [dict(r) for r in cur.fetchall()]


def fetch_recent_headlines(conn, symbol: str, limit: int = 7) -> list[dict]:
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(
            """
            SELECT sr.score, ra.headline, ra.published_at
            FROM sentiment_results sr
            JOIN rss_articles ra ON ra.id = sr.article_id
            WHERE sr.ticker = %s
            ORDER BY ra.published_at DESC NULLS LAST
            LIMIT %s
            """,
            (symbol, limit),
        )
        return [dict(r) for r in cur.fetchall()]


def fetch_top_headlines(conn, symbol: str, day: date | None = None, limit: int = 6) -> list[dict]:
    """
    The headlines that moved the mood most: on one day, or over the latest
    three days with news. The same story from two feeds is listed once.
    """
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(
            """
            WITH scored AS (
                -- Google News adds " - Publisher" to every title
                SELECT CASE WHEN right(ra.headline, length(ra.source) + 3) = ' - ' || ra.source
                            THEN left(ra.headline, -(length(ra.source) + 3))
                            ELSE ra.headline END AS headline,
                       ra.url, ra.source, ra.published_at, sr.score, sr.summary,
                       (ra.published_at AT TIME ZONE 'UTC')::date AS day
                FROM sentiment_results sr
                JOIN rss_articles ra ON ra.id = sr.article_id
                WHERE sr.ticker = %(symbol)s AND ra.published_at IS NOT NULL
            ),
            chosen AS (
                SELECT * FROM scored
                WHERE day = %(day)s
                   OR (%(day)s::date IS NULL
                       AND day IN (SELECT DISTINCT day FROM scored ORDER BY day DESC LIMIT 3))
            ),
            stories AS (
                SELECT DISTINCT ON (lower(headline)) * FROM chosen ORDER BY lower(headline), published_at
            )
            SELECT headline, url, source, published_at, score, summary FROM stories
            ORDER BY abs(score - 5.5) DESC, published_at DESC
            LIMIT %(limit)s
            """,
            {"symbol": symbol, "day": day, "limit": limit},
        )
        return [dict(r) for r in cur.fetchall()]


def fetch_market(conn, symbols: list[str], model_version: str, sessions: int = 22, mood_days: int = 28) -> list[dict]:
    """
    Everything the Today page needs, per stock: recent closes, recent daily mood
    and the last logged signal. Raw days are sent so the page works out weekly
    figures with the same code as the stock page, and the two always agree.
    """
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(
            """
            SELECT t.symbol, t.company_name,
                   p.closes, p.as_of,
                   COALESCE(m.daily, '[]') AS daily,
                   s.signal, s.prob_up::float
            FROM tickers t
            LEFT JOIN LATERAL (
                SELECT array_agg(r.close::float ORDER BY r.date) AS closes, MAX(r.date) AS as_of
                FROM (SELECT date, close FROM price_history WHERE ticker = t.symbol
                      ORDER BY date DESC LIMIT %(sessions)s) r
            ) p ON TRUE
            LEFT JOIN LATERAL (
                SELECT json_agg(json_build_object('date', d.date, 'score', d.avg_score, 'count', d.article_count)
                                ORDER BY d.date) AS daily
                FROM daily_sentiment d
                WHERE d.ticker = t.symbol
                  AND d.date > (SELECT MAX(date) FROM daily_sentiment WHERE ticker = t.symbol) - %(mood_days)s
            ) m ON TRUE
            LEFT JOIN LATERAL (
                SELECT l.signal, l.prob_up FROM prediction_log l
                WHERE l.ticker = t.symbol AND l.model_version = %(version)s
                ORDER BY l.as_of_date DESC NULLS LAST LIMIT 1
            ) s ON TRUE
            WHERE t.symbol = ANY(%(symbols)s)
            ORDER BY t.symbol
            """,
            {"symbols": symbols, "version": model_version, "sessions": sessions, "mood_days": mood_days},
        )
        return [dict(r) for r in cur.fetchall()]


def rollup_daily_sentiment(conn, symbol: str | None = None) -> int:
    """
    Save each day's average mood permanently. Must run before pruning.

    A day is only overwritten when at least as many articles back the new
    average, so a half-pruned day can never replace a complete one.
    """
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO daily_sentiment AS d (ticker, date, avg_score, article_count)
            SELECT sr.ticker, (ra.published_at AT TIME ZONE 'UTC')::date, AVG(sr.score), COUNT(*)
            FROM sentiment_results sr
            JOIN rss_articles ra ON ra.id = sr.article_id
            WHERE ra.published_at IS NOT NULL
              AND (%(symbol)s::text IS NULL OR sr.ticker = %(symbol)s)
            GROUP BY 1, 2
            ON CONFLICT (ticker, date) DO UPDATE
            SET avg_score     = EXCLUDED.avg_score,
                article_count = EXCLUDED.article_count,
                updated_at    = NOW()
            WHERE EXCLUDED.article_count >= d.article_count
            """,
            {"symbol": symbol},
        )
        n = cur.rowcount
    conn.commit()
    return n


def prune_articles(conn) -> tuple[int, int]:
    """Delete articles past retention, with their scores. Daily averages stay."""
    with conn.cursor() as cur:
        cur.execute(
            """
            DELETE FROM sentiment_results WHERE article_id IN (
                SELECT id FROM rss_articles WHERE published_at < NOW() - make_interval(days => %s)
            )
            """,
            (ARTICLE_RETENTION_DAYS,),
        )
        scores = cur.rowcount
        cur.execute(
            "DELETE FROM rss_articles WHERE published_at < NOW() - make_interval(days => %s)",
            (ARTICLE_RETENTION_DAYS,),
        )
        articles = cur.rowcount
    conn.commit()
    return scores, articles


# ── Signals and their results ────────────────────────────────────────────────


def _add_trading_days(start: date, n: int) -> date:
    """Return the date that is `n` trading days (Mon-Fri) after `start`."""
    d = start
    while n > 0:
        d += timedelta(days=1)
        if d.weekday() < 5:
            n -= 1
    return d


def log_prediction(conn, symbol: str, result: dict) -> bool:
    """Record a signal once per trading session. Returns True if a row was added."""
    if result.get("error") or not result.get("signal") or not result.get("as_of"):
        return False
    as_of = date.fromisoformat(result["as_of"])
    horizon = result["horizon_days"]
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO prediction_log
                (ticker, signal_date, signal, prob_up, horizon_days, outcome_date, as_of_date, model_version)
            SELECT %(t)s, CURRENT_DATE, %(signal)s, %(prob)s, %(h)s, %(due)s, %(as_of)s, %(v)s
            WHERE NOT EXISTS (
                SELECT 1 FROM prediction_log
                WHERE ticker = %(t)s AND as_of_date = %(as_of)s AND model_version = %(v)s
            )
            ON CONFLICT (ticker, signal_date) DO NOTHING
            """,
            {"t": symbol, "signal": result["signal"], "prob": result["prob_up"], "h": horizon,
             "due": _add_trading_days(as_of, horizon), "as_of": as_of, "v": result["model_version"]},
        )
        added = cur.rowcount == 1
    conn.commit()
    return added


def resolve_outcomes(conn) -> int:
    """
    Judge every pending signal whose horizon has fully passed: the close on
    as_of_date against the close exactly `horizon_days` stored sessions later.
    A signal with missing prices stays pending rather than being guessed.
    """
    with conn.cursor() as cur:
        cur.execute(
            """
            WITH due AS (
                SELECT l.id, s.close AS start_close, e.close AS end_close, e.date AS end_date
                FROM prediction_log l
                JOIN price_history s ON s.ticker = l.ticker AND s.date = l.as_of_date
                CROSS JOIN LATERAL (
                    SELECT p.date, p.close FROM price_history p
                    WHERE p.ticker = l.ticker AND p.date > l.as_of_date
                    ORDER BY p.date
                    OFFSET l.horizon_days - 1 LIMIT 1
                ) e
                WHERE l.outcome IS NULL
            )
            UPDATE prediction_log l
            SET outcome      = (due.end_close > due.start_close)::int,
                correct      = CASE l.signal
                                   WHEN 'Watch' THEN due.end_close > due.start_close
                                   WHEN 'Avoid' THEN due.end_close <= due.start_close
                               END,
                start_close  = due.start_close,
                end_close    = due.end_close,
                outcome_date = due.end_date
            FROM due WHERE due.id = l.id
            """
        )
        n = cur.rowcount
    conn.commit()
    return n


def signal_accuracy(conn, symbol: str, model_version: str) -> dict:
    """
    Track record for one model version, next to the naive baseline of always
    guessing whichever direction was more common over the same signals.
    Repeat signals from one session (weekends) count once.
    """
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(
            """
            SELECT * FROM (
                SELECT DISTINCT ON (as_of_date)
                       signal, correct, outcome, signal_date, as_of_date, prob_up
                FROM prediction_log
                WHERE ticker = %s AND model_version = %s
                ORDER BY as_of_date, signal_date
            ) one_per_session
            WHERE correct IS NOT NULL
            ORDER BY as_of_date DESC
            """,
            (symbol, model_version),
        )
        rows = cur.fetchall()

    def share(subset):
        return round(sum(1 for r in subset if r["correct"]) / len(subset), 4) if subset else None

    ups = sum(r["outcome"] for r in rows)
    return {
        "model_version": model_version,
        "total": len(rows),
        "correct": sum(1 for r in rows if r["correct"]),
        "accuracy": share(rows),
        "baseline_accuracy": round(max(ups, len(rows) - ups) / len(rows), 4) if rows else None,
        "watch_accuracy": share([r for r in rows if r["signal"] == "Watch"]),
        "avoid_accuracy": share([r for r in rows if r["signal"] == "Avoid"]),
        "recent": [
            {"date": str(r["signal_date"]), "signal": r["signal"],
             "correct": r["correct"], "prob_up": float(r["prob_up"])}
            for r in rows[:10]
        ],
    }


def track_record(conn) -> dict:
    """
    Every judged call across all stocks, per model version: overall, by month and
    by stock. Repeat calls from one session count once. `recorded` is what the
    first version originally stored for the same calls, before they were re-checked.
    """
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(
            """
            SELECT * FROM (
                SELECT DISTINCT ON (ticker, model_version, as_of_date)
                       ticker, model_version, as_of_date, outcome, correct, legacy_correct
                FROM prediction_log
                WHERE as_of_date IS NOT NULL
                ORDER BY ticker, model_version, as_of_date, signal_date
            ) one_per_session
            WHERE correct IS NOT NULL
            ORDER BY as_of_date
            """
        )
        rows = cur.fetchall()

    def tally(subset):
        total = len(subset)
        ups = sum(r["outcome"] for r in subset)
        right = sum(r["correct"] for r in subset)
        return {"total": total, "correct": right, "accuracy": round(right / total, 4),
                "baseline_accuracy": round(max(ups, total - ups) / total, 4)}

    def group(subset, name, key):
        groups: dict = {}
        for r in subset:
            groups.setdefault(key(r), []).append(r)
        return [{name: k, **tally(v)} for k, v in sorted(groups.items())]

    result = {}
    for version in sorted({r["model_version"] for r in rows}):
        calls = [r for r in rows if r["model_version"] == version]
        old = [r for r in calls if r["legacy_correct"] is not None]
        result[version] = {
            **tally(calls),
            "from": str(calls[0]["as_of_date"]),
            "to": str(calls[-1]["as_of_date"]),
            "months": group(calls, "month", lambda r: r["as_of_date"].strftime("%Y-%m")),
            "stocks": group(calls, "symbol", lambda r: r["ticker"]),
            "recorded": {
                "total": len(old),
                "correct": sum(r["legacy_correct"] for r in old),
                "accuracy": round(sum(r["legacy_correct"] for r in old) / len(old), 4),
                "changed": sum(r["legacy_correct"] != r["correct"] for r in old),
            } if old else None,
        }
    return result


def fetch_mood_and_returns(conn, min_headlines: int = 3) -> list[dict]:
    """One row per stock and trading day: mood, that day's return and the next day's."""
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(
            """
            WITH p AS (
                SELECT ticker, date,
                       (close / LAG(close) OVER w - 1)::float  AS same_day,
                       (LEAD(close) OVER w / close - 1)::float AS next_day
                FROM price_history WINDOW w AS (PARTITION BY ticker ORDER BY date)
            )
            SELECT p.ticker, p.date, d.avg_score::float AS mood, p.same_day, p.next_day
            FROM p JOIN daily_sentiment d USING (ticker, date)
            WHERE d.article_count >= %s
            ORDER BY p.date, p.ticker
            """,
            (min_headlines,),
        )
        return [dict(r) for r in cur.fetchall()]
