"""
main.py
FastAPI backend for the Stock Sentiment & Analytics Dashboard.

Endpoints
---------
GET /api/price/{ticker}                  Daily OHLCV data
GET /api/sentiment/{ticker}              Recent scored articles + full daily mood history
GET /api/headlines/{ticker}?date=        Headlines that moved the mood most, latest or on one day
GET /api/fundamentals/{ticker}           All key metrics + dividend data
GET /api/income-statement/{ticker}       5-year income statement table
GET /api/performance/{ticker}            Price change (1M / 3M / 6M / 12M)
GET /api/market                          Recent prices, mood and signal for every stock
GET /api/track-record                    Every judged call, by model version
GET /api/mood-link                       Does mood lead prices or follow them?
GET /api/status                          How fresh the data is
GET /api/forecast/{ticker}               Auto-ARIMA 7-day price forecast
GET /api/regression/{ticker}             Sentiment → return regression stats
GET /api/prediction/{ticker}             Random Forest Watch/Hold/Avoid signal
GET /api/prediction-accuracy/{ticker}    Historical signal accuracy stats
GET /api/analysis/{ticker}               Gemini AI analyst briefing (1-hr cache)
GET /api/decomposition/{ticker}          STL price decomposition (trend/seasonal/residual)
GET /api/rolling-correlation/{ticker}    Rolling sentiment vs return correlation (14d/30d)

Sentiment data is populated by scheduler.py (runs daily).
When a ticker has no scored articles yet, get_sentiment fires a one-time
background bootstrap (fetch + score) so data appears within ~60 seconds.
"""

import logging
import threading
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

import json

import psycopg2.extras
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from analysis_engine import generate_analysis, stream_chat_response
from analytics import (
    MODEL_VERSION,
    arima_forecast,
    binary_prediction,
    mood_price_link,
    price_decomposition,
    rolling_correlation,
    sentiment_return_regression,
    trailing_performance,
)
from daily_data import (
    fetch_daily_sentiment,
    fetch_market,
    fetch_mood_and_returns,
    fetch_price_rows,
    fetch_recent_headlines,
    fetch_top_headlines,
    rollup_daily_sentiment,
    signal_accuracy,
    track_record,
)
from database import close_pool, get_conn, init_pool, run_migrations
from fetch_market_data import upsert_price_history, upsert_ticker
from fetch_news import fetch_for_ticker
from gemini_errors import is_account_problem
from sentiment_engine import make_client, score_unscored

log = logging.getLogger("uvicorn.error")

# Tickers currently being bootstrapped in the background
_bootstrap_lock = threading.Lock()
_bootstrapping: set[str] = set()

# In-memory cache for AI analysis results  { symbol: {"data": dict, "ts": datetime} }
_analysis_cache: dict[str, dict] = {}
_ANALYSIS_TTL_SECONDS = 3600  # regenerate after 1 hour

# Same stocks as scheduler.TRACKED_SYMBOLS, in display order
TRACKED = [
    "SPY",
    "NVDA", "AAPL", "MSFT", "AMZN", "GOOGL", "GOOG", "AVGO", "META",
    "TSLA", "WMT", "BRK-B", "LLY", "JPM", "MU", "AMD", "XOM",
    "V", "INTC", "ORCL", "JNJ", "COST", "MA", "CAT", "BAC", "NFLX",
]

PRICE_STALE_DAYS = 4  # longer than any normal weekend + holiday


def _bootstrap_sentiment(symbol: str) -> None:
    """Fetch news + score for a ticker with no sentiment data yet. Runs in a thread."""
    try:
        client = make_client()
        with get_conn() as conn:
            fetched = fetch_for_ticker(conn, symbol)
            log.info("bootstrap: fetched %d articles for %s", fetched, symbol)
        with get_conn() as conn:
            scored = score_unscored(conn, client, batch_size=100, ticker=symbol)
            log.info("bootstrap: scored %d articles for %s", scored, symbol)
            rollup_daily_sentiment(conn, symbol)
    except Exception as exc:
        log.error("bootstrap failed for %s: %s", symbol, exc)
    finally:
        with _bootstrap_lock:
            _bootstrapping.discard(symbol)


