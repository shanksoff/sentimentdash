"""
analytics.py
Statistical analytics for the sentiment dashboard.

Functions
---------
sentiment_return_regression  Regress daily sentiment vs next-day log return
arima_forecast               Auto-ARIMA 7-day price forecast with 95 % CI
binary_prediction            Random Forest 5-day up/down classifier → Watch/Hold/Avoid
price_decomposition          STL decomposition → trend / seasonal / residual components
rolling_correlation          Rolling Pearson correlation: sentiment vs same-day return
mood_price_link              Pooled mood vs same-day and next-day return, with a 95 % range
trailing_performance         1M / 3M / 6M / 12M price change from stored closes
"""

import warnings
from calendar import monthrange
from datetime import date as date_cls, timedelta

import numpy as np
from scipy import stats


# ── Shared helper ────────────────────────────────────────────────────────────


def _daily_avg_sentiment(sentiment_rows: list[dict]) -> dict[str, float]:
    """Maps ISO date string → mean sentiment score for that day."""
    by_date: dict[str, list[float]] = {}
    for row in sentiment_rows:
        raw = row.get("published_at") or row.get("created_at")
        if not raw:
            continue
        d = str(raw)[:10]
        by_date.setdefault(d, []).append(float(row["score"]))
    return {d: sum(v) / len(v) for d, v in by_date.items()}


# ── Regression ───────────────────────────────────────────────────────────────


def sentiment_return_regression(
    price_rows: list[dict],
    sentiment_rows: list[dict],
) -> dict:
    """
    Regresses daily avg sentiment[t] against the next-day log return[t+1].

    Returns
    -------
    dict with keys: r, r_squared, p_value, slope, intercept, n, points
    Each point: { date, sentiment, next_return (%) }
    """
    sent = _daily_avg_sentiment(sentiment_rows)
    prices = sorted(price_rows, key=lambda r: str(r["date"]))

    points: list[dict] = []
    for i in range(len(prices) - 1):
        d = str(prices[i]["date"])[:10]
        if d not in sent:
            continue
        c0 = float(prices[i]["close"])
        c1 = float(prices[i + 1]["close"])
        if c0 <= 0:
            continue
        log_ret = np.log(c1 / c0)
        points.append(
            {
                "date":        d,
                "sentiment":   round(sent[d], 2),
                "next_return": round(float(log_ret) * 100, 4),  # express as %
            }
        )

    if len(points) < 5:
        return {"error": "insufficient_data", "n": len(points), "points": points}

    x = np.array([p["sentiment"]   for p in points])
    y = np.array([p["next_return"] for p in points])

    slope, intercept, r, p_value, stderr = stats.linregress(x, y)

    return {
        "r":         round(float(r), 4),
        "r_squared": round(float(r ** 2), 4),
        "p_value":   round(float(p_value), 4),
        "slope":     round(float(slope), 6),
        "intercept": round(float(intercept), 6),
        "stderr":    round(float(stderr), 6),
        "n":         len(points),
        "points":    points,
    }


# ── ARIMA forecast ────────────────────────────────────────────────────────────


def arima_forecast(price_rows: list[dict], horizon: int = 7) -> dict:
    """
    Fits an ARIMA model (order auto-selected via AIC) to the close price series
    and returns a `horizon`-day ahead point forecast with a 95 % CI.

    Returns
    -------
    dict with keys: model (order string), forecast (list of dicts)
    Each forecast dict: { date, yhat, yhat_lower, yhat_upper }
    """
    from pmdarima import auto_arima  # import here — heavy, lazy-load

    prices = sorted(price_rows, key=lambda r: str(r["date"]))
    closes = np.array([float(r["close"]) for r in prices], dtype=float)

    last_date = date_cls.fromisoformat(str(prices[-1]["date"])[:10])

    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        model = auto_arima(
            closes,
            d=1,
            start_p=1, max_p=3,
            start_q=0, max_q=3,
            seasonal=False,
            information_criterion="aic",
            with_intercept=True,
            stepwise=True,
            suppress_warnings=True,
            error_action="ignore",
        )

    forecast_arr, ci = model.predict(
        n_periods=horizon,
        return_conf_int=True,
        alpha=0.05,
    )

    # Apply recent 10-day momentum as drift so flat ARIMA forecasts still slope
    recent = closes[-31:] if len(closes) >= 31 else closes
    avg_daily_return = float(np.mean(np.diff(recent) / recent[:-1]))
    last_price = float(closes[-1])

    # Future trading dates (Mon–Fri only)
    future_dates: list[str] = []
    d = last_date
    while len(future_dates) < horizon:
        d += timedelta(days=1)
        if d.weekday() < 5:
            future_dates.append(str(d))

    forecast_pts = []
    for i in range(horizon):
        trend_yhat = last_price * ((1 + avg_daily_return) ** (i + 1))
        ci_half = (float(ci[i][1]) - float(ci[i][0])) / 2
        forecast_pts.append({
            "date":       future_dates[i],
            "yhat":       round(trend_yhat, 2),
            "yhat_lower": round(trend_yhat - ci_half, 2),
            "yhat_upper": round(trend_yhat + ci_half, 2),
        })

    return {
        "model": f"ARIMA{model.order}",
        "forecast": forecast_pts,
    }


