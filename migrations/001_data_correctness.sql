-- ============================================================
--  001 — permanent daily mood scores + auditable signal results
--  Applied once by database.run_migrations(). Additive only, so the
--  previous version of the code keeps working if we roll back.
-- ============================================================

-- One row per ticker per day. Never pruned (articles still are, after 30 days).
CREATE TABLE IF NOT EXISTS daily_sentiment (
    ticker         VARCHAR(20)  NOT NULL,
    date           DATE         NOT NULL,
    avg_score      NUMERIC(5,3) NOT NULL CHECK (avg_score BETWEEN 1 AND 10),
    article_count  INTEGER      NOT NULL CHECK (article_count > 0),
    updated_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    PRIMARY KEY (ticker, date)
);

INSERT INTO daily_sentiment (ticker, date, avg_score, article_count)
SELECT sr.ticker, (ra.published_at AT TIME ZONE 'UTC')::date, AVG(sr.score), COUNT(*)
FROM sentiment_results sr
JOIN rss_articles ra ON ra.id = sr.article_id
WHERE ra.published_at IS NOT NULL
GROUP BY 1, 2
ON CONFLICT (ticker, date) DO NOTHING;

-- as_of_date   last close the model could see when it made the call
-- *_close      the two prices a result was judged on, so it can be re-checked
-- legacy_*     results as originally stored, before they were recomputed
ALTER TABLE prediction_log ADD COLUMN IF NOT EXISTS as_of_date     DATE;
ALTER TABLE prediction_log ADD COLUMN IF NOT EXISTS model_version  VARCHAR(20) NOT NULL DEFAULT 'v1';
ALTER TABLE prediction_log ADD COLUMN IF NOT EXISTS start_close    NUMERIC(12,4);
ALTER TABLE prediction_log ADD COLUMN IF NOT EXISTS end_close      NUMERIC(12,4);
ALTER TABLE prediction_log ADD COLUMN IF NOT EXISTS legacy_outcome SMALLINT;
ALTER TABLE prediction_log ADD COLUMN IF NOT EXISTS legacy_correct BOOLEAN;

UPDATE prediction_log l
SET legacy_outcome = l.outcome,
    legacy_correct = l.correct,
    outcome        = NULL,
    correct        = NULL,
    as_of_date     = (SELECT MAX(p.date) FROM price_history p
                      WHERE p.ticker = l.ticker AND p.date < l.signal_date);
