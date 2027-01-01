"""The scheduler, market data fetch, API and Docker images."""

import re
from datetime import date, datetime, time
from pathlib import Path
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import pandas as pd
import pytest
from fastapi.testclient import TestClient
from google.genai import errors

import analytics
import fetch_market_data as fmd
import gemini_errors
import main
import scheduler
import sentiment_engine
from conftest import add_article, add_prices, run_sql

ROOT = Path(__file__).parent.parent
NY = ZoneInfo("America/New_York")


def api_error(code):
    cls = errors.ClientError if code < 500 else errors.ServerError
    return cls(code, {"error": {"code": code, "message": "x", "status": "X"}})


@pytest.fixture
def api(db, monkeypatch):
    main._analysis_cache.clear()
    monkeypatch.setattr(main, "init_pool", lambda **kw: None)
    monkeypatch.setattr(main, "close_pool", lambda: None)
    monkeypatch.setattr(main, "upsert_price_history", lambda *a: None)
    monkeypatch.setattr(main, "make_client", lambda: None)
    with TestClient(main.app) as c:
        yield c


# ── Gemini failures ───────────────────────────────────────────


@pytest.mark.parametrize("code,retry,account", [
    (402, False, True), (404, False, True), (401, False, True), (403, False, True), (400, False, False),
    (429, True, False), (503, True, False),
])
def test_which_gemini_errors_are_worth_retrying(code, retry, account):
    assert gemini_errors.should_retry(api_error(code)) is retry
    assert gemini_errors.is_account_problem(api_error(code)) is account


def test_no_credit_stops_scoring_after_one_call(db):
    for i in range(3):
        add_article(["NVDA", "NVDA", "AAPL"][i], "2026-12-24", 5, f"u{i}")
    run_sql("DELETE FROM sentiment_results")
    run_sql("UPDATE rss_articles SET scored = FALSE")
    calls = []

    def fail(**kw):
        calls.append(1)
        raise api_error(402)

    scheduler._score_all(SimpleNamespace(models=SimpleNamespace(generate_content=fail)))
    assert len(calls) == 1
    assert run_sql("SELECT COUNT(*) FROM rss_articles WHERE NOT scored") == [(3,)]


@pytest.fixture
def night(db, monkeypatch):
    """02:05 UTC after the 24 December session, with SPY and MU tracked and no retry queued."""
    monkeypatch.setattr(scheduler, "TRACKED_SYMBOLS", ["SPY", "MU"])
    monkeypatch.setattr(scheduler, "last_finished_session", lambda: date(2026, 12, 24))
    monkeypatch.setattr(scheduler, "_utc_time", lambda: time(2, 5))
    monkeypatch.setattr(scheduler, "fetch_for_ticker", lambda *a: 0)
    monkeypatch.setattr(scheduler, "upsert_ticker", lambda *a: None)
    monkeypatch.setattr(scheduler, "upsert_price_history", lambda *a: None)
    monkeypatch.setattr(scheduler, "make_client", lambda: (_ for _ in ()).throw(RuntimeError("no key")))
    scheduler.schedule.clear()
    yield monkeypatch
    scheduler.schedule.clear()


WAVY = [100 + (i * 7) % 11 for i in range(120)]


def signals():
    return run_sql("SELECT ticker, as_of_date::text FROM prediction_log ORDER BY 1, 2")


def run_retry():
    job, = scheduler.schedule.get_jobs("late-prices")
    assert job.interval == 30 and job.unit == "minutes"
    job.run()


def test_a_late_price_delays_only_that_stock(night):
    add_prices("SPY", WAVY)
    add_prices("MU", WAVY, end=date(2026, 12, 23))
    scheduler.daily_run()
    assert signals() == [("SPY", "2026-12-24")]

    run_retry()   # still not there: keep waiting, with a single retry queued
    assert signals() == [("SPY", "2026-12-24")]

    refreshed = []

    def arrives(conn, symbol):
        refreshed.append(symbol)
        run_sql("INSERT INTO price_history (ticker, date, close) VALUES ('MU', '2026-12-24', 105)")
    night.setattr(scheduler, "upsert_price_history", arrives)
    run_retry()
    assert refreshed == ["MU"]
    assert signals() == [("MU", "2026-12-24"), ("SPY", "2026-12-24")]
    assert scheduler.schedule.get_jobs("late-prices") == []