# ── Lifespan ────────────────────────────────────────────────────────────────


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_pool(minconn=2, maxconn=10)
    run_migrations()
    log.info("DB connection pool ready.")
    yield
    close_pool()
    log.info("DB connection pool closed.")


# ── App ─────────────────────────────────────────────────────────────────────

app = FastAPI(title="Stock Sentiment API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://localhost:3000",
        "http://localhost:80",
        "https://sentimentdash.shanksoff.com",
    ],
    allow_methods=["GET"],
    allow_headers=["*"],
)


# ── Helpers ──────────────────────────────────────────────────────────────────


def _dec_to_float(v):
    return float(v) if isinstance(v, Decimal) else v


def _sanitise_row(row: dict) -> dict:
    return {k: _dec_to_float(v) for k, v in row.items()}


def _query_ticker(conn, symbol: str) -> dict | None:
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute("SELECT * FROM tickers WHERE symbol = %s", (symbol,))
        row = cur.fetchone()
    return _sanitise_row(dict(row)) if row else None


# ── Endpoints ────────────────────────────────────────────────────────────────


@app.get("/api/price/{ticker}")
def get_price(ticker: str) -> list[dict]:
    """Daily OHLCV data. The scheduler keeps it fresh; this only steps in if it has fallen behind."""
    symbol = ticker.upper()
    with get_conn() as conn:
        rows = fetch_price_rows(conn, symbol)
        stale = not rows or rows[-1]["date"] < date.today() - timedelta(days=PRICE_STALE_DAYS)
        if stale:
            try:
                upsert_price_history(conn, symbol)
                rows = fetch_price_rows(conn, symbol)
            except Exception as exc:
                log.warning("live price fetch failed for %s: %s", symbol, exc)
    return [_sanitise_row(dict(r)) for r in rows]


@app.get("/api/sentiment/{ticker}")
def get_sentiment(ticker: str) -> dict:
    """
    Returns:
      articles — 200 most recent scored articles for the news feed
      daily    — per-day average mood, full history (for chart dots)
    If no data exists yet, fires a one-time background bootstrap (fetch + score).
    """
    symbol = ticker.upper()
    with get_conn() as conn:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            # 200 most recent articles for the news feed
            cur.execute(
                """
                SELECT sr.score,
                       sr.summary,
                       sr.created_at,
                       ra.headline,
                       ra.published_at,
                       ra.source
                FROM sentiment_results sr
                JOIN rss_articles ra ON ra.id = sr.article_id
                WHERE sr.ticker = %s
                  AND ra.published_at >= NOW() - INTERVAL '30 days'
                ORDER BY ra.published_at DESC NULLS LAST
                LIMIT 200
                """,
                (symbol,),
            )
            articles = [dict(r) for r in cur.fetchall()]

        daily = [
            {"date": str(r["published_at"]), "score": round(float(r["score"]), 2),
             "count": r["article_count"]}
            for r in reversed(fetch_daily_sentiment(conn, symbol))
        ]

    if not articles and not daily:
        with _bootstrap_lock:
            if symbol not in _bootstrapping:
                _bootstrapping.add(symbol)
                threading.Thread(
                    target=_bootstrap_sentiment, args=(symbol,), daemon=True
                ).start()
                log.info("bootstrap triggered for %s", symbol)

    return {"articles": articles, "daily": daily}


@app.get("/api/headlines/{ticker}")
def get_headlines(ticker: str, date: date | None = None) -> list[dict]:
    """Strongest headlines from the latest three days with news, or from one day."""
    with get_conn() as conn:
        return fetch_top_headlines(conn, ticker.upper(), date)


