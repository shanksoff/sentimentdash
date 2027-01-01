import { longDate } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import Layout from '../../ui/Layout'
import Link from '../../ui/Link'

const STEPS = [
  ['Collect', 'Prices, company figures and headlines for 26 stocks, from Yahoo Finance and Google News.'],
  ['Score', 'An AI model (Gemini) rates each headline from 1, very bad news, to 10, very good, and gives a reason.'],
  ['Save', 'Each day’s average mood is kept for good. The headlines themselves are deleted after 30 days.'],
  ['Predict', 'For each stock, a model estimates the chance of a higher price in five trading days.'],
  ['Check', 'Five trading days later, each prediction is judged on the real closing price.'],
]

const TERMS = [
  ['The signal', 'A random forest: 200 small decision trees that vote. It learns from about a year of daily data for one stock, using momentum (MACD, RSI and price change), volatility, the position in its usual price band, and news mood. A chance of 60% or more is “Leaning up”, below 40% is “Leaning down”, and anything between is “Unclear”.'],
  ['The simple guess', 'Always predicting whichever direction was more common. A model that can’t beat it has shown no skill, however good its accuracy sounds.'],
  ['The price forecast', 'A separate time-series model (ARIMA) that extends recent price patterns and shows how uncertain they are. It ignores news, so it can disagree with the signal.'],
  ['The week’s mood', 'The average of seven days of scores, giving days with more headlines more weight.'],
]

const LIMITS = [
  'Headlines are scored without reading the article, so tone can mislead.',
  'Some headlines mention a stock only in passing.',
  'Daily mood is complete from 28 November 2026. Before that, only 9 July to 5 August and 10 September to 8 October survive, recovered from backups.',
  'It covers 26 of the largest US stocks and funds, not the whole market.',
]

const SKILLS = [
  ['Analysis', 'Python, NumPy, SciPy, scikit-learn, statsmodels'],
  ['Data', 'SQL and PostgreSQL, scheduled collection, migrations'],
  ['Product', 'FastAPI, React, hand-built accessible charts'],
  ['Delivery', 'Docker, automated tests, GitHub Actions'],
]

export default function HowPage() {
  const { data: status } = useApi('/api/status')
  return (
    <Layout section="how" title="How it works | SentimentDash">
      <div className="stack" style={{ gap: 12, padding: '8px 4px 12px' }}>
        <h1 style={{ maxWidth: '20ch' }}>From headline to tested prediction</h1>
        <p className="lead muted">SentimentDash asks whether the mood of the news says anything useful about stock prices. <Link to="/track-record">So far, the honest answer is “not much”.</Link></p>
      </div>
      <div className="grid">
        <section className="surface c12" aria-labelledby="steps">
          <h2 id="steps">What happens every night</h2>
          <ol className="steps">
            {STEPS.map(([name, text]) => <li key={name} className="inset"><h3>{name}</h3><p className="small muted">{text}</p></li>)}
          </ol>
          {status?.prices_as_of && (
            <p className="small muted">
              Prices run to {longDate(status.prices_as_of)}{status.sentiment_scored_at && `, and headlines were last scored on ${longDate(status.sentiment_scored_at)}`}.
            </p>
          )}
        </section>
        <section className="surface c8" aria-labelledby="terms">
          <h2 id="terms">What the numbers mean</h2>
          <dl className="terms">{TERMS.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
        </section>
        <section className="surface c4" aria-labelledby="limits">
          <h2 id="limits">What it can’t tell you</h2>
          <ul className="stack">{LIMITS.map(l => <li key={l}>{l}</li>)}</ul>
          <p className="strong">Nothing here is financial advice.</p>
        </section>
        <section className="surface c12" aria-labelledby="author">
          <h2 id="author">Built by Shashank Sangepu</h2>
          <dl className="facts">{SKILLS.map(([k, v]) => <div key={k} className="inset"><dt>{k}</dt><dd style={{ fontSize: 16 }}>{v}</dd></div>)}</dl>
          <p className="row" style={{ gap: 20 }}>
            <a href="https://github.com/shanksoff/sentimentdash">Code on GitHub</a>
            <a href="https://shanksoff.com">Portfolio</a>
          </p>
        </section>
      </div>
    </Layout>
  )
}
