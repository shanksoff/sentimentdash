import { useMemo } from 'react'
import LineChart from '../../charts/LineChart'
import ScatterChart from '../../charts/ScatterChart'
import { axisUsd, usd } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import { bollingerBands, macd, rollingVolatility, rsi } from '../../utils/indicators'
import Load from '../../ui/Load'

const SHOWN = 90 // trading days in each chart
const last = a => a.slice(-SHOWN)
const plain = v => v.toFixed(2)

function Panel({ title, children, text }) {
  return (
    <section className="c6 stack" style={{ gap: 8 }}>
      <h2>{title}</h2>
      <p className="small muted">{text}</p>
      {children}
    </section>
  )
}

function linkSentence(r) {
  const n = `${r.n} day${r.n === 1 ? '' : 's'}`
  if (r.p_value >= 0.05) return `No clear link so far: across ${n}, mood explains ${(r.r_squared * 100).toFixed(0)}% of the next day’s move, which could easily be chance.`
  return `Across ${n}, better mood came before ${r.slope > 0 ? 'higher' : 'lower'} prices more often than chance alone would explain. Mood accounts for ${(r.r_squared * 100).toFixed(0)}% of the move.`
}

export default function DeepDive({ symbol, prices }) {
  const regression = useApi(`/api/regression/${symbol}`)
  const correlation = useApi(`/api/rolling-correlation/${symbol}`)
  const decomposition = useApi(`/api/decomposition/${symbol}`)

  const own = useMemo(() => {
    const closes = prices.map(p => p.close)
    if (closes.length < 40) return null
    const bands = bollingerBands(closes)
    const m = macd(closes)
    return {
      dates: last(prices.map(p => p.date)), closes: last(closes), vol: last(rollingVolatility(closes)), rsi: last(rsi(closes)),
      upper: last(bands.map(b => b.upper)), lower: last(bands.map(b => b.lower)), macd: last(m.macdLine), signal: last(m.signalLine),
    }
  }, [prices])

  return (
    <div className="grid" style={{ rowGap: 40 }}>
      <Panel title="Does good news come before a rise?" text="Each dot is one day: its news mood, and how the price moved the next day.">
        <Load request={regression} what="this comparison" height={260}>
          {r => (r.error || !r.points?.length
            ? <p className="muted">This needs at least 5 days of scored news. There are {r.n ?? 0} so far.</p>
            : <><p>{linkSentence(r)}</p><ScatterChart points={r.points} slope={r.slope} intercept={r.intercept} /></>)}
        </Load>
      </Panel>
      <Panel title="Do mood and price move together?" text="Same-day link between mood and price (rolling correlation). 1 means they always move together, 0 means no link. The shaded band is noise.">
        <Load request={correlation} what="this comparison" height={260}>
          {({ points }) => (points.length < 2
            ? <p className="muted">This needs a few more weeks of daily mood scores.</p>
            : <LineChart label="Link between mood and price" format={plain} dates={points.map(p => p.date)} range={[-1, 1]} band={[-0.2, 0.2]}
                refs={[{ y: 1 }, { y: 0 }, { y: -1 }].map(r => ({ ...r, label: String(r.y).replace('-', '−') }))}
                series={[
                  { name: 'Over 14 days', color: 'var(--accent)', values: points.map(p => p.corr_14d) },
                  { name: 'Over 30 days', color: 'var(--muted)', dash: '7 6', values: points.map(p => p.corr_30d) },
                ]} />)}
        </Load>
      </Panel>
      {own ? <>
        <Panel title="How bumpy is the price?" text="20-day volatility as a yearly rate. Higher means bigger daily swings.">
          <LineChart label="Volatility" format={v => `${v.toFixed(0)}%`} dates={own.dates} series={[{ name: 'Volatility', color: 'var(--accent)', values: own.vol }]} />
        </Panel>
        <Panel title="What is the underlying trend?" text="The price with short-term noise and weekly patterns removed (STL decomposition).">
          <Load request={decomposition} what="the trend" height={260}>
            {d => (d.error ? <p className="muted">This needs at least 20 days of prices.</p>
              : <LineChart label="Price and its trend" format={usd} axis={axisUsd} dates={last(d.dates)} series={[
                  { name: 'Trend', color: 'var(--accent)', values: last(d.trend) },
                  { name: 'Price', color: 'var(--muted)', thin: true, values: last(d.observed) },
                ]} />)}
          </Load>
        </Panel>
        <Panel title="Has it risen or fallen too fast?" text="Overbought level (RSI). Above 70 is often called overbought, below 30 oversold.">
          <LineChart label="RSI" format={v => v.toFixed(0)} dates={own.dates} range={[0, 100]} refs={[{ y: 70 }, { y: 30 }]}
            series={[{ name: 'RSI', color: 'var(--accent)', values: own.rsi }]} />
        </Panel>
        <Panel title="Is it outside its usual band?" text="The normal range of the last 20 days (Bollinger bands).">
          <LineChart label="Price and its usual band" format={usd} axis={axisUsd} dates={own.dates} series={[
            { name: 'Price', color: 'var(--ink)', values: own.closes },
            { name: 'Band', color: 'var(--accent)', thin: true, values: own.upper },
            { name: 'Bottom of band', color: 'var(--accent)', thin: true, legend: false, values: own.lower },
          ]} />
        </Panel>
        <Panel title="Is momentum turning?" text="Momentum trend (MACD). When the MACD line crosses above its average, momentum is improving.">
          <LineChart label="MACD" format={plain} dates={own.dates} series={[
            { name: 'MACD', color: 'var(--accent)', values: own.macd },
            { name: 'Its 9-day average', color: 'var(--muted)', dash: '7 6', values: own.signal },
          ]} />
        </Panel>
      </> : <p className="c12 muted">The other charts need at least 40 days of prices.</p>}
    </div>
  )
}
