from datetime import date, datetime, timedelta, timezone

import pytest

import database
import daily_data as dd
from conftest import add_article, add_prices, run_sql, sessions

NOW = datetime.now(timezone.utc)


def conn_call(fn, *args):
    with database.get_conn() as conn:
        return fn(conn, *args)


def add_signal(ticker, signal, as_of, signal_date=None, version="v2"):
    signal_date = signal_date or as_of + timedelta(days=1)
    run_sql("INSERT INTO prediction_log (ticker, signal_date, signal, prob_up, as_of_date, model_version) "
            "VALUES (%s, %s, %s, 0.5, %s, %s)", (ticker, signal_date, signal, as_of, version))


# ── Permanent mood history ────────────────────────────────────


def test_daily_mood_survives_article_pruning(db):
    add_article("SPY", NOW - timedelta(days=40), 8, "u1")
    add_article("SPY", NOW - timedelta(days=40), 4, "u2")
    add_article("SPY", NOW - timedelta(days=1), 6, "u3")
    conn_call(dd.rollup_daily_sentiment)
    assert conn_call(dd.prune_articles) == (2, 2)
    history = conn_call(dd.fetch_daily_sentiment, "SPY")
    assert [float(r["score"]) for r in history] == [6.0, 6.0]


def test_recovered_moods_are_added_once_and_never_replace_live_ones(raw_db):
    """Two stretches from backups; a day the live pipeline already scored must win."""
    database.run_migrations()
    got = run_sql("SELECT COUNT(*), COUNT(DISTINCT date), COUNT(DISTINCT ticker), MIN(date)::text, MAX(date)::text, "
                  "COUNT(*) FILTER (WHERE date BETWEEN '2026-08-06' AND '2026-09-09') FROM daily_sentiment")
    assert got == [(1470, 57, 26, "2026-07-09", "2026-10-08", 0)]
    run_sql("UPDATE daily_sentiment SET avg_score = 1 WHERE ticker = 'SPY' AND date = '2026-07-09'")
    run_sql((database.MIGRATIONS_DIR / "002_recovered_moods.sql").read_text())
    assert run_sql("SELECT avg_score::int FROM daily_sentiment WHERE ticker = 'SPY' AND date = '2026-07-09'") == [(1,)]


def test_half_pruned_day_cannot_replace_a_full_one(db):
    day = NOW - timedelta(days=5)
    add_article("SPY", day, 10, "u1")
    add_article("SPY", day, 2, "u2")
    conn_call(dd.rollup_daily_sentiment)
    run_sql("DELETE FROM rss_articles WHERE url = 'u1'")
    conn_call(dd.rollup_daily_sentiment)
    assert float(conn_call(dd.fetch_daily_sentiment, "SPY")[0]["score"]) == 6.0


def test_late_articles_update_the_day(db):
    day = NOW - timedelta(days=2)
    add_article("SPY", day, 4, "u1")
    conn_call(dd.rollup_daily_sentiment)
    add_article("SPY", day, 8, "u2")
    conn_call(dd.rollup_daily_sentiment)
    row = conn_call(dd.fetch_daily_sentiment, "SPY")[0]
    assert (float(row["score"]), row["article_count"]) == (6.0, 2)


def test_ai_prompt_gets_real_headlines(db):
    add_article("SPY", NOW, 7, "u1", headline="Stocks climb")
    from analysis_engine import _fmt_sentiment_table
    assert "[7/10] Stocks climb" in _fmt_sentiment_table(conn_call(dd.fetch_recent_headlines, "SPY"))


# ── Judging signals ───────────────────────────────────────────


@pytest.mark.parametrize("signal,end,outcome,correct", [
    ("Watch", 110, 1, True), ("Watch", 90, 0, False), ("Avoid", 90, 0, True),
    ("Avoid", 110, 1, False), ("Hold", 110, 1, None), ("Avoid", 100, 0, True),
])
def test_signal_is_judged_on_the_fifth_session(db, signal, end, outcome, correct):
    # 4th session deliberately points the other way: one day early gives the wrong answer
    days = add_prices("SPY", [100, 100, 100, 100, 200 - end + 1, end])
    add_signal("SPY", signal, days[0])
    assert conn_call(dd.resolve_outcomes) == 1
    got = run_sql("SELECT outcome, correct, start_close::int, end_close::int, outcome_date FROM prediction_log")[0]
    assert got == (outcome, correct, 100, end, days[5])