@app.get("/api/fundamentals/{ticker}")
def get_fundamentals(ticker: str) -> dict:
    """Key metrics + dividend data. Triggers live yfinance fetch if not cached."""
    symbol = ticker.upper()
    with get_conn() as conn:
        row = _query_ticker(conn, symbol)
        if row is None:
            try:
                upsert_ticker(conn, symbol)
                row = _query_ticker(conn, symbol)
            except Exception as exc:
                log.warning("live yfinance fetch failed for %s: %s", symbol, exc)

    if row is None:
        raise HTTPException(status_code=404, detail=f"Ticker '{symbol}' not found.")

    row.pop("income_statement", None)
    return row


@app.get("/api/income-statement/{ticker}")
def get_income_statement(ticker: str) -> list[dict]:
    """5-year annual income statement."""
    symbol = ticker.upper()
    with get_conn() as conn:
        row = _query_ticker(conn, symbol)
        if row is None or row.get("income_statement") is None:
            try:
                upsert_ticker(conn, symbol)
                row = _query_ticker(conn, symbol)
            except Exception as exc:
                log.warning("live yfinance fetch failed for %s: %s", symbol, exc)

    if row is None:
        raise HTTPException(status_code=404, detail=f"Ticker '{symbol}' not found.")

    income = row.get("income_statement") or []
    if isinstance(income, str):
        import json

        income = json.loads(income)
    return income


@app.get("/api/performance/{ticker}")
def get_performance(ticker: str) -> dict:
    """Price change over 1 / 3 / 6 / 12 months, computed from stored closes on every request."""
    symbol = ticker.upper()
    with get_conn() as conn:
        rows = fetch_price_rows(conn, symbol)
    if not rows:
        raise HTTPException(status_code=404, detail=f"No price data for '{symbol}'.")
    return trailing_performance(rows)


