from datetime import date, timedelta

import numpy as np
import pytest

import analytics
from conftest import sessions


def prices(closes, end=date(2026, 12, 24)):
    return [{"date": d, "close": c} for d, c in zip(sessions(len(closes), end), closes)]


def wavy(n=260, seed=1):
    return list(100 * np.exp(np.cumsum(np.random.default_rng(seed).normal(0, 0.02, n))))


def test_performance_follows_the_latest_price():
    rows = [{"date": date(2026, 11, 24), "close": 100}, {"date": date(2026, 12, 24), "close": 91.4}]
    r = analytics.trailing_performance(rows)
    assert r["perf_1m"] == pytest.approx(-0.086)
    assert r["as_of"] == "2026-12-24"
    rows.append({"date": date(2026, 12, 28), "close": 110})
    assert analytics.trailing_performance(rows)["perf_1m"] == pytest.approx(0.10)


def test_performance_is_blank_when_history_is_too_short():
    r = analytics.trailing_performance(prices([100] * 40))
    assert r["perf_1m"] == 0
    assert r["perf_3m"] is r["perf_6m"] is r["perf_12m"] is None


def test_performance_handles_month_ends_and_no_data():
    rows = [{"date": date(2026, 2, 27), "close": 50}, {"date": date(2026, 3, 31), "close": 100}]
    assert analytics.trailing_performance(rows)["perf_1m"] == pytest.approx(1.0)
    assert analytics.trailing_performance([])["as_of"] is None


def test_signal_uses_the_latest_close():
    rows = prices(wavy())
    r = analytics.binary_prediction(rows, [])
    assert r["as_of"] == str(rows[-1]["date"])
    assert r["model_version"] == analytics.MODEL_VERSION


def test_signal_reacts_to_the_last_five_sessions():
    """The old version ignored them completely."""
    closes = wavy()
    crash = closes[:-3] + [closes[-4] * f for f in (0.85, 0.75, 0.65)]
    a = analytics.binary_prediction(prices(closes), [])["prob_up"]
    assert analytics.binary_prediction(prices(crash), [])["prob_up"] != a


@pytest.mark.parametrize("prob,signal", [(0.60, "Watch"), (0.59, "Hold"), (0.40, "Hold"), (0.39, "Avoid")])
def test_signal_cutoffs_match_what_the_page_says(monkeypatch, prob, signal):
    from sklearn.ensemble import RandomForestClassifier
    monkeypatch.setattr(RandomForestClassifier, "predict_proba", lambda self, X: np.array([[1 - prob, prob]]))
    assert analytics.binary_prediction(prices(wavy()), [])["signal"] == signal


def test_no_invented_probability_when_prices_only_rise():
    r = analytics.binary_prediction(prices([100 + i for i in range(120)]), [])
    assert r["error"] == "no_variation"
    assert "prob_up" not in r


def test_validation_leaves_a_gap(monkeypatch):
    import sklearn.model_selection as ms
    seen = {}
    real = ms.TimeSeriesSplit
    monkeypatch.setattr(ms, "TimeSeriesSplit", lambda **kw: seen.update(kw) or real(**kw))
    analytics.binary_prediction(prices(wavy()), [])
    assert seen["gap"] == analytics.HORIZON


def test_months_before_clamps_to_month_end():
    assert analytics._months_before(date(2026, 3, 31), 1) == date(2026, 2, 28)
    assert analytics._months_before(date(2026, 1, 15), 12) == date(2025, 1, 15)
    assert timedelta(0) == analytics._months_before(date(2026, 1, 15), 1) - date(2025, 12, 15)