def test_signal_stays_pending_until_the_price_exists(db):
    days = add_prices("SPY", [100, 101, 102, 103, 104])
    add_signal("SPY", "Watch", days[0])
    assert conn_call(dd.resolve_outcomes) == 0
    assert run_sql("SELECT outcome FROM prediction_log") == [(None,)]


def test_weekend_repeats_count_once_and_baseline_is_shown(db):
    days = add_prices("SPY", [100, 101, 102, 103, 104, 105, 106, 107])
    add_signal("SPY", "Watch", days[0])
    add_signal("SPY", "Avoid", days[1])
    add_signal("SPY", "Avoid", days[1], signal_date=days[1] + timedelta(days=9))
    conn_call(dd.resolve_outcomes)
    r = conn_call(dd.signal_accuracy, "SPY", "v2")
    assert (r["total"], r["correct"], r["accuracy"], r["baseline_accuracy"]) == (2, 1, 0.5, 1.0)


def test_versions_are_never_mixed(db):
    days = add_prices("SPY", [100, 101, 102, 103, 104, 105])
    add_signal("SPY", "Avoid", days[0], version="v1")
    conn_call(dd.resolve_outcomes)
    assert conn_call(dd.signal_accuracy, "SPY", "v2")["total"] == 0
    assert conn_call(dd.signal_accuracy, "SPY", "v2")["accuracy"] is None
    assert conn_call(dd.signal_accuracy, "SPY", "v1")["total"] == 1


def test_signal_logged_once_per_session(db):
    result = {"signal": "Watch", "prob_up": 0.7, "horizon_days": 5, "as_of": "2026-12-24", "model_version": "v2"}
    assert conn_call(dd.log_prediction, "SPY", result) is True
    run_sql("UPDATE prediction_log SET signal_date = signal_date - 1")  # it is now tomorrow, no new close
    assert conn_call(dd.log_prediction, "SPY", result) is False
    assert conn_call(dd.log_prediction, "SPY", {"error": "no_variation"}) is False


# ── Migration ─────────────────────────────────────────────────


def test_migration_keeps_old_results_and_recomputes_them(raw_db):
    days = add_prices("SPY", [100, 101, 102, 103, 104, 105, 106])
    # Stored as "fell, so Avoid was right", but the price rose
    run_sql("INSERT INTO prediction_log (ticker, signal_date, signal, prob_up, outcome, correct) "
            "VALUES ('SPY', %s, 'Avoid', 0.3, 0, TRUE)", (days[1],))
    add_article("SPY", NOW - timedelta(days=3), 9, "u1")

    assert database.run_migrations() == sorted(f.name for f in database.MIGRATIONS_DIR.glob("*.sql"))
    conn_call(dd.resolve_outcomes)
    got = run_sql("SELECT as_of_date, outcome, correct, legacy_outcome, legacy_correct, model_version "
                  "FROM prediction_log")
    assert got == [(days[0], 1, False, 0, True, "v1")]
    moods = conn_call(dd.fetch_daily_sentiment, "SPY")
    assert len([m for m in moods if m["published_at"] > date(2026, 10, 8)]) == 1   # later than any recovered day

    assert database.run_migrations() == []  # safe on every restart
    assert run_sql("SELECT outcome FROM prediction_log") == [(1,)]


@pytest.mark.parametrize("setting", [None, "0", "true"])
def test_a_laptop_cannot_migrate_the_production_database(raw_db, monkeypatch, setting):
    if setting is None:
        monkeypatch.delenv("RUN_MIGRATIONS")
    else:
        monkeypatch.setenv("RUN_MIGRATIONS", setting)
    with pytest.raises(RuntimeError, match="Nothing was changed"):
        database.run_migrations()
    tables = {r[0] for r in run_sql("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")}
    assert not tables & {"daily_sentiment", "schema_migrations"}