def test_waiting_ends_before_the_market_opens(night):
    """If the price never comes, the signal uses the last close and is dated by it."""
    add_prices("SPY", WAVY)
    add_prices("MU", WAVY, end=date(2026, 12, 23))
    scheduler.daily_run()
    night.setattr(scheduler, "_utc_time", lambda: time(13, 0))
    run_retry()
    assert signals() == [("MU", "2026-12-23"), ("SPY", "2026-12-24")]
    assert scheduler.schedule.get_jobs("late-prices") == []


def test_a_market_holiday_adds_no_signal(night):
    add_prices("SPY", WAVY)
    night.setattr(scheduler, "TRACKED_SYMBOLS", ["SPY"])
    scheduler.daily_run()
    run_sql("UPDATE prediction_log SET signal_date = '2026-12-25'")
    night.setattr(scheduler, "last_finished_session", lambda: date(2026, 12, 25))
    scheduler.daily_run()
    night.setattr(scheduler, "_utc_time", lambda: time(13, 0))
    run_retry()
    assert signals() == [("SPY", "2026-12-24")]


@pytest.mark.parametrize("now,expected", [
    ("2026-12-30T02:00+00:00", "2026-12-29"),   # 21:00 in New York on the 29th
    ("2026-12-29T21:10+00:00", "2026-12-28"),   # 16:10, close not final yet
    ("2026-12-29T21:20+00:00", "2026-12-29"),
    ("2026-12-27T02:00+00:00", "2026-12-25"),   # Saturday evening: Friday, even on a holiday
    ("2026-07-07T02:00+00:00", "2026-07-06"),   # summer time
])
def test_last_finished_session(now, expected):
    assert fmd.last_finished_session(datetime.fromisoformat(now)).isoformat() == expected


def test_daily_run_finishes_without_ai(night, monkeypatch):
    """No credit must not cost us prices, signals or results."""
    monkeypatch.setattr(scheduler, "TRACKED_SYMBOLS", ["SPY", "BAD"])

    def prices(conn, symbol):
        if symbol == "BAD":
            raise ValueError("yahoo down")
    monkeypatch.setattr(scheduler, "upsert_price_history", prices)
    add_prices("SPY", WAVY)

    scheduler.daily_run()
    logged = run_sql("SELECT ticker, as_of_date::text, model_version FROM prediction_log")
    assert logged == [("SPY", "2026-12-24", analytics.MODEL_VERSION)]


# ── Market data ───────────────────────────────────────────────


def fake_yahoo(monkeypatch, index, closes, info=None):
    columns = {c: closes for c in ("Open", "High", "Low", "Close")} | {"Volume": [1] * len(closes)}
    hist = pd.DataFrame(columns, index=index)
    seen = {}

    def history(**kw):
        seen.update(kw)
        return hist
    monkeypatch.setattr(fmd.yf, "Ticker", lambda s: SimpleNamespace(history=history, info=info, financials=None))
    return seen


@pytest.mark.parametrize("clock,stored", [((11, 0), 1), ((16, 30), 2)])
def test_todays_price_is_only_stored_after_the_close(db, monkeypatch, clock, stored):
    now = datetime(2026, 12, 24, *clock, tzinfo=NY)
    monkeypatch.setattr(fmd, "datetime", SimpleNamespace(now=lambda tz: now))
    seen = fake_yahoo(monkeypatch, pd.DatetimeIndex(["2026-12-23", "2026-12-24"], tz=NY), [100.0, 101.0])
    import database
    with database.get_conn() as conn:
        fmd.upsert_price_history(conn, "SPY")
    assert run_sql("SELECT COUNT(*) FROM price_history") == [(stored,)]
    assert (pd.Timestamp(seen["end"]) - pd.Timestamp(seen["start"])).days >= 366