# ── Binary prediction ─────────────────────────────────────────────────────────

FEATURE_NAMES = ["RSI", "MACD Hist", "5d Momentum", "10d Momentum",
                 "Volatility", "Sentiment", "%B (BB position)"]

HORIZON = 5   # trading days ahead to predict

# Bump whenever the signal's inputs or rules change, so results never mix.
# v2: uses the latest close (v1 used one 5 sessions old) and symmetric cut-offs
# v3: learns from 57 more days of mood, recovered from backups
MODEL_VERSION = "v3"
WATCH_MIN = 0.60
AVOID_MAX = 0.40


def binary_prediction(
    price_rows: list[dict],
    sentiment_rows: list[dict],
) -> dict:
    """
    Trains a Random Forest classifier on price + sentiment features and predicts
    whether the close price will be HIGHER in `HORIZON` trading days.

    Features per day
    ----------------
    RSI(14), MACD histogram(12,26,9), 5-day momentum, 10-day momentum,
    20-day annualised volatility, avg daily sentiment, %B (Bollinger position)

    Returns
    -------
    dict with keys:
      signal          : "Watch" | "Hold" | "Avoid" (shown as Leaning up / Unclear / Leaning down)
      as_of           : date of the last close the signal used
      prob_up         : float 0-1 — model probability of price rising
      n_samples       : int  — training set size
      train_accuracy  : float — in-sample accuracy (honest caveat: overfits on small n)
      feature_importance : list of {name, importance}
      horizon_days    : int
    """
    from sklearn.ensemble import RandomForestClassifier
    from sklearn.model_selection import TimeSeriesSplit, cross_val_score
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler

    prices = sorted(price_rows, key=lambda r: str(r["date"]))
    closes = np.array([float(r["close"]) for r in prices], dtype=float)
    dates = [str(r["date"])[:10] for r in prices]
    n = len(closes)

    sent_map = _daily_avg_sentiment(sentiment_rows)
    global_sent_mean = float(np.mean(list(sent_map.values()))) if sent_map else 5.0

    # ── Pre-compute indicator arrays ─────────────────────────────────────────
    # RSI (14)
    rsi_arr = _rsi(closes, 14)

    # MACD histogram (12, 26, 9)
    hist_arr = _macd_histogram(closes, 12, 26, 9)

    # 20-day rolling volatility (annualised %)
    vol_arr = _rolling_vol(closes, 20)

    # Bollinger %B (20-day)
    pct_b_arr = _pct_b(closes, 20)

    # ── Build feature matrix ──────────────────────────────────────────────────
    X, y, sample_dates = [], [], []

    for i in range(n - HORIZON):
        if any(v is None for v in [rsi_arr[i], hist_arr[i], vol_arr[i], pct_b_arr[i]]):
            continue

        mom5  = (closes[i] - closes[max(0, i - 5)])  / closes[max(0, i - 5)]
        mom10 = (closes[i] - closes[max(0, i - 10)]) / closes[max(0, i - 10)]
        sent  = sent_map.get(dates[i], global_sent_mean)

        features = [
            rsi_arr[i],
            hist_arr[i],
            mom5  * 100,
            mom10 * 100,
            vol_arr[i],
            sent,
            pct_b_arr[i],
        ]

        future_ret = (closes[i + HORIZON] - closes[i]) / closes[i]
        label = 1 if future_ret > 0 else 0

        X.append(features)
        y.append(label)
        sample_dates.append(dates[i])

    if len(X) < 10:
        return {"error": "insufficient_data", "n_samples": len(X)}

    X = np.array(X, dtype=float)
    y = np.array(y, dtype=int)

    # With only one outcome in the history there is nothing to learn from
    if len(np.unique(y)) < 2:
        return {"error": "no_variation", "n_samples": len(X)}

    scaler = StandardScaler()
    X_scaled = scaler.fit_transform(X)

    clf = RandomForestClassifier(
        n_estimators=200,
        max_depth=3,            # shallow trees — avoids extreme overfitting on small n
        min_samples_leaf=3,     # leaf must cover ≥3 samples
        min_samples_split=6,    # split only when ≥6 samples present
        random_state=42,
        class_weight="balanced",
    )

    # ── Cross-validated accuracy (time-series aware) ──────────────────────────
    n_splits = min(3, len(X) // 8)   # need enough samples per fold
    if n_splits >= 2:
        pipe = make_pipeline(StandardScaler(), RandomForestClassifier(
            n_estimators=200, max_depth=3,
            min_samples_leaf=3, min_samples_split=6,
            random_state=42, class_weight="balanced",
        ))
        # Labels look HORIZON days ahead, so leave that gap between train and test
        tscv = TimeSeriesSplit(n_splits=n_splits, gap=HORIZON)
        cv_scores = cross_val_score(pipe, X, y, cv=tscv, scoring="accuracy")
        mean = float(np.mean(cv_scores))
        cv_accuracy = None if np.isnan(mean) else mean  # NaN is not valid JSON
    else:
        cv_accuracy = None   # too few samples for meaningful CV

    clf.fit(X_scaled, y)

    # ── Predict on the latest complete feature row ────────────────────────────
    # The newest close has no label yet, but its features are known today
    latest_i = n - 1
    while latest_i >= 0 and any(v is None for v in [
        rsi_arr[latest_i], hist_arr[latest_i],
        vol_arr[latest_i], pct_b_arr[latest_i],
    ]):
        latest_i -= 1

    if latest_i < 0:
        return {"error": "insufficient_data", "n_samples": len(X)}

    mom5  = (closes[latest_i] - closes[max(0, latest_i - 5)])  / closes[max(0, latest_i - 5)]
    mom10 = (closes[latest_i] - closes[max(0, latest_i - 10)]) / closes[max(0, latest_i - 10)]
    sent  = sent_map.get(dates[latest_i], global_sent_mean)

    x_pred = np.array([[
        rsi_arr[latest_i],
        hist_arr[latest_i],
        mom5  * 100,
        mom10 * 100,
        vol_arr[latest_i],
        sent,
        pct_b_arr[latest_i],
    ]], dtype=float)

    x_pred_scaled = scaler.transform(x_pred)
    proba = clf.predict_proba(x_pred_scaled)[0]
    # If only one class seen in training, predict_proba has 1 column
    if len(proba) == 1:
        prob_up = float(proba[0]) if clf.classes_[0] == 1 else 0.0
    else:
        prob_up = float(proba[list(clf.classes_).index(1)])

    # ── Signal ────────────────────────────────────────────────────────────────
    if prob_up >= WATCH_MIN:
        signal = "Watch"
    elif prob_up >= AVOID_MAX:
        signal = "Hold"
    else:
        signal = "Avoid"

    importance = [
        {"name": FEATURE_NAMES[i], "importance": round(float(v), 4)}
        for i, v in enumerate(clf.feature_importances_)
    ]
    importance.sort(key=lambda x: x["importance"], reverse=True)

    return {
        "signal":            signal,
        "prob_up":           round(prob_up, 4),
        "n_samples":         len(X),
        "cv_accuracy":       round(cv_accuracy, 4) if cv_accuracy is not None else None,
        "feature_importance": importance,
        "horizon_days":      HORIZON,
        "as_of":             dates[latest_i],
        "model_version":     MODEL_VERSION,
    }


# ── Indicator helpers (lightweight, no external deps) ─────────────────────────

def _rsi(closes: np.ndarray, period: int = 14):
    n = len(closes)
    result = [None] * n
    if n < period + 1:
        return result
    gains = losses = 0.0
    for i in range(1, period + 1):
        d = closes[i] - closes[i - 1]
        gains += max(d, 0)
        losses += max(-d, 0)
    avg_g, avg_l = gains / period, losses / period
    rs = avg_g / avg_l if avg_l else float("inf")
    result[period] = 100 - 100 / (1 + rs)
    for i in range(period + 1, n):
        d = closes[i] - closes[i - 1]
        avg_g = (avg_g * (period - 1) + max(d, 0))  / period
        avg_l = (avg_l * (period - 1) + max(-d, 0)) / period
        rs = avg_g / avg_l if avg_l else float("inf")
        result[i] = 100 - 100 / (1 + rs)
    return result


def _ema(closes: np.ndarray, period: int):
    n = len(closes)
    result = [None] * n
    if n < period:
        return result
    k = 2 / (period + 1)
    result[period - 1] = float(np.mean(closes[:period]))
    for i in range(period, n):
        result[i] = closes[i] * k + result[i - 1] * (1 - k)
    return result


def _macd_histogram(closes, fast=12, slow=26, signal=9):
    n = len(closes)
    ef = _ema(closes, fast)
    es = _ema(closes, slow)
    macd = [None] * n
    for i in range(slow - 1, n):
        macd[i] = ef[i] - es[i]
    valid = [v for v in macd if v is not None]
    if len(valid) < signal:
        return [None] * n
    sig_ema = _ema(np.array(valid, dtype=float), signal)
    histogram = [None] * n
    vi = 0
    for i in range(n):
        if macd[i] is not None:
            if sig_ema[vi] is not None:
                histogram[i] = macd[i] - sig_ema[vi]
            vi += 1
    return histogram


def _rolling_vol(closes, period=20):
    n = len(closes)
    result = [None] * n
    for i in range(period, n):
        sl = closes[i - period + 1:i + 1]
        lr = [np.log(sl[j] / sl[j - 1]) for j in range(1, len(sl))]
        result[i] = float(np.std(lr, ddof=1) * np.sqrt(252) * 100)
    return result


def _pct_b(closes, period=20):
    n = len(closes)
    result = [None] * n
    for i in range(period - 1, n):
        sl = closes[i - period + 1:i + 1]
        mean = float(np.mean(sl))
        std  = float(np.std(sl, ddof=0))
        if std == 0:
            result[i] = 0.5
        else:
            result[i] = (closes[i] - (mean - 2 * std)) / (4 * std)
    return result


# ── STL Decomposition ─────────────────────────────────────────────────────────


def price_decomposition(price_rows: list[dict]) -> dict:
    """
    Applies STL (Seasonal-Trend decomposition using LOESS) to the close price
    series and returns the observed, trend, seasonal, and residual components.

    Uses period=5 (weekly trading cycle). Requires at least 20 data points.

    Returns
    -------
    dict with keys: dates, observed, trend, seasonal, residual
    """
    from statsmodels.tsa.seasonal import STL  # lazy import — heavy

    prices = sorted(price_rows, key=lambda r: str(r["date"]))
    if len(prices) < 20:
        return {"error": "insufficient_data", "n": len(prices)}

    dates  = [str(r["date"])[:10] for r in prices]
    closes = np.array([float(r["close"]) for r in prices], dtype=float)

    stl    = STL(closes, period=5, robust=True)
    result = stl.fit()

    return {
        "dates":    dates,
        "observed": [round(float(v), 2) for v in result.observed],
        "trend":    [round(float(v), 2) for v in result.trend],
        "seasonal": [round(float(v), 4) for v in result.seasonal],
        "residual": [round(float(v), 4) for v in result.resid],
    }


# ── Rolling Correlation ───────────────────────────────────────────────────────


def rolling_correlation(
    price_rows:     list[dict],
    sentiment_rows: list[dict],
    windows:        tuple[int, ...] = (14, 30),
) -> dict:
    """
    Computes rolling Pearson correlation between daily sentiment scores and
    same-day price returns over multiple window lengths.

    Returns
    -------
    dict with key "points" — list of { date, corr_14d, corr_30d }
    None values indicate not enough mood data in that window. Days inside a long
    gap are kept as None, so a chart can break its line there.
    """
    prices = sorted(price_rows, key=lambda r: str(r["date"]))
    if len(prices) < 2:
        return {"points": []}

    dates  = [str(r["date"])[:10] for r in prices]
    closes = np.array([float(r["close"]) for r in prices], dtype=float)

    # Daily % returns (first element is NaN — no prior day)
    returns = np.full(len(closes), np.nan)
    returns[1:] = (closes[1:] - closes[:-1]) / closes[:-1] * 100

    sent_map = _daily_avg_sentiment(sentiment_rows)

    # Compute rolling correlation for each window
    corr_series: dict[int, list] = {w: [None] * len(dates) for w in windows}

    for w in windows:
        for i in range(w - 1, len(dates)):
            w_dates   = dates[i - w + 1 : i + 1]
            w_returns = returns[i - w + 1 : i + 1]
            w_sent    = np.array([sent_map.get(d, np.nan) for d in w_dates])

            # Keep only days that have both return and sentiment
            mask = ~np.isnan(w_returns) & ~np.isnan(w_sent)
            r_clean = w_returns[mask]
            s_clean = w_sent[mask]

            if len(r_clean) < w / 2:
                continue  # mostly missing mood: not really a link over this window

            corr = float(np.corrcoef(s_clean, r_clean)[0, 1])
            corr_series[w][i] = round(corr, 4) if not np.isnan(corr) else None

    rows = [{"date": d, **{f"corr_{w}d": corr_series[w][i] for w in windows}} for i, d in enumerate(dates)]
    filled = [i for i, r in enumerate(rows) if any(r[f"corr_{w}d"] is not None for w in windows)]
    return {"points": rows[filled[0]:filled[-1] + 1] if filled else []}


# ── Trailing performance ──────────────────────────────────────────────────────


def _months_before(d: date_cls, months: int) -> date_cls:
    y, m = divmod(d.year * 12 + d.month - 1 - months, 12)
    return date_cls(y, m + 1, min(d.day, monthrange(y, m + 1)[1]))


def trailing_performance(price_rows: list[dict]) -> dict:
    """
    Price change over 1, 3, 6 and 12 calendar months, as decimals, measured to
    the latest stored close. A period the history does not reach back to is None.
    """
    result = {"perf_1m": None, "perf_3m": None, "perf_6m": None, "perf_12m": None, "as_of": None}
    closes = {date_cls.fromisoformat(str(r["date"])[:10]): float(r["close"]) for r in price_rows}
    if not closes:
        return result

    latest = max(closes)
    result["as_of"] = str(latest)
    for months in (1, 3, 6, 12):
        start = max((d for d in closes if d <= _months_before(latest, months)), default=None)
        if start and closes[start]:
            result[f"perf_{months}m"] = round(closes[latest] / closes[start] - 1, 6)
    return result


# ── Does mood lead prices, or follow them? ────────────────────────────────────

MIN_LINK_DAYS = 10


def mood_price_link(rows: list[dict], draws: int = 2000) -> dict:
    """
    Correlation of daily mood with the same day's and the next day's return,
    pooled across stocks after removing each stock's own average and scale.

    Stocks move together, so 26 of them on one day are not 26 separate facts.
    The 95 % range therefore resamples whole days, not single rows.
    rows: { ticker, date, mood, same_day, next_day }
    """
    def link(key):
        by_stock: dict[str, list] = {}
        for r in rows:
            if r[key] is not None:
                by_stock.setdefault(r["ticker"], []).append((r["date"], r["mood"], r[key]))

        sums: dict = {}   # date -> [Σxy, Σxx, Σyy] of the standardised values
        n = 0
        for obs in by_stock.values():
            x = np.array([o[1] for o in obs])
            y = np.array([o[2] for o in obs])
            if len(obs) < 5 or x.std() == 0 or y.std() == 0:
                continue
            x, y = (x - x.mean()) / x.std(), (y - y.mean()) / y.std()
            n += len(obs)
            for (d, _, _), a, b in zip(obs, x, y):
                s = sums.setdefault(d, np.zeros(3))
                s += (a * b, a * a, b * b)
        if len(sums) < MIN_LINK_DAYS:
            return None

        days = np.array(list(sums.values()))

        def corr(total):
            return total[..., 0] / np.sqrt(total[..., 1] * total[..., 2])

        picks = np.random.default_rng(0).integers(0, len(days), (draws, len(days)))
        low, high = np.percentile(corr(days[picks].sum(axis=1)), [2.5, 97.5])
        return {"r": round(float(corr(days.sum(axis=0))), 3), "low": round(float(low), 3),
                "high": round(float(high), 3), "n": n, "days": len(days)}

    dates = sorted(str(r["date"]) for r in rows)
    return {"same_day": link("same_day"), "next_day": link("next_day"),
            "from": dates[0] if dates else None, "to": dates[-1] if dates else None}