def test_a_laptop_works_normally_once_the_server_has_migrated(db, monkeypatch):
    monkeypatch.delenv("RUN_MIGRATIONS")
    assert database.run_migrations() == []


def test_two_processes_starting_together_migrate_once(raw_db):
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(3) as ex:
        results = list(ex.map(lambda _: database.run_migrations(), range(3)))
    assert sorted(map(len, results)) == [0, 0, len(list(database.MIGRATIONS_DIR.glob("*.sql")))]


def test_only_the_server_setup_turns_migrations_on():
    from conftest import ROOT
    compose = (ROOT / "docker-compose.yml").read_text()
    for service in ("backend", "scheduler"):
        block = compose.split(f"\n  {service}:\n")[1].split("\n\n")[0]
        assert 'RUN_MIGRATIONS: "1"' in block
    assert "RUN_MIGRATIONS" not in (ROOT / ".env.example").read_text()


def test_previous_code_still_works_after_migration(db):
    """Rollback safety: the old INSERT knows nothing about the new columns."""
    run_sql("INSERT INTO prediction_log (ticker, signal_date, signal, prob_up, horizon_days, outcome_date) "
            "VALUES ('SPY', %s, 'Watch', 0.7, 5, %s) ON CONFLICT (ticker, signal_date) DO NOTHING",
            (date(2026, 12, 24), date(2026, 12, 31)))
    assert run_sql("SELECT model_version FROM prediction_log") == [("v1",)]


def test_sessions_helper_skips_weekends():
    assert all(d.weekday() < 5 for d in sessions(30))


# ── Track record across all stocks ────────────────────────────


def test_track_record_groups_calls_and_keeps_the_original_figures(db):
    days = add_prices("SPY", [100, 101, 102, 103, 104, 105, 106], end=date(2026, 12, 4))   # crosses a month end
    add_prices("MU", [100, 99, 98, 97, 96, 95, 94], end=date(2026, 12, 4))
    add_signal("SPY", "Watch", days[0], version="v1")     # rose: right
    add_signal("SPY", "Avoid", days[1], version="v1")     # rose: wrong, but was stored as right
    add_signal("MU", "Avoid", days[0], version="v1")      # fell: right
    add_signal("MU", "Hold", days[1], version="v1")       # no direction: not counted
    add_signal("MU", "Watch", days[1], signal_date=days[1] + timedelta(days=9))   # v2, fell: wrong
    run_sql("UPDATE prediction_log SET legacy_correct = TRUE WHERE signal <> 'Hold' AND model_version = 'v1'")
    conn_call(dd.resolve_outcomes)

    r = conn_call(dd.track_record)
    assert set(r) == {"v1", "v2"}
    v1 = r["v1"]
    assert (v1["total"], v1["correct"], v1["accuracy"], v1["baseline_accuracy"]) == (3, 2, 0.6667, 0.6667)
    assert v1["recorded"] == {"total": 3, "correct": 3, "accuracy": 1.0, "changed": 1}
    assert [(s["symbol"], s["correct"], s["total"]) for s in v1["stocks"]] == [("MU", 1, 1), ("SPY", 1, 2)]
    assert sum(m["total"] for m in v1["months"]) == 3
    assert (r["v2"]["accuracy"], r["v2"]["recorded"]) == (0.0, None)


def test_track_record_is_empty_before_any_results(db):
    assert conn_call(dd.track_record) == {}


def test_mood_is_paired_with_the_right_days_return(db):
    add_prices("SPY", [100, 110, 99], end=date(2026, 12, 24))
    for i in range(3):
        add_article("SPY", "2026-12-23", 7, f"u{i}")
    add_article("SPY", "2026-12-24", 7, "thin")      # one headline: too few to count
    conn_call(dd.rollup_daily_sentiment)
    row, = conn_call(dd.fetch_mood_and_returns)
    assert (str(row["date"]), row["mood"]) == ("2026-12-23", 7.0)
    assert row["same_day"] == pytest.approx(0.10) and row["next_day"] == pytest.approx(-0.10)
