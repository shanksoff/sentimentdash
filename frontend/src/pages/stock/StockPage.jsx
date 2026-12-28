import { useMemo, useRef, useState } from 'react'
import PriceMoodChart from '../../charts/PriceMoodChart'
import { arrow, longDate, round1, tone, usd } from '../../lib/format'
import { change, summarise } from '../../lib/mood'
import { navigate } from '../../lib/router'
import { useApi } from '../../lib/useApi'
import Layout from '../../ui/Layout'
import Load from '../../ui/Load'
import Segmented from '../../ui/Segmented'
import DeepDive from './DeepDive'
import Financials from './Financials'
import Forecast from './Forecast'
import Overview from './Overview'
import SignalCard from './SignalCard'

const RANGES = [[22, '1M'], [64, '3M'], [127, '6M']]
const TABS = [['overview', 'Overview'], ['forecast', 'Forecast'], ['financials', 'Financials'], ['deep-dive', 'Deep dive']]

const tidy = name => name?.replace(/,? (Inc\.?|Corporation|Company|plc|& Co\.?|N\.V\.)$/i, '')

function Search({ tickers }) {
  const [text, setText] = useState('')
  const [missed, setMissed] = useState(false)
  const go = value => {
    const q = value.trim().toLowerCase()
    const hit = tickers.find(t => t.symbol.toLowerCase() === q)
      ?? (q.length > 1 && tickers.find(t => t.company_name?.toLowerCase().includes(q)))
    setMissed(!hit && q !== '')
    if (hit) { setText(''); navigate(`/stock/${hit.symbol}`) }
  }
  const onChange = e => {
    setText(e.target.value)
    setMissed(false)
    // Choosing from the suggestion list fills in an exact ticker
    if (tickers.some(t => t.symbol === e.target.value) && !(e.nativeEvent.inputType ?? '').startsWith('insertText')) go(e.target.value)
  }
  return (
    <form role="search" onSubmit={e => { e.preventDefault(); go(text) }}>
      <input className="field" type="search" list="stocks" value={text} onChange={onChange}
        placeholder="Search a stock" aria-label="Search a stock by name or ticker" autoComplete="off" />
      <datalist id="stocks">{tickers.map(t => <option key={t.symbol} value={t.symbol}>{t.company_name}</option>)}</datalist>
      <p role="status" className="small muted">{missed && 'We don’t track that one.'}</p>
    </form>
  )
}

function Tabs({ symbol, tab }) {
  const refs = useRef([])
  const open = i => navigate(`/stock/${symbol}${i ? `/${TABS[i][0]}` : ''}`, { keepScroll: true })
  const onKeyDown = (e, i) => {
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key]
    if (to == null) return
    e.preventDefault()
    const next = (to + TABS.length) % TABS.length
    open(next)
    refs.current[next].focus()
  }
  return (
    <div className="segmented" role="tablist" aria-label="More about this stock" style={{ justifySelf: 'start' }}>
      {TABS.map(([id, label], i) => (
        <button key={id} ref={el => { refs.current[i] = el }} role="tab" id={`tab-${id}`} aria-controls="panel"
          aria-selected={id === tab} tabIndex={id === tab ? 0 : -1} onClick={() => open(i)} onKeyDown={e => onKeyDown(e, i)}>{label}</button>
      ))}
    </div>
  )
}

function Stock({ symbol, name, tab }) {
  const priceReq = useApi(`/api/price/${symbol}`)
  const moodReq = useApi(`/api/sentiment/${symbol}`)
  const [range, setRange] = useState(64)
  const [day, setDay] = useState(null)

  const prices = useMemo(() => priceReq.data?.map(p => ({ date: p.date, close: Number(p.close) })), [priceReq.data])
  const daily = moodReq.data?.daily

  const pickDay = d => {
    setDay(d)
    if (d && tab !== 'overview') navigate(`/stock/${symbol}`, { keepScroll: true })
  }

  if (priceReq.error || prices?.length < 2) {
    return <section className="surface"><p>We can’t show prices for {name} right now. {priceReq.error} Please try again in a few minutes.</p></section>
  }
  const closes = prices?.map(p => p.close)
  const move = closes && round1(change(closes, 1))

  return (
    <>
      <p className="lead" style={{ minHeight: 54 }}>{closes && (daily || moodReq.error) && summarise(name, closes, daily)}</p>
      <div className="grid">
        <section className="surface c8" aria-label="Price and news mood">
          <div className="row between">
            {closes
              ? <p className="row" style={{ alignItems: 'baseline' }}>
                  <span className="figure">{usd(closes.at(-1))}</span>
                  <span className={`strong ${tone(move)}`}>{arrow(move)} {Math.abs(move).toFixed(1)}% on {longDate(prices.at(-1).date)}</span>
                </p>
              : <span className="skeleton" style={{ height: 46, width: 180 }} />}
            <Segmented label="Date range" options={RANGES} value={range} onChange={setRange} />
          </div>
          <Load request={priceReq} what="the chart" height={440}>
            {() => <PriceMoodChart name={name} prices={prices.slice(-range)} daily={daily ?? []} selected={day} onSelect={pickDay} />}
          </Load>
          {moodReq.error && <p className="small muted" role="status">News mood isn’t available right now. Prices are not affected.</p>}
        </section>
        <SignalCard symbol={symbol} />
        <div className="surface c12" style={{ gap: 24 }}>
          <Tabs symbol={symbol} tab={tab} />
          <div role="tabpanel" id="panel" aria-labelledby={`tab-${tab}`}>
            {tab === 'overview' && <Overview symbol={symbol} name={name} day={day} onClearDay={() => setDay(null)} />}
            {tab === 'financials' && closes && <Financials symbol={symbol} last={closes.at(-1)} />}
            {tab === 'forecast' && prices && <Forecast symbol={symbol} prices={prices} />}
            {tab === 'deep-dive' && prices && <DeepDive symbol={symbol} prices={prices} />}
          </div>
        </div>
      </div>
    </>
  )
}

export default function StockPage({ symbol, tab }) {
  const request = useApi('/api/tickers')
  const known = request.data?.find(t => t.symbol === symbol)
  const name = tidy(known?.company_name) ?? symbol
  const active = TABS.some(([id]) => id === tab) ? tab : 'overview'
  const label = TABS.find(([id]) => id === active)[1]

  return (
    <Layout section="stock" title={`${name}${active === 'overview' ? '' : ` ${label.toLowerCase()}`} | SentimentDash`}>
      <div className="row between">
        <h1>{request.loading ? symbol : known ? name : 'We don’t track that stock'}</h1>
        <Search tickers={request.data ?? []} />
      </div>
      {request.data && !known && (
        <section className="surface">
          <p>SentimentDash follows {request.data.length} large US companies and funds. Pick one:</p>
          <div className="row">{request.data.map(t => <button key={t.symbol} className="button" onClick={() => navigate(`/stock/${t.symbol}`)}>{t.symbol}</button>)}</div>
        </section>
      )}
      {/* If the list itself fails, still try to show the stock */}
      {(known || request.error) && <Stock key={symbol} symbol={symbol} name={name} tab={active} />}
    </Layout>
  )
}
