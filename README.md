# SentimentDash

Does the mood of the news say anything useful about stock prices? SentimentDash scores hundreds of headlines a day for 26 large US stocks and funds, compares them with prices, and checks its own predictions in public.

**Live → [sentimentdash.shanksoff.com](https://sentimentdash.shanksoff.com)**

![Today page: a map of news mood against weekly price change](docs/screenshot.png)

---

## What I found

- **The first model was worse than a simple guess.** It looked right 55% of the time. Re-checking all 2,854 calls against stored prices showed the real figure was 47%, against 52% for always guessing the more common direction.
- **662 results had been stored wrong**, and most of the errors flattered the model. Every result now keeps the two prices it was judged on.
- **News follows prices more than it predicts them.** Mood correlates 0.43 with the same day's price change (95% range 0.38 to 0.48), and only 0.08 with the next day's (0.03 to 0.14). That covers 64 trading days between July and December 2026, in three separate stretches. The same-day link is almost identical in each one (0.46, 0.44 and 0.43). The next-day link only shows up in the last.

Figures are from December 2026. The [Track record](https://sentimentdash.shanksoff.com/track-record) page shows current ones.

## The site

| Page | Question it answers |
|---|---|
| **Today** | What's interesting right now? A map of news mood against price for every stock |
| **Stocks** | How is this one doing, and why? Price and mood, the signal, headlines, forecast, financials and statistics |
| **Track record** | Can I trust it? Every prediction, judged on real prices beside a baseline |
| **How it works** | How was it built, and what can't it tell me? |

The design rules are in [DESIGN.md](DESIGN.md), and the reasoning behind the data model is in [docs/adr](docs/adr).

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite, hand-written CSS and SVG charts |
| Backend | Python, FastAPI, Uvicorn |
| Database | PostgreSQL |
| AI / ML | Gemini AI (sentiment scoring + analyst briefing), scikit-learn (Random Forest), statsmodels (STL / ARIMA), pmdarima (auto-ARIMA) |
| Data | Yahoo Finance (price + fundamentals), RSS feeds (news) |
| Infrastructure | Docker Compose, nginx, GitHub Actions CI/CD |

---

## Architecture

```
RSS Feeds ──► scheduler.py ──► PostgreSQL ◄── Yahoo Finance
                                    │
                              FastAPI (main.py)
                                    │
                            analytics.py
                         (ARIMA · RF · STL · regression · rolling corr)
                                    │
                           React Frontend
                         (Vite dev / nginx prod)
```

- **`scheduler.py`** runs daily — scrapes RSS feeds, scores headlines with Gemini, resolves ML prediction outcomes, refreshes price data
- **`analytics.py`** — all statistical models (pure Python, no heavy framework dependency)
- **`main.py`** — FastAPI REST API, serves all data to the frontend
- **`daily_data.py`** — permanent daily mood, signal results and the track record
- **Frontend** — four-page React app, light and dark, desktop and phone

---

## Running Locally

### Prerequisites
- Python 3.11+
- Node.js 20+
- PostgreSQL
- Gemini API key ([get one free](https://aistudio.google.com/))

### 1. Clone and install

```bash
git clone https://github.com/shanksoff/sentimentdash.git
cd sentimentdash

# Python deps
pip install -r requirements.txt

# Frontend deps
cd frontend && npm install && cd ..
```

### 2. Configure environment

```bash
cp .env.example .env
# Fill in: POSTGRES_*, GEMINI_API_KEY
```

### 3. Initialise the database

```bash
psql -U postgres -d your_db -f init_db.sql
```

### 4. Start the backend

```bash
RUN_MIGRATIONS=1 uvicorn main:app --reload --port 8000
```

`RUN_MIGRATIONS=1` lets the app update the database schema. Use it only on your own database, never while connected to production.

### 5. Start the frontend

```bash
cd frontend
npm run dev
# → http://localhost:5173
```

The frontend proxies `/api/*` to `localhost:8000` via Vite config.

### 6. Seed data

```bash
python scheduler.py
```

This collects and scores the latest news, then waits for the next nightly run.

### Tests

```bash
pip install -r requirements-dev.txt pgserver
python -m pytest
cd frontend && npm test
```

---

## Methodology

All models and data sources are explained in detail inside the dashboard on the **How it works** page. Summary:

| Model | Approach |
|---|---|
| Sentiment scoring | Gemini AI scores each headline 1–10 on a bullish–bearish scale |
| ML Signal | Random Forest classifier on price + sentiment features, 5-day horizon |
| Forecast | Auto-ARIMA on about a year of closing prices, 7-day horizon |
| Decomposition | STL with LOESS smoothing, period = 5 trading days |
| Rolling correlation | Pearson correlation in a rolling window (14d / 30d) |
| Regression | OLS: daily sentiment → next-day log return |

---

## Tracked Tickers

26 S&P 500 constituents across sectors:

`SPY` `NVDA` `AAPL` `MSFT` `AMZN` `GOOGL` `GOOG` `AVGO` `META` `TSLA` `WMT` `BRK-B` `LLY` `JPM` `MU` `AMD` `XOM` `V` `INTC` `ORCL` `NFLX` `COST` `UNH` `MA` `PG` `JNJ`

---

## Disclaimer

This dashboard is an experimental research project. All outputs — including sentiment scores, ML signals, AI briefings, and price forecasts — are generated by statistical models and AI systems and **do not constitute financial advice**. Past signal accuracy does not guarantee future performance. Do not make investment decisions based on this tool.

---

## License

MIT
