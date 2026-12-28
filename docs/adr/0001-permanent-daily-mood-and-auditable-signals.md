# 0001. Keep daily mood scores permanently and recompute signal results from stored prices

## Status

accepted, 2026-12-27

## Context and Problem Statement

Articles and their scores are deleted after 30 days, so the model trained on about a year of prices with
under 30 days of real mood data. Separately, 466 of 1,120 comparable signal results stored since November
2026 disagreed with the stored prices, all in the direction that flattered "Avoid". The cause was not
established from the logs. The signal itself also used data five sessions older than the latest close.

## Decision Drivers

- The dashboard is a data-analysis portfolio piece, so its numbers must be right and checkable
- Storage and running cost must stay small
- A deploy must be reversible

## Considered Options

- Keep every article forever
- Keep one average per ticker per day and still delete articles
- For results: delete the old log and start again
- For results: recompute from stored prices, keep the original values, and version the model

## Decision Outcome

Keep one average per day, and recompute old results from prices.

- `daily_sentiment` holds one permanent row per ticker per day. It is written before articles are pruned.
- `prediction_log` stores the last close the model saw, both prices behind each result, and a model version.
- The scheduler is the only writer. Viewing a page no longer logs a signal.
- Migrations live in `migrations/` and are applied once, under a lock, when the app starts on the server.
  They need `RUN_MIGRATIONS=1`, set only in `docker-compose.yml`, so a laptop tunnelled to production can't apply them early.

### Consequences

- Good: any result can be re-checked with one query, and mood history grows from now on.
- Good: v2 results are never mixed with v1.
- Bad: the public track record drops to about 47% for v1, and v2 starts empty for five sessions.
- Bad: per-article scores older than 30 days still can't be revisited, for example with a better prompt.
- Bad: startup now depends on migrations succeeding.

### Confirmation

`tests/test_daily_data.py` covers judging, versions, retention and the migration. It runs in CI and blocks deploys.
Rolling back means redeploying the previous commit: the changes only add tables and columns, and
`legacy_outcome` / `legacy_correct` hold the original results.

## Pros and Cons of the Options

- Keep every article: most flexible, but grows by roughly 21,000 articles a month for little display value.
- One average per day: about 26 rows a day. Loses per-article detail.
- Delete the old log: simplest, but hides a poor record instead of correcting it.
- Recompute and version: more columns, but honest and reversible.