@pytest.mark.parametrize("blank", [float("nan"), 0.0])
def test_a_blank_price_is_logged_and_never_stored(db, monkeypatch, caplog, blank):
    seen = fake_yahoo(monkeypatch, pd.DatetimeIndex(["2026-12-23", "2026-12-24"], tz=NY), [100.0, blank])
    import database
    with database.get_conn() as conn:
        fmd.upsert_price_history(conn, "SPY")
    assert seen["keepna"] is True
    assert run_sql("SELECT date::text FROM price_history") == [("2026-12-23",)]
    assert "blank price for SPY on 2026-12-24" in caplog.text


def test_empty_yahoo_profile_keeps_last_good_values(db, monkeypatch):
    run_sql("INSERT INTO tickers (symbol, pe_ratio) VALUES ('SPY', 22)")
    fake_yahoo(monkeypatch, pd.DatetimeIndex([], tz=NY), [], info={})
    import database
    with pytest.raises(ValueError), database.get_conn() as conn:
        fmd.upsert_ticker(conn, "SPY")
    assert run_sql("SELECT pe_ratio::int FROM tickers") == [(22,)]


# ── API ───────────────────────────────────────────────────────


def test_performance_ignores_the_old_frozen_values(api):
    run_sql("INSERT INTO tickers (symbol, perf_1m, perf_3m, perf_6m, perf_12m) VALUES ('NVDA', .1414, .2, .2, .2)")
    add_prices("NVDA", [100.0] * 30 + [90.0])
    body = api.get("/api/performance/nvda").json()
    assert body["perf_1m"] == pytest.approx(-0.10)
    assert body["perf_12m"] is None
    assert api.get("/api/performance/NOPE").status_code == 404


@pytest.mark.parametrize("exc,status", [(api_error(402), 503), (api_error(404), 503), (ValueError("not json"), 502)])
def test_ai_failure_is_reported_without_leaking_details(api, monkeypatch, exc, status):
    add_prices("SPY", [100.0] * 5)

    def fail(**kw):
        raise exc
    monkeypatch.setattr(main, "generate_analysis", fail)
    r = api.get("/api/analysis/SPY")
    assert r.status_code == status
    assert "AI service" in r.json()["detail"] and "402" not in r.text and "json" not in r.json()["detail"]


def test_status_sentiment_and_accuracy_shapes(api):
    assert api.get("/api/status").json() == {"prices_as_of": None, "sentiment_scored_at": None}
    add_prices("SPY", [100.0])
    add_article("SPY", "2026-12-24", 8, "u1")
    with main.get_conn() as conn:
        main.rollup_daily_sentiment(conn)
    assert api.get("/api/status").json()["prices_as_of"] == "2026-12-24"
    assert api.get("/api/sentiment/SPY").json()["daily"] == [{"date": "2026-12-24", "score": 8.0, "count": 1}]
    acc = api.get("/api/prediction-accuracy/SPY").json()
    assert acc["total"] == 0 and acc["previous"]["model_version"] == "v1"


def test_headlines_for_one_day_strongest_first_without_repeats(api):
    add_article("SPY", "2026-12-20", 10, "u0", headline="Old and strong")
    add_article("SPY", "2026-12-24", 5, "u1", headline="Quiet")
    add_article("SPY", "2026-12-24", 1, "u2", headline="Crash")
    add_article("SPY", "2026-12-24", 1, "u3", headline="CRASH - The Paper")
    run_sql("UPDATE rss_articles SET source = 'The Paper' WHERE url = 'u3'")
    day = api.get("/api/headlines/spy?date=2026-12-24").json()
    assert [h["headline"].lower() for h in day] == ["crash", "quiet"]
    assert day[0]["url"].startswith("u")
    assert api.get("/api/headlines/SPY?date=2026-12-01").json() == []
    assert api.get("/api/headlines/SPY?date=nonsense").status_code == 422
    for i, d in enumerate(("2026-12-25", "2026-12-26")):
        add_article("SPY", d, 6, f"v{i}", headline=f"New {i}")
    assert "Old and strong" not in [h["headline"] for h in api.get("/api/headlines/SPY").json()]


