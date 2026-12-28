import { bigUsd, signedPct, tone, usd } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import Load from '../../ui/Load'

const num = v => (v == null ? 'No data' : Number(v).toFixed(2))
const pct = v => (v == null ? 'No data' : `${(v * 100).toFixed(1)}%`)

function Range({ low, high, last }) {
  if (low == null || high == null || high <= low) return null
  // Yahoo's yearly range can lag a fresh high or low by a day
  const at = Math.min(100, Math.max(0, ((last - low) / (high - low)) * 100))
  return (
    <div className="stack" style={{ gap: 8 }}>
      <h2>Price within its 52-week range</h2>
      <p>{usd(last)} is {Math.round(at)}% of the way from the year’s low to its high.</p>
      <span className="bar" aria-hidden="true"><i style={{ width: `${Math.max(2, at)}%`, background: 'var(--ink)' }} /></span>
      <p className="row between small muted"><span>Low {usd(low)}</span><span>High {usd(high)}</span></p>
    </div>
  )
}

const PERIODS = [['1 month', 'perf_1m'], ['3 months', 'perf_3m'], ['6 months', 'perf_6m'], ['12 months', 'perf_12m']]

function Changes({ data }) {
  return (
    <dl className="facts">
      {PERIODS.map(([label, key]) => (
        <div key={key} className="inset">
          <dt>{label}</dt>
          <dd className={data[key] == null ? undefined : tone(data[key])}>{data[key] == null ? 'Not enough history' : signedPct(data[key] * 100)}</dd>
        </div>
      ))}
    </dl>
  )
}

function Income({ rows }) {
  const years = [...rows].filter(r => r.total_revenue != null || r.net_income != null).sort((a, b) => b.year - a.year)
  if (!years.length) return <p className="muted">There are no yearly accounts for this one. Funds such as SPY don’t publish them.</p>
  return (
    <div className="scroll" tabIndex={0} role="region" aria-label="Income by year">
      <table className="table">
        <thead><tr><th scope="col">Financial year</th><th scope="col">Revenue</th><th scope="col">Net income</th><th scope="col">Profit margin</th></tr></thead>
        <tbody>
          {years.map(r => (
            <tr key={r.year}><td>{r.year}</td><td>{bigUsd(r.total_revenue)}</td><td>{bigUsd(r.net_income)}</td><td>{pct(r.net_profit_margin)}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function Financials({ symbol, last }) {
  const facts = useApi(`/api/fundamentals/${symbol}`)
  const changes = useApi(`/api/performance/${symbol}`)
  const income = useApi(`/api/income-statement/${symbol}`)
  return (
    <div className="stack" style={{ gap: 28 }}>
      <div className="stack">
        <h2>Price change over time</h2>
        <Load request={changes} what="the price changes" height={80}>{data => <Changes data={data} />}</Load>
      </div>
      <Load request={facts} what="the company figures" height={240}>
        {f => (
          <>
            <Range low={f.week_52_low} high={f.week_52_high} last={last} />
            <dl className="facts">
              {[
                ['Price to earnings (P/E)', num(f.pe_ratio)],
                ['Price to book (P/B)', num(f.price_to_book)],
                ['Price to sales (P/S)', num(f.price_to_sales)],
                ['Earnings per share', usd(f.eps)],
                ['Return on equity', pct(f.roe)],
                ['Debt to equity', num(f.debt_to_equity)],
                ['Yearly dividend', usd(f.dividend_per_share)],
              ].map(([k, v]) => <div key={k} className="inset"><dt>{k}</dt><dd>{v}</dd></div>)}
            </dl>
          </>
        )}
      </Load>
      <div className="stack">
        <h2>Income by year</h2>
        <Load request={income} what="the yearly accounts" height={200}>{rows => <Income rows={rows} />}</Load>
      </div>
    </div>
  )
}
