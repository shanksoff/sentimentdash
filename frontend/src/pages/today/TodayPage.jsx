import { useMemo, useState } from 'react'
import LineChart from '../../charts/LineChart'
import MoodMap from '../../charts/MoodMap'
import { points } from '../../charts/helpers'
import { arrow, longDate, round1, signedPct, tone, usd } from '../../lib/format'
import { biggestShifts, marketMood, moodByDay, readMarket, sortBy, todayHeadline } from '../../lib/market'
import { moodColor, moodWord } from '../../lib/mood'
import { SIGNAL } from '../../lib/signals'
import { useApi } from '../../lib/useApi'
import Layout from '../../ui/Layout'
import Link from '../../ui/Link'
import Segmented from '../../ui/Segmented'

const one = v => round1(v).toFixed(1)

function Overall({ stocks, mood }) {
  const days = useMemo(() => moodByDay(stocks), [stocks])
  const diff = mood.before == null ? null : round1(round1(mood.now) - round1(mood.before))
  return (
    <>
      <h2 id="mood-title">Mood across all stocks</h2>
      <p><span className="figure">{one(mood.now)}</span> <span className="muted">out of 10</span></p>
      <p className="small muted">
        {diff != null && (diff === 0 ? 'The same as the week before. ' : `${diff > 0 ? 'Up' : 'Down'} from ${one(mood.before)} the week before. `)}
        1 is very bad news, 10 is very good.
      </p>
      {days.length > 1 && <LineChart label="Daily mood across all stocks" format={one} height={130}
        dates={days.map(d => d.date)} series={[{ name: 'Mood', color: 'var(--accent)', values: days.map(d => d.mood) }]} />}
    </>
  )
}

function Shifts({ stocks }) {
  const shifts = biggestShifts(stocks)
  return (
    <>
      <h2 style={{ marginTop: 8 }}>Biggest mood shifts</h2>
      {shifts.length === 0 && <p className="muted">This needs two weeks of scored news.</p>}
      <ul className="picks">
        {shifts.map(s => (
          <li key={s.symbol}>
            <Link to={`/stock/${s.symbol}`} className="pick">
              <span><span className="strong">{s.name}</span><br /><span className="small muted">Mood {one(s.before)} to {one(s.mood)}</span></span>
              <span className="strong">{arrow(s.shift)} {Math.abs(s.shift).toFixed(1)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}

function Spark({ closes }) {
  if (closes.length < 2) return <span />
  const lo = Math.min(...closes)
  const hi = Math.max(...closes)
  return (
    <svg className="spark" viewBox="0 0 90 30" preserveAspectRatio="none" aria-hidden="true">
      <polyline fill="none" stroke="var(--muted)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round"
        points={points(closes, i => (i * 90) / (closes.length - 1), v => 28 - (26 * (v - lo)) / (hi - lo || 1))} />
    </svg>
  )
}

function StockRow({ stock: s }) {
  const signal = SIGNAL[s.signal]
  return (
    <li>
      <Link to={`/stock/${s.symbol}`} className="pick stock-row">
        <span><span className="strong">{s.name}</span><br /><span className="small muted">{s.symbol} · {usd(s.closes.at(-1))}</span></span>
        <Spark closes={s.closes} />
        <span className={`strong end ${s.move == null ? 'muted' : tone(round1(s.move))}`}><span className="sr-only">Price this week </span>{s.move == null ? 'No data' : signedPct(s.move)}</span>
        <span className="wide-only">
          <span className="small muted">{s.mood == null ? 'No news mood' : `Mood ${one(s.mood)}`}</span>
          <span className="bar" aria-hidden="true" style={{ height: 8 }}>{s.mood != null && <i style={{ width: `${s.mood * 10}%`, background: moodColor(s.mood) }} />}</span>
        </span>
        <span className="wide-only small strong" style={{ color: signal?.color ?? 'var(--muted)' }}>
          {signal ? <><span aria-hidden="true">{signal.arrow} </span>{signal.text}</> : 'No signal yet'}
        </span>
      </Link>
    </li>
  )
}

const SORTS = [['move', 'Price'], ['mood', 'Mood'], ['prob_up', 'Signal']]

function AllStocks({ stocks }) {
  const [sort, setSort] = useState('move')
  return (
    <section className="surface c12" aria-labelledby="all-title">
      <div className="row between">
        <h2 id="all-title">All stocks</h2>
        <Segmented label="Sort stocks by" options={SORTS} value={sort} onChange={setSort} />
      </div>
      <p className="small muted">Highest first. Price is the change over five trading days. Signals are experimental, and the first version did worse than a simple guess.</p>
      <ul className="picks">{sortBy(stocks, sort).map(s => <StockRow key={s.symbol} stock={s} />)}</ul>
    </section>
  )
}

function Today({ rows }) {
  const stocks = useMemo(() => readMarket(rows), [rows])
  const mood = useMemo(() => marketMood(stocks), [stocks])
  const moved = stocks.filter(s => s.move != null)
  const rose = moved.filter(s => round1(s.move) > 0).length
  const asOf = moved.map(s => s.as_of).sort().at(-1)

  return (
    <>
      <div className="stack" style={{ gap: 12, padding: '8px 4px 12px' }}>
        <h1 style={{ maxWidth: '19ch' }}>{todayHeadline(stocks)}</h1>
        <p className="lead muted">
          {asOf && `${rose} of ${moved.length} stocks rose in the week to ${longDate(asOf)}. `}
          {mood.now == null ? 'No news has been scored yet.' : `News was ${moodWord(mood.now)} overall, at ${one(mood.now)} out of 10.`}
        </p>
      </div>
      <div className="grid">
        <section className="surface c8" aria-labelledby="map-title">
          <div>
            <h2 id="map-title">News mood against price, past week</h2>
            <p className="small muted">Higher means better news. Further right means the price rose more. Select a stock to open it.</p>
          </div>
          <MoodMap stocks={stocks} average={mood.now} />
        </section>
        <section className="surface c4" aria-label="Mood this week">
          {mood.now == null ? <p className="muted">No news has been scored yet. This fills in after the next nightly run.</p>
            : <><Overall stocks={stocks} mood={mood} /><Shifts stocks={stocks} /></>}
        </section>
        <AllStocks stocks={stocks} />
      </div>
      <p className="small muted">Alphabet’s second share class (GOOG) is left out here because it moves with GOOGL. You can still search for it on the Stocks page.</p>
    </>
  )
}

export default function TodayPage() {
  const request = useApi('/api/market')
  return (
    <Layout section="today" title="SentimentDash: news mood against stock prices">
      {request.loading && <>
        <div role="status"><span className="sr-only">Loading today’s stocks</span></div>
        <div className="skeleton" style={{ height: 150, background: 'var(--card)' }} />
        <div className="skeleton" style={{ height: 640, background: 'var(--card)' }} />
      </>}
      {request.error && (
        <section className="surface">
          <h1>We can’t load today’s stocks</h1>
          <p>{request.error} Please try again in a few minutes.</p>
        </section>
      )}
      {request.data && <Today rows={request.data} />}
    </Layout>
  )
}