def test_income_statement_reads_revenue_and_skips_blank_years():
    import datetime as dt
    cols = [dt.datetime(2026, 1, 31), dt.datetime(2022, 1, 31)]
    nan = float("nan")
    fin = pd.DataFrame([[200.0, nan], [50.0, nan]], index=["Total Revenue", "Net Income"], columns=cols)
    rows = fmd.build_income_statement(SimpleNamespace(financials=fin))
    assert [(r["year"], r["total_revenue"], r["net_profit_margin"]) for r in rows] == [(2026, 200.0, 0.25)]


def test_market_gives_each_stock_its_prices_mood_and_current_signal(api):
    run_sql("INSERT INTO tickers (symbol, company_name) "
            "VALUES ('SPY', 'Fund'), ('NVDA', 'NVIDIA'), ('PLTR', 'Untracked')")
    add_prices("SPY", [100.0 + i for i in range(30)])
    add_article("SPY", "2026-12-24", 8, "u1")
    add_article("SPY", "2026-11-01", 2, "u2")
    with main.get_conn() as conn:
        main.rollup_daily_sentiment(conn)
    run_sql("INSERT INTO prediction_log (ticker, signal_date, signal, prob_up, as_of_date, model_version) VALUES "
            "('SPY', '2026-12-26', 'Avoid', 0.1, '2026-12-25', 'v1'),"
            "('SPY', '2026-12-24', 'Hold', 0.5, '2026-12-23', %(now)s),"
            "('SPY', '2026-12-25', 'Watch', 0.7, '2026-12-24', %(now)s)", {"now": analytics.MODEL_VERSION})
    nvda, spy = api.get("/api/market").json()  # PLTR is in the table but not tracked
    assert len(spy["closes"]) == 22 and spy["closes"][-1] == 129.0 and spy["as_of"] == "2026-12-24"
    assert spy["daily"] == [{"date": "2026-12-24", "score": 8.0, "count": 1}]
    assert (spy["signal"], spy["prob_up"]) == ("Watch", 0.7)
    assert (nvda["closes"], nvda["daily"], nvda["signal"]) == (None, [], None)


def test_page_and_scheduler_track_the_same_stocks():
    assert sorted(main.TRACKED) == sorted(scheduler.TRACKED_SYMBOLS)


def test_viewing_a_signal_does_not_write_to_the_log(api):
    add_prices("SPY", [100 + (i * 7) % 11 for i in range(120)])
    assert api.get("/api/prediction/SPY").json()["as_of"] == "2026-12-24"
    assert run_sql("SELECT COUNT(*) FROM prediction_log") == [(0,)]


# ── Docker images ─────────────────────────────────────────────


@pytest.mark.parametrize("dockerfile,entry", [("Dockerfile.backend", "main"), ("Dockerfile.scheduler", "scheduler")])
def test_every_local_import_is_copied_into_the_image(dockerfile, entry):
    """A missing analytics.py kept the scheduler down for a week in May."""
    text = (ROOT / dockerfile).read_text()
    copied = set(re.findall(r"\b(\w+)\.py\b", " ".join(re.findall(r"^COPY (.*)$", text, re.M))))
    needed, todo = set(), [entry]
    while todo:
        mod = todo.pop()
        if mod in needed:
            continue
        needed.add(mod)
        src = (ROOT / f"{mod}.py").read_text()
        todo += [m for m in re.findall(r"^\s*(?:from|import) (\w+)", src, re.M) if (ROOT / f"{m}.py").exists()]
    assert needed <= copied, f"{dockerfile} is missing {needed - copied}"
    assert "COPY migrations ./migrations" in text


def test_sentiment_engine_still_scores(db):
    add_article("SPY", "2026-12-24", 5, "u1")
    run_sql("DELETE FROM sentiment_results")
    run_sql("UPDATE rss_articles SET scored = FALSE")
    client = SimpleNamespace(models=SimpleNamespace(
        generate_content=lambda **kw: SimpleNamespace(text='{"score": 8, "summary": "good"}')))
    import database
    with database.get_conn() as conn:
        assert sentiment_engine.score_unscored(conn, client, ticker="SPY") == 1