@app.get("/api/status")
def get_status() -> dict:
    """How fresh the data is, so the page can say so."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT (SELECT MAX(date) FROM price_history), (SELECT MAX(created_at) FROM sentiment_results)")
            prices, scored = cur.fetchone()
    return {
        "prices_as_of": str(prices) if prices else None,
        "sentiment_scored_at": scored.astimezone(timezone.utc).isoformat() if scored else None,
    }


# ── Analytics ────────────────────────────────────────────────────────────────


@app.get("/api/regression/{ticker}")
def get_regression(ticker: str) -> dict:
    """Sentiment[t] → next-day log return[t+1] regression stats + scatter data."""
    symbol = ticker.upper()
    with get_conn() as conn:
        price_rows = fetch_price_rows(conn, symbol)
        sent_rows = fetch_daily_sentiment(conn, symbol)

    if not price_rows:
        raise HTTPException(status_code=404, detail=f"No price data for '{symbol}'.")

    return sentiment_return_regression(price_rows, sent_rows)


@app.get("/api/forecast/{ticker}")
def get_forecast(ticker: str) -> dict:
    """Auto-ARIMA 7-day price forecast with 95 % confidence interval."""
    symbol = ticker.upper()
    with get_conn() as conn:
        price_rows = fetch_price_rows(conn, symbol)

    if len(price_rows) < 10:
        raise HTTPException(
            status_code=422,
            detail=f"Need at least 10 price observations for '{symbol}'.",
        )

    try:
        return arima_forecast(price_rows, horizon=7)
    except Exception as exc:
        log.error("ARIMA forecast failed for %s: %s", symbol, exc)
        raise HTTPException(status_code=500, detail="Forecast computation failed.")


@app.get("/api/prediction/{ticker}")
def get_prediction(ticker: str) -> dict:
    """Random Forest 5-day up/down prediction → Watch / Hold / Avoid signal."""
    symbol = ticker.upper()
    with get_conn() as conn:
        price_rows = fetch_price_rows(conn, symbol)
        sent_rows = fetch_daily_sentiment(conn, symbol)

    if len(price_rows) < 20:
        raise HTTPException(
            status_code=422,
            detail=f"Need at least 20 price observations for '{symbol}'.",
        )

    try:
        result = binary_prediction(price_rows, sent_rows)
        return result
    except Exception as exc:
        log.error("Prediction failed for %s: %s", symbol, exc)
        raise HTTPException(status_code=500, detail="Prediction computation failed.")


@app.get("/api/prediction-accuracy/{ticker}")
def get_prediction_accuracy(ticker: str) -> dict:
    """Track record of the current model, with the retired one kept alongside."""
    symbol = ticker.upper()
    with get_conn() as conn:
        result = signal_accuracy(conn, symbol, MODEL_VERSION)
        result["previous"] = signal_accuracy(conn, symbol, "v1")
    return result


@app.get("/api/decomposition/{ticker}")
def get_decomposition(ticker: str) -> dict:
    """STL decomposition of close price into trend, seasonal, and residual components."""
    symbol = ticker.upper()
    with get_conn() as conn:
        price_rows = fetch_price_rows(conn, symbol)

    if len(price_rows) < 20:
        raise HTTPException(
            status_code=422,
            detail=f"Need at least 20 price observations for '{symbol}'.",
        )

    try:
        return price_decomposition(price_rows)
    except Exception as exc:
        log.error("Decomposition failed for %s: %s", symbol, exc)
        raise HTTPException(status_code=500, detail="Decomposition computation failed.")


@app.get("/api/rolling-correlation/{ticker}")
def get_rolling_correlation(ticker: str) -> dict:
    """Rolling Pearson correlation between daily sentiment and same-day price return."""
    symbol = ticker.upper()
    with get_conn() as conn:
        price_rows = fetch_price_rows(conn, symbol)
        sent_rows = fetch_daily_sentiment(conn, symbol)

    if len(price_rows) < 15:
        raise HTTPException(
            status_code=422,
            detail=f"Need at least 15 price observations for '{symbol}'.",
        )

    try:
        return rolling_correlation(price_rows, sent_rows)
    except Exception as exc:
        log.error("Rolling correlation failed for %s: %s", symbol, exc)
        raise HTTPException(status_code=500, detail="Rolling correlation computation failed.")


@app.get("/api/analysis/{ticker}")
def get_analysis(ticker: str) -> dict:
    """Gemini AI analyst briefing combining price, sentiment, forecast and prediction."""
    symbol = ticker.upper()

    # Serve from cache if fresh
    cached = _analysis_cache.get(symbol)
    if cached:
        age = (datetime.now(timezone.utc) - cached["ts"]).total_seconds()
        if age < _ANALYSIS_TTL_SECONDS:
            return cached["data"]

    # Gather all inputs in parallel (best-effort — missing data is handled gracefully)
    with get_conn() as conn:
        price_rows = fetch_price_rows(conn, symbol)
        sent_rows = fetch_daily_sentiment(conn, symbol)
        headlines = fetch_recent_headlines(conn, symbol)

    forecast_data = None
    prediction_data = None
    company_name = None

    try:
        forecast_data = arima_forecast(price_rows, horizon=7) if len(price_rows) >= 10 else None
    except Exception:
        pass

    try:
        prediction_data = binary_prediction(price_rows, sent_rows) if len(price_rows) >= 20 else None
    except Exception:
        pass

    try:
        with get_conn() as conn:
            row = _query_ticker(conn, symbol)
        company_name = row.get("company_name") if row else None
    except Exception:
        pass

    if not price_rows and not sent_rows:
        raise HTTPException(status_code=404, detail=f"No data available for '{symbol}'.")

    try:
        client = make_client()
        result = generate_analysis(
            client=client,
            ticker=symbol,
            company_name=company_name,
            price_rows=price_rows,
            sentiment_rows=headlines,
            forecast=forecast_data,
            prediction=prediction_data,
        )
    except Exception as exc:
        log.error("AI analysis failed for %s: %s", symbol, exc)
        if is_account_problem(exc):
            raise HTTPException(status_code=503, detail="The AI service is not available right now.")
        raise HTTPException(status_code=502, detail="The AI service did not return a usable answer.")

    _analysis_cache[symbol] = {"data": result, "ts": datetime.now(timezone.utc)}
    return result


class ChatRequest(BaseModel):
    question: str


@app.post("/api/chat/{ticker}")
def post_chat(ticker: str, body: ChatRequest):
    """Stream a Gemini answer to a predefined question about the ticker."""
    symbol = ticker.upper()

    with get_conn() as conn:
        price_rows = fetch_price_rows(conn, symbol)
        sent_rows = fetch_daily_sentiment(conn, symbol)
        headlines = fetch_recent_headlines(conn, symbol)

    forecast_data = None
    prediction_data = None
    company_name = None

    try:
        forecast_data = arima_forecast(price_rows, horizon=7) if len(price_rows) >= 10 else None
    except Exception:
        pass

    try:
        prediction_data = binary_prediction(price_rows, sent_rows) if len(price_rows) >= 20 else None
    except Exception:
        pass

    try:
        with get_conn() as conn:
            row = _query_ticker(conn, symbol)
        company_name = row.get("company_name") if row else None
    except Exception:
        pass

    client = make_client()

    def generate():
        try:
            for text in stream_chat_response(
                client=client,
                ticker=symbol,
                question=body.question,
                company_name=company_name,
                price_rows=price_rows,
                sentiment_rows=headlines,
                forecast=forecast_data,
                prediction=prediction_data,
            ):
                yield f"data: {json.dumps({'text': text})}\n\n"
        except Exception as exc:
            log.error("chat stream error for %s: %s", symbol, exc)
            yield f"data: {json.dumps({'text': '[Error generating response]'})}\n\n"
        yield "data: [DONE]\n\n"

    return StreamingResponse(generate(), media_type="text/event-stream")


@app.get("/api/market")
def get_market() -> list[dict]:
    """Recent prices, mood and signal for every tracked stock, for the Today page."""
    with get_conn() as conn:
        return fetch_market(conn, TRACKED, MODEL_VERSION)


@app.get("/api/track-record")
def get_track_record() -> dict:
    """Every judged call across all stocks, by model version."""
    with get_conn() as conn:
        return {"current": MODEL_VERSION, "versions": track_record(conn)}


@app.get("/api/mood-link")
def get_mood_link() -> dict:
    """Does news mood lead prices, or follow them?"""
    with get_conn() as conn:
        rows = fetch_mood_and_returns(conn)
    return mood_price_link(rows)


@app.get("/api/tickers")
def get_tickers() -> list[dict]:
    """All tracked tickers with latest price and 1-day % change for the sidebar."""
    with get_conn() as conn:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(
                """
                SELECT
                    t.symbol,
                    t.company_name,
                    ph_latest.close  AS latest_price,
                    ph_prev.close    AS prev_price
                FROM tickers t
                LEFT JOIN LATERAL (
                    SELECT close FROM price_history
                    WHERE ticker = t.symbol
                    ORDER BY date DESC LIMIT 1
                ) ph_latest ON true
                LEFT JOIN LATERAL (
                    SELECT close FROM price_history
                    WHERE ticker = t.symbol
                    ORDER BY date DESC LIMIT 1 OFFSET 1
                ) ph_prev ON true
                WHERE t.symbol = ANY(%s)
                ORDER BY t.symbol
                """,
                (TRACKED,),
            )
            rows = [dict(r) for r in cur.fetchall()]

    result = []
    for row in rows:
        latest = _dec_to_float(row.get("latest_price"))
        prev = _dec_to_float(row.get("prev_price"))
        pct = round((latest - prev) / prev * 100, 2) if latest and prev else None
        result.append({
            "symbol": row["symbol"],
            "company_name": row.get("company_name"),
            "latest_price": latest,
            "pct_change": pct,
        })

    order = {s: i for i, s in enumerate(TRACKED)}
    result.sort(key=lambda r: order.get(r["symbol"], 999))
    return result


# ── Dev entry-point ───────────────────────────────────────────────────────────

if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
